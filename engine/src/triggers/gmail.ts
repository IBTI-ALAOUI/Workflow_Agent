/**
 * Lecture de la boîte Gmail via l'API Gmail History (nouveaux messages uniquement).
 * Appelée à intervalle régulier par le module GmailTrigger (gmailModule.ts).
 *
 * Filtres configurables : expéditeur, libellé, mot-clé (et sujet).
 * Déduplication : le dispatcher mémorise external_id = gmail_<messageId> (table ProcessedEvent).
 */
import { prisma } from '../lib/prisma';
import { writeLog } from '../lib/logger';
import { ensureFreshGoogleToken, googleHttpError } from '../lib/googleAuth';
import type { DispatchResult } from './types';

export interface GmailTriggerConfig {
    /** L'expéditeur (en-tête From) contient ce texte. */
    filter_from?: string;
    /** Le sujet contient ce texte. */
    filter_subject?: string;
    /** Libellé Gmail : nom (« Clients ») ou identifiant système (« INBOX », « STARRED »...). */
    filter_label?: string;
    /** Mot-clé recherché dans le sujet, l'extrait et le corps du message. */
    keyword?: string;
    /** Nombre maximal d'emails traités par vérification (les suivants le sont à la vérification suivante). */
    max_results?: number;
}

type GmailPart = {
    mimeType?: string;
    body?: { data?: string };
    parts?: GmailPart[];
};

const GMAIL_API = process.env.GMAIL_API_URL || 'https://gmail.googleapis.com/gmail/v1';

/** Identifiants des libellés système de Gmail (insensible à la casse côté configuration). */
const LIBELLES_SYSTEME = new Set([
    'INBOX', 'SENT', 'STARRED', 'IMPORTANT', 'UNREAD', 'CATEGORY_PERSONAL', 'CATEGORY_SOCIAL',
    'CATEGORY_PROMOTIONS', 'CATEGORY_UPDATES', 'CATEGORY_FORUMS',
]);

/** Garde-fou : nombre maximal de pages d'historique lues par vérification. */
const MAX_PAGES_HISTORIQUE = 10;

/**
 * Sépare l'en-tête « From » en nom et adresse :
 *   « Alice Martin <alice@exemple.fr> »  ->  { name: "Alice Martin", email: "alice@exemple.fr" }
 *   « "Martin, Alice" <alice@exemple.fr> » ->  { name: "Martin, Alice", email: "alice@exemple.fr" }
 *   « alice@exemple.fr »                 ->  { name: "", email: "alice@exemple.fr" }
 * L'adresse est mise en minuscules (les adresses ne distinguent pas la casse en pratique).
 */
export function analyserExpediteur(entete: string): { name: string; email: string } {
    const texte = (entete ?? '').trim();
    const entreChevrons = /<([^<>\s]+@[^<>\s]+)>/.exec(texte);
    if (entreChevrons) {
        const nom = texte.slice(0, entreChevrons.index).trim().replace(/^"(.*)"$/, '$1').replace(/\\"/g, '"').trim();
        return { name: nom, email: entreChevrons[1].toLowerCase() };
    }
    const seule = /[^\s<>",;]+@[^\s<>",;]+/.exec(texte);
    return { name: '', email: seule ? seule[0].toLowerCase() : '' };
}

export function shouldSkipGmailMessage(labelIds?: string[]): boolean {
    const labels = labelIds || [];
    if (labels.includes('DRAFT') || labels.includes('TRASH') || labels.includes('SPAM')) return true;
    return false;
}

export function extractEmailBody(payload?: GmailPart): { text: string; html: string } {
    if (!payload) return { text: '', html: '' };

    const decodeBase64 = (data?: string) => {
        if (!data) return '';
        return Buffer.from(data.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf-8');
    };

    let text = '';
    let html = '';

    const walk = (part: GmailPart) => {
        if (part.parts?.length) {
            for (const child of part.parts) walk(child);
            return;
        }
        if (part.mimeType === 'text/plain' && !text) text = decodeBase64(part.body?.data);
        if (part.mimeType === 'text/html' && !html) html = decodeBase64(part.body?.data);
    };

    walk(payload);
    return { text, html };
}

// ─── Filtres ───────────────────────────────────────────────────────────────────

export interface MessageGmailLu {
    from: string;
    subject: string;
    snippet: string;
    body: string;
    labelIds: string[];
}

const contient = (texte: string, motif: string) => texte.toLowerCase().includes(motif.trim().toLowerCase());

/**
 * Vrai si le message passe tous les filtres configurés (un filtre vide est ignoré).
 * @param labelId identifiant du libellé exigé, déjà résolu (null si aucun libellé n'est demandé)
 */
export function correspondAuxFiltres(msg: MessageGmailLu, config: GmailTriggerConfig, labelId: string | null): boolean {
    if (config.filter_from?.trim() && !contient(msg.from, config.filter_from)) return false;
    if (config.filter_subject?.trim() && !contient(msg.subject, config.filter_subject)) return false;
    if (config.keyword?.trim()) {
        const meule = `${msg.subject}\n${msg.snippet}\n${msg.body}`;
        if (!contient(meule, config.keyword)) return false;
    }
    if (labelId && !msg.labelIds.includes(labelId)) return false;
    return true;
}

/** Retrouve l'identifiant d'un libellé à partir de son nom (ou d'un identifiant système). */
export function trouverIdLibelle(demande: string, libelles: { id: string; name: string }[]): string | null {
    const voulu = demande.trim();
    if (!voulu) return null;
    if (LIBELLES_SYSTEME.has(voulu.toUpperCase())) return voulu.toUpperCase();
    const trouve = libelles.find(l => l.name.toLowerCase() === voulu.toLowerCase() || l.id === voulu);
    return trouve ? trouve.id : null;
}

// ─── Découpage de l'historique ─────────────────────────────────────────────────

export interface EntreeHistorique {
    id?: string;
    messagesAdded?: { message: { id: string } }[];
}

/**
 * Choisit les messages à traiter lors de cette vérification et le curseur à enregistrer ensuite.
 * Si plus de `max` messages attendent, on s'arrête à une frontière d'entrée d'historique : le curseur
 * pointe sur la dernière entrée traitée, et le reste sera lu à la vérification suivante (rien n'est perdu).
 */
export function planifierHistorique(
    entrees: EntreeHistorique[],
    max: number,
    historyIdFinal: string,
): { messageIds: string[]; cursor: string; complet: boolean } {
    const messageIds: string[] = [];
    const vus = new Set<string>();
    let dernierTraite: string | null = null;

    for (const entree of entrees) {
        const nouveaux = (entree.messagesAdded ?? []).map(a => a.message.id).filter(id => !vus.has(id));
        if (messageIds.length > 0 && messageIds.length + nouveaux.length > max && dernierTraite) {
            return { messageIds, cursor: dernierTraite, complet: false };
        }
        for (const id of nouveaux) { vus.add(id); messageIds.push(id); }
        if (entree.id) dernierTraite = entree.id;
    }
    return { messageIds, cursor: historyIdFinal, complet: true };
}

// ─── Vérification de la boîte ──────────────────────────────────────────────────

type TriggerGmail = { id: string; workflow_id: string; config: unknown; cursor: string | null; credential_id: string | null };
type Declencheur = (triggerId: string, payload: Record<string, unknown>) => Promise<DispatchResult | void>;

export async function checkGmail(trigger: TriggerGmail, fireTrigger: Declencheur): Promise<void> {
    if (!trigger.credential_id) {
        await writeLog(trigger.workflow_id, 'error', 'Trigger Gmail : credential manquant', { trigger_id: trigger.id });
        return;
    }

    const config = (trigger.config ?? {}) as GmailTriggerConfig;
    const max = Math.min(Math.max(config.max_results || 10, 1), 50);

    let accessToken: string;
    try {
        accessToken = await ensureFreshGoogleToken(trigger.credential_id);
    } catch (err) {
        await writeLog(trigger.workflow_id, 'error',
            `Trigger Gmail : échec d'authentification — ${(err as Error).message}`,
            { trigger_id: trigger.id, action: 'Reconnectez le compte Google dans la section Connexions' },
        );
        return;
    }

    try {
        if (trigger.cursor) {
            await lireNouveauxMessages(trigger, accessToken, config, max, fireTrigger);
        } else {
            await initialiserCurseur(trigger, accessToken);
        }
    } catch (err) {
        await writeLog(trigger.workflow_id, 'error', `Trigger Gmail : ${(err as Error).message}`, { trigger_id: trigger.id });
    }
}

async function initialiserCurseur(trigger: { id: string; workflow_id: string }, accessToken: string): Promise<void> {
    const res = await fetch(`${GMAIL_API}/users/me/profile`, { headers: { Authorization: `Bearer ${accessToken}` } });
    if (!res.ok) throw googleHttpError('Gmail profile', res.status, await res.text());

    const profile = await res.json() as { historyId: string; emailAddress?: string };
    await prisma.trigger.update({
        where: { id: trigger.id },
        data: { cursor: profile.historyId, last_checked_at: new Date() },
    });
    await writeLog(trigger.workflow_id, 'info', 'Trigger Gmail initialisé — les messages existants ne seront pas traités', {
        trigger_id: trigger.id,
        history_id: profile.historyId,
    });
}

async function chargerLibelles(accessToken: string): Promise<{ id: string; name: string }[]> {
    const res = await fetch(`${GMAIL_API}/users/me/labels`, { headers: { Authorization: `Bearer ${accessToken}` } });
    if (!res.ok) throw googleHttpError('Gmail libellés', res.status, await res.text());
    const data = await res.json() as { labels?: { id: string; name: string }[] };
    return data.labels ?? [];
}

async function lireNouveauxMessages(
    trigger: { id: string; workflow_id: string },
    accessToken: string,
    config: GmailTriggerConfig,
    max: number,
    fireTrigger: Declencheur,
): Promise<void> {
    const courant = await prisma.trigger.findUnique({ where: { id: trigger.id }, select: { cursor: true } });
    const depart = courant?.cursor;
    if (!depart) return;

    // Libellé demandé : résolu une seule fois par vérification
    let labelId: string | null = null;
    if (config.filter_label?.trim()) {
        labelId = trouverIdLibelle(config.filter_label, LIBELLES_SYSTEME.has(config.filter_label.trim().toUpperCase())
            ? [] : await chargerLibelles(accessToken));
        if (!labelId) {
            await writeLog(trigger.workflow_id, 'error',
                `Trigger Gmail : le libellé « ${config.filter_label} » n'existe pas dans cette boîte`, { trigger_id: trigger.id });
            return;
        }
    }

    // Lecture de l'historique, page par page
    const entrees: EntreeHistorique[] = [];
    let historyIdFinal = depart;
    let pageToken: string | undefined;
    for (let page = 0; page < MAX_PAGES_HISTORIQUE; page++) {
        const params = new URLSearchParams({ startHistoryId: depart, historyTypes: 'messageAdded', maxResults: '100' });
        if (pageToken) params.set('pageToken', pageToken);

        const res = await fetch(`${GMAIL_API}/users/me/history?${params}`, { headers: { Authorization: `Bearer ${accessToken}` } });
        if (res.status === 404) {
            // Curseur trop ancien : on repart du profil courant (les messages arrivés entre-temps sont perdus)
            await writeLog(trigger.workflow_id, 'warn', 'Gmail historyId expiré, réinitialisation du curseur', { trigger_id: trigger.id });
            await prisma.trigger.update({ where: { id: trigger.id }, data: { cursor: null } });
            return;
        }
        if (!res.ok) throw googleHttpError('Gmail history', res.status, await res.text());

        const data = await res.json() as { history?: EntreeHistorique[]; historyId?: string; nextPageToken?: string };
        entrees.push(...(data.history ?? []));
        if (data.historyId) historyIdFinal = data.historyId;
        pageToken = data.nextPageToken;
        if (!pageToken) break;
    }

    const plan = planifierHistorique(entrees, max, historyIdFinal);
    let curseurSur = true;

    for (const messageId of plan.messageIds) {
        const res = await fetch(`${GMAIL_API}/users/me/messages/${messageId}?format=full`, {
            headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (res.status === 404) continue;   // message supprimé entre-temps
        if (!res.ok) {
            const erreur = googleHttpError('Gmail message', res.status, await res.text());
            await writeLog(trigger.workflow_id, 'error', `Gmail message ${messageId} : ${erreur.message}`, { trigger_id: trigger.id });
            // Panne passagère (quota, serveur) : on ne fait pas avancer le curseur, la prochaine vérification réessaiera
            if (res.status === 429 || res.status >= 500) { curseurSur = false; break; }
            continue;
        }

        const msg = await res.json() as {
            id: string; threadId: string; labelIds?: string[]; snippet?: string; internalDate?: string;
            payload?: GmailPart & { headers?: { name: string; value: string }[] };
        };
        if (shouldSkipGmailMessage(msg.labelIds)) continue;

        const entetes = msg.payload?.headers || [];
        const entete = (nom: string) => entetes.find(h => h.name.toLowerCase() === nom.toLowerCase())?.value || '';
        const from = entete('From');
        const subject = entete('Subject');
        const body = extractEmailBody(msg.payload);

        const lu: MessageGmailLu = { from, subject, snippet: msg.snippet || '', body: body.text, labelIds: msg.labelIds || [] };
        if (!correspondAuxFiltres(lu, config, labelId)) continue;

        const expediteur = analyserExpediteur(from);
        const resultat = await fireTrigger(trigger.id, {
            type: 'gmail',
            message_id: messageId,
            thread_id: msg.threadId,
            from,                         // en-tête brut : « Nom <adresse> »
            from_email: expediteur.email, // adresse seule
            from_name: expediteur.name,   // nom seul (peut être vide)
            to: entete('To'),
            subject,
            date: entete('Date'),
            snippet: msg.snippet || '',
            body: body.text,
            text: body.text || msg.snippet || '',
            body_html: body.html,
            message_id_header: entete('Message-ID'),
            labels: msg.labelIds || [],
            internal_date: msg.internalDate ? new Date(parseInt(msg.internalDate)).toISOString() : null,
        });
        // Trop d'exécutions en cours : ce message et les suivants seront relus à la prochaine vérification
        if (resultat && !resultat.accepted && resultat.reason === 'limit') { curseurSur = false; break; }
    }

    // Le curseur n'avance qu'après le traitement : un arrêt en cours de route ne perd aucun email
    // (les messages déjà émis sont ignorés au passage suivant grâce à l'anti-doublon).
    if (curseurSur) {
        await prisma.trigger.update({
            where: { id: trigger.id },
            data: { cursor: plan.cursor, last_checked_at: new Date() },
        });
    }
}
