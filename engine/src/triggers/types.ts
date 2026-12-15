/**
 * Contrat commun des modules de trigger.
 *
 * Chaque trigger (formulaire, Gmail, Telegram, Google Sheets...) est un module séparé qui expose
 * la même interface : start(workflow), stop(workflow), et émet l'événement "trigger"
 * avec les données reçues. Le dispatcher (dispatcher.ts) écoute cet événement et crée l'exécution.
 */
import { EventEmitter } from 'node:events';

/** Délai maximal d'attente de la réponse du dispatcher. */
export const DELAI_REPONSE_MS = 10_000;

/** Nom de l'événement émis par tous les modules. */
export const TRIGGER_EVENT = 'trigger';

/** Résultat du traitement d'un événement par le dispatcher. */
export type DispatchResult =
    | { accepted: true; runId: string }
    | { accepted: false; reason: 'not_found' | 'inactive' | 'duplicate' | 'limit' };

/** Données émises par un module quand un événement externe arrive. */
export interface TriggerEvent {
    triggerId: string;
    workflowId?: string;
    payload: Record<string, unknown>;
    /** Identifiant unique de l'événement (anti-doublon). Généré par le dispatcher s'il est absent. */
    externalId?: string;
    /** Callback optionnel : appelé avec le résultat du dispatcher (utile pour répondre à une requête HTTP). */
    reply?: (result: DispatchResult) => void;
}

/** Vue minimale d'un workflow pour démarrer/arrêter un module (compatible avec les objets Prisma). */
export interface WorkflowRef {
    id: string;
    triggers: Array<{ id: string; type: string; enabled: boolean; poll_interval_seconds?: number }>;
}

export interface TriggerModule extends EventEmitter {
    /** Type de trigger géré (valeur de l'enum TriggerType en base). */
    readonly type: string;
    /** Commence à surveiller les triggers de ce workflow. Doit être idempotent. */
    start(workflow: WorkflowRef): Promise<void>;
    /** Cesse immédiatement de surveiller les triggers de ce workflow. Doit être idempotent. */
    stop(workflow: WorkflowRef): Promise<void>;
}

/** Classe de base : fournit l'émission typée de l'événement "trigger". */
export abstract class BaseTriggerModule extends EventEmitter implements TriggerModule {
    abstract readonly type: string;
    abstract start(workflow: WorkflowRef): Promise<void>;
    abstract stop(workflow: WorkflowRef): Promise<void>;

    /** Émet l'événement "trigger". Retourne false si personne n'écoute. */
    protected emitTrigger(event: TriggerEvent): boolean {
        return this.emit(TRIGGER_EVENT, event);
    }

    /**
     * Émet l'événement "trigger" et attend la réponse du dispatcher (exécution créée, doublon, limite atteinte...).
     * Les modules qui lisent une source avec un curseur s'en servent pour ne pas avancer le curseur
     * quand un événement a été refusé pour cause de surcharge : il sera relu à la lecture suivante.
     */
    protected emitAndWait(event: Omit<TriggerEvent, 'reply'>, delaiMs = DELAI_REPONSE_MS): Promise<DispatchResult> {
        return new Promise<DispatchResult>((resolve, reject) => {
            const minuteur = setTimeout(() => reject(new Error('Aucune réponse du dispatcher de triggers')), delaiMs);
            const ecouteurPresent = this.emitTrigger({
                ...event,
                reply: (result) => {
                    clearTimeout(minuteur);
                    resolve(result);
                },
            });
            if (!ecouteurPresent) {
                clearTimeout(minuteur);
                reject(new Error('Aucun gestionnaire n\'écoute les événements de trigger'));
            }
        });
    }
}
