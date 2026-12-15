import { useQuery } from '@tanstack/react-query';
import { useParams, Link } from 'react-router-dom';
import { CheckCircle, XCircle, Clock, ChevronDown, ChevronRight, Loader2, MinusCircle } from 'lucide-react';
import { useState } from 'react';
import { api } from '../lib/api';
import { formatDate, formatDuration, STATUS_LABELS, STATUS_COLORS } from '../lib/utils';
import { AgentOutputRenderer } from '../components/AgentOutputRenderer';
import { ResultView } from '../registry';
import type { ComponentSpec } from '../registry/outputData';
import type { Run, RunStep, Agent } from '@workflow/shared';
import { Alerte, PageHeader, Section, StatTile } from '../components/ui';

interface RunDetail extends Run {
    steps: (RunStep & { agent: Agent })[];
}

function summaryFor(step: RunStep & { agent: Agent }) {
    const input = ((step as any).input_data || step.input || {}) as Record<string, unknown>;
    const output = ((step as any).output_data || step.output || {}) as Record<string, unknown>;
    const type = step.agent?.type || (step as any).node?.node_type;
    if (type === 'llm' && typeof output.text === 'string') {
        return { title: 'Résumé IA', text: output.text };
    }
    if (type === 'sheets_append') {
        const row = output.row ?? output.updatedRange ?? output;
        return { title: 'Ligne Google Sheets', text: typeof row === 'string' ? row : JSON.stringify(row) };
    }
    if ((type === undefined && (input.from || input.subject)) || input.from || input.subject) {
        return {
            title: 'Email traité',
            text: [input.from, input.subject, input.snippet || input.body].filter(Boolean).map(String).join(' · '),
        };
    }
    return null;
}

/** Extrait le JSON Schema de sortie d'un agent (stocké dans agent.schema_output) */
function agentOutputSchema(step: RunStep & { agent: Agent }): Record<string, unknown> | null {
    const agent = step.agent;
    if (!agent) return null;
    return (agent as any).schema_output ?? null;
}

export default function RunDetailPage() {
    const { id: workflowId, runId } = useParams<{ id: string; runId: string }>();
    const [expanded, setExpanded] = useState<Set<string>>(new Set());

    const { data: run, isLoading, isError } = useQuery<RunDetail>({
        queryKey: ['run', runId],
        queryFn: () => api.get(`/workflows/${workflowId}/runs/${runId}`),
    });

    function toggle(stepId: string) {
        setExpanded(prev => {
            const next = new Set(prev);
            next.has(stepId) ? next.delete(stepId) : next.add(stepId);
            return next;
        });
    }

    if (isLoading) {
        return (
            <div className="page" role="status" aria-label="Chargement de l’exécution">
                <div className="h-8 w-56 bg-slate-200 rounded animate-pulse mb-6" />
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
                    {[1, 2, 3, 4].map(i => <div key={i} className="card h-[88px] animate-pulse" />)}
                </div>
                <div className="space-y-3">
                    {[1, 2, 3].map(i => <div key={i} className="h-16 bg-slate-200/70 rounded-xl animate-pulse" />)}
                </div>
            </div>
        );
    }
    if (isError || !run) {
        return (
            <div className="page">
                <Alerte titre="Impossible de charger cette exécution">
                    Vérifiez l’adresse de la page, ou relancez l’exécution depuis l’historique.
                </Alerte>
                <Link to={`/workflows/${workflowId}/monitoring`} className="btn-secondary mt-4">Retour à l’historique</Link>
            </div>
        );
    }

    const statusIcon = {
        success: <CheckCircle className="w-5 h-5 text-emerald-600" />,
        failed: <XCircle className="w-5 h-5 text-red-600" />,
        running: <Loader2 className="w-5 h-5 text-indigo-600 animate-spin" />,
        partial: <Clock className="w-5 h-5 text-amber-600" />,
        queued: <Clock className="w-5 h-5 text-slate-400" />,
    }[run.status] || null;

    const iconeEtape = (statut: string) => {
        switch (statut) {
            case 'success': return <CheckCircle className="w-4 h-4 text-emerald-600" aria-hidden />;
            case 'failed': return <XCircle className="w-4 h-4 text-red-600" aria-hidden />;
            case 'running': return <Loader2 className="w-4 h-4 text-indigo-600 animate-spin" aria-hidden />;
            case 'skipped': return <MinusCircle className="w-4 h-4 text-slate-400" aria-hidden />;
            default: return <Clock className="w-4 h-4 text-slate-400" aria-hidden />;
        }
    };

    return (
        <div className="page">
            <PageHeader
                titre={<span className="inline-flex items-center gap-2">{statusIcon}Exécution <span className="font-mono text-xl">#{run.id.slice(0, 8)}</span></span>}
                sousTitre={<span className="tabular-nums">{formatDate(run.started_at)}, durée {formatDuration(run.duration_ms)}</span>}
                retour={`/workflows/${workflowId}/monitoring`}
                retourLabel="Retour à l’historique"
            />

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
                <StatTile label="Statut"><span className={STATUS_COLORS[run.status]}>{STATUS_LABELS[run.status]}</span></StatTile>
                <StatTile label="Durée">{formatDuration(run.duration_ms)}</StatTile>
                <StatTile label="Démarré"><span className="text-base font-semibold">{formatDate(run.started_at)}</span></StatTile>
                <StatTile label="Terminé"><span className="text-base font-semibold">{formatDate(run.finished_at)}</span></StatTile>
            </div>

            {run.error_message && <Alerte titre="Cette exécution a rencontré une erreur" className="mb-6">{run.error_message}</Alerte>}

            <Section titre={`Étapes (${run.steps.length})`} plein>
                <ol className="divide-y divide-slate-200/70">
                    {run.steps.map((step) => {
                        const isExpanded = expanded.has(step.id);
                        const summary = summaryFor(step);
                        const entree = (step as any).input_data || step.input;
                        const sortie = (step as any).output_data || step.output;
                        return (
                            <li key={step.id}>
                                <button
                                    className="w-full px-5 py-3.5 flex items-center gap-3 hover:bg-slate-50 transition-colors text-left"
                                    onClick={() => toggle(step.id)}
                                    aria-expanded={isExpanded}
                                >
                                    <span className="shrink-0">{iconeEtape(step.status)}</span>
                                    <div className="flex-1 min-w-0">
                                        <p className="font-medium text-slate-900 text-sm">{step.agent?.name || 'Agent'}</p>
                                        <p className="text-xs text-slate-500 tabular-nums">{formatDuration(step.duration_ms)}, {step.attempt} tentative(s)</p>
                                        {summary && !isExpanded && (
                                            <p className="text-xs text-slate-600 mt-1 truncate">{summary.title} : {summary.text}</p>
                                        )}
                                    </div>
                                    <span className={STATUS_COLORS[step.status]}>{STATUS_LABELS[step.status]}</span>
                                    {isExpanded ? <ChevronDown className="w-4 h-4 text-slate-400" aria-hidden /> : <ChevronRight className="w-4 h-4 text-slate-400" aria-hidden />}
                                </button>

                                {isExpanded && (
                                    <div className="px-5 pb-5 pl-12 space-y-4">
                                        {step.error_message && <Alerte>{step.error_message}</Alerte>}
                                        {summary && (
                                            <div className="rounded-lg bg-slate-50 p-3">
                                                <p className="text-xs font-medium text-slate-500 mb-1">{summary.title}</p>
                                                <p className="text-sm text-slate-800 whitespace-pre-wrap break-words">{summary.text}</p>
                                            </div>
                                        )}
                                        {entree && (
                                            <div>
                                                <p className="text-xs font-medium text-slate-500 mb-1">Entrée</p>
                                                <pre className="rounded-lg bg-slate-50 border border-slate-200/70 p-3 text-xs font-mono text-slate-700 overflow-auto max-h-48">
                                                    {JSON.stringify(entree, null, 2)}
                                                </pre>
                                            </div>
                                        )}
                                        {sortie && (
                                            <div>
                                                <p className="text-xs font-medium text-slate-500 mb-1">Sortie</p>
                                                {(step.agent as any)?.output_component ? (
                                                    <ResultView
                                                        component={(step.agent as any).output_component as ComponentSpec}
                                                        outputs={[sortie as Record<string, unknown>]}
                                                    />
                                                ) : agentOutputSchema(step) ? (
                                                    <AgentOutputRenderer
                                                        schema={agentOutputSchema(step) as any}
                                                        data={sortie as Record<string, unknown>}
                                                    />
                                                ) : (
                                                    <pre className="rounded-lg bg-slate-50 border border-slate-200/70 p-3 text-xs font-mono text-slate-700 overflow-auto max-h-48">
                                                        {JSON.stringify(sortie, null, 2)}
                                                    </pre>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                )}
                            </li>
                        );
                    })}
                </ol>
            </Section>
        </div>
    );
}
