import { FastifyInstance } from 'fastify';
import { prisma } from '../lib/prisma';
import { CreateCredentialSchema } from '@workflow/shared';
import { encrypt, decrypt } from '../lib/crypto';
import { authenticate } from '../lib/auth';
import type { GoogleTokenData } from '../lib/googleAuth';

export async function credentialRoutes(app: FastifyInstance) {
    app.addHook('preHandler', authenticate);

    // Lister (sans secrets)
    app.get('/', async (req, reply) => {
        const credentials = await prisma.credential.findMany({
            where: { user_id: req.user.id },
            select: { id: true, name: true, type: true, created_at: true, updated_at: true },
            orderBy: { name: 'asc' },
        });
        return reply.send(credentials);
    });

    // Statut d'un credential Google (email associé, expiration token)
    app.get('/:id/google-status', async (req, reply) => {
        const { id } = req.params as { id: string };
        const cred = await prisma.credential.findFirst({
            where: { id, user_id: req.user.id, type: 'google_oauth' },
            select: { id: true, name: true, encrypted_data: true, updated_at: true },
        });
        if (!cred) return reply.status(404).send({ code: 'NOT_FOUND', message: 'Credential introuvable' });

        try {
            const data = JSON.parse(decrypt(cred.encrypted_data)) as GoogleTokenData;
            const expiresAt = new Date(data.expiry_date).toISOString();
            const isExpired = Date.now() >= data.expiry_date - 120_000;
            return reply.send({
                id: cred.id,
                name: cred.name,
                google_email: data.google_email || null,
                has_refresh_token: Boolean(data.refresh_token),
                expires_at: expiresAt,
                is_expired: isExpired,
                updated_at: cred.updated_at,
            });
        } catch {
            return reply.status(400).send({ code: 'DECRYPT_ERROR', message: 'Impossible de lire ce credential' });
        }
    });

    // Créer
    app.post('/', async (req, reply) => {
        const body = CreateCredentialSchema.safeParse(req.body);
        if (!body.success) {
            return reply.status(400).send({ code: 'VALIDATION_ERROR', message: 'Données invalides', details: body.error.flatten() });
        }
        const { name, type, data } = body.data;
        const encrypted_data = encrypt(JSON.stringify(data));
        const credential = await prisma.credential.create({
            data: { user_id: req.user.id, name, type, encrypted_data },
            select: { id: true, name: true, type: true, created_at: true, updated_at: true },
        });
        return reply.status(201).send(credential);
    });

    // Modifier
    app.patch('/:id', async (req, reply) => {
        const { id } = req.params as { id: string };
        const existing = await prisma.credential.findFirst({ where: { id, user_id: req.user.id } });
        if (!existing) return reply.status(404).send({ code: 'NOT_FOUND', message: 'Credential introuvable' });

        const body = CreateCredentialSchema.partial().safeParse(req.body);
        if (!body.success) {
            return reply.status(400).send({ code: 'VALIDATION_ERROR', message: 'Données invalides', details: body.error.flatten() });
        }
        const updateData: Record<string, unknown> = {};
        if (body.data.name) updateData.name = body.data.name;
        if (body.data.type) updateData.type = body.data.type;
        if (body.data.data) updateData.encrypted_data = encrypt(JSON.stringify(body.data.data));

        const credential = await prisma.credential.update({
            where: { id },
            data: updateData,
            select: { id: true, name: true, type: true, created_at: true, updated_at: true },
        });
        return reply.send(credential);
    });

    // Supprimer
    app.delete('/:id', async (req, reply) => {
        const { id } = req.params as { id: string };
        const existing = await prisma.credential.findFirst({ where: { id, user_id: req.user.id } });
        if (!existing) return reply.status(404).send({ code: 'NOT_FOUND', message: 'Credential introuvable' });
        await prisma.credential.delete({ where: { id } });
        return reply.status(204).send();
    });
}
