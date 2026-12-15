import Fastify from 'fastify';
import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import rateLimit from '@fastify/rate-limit';
import { prisma } from './lib/prisma';
import { authRoutes } from './routes/auth';
import { workflowRoutes } from './routes/workflows';
import { triggerRoutes } from './routes/triggers';
import { agentRoutes } from './routes/agents';
import { edgeRoutes } from './routes/edges';
import { credentialRoutes } from './routes/credentials';
import { runRoutes } from './routes/runs';
import { monitoringRoutes } from './routes/monitoring';
import { sseRoutes } from './routes/sse';
import { webhookRoutes } from './routes/webhooks';
import { internalRoutes } from './routes/internal';
import { oauthRoutes } from './routes/oauth';

const app = Fastify({ logger: true });

async function bootstrap() {
    const jwtSecret = process.env.JWT_SECRET;
    if (!jwtSecret) throw new Error('JWT_SECRET manquante');

    // Plugins
    await app.register(cors, {
        origin: process.env.FRONTEND_URL || 'http://localhost:5173',
        credentials: true,
    });

    await app.register(jwt, {
        secret: jwtSecret,
        sign: { expiresIn: process.env.JWT_EXPIRES_IN || '7d' },
    });

    await app.register(rateLimit, {
        max: 200,
        timeWindow: '1 minute',
    });

    // Routes
    await app.register(authRoutes, { prefix: '/api/auth' });
    await app.register(workflowRoutes, { prefix: '/api/workflows' });
    await app.register(triggerRoutes, { prefix: '/api/workflows/:workflowId/triggers' });
    await app.register(agentRoutes, { prefix: '/api/workflows/:workflowId/agents' });
    await app.register(edgeRoutes, { prefix: '/api/workflows/:workflowId/edges' });
    await app.register(credentialRoutes, { prefix: '/api/credentials' });
    await app.register(runRoutes, { prefix: '/api/workflows/:workflowId/runs' });
    await app.register(monitoringRoutes, { prefix: '/api/workflows/:workflowId/monitoring' });
    await app.register(sseRoutes, { prefix: '/api/sse' });
    await app.register(webhookRoutes, { prefix: '/api/webhooks' });
    await app.register(internalRoutes, { prefix: '/api/internal' });
    await app.register(oauthRoutes, { prefix: '/api/oauth' });

    // Health check
    app.get('/health', async () => ({ status: 'ok' }));

    // Error handler
    app.setErrorHandler((error, _req, reply) => {
        app.log.error(error);
        const statusCode = error.statusCode || 500;
        reply.status(statusCode).send({
            code: error.code || 'INTERNAL_ERROR',
            message: error.message || 'Une erreur inattendue est survenue',
            details: error.validation || undefined,
        });
    });

    const port = parseInt(process.env.PORT || '3001');
    await app.listen({ port, host: '0.0.0.0' });
    console.log(`Backend démarré sur le port ${port}`);
}

bootstrap().catch((err) => {
    console.error(err);
    process.exit(1);
});

// Graceful shutdown
process.on('SIGTERM', async () => {
    await app.close();
    await prisma.$disconnect();
    process.exit(0);
});
