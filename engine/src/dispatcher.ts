/**
 * Dispatcher : transforme un événement de trigger en exécution (run).
 * Point unique de création des runs : anti-doublon, limite de concurrence, journalisation, lancement.
 */
import { prisma } from './lib/prisma';
import { writeLog } from './lib/logger';
import { WorkflowExecutor } from './executor';
import type { DispatchResult, TriggerEvent } from './triggers/types';

/** Garde-fou : nombre maximal d'exécutions simultanées (en file ou en cours) par workflow. */
export const MAX_CONCURRENT_RUNS_PER_WORKFLOW = 3;

/** Runs en cours d'exécution dans ce processus (évite de lancer deux fois le même run). */
const activeRunIds = new Set<string>();

/** Lance l'exécution d'un run en arrière-plan. Sans effet si le run est déjà en cours ici. */
export function startRun(runId: string): void {
    if (activeRunIds.has(runId)) return;
    activeRunIds.add(runId);
    new WorkflowExecutor()
        .execute(runId)
        .catch(async (err: Error) => {
            console.error(`Erreur exécution ${runId}:`, err.message);
            await prisma.run.update({
                where: { id: runId },
                data: { status: 'failed', error_message: err.message, finished_at: new Date() },
            }).catch(() => { });
        })
        .finally(() => activeRunIds.delete(runId));
}

/**
 * Reprend les exécutions restées « en file » (redémarrage du moteur, relance demandée par l'API).
 * Appelée à intervalle régulier : une erreur passagère (base de données injoignable) est journalisée
 * et la prochaine tentative réessaie, au lieu de faire tomber tout le moteur.
 */
export async function reprendreRunsEnFile(): Promise<void> {
    try {
        const enFile = await prisma.run.findMany({
            where: { status: 'queued' },
            select: { id: true },
            orderBy: { created_at: 'asc' },
            take: 10,
        });
        for (const run of enFile) startRun(run.id);   // startRun ignore les runs déjà en cours ici
    } catch (err) {
        console.error('Reprise des exécutions en file impossible (nouvelle tentative au prochain cycle) :', (err as Error).message.split('\n').pop());
    }
}

/**
 * Lance un run seulement s'il est encore en file (utilisé quand l'API demande une exécution immédiate,
 * par exemple après « Relancer »). Évite de rejouer un run déjà terminé ou en cours.
 */
export async function startQueuedRun(runId: string): Promise<boolean> {
    const run = await prisma.run.findUnique({ where: { id: runId }, select: { status: true } });
    if (!run || run.status !== 'queued') return false;
    startRun(runId);
    return true;
}

/** Identifiant d'événement par défaut, stable quand la source fournit un identifiant (mail, update Telegram). */
export function deriveExternalId(type: string, payload: Record<string, unknown>): string {
    if (payload.message_id) return `gmail_${payload.message_id}`;
    if (payload.update_id) return String(payload.update_id);
    if (payload.uid) return `email_${payload.uid}`;
    return `${type}_${Date.now()}_${Math.random().toString(36).slice(2)}`;
}

export async function dispatchTrigger(event: TriggerEvent): Promise<DispatchResult> {
    const trigger = await prisma.trigger.findUnique({
        where: { id: event.triggerId },
        include: { workflow: true },
    });
    if (!trigger) return { accepted: false, reason: 'not_found' };
    if (!trigger.enabled || trigger.workflow.status !== 'active') return { accepted: false, reason: 'inactive' };

    const workflowId = trigger.workflow_id;
    const externalId = event.externalId ?? deriveExternalId(trigger.type, event.payload);

    // Limite de concurrence vérifiée AVANT de marquer l'événement comme traité : un événement refusé
    // pour cause de surcharge pourra être renvoyé plus tard.
    const enCours = await prisma.run.count({
        where: { workflow_id: workflowId, status: { in: ['queued', 'running'] } },
    });
    if (enCours >= MAX_CONCURRENT_RUNS_PER_WORKFLOW) {
        await writeLog(workflowId, 'warn', 'Limite d\'exécutions simultanées atteinte, événement refusé', { externalId });
        return { accepted: false, reason: 'limit' };
    }

    // Anti-doublon : la contrainte unique (trigger_id, external_id) garantit un seul traitement
    try {
        await prisma.processedEvent.create({ data: { trigger_id: trigger.id, external_id: externalId } });
    } catch {
        return { accepted: false, reason: 'duplicate' };
    }

    const run = await prisma.run.create({
        data: {
            workflow_id: workflowId,
            trigger_id: trigger.id,
            status: 'queued',
            trigger_payload: event.payload as any,
        },
    });
    await prisma.workflow.update({ where: { id: workflowId }, data: { last_run_at: new Date() } });
    await writeLog(workflowId, 'info', `Exécution créée (trigger « ${trigger.name} »)`, { run_id: run.id }, run.id);

    startRun(run.id);
    return { accepted: true, runId: run.id };
}
