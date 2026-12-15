/**
 * Module de trigger Google Sheets : détecte les nouvelles lignes d'une feuille, toutes les N minutes.
 * Même interface que les autres triggers ; les minuteurs sont gérés par PollingTrigger.
 */
import { checkSheets } from './sheets';
import { Emetteur, LigneTrigger, PollingTrigger } from './polling';

/** Quota de l'API Sheets (60 lectures par minute et par utilisateur) : une lecture par minute au plus. */
export const INTERVALLE_SHEETS_MIN_SECONDES = 60;

export class SheetsTrigger extends PollingTrigger {
    constructor() {
        super('google_sheets', INTERVALLE_SHEETS_MIN_SECONDES, 300);
    }

    protected async interroger(trigger: LigneTrigger, emettre: Emetteur): Promise<void> {
        await checkSheets(
            { id: trigger.id, workflow_id: trigger.workflow_id, config: trigger.config, cursor: trigger.cursor, credential_id: trigger.credential_id },
            emettre,
        );
    }
}
