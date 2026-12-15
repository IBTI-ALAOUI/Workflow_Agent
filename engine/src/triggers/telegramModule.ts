/**
 * Module de trigger Telegram : lecture régulière des messages reçus par un bot.
 * Même interface que les autres triggers ; les minuteurs sont gérés par PollingTrigger.
 */
import { checkTelegram } from './telegram';
import { Emetteur, LigneTrigger, PollingTrigger } from './polling';

/** Pas moins de 10 s entre deux lectures ; 60 s par défaut. */
export const INTERVALLE_TELEGRAM_MIN_SECONDES = 10;

export class TelegramTrigger extends PollingTrigger {
    constructor() {
        super('telegram', INTERVALLE_TELEGRAM_MIN_SECONDES, 60);
    }

    protected async interroger(trigger: LigneTrigger, emettre: Emetteur): Promise<void> {
        await checkTelegram(
            { id: trigger.id, workflow_id: trigger.workflow_id, config: trigger.config, cursor: trigger.cursor, credential_id: trigger.credential_id },
            emettre,
        );
    }
}
