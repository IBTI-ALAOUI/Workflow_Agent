import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import type { AddressInfo } from 'node:net';
import type http from 'node:http';

// Le serveur importe uniquement le module formulaire et le type du manager : pas de base de données ici.
import { createEngineServer } from '../server';
import { FormTrigger } from '../triggers/form';
import { TRIGGER_EVENT, TriggerEvent } from '../triggers/types';

const CLE = 'cle-interne-de-test';
const reload = vi.fn().mockResolvedValue(undefined);
const onReload = vi.fn().mockResolvedValue(undefined);

let server: http.Server;
let base: string;
const forms = new FormTrigger();

beforeAll(async () => {
    forms.on(TRIGGER_EVENT, (e: TriggerEvent) => {
        if (e.externalId === 'doublon') e.reply?.({ accepted: false, reason: 'duplicate' });
        else if (e.externalId === 'trop') e.reply?.({ accepted: false, reason: 'limit' });
        else e.reply?.({ accepted: true, runId: 'run-42' });
    });
    await forms.start({ id: 'w1', triggers: [{ id: 'trigger-1', type: 'webhook', enabled: true }] });

    server = createEngineServer({ forms, manager: { reload } as any, internalKey: CLE, onReload });
    await new Promise<void>((r) => server.listen(0, r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => new Promise<void>((r) => server.close(() => r())));

const post = (path: string, body: unknown, cle: string | null = CLE) =>
    fetch(base + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(cle ? { 'X-Internal-Key': cle } : {}) },
        body: JSON.stringify(body),
    });

describe('serveur interne du moteur', () => {
    it('GET /health répond sans clé', async () => {
        const res = await fetch(base + '/health');
        expect(res.status).toBe(200);
    });

    it('refuse les routes internes sans clé ou avec une mauvaise clé', async () => {
        expect((await post('/internal/hooks/trigger-1', {}, null)).status).toBe(403);
        expect((await post('/internal/hooks/trigger-1', {}, 'mauvaise')).status).toBe(403);
    });

    it('relaie un formulaire et retourne 202 avec l\'identifiant d\'exécution', async () => {
        const res = await post('/internal/hooks/trigger-1', { payload: { nom: 'Alice' }, external_id: 'ext-1' });
        expect(res.status).toBe(202);
        expect(await res.json()).toEqual({ accepted: true, run_id: 'run-42' });
    });

    it('retourne 200 accepted:false pour un doublon et 429 au-delà de la limite', async () => {
        const doublon = await post('/internal/hooks/trigger-1', { payload: {}, external_id: 'doublon' });
        expect(doublon.status).toBe(200);
        expect(await doublon.json()).toEqual({ accepted: false, reason: 'duplicate' });

        const limite = await post('/internal/hooks/trigger-1', { payload: {}, external_id: 'trop' });
        expect(limite.status).toBe(429);
    });

    it('retourne 409 si le trigger n\'est pas à l\'écoute (workflow en pause)', async () => {
        const res = await post('/internal/hooks/inconnu', { payload: {} });
        expect(res.status).toBe(409);
        expect((await res.json()).code).toBe('WORKFLOW_INACTIVE');
    });

    it('retourne 400 pour un JSON invalide', async () => {
        const res = await fetch(base + '/internal/hooks/trigger-1', {
            method: 'POST',
            headers: { 'X-Internal-Key': CLE, 'Content-Type': 'application/json' },
            body: '{pas du json',
        });
        expect(res.status).toBe(400);
    });

    it('POST /internal/workflows/:id/reload recharge le workflow et resynchronise le planificateur', async () => {
        const res = await post('/internal/workflows/w1/reload', {});
        expect(res.status).toBe(200);
        expect(reload).toHaveBeenCalledWith('w1');
        expect(onReload).toHaveBeenCalled();
    });

    it('POST /internal/runs/:id/execute lance le run en file', async () => {
        const executeRun = vi.fn().mockResolvedValue(true);
        const avec = createEngineServer({ forms, manager: { reload } as any, internalKey: CLE, executeRun });
        await new Promise<void>((r) => avec.listen(0, r));
        const url = `http://127.0.0.1:${(avec.address() as AddressInfo).port}/internal/runs/run-7/execute`;
        const res = await fetch(url, { method: 'POST', headers: { 'X-Internal-Key': CLE } });
        expect(res.status).toBe(202);
        expect(await res.json()).toEqual({ started: true });
        expect(executeRun).toHaveBeenCalledWith('run-7');
        await new Promise<void>((r) => avec.close(() => r()));
    });

    it('refuse tout si INTERNAL_KEY n\'est pas configurée', async () => {
        const vide = createEngineServer({ forms, manager: { reload } as any, internalKey: '' });
        await new Promise<void>((r) => vide.listen(0, r));
        const url = `http://127.0.0.1:${(vide.address() as AddressInfo).port}/internal/workflows/w1/reload`;
        const res = await fetch(url, { method: 'POST', headers: { 'X-Internal-Key': '' } });
        expect(res.status).toBe(403);
        await new Promise<void>((r) => vide.close(() => r()));
    });
});
