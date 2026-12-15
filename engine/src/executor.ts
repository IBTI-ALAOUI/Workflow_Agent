/**
 * WorkflowExecutor — parcourt et exécute le graphe d'un workflow
 */
import { prisma } from './lib/prisma';
import { decrypt } from './lib/crypto';
import { writeLog } from './lib/logger';
import { topologicalSort } from '@workflow/shared';
import { parseJsonObject } from '@workflow/shared';
import { jsonSchemaToZod, validateAgainstSchema } from '@workflow/shared';
import { runLlmAgent } from './agents/llm';
import { fusionnerSortie } from './lib/passthrough';
import { runHttpRequestAgent } from './agents/http_request';
import { runSendTelegramAgent } from './agents/send_telegram';
import { runSendEmailAgent } from './agents/send_email';
import { runConditionAgent } from './agents/condition';
import { runTransformAgent } from './agents/transform';
import { runSheetsAppendAgent } from './agents/sheets_append';
import { runSetDataAgent } from './agents/set_data';
import { runMlPredictionAgent } from './agents/ml_prediction';
import type { Agent, Edge } from '@prisma/client';

const MAX_STEPS_PER_RUN = 50;

export class WorkflowExecutor {
    async execute(runId: string): Promise<void> {
        const run = await prisma.run.findUnique({
            where: { id: runId },
            include: {
                workflow: { include: { agents: true, edges: true } },
                trigger: true,
            },
        });

        if (!run) throw new Error(`Run ${runId} introuvable`);

        const { workflow } = run;

        // Mettre à jour le statut de l'exécution
        await prisma.run.update({
            where: { id: runId },
            data: { status: 'running', started_at: new Date() },
        });
        await this.broadcastRunUpdate(run.workflow_id, runId, 'running');

        await writeLog(workflow.id, 'info', `Début d'exécution`, { run_id: runId }, runId);

        // Trier topologiquement les agents depuis le trigger
        const agentOrder = topologicalSort(run.trigger_id, workflow.edges as Edge[]);

        if (agentOrder.length === 0) {
            await this.finishRun(runId, workflow.id, 'success');
            return;
        }

        if (agentOrder.length > MAX_STEPS_PER_RUN) {
            await this.finishRun(runId, workflow.id, 'failed', 'Trop d\'étapes dans le graphe');
            return;
        }

        const agentsMap = new Map(workflow.agents.map((a: Agent) => [a.id, a]));
        const edgesMap = workflow.edges as Edge[];

        // Entrée initiale = payload du trigger
        let currentInput: Record<string, unknown> = run.trigger_payload as Record<string, unknown>;
        const stepOutputs: Record<string, Record<string, unknown>> = {};
        // Le trigger « produit » son payload : sans cela, un agent relié directement au trigger
        // n'aurait aucun prédécesseur disponible et serait ignoré (skipped) à chaque exécution.
        stepOutputs[run.trigger_id] = currentInput;

        let hasFailure = false;
        const skippedAgents = new Set<string>();

        for (const agentId of agentOrder) {
            if (skippedAgents.has(agentId)) {
                await writeLog(workflow.id, 'info', `Agent ignoré (branche skipped)`, { agent_id: agentId }, runId);
                continue;
            }

            const agent = agentsMap.get(agentId);
            if (!agent || !agent.enabled) {
                skippedAgents.add(agentId);
                continue;
            }

            // Déterminer l'entrée de cet agent
            const incomingEdges = edgesMap.filter(
                (e) => e.target_agent_id === agentId
            );

            if (incomingEdges.length > 0) {
                // Jonction : fusionner les sorties de tous les prédécesseurs disponibles
                const availablePredecessors = incomingEdges.filter(
                    (e) => stepOutputs[e.source_id] !== undefined
                );

                if (availablePredecessors.length === 0) {
                    // Aucun prédécesseur n'a produit de sortie → skip
                    skippedAgents.add(agentId);
                    continue;
                }

                if (availablePredecessors.length === 1) {
                    // Un seul prédécesseur : utiliser sa sortie directement
                    currentInput = stepOutputs[availablePredecessors[0].source_id];
                } else {
                    // Plusieurs prédécesseurs : fusionner leurs sorties sous leurs IDs
                    const merged: Record<string, unknown> = {};
                    for (const edge of availablePredecessors) {
                        merged[edge.source_id] = stepOutputs[edge.source_id];
                    }
                    // Aussi aplatir le dernier pour rétrocompatibilité
                    const last = stepOutputs[availablePredecessors[availablePredecessors.length - 1].source_id];
                    Object.assign(merged, last);
                    currentInput = merged;
                }
            }

            // Résoudre l'input_template si défini
            if (agent.input_template) {
                currentInput = resolveInputTemplate(agent.input_template, currentInput, stepOutputs);
            }

            // Créer le step
            const step = await prisma.runStep.create({
                data: {
                    run_id: runId,
                    agent_id: agentId,
                    status: 'running',
                    input: currentInput as any,
                    started_at: new Date(),
                    attempt: 1,
                },
            });

            await this.broadcastStepUpdate(workflow.id, step.id, runId, agentId, 'running');
            await writeLog(workflow.id, 'info', `Début agent "${agent.name}"`, { agent_id: agentId, type: agent.type }, runId);

            let output: Record<string, unknown> | null = null;
            let stepError: string | null = null;
            let succeeded = false;
            let validationError: string | undefined;

            // Tentatives avec retry (max 2 selon la contrainte utilisateur)
            const maxAttempts = (agent.max_retries ?? 2) + 1;

            let tentativesUtilisees = 0;
            for (let attempt = 1; attempt <= maxAttempts; attempt++) {
                tentativesUtilisees = attempt;
                try {
                    output = await this.executeAgent(agent, currentInput, validationError);
                    succeeded = true;
                    break;
                } catch (err) {
                    stepError = (err as Error).message;
                    // Réinjecter l'erreur de validation pour guider le modèle au retry
                    if ((err as any).isValidationError) {
                        validationError = stepError;
                    }
                    if (attempt < maxAttempts) {
                        const delay = attempt * 2000; // délai croissant
                        await writeLog(workflow.id, 'warn',
                            `Tentative ${attempt}/${maxAttempts} échouée pour "${agent.name}" : ${stepError}`,
                            { agent_id: agentId, attempt },
                            runId
                        );
                        await prisma.runStep.update({ where: { id: step.id }, data: { attempt, status: 'running' } });
                        await new Promise(r => setTimeout(r, delay));
                    }
                }
            }

            const finishedAt = new Date();
            const durationMs = finishedAt.getTime() - step.started_at!.getTime();

            if (succeeded && output !== null) {
                await prisma.runStep.update({
                    where: { id: step.id },
                    data: { status: 'success', output: output as any, finished_at: finishedAt, duration_ms: durationMs, attempt: tentativesUtilisees },
                });
                stepOutputs[agentId] = output;
                await this.broadcastStepUpdate(workflow.id, step.id, runId, agentId, 'success');
                await writeLog(workflow.id, 'info', `Agent "${agent.name}" terminé avec succès`, { agent_id: agentId, duration_ms: durationMs }, runId);

                // Gestion condition : marquer les branches non prises comme skipped
                if (agent.type === 'condition' && output.branch) {
                    this.markSkippedBranches(agentId, output.branch as string, edgesMap, skippedAgents);
                }

                currentInput = output;
            } else {
                await prisma.runStep.update({
                    where: { id: step.id },
                    data: {
                        status: 'failed',
                        error_message: stepError,
                        finished_at: finishedAt,
                        duration_ms: durationMs,
                        attempt: maxAttempts,
                    },
                });
                hasFailure = true;
                await this.broadcastStepUpdate(workflow.id, step.id, runId, agentId, 'failed');
                await writeLog(workflow.id, 'error', `Agent "${agent.name}" échoué : ${stepError}`, { agent_id: agentId }, runId);

                // Marquer les agents descendants comme skipped
                this.markDescendantsSkipped(agentId, edgesMap, skippedAgents, agentOrder);
            }
        }

        // Marquer les steps skippés
        for (const agentId of skippedAgents) {
            const existingStep = await prisma.runStep.findFirst({
                where: { run_id: runId, agent_id: agentId },
            });
            if (!existingStep) {
                const step = await prisma.runStep.create({
                    data: {
                        run_id: runId,
                        agent_id: agentId,
                        status: 'skipped',
                        started_at: new Date(),
                        finished_at: new Date(),
                        duration_ms: 0,
                    },
                });
                await this.broadcastStepUpdate(workflow.id, step.id, runId, agentId, 'skipped');
            }
        }

        // Calculer le statut final
        const finalStatus = hasFailure
            ? (skippedAgents.size > 0 ? 'partial' : 'failed')
            : 'success';

        await this.finishRun(runId, workflow.id, finalStatus);
    }

    private async executeAgent(
        agent: Agent,
        input: Record<string, unknown>,
        validationError?: string
    ): Promise<Record<string, unknown>> {
        const config = agent.config as Record<string, unknown>;
        const timeoutMs = (agent.timeout_seconds ?? 30) * 1000;

        // Charger le credential si nécessaire
        let credentialData: Record<string, unknown> | null = null;
        if (agent.credential_id) {
            const cred = await prisma.credential.findUnique({ where: { id: agent.credential_id } });
            if (cred) {
                credentialData = JSON.parse(decrypt(cred.encrypted_data));
            }
        }

        // Timeout wrapper
        const withTimeout = <T>(promise: Promise<T>): Promise<T> => {
            return Promise.race([
                promise,
                new Promise<T>((_, reject) =>
                    setTimeout(() => reject(new Error(`Délai d'attente dépassé (${agent.timeout_seconds}s)`)), timeoutMs)
                ),
            ]);
        };

        // Valider la sortie contre le schema_output de l'agent (si défini)
        const validateOutput = (output: Record<string, unknown>): Record<string, unknown> => {
            if (!agent.schema_output) return output;
            const result = validateAgainstSchema(agent.schema_output as unknown, output);
            if (!result.success) {
                const err = new Error(`Schéma de sortie invalide : ${result.error}`);
                (err as any).isValidationError = true;
                throw err;
            }
            return (result.data ?? output) as Record<string, unknown>;
        };

        switch (agent.type) {
            case 'llm': {
                const result = await withTimeout(runLlmAgent(
                    config as unknown as Parameters<typeof runLlmAgent>[0],
                    agent.instructions,
                    input,
                    credentialData as unknown as Parameters<typeof runLlmAgent>[3],
                    validationError
                ));
                const parsed = parseJsonObject(result.text);
                const output = parsed ? { ...result, ...parsed } : result as Record<string, unknown>;
                // Sécurité : limiter la taille de la sortie (10 Ko)
                const str = JSON.stringify(output);
                if (str.length > 10 * 1024) {
                    const err = new Error(`Sortie LLM trop volumineuse (${str.length} > 10240 octets)`);
                    (err as any).isValidationError = true;
                    throw err;
                }
                // Les données de l'étape précédente (ex. date, expéditeur, sujet d'un email) restent disponibles
                // pour la suite, sauf si « keep_input » est désactivé dans la configuration de l'agent.
                return fusionnerSortie(input, validateOutput(output), config.keep_input !== false);
            }

            case 'http_request': {
                const result = await withTimeout(runHttpRequestAgent(
                    config as unknown as Parameters<typeof runHttpRequestAgent>[0],
                    input
                ));
                return result as Record<string, unknown>;
            }

            case 'send_telegram': {
                if (!credentialData) throw new Error('Credential Telegram manquant');
                const result = await withTimeout(runSendTelegramAgent(
                    config as unknown as Parameters<typeof runSendTelegramAgent>[0],
                    input,
                    credentialData as unknown as Parameters<typeof runSendTelegramAgent>[2]
                ));
                return result as Record<string, unknown>;
            }

            case 'send_email': {
                if (!credentialData) throw new Error('Credential SMTP manquant');
                const result = await withTimeout(runSendEmailAgent(
                    config as unknown as Parameters<typeof runSendEmailAgent>[0],
                    input,
                    credentialData as unknown as Parameters<typeof runSendEmailAgent>[2]
                ));
                return result as Record<string, unknown>;
            }

            case 'condition': {
                const result = runConditionAgent(
                    config as unknown as Parameters<typeof runConditionAgent>[0],
                    input
                );
                // Les données de l'étape précédente restent disponibles sur chaque branche (ex. email -> feuille Sheets)
                return fusionnerSortie(input, result as unknown as Record<string, unknown>, true);
            }

            case 'transform': {
                const result = runTransformAgent(
                    config as unknown as Parameters<typeof runTransformAgent>[0],
                    input
                );
                return result as Record<string, unknown>;
            }

            case 'sheets_append': {
                if (!credentialData) throw new Error('Credential Google OAuth manquant pour Sheets');
                if (!agent.credential_id) throw new Error('credential_id manquant sur l\'agent sheets_append');
                const result = await withTimeout(runSheetsAppendAgent(
                    config as unknown as Parameters<typeof runSheetsAppendAgent>[0],
                    input,
                    credentialData as unknown as Parameters<typeof runSheetsAppendAgent>[2],
                    agent.credential_id
                ));
                return result as Record<string, unknown>;
            }

            case 'set_data': {
                const result = runSetDataAgent(
                    config as unknown as Parameters<typeof runSetDataAgent>[0],
                    input
                );
                return result as Record<string, unknown>;
            }

            case 'ml_prediction': {
                const result = await withTimeout(runMlPredictionAgent(
                    config as unknown as Parameters<typeof runMlPredictionAgent>[0],
                    input
                ));
                return { ...result };
            }

            default:
                throw new Error(`Type d'agent inconnu : ${agent.type}`);
        }
    }

    /**
     * Pour l'agent condition, marquer les edges de la branche non prise comme skipped
     * Convention : les edges sortants ont une condition "true" ou "false" (ou vide = toujours)
     */
    private markSkippedBranches(
        agentId: string,
        branch: string,
        edges: Edge[],
        skippedAgents: Set<string>
    ) {
        const outgoing = edges.filter(
            (e) => e.source_type === 'agent' && e.source_id === agentId
        );
        for (const edge of outgoing) {
            if (edge.condition && edge.condition !== branch) {
                skippedAgents.add(edge.target_agent_id);
            }
        }
    }

    private markDescendantsSkipped(
        failedAgentId: string,
        edges: Edge[],
        skippedAgents: Set<string>,
        agentOrder: string[]
    ) {
        const queue = [failedAgentId];
        const visited = new Set<string>();

        while (queue.length > 0) {
            const current = queue.shift()!;
            if (visited.has(current)) continue;
            visited.add(current);

            const outgoing = edges.filter(
                (e) => e.source_type === 'agent' && e.source_id === current
            );
            for (const edge of outgoing) {
                skippedAgents.add(edge.target_agent_id);
                queue.push(edge.target_agent_id);
            }
        }
    }

    private async finishRun(
        runId: string,
        workflowId: string,
        status: 'success' | 'failed' | 'partial',
        errorMessage?: string
    ) {
        const run = await prisma.run.findUnique({ where: { id: runId }, select: { started_at: true } });
        const finishedAt = new Date();
        const durationMs = run?.started_at
            ? finishedAt.getTime() - run.started_at.getTime()
            : null;

        await prisma.run.update({
            where: { id: runId },
            data: {
                status,
                finished_at: finishedAt,
                duration_ms: durationMs,
                error_message: errorMessage || null,
            },
        });

        await this.broadcastRunUpdate(workflowId, runId, status, finishedAt.toISOString(), durationMs);
        await writeLog(
            workflowId,
            status === 'success' ? 'info' : 'error',
            `Exécution terminée : ${status}`,
            { run_id: runId, duration_ms: durationMs },
            runId
        );
    }

    private async broadcastRunUpdate(
        workflowId: string,
        runId: string,
        status: string,
        finishedAt?: string,
        durationMs?: number | null
    ) {
        const apiUrl = process.env.API_URL || 'http://localhost:3001';
        const event = {
            type: 'run_update',
            data: { id: runId, status, finished_at: finishedAt, duration_ms: durationMs },
        };
        fetch(`${apiUrl}/api/internal/sse/broadcast`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-Internal-Key': process.env.INTERNAL_KEY || '',
            },
            body: JSON.stringify({ workflowId, event }),
        }).catch(() => { });
    }

    private async broadcastStepUpdate(
        workflowId: string,
        stepId: string,
        runId: string,
        agentId: string,
        status: string
    ) {
        const apiUrl = process.env.API_URL || 'http://localhost:3001';
        const event = {
            type: 'step_update',
            data: { id: stepId, run_id: runId, agent_id: agentId, status },
        };
        fetch(`${apiUrl}/api/internal/sse/broadcast`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-Internal-Key': process.env.INTERNAL_KEY || '',
            },
            body: JSON.stringify({ workflowId, event }),
        }).catch(() => { });
    }
}

/**
 * Résout un template d'entrée JSON avec les variables disponibles
 * Ex: { "message": "{{text}}", "previous": "{{outputs.agentId.text}}" }
 */
export function resolveInputTemplate(
    template: string,
    currentInput: Record<string, unknown>,
    stepOutputs: Record<string, Record<string, unknown>>
): Record<string, unknown> {
    try {
        const resolved = template.replace(/\{\{([^}]+)\}\}/g, (_match, path: string) => {
            const trimmed = path.trim();
            // {{outputs.agentId.field}} → accès aux sorties précédentes
            if (trimmed.startsWith('outputs.')) {
                const parts = trimmed.slice(8).split('.');
                const agentId = parts[0];
                const field = parts.slice(1).join('.');
                const output = stepOutputs[agentId];
                if (output) {
                    const value = field ? getNestedValue(output, field) : output;
                    return value !== undefined ? JSON.stringify(value) : 'null';
                }
                return 'null';
            }
            // {{field}} → accès à l'input courant
            const value = getNestedValue(currentInput, trimmed);
            return value !== undefined ? JSON.stringify(value) : 'null';
        });

        return JSON.parse(resolved);
    } catch {
        return currentInput;
    }
}

function getNestedValue(obj: Record<string, unknown>, path: string): unknown {
    if (!path) return obj;
    const parts = path.split('.');
    let current: unknown = obj;
    for (const part of parts) {
        if (current === null || current === undefined || typeof current !== 'object') return undefined;
        current = (current as Record<string, unknown>)[part];
    }
    return current;
}
