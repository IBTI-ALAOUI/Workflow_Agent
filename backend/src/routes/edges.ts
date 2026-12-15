import { FastifyInstance } from 'fastify';
import { prisma } from '../lib/prisma';
import { CreateEdgeSchema } from '@workflow/shared';
import { wouldCreateCycle } from '@workflow/shared';
import { authenticate } from '../lib/auth';

export async function edgeRoutes(app: FastifyInstance) {
    app.addHook('preHandler', authenticate);

    async function checkWorkflow(workflowId: string, userId: string) {
        return prisma.workflow.findFirst({ where: { id: workflowId, user_id: userId } });
    }

    // Créer un lien
    app.post('/', async (req, reply) => {
        const { workflowId } = req.params as { workflowId: string };
        const wf = await checkWorkflow(workflowId, req.user.id);
        if (!wf) return reply.status(404).send({ code: 'NOT_FOUND', message: 'Workflow introuvable' });

        const body = CreateEdgeSchema.safeParse(req.body);
        if (!body.success) {
            return reply.status(400).send({ code: 'VALIDATION_ERROR', message: 'Données invalides', details: body.error.flatten() });
        }

        // Vérifier les cycles
        const existingEdges = await prisma.edge.findMany({
            where: { workflow_id: workflowId },
            select: { source_id: true, target_agent_id: true },
        });

        if (wouldCreateCycle(existingEdges, {
            source_id: body.data.source_id,
            target_agent_id: body.data.target_agent_id,
        })) {
            return reply.status(400).send({ code: 'CYCLE_DETECTED', message: 'Ce lien créerait une boucle dans le graphe' });
        }

        const edge = await prisma.edge.create({
            data: { ...body.data, workflow_id: workflowId },
        });
        return reply.status(201).send(edge);
    });

    // Supprimer un lien
    app.delete('/:edgeId', async (req, reply) => {
        const { workflowId, edgeId } = req.params as { workflowId: string; edgeId: string };
        const wf = await checkWorkflow(workflowId, req.user.id);
        if (!wf) return reply.status(404).send({ code: 'NOT_FOUND', message: 'Workflow introuvable' });

        const existing = await prisma.edge.findFirst({ where: { id: edgeId, workflow_id: workflowId } });
        if (!existing) return reply.status(404).send({ code: 'NOT_FOUND', message: 'Lien introuvable' });

        await prisma.edge.delete({ where: { id: edgeId } });
        return reply.status(204).send();
    });
}
