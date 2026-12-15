import { FastifyInstance } from 'fastify';
import { prisma } from '../lib/prisma';
import { broadcastToWorkflow } from '../lib/sseManager';

export async function webhookRoutes(app: FastifyInstance) {
    // Route publique — protégée par le secret du trigger
    app.post('/:triggerId', async (req, reply) => {
        const { triggerId } = req.params as { triggerId: string };
        const { secret } = req.query as { secret?: string };

        const trigger = await prisma.trigger.findFirst({
            where: { id: triggerId, type: 'webhook', enabled: true },
            include: { workflow: true },
        });

        if (!trigger) {
            return reply.status(404).send({ code: 'NOT_FOUND', message: 'Webhook introuvable' });
        }

        const config = trigger.config as Record<string, string>;
        if (config.secret && config.secret !== secret) {
            return reply.status(401).send({ code: 'UNAUTHORIZED', message: 'Secret invalide' });
        }

        if (trigger.workflow.status !== 'active') {
            return reply.status(200).send({ accepted: false, reason: 'Workflow inactif' });
        }

        const payload = req.body as Record<string, unknown> || {};
        const externalId = `webhook_${Date.now()}_${Math.random().toString(36).slice(2)}`;

        // Anti-doublon (best effort pour webhooks)
        const existing = await prisma.processedEvent.findUnique({
            where: { trigger_id_external_id: { trigger_id: triggerId, external_id: externalId } },
        });
        if (existing) return reply.send({ accepted: false, reason: 'Déjà traité' });

        await prisma.processedEvent.create({ data: { trigger_id: triggerId, external_id: externalId } });

        // Créer une exécution
        const run = await prisma.run.create({
            data: {
                workflow_id: trigger.workflow_id,
                trigger_id: triggerId,
                status: 'queued',
                trigger_payload: payload as any,
            },
        });

        // Mettre à jour last_run_at
        await prisma.workflow.update({
            where: { id: trigger.workflow_id },
            data: { last_run_at: new Date() },
        });

        // Log + SSE
        const log = await prisma.log.create({
            data: {
                workflow_id: trigger.workflow_id,
                run_id: run.id,
                level: 'info',
                message: `Webhook reçu, exécution démarrée`,
                context: { payload } as any,
            },
        });

        broadcastToWorkflow(trigger.workflow_id, { type: 'log', data: log as any });
        broadcastToWorkflow(trigger.workflow_id, { type: 'run_update', data: { id: run.id, status: run.status, finished_at: null, duration_ms: null } });

        return reply.send({ accepted: true, run_id: run.id });
    });
}
