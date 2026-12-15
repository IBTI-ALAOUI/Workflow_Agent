import { describe, it, expect, vi, beforeEach } from 'vitest';

// Le dispatcher dépend de Prisma, du logger et de l'exécuteur : on les remplace par des doubles.
const prismaMock = vi.hoisted(() => ({
    trigger: { findUnique: vi.fn() },
    run: { count: vi.fn(), create: vi.fn(), update: vi.fn(), findUnique: vi.fn(), findMany: vi.fn() },
    processedEvent: { create: vi.fn() },
    workflow: { update: vi.fn() },
}));
const execute = vi.hoisted(() => vi.fn());

vi.mock('../lib/prisma', () => ({ prisma: prismaMock }));
vi.mock('../lib/logger', () => ({ writeLog: vi.fn() }));
vi.mock('../executor', () => ({ WorkflowExecutor: class { execute = execute; } }));

import { deriveExternalId, dispatchTrigger, reprendreRunsEnFile, startQueuedRun, MAX_CONCURRENT_RUNS_PER_WORKFLOW } from '../dispatcher';

const triggerActif = {
    id: 't1', workflow_id: 'w1', name: 'Formulaire', type: 'webhook', enabled: true,
    workflow: { status: 'active' },
};

beforeEach(() => {
    vi.clearAllMocks();
    execute.mockResolvedValue(undefined);
    prismaMock.trigger.findUnique.mockResolvedValue(triggerActif);
    prismaMock.run.count.mockResolvedValue(0);
    prismaMock.processedEvent.create.mockResolvedValue({});
    prismaMock.run.create.mockResolvedValue({ id: 'run-1' });
    prismaMock.workflow.update.mockResolvedValue({});
});

describe('dispatchTrigger', () => {
    it('crée un run en file, l\'exécute et retourne son identifiant', async () => {
        const result = await dispatchTrigger({ triggerId: 't1', payload: { nom: 'Alice' }, externalId: 'ext-1' });

        expect(result).toEqual({ accepted: true, runId: 'run-1' });
        expect(prismaMock.processedEvent.create).toHaveBeenCalledWith({ data: { trigger_id: 't1', external_id: 'ext-1' } });
        expect(prismaMock.run.create).toHaveBeenCalledWith({
            data: { workflow_id: 'w1', trigger_id: 't1', status: 'queued', trigger_payload: { nom: 'Alice' } },
        });
        expect(execute).toHaveBeenCalledWith('run-1');
    });

    it('ne traite jamais deux fois le même événement (anti-doublon)', async () => {
        prismaMock.processedEvent.create.mockRejectedValue(new Error('Unique constraint failed'));

        const result = await dispatchTrigger({ triggerId: 't1', payload: {}, externalId: 'ext-1' });

        expect(result).toEqual({ accepted: false, reason: 'duplicate' });
        expect(prismaMock.run.create).not.toHaveBeenCalled();
        expect(execute).not.toHaveBeenCalled();
    });

    it('refuse si le workflow n\'est pas actif', async () => {
        prismaMock.trigger.findUnique.mockResolvedValue({ ...triggerActif, workflow: { status: 'paused' } });
        expect(await dispatchTrigger({ triggerId: 't1', payload: {} })).toEqual({ accepted: false, reason: 'inactive' });
        expect(prismaMock.run.create).not.toHaveBeenCalled();
    });

    it('refuse si le trigger est désactivé ou inconnu', async () => {
        prismaMock.trigger.findUnique.mockResolvedValue({ ...triggerActif, enabled: false });
        expect(await dispatchTrigger({ triggerId: 't1', payload: {} })).toEqual({ accepted: false, reason: 'inactive' });

        prismaMock.trigger.findUnique.mockResolvedValue(null);
        expect(await dispatchTrigger({ triggerId: 'x', payload: {} })).toEqual({ accepted: false, reason: 'not_found' });
    });

    it('applique la limite d\'exécutions simultanées sans consommer l\'événement', async () => {
        prismaMock.run.count.mockResolvedValue(MAX_CONCURRENT_RUNS_PER_WORKFLOW);

        const result = await dispatchTrigger({ triggerId: 't1', payload: {}, externalId: 'ext-1' });

        expect(result).toEqual({ accepted: false, reason: 'limit' });
        // L'événement n'est pas marqué « traité » : il pourra être renvoyé plus tard
        expect(prismaMock.processedEvent.create).not.toHaveBeenCalled();
    });

    it('marque le run en échec si l\'exécuteur plante', async () => {
        execute.mockRejectedValue(new Error('boom'));
        prismaMock.run.update.mockResolvedValue({});
        vi.spyOn(console, 'error').mockImplementation(() => { });

        await dispatchTrigger({ triggerId: 't1', payload: {}, externalId: 'ext-2' });
        await new Promise((r) => setTimeout(r, 10));

        expect(prismaMock.run.update).toHaveBeenCalledWith(
            expect.objectContaining({ where: { id: 'run-1' }, data: expect.objectContaining({ status: 'failed', error_message: 'boom' }) }),
        );
    });
});

describe('startQueuedRun', () => {
    it('lance un run encore en file', async () => {
        prismaMock.run.findUnique.mockResolvedValue({ status: 'queued' });
        expect(await startQueuedRun('run-q')).toBe(true);
        expect(execute).toHaveBeenCalledWith('run-q');
    });

    it('ne rejoue jamais un run terminé, en cours ou inconnu', async () => {
        for (const run of [{ status: 'success' }, { status: 'running' }, { status: 'failed' }, null]) {
            prismaMock.run.findUnique.mockResolvedValue(run);
            expect(await startQueuedRun('run-x')).toBe(false);
        }
        expect(execute).not.toHaveBeenCalled();
    });
});

describe('reprendreRunsEnFile', () => {
    it('relance les exécutions restées en file', async () => {
        prismaMock.run.findMany.mockResolvedValue([{ id: 'r1' }, { id: 'r2' }]);
        await reprendreRunsEnFile();
        expect(execute.mock.calls.map(c => c[0]).sort()).toEqual(['r1', 'r2']);
    });

    it('survit à une base de données injoignable (le moteur ne doit pas s\'arrêter)', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => { });
        prismaMock.run.findMany.mockRejectedValue(new Error("Can't reach database server at `localhost:5432`"));

        await expect(reprendreRunsEnFile()).resolves.toBeUndefined();

        expect(execute).not.toHaveBeenCalled();
        // La tentative suivante fonctionne dès que la base revient
        prismaMock.run.findMany.mockResolvedValue([{ id: 'r3' }]);
        await reprendreRunsEnFile();
        expect(execute).toHaveBeenCalledWith('r3');
    });
});

describe('deriveExternalId', () => {
    it('utilise l\'identifiant de la source quand il existe', () => {
        expect(deriveExternalId('gmail', { message_id: 'abc' })).toBe('gmail_abc');
        expect(deriveExternalId('telegram', { update_id: 42 })).toBe('42');
        expect(deriveExternalId('email_imap', { uid: 7 })).toBe('email_7');
    });

    it('génère un identifiant unique sinon', () => {
        expect(deriveExternalId('webhook', {})).not.toBe(deriveExternalId('webhook', {}));
    });
});
