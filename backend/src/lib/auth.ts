import { FastifyRequest, FastifyReply } from 'fastify';

export async function authenticate(req: FastifyRequest, reply: FastifyReply) {
    try {
        await req.jwtVerify();
    } catch {
        reply.status(401).send({ code: 'UNAUTHORIZED', message: 'Authentification requise' });
    }
}

export interface JwtPayload {
    id: string;
    email: string;
}

declare module '@fastify/jwt' {
    interface FastifyJWT {
        payload: JwtPayload;
        user: JwtPayload;
    }
}
