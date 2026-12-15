/** Page « Résultats » : sorties des agents affichées avec le composant qui leur est associé. */
import { useEffect } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { LayoutGrid } from 'lucide-react';
import { api, createSSE } from '../lib/api';
import { formatRelative } from '../lib/utils';
import { OUTPUT_REGISTRY, ResultView, estComposantConnu } from '../registry';
import type { ComponentSpec } from '../registry/outputData';
import { Alerte, EtatVide, OngletsWorkflow, PageHeader } from '../components/ui';

interface ResultatsAgent {
    agent_id: string;
    agent_name: string;
    agent_type: string;
    component: ComponentSpec;
    items: { run_id: string; at: string; output: Record<string, unknown> }[];
}

export default function ResultsPage() {
    const { id: workflowId } = useParams<{ id: string }>();
    const qc = useQueryClient();

    const { data: workflow } = useQuery<{ name: string }>({
        queryKey: ['workflow', workflowId],
        queryFn: () => api.get(`/workflows/${workflowId}`),
    });
    const { data: resultats, isLoading, isError, error } = useQuery<ResultatsAgent[]>({
        queryKey: ['results', workflowId],
        queryFn: () => api.get(`/workflows/${workflowId}/results?limit=50`),
    });

    // Une exécution terminée apporte de nouveaux résultats : on recharge sans action de l'utilisateur
    useEffect(() => {
        if (!workflowId) return;
        const sse = createSSE(workflowId);
        sse.addEventListener('run_update', e => {
            const { status } = JSON.parse((e as MessageEvent).data);
            if (status === 'success' || status === 'partial') qc.invalidateQueries({ queryKey: ['results', workflowId] });
        });
        return () => sse.close();
    }, [workflowId, qc]);

    return (
        <div className="page">
            <PageHeader
                titre="Résultats"
                sousTitre={workflow?.name}
                retour={`/workflows/${workflowId}/monitoring`}
                retourLabel="Retour au suivi"
            >
                <OngletsWorkflow workflowId={workflowId} courant="resultats" />
            </PageHeader>

            {isLoading && (
                <div className="space-y-3" role="status" aria-label="Chargement des résultats">
                    <div className="h-5 w-40 rounded bg-slate-200 animate-pulse" />
                    <div className="h-40 rounded-xl bg-slate-200/70 animate-pulse" />
                </div>
            )}
            {isError && <Alerte titre="Impossible de charger les résultats">{(error as Error).message}</Alerte>}

            {resultats && resultats.length === 0 && (
                <div className="card">
                    <EtatVide
                        icone={LayoutGrid}
                        titre="Aucun agent n’affiche ses résultats ici"
                        texte="Dans l’éditeur, sélectionnez un agent puis choisissez un composant (tableau, carte ou graphique) dans « Affichage des résultats »."
                        action={<Link to={`/workflows/${workflowId}/editor`} className="btn-primary">Ouvrir l’éditeur</Link>}
                    />
                </div>
            )}

            <div className="space-y-8">
                {resultats?.map(r => (
                    <section key={r.agent_id} aria-labelledby={`agent-${r.agent_id}`}>
                        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 mb-3">
                            <h2 id={`agent-${r.agent_id}`} className="text-base font-semibold text-slate-900">{r.agent_name}</h2>
                            <span className="text-xs text-slate-500">
                                {estComposantConnu(r.component.type) ? OUTPUT_REGISTRY[r.component.type].label : r.component.type}
                                {', '}{r.items.length} résultat(s)
                                {r.items[0] && `, dernier ${formatRelative(r.items[0].at)}`}
                            </span>
                        </div>
                        {r.items.length === 0
                            ? <p className="text-sm text-slate-500">Aucun résultat pour l’instant : lancez le workflow pour en produire.</p>
                            : <ResultView component={r.component} outputs={r.items.map(i => i.output)} />}
                    </section>
                ))}
            </div>
        </div>
    );
}
