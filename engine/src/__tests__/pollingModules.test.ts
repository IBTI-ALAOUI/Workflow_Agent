import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const prismaMock = vi.hoisted(() => ({ trigger: { findUnique: vi.fn() } }));
const checkTelegram = vi.hoisted(() => vi.fn());
const checkSheets = vi.hoisted(() => vi.fn());
vi.mock('../lib/prisma', () => ({ prisma: prismaMock }));
vi.mock('../lib/logger', () => ({ writeLog: vi.fn() }));
vi.mock('../triggers/telegram', () => ({ checkTelegram }));
vi.mock('../triggers/sheets', () => ({ checkSheets }));

import { DELAI_PREMIERE_LECTURE_MS } from '../triggers/polling';
import { INTERVALLE_TELEGRAM_MIN_SECONDES, TelegramTrigger } from '../triggers/telegramModule';
import { INTERVALLE_SHEETS_MIN_SECONDES, SheetsTrigger } from '../triggers/sheetsModule';
import { TRIGGER_EVENT, type TriggerEvent } from '../triggers/types';

const workflow = (id: string, type: string, triggers: { id: string; enabled?: boolean; poll_interval_seconds?: number }[]) =>
    ({ id, triggers: triggers.map(t => ({ type, enabled: true, ...t })) });

const ligne = (type: string) => ({ id: 't1', workflow_id: 'w1', type, enabled: true, config: {}, cursor: null, credential_id: 'c', workflow: { status: 'active' } });

beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    checkTelegram.mockResolvedValue(undefined);
    checkSheets.mockResolvedValue(undefined);
});
afterEach(() => vi.useRealTimers());

describe('TelegramTrigger', () => {
    beforeEach(() => prismaMock.trigger.findUnique.mockResolvedValue(ligne('telegram')));

    it('lit les messages peu après le démarrage puis à chaque intervalle (minimum 10 s)', async () => {
        const tg = new TelegramTrigger();
        await tg.start(workflow('w1', 'telegram', [{ id: 't1', poll_interval_seconds: 1 }]));   // trop court : relevé au minimum

        await vi.advanceTimersByTimeAsync(DELAI_PREMIERE_LECTURE_MS + 10);
        expect(checkTelegram).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync((INTERVALLE_TELEGRAM_MIN_SECONDES - 3) * 1000);
        expect(checkTelegram).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(5000);
        expect(checkTelegram).toHaveBeenCalledTimes(2);
        await tg.stop({ id: 'w1', triggers: [] });
    });

    it('ne gère que les triggers de type telegram, et seulement les activés', async () => {
        const tg = new TelegramTrigger();
        await tg.start({ id: 'w1', triggers: [
            { id: 'a', type: 'telegram', enabled: true }, { id: 'b', type: 'telegram', enabled: false }, { id: 'c', type: 'gmail', enabled: true },
        ] });
        expect(tg.estPlanifie('a')).toBe(true);
        expect(tg.estPlanifie('b')).toBe(false);
        expect(tg.estPlanifie('c')).toBe(false);
        await tg.stop({ id: 'w1', triggers: [] });
    });

    it('relaie les messages comme événements "trigger" et transmet l\'identifiant d\'unicité', async () => {
        const tg = new TelegramTrigger();
        const recus: TriggerEvent[] = [];
        tg.on(TRIGGER_EVENT, (e: TriggerEvent) => { recus.push(e); e.reply?.({ accepted: true, runId: 'r' }); });
        checkTelegram.mockImplementation(async (_t: unknown, emettre: (p: object, id?: string) => Promise<unknown>) => {
            await emettre({ type: 'telegram', text: 'salut' }, 'telegram_5');
        });

        await tg.lire('t1');

        expect(recus).toHaveLength(1);
        expect(recus[0]).toMatchObject({ triggerId: 't1', workflowId: 'w1', externalId: 'telegram_5', payload: { text: 'salut' } });
    });

    it('s\'arrête quand le workflow passe en pause', async () => {
        const tg = new TelegramTrigger();
        await tg.start(workflow('w1', 'telegram', [{ id: 't1' }]));
        prismaMock.trigger.findUnique.mockResolvedValue({ ...ligne('telegram'), workflow: { status: 'paused' } });
        await tg.lire('t1');
        expect(checkTelegram).not.toHaveBeenCalled();
        expect(tg.estPlanifie('t1')).toBe(false);
    });
});

describe('SheetsTrigger', () => {
    beforeEach(() => prismaMock.trigger.findUnique.mockResolvedValue(ligne('google_sheets')));

    it('gère le type google_sheets avec une minute au minimum entre deux lectures', async () => {
        const sh = new SheetsTrigger();
        expect(sh.type).toBe('google_sheets');
        await sh.start(workflow('w1', 'google_sheets', [{ id: 't1', poll_interval_seconds: 5 }]));

        await vi.advanceTimersByTimeAsync(DELAI_PREMIERE_LECTURE_MS + 10);
        expect(checkSheets).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync((INTERVALLE_SHEETS_MIN_SECONDES - 5) * 1000);
        expect(checkSheets).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(10_000);
        expect(checkSheets).toHaveBeenCalledTimes(2);
        await sh.stop({ id: 'w1', triggers: [] });
    });

    it('start reste idempotent : la synchronisation périodique ne multiplie pas les lectures', async () => {
        const sh = new SheetsTrigger();
        const wf = workflow('w1', 'google_sheets', [{ id: 't1', poll_interval_seconds: 300 }]);
        await sh.start(wf);
        await vi.advanceTimersByTimeAsync(DELAI_PREMIERE_LECTURE_MS + 10);
        checkSheets.mockClear();

        for (let i = 0; i < 9; i++) { await vi.advanceTimersByTimeAsync(30_000); await sh.start(wf); }
        expect(checkSheets).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(30_000);
        expect(checkSheets).toHaveBeenCalledTimes(1);
        await sh.stop({ id: 'w1', triggers: [] });
    });

    it('chaque module garde ses propres minuteurs', async () => {
        const tg = new TelegramTrigger();
        const sh = new SheetsTrigger();
        await tg.start(workflow('w1', 'telegram', [{ id: 't1' }]));
        await sh.start(workflow('w1', 'google_sheets', [{ id: 't2' }]));
        await tg.stop({ id: 'w1', triggers: [] });
        expect(tg.estPlanifie('t1')).toBe(false);
        expect(sh.estPlanifie('t2')).toBe(true);
        await sh.stop({ id: 'w1', triggers: [] });
    });
});
