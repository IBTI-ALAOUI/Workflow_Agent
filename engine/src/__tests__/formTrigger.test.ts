import { describe, it, expect, vi } from 'vitest';
import { FormTrigger, TriggerNotListeningError } from '../triggers/form';
import { TRIGGER_EVENT, TriggerEvent } from '../triggers/types';

const workflow = (id: string, triggers: Array<{ id: string; type: string; enabled: boolean }>) => ({ id, triggers });

describe('FormTrigger', () => {
    it('refuse un envoi tant que le workflow n\'est pas démarré', async () => {
        const form = new FormTrigger();
        await expect(form.receive('t1', { a: 1 })).rejects.toBeInstanceOf(TriggerNotListeningError);
    });

    it('émet l\'événement "trigger" avec les données reçues et relaie la réponse du dispatcher', async () => {
        const form = new FormTrigger();
        const recu: TriggerEvent[] = [];
        form.on(TRIGGER_EVENT, (e: TriggerEvent) => {
            recu.push(e);
            e.reply?.({ accepted: true, runId: 'run-1' });
        });
        await form.start(workflow('w1', [{ id: 't1', type: 'webhook', enabled: true }]));

        const result = await form.receive('t1', { nom: 'Alice' }, 'ext-1');

        expect(result).toEqual({ accepted: true, runId: 'run-1' });
        expect(recu).toHaveLength(1);
        expect(recu[0]).toMatchObject({ triggerId: 't1', workflowId: 'w1', payload: { nom: 'Alice' }, externalId: 'ext-1' });
    });

    it('arrête l\'écoute immédiatement après stop (workflow en pause)', async () => {
        const form = new FormTrigger();
        const wf = workflow('w1', [{ id: 't1', type: 'webhook', enabled: true }]);
        await form.start(wf);
        expect(form.estALEcoute('t1')).toBe(true);

        await form.stop(wf);

        expect(form.estALEcoute('t1')).toBe(false);
        await expect(form.receive('t1', {})).rejects.toBeInstanceOf(TriggerNotListeningError);
    });

    it('ignore les triggers désactivés ou d\'un autre type', async () => {
        const form = new FormTrigger();
        await form.start(workflow('w1', [
            { id: 'off', type: 'webhook', enabled: false },
            { id: 'cron', type: 'schedule', enabled: true },
        ]));
        expect(form.estALEcoute('off')).toBe(false);
        expect(form.estALEcoute('cron')).toBe(false);
    });

    it('start est idempotent et n\'affecte pas les autres workflows', async () => {
        const form = new FormTrigger();
        await form.start(workflow('w1', [{ id: 't1', type: 'webhook', enabled: true }]));
        await form.start(workflow('w2', [{ id: 't2', type: 'webhook', enabled: true }]));
        // w1 redémarré sans son trigger : t1 disparaît, t2 reste
        await form.start(workflow('w1', []));
        expect(form.estALEcoute('t1')).toBe(false);
        expect(form.estALEcoute('t2')).toBe(true);
    });

    it('rejette si aucun gestionnaire n\'écoute l\'événement', async () => {
        const form = new FormTrigger();
        await form.start(workflow('w1', [{ id: 't1', type: 'webhook', enabled: true }]));
        await expect(form.receive('t1', {})).rejects.toThrow(/gestionnaire/);
    });
});

describe('FormTrigger — délai de réponse', () => {
    it('rejette si le dispatcher ne répond jamais', async () => {
        vi.useFakeTimers();
        try {
            const form = new FormTrigger();
            form.on(TRIGGER_EVENT, () => { /* n'appelle jamais reply */ });
            await form.start(workflow('w1', [{ id: 't1', type: 'webhook', enabled: true }]));
            const promesse = form.receive('t1', {});
            const verif = expect(promesse).rejects.toThrow(/Aucune réponse/);
            await vi.advanceTimersByTimeAsync(11_000);
            await verif;
        } finally {
            vi.useRealTimers();
        }
    });
});
