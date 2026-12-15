import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const prismaMock = vi.hoisted(() => ({ trigger: { update: vi.fn() } }));
vi.mock('../lib/prisma', () => ({ prisma: prismaMock }));
vi.mock('../lib/logger', () => ({ writeLog: vi.fn() }));
vi.mock('../lib/googleAuth', () => ({
    ensureFreshGoogleToken: vi.fn().mockResolvedValue('jeton-de-test'),
    googleHttpError: (service: string, status: number) => new Error(`${service} ${status}.`),
}));

import {
    checkSheets, ligneEstVide, ligneVersObjet, lettreDeColonne, nomsDeColonnes, planifierLignes,
} from '../triggers/sheets';
import { writeLog } from '../lib/logger';

describe('lettreDeColonne', () => {
    it('numérote les colonnes comme Google Sheets', () => {
        expect([0, 1, 25, 26, 27, 51, 52, 701, 702].map(lettreDeColonne)).toEqual(['A', 'B', 'Z', 'AA', 'AB', 'AZ', 'BA', 'ZZ', 'AAA']);
    });
});

describe('nomsDeColonnes / ligneVersObjet', () => {
    it('utilise l\'en-tête, sinon la lettre de la colonne', () => {
        expect(nomsDeColonnes(['Nom', '', 'Email'], 3)).toEqual(['Nom', 'B', 'Email']);
        expect(nomsDeColonnes(null, 3)).toEqual(['A', 'B', 'C']);
    });

    it('rend les noms en double uniques', () => {
        expect(nomsDeColonnes(['date', 'date', 'date'], 3)).toEqual(['date', 'date_2', 'date_3']);
    });

    it('associe valeurs et colonnes, cellules manquantes en fin de ligne comprises', () => {
        expect(ligneVersObjet(['Alice'], ['Nom', 'Email'])).toEqual({ Nom: 'Alice', Email: '' });
        expect(ligneVersObjet(['a', 'b', 'c'], ['X'])).toEqual({ X: 'a', B: 'b', C: 'c' });
        expect(ligneVersObjet(['a', 'b'], null)).toEqual({ A: 'a', B: 'b' });
    });
});

describe('planifierLignes', () => {
    it('numérote les lignes à partir du curseur et ignore les lignes vides', () => {
        const plan = planifierLignes([['a'], [], ['  ', ''], ['d']], 5, 10);
        expect(plan.lignes).toEqual([{ numero: 6, valeurs: ['a'] }, { numero: 9, valeurs: ['d'] }]);
        expect(plan.dernierNumero).toBe(9);
    });

    it('limite le nombre de lignes émises et s\'arrête là', () => {
        const plan = planifierLignes([['a'], ['b'], ['c'], ['d']], 1, 2);
        expect(plan.lignes.map(l => l.numero)).toEqual([2, 3]);
        expect(plan.dernierNumero).toBe(3);
    });

    it('ne fait rien sans nouvelle ligne', () => {
        expect(planifierLignes([], 7, 10)).toEqual({ lignes: [], dernierNumero: 7 });
        expect(ligneEstVide(undefined)).toBe(true);
    });
});

// ─── Lecture complète avec une fausse API Sheets ───────────────────────────────

const declencheur = vi.fn().mockResolvedValue({ accepted: true, runId: 'r' });
const trigger = (config: object = {}, cursor: string | null = '3', credential: string | null = 'cred-1') =>
    ({ id: 't1', workflow_id: 'w1', config: { spreadsheet_id: 'classeur-1', sheet_name: 'Feuille 1', ...config }, cursor, credential_id: credential });

/**
 * Simule l'API : `feuille` est le contenu complet de l'onglet (ligne 1 = en-tête).
 * Une plage « A{n}:ZZ » retourne les lignes de n jusqu'à la fin, comme l'API réelle.
 */
function simulerSheets(feuille: string[][], options: { statut?: number } = {}) {
    const plages: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
        const u = new URL(url);
        if (options.statut) return { ok: false, status: options.statut, text: async () => '{}', json: async () => ({}) };
        if (!u.pathname.includes('/values/')) {
            return { ok: true, status: 200, json: async () => ({ sheets: [{ properties: { title: 'Premier onglet' } }] }) };
        }
        const plage = decodeURIComponent(u.pathname.split('/values/')[1]);
        plages.push(plage);
        const m = /!A(\d+):ZZ(\d+)?$/.exec(plage)!;
        const debut = Number(m[1]);
        const fin = m[2] ? Number(m[2]) : feuille.length;
        const values = feuille.slice(debut - 1, fin);
        return { ok: true, status: 200, json: async () => (values.length ? { values } : {}) };
    }));
    return plages;
}

const FEUILLE = [
    ['Nom', 'Email', 'Message'],      // 1 : en-tête
    ['Alice', 'a@x.fr', 'Bonjour'],   // 2
    ['Bob', 'b@x.fr', 'Salut'],       // 3
    ['Chloé', 'c@x.fr', 'Coucou'],    // 4
    [],                               // 5 : ligne vide
    ['Dan', 'd@x.fr'],                // 6 : cellule finale absente
];

beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.trigger.update.mockResolvedValue({});
    declencheur.mockResolvedValue({ accepted: true, runId: 'r' });
});
afterEach(() => vi.unstubAllGlobals());

describe('checkSheets', () => {
    it('sans credential ou sans classeur, journalise une erreur', async () => {
        const plages = simulerSheets(FEUILLE);
        await checkSheets(trigger({}, '3', null), declencheur);
        await checkSheets(trigger({ spreadsheet_id: '' }), declencheur);
        expect(plages).toHaveLength(0);
        expect(writeLog).toHaveBeenCalledTimes(2);
    });

    it('à la première lecture, mémorise la fin de la feuille sans traiter les lignes existantes', async () => {
        simulerSheets(FEUILLE);
        await checkSheets(trigger({}, null), declencheur);
        expect(declencheur).not.toHaveBeenCalled();
        expect(prismaMock.trigger.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ cursor: '6' }) }));
    });

    it('avec process_existing, traite les lignes déjà présentes après l\'en-tête', async () => {
        simulerSheets(FEUILLE);
        await checkSheets(trigger({ process_existing: true }, null), declencheur);
        expect(declencheur.mock.calls.map(c => c[0].row_number)).toEqual([2, 3, 4, 6]);
    });

    it('émet une ligne par nouvelle ligne, avec les colonnes nommées par l\'en-tête et un identifiant stable', async () => {
        simulerSheets(FEUILLE);
        await checkSheets(trigger({}, '3'), declencheur);

        expect(declencheur).toHaveBeenCalledTimes(2);   // lignes 4 et 6 (la 5 est vide)
        expect(declencheur).toHaveBeenNthCalledWith(1, expect.objectContaining({
            type: 'google_sheets', spreadsheet_id: 'classeur-1', sheet_name: 'Feuille 1', row_number: 4,
            row: { Nom: 'Chloé', Email: 'c@x.fr', Message: 'Coucou' }, values: ['Chloé', 'c@x.fr', 'Coucou'],
            text: 'Chloé | c@x.fr | Coucou',
        }), 'sheets_Feuille 1_4');
        expect(declencheur.mock.calls[1][0].row).toEqual({ Nom: 'Dan', Email: 'd@x.fr', Message: '' });
        expect(prismaMock.trigger.update).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ cursor: '6' }) }));
    });

    it('sans nouvelle ligne, ne change rien', async () => {
        simulerSheets(FEUILLE);
        await checkSheets(trigger({}, '6'), declencheur);
        expect(declencheur).not.toHaveBeenCalled();
        expect(prismaMock.trigger.update).not.toHaveBeenCalled();
    });

    it('nomme les colonnes A, B, C quand la feuille n\'a pas d\'en-tête', async () => {
        simulerSheets([['Alice', 'a@x.fr'], ['Bob', 'b@x.fr']]);
        await checkSheets(trigger({ header_row: false }, '1'), declencheur);
        expect(declencheur.mock.calls[0][0].row).toEqual({ A: 'Bob', B: 'b@x.fr' });
        expect(declencheur.mock.calls[0][0].row_number).toBe(2);
    });

    it('respecte max_rows : le reste est traité à la vérification suivante', async () => {
        simulerSheets(FEUILLE);
        await checkSheets(trigger({ max_rows: 1 }, '1'), declencheur);
        expect(declencheur).toHaveBeenCalledTimes(1);
        expect(prismaMock.trigger.update).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ cursor: '2' }) }));
    });

    it('s\'arrête en cas de surcharge : le curseur reste avant la ligne refusée', async () => {
        simulerSheets(FEUILLE);
        declencheur.mockResolvedValueOnce({ accepted: true, runId: 'r' }).mockResolvedValueOnce({ accepted: false, reason: 'limit' });
        await checkSheets(trigger({}, '1'), declencheur);

        expect(declencheur).toHaveBeenCalledTimes(2);   // lignes 2 (acceptée) et 3 (refusée)
        expect(prismaMock.trigger.update).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ cursor: '2' }) }));
    });

    it('utilise le premier onglet quand aucun nom n\'est donné, et met le nom entre apostrophes', async () => {
        const plages = simulerSheets(FEUILLE);
        await checkSheets(trigger({ sheet_name: '' }, '5'), declencheur);
        expect(plages[0]).toBe("'Premier onglet'!A6:ZZ");
        expect(declencheur.mock.calls[0][0].sheet_name).toBe('Premier onglet');

        const plagesApostrophe = simulerSheets(FEUILLE);
        await checkSheets(trigger({ sheet_name: "L'équipe" }, '5'), declencheur);
        expect(plagesApostrophe[0]).toBe("'L''équipe'!A6:ZZ");
    });

    it('explique un accès refusé ou un classeur introuvable, sans erreur non gérée', async () => {
        simulerSheets(FEUILLE, { statut: 404 });
        await checkSheets(trigger({}, '3'), declencheur);
        const texte = (writeLog as any).mock.calls[0][2] as string;
        expect(texte).toContain('Google Sheets');
        expect(texte).toContain('identifiant du classeur');
        expect(declencheur).not.toHaveBeenCalled();
    });

    it('accepte l\'adresse complète du classeur à la place de l\'identifiant', async () => {
        const plages = simulerSheets(FEUILLE);
        const adresse = 'https://docs.google.com/spreadsheets/d/classeur-1/edit?gid=0#gid=0';
        await checkSheets(trigger({ spreadsheet_id: adresse }, '3'), declencheur);

        expect(plages.length).toBeGreaterThan(0);   // le classeur a bien été trouvé avec son identifiant
        expect(declencheur.mock.calls[0][0].spreadsheet_id).toBe('classeur-1');
    });
});
