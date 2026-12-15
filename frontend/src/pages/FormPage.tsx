/** Page « Formulaire » : le composant formulaire du workflow ; son envoi déclenche le workflow via son webhook. */
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowLeft, CheckCircle, Pencil } from 'lucide-react';
import { api } from '../lib/api';
import { DynamicForm } from '../registry';
import { configFormulaire } from '../registry/outputData';
import type { WorkflowDefinition } from '../editor/definitionGraph';

export default function FormPage() {
    const { id: workflowId } = useParams<{ id: string }>();
    const [dernierRun, setDernierRun] = useState<{ runId?: string; doublon?: boolean } | null>(null);

    const { data: def, isLoading, isError, error } = useQuery<WorkflowDefinition>({
        queryKey: ['definition', workflowId],
        queryFn: () => api.get(`/workflows/${workflowId}/definition`),
    });

    const aUnFormulaire = def?.trigger?.type === 'webhook' && def.trigger.enabled !== false;
    const config = configFormulaire(def?.trigger?.config);

    // L'application authentifie l'utilisateur par son jeton : le secret du webhook ne passe jamais par le navigateur
    async function envoyer(payload: Record<string, unknown>) {
        const r = await api.post<{ accepted: boolean; run_id?: string }>(`/workflows/${workflowId}/trigger`, payload);
        setDernierRun({ runId: r.run_id, doublon: !r.accepted });
        toast.success('Formulaire envoyé : le workflow démarre');
    }

    return (
        <div className="page max-w-2xl">
            <div className="flex items-center gap-3 mb-6">
                <Link to={`/workflows/${workflowId}/monitoring`} className="btn-ghost btn-sm p-1" aria-label="Retour au suivi">
                    <ArrowLeft className="w-4 h-4" />
                </Link>
                <div className="flex-1">
                    <h1 className="text-xl font-semibold text-slate-900">Formulaire</h1>
                    <p className="text-slate-500 text-sm">{def?.nom}</p>
                </div>
                <Link to={`/workflows/${workflowId}/editor`} className="btn-secondary btn-sm"><Pencil className="w-3.5 h-3.5" /> Configurer</Link>
            </div>

            {isLoading && <div className="h-40 rounded-xl bg-slate-200/70 animate-pulse" />}
            {isError && <div className="card p-6 text-sm text-orange-800 border-orange-200">{(error as Error).message}</div>}

            {def && !aUnFormulaire && (
                <div className="card p-8 text-center">
                    <p className="font-medium text-slate-800">Ce workflow n’a pas de déclencheur « Formulaire »</p>
                    <p className="text-sm text-slate-500 mt-1">Ajoutez-le dans l’éditeur pour pouvoir lancer le workflow depuis cette page.</p>
                </div>
            )}

            {def && aUnFormulaire && (
                <div className="card p-6">
                    {!def.actif && (
                        <p className="mb-4 rounded-lg bg-orange-50 border border-orange-200 p-3 text-sm text-orange-800" role="status">
                            Le workflow est en pause : activez-le dans l’éditeur pour pouvoir envoyer le formulaire.
                        </p>
                    )}
                    <DynamicForm config={config} onSubmit={envoyer} disabled={!def.actif} />

                    {dernierRun && (
                        <div className="mt-5 flex items-center gap-2 text-sm text-emerald-700" role="status">
                            <CheckCircle className="w-4 h-4" />
                            {dernierRun.doublon ? 'Envoi déjà traité.' : 'Envoi reçu.'}
                            {dernierRun.runId && (
                                <Link to={`/workflows/${workflowId}/runs/${dernierRun.runId}`} className="text-indigo-700 hover:underline">
                                    Suivre l’exécution
                                </Link>
                            )}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
