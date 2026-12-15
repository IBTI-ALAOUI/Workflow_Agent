import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// La lecture de la boîte dépend de Prisma, du logger, de l'authentification Google et de l'API Gmail (fetch) :
// on les remplace par des doubles pour ne tester que la logique de lecture.
const prismaMock = vi.hoisted(() => ({ trigger: { update: vi.fn(), findUnique: vi.fn() } }));
vi.mock('../lib/prisma', () => ({ prisma: prismaMock }));
vi.mock('../lib/logger', () => ({ writeLog: vi.fn() }));
vi.mock('../lib/googleAuth', () => ({
    ensureFreshGoogleToken: vi.fn().mockResolvedValue('jeton-de-test'),
    googleHttpError: (service: string, status: number) => new Error(`${service} ${status}`),
}));

import { checkGmail } from '../triggers/gmail';
import { writeLog } from '../lib/logger';

const b64 = (s: string) => Buffer.from(s, 'utf-8').toString('base64url');

function message(id: string, from: string, subject: string, labels: string[] = ['INBOX'], corps = 'Contenu') {
    return {
        id, threadId: `th-${id}`, labelIds: labels, snippet: corps, internalDate: '1700000000000',
        payload: {
            mimeType: 'text/plain', body: { data: b64(corps) },
            headers: [
                { name: 'From', value: from }, { name: 'Subject', value: subject },
                { name: 'Date', value: 'Tue, 14 Nov 2023' }, { name: 'To', value: 'moi@exemple.fr' },
            ],
        },
    };
}

/** Simule l'API Gmail : chaque route retourne la réponse préparée par le test. */
function simulerGmail(routes: Record<string, () => { status?: number; body: unknown }>) {
    const appels: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
        const u = new URL(url);
        const chemin = u.pathname.replace('/gmail/v1', '') + u.search;
        appels.push(chemin);
        const cle = Object.keys(routes).find(k => chemin.startsWith(k));
        if (!cle) return { ok: false, status: 404, text: async () => 'inconnu', json: async () => ({}) };
        const { status = 200, body } = routes[cle]();
        return { ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) };
    }));
    return appels;
}

const declencheur = vi.fn().mockResolvedValue(undefined);
const trigger = (config: object = {}, cursor: string | null = '100') =>
    ({ id: 't1', workflow_id: 'w1', config, cursor, credential_id: 'cred-1' });

const historique = (historyId: string, entrees: { id: string; messages: string[] }[], extra: object = {}) => () => ({
    body: {
        historyId,
        history: entrees.map(e => ({ id: e.id, messagesAdded: e.messages.map(m => ({ message: { id: m } })) })),
        ...extra,
    },
});

beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.trigger.update.mockResolvedValue({});
    prismaMock.trigger.findUnique.mockResolvedValue({ cursor: '100' });
});
afterEach(() => vi.unstubAllGlobals());

describe('checkGmail', () => {
    it('sans credential, journalise une erreur et n\'appelle pas Gmail', async () => {
        const appels = simulerGmail({});
        await checkGmail({ ...trigger(), credential_id: null }, declencheur);
        expect(appels).toHaveLength(0);
        expect(writeLog).toHaveBeenCalledWith('w1', 'error', expect.stringContaining('credential manquant'), expect.anything());
    });

    it('à la première lecture, enregistre le curseur sans traiter les emails existants', async () => {
        simulerGmail({ '/users/me/profile': () => ({ body: { historyId: '555', emailAddress: 'moi@exemple.fr' } }) });
        await checkGmail(trigger({}, null), declencheur);
        expect(prismaMock.trigger.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ cursor: '555' }) }));
        expect(declencheur).not.toHaveBeenCalled();
    });

    it('émet un événement par nouvel email et avance le curseur après traitement', async () => {
        simulerGmail({
            '/users/me/history': historique('120', [{ id: '110', messages: ['m1', 'm2'] }]),
            '/users/me/messages/m1': () => ({ body: message('m1', 'alice@client.fr', 'Devis') }),
            '/users/me/messages/m2': () => ({ body: message('m2', 'bob@autre.fr', 'Facture') }),
        });
        await checkGmail(trigger(), declencheur);

        expect(declencheur).toHaveBeenCalledTimes(2);
        expect(declencheur).toHaveBeenCalledWith('t1', expect.objectContaining({
            type: 'gmail', message_id: 'm1', from: 'alice@client.fr', subject: 'Devis', text: 'Contenu', to: 'moi@exemple.fr',
        }));
        // L'adresse de l'expéditeur est fournie séparément (colonne « from_email » possible dans Google Sheets)
        expect(declencheur.mock.calls[0][1]).toMatchObject({ from_email: 'alice@client.fr', from_name: '' });
        expect(prismaMock.trigger.update).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ cursor: '120' }) }));
    });

    it('applique les filtres expéditeur et mot-clé', async () => {
        simulerGmail({
            '/users/me/history': historique('120', [{ id: '110', messages: ['m1', 'm2'] }]),
            '/users/me/messages/m1': () => ({ body: message('m1', 'alice@client.fr', 'Devis', ['INBOX'], 'Je veux un devis') }),
            '/users/me/messages/m2': () => ({ body: message('m2', 'alice@client.fr', 'Bonjour', ['INBOX'], 'Rien de spécial') }),
        });
        await checkGmail(trigger({ filter_from: 'alice@', keyword: 'devis' }), declencheur);
        expect(declencheur).toHaveBeenCalledTimes(1);
        expect(declencheur.mock.calls[0][1]).toMatchObject({ message_id: 'm1' });
    });

    it('filtre par libellé en résolvant son nom', async () => {
        simulerGmail({
            '/users/me/labels': () => ({ body: { labels: [{ id: 'Label_7', name: 'Clients' }] } }),
            '/users/me/history': historique('120', [{ id: '110', messages: ['m1', 'm2'] }]),
            '/users/me/messages/m1': () => ({ body: message('m1', 'a@b.fr', 'Avec libellé', ['INBOX', 'Label_7']) }),
            '/users/me/messages/m2': () => ({ body: message('m2', 'a@b.fr', 'Sans libellé', ['INBOX']) }),
        });
        await checkGmail(trigger({ filter_label: 'clients' }), declencheur);
        expect(declencheur).toHaveBeenCalledTimes(1);
        expect(declencheur.mock.calls[0][1]).toMatchObject({ message_id: 'm1' });
    });

    it('signale un libellé inexistant sans rien traiter', async () => {
        const appels = simulerGmail({ '/users/me/labels': () => ({ body: { labels: [] } }) });
        await checkGmail(trigger({ filter_label: 'Fantôme' }), declencheur);
        expect(declencheur).not.toHaveBeenCalled();
        expect(appels.some(a => a.startsWith('/users/me/history'))).toBe(false);
        expect(writeLog).toHaveBeenCalledWith('w1', 'error', expect.stringContaining('Fantôme'), expect.anything());
    });

    it('ignore brouillons, corbeille et spam', async () => {
        simulerGmail({
            '/users/me/history': historique('120', [{ id: '110', messages: ['m1'] }]),
            '/users/me/messages/m1': () => ({ body: message('m1', 'a@b.fr', 'Spam', ['SPAM']) }),
        });
        await checkGmail(trigger(), declencheur);
        expect(declencheur).not.toHaveBeenCalled();
    });

    it('lit toutes les pages de l\'historique', async () => {
        let page = 0;
        simulerGmail({
            '/users/me/history': () => (page++ === 0
                ? historique('120', [{ id: '110', messages: ['m1'] }], { nextPageToken: 'p2' })()
                : historique('130', [{ id: '125', messages: ['m2'] }])()),
            '/users/me/messages/m1': () => ({ body: message('m1', 'a@b.fr', 'Un') }),
            '/users/me/messages/m2': () => ({ body: message('m2', 'a@b.fr', 'Deux') }),
        });
        await checkGmail(trigger(), declencheur);
        expect(declencheur).toHaveBeenCalledTimes(2);
        expect(prismaMock.trigger.update).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ cursor: '130' }) }));
    });

    it('respecte max_results : le curseur s\'arrête avant les messages restants', async () => {
        simulerGmail({
            '/users/me/history': historique('150', [
                { id: '110', messages: ['m1'] }, { id: '120', messages: ['m2'] }, { id: '130', messages: ['m3'] },
            ]),
            '/users/me/messages/m1': () => ({ body: message('m1', 'a@b.fr', 'Un') }),
            '/users/me/messages/m2': () => ({ body: message('m2', 'a@b.fr', 'Deux') }),
        });
        await checkGmail(trigger({ max_results: 2 }), declencheur);
        expect(declencheur).toHaveBeenCalledTimes(2);
        expect(prismaMock.trigger.update).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ cursor: '120' }) }));
    });

    it('ne fait pas avancer le curseur en cas de quota dépassé (429) : la lecture suivante réessaie', async () => {
        simulerGmail({
            '/users/me/history': historique('120', [{ id: '110', messages: ['m1'] }]),
            '/users/me/messages/m1': () => ({ status: 429, body: {} }),
        });
        await checkGmail(trigger(), declencheur);
        expect(declencheur).not.toHaveBeenCalled();
        expect(prismaMock.trigger.update).not.toHaveBeenCalled();
    });

    it('réinitialise le curseur quand l\'historique a expiré (404)', async () => {
        simulerGmail({ '/users/me/history': () => ({ status: 404, body: {} }) });
        await checkGmail(trigger(), declencheur);
        expect(prismaMock.trigger.update).toHaveBeenCalledWith({ where: { id: 't1' }, data: { cursor: null } });
    });

    it('en cas de surcharge (limite d\'exécutions), ne fait pas avancer le curseur et s\'arrête', async () => {
        simulerGmail({
            '/users/me/history': historique('120', [{ id: '110', messages: ['m1', 'm2'] }]),
            '/users/me/messages/m1': () => ({ body: message('m1', 'a@b.fr', 'Un') }),
            '/users/me/messages/m2': () => ({ body: message('m2', 'a@b.fr', 'Deux') }),
        });
        declencheur.mockResolvedValueOnce({ accepted: false, reason: 'limit' });

        await checkGmail(trigger(), declencheur);

        expect(declencheur).toHaveBeenCalledTimes(1);   // m2 n'est pas tenté
        expect(prismaMock.trigger.update).not.toHaveBeenCalled();
    });

    it('fournit l\'adresse et le nom de l\'expéditeur séparément', async () => {
        simulerGmail({
            '/users/me/history': historique('120', [{ id: '110', messages: ['m1'] }]),
            '/users/me/messages/m1': () => ({ body: message('m1', 'Alaoui Ibtissam <Alaouiibtissam77@Gmail.com>', 'TEST2') }),
        });
        await checkGmail(trigger(), declencheur);
        expect(declencheur.mock.calls[0][1]).toMatchObject({
            from: 'Alaoui Ibtissam <Alaouiibtissam77@Gmail.com>', from_email: 'alaouiibtissam77@gmail.com', from_name: 'Alaoui Ibtissam',
        });
    });
});
