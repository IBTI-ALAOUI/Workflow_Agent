import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const prismaMock = vi.hoisted(() => ({ trigger: { findUnique: vi.fn() } }));
const checkGmail = vi.hoisted(() => vi.fn());
vi.mock('../lib/prisma', () => ({ prisma: prismaMock }));
vi.mock('../lib/logger', () => ({ writeLog: vi.fn() }));
vi.mock('../triggers/gmail', () => ({ checkGmail }));

import { DELAI_PREMIERE_LECTURE_MS, GmailTrigger, INTERVALLE_MIN_SECONDES } from '../triggers/gmailModule';
import { TRIGGER_EVENT, type TriggerEvent } from '../triggers/types';

const workflow = (id: string, triggers: { id: string; type?: string; enabled?: boolean; poll_interval_seconds?: number }[]) =>
    ({ id, triggers: triggers.map(t => ({ type: 'gmail', enabled: true, ...t })) });

const triggerEnBase = { id: 't1', workflow_id: 'w1', enabled: true, config: {}, cursor: '1', credential_id: 'c', workflow: { status: 'active' } };

beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    prismaMock.trigger.findUnique.mockResolvedValue(triggerEnBase);
    checkGmail.mockResolvedValue(undefined);
});
afterEach(() => vi.useRealTimers());

describe('GmailTrigger', () => {
    it('lit la boîte peu après le démarrage puis à chaque intervalle', async () => {
        const gmail = new GmailTrigger();
        await gmail.start(workflow('w1', [{ id: 't1', poll_interval_seconds: 300 }]));

        await vi.advanceTimersByTimeAsync(DELAI_PREMIERE_LECTURE_MS + 10);
        expect(checkGmail).toHaveBeenCalledTimes(1);

        await vi.advanceTimersByTimeAsync(300_000);
        expect(checkGmail).toHaveBeenCalledTimes(2);
        await gmail.stop({ id: 'w1', triggers: [] });
    });

    it('impose un intervalle minimal d\'une minute', async () => {
        const gmail = new GmailTrigger();
        await gmail.start(workflow('w1', [{ id: 't1', poll_interval_seconds: 10 }]));
        await vi.advanceTimersByTimeAsync(DELAI_PREMIERE_LECTURE_MS + 10);
        checkGmail.mockClear();

        await vi.advanceTimersByTimeAsync((INTERVALLE_MIN_SECONDES - 5) * 1000);
        expect(checkGmail).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(10_000);
        expect(checkGmail).toHaveBeenCalledTimes(1);
        await gmail.stop({ id: 'w1', triggers: [] });
    });

    it('start est idempotent : la synchronisation périodique ne remet pas l\'intervalle à zéro', async () => {
        const gmail = new GmailTrigger();
        const wf = workflow('w1', [{ id: 't1', poll_interval_seconds: 300 }]);
        await gmail.start(wf);
        await vi.advanceTimersByTimeAsync(DELAI_PREMIERE_LECTURE_MS + 10);
        checkGmail.mockClear();

        // Toutes les 30 s, le gestionnaire rappelle start() : aucune lecture supplémentaire ne doit en résulter
        for (let i = 0; i < 9; i++) {
            await vi.advanceTimersByTimeAsync(30_000);
            await gmail.start(wf);
        }
        expect(checkGmail).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(30_000);   // 300 s écoulées depuis le démarrage
        expect(checkGmail).toHaveBeenCalledTimes(1);
        await gmail.stop({ id: 'w1', triggers: [] });
    });

    it('replanifie quand l\'intervalle change et retire les triggers supprimés ou désactivés', async () => {
        const gmail = new GmailTrigger();
        await gmail.start(workflow('w1', [{ id: 't1', poll_interval_seconds: 300 }, { id: 't2', poll_interval_seconds: 300 }]));
        expect(gmail.estPlanifie('t1') && gmail.estPlanifie('t2')).toBe(true);

        await gmail.start(workflow('w1', [{ id: 't1', poll_interval_seconds: 600 }, { id: 't2', enabled: false }]));
        expect(gmail.estPlanifie('t1')).toBe(true);
        expect(gmail.estPlanifie('t2')).toBe(false);
        await gmail.stop({ id: 'w1', triggers: [] });
    });

    it('stop arrête immédiatement les lectures du workflow, sans toucher aux autres', async () => {
        const gmail = new GmailTrigger();
        await gmail.start(workflow('w1', [{ id: 't1' }]));
        await gmail.start(workflow('w2', [{ id: 't9' }]));
        await gmail.stop({ id: 'w1', triggers: [] });

        expect(gmail.estPlanifie('t1')).toBe(false);
        expect(gmail.estPlanifie('t9')).toBe(true);
        await vi.advanceTimersByTimeAsync(DELAI_PREMIERE_LECTURE_MS + 10);
        expect(checkGmail).toHaveBeenCalledTimes(1);   // seulement t9
        await gmail.stop({ id: 'w2', triggers: [] });
    });

    it('émet l\'événement "trigger" pour chaque email lu', async () => {
        const recus: TriggerEvent[] = [];
        const gmail = new GmailTrigger();
        gmail.on(TRIGGER_EVENT, (e: TriggerEvent) => {
            recus.push(e);
            e.reply?.({ accepted: true, runId: 'run-1' });   // le dispatcher répond : la lecture peut continuer
        });
        let reponse: unknown;
        checkGmail.mockImplementation(async (_t: unknown, declencher: (id: string, p: Record<string, unknown>) => Promise<unknown>) => {
            reponse = await declencher('t1', { type: 'gmail', message_id: 'm1', subject: 'Bonjour' });
        });

        await gmail.lire('t1');

        expect(recus).toHaveLength(1);
        expect(recus[0]).toMatchObject({ triggerId: 't1', workflowId: 'w1', payload: { type: 'gmail', message_id: 'm1', subject: 'Bonjour' } });
        // La réponse du dispatcher revient jusqu'à la lecture, qui s'en sert pour gérer la surcharge
        expect(reponse).toEqual({ accepted: true, runId: 'run-1' });
    });

    it('ne lit pas si le workflow est en pause et arrête ses minuteurs', async () => {
        const gmail = new GmailTrigger();
        await gmail.start(workflow('w1', [{ id: 't1' }]));
        prismaMock.trigger.findUnique.mockResolvedValue({ ...triggerEnBase, workflow: { status: 'paused' } });

        await gmail.lire('t1');

        expect(checkGmail).not.toHaveBeenCalled();
        expect(gmail.estPlanifie('t1')).toBe(false);
    });

    it('ne lance pas deux lectures en parallèle pour le même trigger', async () => {
        const gmail = new GmailTrigger();
        let liberer: () => void = () => { };
        checkGmail.mockImplementation(() => new Promise<void>(r => { liberer = r; }));

        const premiere = gmail.lire('t1');
        await vi.advanceTimersByTimeAsync(1);
        await gmail.lire('t1');          // ignorée : la première est encore en cours
        expect(checkGmail).toHaveBeenCalledTimes(1);

        liberer();
        await premiere;
    });

    it('une erreur de lecture n\'arrête pas le module', async () => {
        const gmail = new GmailTrigger();
        vi.spyOn(console, 'error').mockImplementation(() => { });
        checkGmail.mockRejectedValueOnce(new Error('réseau'));
        await expect(gmail.lire('t1')).resolves.toBeUndefined();
        checkGmail.mockResolvedValue(undefined);
        await gmail.lire('t1');
        expect(checkGmail).toHaveBeenCalledTimes(2);
    });
});
