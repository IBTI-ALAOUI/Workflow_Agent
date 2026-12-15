import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { Workflow, CheckCircle2, Clock, Activity, Plus, Pencil, ArrowRight, Zap } from 'lucide-react';
import { api } from '../lib/api';
import { formatRelative, STATUS_LABELS } from '../lib/utils';
import type { Workflow as WorkflowType, WorkflowGlobalStat } from '@workflow/shared';
import { useState } from 'react';
import CreateWorkflowModal from '../components/CreateWorkflowModal';

export default function DashboardPage() {
    const navigate = useNavigate();
    const [showCreate, setShowCreate] = useState(false);

    const { data: workflows = [], isLoading } = useQuery<WorkflowType[]>({
        queryKey: ['workflows'],
        // FastAPI exposes the collection at /workflows/; requesting without
        // the slash causes a redirect through Vite's proxy and can drop auth.
        queryFn: () => api.get('/workflows/'),
    });

    // Indicateurs par workflow (route fournie par l'API Spring ; absente de l'ancien backend : on l'ignore)
    const { data: indicateurs = [] } = useQuery<WorkflowGlobalStat[]>({
        queryKey: ['monitoring-global'],
        queryFn: () => api.get('/monitoring/global'),
        retry: false,
    });
    const indicateurParId = new Map(
        (Array.isArray(indicateurs) ? indicateurs : []).map(i => [i.id, i]));

    const active = workflows.filter(w => w.status === 'active').length;
    const paused = workflows.filter(w => w.status === 'paused').length;
    const withRun = workflows.filter(w => w.last_run_at);
    const recent = [...workflows]
        .sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime())
        .slice(0, 6);

    const stats = [
        { label: 'Workflows actifs', value: active, icon: CheckCircle2, tone: 'text-emerald-700', bg: 'bg-emerald-100' },
        { label: 'Total workflows', value: workflows.length, icon: Workflow, tone: 'text-indigo-700', bg: 'bg-indigo-100' },
        { label: 'Avec exécution', value: withRun.length, icon: Activity, tone: 'text-indigo-700', bg: 'bg-indigo-100' },
        { label: 'En pause', value: paused, icon: Clock, tone: 'text-navy-700', bg: 'bg-indigo-50' },
    ];

    // Synthèse du bandeau du bas, calculée à partir des indicateurs de l'API (cumul sur toute la durée)
    const listeIndicateurs = Array.isArray(indicateurs) ? indicateurs : [];
    const totalExecs = listeIndicateurs.reduce((n, i) => n + i.total_runs, 0);
    const reussies = Math.round(listeIndicateurs.reduce((n, i) => n + i.total_runs * i.success_rate / 100, 0));

    return (
        <div className="px-4 sm:px-8 pb-10 max-w-7xl">
            <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-4 mb-8">
                <div>
                    <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-navy-900">Tableau de bord</h1>
                    <p className="text-base text-navy-700 mt-1">Vue d’ensemble de vos automatisations</p>
                </div>
                <button onClick={() => setShowCreate(true)} className="btn-primary whitespace-nowrap">
                    <Plus className="w-4 h-4" /> Créer un workflow
                </button>
            </div>

            {isLoading ? (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
                    {[1, 2, 3, 4].map(i => <div key={i} className="h-24 rounded-xl bg-navy-100 animate-pulse" />)}
                </div>
            ) : (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
                    {stats.map(({ label, value, icon: Icon, tone, bg }) => (
                        <div key={label} className="card border-0 p-5">
                            <div className="flex items-center gap-3">
                                <div className={`w-14 h-14 rounded-xl ${bg} flex items-center justify-center`}>
                                    <Icon className={`w-6 h-6 ${tone}`} />
                                </div>
                                <div>
                                    <p className="text-3xl font-bold text-navy-900 leading-none">{value}</p>
                                    <p className="text-sm text-navy-700 mt-1">{label}</p>
                                </div>
                            </div>
                        </div>
                    ))}
                </div>
            )}

            <div className="card border-0">
                <div className="px-7 pt-6 pb-3 flex items-center justify-between">
                    <h2 className="text-xl font-semibold text-navy-900">Workflows</h2>
                    <Link to="/workflows" className="inline-flex items-center gap-1.5 text-sm font-medium text-indigo-700 hover:underline">Voir tout <ArrowRight className="w-4 h-4" /></Link>
                </div>
                {recent.length === 0 ? (
                    <div className="p-12 text-center">
                        <p className="text-slate-700 font-medium">Aucun workflow pour le moment</p>
                        <p className="text-sm text-slate-500 mt-1">Exemple : Gmail → résumé IA → Google Sheets</p>
                        <button onClick={() => setShowCreate(true)} className="btn-primary mt-5">
                            <Plus className="w-4 h-4" /> Créer un workflow
                        </button>
                    </div>
                ) : (
                    <div className="px-3 pb-3">
                        {recent.map(wf => (
                            <div key={wf.id} className="px-4 py-3.5 rounded-lg flex flex-wrap items-center justify-between gap-x-4 gap-y-2 hover:bg-navy-50">
                                <div className="flex items-center gap-3 min-w-0">
                                    <div className={`w-2 h-2 rounded-full shrink-0 ${
                                        wf.status === 'active' ? 'bg-emerald-600' :
                                        wf.status === 'paused' ? 'bg-indigo-500' : 'bg-slate-400'
                                    }`} />
                                    <div className="min-w-0">
                                        <p className="font-semibold text-navy-900 truncate">{wf.name}</p>
                                        <p className="text-sm text-navy-700">
                                            Dernière exécution : {formatRelative(wf.last_run_at)}
                                        </p>
                                    </div>
                                </div>
                                <div className="flex flex-wrap items-center gap-2">
                                    {indicateurParId.get(wf.id) && (
                                        <span className="hidden sm:block text-sm text-navy-700 mr-2">
                                            {indicateurParId.get(wf.id)!.total_runs} exéc. ·{' '}
                                            {indicateurParId.get(wf.id)!.success_rate}% réussite
                                        </span>
                                    )}
                                    <Link to={`/workflows/${wf.id}/monitoring`} className="rounded-md bg-navy-100 px-3 py-1.5 text-sm text-navy-700 hover:bg-indigo-50">
                                        Suivi
                                    </Link>
                                    <span className={`rounded-md px-3 py-1.5 text-sm ${wf.status === 'active' ? 'bg-emerald-100 text-emerald-800' : wf.status === 'paused' ? 'bg-indigo-50 text-indigo-700' : 'bg-navy-100 text-navy-700'}`}>{STATUS_LABELS[wf.status]}</span>
                                    <Link to={`/workflows/${wf.id}/editor`} className="inline-flex items-center gap-1.5 rounded-md bg-navy-100 px-3 py-1.5 text-sm text-navy-700 hover:bg-indigo-50">
                                        <Pencil className="w-3.5 h-3.5" /> Éditer
                                    </Link>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>

            {listeIndicateurs.length > 0 && (
                <div className="mt-8 flex items-center gap-4 rounded-xl bg-navy-100 px-5 py-4">
                    <Zap className="w-5 h-5 text-indigo-600 shrink-0" />
                    <div className="flex-1 min-w-0">
                        <p className="font-semibold text-navy-900 text-sm">Synthèse des exécutions</p>
                        <p className="text-sm text-navy-700">{reussies} exécutions réussies sur {totalExecs} au total, tous workflows confondus.</p>
                    </div>
                </div>
            )}

            {showCreate && (
                <CreateWorkflowModal
                    onClose={() => setShowCreate(false)}
                    onCreated={(wf) => navigate(`/workflows/${wf.id}/editor`)}
                />
            )}
        </div>
    );
}
