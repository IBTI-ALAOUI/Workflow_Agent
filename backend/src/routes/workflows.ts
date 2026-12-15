import { FastifyInstance } from 'fastify';
import { prisma } from '../lib/prisma';
import { CreateWorkflowSchema, UpdateWorkflowSchema, SaveGraphSchema } from '@workflow/shared';
import { wouldCreateCycle } from '@workflow/shared';
import { authenticate } from '../lib/auth';
import crypto from 'crypto';

export async function workflowRoutes(app: FastifyInstance) {
    app.addHook('preHandler', authenticate);

    // Lister les workflows
    app.get('/', async (req, reply) => {
        const workflows = await prisma.workflow.findMany({
            where: { user_id: req.user.id },
            orderBy: { updated_at: 'desc' },
            include: {
                _count: { select: { runs: true, triggers: true, agents: true } },
            },
        });
        return reply.send(workflows);
    });

    // Créer un workflow
    app.post('/', async (req, reply) => {
        const body = CreateWorkflowSchema.safeParse(req.body);
        if (!body.success) {
            return reply.status(400).send({ code: 'VALIDATION_ERROR', message: 'Données invalides', details: body.error.flatten() });
        }
        const workflow = await prisma.workflow.create({
            data: { ...body.data, user_id: req.user.id },
        });
        return reply.status(201).send(workflow);
    });

    // Lire un workflow avec triggers, agents, edges
    app.get('/:id', async (req, reply) => {
        const { id } = req.params as { id: string };
        const workflow = await prisma.workflow.findFirst({
            where: { id, user_id: req.user.id },
            include: { triggers: true, agents: true, edges: true },
        });
        if (!workflow) return reply.status(404).send({ code: 'NOT_FOUND', message: 'Workflow introuvable' });
        return reply.send(workflow);
    });

    // Modifier un workflow
    app.patch('/:id', async (req, reply) => {
        const { id } = req.params as { id: string };
        const body = UpdateWorkflowSchema.safeParse(req.body);
        if (!body.success) {
            return reply.status(400).send({ code: 'VALIDATION_ERROR', message: 'Données invalides', details: body.error.flatten() });
        }
        const existing = await prisma.workflow.findFirst({ where: { id, user_id: req.user.id } });
        if (!existing) return reply.status(404).send({ code: 'NOT_FOUND', message: 'Workflow introuvable' });

        const workflow = await prisma.workflow.update({ where: { id }, data: body.data });
        return reply.send(workflow);
    });

    // Supprimer
    app.delete('/:id', async (req, reply) => {
        const { id } = req.params as { id: string };
        const existing = await prisma.workflow.findFirst({ where: { id, user_id: req.user.id } });
        if (!existing) return reply.status(404).send({ code: 'NOT_FOUND', message: 'Workflow introuvable' });
        await prisma.workflow.delete({ where: { id } });
        return reply.status(204).send();
    });

    // Activer
    app.post('/:id/activate', async (req, reply) => {
        const { id } = req.params as { id: string };
        const existing = await prisma.workflow.findFirst({ where: { id, user_id: req.user.id } });
        if (!existing) return reply.status(404).send({ code: 'NOT_FOUND', message: 'Workflow introuvable' });
        const workflow = await prisma.workflow.update({ where: { id }, data: { status: 'active' } });
        return reply.send(workflow);
    });

    // Mettre en pause
    app.post('/:id/pause', async (req, reply) => {
        const { id } = req.params as { id: string };
        const existing = await prisma.workflow.findFirst({ where: { id, user_id: req.user.id } });
        if (!existing) return reply.status(404).send({ code: 'NOT_FOUND', message: 'Workflow introuvable' });
        const workflow = await prisma.workflow.update({ where: { id }, data: { status: 'paused' } });
        return reply.send(workflow);
    });

    // Lancement manuel (trigger webhook simulé)
    app.post('/:id/trigger', async (req, reply) => {
        const { id } = req.params as { id: string };
        const existing = await prisma.workflow.findFirst({
            where: { id, user_id: req.user.id },
            include: { triggers: { where: { enabled: true }, take: 1 } },
        });
        if (!existing) return reply.status(404).send({ code: 'NOT_FOUND', message: 'Workflow introuvable' });
        if (existing.status !== 'active') return reply.status(400).send({ code: 'INACTIVE', message: 'Le workflow doit être actif pour être déclenché' });
        if (!existing.triggers.length) return reply.status(400).send({ code: 'NO_TRIGGER', message: 'Aucun trigger actif dans ce workflow' });

        const trigger = existing.triggers[0];
        const payload = (req.body as Record<string, unknown>) || { text: 'Lancement manuel', manual: true, triggered_at: new Date().toISOString() };

        const run = await prisma.run.create({
            data: {
                workflow_id: id,
                trigger_id: trigger.id,
                status: 'queued',
                trigger_payload: payload as any,
            },
        });

        await prisma.workflow.update({ where: { id }, data: { last_run_at: new Date() } });

        return reply.status(201).send({ run_id: run.id, message: 'Exécution démarrée' });
    });

    // Dupliquer
    app.post('/:id/duplicate', async (req, reply) => {
        const { id } = req.params as { id: string };
        const original = await prisma.workflow.findFirst({
            where: { id, user_id: req.user.id },
            include: { triggers: true, agents: true, edges: true },
        });
        if (!original) return reply.status(404).send({ code: 'NOT_FOUND', message: 'Workflow introuvable' });

        const newWorkflow = await prisma.workflow.create({
            data: {
                user_id: req.user.id,
                name: `${original.name} (copie)`,
                description: original.description,
                status: 'draft',
            },
        });

        // Mapper les anciens IDs aux nouveaux
        const triggerIdMap = new Map<string, string>();
        const agentIdMap = new Map<string, string>();

        for (const t of original.triggers) {
            const newT = await prisma.trigger.create({
                data: {
                    workflow_id: newWorkflow.id,
                    name: t.name, type: t.type, config: t.config as object,
                    credential_id: t.credential_id, enabled: false,
                    poll_interval_seconds: t.poll_interval_seconds,
                    position_x: t.position_x, position_y: t.position_y,
                },
            });
            triggerIdMap.set(t.id, newT.id);
        }

        for (const a of original.agents) {
            const newA = await prisma.agent.create({
                data: {
                    workflow_id: newWorkflow.id,
                    name: a.name, type: a.type, instructions: a.instructions,
                    config: a.config as object, credential_id: a.credential_id,
                    input_template: a.input_template, timeout_seconds: a.timeout_seconds,
                    max_retries: a.max_retries, enabled: a.enabled,
                    position_x: a.position_x, position_y: a.position_y,
                },
            });
            agentIdMap.set(a.id, newA.id);
        }

        for (const e of original.edges) {
            const newSourceId = e.source_type === 'trigger'
                ? triggerIdMap.get(e.source_id) || e.source_id
                : agentIdMap.get(e.source_id) || e.source_id;
            const newTargetId = agentIdMap.get(e.target_agent_id) || e.target_agent_id;
            await prisma.edge.create({
                data: {
                    workflow_id: newWorkflow.id,
                    source_type: e.source_type, source_id: newSourceId,
                    target_agent_id: newTargetId, condition: e.condition,
                    sort_order: e.sort_order,
                },
            });
        }

        return reply.status(201).send(newWorkflow);
    });

    // Enregistrer le graphe complet en une seule requête
    app.put('/:id/graph', async (req, reply) => {
        const { id } = req.params as { id: string };
        const existing = await prisma.workflow.findFirst({ where: { id, user_id: req.user.id } });
        if (!existing) return reply.status(404).send({ code: 'NOT_FOUND', message: 'Workflow introuvable' });

        const body = SaveGraphSchema.safeParse(req.body);
        if (!body.success) {
            return reply.status(400).send({ code: 'VALIDATION_ERROR', message: 'Données invalides', details: body.error.flatten() });
        }

        const { triggers, agents, edges } = body.data;

        // Vérifier les cycles avant d'enregistrer
        const tempEdges = edges.map(e => ({ source_id: e.source_id, target_agent_id: e.target_agent_id }));
        for (const edge of tempEdges) {
            if (wouldCreateCycle(tempEdges.filter(e => e !== edge), edge)) {
                return reply.status(400).send({ code: 'CYCLE_DETECTED', message: 'Le graphe contient un cycle' });
            }
        }

        // Récupérer les secrets webhook existants avant la transaction
        const existingTriggers = await prisma.trigger.findMany({
            where: { workflow_id: id, type: 'webhook' },
            select: { id: true, config: true },
        });
        const existingWebhookSecrets = new Map<string, string>();
        for (const t of existingTriggers) {
            const config = t.config as Record<string, string>;
            if (config.secret) existingWebhookSecrets.set(t.id, config.secret);
        }

        // Transaction atomique
        await prisma.$transaction(async (tx: any) => {
            // Supprimer l'existant
            await tx.edge.deleteMany({ where: { workflow_id: id } });
            await tx.agent.deleteMany({ where: { workflow_id: id } });
            await tx.trigger.deleteMany({ where: { workflow_id: id } });

            // Créer les triggers
            const triggerIdMap = new Map<string, string>();
            for (const t of triggers) {
                const config = t.type === 'webhook'
                    ? { ...(t.config as object), secret: t.id && existingWebhookSecrets.get(t.id) || crypto.randomBytes(16).toString('hex') }
                    : t.config;

                const created = await tx.trigger.create({
                    data: {
                        workflow_id: id, name: t.name, type: t.type,
                        config: config as object, credential_id: t.credential_id,
                        enabled: t.enabled, poll_interval_seconds: t.poll_interval_seconds,
                        position_x: t.position_x, position_y: t.position_y,
                    },
                });
                if (t.id) triggerIdMap.set(t.id, created.id);
                else triggerIdMap.set(`new_${triggers.indexOf(t)}`, created.id);
            }

            // Créer les agents
            const agentIdMap = new Map<string, string>();
            for (const a of agents) {
                const created = await tx.agent.create({
                    data: {
                        workflow_id: id, name: a.name, type: a.type,
                        instructions: a.instructions, config: a.config as object,
                        credential_id: a.credential_id, input_template: a.input_template,
                        timeout_seconds: a.timeout_seconds, max_retries: a.max_retries,
                        enabled: a.enabled, position_x: a.position_x, position_y: a.position_y,
                    },
                });
                if (a.id) agentIdMap.set(a.id, created.id);
                else agentIdMap.set(`new_${agents.indexOf(a)}`, created.id);
            }

            // Créer les edges en résolvant les IDs temporaires
            for (const e of edges) {
                const resolvedSourceId = triggerIdMap.get(e.source_id) || agentIdMap.get(e.source_id) || e.source_id;
                const resolvedTargetId = agentIdMap.get(e.target_agent_id) || e.target_agent_id;
                await tx.edge.create({
                    data: {
                        workflow_id: id,
                        source_type: e.source_type, source_id: resolvedSourceId,
                        target_agent_id: resolvedTargetId, condition: e.condition,
                        sort_order: e.sort_order,
                    },
                });
            }
        });

        const updated = await prisma.workflow.findFirst({
            where: { id },
            include: { triggers: true, agents: true, edges: true },
        });
        return reply.send(updated);
    });

    // ─── Export workflow as JSON ───────────────────────────────────────────
    app.get('/:id/export', async (req, reply) => {
        const { id } = req.params as { id: string };
        const workflow = await prisma.workflow.findFirst({
            where: { id, user_id: req.user.id },
            include: { triggers: true, agents: true, edges: true },
        });
        if (!workflow) return reply.status(404).send({ code: 'NOT_FOUND', message: 'Workflow introuvable' });

        const exported = {
            version: '1',
            exported_at: new Date().toISOString(),
            workflow: {
                name: workflow.name,
                description: workflow.description,
                triggers: workflow.triggers.map(t => ({
                    _ref: t.id,
                    name: t.name,
                    type: t.type,
                    config: t.type === 'webhook' ? {} : t.config, // ne pas exporter le secret webhook
                    enabled: false, // désactivé par défaut à l'import
                    poll_interval_seconds: t.poll_interval_seconds,
                    position_x: t.position_x,
                    position_y: t.position_y,
                })),
                agents: workflow.agents.map(a => ({
                    _ref: a.id,
                    name: a.name,
                    type: a.type,
                    instructions: a.instructions,
                    config: a.config,
                    input_template: a.input_template,
                    timeout_seconds: a.timeout_seconds,
                    max_retries: a.max_retries,
                    enabled: a.enabled,
                    position_x: a.position_x,
                    position_y: a.position_y,
                })),
                edges: workflow.edges.map(e => ({
                    source_type: e.source_type,
                    source_ref: e.source_id,   // référence à _ref
                    target_ref: e.target_agent_id,
                    condition: e.condition,
                    sort_order: e.sort_order,
                })),
            },
        };

        reply.header('Content-Disposition', `attachment; filename="${workflow.name.replace(/[^a-z0-9]/gi, '_')}.workflow.json"`);
        reply.header('Content-Type', 'application/json');
        return reply.send(exported);
    });

    // ─── Import workflow from JSON ─────────────────────────────────────────
    app.post('/import', async (req, reply) => {
        const body = req.body as any;

        if (!body?.workflow) {
            return reply.status(400).send({ code: 'INVALID_FORMAT', message: 'Format invalide — champ "workflow" manquant' });
        }

        const { workflow: wf } = body;

        // Créer le workflow
        const newWorkflow = await prisma.workflow.create({
            data: {
                user_id: req.user.id,
                name: wf.name ? `${wf.name} (importé)` : 'Workflow importé',
                description: wf.description || null,
                status: 'draft',
            },
        });

        const triggerRefMap = new Map<string, string>(); // _ref → new id
        const agentRefMap = new Map<string, string>();

        // Créer les triggers
        for (const t of (wf.triggers || [])) {
            const config = t.type === 'webhook'
                ? { secret: crypto.randomBytes(16).toString('hex') }
                : (t.config || {});

            const created = await prisma.trigger.create({
                data: {
                    workflow_id: newWorkflow.id,
                    name: t.name,
                    type: t.type,
                    config: config as object,
                    enabled: false,
                    poll_interval_seconds: t.poll_interval_seconds || 60,
                    position_x: t.position_x || 100,
                    position_y: t.position_y || 100,
                },
            });
            if (t._ref) triggerRefMap.set(t._ref, created.id);
        }

        // Créer les agents
        for (const a of (wf.agents || [])) {
            const created = await prisma.agent.create({
                data: {
                    workflow_id: newWorkflow.id,
                    name: a.name,
                    type: a.type,
                    instructions: a.instructions || null,
                    config: (a.config || {}) as object,
                    input_template: a.input_template || null,
                    timeout_seconds: a.timeout_seconds || 30,
                    max_retries: a.max_retries ?? 2,
                    enabled: a.enabled ?? true,
                    position_x: a.position_x || 300,
                    position_y: a.position_y || 100,
                },
            });
            if (a._ref) agentRefMap.set(a._ref, created.id);
        }

        // Créer les edges en résolvant les références
        for (const e of (wf.edges || [])) {
            const sourceId = e.source_type === 'trigger'
                ? triggerRefMap.get(e.source_ref)
                : agentRefMap.get(e.source_ref);
            const targetId = agentRefMap.get(e.target_ref);

            if (!sourceId || !targetId) continue; // skip edge invalide

            await prisma.edge.create({
                data: {
                    workflow_id: newWorkflow.id,
                    source_type: e.source_type,
                    source_id: sourceId,
                    target_agent_id: targetId,
                    condition: e.condition || null,
                    sort_order: e.sort_order || 0,
                },
            });
        }

        return reply.status(201).send(newWorkflow);
    });
}
