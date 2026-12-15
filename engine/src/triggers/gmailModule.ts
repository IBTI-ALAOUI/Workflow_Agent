/**
 * Module de trigger Gmail : lecture régulière de la boîte (toutes les N minutes) pour les workflows actifs.
 * Même interface que les autres triggers : start(workflow), stop(workflow), et émission de l'événement "trigger"
 * pour chaque nouvel email correspondant aux filtres. La mécanique des minuteurs est dans PollingTrigger.
 */
import { checkGmail } from './gmail';
import { DELAI_PREMIERE_LECTURE_MS, Emetteur, LigneTrigger, PollingTrigger } from './polling';

export { DELAI_PREMIERE_LECTURE_MS };

/** Intervalle minimal entre deux lectures (quotas de l'API Gmail, et « toutes les N minutes » côté utilisateur). */
export const INTERVALLE_MIN_SECONDES = 60;

export class GmailTrigger extends PollingTrigger {
    constructor() {
        super('gmail', INTERVALLE_MIN_SECONDES, 300);
    }

    protected async interroger(trigger: LigneTrigger, emettre: Emetteur): Promise<void> {
        await checkGmail(
            { id: trigger.id, workflow_id: trigger.workflow_id, config: trigger.config, cursor: trigger.cursor, credential_id: trigger.credential_id },
            (_id, payload) => emettre(payload),
        );
    }
}
