import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Activity, ArrowRight, CheckCircle2, Copy, Key, LogOut, User, Workflow } from 'lucide-react';
import type { Credential, WorkflowGlobalStat } from '@workflow/shared';
import { api } from '../lib/api';
import { getStoredUser, logout } from '../hooks/useAuth';
import { STATUS_LABELS, formatDate, formatRelative } from '../lib/utils';

interface Moi {
    id: string;
    email: string;
    createdAt?: string;
    created_at?: string;
}

export default function ProfilePage() {
    const navigate = useNavigate();
    const stocke = getStoredUser();
    const [copie, setCopie] = useState(false);

    const { data: moi } = useQuery<Moi>({
        queryKey: ['moi'],
        queryFn: () => api.get('/auth/me'),
        retry: false,
    });
    const { data: stats } = useQuery<WorkflowGlobalStat[]>({
        queryKey: ['monitoring-global'],
        queryFn: () => api.get('/monitoring/global'),
        retry: false,
    });
    const { data: connexions } = useQuery<Credential[]>({
        queryKey: ['credentials'],
        queryFn: () => api.get('/credentials'),
        retry: false,
    });

    const email = moi?.email ?? stocke?.email ?? '—';
    const id = moi?.id ?? stocke?.id;
    const creation = moi?.createdAt ?? moi?.created_at;
    const liste = Array.isArray(stats) ? stats : [];
    const executions = liste.reduce((n, s) => n + s.total_runs, 0);
    const reussies = liste.reduce((n, s) => n + s.success_runs, 0);
    const taux = executions > 0 ? Math.round((reussies / executions) * 100) : null;

    const TYPES_CONNEXION: Record<string, string> = {
        telegram: 'Telegram', imap: 'Email IMAP', smtp: 'Email SMTP', llm: 'IA (LLM)', http: 'HTTP', google_oauth: 'Google',
    };
    const listeConnexions = Array.isArray(connexions) ? connexions : [];

    const cartes = [
        { label: 'Workflows', valeur: liste.length, detail: `${liste.filter(s => s.status === 'active').length} actif(s)`, icone: Workflow },
        { label: 'Connexions', valeur: Array.isArray(connexions) ? connexions.length : '—', detail: 'services liés', icone: Key },
        { label: 'Exécutions', valeur: executions, detail: 'au total', icone: Activity },
        { label: 'Réussite', valeur: taux === null ? '—' : `${taux}%`, detail: 'toutes exécutions', icone: CheckCircle2 },
    ];

    async function copierId() {
        if (!id) return;
        try {
            await navigator.clipboard.writeText(id);
            setCopie(true);
            setTimeout(() => setCopie(false), 1800);
        } catch {
            toast.error('Copie impossible : sélectionnez l’identifiant à la main');
        }
    }

    function seDeconnecter() {
        logout();
        navigate('/login');
    }

    return (
        <div className="px-4 sm:px-8 pb-10">
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-navy-900">Mon profil</h1>
            <p className="text-base text-navy-700 mt-1">Les informations de votre compte et un aperçu de votre usage</p>

            <div className="card border-0 p-5 sm:p-6 mt-8 flex flex-wrap items-center gap-5">
                <span className="w-20 h-20 rounded-full bg-indigo-500 text-white flex items-center justify-center shrink-0" aria-hidden>
                    <User className="w-9 h-9" />
                </span>
                <div className="min-w-0 flex-1">
                    <p className="text-xl font-semibold text-navy-900 truncate">{email}</p>
                    <p className="text-sm text-navy-700 mt-0.5">
                        {creation ? `Membre depuis le ${formatDate(creation)}` : 'Compte Nodus'}
                    </p>
                </div>
                <button onClick={seDeconnecter} className="btn-secondary shrink-0">
                    <LogOut className="w-4 h-4" /> Déconnexion
                </button>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mt-6">
                {cartes.map(({ label, valeur, detail, icone: Icone }) => (
                    <div key={label} className="card border-0 p-5">
                        <div className="flex items-center gap-2 text-sm text-navy-700">
                            <Icone className="w-4 h-4 text-indigo-600" /> {label}
                        </div>
                        <p className="text-3xl font-bold text-navy-900 mt-2 leading-none">{valeur}</p>
                        <p className="text-xs text-navy-700 mt-1.5">{detail}</p>
                    </div>
                ))}
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 mt-6 items-start">
            <div className="space-y-6">
            <div className="card border-0 p-6">
                <h2 className="text-lg font-semibold text-navy-900 mb-4">Compte</h2>
                <dl className="divide-y divide-slate-100 text-sm">
                    <div className="flex items-center justify-between gap-4 py-3">
                        <dt className="text-navy-700">Adresse e-mail</dt>
                        <dd className="font-medium text-navy-900 truncate">{email}</dd>
                    </div>
                    <div className="flex items-center justify-between gap-4 py-3">
                        <dt className="text-navy-700">Identifiant</dt>
                        <dd className="flex items-center gap-2 min-w-0">
                            <code className="font-mono text-xs text-navy-900 truncate">{id ?? '—'}</code>
                            {id && (
                                <button onClick={copierId} className="btn-ghost btn-sm p-1.5" aria-label="Copier l’identifiant" title="Copier">
                                    {copie ? <CheckCircle2 className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                                </button>
                            )}
                        </dd>
                    </div>
                    <div className="flex items-center justify-between gap-4 py-3">
                        <dt className="text-navy-700">Création du compte</dt>
                        <dd className="font-medium text-navy-900">{creation ? formatDate(creation) : '—'}</dd>
                    </div>
                </dl>
            </div>

            <div className="card border-0 p-6">
                <div className="flex items-center justify-between mb-3">
                    <h2 className="text-lg font-semibold text-navy-900">Mes connexions</h2>
                    <Link to="/credentials" className="inline-flex items-center gap-1.5 text-sm font-medium text-indigo-700 hover:underline">
                        Gérer <ArrowRight className="w-4 h-4" />
                    </Link>
                </div>
                {listeConnexions.length === 0 ? (
                    <p className="text-sm text-navy-700">Aucune connexion pour le moment.</p>
                ) : (
                    <ul className="divide-y divide-slate-100">
                        {listeConnexions.map(c => (
                            <li key={c.id} className="flex items-center justify-between gap-4 py-3 text-sm">
                                <span className="flex items-center gap-2.5 min-w-0">
                                    <Key className="w-4 h-4 text-indigo-600 shrink-0" />
                                    <span className="font-medium text-navy-900 truncate">{c.name}</span>
                                </span>
                                <span className="rounded-md bg-navy-100 px-2.5 py-1 text-xs text-navy-700 shrink-0">
                                    {TYPES_CONNEXION[c.type] ?? c.type}
                                </span>
                            </li>
                        ))}
                    </ul>
                )}
            </div>
            </div>

            <div className="card border-0 p-6">
                <div className="flex items-center justify-between mb-3">
                    <h2 className="text-lg font-semibold text-navy-900">Mes workflows</h2>
                    <Link to="/workflows" className="inline-flex items-center gap-1.5 text-sm font-medium text-indigo-700 hover:underline">
                        Voir tout <ArrowRight className="w-4 h-4" />
                    </Link>
                </div>
                {liste.length === 0 ? (
                    <p className="text-sm text-navy-700">Aucun workflow pour le moment.</p>
                ) : (
                    <ul className="divide-y divide-slate-100">
                        {liste.map(w => (
                            <li key={w.id}>
                                <Link to={`/workflows/${w.id}/monitoring`}
                                      className="flex items-center justify-between gap-4 py-3 text-sm rounded-lg hover:bg-navy-50 -mx-2 px-2">
                                    <span className="flex items-center gap-3 min-w-0">
                                        <span className={`w-2 h-2 rounded-full shrink-0 ${w.status === 'active' ? 'bg-emerald-600' : w.status === 'paused' ? 'bg-indigo-500' : 'bg-slate-400'}`} />
                                        <span className="min-w-0">
                                            <span className="block font-medium text-navy-900 truncate">{w.name}</span>
                                            <span className="block text-xs text-navy-700">
                                                {STATUS_LABELS[w.status] ?? w.status} · dernière exécution {formatRelative(w.last_run_at)}
                                            </span>
                                        </span>
                                    </span>
                                    <span className="text-xs text-navy-700 shrink-0 text-right">
                                        {w.total_runs} exéc.<br />{w.success_rate}% réussite
                                    </span>
                                </Link>
                            </li>
                        ))}
                    </ul>
                )}
            </div>
            </div>

            <p className="text-sm text-navy-700 mt-6">
                Gérer vos services liés : <Link to="/credentials" className="font-medium text-indigo-700 hover:underline">Connexions</Link>
                {' · '}
                Voir vos automatisations : <Link to="/workflows" className="font-medium text-indigo-700 hover:underline">Workflows</Link>
            </p>
        </div>
    );
}
