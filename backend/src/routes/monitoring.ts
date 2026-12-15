import { FastifyInstance } from 'fastify';
import { prisma } from '../lib/prisma';
import { authenticate } from '../lib/auth';

export async function monitoringRoutes(app: FastifyInstance) {
    app.addHook('preHandler', authenticate);

    app.get('/stats', async (req, reply) => {
        const { workflowId } = req.params as { workflowId: string };
        const wf = await prisma.workflow.findFirst({ where: { id: workflowId, user_id: req.user.id } });
        if (!wf) return reply.status(404).send({ code: 'NOT_FOUND', message: 'Workflow introuvable' });

        const { period = '7d' } = req.query as { period?: string };
        const periodMap: Record<string, number> = { '24h': 1, '7d': 7, '30d': 30 };
        const days = periodMap[period] || 7;
        const from = new Date();
        from.setDate(from.getDate() - days);

        const runs = await prisma.run.findMany({
            where: { workflow_id: workflowId, created_at: { gte: from } },
            select: { id: true, status: true, duration_ms: true, created_at: true, trigger_id: true },
        });

        const total_runs = runs.length;
        const success_runs = runs.filter((r: typeof runs[number]) => r.status === 'success').length;
        const failed_runs = runs.filter((r: typeof runs[number]) => ['failed', 'partial'].includes(r.status)).length;
        const success_rate = total_runs > 0 ? Math.round((success_runs / total_runs) * 100) : 0;
        const avg_duration_ms = total_runs > 0
            ? Math.round(runs.reduce((acc: number, r: typeof runs[number]) => acc + (r.duration_ms || 0), 0) / total_runs)
            : 0;

        // Regrouper par jour
        const runsPerDayMap = new Map<string, { success: number; failed: number }>();
        for (let i = 0; i < days; i++) {
            const d = new Date(from);
            d.setDate(d.getDate() + i);
            const key = d.toISOString().split('T')[0];
            runsPerDayMap.set(key, { success: 0, failed: 0 });
        }
        for (const run of runs) {
            const key = run.created_at.toISOString().split('T')[0];
            const entry = runsPerDayMap.get(key);
            if (entry) {
                if (run.status === 'success') entry.success++;
                else if (['failed', 'partial'].includes(run.status)) entry.failed++;
            }
        }
        const runs_per_day = Array.from(runsPerDayMap.entries()).map(([date, v]) => ({ date, ...v }));

        // Stats par agent
        const runIds = runs.map((r: typeof runs[number]) => r.id);
        const steps = await prisma.runStep.findMany({
            where: { run_id: { in: runIds } },
            include: { agent: { select: { name: true } } },
        });

        const agentStatsMap = new Map<string, { name: string; total: number; failed: number; total_ms: number }>();
        for (const step of steps) {
            const entry = agentStatsMap.get(step.agent_id) || { name: step.agent.name, total: 0, failed: 0, total_ms: 0 };
            entry.total++;
            if (step.status === 'failed') entry.failed++;
            entry.total_ms += step.duration_ms || 0;
            agentStatsMap.set(step.agent_id, entry);
        }
        const agent_stats = Array.from(agentStatsMap.entries()).map(([agent_id, v]) => ({
            agent_id,
            agent_name: v.name,
            total_calls: v.total,
            failed_calls: v.failed,
            avg_duration_ms: v.total > 0 ? Math.round(v.total_ms / v.total) : 0,
        }));

        return reply.send({ period, total_runs, success_runs, failed_runs, success_rate, avg_duration_ms, runs_per_day, agent_stats });
    });

    // Statistiques globales
    app.get('/global', async (req, reply) => {
        const workflows = await prisma.workflow.findMany({
            where: { user_id: req.user.id },
            select: { id: true, name: true, status: true, last_run_at: true },
        });

        const stats = await Promise.all(workflows.map(async (wf: typeof workflows[number]) => {
            const total = await prisma.run.count({ where: { workflow_id: wf.id } });
            const success = await prisma.run.count({ where: { workflow_id: wf.id, status: 'success' } });
            return { ...wf, total_runs: total, success_rate: total > 0 ? Math.round((success / total) * 100) : 0 };
        }));

        return reply.send(stats);
    });
}
