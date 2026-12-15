import { FastifyInstance } from 'fastify';
import { prisma } from '../lib/prisma';
import { addSSEClient, removeSSEClient } from '../lib/sseManager';

export async function sseRoutes(app: FastifyInstance) {
    // Route SSE par workflow
    app.get('/workflows/:workflowId/logs', async (req, reply) => {
        // Authentification via query param (SSE ne peut pas envoyer de header)
        const { token } = req.query as { token?: string };
        if (!token) {
            return reply.status(401).send({ code: 'UNAUTHORIZED', message: 'Token requis' });
        }

        let userId: string;
        try {
            const payload = app.jwt.verify<{ id: string }>(token);
            userId = payload.id;
        } catch {
            return reply.status(401).send({ code: 'UNAUTHORIZED', message: 'Token invalide' });
        }

        const { workflowId } = req.params as { workflowId: string };
        const wf = await prisma.workflow.findFirst({ where: { id: workflowId, user_id: userId } });
        if (!wf) return reply.status(404).send({ code: 'NOT_FOUND', message: 'Workflow introuvable' });

        // Configurer SSE
        reply.raw.setHeader('Content-Type', 'text/event-stream');
        reply.raw.setHeader('Cache-Control', 'no-cache');
        reply.raw.setHeader('Connection', 'keep-alive');
        reply.raw.setHeader('X-Accel-Buffering', 'no');
        reply.raw.flushHeaders();

        // Envoyer un heartbeat immédiat
        reply.raw.write(':heartbeat\n\n');
        addSSEClient(workflowId, reply);

        // Heartbeat toutes les 25 secondes
        const heartbeatInterval = setInterval(() => {
            try {
                reply.raw.write(':heartbeat\n\n');
            } catch {
                clearInterval(heartbeatInterval);
            }
        }, 25000);

        // Nettoyage à la déconnexion
        req.raw.on('close', () => {
            clearInterval(heartbeatInterval);
            removeSSEClient(workflowId, reply);
        });

        // Empêcher Fastify de fermer la réponse
        await new Promise<void>((resolve) => {
            req.raw.on('close', resolve);
        });
    });
}
