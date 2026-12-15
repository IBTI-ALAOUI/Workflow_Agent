import { FastifyReply } from 'fastify';
import type { SSEEvent } from '@workflow/shared';

// Stocke les connexions SSE actives par workflowId
const connections = new Map<string, Set<FastifyReply>>();

export function addSSEClient(workflowId: string, reply: FastifyReply) {
    if (!connections.has(workflowId)) {
        connections.set(workflowId, new Set());
    }
    connections.get(workflowId)!.add(reply);
}

export function removeSSEClient(workflowId: string, reply: FastifyReply) {
    connections.get(workflowId)?.delete(reply);
}

export function broadcastToWorkflow(workflowId: string, event: SSEEvent) {
    const clients = connections.get(workflowId);
    if (!clients || clients.size === 0) return;

    const data = `event: ${event.type}\ndata: ${JSON.stringify(event.data)}\n\n`;
    const deadClients: FastifyReply[] = [];

    for (const client of clients) {
        try {
            client.raw.write(data);
        } catch {
            deadClients.push(client);
        }
    }

    for (const dead of deadClients) {
        clients.delete(dead);
    }
}
