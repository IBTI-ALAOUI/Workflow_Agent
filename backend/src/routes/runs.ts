import { FastifyInstance } from 'fastify';
import { prisma } from '../lib/prisma';
import { authenticate } from '../lib/auth';
import { broadcastToWorkflow } from '../lib/sseManager';

export async function runRoutes(app: FastifyInstance) {
    app.addHook('preHandler', authenticate);

    async function checkWorkflow(workflowId: string, userId: string) {
        return prisma.workflow.findFirst({ where: { id: workflowId, user_id: userId } });
    }

    // Lister les exécutions d'un workflow
    app.get('/', async (req, reply) => {
        const { workflowId } = req.params as { workflowId: string };
        const wf = await checkWorkflow(workflowId, req.user.id);
        if (!wf) return reply.status(404).send({ code: 'NOT_FOUND', message: 'Workflow introuvable' });

        const query = req.query as {
            status?: string;
            from?: string;
            to?: string;
            page?: string;
            pageSize?: string;
        };

        const page = parseInt(query.page || '1');
        const pageSize = Math.min(parseInt(query.pageSize || '20'), 100);

        const where: Record<string, unknown> = { workflow_id: workflowId };
        if (query.status) where.status = query.status;
        if (query.from || query.to) {
            where.created_at = {
                ...(query.from ? { gte: new Date(query.from) } : {}),
                ...(query.to ? { lte: new Date(query.to) } : {}),
            };
        }

        const [runs, total] = await Promise.all([
            prisma.run.findMany({
                where,
                orderBy: { created_at: 'desc' },
                skip: (page - 1) * pageSize,
                take: pageSize,
                include: { trigger: { select: { name: true, type: true } } },
            }),
            prisma.run.count({ where }),
        ]);

        // Renvoie directement le tableau pour simplifier le frontend
        return reply.send(runs);
    });

    // Détail d'une exécution avec ses étapes
    app.get('/:runId', async (req, reply) => {
        const { workflowId, runId } = req.params as { workflowId: string; runId: string };
        const wf = await checkWorkflow(workflowId, req.user.id);
        if (!wf) return reply.status(404).send({ code: 'NOT_FOUND', message: 'Workflow introuvable' });

        const run = await prisma.run.findFirst({
            where: { id: runId, workflow_id: workflowId },
            include: {
                steps: {
                    include: { agent: { select: { name: true, type: true } } },
                    orderBy: { created_at: 'asc' },
                },
                trigger: { select: { name: true, type: true } },
            },
        });
        if (!run) return reply.status(404).send({ code: 'NOT_FOUND', message: 'Exécution introuvable' });
        return reply.send(run);
    });

    // Relancer une exécution échouée
    app.post('/:runId/retry', async (req, reply) => {
        const { workflowId, runId } = req.params as { workflowId: string; runId: string };
        const wf = await checkWorkflow(workflowId, req.user.id);
        if (!wf) return reply.status(404).send({ code: 'NOT_FOUND', message: 'Workflow introuvable' });

        const run = await prisma.run.findFirst({ where: { id: runId, workflow_id: workflowId } });
        if (!run) return reply.status(404).send({ code: 'NOT_FOUND', message: 'Exécution introuvable' });
        if (!['failed', 'partial'].includes(run.status)) {
            return reply.status(400).send({
                code: 'INVALID_STATUS',
                message: 'Seules les exécutions échouées peuvent être relancées',
            });
        }

        // Créer une nouvelle exécution avec le même payload
        const newRun = await prisma.run.create({
            data: {
                workflow_id: workflowId,
                trigger_id: run.trigger_id,
                status: 'queued',
                trigger_payload: run.trigger_payload as object,
            },
        });

        // Demander au moteur d'exécuter via l'API interne
        const engineUrl = process.env.ENGINE_URL || process.env.API_URL || 'http://localhost:3001';
        fetch(`${engineUrl}/api/internal/execute`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-Internal-Key': process.env.INTERNAL_KEY || '',
            },
            body: JSON.stringify({ runId: newRun.id }),
        }).catch(() => {
            // Le moteur vérifiera les queued runs au prochain cycle
        });

        // Broadcaster l'événement SSE
        broadcastToWorkflow(workflowId, {
            type: 'run_update',
            data: { id: newRun.id, status: 'queued', finished_at: null, duration_ms: null },
        });

        return reply.status(201).send(newRun);
    });
}
