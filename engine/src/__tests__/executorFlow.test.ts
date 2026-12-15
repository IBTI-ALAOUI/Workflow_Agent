import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Exécution réelle du moteur sur un graphe : seuls la base, le journal et la diffusion HTTP sont simulés.
const prismaMock = vi.hoisted(() => ({
    run: { findUnique: vi.fn(), update: vi.fn() },
    runStep: { create: vi.fn(), update: vi.fn(), findFirst: vi.fn() },
    credential: { findUnique: vi.fn() },
}));
vi.mock('../lib/prisma', () => ({ prisma: prismaMock }));
vi.mock('../lib/logger', () => ({ writeLog: vi.fn() }));
vi.mock('../lib/crypto', () => ({ decrypt: vi.fn() }));

import { WorkflowExecutor } from '../executor';

const agent = (id: string, type: string, config: object, over: object = {}) => ({
    id, name: `Agent ${id}`, type, config, enabled: true, input_template: null, schema_output: null,
    max_retries: 0, timeout_seconds: 5, credential_id: null, instructions: null, ...over,
});
const lien = (source_type: 'trigger' | 'agent', source_id: string, target: string, order = 0, condition: string | null = null) =>
    ({ id: `${source_id}-${target}`, source_type, source_id, target_agent_id: target, sort_order: order, condition });

/** Prépare la base simulée pour un run : trigger « t1 », payload { nom: 'Alice' }. */
function preparer(agents: object[], edges: object[], payload: object = { nom: 'Alice' }) {
    prismaMock.run.findUnique.mockResolvedValue({
        id: 'run-1', workflow_id: 'w1', trigger_id: 't1', trigger_payload: payload, started_at: new Date(Date.now() - 50),
        workflow: { id: 'w1', agents, edges }, trigger: { id: 't1' },
    });
}

const etapes = () => prismaMock.runStep.update.mock.calls.map(c => c[0].data);

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true }));   // diffusion SSE vers l'API : ignorée
    prismaMock.run.update.mockResolvedValue({});
    let n = 0;
    prismaMock.runStep.create.mockImplementation(async ({ data }: any) => ({ id: `s${++n}`, started_at: new Date(), ...data }));
    prismaMock.runStep.update.mockResolvedValue({});
    prismaMock.runStep.findFirst.mockResolvedValue(null);
});
afterEach(() => vi.unstubAllGlobals());

describe('WorkflowExecutor — parcours du graphe', () => {
    it('exécute l\'agent relié directement au trigger avec le payload en entrée (bug : il était ignoré)', async () => {
        preparer([agent('a1', 'set_data', { data: { salutation: 'Bonjour {{nom}}' } })], [lien('trigger', 't1', 'a1')]);

        await new WorkflowExecutor().execute('run-1');

        expect(prismaMock.runStep.create).toHaveBeenCalledWith({
            data: expect.objectContaining({ agent_id: 'a1', status: 'running', input: { nom: 'Alice' } }),
        });
        expect(etapes()).toEqual([expect.objectContaining({ status: 'success', output: { nom: 'Alice', salutation: 'Bonjour Alice' } })]);
        expect(prismaMock.run.update).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'success' }) }));
    });

    it('enchaîne les agents : la sortie de l\'un est l\'entrée du suivant', async () => {
        preparer(
            [agent('a1', 'set_data', { data: { etape1: 'ok' } }), agent('a2', 'set_data', { data: { etape2: '{{etape1}}-suite' } })],
            [lien('trigger', 't1', 'a1'), lien('agent', 'a1', 'a2')],
        );

        await new WorkflowExecutor().execute('run-1');

        const sorties = etapes().map(e => e.output);
        expect(sorties[0]).toEqual({ nom: 'Alice', etape1: 'ok' });
        expect(sorties[1]).toEqual({ nom: 'Alice', etape1: 'ok', etape2: 'ok-suite' });
    });

    it('suit uniquement la branche choisie par une condition', async () => {
        preparer(
            [
                agent('c', 'condition', { expression: 'urgent == true' }),
                agent('oui', 'set_data', { data: { branche: 'oui' } }),
                agent('non', 'set_data', { data: { branche: 'non' } }),
            ],
            [lien('trigger', 't1', 'c'), lien('agent', 'c', 'oui', 0, 'true'), lien('agent', 'c', 'non', 1, 'false')],
            { urgent: true },
        );

        await new WorkflowExecutor().execute('run-1');

        const creees = prismaMock.runStep.create.mock.calls.map(c => c[0].data);
        expect(creees.map((s: any) => [s.agent_id, s.status])).toEqual([['c', 'running'], ['oui', 'running'], ['non', 'skipped']]);
    });

    it('un agent désactivé est ignoré sans bloquer le reste', async () => {
        preparer([agent('a1', 'set_data', { data: { x: 1 } }, { enabled: false })], [lien('trigger', 't1', 'a1')]);
        await new WorkflowExecutor().execute('run-1');
        expect(prismaMock.runStep.create.mock.calls.map(c => c[0].data.status)).toEqual(['skipped']);
    });

    it('marque l\'étape en échec, ignore ses descendants et termine l\'exécution en « partial »', async () => {
        preparer(
            [agent('a1', 'send_telegram', {}), agent('a2', 'set_data', { data: { y: 2 } })],   // send_telegram sans credential : échec
            [lien('trigger', 't1', 'a1'), lien('agent', 'a1', 'a2')],
        );

        await new WorkflowExecutor().execute('run-1');

        expect(etapes()[0]).toMatchObject({ status: 'failed', error_message: expect.stringContaining('Credential Telegram manquant') });
        expect(prismaMock.runStep.create.mock.calls.some(c => c[0].data.agent_id === 'a2' && c[0].data.status === 'skipped')).toBe(true);
        expect(prismaMock.run.update).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'partial' }) }));
    });

    it('enregistre le nombre réel de tentatives (une seule quand la première réussit, même si des essais sont permis)', async () => {
        preparer([agent('a1', 'set_data', { data: { x: 1 } }, { max_retries: 2 })], [lien('trigger', 't1', 'a1')]);
        await new WorkflowExecutor().execute('run-1');
        expect(etapes()[0]).toMatchObject({ status: 'success', attempt: 1 });
    });

    it('un workflow sans agent se termine en succès', async () => {
        preparer([], []);
        await new WorkflowExecutor().execute('run-1');
        expect(prismaMock.run.update).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'success' }) }));
    });
});
