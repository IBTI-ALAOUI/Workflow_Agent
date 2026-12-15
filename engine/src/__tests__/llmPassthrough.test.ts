import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Exécution réelle du moteur avec un agent IA simulé : on vérifie ce que reçoit l'étape suivante.
const prismaMock = vi.hoisted(() => ({
    run: { findUnique: vi.fn(), update: vi.fn() },
    runStep: { create: vi.fn(), update: vi.fn(), findFirst: vi.fn() },
    credential: { findUnique: vi.fn() },
}));
const runLlmAgent = vi.hoisted(() => vi.fn());
vi.mock('../lib/prisma', () => ({ prisma: prismaMock }));
vi.mock('../lib/logger', () => ({ writeLog: vi.fn() }));
vi.mock('../lib/crypto', () => ({ decrypt: vi.fn() }));
vi.mock('../agents/llm', async (importOriginal) => ({ ...(await importOriginal<typeof import('../agents/llm')>()), runLlmAgent }));

import { WorkflowExecutor } from '../executor';
import { conserverEntree, fusionnerSortie, LONGUEUR_MAX_TEXTE } from '../lib/passthrough';
import { attenteDemandeeParGroq, buildPrompt, LONGUEUR_MAX_ENTREE, texteDEntree, tronquer } from '../agents/llm';

const SCHEMA = {
    type: 'object',
    properties: {
        importance: { type: 'enum', values: ['urgent', 'important', 'normal', 'faible'], required: true },
        category: { type: 'enum', values: ['client', 'facture', 'autre'], required: true },
        summary: { type: 'string', required: true },
    },
};

const EMAIL = {
    type: 'gmail', message_id: 'm1', date: 'Mon, 2 Nov 2026 14:40:00 +0100', from: 'Alice <alice@client.fr>', from_email: 'alice@client.fr',
    subject: 'Serveur en panne', snippet: 'Le serveur ne répond plus', text: 'Bonjour, le serveur ne répond plus.', body_html: '<p>' + 'x'.repeat(5000) + '</p>',
};

function preparer(config: object) {
    prismaMock.run.findUnique.mockResolvedValue({
        id: 'run-1', workflow_id: 'w1', trigger_id: 't1', trigger_payload: EMAIL, started_at: new Date(Date.now() - 50),
        workflow: {
            id: 'w1',
            agents: [{
                id: 'ia', name: 'Classer', type: 'llm', config, enabled: true, input_template: null, schema_output: SCHEMA,
                max_retries: 0, timeout_seconds: 5, credential_id: null, instructions: 'Classe cet email.',
            }],
            edges: [{ id: 'e', source_type: 'trigger', source_id: 't1', target_agent_id: 'ia', sort_order: 0, condition: null }],
        },
        trigger: { id: 't1' },
    });
}

const sortie = () => prismaMock.runStep.update.mock.calls.map(c => c[0].data).find((d: any) => d.status === 'success')?.output;

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true }));
    prismaMock.run.update.mockResolvedValue({});
    prismaMock.runStep.create.mockImplementation(async ({ data }: any) => ({ id: 's1', started_at: new Date(), ...data }));
    prismaMock.runStep.update.mockResolvedValue({});
    prismaMock.runStep.findFirst.mockResolvedValue(null);
    runLlmAgent.mockResolvedValue({
        text: '{"importance":"urgent","category":"client","summary":"Le serveur du client est en panne."}', model: 'm', provider: 'groq',
    });
});
afterEach(() => vi.unstubAllGlobals());

describe('agent IA — conservation des données de l\'étape précédente', () => {
    it('par défaut, la sortie contient la classification ET les données de l\'email (pour les écrire dans Sheets)', async () => {
        preparer({ provider: 'groq', model: 'm' });
        await new WorkflowExecutor().execute('run-1');

        expect(sortie()).toMatchObject({
            importance: 'urgent', category: 'client', summary: 'Le serveur du client est en panne.',
            date: EMAIL.date, from_email: 'alice@client.fr', subject: 'Serveur en panne', snippet: 'Le serveur ne répond plus',
        });
        expect(sortie()).not.toHaveProperty('body_html');   // champ volumineux jamais recopié
    });

    it('keep_input: false ne garde que les champs du schéma', async () => {
        preparer({ provider: 'groq', model: 'm', keep_input: false });
        await new WorkflowExecutor().execute('run-1');
        expect(Object.keys(sortie()).sort()).toEqual(['category', 'importance', 'summary']);
    });

    it('une réponse hors schéma (importance inconnue) est refusée comme avant', async () => {
        preparer({ provider: 'groq', model: 'm' });
        runLlmAgent.mockResolvedValue({ text: '{"importance":"critique","category":"client","summary":"x"}', model: 'm', provider: 'groq' });
        await new WorkflowExecutor().execute('run-1');
        expect(prismaMock.runStep.update.mock.calls.map(c => c[0].data.status)).toContain('failed');
    });

    it('l\'IA reçoit l\'expéditeur et le sujet de l\'email', async () => {
        preparer({ provider: 'groq', model: 'm' });
        await new WorkflowExecutor().execute('run-1');
        const entree = runLlmAgent.mock.calls[0][2];
        expect(texteDEntree(entree)).toContain('Expéditeur : Alice <alice@client.fr>');
        expect(texteDEntree(entree)).toContain('Sujet : Serveur en panne');
    });
});

describe('conserverEntree / fusionnerSortie', () => {
    it('le résultat de l\'IA l\'emporte sur un champ de même nom', () => {
        expect(fusionnerSortie({ subject: 'S', text: 'corps' }, { text: 'réponse IA', importance: 'normal' }, true))
            .toEqual({ subject: 'S', text: 'réponse IA', importance: 'normal' });
    });

    it('tronque les textes très longs et ignore body_html', () => {
        const r = conserverEntree({ body: 'a'.repeat(LONGUEUR_MAX_TEXTE + 500), body_html: '<p>x</p>', n: 3 });
        expect((r.body as string).length).toBe(LONGUEUR_MAX_TEXTE + 1);   // texte tronqué + « … »
        expect(r).not.toHaveProperty('body_html');
        expect(r.n).toBe(3);
    });

    it('ne conserve rien si on le demande', () => {
        expect(fusionnerSortie({ subject: 'S' }, { a: 1 }, false)).toEqual({ a: 1 });
    });
});

describe('texteDEntree — présentation des emails à l\'IA', () => {
    it('un texte simple (formulaire, Telegram) reste inchangé', () => {
        expect(texteDEntree({ text: 'Bonjour' })).toBe('Bonjour');
    });

    it('un email est présenté avec expéditeur, date, sujet puis contenu', () => {
        expect(texteDEntree({ from: 'A <a@b.fr>', subject: 'Sujet', date: 'lundi', text: 'Corps' }))
            .toBe('Expéditeur : A <a@b.fr>\nDate : lundi\nSujet : Sujet\n\nCorps');
    });

    it('sans champ text, l\'entrée est envoyée en JSON', () => {
        expect(texteDEntree({ a: 1 })).toBe('{\n  "a": 1\n}');
    });

    it('buildPrompt assemble consigne et entrée', () => {
        expect(buildPrompt('Classe.', { text: 'Salut' })).toBe('Classe.\n\n---\nEntrée :\nSalut');
    });
});

describe('troncature du texte envoyé à l\'IA (limite de jetons par minute)', () => {
    it('laisse intact un texte court', () => {
        expect(tronquer('Bonjour')).toBe('Bonjour');
        expect(tronquer('x'.repeat(LONGUEUR_MAX_ENTREE))).toHaveLength(LONGUEUR_MAX_ENTREE);
    });

    it('coupe un texte trop long et le signale', () => {
        const coupe = tronquer('a'.repeat(LONGUEUR_MAX_ENTREE + 500));
        expect(coupe.startsWith('a'.repeat(LONGUEUR_MAX_ENTREE))).toBe(true);
        expect(coupe).toContain('texte tronqué : 500 caractères omis');
    });

    it('un email énorme reste sous la limite, avec expéditeur et sujet conservés', () => {
        const prompt = texteDEntree({ from: 'Indeed <a@b.fr>', subject: 'Alerte emploi', text: 'offre '.repeat(20_000) });
        expect(prompt).toContain('Expéditeur : Indeed <a@b.fr>');
        expect(prompt).toContain('Sujet : Alerte emploi');
        expect(prompt.length).toBeLessThan(LONGUEUR_MAX_ENTREE + 300);
    });

    it('applique aussi la limite à une entrée sans texte (JSON)', () => {
        expect(texteDEntree({ donnees: 'z'.repeat(20_000) }).length).toBeLessThan(LONGUEUR_MAX_ENTREE + 100);
    });
});

describe('attente demandée par Groq (erreur 429)', () => {
    it('lit les secondes, millisecondes et minutes', () => {
        expect(attenteDemandeeParGroq('Rate limit reached. Please try again in 12.1275s. Need more tokens?')).toBe(12128);
        expect(attenteDemandeeParGroq('Please try again in 180ms')).toBe(180);
        expect(attenteDemandeeParGroq('Please try again in 1m2.5s')).toBe(62500);
    });

    it('renvoie null sans indication de délai', () => {
        expect(attenteDemandeeParGroq('Request too large for model')).toBeNull();
    });
});
