/**
 * Base commune des triggers qui interrogent une source à intervalle régulier (Gmail, Telegram, Google Sheets).
 * Gère les minuteurs par trigger : démarrage idempotent, arrêt immédiat, une seule lecture à la fois.
 * Les sous-classes n'implémentent que `interroger` : lire la source et émettre un événement par nouvel élément.
 */
import type { Trigger, Workflow } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { writeLog } from '../lib/logger';
import { BaseTriggerModule, DispatchResult, WorkflowRef } from './types';

/** Première lecture peu après le démarrage, sans attendre un intervalle complet. */
export const DELAI_PREMIERE_LECTURE_MS = 2000;

/** Émet un événement « trigger » et retourne la réponse du dispatcher (identifiant d'unicité facultatif). */
export type Emetteur = (payload: Record<string, unknown>, externalId?: string) => Promise<DispatchResult>;

export type LigneTrigger = Trigger & { workflow: Workflow };

interface Planification {
    workflowId: string;
    secondes: number;
    minuteur: NodeJS.Timeout;
    premiere: NodeJS.Timeout;
}

export abstract class PollingTrigger extends BaseTriggerModule {
    /** triggerId -> minuteurs actifs. */
    private planifications = new Map<string, Planification>();
    /** Lectures en cours : une lecture lente ne doit pas être doublée par la suivante. */
    private enCours = new Set<string>();

    /**
     * @param type            valeur de l'enum TriggerType gérée par ce module
     * @param minSecondes     intervalle minimal entre deux lectures (quotas de l'API)
     * @param defautSecondes  intervalle utilisé quand la configuration n'en précise pas
     */
    constructor(readonly type: string, private readonly minSecondes: number, private readonly defautSecondes: number) {
        super();
    }

    /** Lit la source pour ce trigger et émet un événement par nouvel élément. */
    protected abstract interroger(trigger: LigneTrigger, emettre: Emetteur): Promise<void>;

    /**
     * Idempotent : appelé à chaque synchronisation périodique, il ne touche pas aux minuteurs déjà en place
     * (sinon l'intervalle serait remis à zéro et la source lue trop souvent). Seuls les triggers ajoutés,
     * retirés ou dont l'intervalle a changé sont (re)planifiés. La configuration, elle, est relue à chaque lecture.
     */
    async start(workflow: WorkflowRef): Promise<void> {
        const voulus = new Map<string, number>();
        for (const t of workflow.triggers) {
            if (t.type !== this.type || !t.enabled) continue;
            voulus.set(t.id, Math.max(this.minSecondes, t.poll_interval_seconds ?? this.defautSecondes));
        }

        for (const [triggerId, p] of this.planifications) {
            if (p.workflowId === workflow.id && voulus.get(triggerId) !== p.secondes) this.retirer(triggerId);
        }
        for (const [triggerId, secondes] of voulus) {
            if (this.planifications.has(triggerId)) continue;
            this.planifications.set(triggerId, {
                workflowId: workflow.id,
                secondes,
                minuteur: setInterval(() => void this.lire(triggerId), secondes * 1000),
                premiere: setTimeout(() => void this.lire(triggerId), DELAI_PREMIERE_LECTURE_MS),
            });
        }
    }

    async stop(workflow: WorkflowRef): Promise<void> {
        for (const [triggerId, p] of [...this.planifications]) {
            if (p.workflowId === workflow.id) this.retirer(triggerId);
        }
    }

    estPlanifie(triggerId: string): boolean {
        return this.planifications.has(triggerId);
    }

    private retirer(triggerId: string): void {
        const p = this.planifications.get(triggerId);
        if (!p) return;
        clearInterval(p.minuteur);
        clearTimeout(p.premiere);
        this.planifications.delete(triggerId);
    }

    /** Une lecture : vérifie l'état en base (workflow actif, trigger activé), puis interroge la source. */
    async lire(triggerId: string): Promise<void> {
        if (this.enCours.has(triggerId)) return;
        this.enCours.add(triggerId);
        try {
            const trigger = await prisma.trigger.findUnique({ where: { id: triggerId }, include: { workflow: true } });
            if (!trigger || !trigger.enabled || trigger.workflow.status !== 'active') {
                const workflowId = trigger?.workflow_id ?? this.planifications.get(triggerId)?.workflowId;
                if (workflowId) await this.stop({ id: workflowId, triggers: [] });
                return;
            }
            await this.interroger(trigger, (payload, externalId) =>
                this.emitAndWait({ triggerId: trigger.id, workflowId: trigger.workflow_id, payload, externalId }));
        } catch (err) {
            // Ne jamais laisser une erreur de lecture arrêter le minuteur : la lecture suivante réessaiera
            console.error(`Lecture ${this.type} (trigger ${triggerId}) :`, (err as Error).message);
            const wf = this.planifications.get(triggerId)?.workflowId;
            if (wf) await writeLog(wf, 'error', `Trigger ${this.type} : ${(err as Error).message}`, { trigger_id: triggerId });
        } finally {
            this.enCours.delete(triggerId);
        }
    }
}
