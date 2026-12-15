import { prisma } from './prisma';

type LogLevel = 'info' | 'warn' | 'error';

export async function writeLog(
    workflowId: string,
    level: LogLevel,
    message: string,
    context?: Record<string, unknown>,
    runId?: string
) {
    // Ne jamais écrire de secrets dans les logs
    const safeContext = context ? sanitizeContext(context) : null;

    try {
        const log = await prisma.log.create({
            data: { workflow_id: workflowId, run_id: runId, level, message, context: safeContext as any },
        });

        // Notifier via l'API SSE (en appelant le backend)
        const apiUrl = process.env.API_URL || 'http://localhost:3001';
        fetch(`${apiUrl}/api/internal/sse/broadcast`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Internal-Key': process.env.INTERNAL_KEY || '' },
            body: JSON.stringify({ workflowId, event: { type: 'log', data: log } }),
        }).catch(() => { }); // Ignorer les erreurs de diffusion SSE

        return log;
    } catch (err) {
        console.error('Erreur écriture log:', err);
    }
}

function sanitizeContext(ctx: Record<string, unknown>): Record<string, unknown> {
    const sensitiveKeys = ['password', 'token', 'secret', 'key', 'credential', 'auth', 'access_token', 'refresh_token', 'authorization'];
    const result: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(ctx)) {
        if (sensitiveKeys.some(s => k.toLowerCase().includes(s))) {
            result[k] = '[REDACTED]';
        } else {
            result[k] = v;
        }
    }
    return result;
}
