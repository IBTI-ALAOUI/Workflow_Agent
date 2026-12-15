import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../lib/googleAuth', () => ({
    ensureFreshGoogleToken: vi.fn().mockResolvedValue('jeton-de-test'),
    googleHttpError: (service: string, status: number) => new Error(`${service} ${status}.`),
}));

import { runSheetsAppendAgent } from '../agents/sheets_append';

const ID = '1uetKRhHUMx6vb3c9tqseN2Me0dZloKZehpNOsYbrYj8';
const credential = { access_token: 'x', refresh_token: 'y', expiry_date: 0 };

let appels: { url: string; corps: any }[];

beforeEach(() => {
    appels = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: any) => {
        appels.push({ url, corps: JSON.parse(init.body) });
        return { ok: true, status: 200, json: async () => ({ updates: { updatedRange: 'Feuille 1!A2:D2' } }), text: async () => '' };
    }));
});
afterEach(() => vi.unstubAllGlobals());

const config = (spreadsheet_id: string) => ({ spreadsheet_id, sheet_name: 'Feuille 1', columns: ['date', 'from', 'subject', 'snippet'] });
const email = { date: '2026-11-02', from: 'alice@exemple.fr', subject: 'Bonjour', snippet: 'Un extrait' };

describe('runSheetsAppendAgent — identifiant du classeur', () => {
    it('ajoute une ligne avec les colonnes demandées', async () => {
        const r = await runSheetsAppendAgent(config(ID), email, credential, 'cred-1');
        expect(appels[0].url).toContain(`/spreadsheets/${ID}/values/`);
        expect(appels[0].corps).toEqual({ values: [['2026-11-02', 'alice@exemple.fr', 'Bonjour', 'Un extrait']] });
        expect(r).toMatchObject({ spreadsheet_id: ID, sheet_name: 'Feuille 1', updated_range: 'Feuille 1!A2:D2' });
    });

    it('accepte l\'adresse complète du classeur collée à la place de l\'identifiant (cas réel)', async () => {
        const adresse = `https://docs.google.com/spreadsheets/d/${ID}/edit?gid=0#gid=0`;
        const r = await runSheetsAppendAgent(config(adresse), email, credential, 'cred-1');

        expect(appels[0].url).toContain(`/spreadsheets/${ID}/values/`);
        expect(appels[0].url).not.toContain('docs.google.com');
        expect(r.spreadsheet_id).toBe(ID);
    });

    it('refuse un identifiant vide ou des colonnes absentes', async () => {
        await expect(runSheetsAppendAgent(config('  '), email, credential, 'c')).rejects.toThrow('spreadsheet_id');
        await expect(runSheetsAppendAgent({ spreadsheet_id: ID, columns: [] }, email, credential, 'c')).rejects.toThrow('columns');
    });
});
