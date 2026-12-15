import { FastifyInstance } from 'fastify';
import { prisma } from '../lib/prisma';
import { CreateTriggerSchema, UpdateTriggerSchema, TelegramTriggerConfigSchema, EmailImapTriggerConfigSchema, WebhookTriggerConfigSchema, ScheduleTriggerConfigSchema, GmailTriggerConfigSchema } from '@workflow/shared';
import { authenticate } from '../lib/auth';
import crypto from 'crypto';
import { z } from 'zod';

export async function triggerRoutes(app: FastifyInstance) {
    app.addHook('preHandler', authenticate);

    // Vérifier que le workflow appartient à l'utilisateur
    async function checkWorkflow(workflowId: string, userId: string) {
        return prisma.workflow.findFirst({ where: { id: workflowId, user_id: userId } });
    }

    // Valider la config selon le type de trigger
    function validateTriggerConfig(type: string, config: Record<string, unknown>): string | null {
        const schemas: Record<string, z.ZodType> = {
            telegram: TelegramTriggerConfigSchema,
            email_imap: EmailImapTriggerConfigSchema,
            webhook: WebhookTriggerConfigSchema,
            schedule: ScheduleTriggerConfigSchema,
            gmail: GmailTriggerConfigSchema,
        };
        const schema = schemas[type];
        if (!schema) return null;
        const result = schema.safeParse(config);
        if (!result.success) return result.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join(', ');
        return null;
    }

    // Lister
    app.get('/', async (req, reply) => {
        const { workflowId } = req.params as { workflowId: string };
        const wf = await checkWorkflow(workflowId, req.user.id);
        if (!wf) return reply.status(404).send({ code: 'NOT_FOUND', message: 'Workflow introuvable' });

        const triggers = await prisma.trigger.findMany({ where: { workflow_id: workflowId } });
        return reply.send(triggers);
    });

    // Créer
    app.post('/', async (req, reply) => {
        const { workflowId } = req.params as { workflowId: string };
        const wf = await checkWorkflow(workflowId, req.user.id);
        if (!wf) return reply.status(404).send({ code: 'NOT_FOUND', message: 'Workflow introuvable' });

        const body = CreateTriggerSchema.safeParse(req.body);
        if (!body.success) {
            return reply.status(400).send({ code: 'VALIDATION_ERROR', message: 'Données invalides', details: body.error.flatten() });
        }

        const configError = validateTriggerConfig(body.data.type, body.data.config as Record<string, unknown>);
        if (configError) {
            return reply.status(400).send({ code: 'VALIDATION_ERROR', message: 'Configuration invalide', details: { config: configError } });
        }

        let config = body.data.config as object;
        if (body.data.type === 'webhook') {
            config = { ...config, secret: crypto.randomBytes(16).toString('hex') };
        }

        const trigger = await prisma.trigger.create({
            data: { ...body.data, config, workflow_id: workflowId },
        });
        return reply.status(201).send(trigger);
    });

    // Modifier
    app.patch('/:triggerId', async (req, reply) => {
        const { workflowId, triggerId } = req.params as { workflowId: string; triggerId: string };
        const wf = await checkWorkflow(workflowId, req.user.id);
        if (!wf) return reply.status(404).send({ code: 'NOT_FOUND', message: 'Workflow introuvable' });

        const existing = await prisma.trigger.findFirst({ where: { id: triggerId, workflow_id: workflowId } });
        if (!existing) return reply.status(404).send({ code: 'NOT_FOUND', message: 'Trigger introuvable' });

        const body = UpdateTriggerSchema.safeParse(req.body);
        if (!body.success) {
            return reply.status(400).send({ code: 'VALIDATION_ERROR', message: 'Données invalides', details: body.error.flatten() });
        }

        if (body.data.type && body.data.config) {
            const configError = validateTriggerConfig(body.data.type, body.data.config as Record<string, unknown>);
            if (configError) {
                return reply.status(400).send({ code: 'VALIDATION_ERROR', message: 'Configuration invalide', details: { config: configError } });
            }
        }

        const trigger = await prisma.trigger.update({ where: { id: triggerId }, data: body.data as any });
        return reply.send(trigger);
    });

    // Supprimer
    app.delete('/:triggerId', async (req, reply) => {
        const { workflowId, triggerId } = req.params as { workflowId: string; triggerId: string };
        const wf = await checkWorkflow(workflowId, req.user.id);
        if (!wf) return reply.status(404).send({ code: 'NOT_FOUND', message: 'Workflow introuvable' });

        await prisma.trigger.delete({ where: { id: triggerId } });
        return reply.status(204).send();
    });

    // Activer / désactiver
    app.post('/:triggerId/toggle', async (req, reply) => {
        const { workflowId, triggerId } = req.params as { workflowId: string; triggerId: string };
        const wf = await checkWorkflow(workflowId, req.user.id);
        if (!wf) return reply.status(404).send({ code: 'NOT_FOUND', message: 'Workflow introuvable' });

        const existing = await prisma.trigger.findFirst({ where: { id: triggerId, workflow_id: workflowId } });
        if (!existing) return reply.status(404).send({ code: 'NOT_FOUND', message: 'Trigger introuvable' });

        const trigger = await prisma.trigger.update({
            where: { id: triggerId },
            data: { enabled: !existing.enabled },
        });
        return reply.send(trigger);
    });

    // Tester la connexion
    app.post('/:triggerId/test', async (req, reply) => {
        const { workflowId, triggerId } = req.params as { workflowId: string; triggerId: string };
        const wf = await checkWorkflow(workflowId, req.user.id);
        if (!wf) return reply.status(404).send({ code: 'NOT_FOUND', message: 'Workflow introuvable' });

        const trigger = await prisma.trigger.findFirst({
            where: { id: triggerId, workflow_id: workflowId },
            include: { credential: true },
        });
        if (!trigger) return reply.status(404).send({ code: 'NOT_FOUND', message: 'Trigger introuvable' });

        try {
            if (trigger.type === 'telegram') {
                const { decrypt } = await import('../lib/crypto');
                if (!trigger.credential) throw new Error('Credential Telegram manquant');
                const cred = JSON.parse(decrypt(trigger.credential.encrypted_data));
                const res = await fetch(`https://api.telegram.org/bot${cred.token}/getMe`);
                const data = await res.json() as { ok: boolean; result?: { username: string } };
                if (!data.ok) throw new Error('Token Telegram invalide');
                return reply.send({ success: true, message: `Connecté en tant que @${data.result?.username}` });
            }

            if (trigger.type === 'webhook') {
                const config = trigger.config as Record<string, string>;
                const url = `${process.env.API_URL || ''}/api/webhooks/${triggerId}`;
                return reply.send({ success: true, message: `URL webhook : ${url}`, webhook_url: url, secret: config.secret });
            }

            if (trigger.type === 'email_imap') {
                const { decrypt } = await import('../lib/crypto');
                if (!trigger.credential) throw new Error('Credential IMAP manquant');
                const cred = JSON.parse(decrypt(trigger.credential.encrypted_data));
                const config = trigger.config as Record<string, unknown>;

                const Imap = (await import('imap')).default;
                await new Promise<void>((resolve, reject) => {
                    const imap = new Imap({
                        user: cred.user,
                        password: cred.password,
                        host: config.host as string,
                        port: config.port as number,
                        tls: config.ssl as boolean,
                        tlsOptions: { rejectUnauthorized: false },
                        authTimeout: 10000,
                    });
                    imap.once('ready', () => { imap.end(); resolve(); });
                    imap.once('error', (err: Error) => { reject(err); });
                    imap.connect();
                });
                return reply.send({ success: true, message: `Connexion IMAP réussie à ${config.host}:${config.port}` });
            }

            if (trigger.type === 'schedule') {
                const config = trigger.config as Record<string, string>;
                return reply.send({ success: true, message: `Planification configurée : ${config.cron}` });
            }

            if (trigger.type === 'gmail') {
                if (!trigger.credential_id) throw new Error('Connexion Google manquante');
                const { ensureFreshGoogleToken, googleHttpError } = await import('../lib/googleAuth');
                const accessToken = await ensureFreshGoogleToken(trigger.credential_id, req.user.id);
                const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile', {
                    headers: { Authorization: `Bearer ${accessToken}` },
                });
                if (!res.ok) throw googleHttpError('Gmail', res.status, await res.text());
                const profile = await res.json() as { emailAddress?: string };
                return reply.send({ success: true, message: `Gmail OK — ${profile.emailAddress || 'compte connecté'}` });
            }

            return reply.send({ success: true, message: 'Configuration valide' });
        } catch (err) {
            return reply.send({ success: false, message: (err as Error).message });
        }
    });
}
