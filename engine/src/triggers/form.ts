/**
 * Trigger « formulaire » : reçoit les données d'un formulaire via POST /hooks/:workflowId
 * (route publique de l'API, qui relaie au moteur). Stocké en base avec le type `webhook`.
 *
 * Ce module est passif : il ne surveille rien tout seul. start() déclare les triggers
 * d'un workflow actif comme « à l'écoute », stop() les retire immédiatement (workflow en pause).
 */
import { BaseTriggerModule, DispatchResult, WorkflowRef } from './types';

export class TriggerNotListeningError extends Error {
    constructor(triggerId: string) {
        super(`Le trigger ${triggerId} n'est pas à l'écoute (workflow inactif ou non chargé)`);
        this.name = 'TriggerNotListeningError';
    }
}

export class FormTrigger extends BaseTriggerModule {
    readonly type = 'webhook';

    /** triggerId -> workflowId, pour les triggers actuellement à l'écoute. */
    private ecoute = new Map<string, string>();

    async start(workflow: WorkflowRef): Promise<void> {
        await this.stop(workflow); // idempotent : repart d'un état propre
        for (const t of workflow.triggers) {
            if (t.type === this.type && t.enabled) this.ecoute.set(t.id, workflow.id);
        }
    }

    async stop(workflow: WorkflowRef): Promise<void> {
        for (const [triggerId, workflowId] of this.ecoute) {
            if (workflowId === workflow.id) this.ecoute.delete(triggerId);
        }
    }

    estALEcoute(triggerId: string): boolean {
        return this.ecoute.has(triggerId);
    }

    /**
     * Appelé par le serveur HTTP du moteur quand l'API relaie un envoi de formulaire.
     * Émet l'événement "trigger" et attend la réponse du dispatcher (identifiant d'exécution ou refus).
     */
    receive(triggerId: string, payload: Record<string, unknown>, externalId?: string): Promise<DispatchResult> {
        const workflowId = this.ecoute.get(triggerId);
        if (!workflowId) return Promise.reject(new TriggerNotListeningError(triggerId));

        return this.emitAndWait({ triggerId, workflowId, payload, externalId });
    }
}
