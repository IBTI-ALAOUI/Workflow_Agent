import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const prismaMock = vi.hoisted(() => ({
    trigger: { update: vi.fn() },
    credential: { findUnique: vi.fn() },
}));
vi.mock('../lib/prisma', () => ({ prisma: prismaMock }));
vi.mock('../lib/logger', () => ({ writeLog: vi.fn() }));
vi.mock('../lib/crypto', () => ({ decrypt: vi.fn(() => JSON.stringify({ token: '123456:ABC-secret' })) }));

import {
    checkTelegram, construirePayloadTelegram, correspondATelegram, erreurTelegram, masquerJeton, type MessageTelegram,
} from '../triggers/telegram';
import { writeLog } from '../lib/logger';

const message = (over: Partial<MessageTelegram> = {}): MessageTelegram => ({
    message_id: 5, text: '/devis Bonjour', date: 1700000000,
    from: { id: 9, first_name: 'Alice', username: 'alice' },
    chat: { id: 42, type: 'private' },
    ...over,
});

describe('correspondATelegram', () => {
    it('accepte tout sans filtre', () => {
        expect(correspondATelegram(message(), {})).toBe(true);
        expect(correspondATelegram(message(), { allowed_chat_id: ' ', keyword_filter: '' })).toBe(true);
    });

    it('n\'accepte que le chat autorisé', () => {
        expect(correspondATelegram(message(), { allowed_chat_id: '42' })).toBe(true);
        expect(correspondATelegram(message(), { allowed_chat_id: '43' })).toBe(false);
    });

    it('filtre sur le début du message, sans tenir compte de la casse', () => {
        expect(correspondATelegram(message(), { keyword_filter: '/DEVIS' })).toBe(true);
        expect(correspondATelegram(message(), { keyword_filter: '/facture' })).toBe(false);
        expect(correspondATelegram(message({ text: undefined, caption: '/devis photo' }), { keyword_filter: '/devis' })).toBe(true);
    });
});

describe('construirePayloadTelegram', () => {
    it('met à plat les champs utiles et garde le message complet', () => {
        const p = construirePayloadTelegram({ update_id: 77, message: message() }, message());
        expect(p).toMatchObject({
            type: 'telegram', update_id: 77, text: '/devis Bonjour', chat_id: '42', username: 'alice', first_name: 'Alice',
            message: { id: 5, text: '/devis Bonjour', chat: { id: 42, type: 'private' } },
        });
    });

    it('tolère un expéditeur absent (message de canal)', () => {
        const p = construirePayloadTelegram({ update_id: 1 }, message({ from: undefined }));
        expect(p.username).toBeNull();
    });
});

describe('sécurité du jeton', () => {
    it('masque le jeton du bot dans les textes', () => {
        expect(masquerJeton('GET https://api.telegram.org/bot123456:ABC-secret/getUpdates')).not.toContain('ABC-secret');
        expect(masquerJeton('rien à masquer')).toBe('rien à masquer');
    });

    it('explique les erreurs courantes sans exposer de détail technique', () => {
        expect(erreurTelegram(401).message).toContain('jeton du bot invalide');
        expect(erreurTelegram(409).message).toContain('webhook');
        expect(erreurTelegram(429).message).toContain('trop de requêtes');
        expect(erreurTelegram(500, 'Bad bot123456:ABC-secret').message).not.toContain('ABC-secret');
    });
});

// ─── Lecture complète avec une fausse API Telegram ─────────────────────────────

const declencheur = vi.fn().mockResolvedValue({ accepted: true, runId: 'r' });
const trigger = (config: object = {}, cursor: string | null = '100') =>
    ({ id: 't1', workflow_id: 'w1', config, cursor, credential_id: 'cred-1' });

/** Simule getUpdates ; retourne la liste des adresses appelées. */
function simulerTelegram(reponses: (() => { status?: number; body: unknown })[]) {
    const appels: string[] = [];
    let i = 0;
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
        appels.push(url);
        const { status = 200, body } = reponses[Math.min(i++, reponses.length - 1)]();
        return { ok: status < 400, status, json: async () => body };
    }));
    return appels;
}
const ok = (...updates: object[]) => () => ({ body: { ok: true, result: updates } });
const upd = (id: number, over: Partial<MessageTelegram> = {}) => ({ update_id: id, message: message({ message_id: id, ...over }) });

beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.credential.findUnique.mockResolvedValue({ type: 'telegram', encrypted_data: 'x' });
    prismaMock.trigger.update.mockResolvedValue({});
});
afterEach(() => vi.unstubAllGlobals());

describe('checkTelegram', () => {
    it('sans credential, journalise une erreur', async () => {
        const appels = simulerTelegram([ok()]);
        await checkTelegram({ ...trigger(), credential_id: null }, declencheur);
        expect(appels).toHaveLength(0);
        expect(writeLog).toHaveBeenCalledWith('w1', 'error', expect.stringContaining('credential manquant'), expect.anything());
    });

    it('demande les messages après le curseur, émet chacun avec un identifiant stable et avance le curseur', async () => {
        const appels = simulerTelegram([ok(upd(101), upd(102))]);
        await checkTelegram(trigger(), declencheur);

        expect(new URL(appels[0]).searchParams.get('offset')).toBe('101');
        expect(declencheur).toHaveBeenCalledTimes(2);
        expect(declencheur).toHaveBeenNthCalledWith(1, expect.objectContaining({ type: 'telegram', update_id: 101 }), 'telegram_101');
        expect(prismaMock.trigger.update).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ cursor: '102' }) }));
    });

    it('à la première lecture, traite les messages en attente (offset 0)', async () => {
        const appels = simulerTelegram([ok(upd(7))]);
        await checkTelegram(trigger({}, null), declencheur);
        expect(new URL(appels[0]).searchParams.get('offset')).toBe('0');
        expect(declencheur).toHaveBeenCalledTimes(1);
    });

    it('avec skip_pending, ignore les messages en attente et mémorise le dernier', async () => {
        const appels = simulerTelegram([ok(upd(90))]);
        await checkTelegram(trigger({ skip_pending: true }, null), declencheur);
        expect(new URL(appels[0]).searchParams.get('offset')).toBe('-1');
        expect(declencheur).not.toHaveBeenCalled();
        expect(prismaMock.trigger.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ cursor: '90' }) }));
    });

    it('filtre par chat et mot-clé mais fait quand même avancer le curseur', async () => {
        simulerTelegram([ok(upd(101, { text: '/devis A' }), upd(102, { text: 'bonjour' }), upd(103, { text: '/devis B', chat: { id: 99 } }))]);
        await checkTelegram(trigger({ allowed_chat_id: '42', keyword_filter: '/devis' }), declencheur);

        expect(declencheur).toHaveBeenCalledTimes(1);
        expect(declencheur.mock.calls[0][1]).toBe('telegram_101');
        expect(prismaMock.trigger.update).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ cursor: '103' }) }));
    });

    it('traite les messages dans l\'ordre des identifiants', async () => {
        simulerTelegram([ok(upd(103), upd(101), upd(102))]);
        await checkTelegram(trigger(), declencheur);
        expect(declencheur.mock.calls.map(c => c[1])).toEqual(['telegram_101', 'telegram_102', 'telegram_103']);
    });

    it('s\'arrête en cas de surcharge : le curseur reste avant le message refusé', async () => {
        simulerTelegram([ok(upd(101), upd(102), upd(103))]);
        declencheur.mockResolvedValueOnce({ accepted: true, runId: 'r' }).mockResolvedValueOnce({ accepted: false, reason: 'limit' });
        await checkTelegram(trigger(), declencheur);

        expect(declencheur).toHaveBeenCalledTimes(2);   // 101 accepté, 102 refusé, 103 jamais tenté
        expect(prismaMock.trigger.update).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ cursor: '101' }) }));
    });

    it('ne touche pas au curseur quand le premier message est refusé pour surcharge', async () => {
        simulerTelegram([ok(upd(101))]);
        declencheur.mockResolvedValueOnce({ accepted: false, reason: 'limit' });
        await checkTelegram(trigger(), declencheur);
        expect(prismaMock.trigger.update).not.toHaveBeenCalled();
    });

    it('ignore les mises à jour sans message (ex. modification) mais avance le curseur', async () => {
        simulerTelegram([ok({ update_id: 101 })]);
        await checkTelegram(trigger(), declencheur);
        expect(declencheur).not.toHaveBeenCalled();
        expect(prismaMock.trigger.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ cursor: '101' }) }));
    });

    it('journalise une erreur lisible (jeton invalide) sans jamais écrire le jeton', async () => {
        simulerTelegram([() => ({ status: 401, body: { ok: false, error_code: 401, description: 'Unauthorized' } })]);
        await checkTelegram(trigger(), declencheur);

        const [, niveau, texte] = (writeLog as any).mock.calls[0];
        expect(niveau).toBe('error');
        expect(texte).toContain('jeton du bot invalide');
        expect(JSON.stringify((writeLog as any).mock.calls)).not.toContain('ABC-secret');
        expect(prismaMock.trigger.update).not.toHaveBeenCalled();
    });

    it('signale un webhook actif (409) et un réseau coupé', async () => {
        simulerTelegram([() => ({ status: 409, body: { ok: false, error_code: 409 } })]);
        await checkTelegram(trigger(), declencheur);
        expect((writeLog as any).mock.calls[0][2]).toContain('webhook');

        vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('connect ECONNREFUSED api.telegram.org/bot123456:ABC-secret'); }));
        (writeLog as any).mockClear();
        await checkTelegram(trigger(), declencheur);
        expect((writeLog as any).mock.calls[0][2]).toContain('injoignable');
        expect(JSON.stringify((writeLog as any).mock.calls)).not.toContain('ABC-secret');
    });

    it('refuse un credential qui n\'est pas de type Telegram', async () => {
        prismaMock.credential.findUnique.mockResolvedValue({ type: 'smtp', encrypted_data: 'x' });
        simulerTelegram([ok()]);
        await checkTelegram(trigger(), declencheur);
        expect((writeLog as any).mock.calls[0][2]).toContain('introuvable');
    });
});
