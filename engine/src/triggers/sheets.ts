/**
 * Détection des nouvelles lignes d'une feuille Google Sheets (API Sheets v4, lecture seule).
 * Le curseur est le numéro de la dernière ligne traitée (1 = première ligne de la feuille).
 * Les nouvelles lignes doivent être ajoutées à la fin de la feuille : insérer ou supprimer des lignes
 * au-dessus du curseur décale la numérotation.
 */
import { extraireIdClasseur } from '@workflow/shared';
import { prisma } from '../lib/prisma';
import { writeLog } from '../lib/logger';
import { ensureFreshGoogleToken, googleHttpError } from '../lib/googleAuth';
import type { DispatchResult } from './types';

export interface SheetsTriggerConfig {
    spreadsheet_id?: string;
    /** Nom de l'onglet ; par défaut, le premier onglet du classeur. */
    sheet_name?: string;
    /** La première ligne contient les noms de colonnes (défaut : oui). */
    header_row?: boolean;
    /** À l'activation, traite aussi les lignes déjà présentes (défaut : non, seules les nouvelles comptent). */
    process_existing?: boolean;
    /** Nombre maximal de lignes traitées par vérification (défaut 20, maximum 100). */
    max_rows?: number;
}

const SHEETS_API = process.env.SHEETS_API_URL || 'https://sheets.googleapis.com/v4';
const COLONNE_MAX = 'ZZ';

// ─── Fonctions pures ───────────────────────────────────────────────────────────

/** 0 -> A, 25 -> Z, 26 -> AA... */
export function lettreDeColonne(index: number): string {
    let n = index;
    let lettre = '';
    do {
        lettre = String.fromCharCode(65 + (n % 26)) + lettre;
        n = Math.floor(n / 26) - 1;
    } while (n >= 0);
    return lettre;
}

/**
 * Noms de colonnes : l'en-tête de la feuille, sinon la lettre de la colonne (A, B...).
 * Un nom vide prend la lettre ; un nom en double reçoit un suffixe (« date », « date_2 »).
 */
export function nomsDeColonnes(entetes: string[] | null, nombre: number): string[] {
    const vus = new Map<string, number>();
    return Array.from({ length: nombre }, (_, i) => {
        const brut = (entetes?.[i] ?? '').trim() || lettreDeColonne(i);
        const n = (vus.get(brut) ?? 0) + 1;
        vus.set(brut, n);
        return n === 1 ? brut : `${brut}_${n}`;
    });
}

/** Une ligne devient un objet { colonne: valeur }. Les cellules manquantes en fin de ligne valent « ». */
export function ligneVersObjet(valeurs: string[], entetes: string[] | null): Record<string, string> {
    const largeur = Math.max(valeurs.length, entetes?.length ?? 0);
    const noms = nomsDeColonnes(entetes, largeur);
    return Object.fromEntries(noms.map((nom, i) => [nom, valeurs[i] ?? '']));
}

export const ligneEstVide = (valeurs: string[] | undefined): boolean => !valeurs || valeurs.every(v => String(v).trim() === '');

export interface PlanLignes {
    /** Lignes à émettre, avec leur numéro dans la feuille. */
    lignes: { numero: number; valeurs: string[] }[];
    /** Numéro de la dernière ligne examinée (nouveau curseur si tout est traité). */
    dernierNumero: number;
}

/** Découpe les lignes lues après le curseur : ignore les lignes vides, limite le nombre par vérification. */
export function planifierLignes(lues: string[][], curseur: number, max: number): PlanLignes {
    const lignes: PlanLignes['lignes'] = [];
    let dernierNumero = curseur;
    for (let i = 0; i < lues.length; i++) {
        if (lignes.length >= max) break;
        const numero = curseur + 1 + i;
        dernierNumero = numero;
        if (!ligneEstVide(lues[i])) lignes.push({ numero, valeurs: lues[i].map(String) });
    }
    return { lignes, dernierNumero };
}

const plage = (onglet: string, debut: string): string =>
    encodeURIComponent(`'${onglet.replace(/'/g, "''")}'!${debut}`);

// ─── Lecture via l'API ─────────────────────────────────────────────────────────

async function lireValeurs(classeur: string, jeton: string, plageEncodee: string): Promise<string[][]> {
    const res = await fetch(`${SHEETS_API}/spreadsheets/${encodeURIComponent(classeur)}/values/${plageEncodee}?valueRenderOption=FORMATTED_VALUE`, {
        headers: { Authorization: `Bearer ${jeton}` },
    });
    if (!res.ok) {
        const erreur = googleHttpError('Google Sheets', res.status, await res.text());
        throw res.status === 403 || res.status === 404
            ? new Error(`${erreur.message} Vérifiez l'identifiant du classeur, le nom de l'onglet et que le classeur est accessible au compte Google connecté.`)
            : erreur;
    }
    return ((await res.json()) as { values?: string[][] }).values ?? [];
}

async function premierOnglet(classeur: string, jeton: string): Promise<string> {
    const res = await fetch(`${SHEETS_API}/spreadsheets/${encodeURIComponent(classeur)}?fields=sheets.properties.title`, {
        headers: { Authorization: `Bearer ${jeton}` },
    });
    if (!res.ok) throw googleHttpError('Google Sheets', res.status, await res.text());
    const titre = ((await res.json()) as { sheets?: { properties: { title: string } }[] }).sheets?.[0]?.properties.title;
    if (!titre) throw new Error('Google Sheets : ce classeur ne contient aucun onglet.');
    return titre;
}

type TriggerSheets = { id: string; workflow_id: string; config: unknown; cursor: string | null; credential_id: string | null };
type Emetteur = (payload: Record<string, unknown>, externalId?: string) => Promise<DispatchResult | void>;

export async function checkSheets(trigger: TriggerSheets, emettre: Emetteur): Promise<void> {
    const config = (trigger.config ?? {}) as SheetsTriggerConfig;
    const classeur = extraireIdClasseur(config.spreadsheet_id);   // accepte aussi l'adresse complète du classeur
    if (!trigger.credential_id || !classeur) {
        await writeLog(trigger.workflow_id, 'error',
            'Trigger Google Sheets : credential ou identifiant de classeur manquant', { trigger_id: trigger.id });
        return;
    }
    const avecEntete = config.header_row !== false;
    const max = Math.min(Math.max(config.max_rows || 20, 1), 100);

    try {
        const jeton = await ensureFreshGoogleToken(trigger.credential_id);
        const onglet = config.sheet_name?.trim() || await premierOnglet(classeur, jeton);
        const ligneEntete = avecEntete ? 1 : 0;   // dernière ligne qui n'est pas une donnée

        let curseur = trigger.cursor !== null && trigger.cursor !== '' ? Number(trigger.cursor) : NaN;
        if (Number.isNaN(curseur)) {
            // Première lecture : on mémorise la fin de la feuille, sauf demande de traiter l'existant
            const toutes = await lireValeurs(classeur, jeton, plage(onglet, `A1:${COLONNE_MAX}`));
            curseur = config.process_existing ? ligneEntete : Math.max(toutes.length, ligneEntete);
            await prisma.trigger.update({ where: { id: trigger.id }, data: { cursor: String(curseur), last_checked_at: new Date() } });
            await writeLog(trigger.workflow_id, 'info',
                config.process_existing
                    ? 'Trigger Google Sheets initialisé — les lignes existantes seront traitées'
                    : 'Trigger Google Sheets initialisé — les lignes existantes ne seront pas traitées',
                { trigger_id: trigger.id, derniere_ligne: curseur });
            if (!config.process_existing) return;
        }
        curseur = Math.max(curseur, ligneEntete);

        const lues = await lireValeurs(classeur, jeton, plage(onglet, `A${curseur + 1}:${COLONNE_MAX}`));
        if (lues.length === 0) return;
        const entetes = avecEntete ? (await lireValeurs(classeur, jeton, plage(onglet, `A1:${COLONNE_MAX}1`)))[0] ?? [] : null;

        const plan = planifierLignes(lues, curseur, max);
        let dernierTraite = curseur;
        for (let numero = curseur + 1; numero <= plan.dernierNumero; numero++) {
            const ligne = plan.lignes.find(l => l.numero === numero);
            if (ligne) {
                const resultat = await emettre({
                    type: 'google_sheets',
                    spreadsheet_id: classeur,
                    sheet_name: onglet,
                    row_number: ligne.numero,
                    row: ligneVersObjet(ligne.valeurs, entetes),
                    values: ligne.valeurs,
                    text: ligne.valeurs.filter(v => v !== '').join(' | '),
                }, `sheets_${onglet}_${ligne.numero}`);
                if (resultat && !resultat.accepted && resultat.reason === 'limit') break;   // surcharge : cette ligne sera relue à la prochaine vérification
            }
            dernierTraite = numero;   // les lignes vides font avancer le curseur sans rien émettre
        }

        if (dernierTraite > curseur) {
            await prisma.trigger.update({ where: { id: trigger.id }, data: { cursor: String(dernierTraite), last_checked_at: new Date() } });
        }
    } catch (err) {
        await writeLog(trigger.workflow_id, 'error', `Trigger Google Sheets : ${(err as Error).message}`, { trigger_id: trigger.id });
    }
}
