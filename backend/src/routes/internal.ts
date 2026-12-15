/**
 * Routes internes — utilisées par le moteur d'exécution uniquement
 * Protégées par une clé interne (X-Internal-Key), pas de JWT
 */
import { FastifyInstance } from 'fastify';
import { broadcastToWorkflow } from '../lib/sseManager';
import type { SSEEvent } from '@workflow/shared';

export async function internalRoutes(app: FastifyInstance) {
    function checkKey(req: any, reply: any): boolean {
        const key = req.headers['x-internal-key'];
        const expectedKey = process.env.INTERNAL_KEY;
        if (!expectedKey || key !== expectedKey) {
            reply.status(403).send({ code: 'FORBIDDEN', message: 'Clé interne invalide' });
            return false;
        }
        return true;
    }

    // Broadcast SSE vers les clients connectés d'un workflow
    app.post('/sse/broadcast', async (req, reply) => {
        if (!checkKey(req, reply)) return;

        const { workflowId, event } = req.body as { workflowId: string; event: SSEEvent };
        if (!workflowId || !event) {
            return reply.status(400).send({ code: 'BAD_REQUEST', message: 'workflowId et event requis' });
        }
        broadcastToWorkflow(workflowId, event);
        return { ok: true };
    });

    // Déclencher l'exécution d'un run (appelé par le backend lui-même pour les retries)
    // Le moteur poll aussi les queued runs au démarrage
    app.post('/execute', async (req, reply) => {
        if (!checkKey(req, reply)) return;
        // Cette route est appelée par le backend ; le moteur écoute via pg ou polling.
        // On se contente de renvoyer ok — le moteur va exécuter le run queued.
        return { ok: true };
    });
}
