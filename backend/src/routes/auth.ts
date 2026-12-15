import { FastifyInstance } from 'fastify';
import bcrypt from 'bcryptjs';
import { prisma } from '../lib/prisma';
import { RegisterSchema, LoginSchema } from '@workflow/shared';
import { authenticate } from '../lib/auth';

export async function authRoutes(app: FastifyInstance) {
    // Inscription
    app.post('/register', async (req, reply) => {
        const body = RegisterSchema.safeParse(req.body);
        if (!body.success) {
            return reply.status(400).send({ code: 'VALIDATION_ERROR', message: 'Données invalides', details: body.error.flatten() });
        }
        const { email, password } = body.data;

        const existing = await prisma.user.findUnique({ where: { email } });
        if (existing) {
            return reply.status(409).send({ code: 'EMAIL_TAKEN', message: 'Cet email est déjà utilisé' });
        }

        const password_hash = await bcrypt.hash(password, 12);
        const user = await prisma.user.create({ data: { email, password_hash } });

        const token = app.jwt.sign({ id: user.id, email: user.email });
        return reply.status(201).send({ token, user: { id: user.id, email: user.email } });
    });

    // Connexion
    app.post('/login', async (req, reply) => {
        const body = LoginSchema.safeParse(req.body);
        if (!body.success) {
            return reply.status(400).send({ code: 'VALIDATION_ERROR', message: 'Données invalides', details: body.error.flatten() });
        }
        const { email, password } = body.data;

        const user = await prisma.user.findUnique({ where: { email } });
        if (!user) {
            return reply.status(401).send({ code: 'INVALID_CREDENTIALS', message: 'Email ou mot de passe incorrect' });
        }

        const valid = await bcrypt.compare(password, user.password_hash);
        if (!valid) {
            return reply.status(401).send({ code: 'INVALID_CREDENTIALS', message: 'Email ou mot de passe incorrect' });
        }

        const token = app.jwt.sign({ id: user.id, email: user.email });
        return reply.send({ token, user: { id: user.id, email: user.email } });
    });

    // Utilisateur courant
    app.get('/me', {
        preHandler: [authenticate],
    }, async (req, reply) => {
        const user = await prisma.user.findUnique({
            where: { id: req.user.id },
            select: { id: true, email: true, created_at: true },
        });
        if (!user) return reply.status(404).send({ code: 'NOT_FOUND', message: 'Utilisateur introuvable' });
        return reply.send(user);
    });
}
