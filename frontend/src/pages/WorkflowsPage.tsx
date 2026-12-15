import { useState, useRef, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Plus, Play, Pause, Copy, Trash2, Settings, BarChart2, Clock, Download, Upload, Search } from 'lucide-react';
import { api } from '../lib/api';
import { formatRelative, STATUS_LABELS, STATUS_COLORS } from '../lib/utils';
import type { Workflow } from '@workflow/shared';
import ConfirmDialog from '../components/ConfirmDialog';
import CreateWorkflowModal from '../components/CreateWorkflowModal';

type StatusFilter = 'all' | 'active' | 'paused' | 'draft';

export default function WorkflowsPage() {
    const qc = useQueryClient();
    const navigate = useNavigate();
    const [showCreate, setShowCreate] = useState(false);
    const [deleteTarget, setDeleteTarget] = useState<Workflow | null>(null);
    const [query, setQuery] = useState('');
    const [filter, setFilter] = useState<StatusFilter>('all');
    const importRef = useRef<HTMLInputElement>(null);

    const importMut = useMutation({
        mutationFn: (data: unknown) => api.post<Workflow>('/workflows/import', data),
        onSuccess: (wf) => {
            qc.invalidateQueries({ queryKey: ['workflows'] });
            toast.success('Workflow importé');
            navigate(`/workflows/${wf.id}/editor`);
        },
        onError: (e: Error) => toast.error(e.message),
    });

    function handleImportFile(e: React.ChangeEvent<HTMLInputElement>) {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (ev) => {
            try {
                const data = JSON.parse(ev.target?.result as string);
                importMut.mutate(data);
            } catch {
                toast.error('Fichier JSON invalide');
            }
        };
        reader.readAsText(file);
        e.target.value = '';
    }

    function handleExport(wf: Workflow) {
        const token = localStorage.getItem('token');
        // Use relative URL so it goes through the Vite proxy (/api → /api/v1)
        const url = `/api/workflows/${wf.id}/export`;
        fetch(url, { headers: { Authorization: `Bearer ${token}` } })
            .then(r => r.blob())
            .then(blob => {
                const a = document.createElement('a');
                a.href = URL.createObjectURL(blob);
                a.download = `${wf.name.replace(/[^a-z0-9]/gi, '_')}.workflow.json`;
                a.click();
                URL.revokeObjectURL(a.href);
            })
            .catch(() => toast.error('Erreur lors de l\'export'));
    }

    const { data: workflows = [], isLoading } = useQuery<Workflow[]>({
        queryKey: ['workflows'],
        queryFn: () => api.get('/workflows/'),
    });

    const activateMut = useMutation({
        mutationFn: (id: string) => api.post(`/workflows/${id}/activate`),
        onSuccess: () => { qc.invalidateQueries({ queryKey: ['workflows'] }); toast.success('Workflow activé'); },
        onError: (e: Error) => toast.error(e.message),
    });

    const pauseMut = useMutation({
        mutationFn: (id: string) => api.post(`/workflows/${id}/pause`),
        onSuccess: () => { qc.invalidateQueries({ queryKey: ['workflows'] }); toast.success('Workflow mis en pause'); },
        onError: (e: Error) => toast.error(e.message),
    });

    const duplicateMut = useMutation({
        mutationFn: (id: string) => api.post<Workflow>(`/workflows/${id}/duplicate`),
        onSuccess: (wf) => {
            qc.invalidateQueries({ queryKey: ['workflows'] });
            toast.success('Workflow dupliqué');
            navigate(`/workflows/${wf.id}/editor`);
        },
        onError: (e: Error) => toast.error(e.message),
    });

    const deleteMut = useMutation({
        mutationFn: (id: string) => api.delete(`/workflows/${id}`),
        onSuccess: () => { qc.invalidateQueries({ queryKey: ['workflows'] }); toast.success('Workflow supprimé'); },
        onError: (e: Error) => toast.error(e.message),
    });

    const filtered = useMemo(() => {
        const q = query.trim().toLowerCase();
        return workflows.filter(wf => {
            if (filter !== 'all' && wf.status !== filter) return false;
            if (!q) return true;
            return wf.name.toLowerCase().includes(q) || (wf.description || '').toLowerCase().includes(q);
        });
    }, [workflows, query, filter]);

    const chips: { id: StatusFilter; label: string }[] = [
        { id: 'all', label: 'Tous' },
        { id: 'active', label: 'Actif' },
        { id: 'paused', label: 'Pause' },
        { id: 'draft', label: 'Brouillon' },
    ];

    return (
        <div className="page">
            <div className="flex items-start justify-between gap-4 mb-6">
                <div>
                    <h1 className="page-title">Workflows</h1>
                    <p className="page-sub">{workflows.length} automatisation{workflows.length !== 1 ? 's' : ''}</p>
                </div>
                <div className="flex items-center gap-2">
                    <input
                        ref={importRef}
                        type="file"
                        accept=".json,.workflow.json"
                        className="hidden"
                        onChange={handleImportFile}
                    />
                    <button
                        onClick={() => importRef.current?.click()}
                        disabled={importMut.isPending}
                        className="btn-secondary"
                    >
                        <Upload className="w-4 h-4" />
                        {importMut.isPending ? 'Import...' : 'Importer'}
                    </button>
                    <button onClick={() => setShowCreate(true)} className="btn-primary">
                        <Plus className="w-4 h-4" /> Créer un workflow
                    </button>
                </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 mb-6">
                <div className="relative flex-1 min-w-[220px] max-w-sm">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                        className="input pl-9"
                        placeholder="Rechercher un workflow"
                        value={query}
                        onChange={e => setQuery(e.target.value)}
                    />
                </div>
                <div className="flex gap-1.5">
                    {chips.map(c => (
                        <button
                            key={c.id}
                            onClick={() => setFilter(c.id)}
                            className={`btn-sm rounded-full ${filter === c.id ? 'bg-indigo-500 text-white' : 'btn-secondary'}`}
                        >
                            {c.label}
                        </button>
                    ))}
                </div>
            </div>

            {isLoading ? (
                <div className="space-y-3">
                    {[1, 2, 3].map(i => <div key={i} className="h-24 bg-slate-200/70 rounded-xl animate-pulse" />)}
                </div>
            ) : workflows.length === 0 ? (
                <div className="card p-16 text-center">
                    <h3 className="text-lg font-semibold text-slate-900 mb-2">Aucun workflow</h3>
                    <p className="text-slate-500 mb-6 max-w-md mx-auto">
                        Reliez un déclencheur Gmail, un agent IA et Google Sheets pour commencer.
                    </p>
                    <button onClick={() => setShowCreate(true)} className="btn-primary">
                        <Plus className="w-4 h-4" /> Créer un workflow
                    </button>
                </div>
            ) : filtered.length === 0 ? (
                <div className="card p-10 text-center text-slate-500 text-sm">Aucun résultat pour ces filtres.</div>
            ) : (
                <div className="space-y-3">
                    {filtered.map((wf) => (
                        <div key={wf.id} className="card p-4 sm:p-5 flex flex-wrap items-center gap-x-4 gap-y-3">
                            <div className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${wf.status === 'active' ? 'bg-emerald-500' :
                                    wf.status === 'paused' ? 'bg-orange-500' : 'bg-slate-400'
                                }`} />

                            <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-3">
                                    <h3 className="font-semibold text-slate-900 truncate">{wf.name}</h3>
                                    <span className={STATUS_COLORS[wf.status]}>{STATUS_LABELS[wf.status]}</span>
                                </div>
                                {wf.description && (
                                    <p className="text-sm text-slate-500 truncate mt-0.5">{wf.description}</p>
                                )}
                                <div className="flex items-center gap-1 text-xs text-slate-400 mt-1">
                                    <Clock className="w-3 h-3" />
                                    Dernière exécution : {formatRelative(wf.last_run_at)}
                                </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5 sm:flex-shrink-0">
                                <Link to={`/workflows/${wf.id}/editor`} className="btn-secondary btn-sm">
                                    <Settings className="w-3.5 h-3.5" /> Modifier
                                </Link>
                                <Link to={`/workflows/${wf.id}/monitoring`} className="btn-ghost btn-sm">
                                    <BarChart2 className="w-3.5 h-3.5" />
                                </Link>
                                {wf.status === 'active' ? (
                                    <button onClick={() => pauseMut.mutate(wf.id)} className="btn-secondary btn-sm" title="Mettre en pause">
                                        <Pause className="w-3.5 h-3.5" />
                                    </button>
                                ) : (
                                    <button onClick={() => activateMut.mutate(wf.id)} className="btn-secondary btn-sm text-emerald-700" title="Activer">
                                        <Play className="w-3.5 h-3.5" />
                                    </button>
                                )}
                                <button onClick={() => duplicateMut.mutate(wf.id)} className="btn-ghost btn-sm" title="Dupliquer">
                                    <Copy className="w-3.5 h-3.5" />
                                </button>
                                <button onClick={() => handleExport(wf)} className="btn-ghost btn-sm" title="Exporter">
                                    <Download className="w-3.5 h-3.5" />
                                </button>
                                <button onClick={() => setDeleteTarget(wf)} className="btn-ghost btn-sm text-red-600 hover:bg-red-50" title="Supprimer">
                                    <Trash2 className="w-3.5 h-3.5" />
                                </button>
                            </div>
                        </div>
                    ))}
                </div>
            )}

            {showCreate && (
                <CreateWorkflowModal
                    onClose={() => setShowCreate(false)}
                    onCreated={(wf) => navigate(`/workflows/${wf.id}/editor`)}
                />
            )}

            {deleteTarget && (
                <ConfirmDialog
                    title="Supprimer le workflow"
                    message={`Supprimer « ${deleteTarget.name} » ? Cette action est irréversible.`}
                    confirmLabel="Supprimer"
                    variant="danger"
                    onConfirm={() => { deleteMut.mutate(deleteTarget.id); setDeleteTarget(null); }}
                    onCancel={() => setDeleteTarget(null)}
                />
            )}
        </div>
    );
}
