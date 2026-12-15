import { useState, useEffect, useRef } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useParams, Link } from 'react-router-dom';
import { toast } from 'sonner';
import { RefreshCw, Pause, Play, History } from 'lucide-react';
import {
    BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
} from 'recharts';
import { api, createSSE } from '../lib/api';
import { formatDate, formatDuration, formatRelative, STATUS_COLORS, STATUS_LABELS } from '../lib/utils';
import { Alerte, EtatVide, OngletsWorkflow, PageHeader, Section, Segmented, StatTile, StatTileSquelette } from '../components/ui';
import type { Workflow, WorkflowStats, Run, Log } from '@workflow/shared';

type Period = '24h' | '7d' | '30d';
const PERIOD_LABELS: Record<Period, string> = { '24h': '24 heures', '7d': '7 jours', '30d': '30 jours' };

export default function MonitoringPage() {
    const { id: workflowId } = useParams<{ id: string }>();
    const qc = useQueryClient();
    const [period, setPeriod] = useState<Period>('24h');
    const [logs, setLogs] = useState<Log[]>([]);
    const [logFilter, setLogFilter] = useState<string>('all');
    const [statusFilter, setStatusFilter] = useState<string>('');
    const logsEndRef = useRef<HTMLDivElement>(null);

    const { data: workflow } = useQuery<Workflow>({
        queryKey: ['workflow', workflowId],
        queryFn: () => api.get(`/workflows/${workflowId}`),
    });

    const { data: stats, isLoading: statsEnChargement } = useQuery<WorkflowStats>({
        queryKey: ['stats', workflowId, period],
        queryFn: () => api.get(`/workflows/${workflowId}/monitoring/stats?period=${period}`),
    });

    const { data: runs = [], isLoading: runsEnChargement } = useQuery<Run[]>({
        queryKey: ['runs', workflowId, statusFilter],
        queryFn: () => api.get(
            `/workflows/${workflowId}/runs?page_size=20${statusFilter ? `&status=${statusFilter}` : ''}`),
    });

    const pauseMut = useMutation({
        mutationFn: () => api.post(`/workflows/${workflowId}/pause`),
        onSuccess: () => { qc.invalidateQueries({ queryKey: ['workflow', workflowId] }); toast.success('Workflow mis en pause'); },
    });

    const activateMut = useMutation({
        mutationFn: () => api.post(`/workflows/${workflowId}/activate`),
        onSuccess: () => { qc.invalidateQueries({ queryKey: ['workflow', workflowId] }); toast.success('Workflow activé'); },
    });

    const retryMut = useMutation({
        mutationFn: (runId: string) => api.post(`/workflows/${workflowId}/runs/${runId}/retry`),
        onSuccess: () => { qc.invalidateQueries({ queryKey: ['runs', workflowId] }); toast.success('Exécution relancée'); },
        onError: (e: Error) => toast.error(e.message),
    });

    // Amorçage de la console : derniers logs déjà enregistrés (route absente de l'ancien backend : ignorée)
    useEffect(() => {
        if (!workflowId) return;
        let annule = false;
        api.get<Log[]>(`/workflows/${workflowId}/logs?limit=100`)
            .then(initiaux => {
                if (annule || !Array.isArray(initiaux)) return;
                // Fusionne avec d'éventuels logs déjà reçus en direct, sans doublon
                setLogs(prev => {
                    const ids = new Set(initiaux.map(l => l.id));
                    return [...initiaux, ...prev.filter(l => !ids.has(l.id))].slice(-200);
                });
            })
            .catch(() => { /* console simplement vide au départ */ });
        return () => { annule = true; };
    }, [workflowId]);

    // SSE pour les logs temps réel
    useEffect(() => {
        if (!workflowId) return;
        const sse = createSSE(workflowId);

        sse.addEventListener('log', (e) => {
            const log: Log = JSON.parse(e.data);
            setLogs(prev => (prev.some(l => l.id && l.id === log.id) ? prev : [...prev.slice(-200), log]));
            setTimeout(() => logsEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 50);
        });

        const rafraichir = () => {
            qc.invalidateQueries({ queryKey: ['runs', workflowId] });
            qc.invalidateQueries({ queryKey: ['stats', workflowId] });
            qc.invalidateQueries({ queryKey: ['workflow', workflowId] });
        };
        sse.addEventListener('run_update', rafraichir);

        return () => sse.close();
    }, [workflowId]);

    const agentStats: any[] = (stats as any)?.agent_stats ?? (stats as any)?.node_stats ?? [];
    const recentErrors = stats?.recent_errors ?? [];
    const filteredLogs = logFilter === 'all' ? logs : logs.filter(l => l.level === logFilter);
    const logLevelColors: Record<string, string> = {
        info: 'text-sky-400',
        warn: 'text-amber-400',
        error: 'text-red-400',
    };

    return (
        <div className="page">
            <PageHeader
                titre={workflow?.name || 'Exécutions'}
                sousTitre={<>Dernière exécution : {formatRelative(workflow?.last_run_at)}</>}
                retour="/workflows"
                retourLabel="Retour aux workflows"
                actions={
                    <>
                        {__API_BACKEND__ === 'spring' && (
                            <Link to={`/workflows/${workflowId}/form`} className="btn-secondary">Formulaire</Link>
                        )}
                        {!workflow ? null : workflow.status === 'active' ? (
                            <button onClick={() => pauseMut.mutate()} disabled={pauseMut.isPending} className="btn-secondary">
                                <Pause className="w-4 h-4" /> Pause
                            </button>
                        ) : (
                            <button onClick={() => activateMut.mutate()} disabled={activateMut.isPending} className="btn-primary">
                                <Play className="w-4 h-4" /> Activer
                            </button>
                        )}
                    </>
                }
            >
                <OngletsWorkflow workflowId={workflowId} courant="executions" resultats={__API_BACKEND__ === 'spring'} />
            </PageHeader>

            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <h2 className="text-sm font-semibold text-slate-900">Vue d’ensemble</h2>
                <Segmented<Period>
                    label="Période"
                    value={period}
                    onChange={setPeriod}
                    options={(['24h', '7d', '30d'] as Period[]).map(p => ({ value: p, label: PERIOD_LABELS[p] }))}
                />
            </div>

            {/* Statistiques */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
                {stats ? (
                    <>
                        <StatTile label="Exécutions">{stats.total_runs}</StatTile>
                        <StatTile label="Taux de réussite" ton={stats.total_runs > 0 && stats.success_rate < 50 ? 'erreur' : undefined}>{stats.success_rate}%</StatTile>
                        <StatTile label="Erreurs" ton={stats.failed_runs > 0 ? 'erreur' : undefined}>{stats.failed_runs}</StatTile>
                        <StatTile label="Durée moyenne">{formatDuration(stats.avg_duration_ms)}</StatTile>
                    </>
                ) : statsEnChargement ? (
                    [1, 2, 3, 4].map(i => <StatTileSquelette key={i} />)
                ) : null}
            </div>

            {(stats && stats.runs_per_day.length > 0) || agentStats.length > 0 ? (
                <div className="grid lg:grid-cols-2 gap-6 mb-6">
                    {/* Graphique */}
                    {stats && stats.runs_per_day.length > 0 && (
                        <Section titre="Exécutions par jour">
                            <div className="text-slate-500">
                                <ResponsiveContainer width="100%" height={210}>
                                    <BarChart data={stats.runs_per_day} margin={{ top: 4, right: 4, left: -16, bottom: 0 }}>
                                        <CartesianGrid strokeDasharray="3 3" stroke="currentColor" strokeOpacity={0.15} vertical={false} />
                                        <XAxis dataKey="date" tick={{ fontSize: 11, fill: 'currentColor' }} axisLine={false} tickLine={false} />
                                        <YAxis tick={{ fontSize: 11, fill: 'currentColor' }} axisLine={false} tickLine={false} allowDecimals={false} />
                                        <Tooltip
                                            cursor={{ fill: 'currentColor', fillOpacity: 0.06 }}
                                            contentStyle={{
                                                background: 'rgb(var(--c-surface))', border: '1px solid rgb(var(--c-slate-200))',
                                                borderRadius: 8, fontSize: 12, color: 'rgb(var(--c-slate-900))',
                                            }}
                                        />
                                        <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />
                                        <Bar dataKey="success" name="Succès" fill="#29A568" radius={[3, 3, 0, 0]} />
                                        <Bar dataKey="failed" name="Échecs" fill="#EF4444" radius={[3, 3, 0, 0]} />
                                    </BarChart>
                                </ResponsiveContainer>
                            </div>
                        </Section>
                    )}

                    {/* Statistiques par agent (agent_stats ; node_stats pour l'ancien backend FastAPI) */}
                    {agentStats.length > 0 && (
                        <Section titre="Statistiques par agent" plein>
                            <ul className="divide-y divide-slate-200/70">
                                {agentStats.map((a: any) => (
                                    <li key={a.agent_id ?? a.node_id} className="flex items-center gap-3 px-5 py-3">
                                        <div className="flex-1 min-w-0">
                                            <p className="text-sm font-medium text-slate-900 truncate">{a.agent_name ?? a.node_name}</p>
                                            <p className="text-xs text-slate-500 tabular-nums">{a.total_calls} appels · {formatDuration(a.avg_duration_ms)} moy.</p>
                                        </div>
                                        {a.failed_calls > 0 ? (
                                            <span className="badge bg-red-50 text-red-700">{a.failed_calls} erreur(s)</span>
                                        ) : (
                                            <span className="badge bg-emerald-50 text-emerald-700">Aucune erreur</span>
                                        )}
                                    </li>
                                ))}
                            </ul>
                        </Section>
                    )}
                </div>
            ) : null}

            {/* Dernières erreurs */}
            {recentErrors.length > 0 && (
                <Section titre={`Dernières erreurs (${recentErrors.length})`} plein className="mb-6">
                    <ul className="divide-y divide-slate-200/70">
                        {recentErrors.map((e, i) => (
                            <li key={`${e.run_id}-${i}`} className="px-5 py-3.5">
                                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                                    {e.agent_name && <span className="text-sm font-medium text-slate-900">{e.agent_name}</span>}
                                    <span className="text-xs text-slate-500 tabular-nums">{formatDate(e.at)}</span>
                                    <Link to={`/workflows/${workflowId}/runs/${e.run_id}`} className="text-xs font-medium text-indigo-700 hover:underline ml-auto">
                                        Voir l’exécution
                                    </Link>
                                </div>
                                <p className="mt-1 text-sm text-red-700 break-words line-clamp-3" title={e.message}>{e.message}</p>
                            </li>
                        ))}
                    </ul>
                </Section>
            )}

            {/* Historique */}
            <Section
                titre="Historique"
                plein
                className="mb-6"
                action={
                    <select
                        value={statusFilter}
                        onChange={e => setStatusFilter(e.target.value)}
                        className="input !w-auto !py-1.5 text-[13px]"
                        aria-label="Filtrer par statut"
                    >
                        <option value="">Tous les statuts</option>
                        {['success', 'failed', 'partial', 'running', 'queued'].map(s => (
                            <option key={s} value={s}>{STATUS_LABELS[s]}</option>
                        ))}
                    </select>
                }
            >
                <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                        <thead>
                            <tr className="text-left text-xs font-medium text-slate-500 border-b border-slate-200/70">
                                <th scope="col" className="px-5 py-2.5">Date</th>
                                <th scope="col" className="px-3 py-2.5">Déclencheur</th>
                                <th scope="col" className="px-3 py-2.5">Statut</th>
                                <th scope="col" className="px-3 py-2.5">Durée</th>
                                <th scope="col" className="px-5 py-2.5"><span className="sr-only">Actions</span></th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200/70">
                            {runsEnChargement ? (
                                [1, 2, 3].map(i => (
                                    <tr key={i} aria-hidden><td colSpan={5} className="px-5 py-3.5"><div className="h-4 rounded bg-slate-200 animate-pulse" /></td></tr>
                                ))
                            ) : runs.length === 0 ? (
                                <tr><td colSpan={5}>
                                    <EtatVide
                                        icone={History}
                                        titre={statusFilter ? 'Aucune exécution avec ce statut' : 'Aucune exécution pour l’instant'}
                                        texte={statusFilter ? 'Changez le filtre pour voir les autres exécutions.' : 'Activez le workflow : chaque déclenchement apparaîtra ici.'}
                                    />
                                </td></tr>
                            ) : runs.map((run: Run) => (
                                <tr key={run.id} className="hover:bg-slate-50">
                                    <td className="px-5 py-3 text-slate-800 tabular-nums whitespace-nowrap">{formatDate(run.started_at ?? run.created_at)}</td>
                                    <td className="px-3 py-3 text-slate-600">{(run as any).trigger?.name || '—'}</td>
                                    <td className="px-3 py-3">
                                        <span className={STATUS_COLORS[run.status]}>{STATUS_LABELS[run.status]}</span>
                                    </td>
                                    <td className="px-3 py-3 text-slate-600 tabular-nums">{formatDuration(run.duration_ms)}</td>
                                    <td className="px-5 py-2 text-right whitespace-nowrap">
                                        <div className="inline-flex items-center gap-2">
                                            <Link to={`/workflows/${workflowId}/runs/${run.id}`} className="btn-secondary btn-sm">
                                                Détail
                                            </Link>
                                            {(run.status === 'failed' || run.status === 'partial') && (
                                                <button onClick={() => retryMut.mutate(run.id)} disabled={retryMut.isPending} className="btn-secondary btn-sm">
                                                    <RefreshCw className="w-3 h-3" /> Relancer
                                                </button>
                                            )}
                                        </div>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </Section>

            {/* Logs temps réel */}
            <Section
                titre="Logs temps réel"
                plein
                action={
                    <Segmented<string>
                        label="Niveau des logs"
                        value={logFilter}
                        onChange={setLogFilter}
                        options={[{ value: 'all', label: 'Tous' }, { value: 'info', label: 'info' }, { value: 'warn', label: 'warn' }, { value: 'error', label: 'error' }]}
                    />
                }
            >
                <div className="bg-[#14161C] rounded-b-xl p-4 h-64 overflow-y-auto font-mono" role="log" aria-live="polite" aria-label="Logs du workflow">
                    {filteredLogs.length === 0 ? (
                        <p className="text-slate-400 text-xs">En attente de logs…</p>
                    ) : (
                        filteredLogs.map((log, i) => (
                            <div key={i} className="text-xs leading-5 flex gap-2">
                                <span className="text-slate-500 tabular-nums shrink-0">{new Date(log.created_at).toLocaleTimeString('fr-FR')}</span>
                                <span className={`shrink-0 ${logLevelColors[log.level] || 'text-slate-300'}`}>[{log.level.toUpperCase()}]</span>
                                <span className="text-slate-200 break-words min-w-0">{log.message}</span>
                            </div>
                        ))
                    )}
                    <div ref={logsEndRef} />
                </div>
            </Section>
        </div>
    );
}
