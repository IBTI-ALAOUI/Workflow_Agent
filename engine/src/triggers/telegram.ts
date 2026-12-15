/**
 * Réception des messages d'un bot Telegram par interrogation de l'API du bot (getUpdates).
 * Aucune URL publique n'est nécessaire. Le curseur est le dernier update_id traité.
 */
import { prisma } from '../lib/prisma';
import { writeLog } from '../lib/logger';
import { decrypt } from '../lib/crypto';
import type { DispatchResult } from './types';

export interface TelegramTriggerConfig {
    /** N'accepte que les messages de ce chat (identifiant numérique). */
    allowed_chat_id?: string;
    /** N'accepte que les messages qui commencent par ce texte (ex. « /devis »). */
    keyword_filter?: string;
    /** À la première lecture, ignore les messages reçus avant l'activation du workflow. */
    skip_pending?: boolean;
}

export interface MessageTelegram {
    message_id: number;
    text?: string;
    caption?: string;
    date?: number;
    from?: { id: number; is_bot?: boolean; first_name?: string; username?: string };
    chat: { id: number; type?: string; title?: string; username?: string };
}

export interface MiseAJourTelegram {
    update_id: number;
    message?: MessageTelegram;
    channel_post?: MessageTelegram;
}

const API_TELEGRAM = process.env.TELEGRAM_API_URL || 'https://api.telegram.org';

/** Nombre maximal de mises à jour lues par vérification (limite de l'API : 100). */
const LIMITE_PAR_LECTURE = 100;

/** Retire tout jeton de bot d'un texte avant de l'écrire dans un log ou un message d'erreur. */
export function masquerJeton(texte: string): string {
    return texte.replace(/bot\d+:[A-Za-z0-9_-]+/g, 'bot[MASQUÉ]');
}

export const texteDuMessage = (m: MessageTelegram): string => m.text ?? m.caption ?? '';

/** Filtres du trigger : chat autorisé et mot-clé de début de message (sans tenir compte de la casse). */
export function correspondATelegram(msg: MessageTelegram, config: TelegramTriggerConfig): boolean {
    const chat = config.allowed_chat_id?.trim();
    if (chat && String(msg.chat.id) !== chat) return false;
    const debut = config.keyword_filter?.trim();
    if (debut && !texteDuMessage(msg).toLowerCase().startsWith(debut.toLowerCase())) return false;
    return true;
}

/** Données transmises au workflow : champs à plat pratiques (text, chat_id...) + le message complet. */
export function construirePayloadTelegram(update: MiseAJourTelegram, msg: MessageTelegram): Record<string, unknown> {
    return {
        type: 'telegram',
        update_id: update.update_id,
        text: texteDuMessage(msg),
        chat_id: String(msg.chat.id),
        chat_type: msg.chat.type ?? null,
        username: msg.from?.username ?? null,
        first_name: msg.from?.first_name ?? null,
        message: {
            id: msg.message_id,
            text: texteDuMessage(msg),
            from: msg.from,
            chat: msg.chat,
            date: msg.date,
        },
    };
}

/** Message d'erreur lisible pour une réponse d'erreur de l'API Telegram. */
export function erreurTelegram(code: number, description?: string): Error {
    if (code === 401) return new Error('Telegram : jeton du bot invalide. Vérifiez le credential Telegram.');
    if (code === 409) {
        return new Error('Telegram : impossible de lire les messages (un webhook est actif pour ce bot, ou un autre programme lit les mêmes messages).');
    }
    if (code === 429) return new Error('Telegram : trop de requêtes, nouvelle tentative à la prochaine vérification.');
    return new Error(`Telegram : erreur ${code}${description ? ` (${masquerJeton(description).slice(0, 120)})` : ''}`);
}

async function jetonDuBot(credentialId: string): Promise<string> {
    const cred = await prisma.credential.findUnique({ where: { id: credentialId } });
    if (!cred || cred.type !== 'telegram') throw new Error('Credential Telegram introuvable');
    const jeton = (JSON.parse(decrypt(cred.encrypted_data)) as { token?: string }).token;
    if (!jeton) throw new Error('Le credential Telegram ne contient pas de jeton (« token »)');
    return jeton;
}

async function getUpdates(jeton: string, parametres: Record<string, string>): Promise<MiseAJourTelegram[]> {
    const url = `${API_TELEGRAM}/bot${jeton}/getUpdates?${new URLSearchParams(parametres)}`;
    let res: Response;
    try {
        res = await fetch(url);
    } catch {
        throw new Error('Telegram : service injoignable, nouvelle tentative à la prochaine vérification.');
    }
    const data = await res.json().catch(() => ({})) as { ok?: boolean; result?: MiseAJourTelegram[]; error_code?: number; description?: string };
    if (!res.ok || !data.ok) throw erreurTelegram(data.error_code ?? res.status, data.description);
    return data.result ?? [];
}

type TriggerTelegram = { id: string; workflow_id: string; config: unknown; cursor: string | null; credential_id: string | null };
type Emetteur = (payload: Record<string, unknown>, externalId?: string) => Promise<DispatchResult | void>;

export async function checkTelegram(trigger: TriggerTelegram, emettre: Emetteur): Promise<void> {
    if (!trigger.credential_id) {
        await writeLog(trigger.workflow_id, 'error', 'Trigger Telegram : credential manquant', { trigger_id: trigger.id });
        return;
    }
    const config = (trigger.config ?? {}) as TelegramTriggerConfig;

    try {
        const jeton = await jetonDuBot(trigger.credential_id);
        const precedent = trigger.cursor !== null && trigger.cursor !== '' ? Number(trigger.cursor) : NaN;

        // Première lecture : option pour ignorer les messages arrivés avant l'activation
        if (Number.isNaN(precedent) && config.skip_pending) {
            const dernier = await getUpdates(jeton, { offset: '-1', limit: '1', timeout: '0' });
            const id = dernier.length ? dernier[dernier.length - 1].update_id : 0;
            await prisma.trigger.update({ where: { id: trigger.id }, data: { cursor: String(id), last_checked_at: new Date() } });
            await writeLog(trigger.workflow_id, 'info', 'Trigger Telegram initialisé — les messages en attente sont ignorés', { trigger_id: trigger.id });
            return;
        }

        const offset = Number.isNaN(precedent) ? 0 : precedent + 1;
        const mises = (await getUpdates(jeton, {
            offset: String(offset),
            limit: String(LIMITE_PAR_LECTURE),
            timeout: '0',
            allowed_updates: JSON.stringify(['message', 'channel_post']),
        })).sort((a, b) => a.update_id - b.update_id);

        let dernierTraite: number | null = null;
        for (const update of mises) {
            const msg = update.message ?? update.channel_post;
            if (msg && correspondATelegram(msg, config)) {
                const resultat = await emettre(construirePayloadTelegram(update, msg), `telegram_${update.update_id}`);
                // Surcharge : on s'arrête avant ce message, il sera relu à la prochaine vérification
                if (resultat && !resultat.accepted && resultat.reason === 'limit') break;
            }
            dernierTraite = update.update_id;   // aussi pour les messages filtrés : inutile de les relire
        }

        if (dernierTraite !== null) {
            await prisma.trigger.update({
                where: { id: trigger.id },
                data: { cursor: String(dernierTraite), last_checked_at: new Date() },
            });
        }
    } catch (err) {
        await writeLog(trigger.workflow_id, 'error', masquerJeton((err as Error).message), { trigger_id: trigger.id });
    }
}
