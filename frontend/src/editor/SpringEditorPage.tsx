/**
 * Éditeur visuel (React Flow) d'un workflow : glisser des blocs depuis la palette, les relier,
 * les configurer dans le panneau latéral, puis enregistrer la définition JSON
 * (PUT /workflows/:id/definition de l'API Spring).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import ReactFlow, {
    Background, BackgroundVariant, Controls, MarkerType, MiniMap, ReactFlowProvider, useEdgesState, useNodesState, useReactFlow,
    type Connection, type EdgeChange, type NodeChange,
} from 'reactflow';
import 'reactflow/dist/style.css';
import { AlertTriangle, ArrowLeft, CheckCircle2, Loader2, PanelLeftClose, PanelLeftOpen, Save, Search, X, Zap } from 'lucide-react';
import { cn } from '../lib/utils';
import { api, createSSE } from '../lib/api';
import { editorNodeTypes } from './EditorNodes';
import { EdgePanel, NodePanel, type CredentialOption } from './NodePanel';
import {
    NODE_STEP, NODE_TRIGGER, STEP_CATALOG, TRIGGER_CATALOG, creeraitCycle, definitionVersGraphe, grapheVersDefinition,
    idLien, modeleGmailClassementSheets, modeleGmailVersSheets, nouveauNoeudStep, nouveauNoeudTrigger, problemesDuGraphe,
    type EditorEdge, type EditorNode, type StepDef, type TriggerDef, type WorkflowDefinition,
} from './definitionGraph';
import { BlocIcone, aUnLogo, pastille } from '../components/BlocIcone';

const MIME_BLOC = 'application/x-workflow-block';
const STYLE_LIEN = { markerEnd: { type: MarkerType.ArrowClosed, color: '#B0B4C0' }, style: { stroke: '#B0B4C0', strokeWidth: 1.75 } };

export default function SpringEditorPage() {
    return (
        <ReactFlowProvider>
            <Editeur />
        </ReactFlowProvider>
    );
}

type Selection = { type: 'node' | 'edge'; id: string } | null;

function Editeur() {
    const { id: workflowId } = useParams<{ id: string }>();
    const qc = useQueryClient();
    const { screenToFlowPosition, fitView } = useReactFlow();

    const [nodes, setNodes, onNodesChange] = useNodesState<EditorNode['data']>([]);
    const [edges, setEdges, onEdgesChange] = useEdgesState<{ condition?: string }>([]);
    const [meta, setMeta] = useState<Pick<WorkflowDefinition, 'id' | 'nom' | 'description' | 'actif'> | null>(null);
    const [selection, setSelection] = useState<Selection>(null);
    const [modifie, setModifie] = useState(false);
    const [voirProblemes, setVoirProblemes] = useState(false);
    // La palette est ouverte par défaut sur grand écran ; sur petit écran elle se superpose au canvas à la demande
    const [palette, setPalette] = useState(() => typeof window === 'undefined' || window.innerWidth >= 1024);
    const [recherche, setRecherche] = useState('');
    const [statuts, setStatuts] = useState<Record<string, string>>({});
    const dejaCharge = useRef(false);

    // ── Chargement ─────────────────────────────────────────────────────────

    const { data: definition, isError, error } = useQuery<WorkflowDefinition>({
        queryKey: ['definition', workflowId],
        queryFn: () => api.get(`/workflows/${workflowId}/definition`),
        staleTime: 0,
        refetchOnWindowFocus: false,   // ne jamais écraser des modifications non enregistrées
    });

    const { data: credentials = [] } = useQuery<CredentialOption[]>({
        queryKey: ['credentials'],
        queryFn: () => api.get('/credentials'),
        retry: false,
    });

    const appliquer = useCallback((def: WorkflowDefinition) => {
        const g = definitionVersGraphe(def);
        setMeta({ id: def.id, nom: def.nom, description: def.description, actif: def.actif });
        setNodes(g.nodes);
        setEdges(g.edges.map(e => ({ ...e, ...STYLE_LIEN })));
        setModifie(false);
        setSelection(null);
        setTimeout(() => fitView({ padding: 0.2, maxZoom: 1, duration: 300 }), 50);
    }, [setNodes, setEdges, fitView]);

    useEffect(() => {
        if (definition && !dejaCharge.current) {
            dejaCharge.current = true;
            appliquer(definition);
        }
    }, [definition, appliquer]);

    // Statut des nœuds : dernière exécution, puis mises à jour en direct
    useEffect(() => {
        if (!workflowId) return;
        api.get<{ id: string }[]>(`/workflows/${workflowId}/runs?page_size=1`)
            .then(async runs => {
                if (!Array.isArray(runs) || !runs[0]) return;
                const detail = await api.get<{ steps?: { agent_id: string; status: string }[] }>(
                    `/workflows/${workflowId}/runs/${runs[0].id}`);
                setStatuts(Object.fromEntries((detail.steps ?? []).map(s => [s.agent_id, s.status])));
            })
            .catch(() => { /* pas encore d'exécution : aucun statut à afficher */ });

        const sse = createSSE(workflowId);
        sse.addEventListener('step_update', e => {
            const { agent_id, status } = JSON.parse((e as MessageEvent).data);
            setStatuts(prev => ({ ...prev, [agent_id]: status }));
        });
        sse.addEventListener('run_update', e => {
            if (JSON.parse((e as MessageEvent).data).status === 'running') setStatuts({});   // nouvelle exécution
        });
        return () => sse.close();
    }, [workflowId]);

    // Prévient avant de quitter la page avec des modifications non enregistrées
    useEffect(() => {
        if (!modifie) return;
        const garde = (e: BeforeUnloadEvent) => { e.preventDefault(); };
        window.addEventListener('beforeunload', garde);
        return () => window.removeEventListener('beforeunload', garde);
    }, [modifie]);

    const noeudsAffiches = useMemo(
        () => nodes.map(n => ({ ...n, data: { ...n.data, lastStatus: statuts[n.id] } })),
        [nodes, statuts],
    );

    // Le flux de données s'anime sur les liens qui mènent à un nœud en cours d'exécution
    const aretesAffichees = useMemo(
        () => edges.map(l => (statuts[l.target] === 'running' ? { ...l, animated: true } : l)),
        [edges, statuts],
    );
    const problemes = useMemo(
        () => problemesDuGraphe(nodes as EditorNode[], edges as EditorEdge[]),
        [nodes, edges],
    );

    // ── Édition du graphe ──────────────────────────────────────────────────

    const surNoeuds = useCallback((changes: NodeChange[]) => {
        onNodesChange(changes);
        if (changes.some(c => c.type === 'remove' || (c.type === 'position' && c.dragging === false) || c.type === 'add')) {
            setModifie(true);
        }
    }, [onNodesChange]);

    const surLiens = useCallback((changes: EdgeChange[]) => {
        onEdgesChange(changes);
        if (changes.some(c => c.type === 'remove')) setModifie(true);
    }, [onEdgesChange]);

    const surConnexion = useCallback((c: Connection) => {
        if (!c.source || !c.target) return;
        if (edges.some(e => e.source === c.source && e.target === c.target)) {
            toast.error('Ces deux blocs sont déjà reliés'); return;
        }
        if (creeraitCycle(edges, c.source, c.target)) {
            toast.error('Lien refusé : il créerait une boucle'); return;
        }
        setEdges(prev => [...prev, { id: idLien(c.source!, c.target!), source: c.source!, target: c.target!, data: {}, ...STYLE_LIEN }]);
        setModifie(true);
    }, [edges, setEdges]);

    const ajouterBloc = useCallback((genre: 'trigger' | 'step', type: string, position: { x: number; y: number }) => {
        if (genre === 'trigger' && nodes.some(n => n.type === NODE_TRIGGER)) {
            toast.error('Un workflow n’a qu’un seul déclencheur');
            return;
        }
        const noeud = genre === 'trigger' ? nouveauNoeudTrigger(type, position) : nouveauNoeudStep(type, position);
        setNodes(prev => [...prev, noeud]);
        setSelection({ type: 'node', id: noeud.id });
        setModifie(true);
    }, [nodes, setNodes]);

    const surDepot = useCallback((e: React.DragEvent) => {
        e.preventDefault();
        const brut = e.dataTransfer.getData(MIME_BLOC);
        if (!brut) return;
        const { genre, type } = JSON.parse(brut);
        ajouterBloc(genre, type, screenToFlowPosition({ x: e.clientX, y: e.clientY }));
    }, [ajouterBloc, screenToFlowPosition]);

    /** Ajout par clic : le déclencheur à gauche, chaque nouveau bloc à droite du dernier (sans chevauchement). */
    function ajouterParClic(genre: 'trigger' | 'step', type: string) {
        const droite = nodes.reduce((max, n) => Math.max(max, n.position.x), -Infinity);
        const position = genre === 'trigger'
            ? { x: 60, y: 120 }
            : { x: nodes.length === 0 ? 360 : droite + 300, y: 120 };
        ajouterBloc(genre, type, position);
    }

    /** Insère un modèle prêt à l'emploi dans un schéma vide. */
    function appliquerModeleGmail(modele: () => { nodes: EditorNode[]; edges: EditorEdge[] } = modeleGmailVersSheets) {
        if (nodes.length > 0) {
            toast.error('Le modèle s’insère dans un schéma vide : supprimez d’abord les blocs existants');
            return;
        }
        const m = modele();
        setNodes(m.nodes);
        setEdges(m.edges.map(e => ({ ...e, ...STYLE_LIEN })));
        setSelection({ type: 'node', id: m.nodes[0].id });
        setModifie(true);
        setTimeout(() => fitView({ padding: 0.2, maxZoom: 1, duration: 300 }), 50);
    }

    const modifierNoeud = useCallback((id: string, def: TriggerDef | StepDef) => {
        setNodes(prev => prev.map(n => (n.id === id ? { ...n, data: { ...n.data, def } as EditorNode['data'] } : n)));
        setModifie(true);
    }, [setNodes]);

    const supprimerNoeud = useCallback((id: string) => {
        setNodes(prev => prev.filter(n => n.id !== id));
        setEdges(prev => prev.filter(e => e.source !== id && e.target !== id));
        setSelection(null);
        setModifie(true);
    }, [setNodes, setEdges]);

    const modifierCondition = useCallback((id: string, condition: string) => {
        setEdges(prev => prev.map(e => (e.id === id ? { ...e, data: { condition }, label: condition || undefined } : e)));
        setModifie(true);
    }, [setEdges]);

    const supprimerLien = useCallback((id: string) => {
        setEdges(prev => prev.filter(e => e.id !== id));
        setSelection(null);
        setModifie(true);
    }, [setEdges]);

    // ── Enregistrement / activation / test ─────────────────────────────────

    const enregistrer = useMutation({
        mutationFn: (actif: boolean) => {
            if (!meta) throw new Error('Workflow non chargé');
            const def = grapheVersDefinition({ ...meta, actif }, nodes as EditorNode[], edges as EditorEdge[]);
            return api.put<WorkflowDefinition>(`/workflows/${workflowId}/definition`, def);
        },
        onSuccess: (def, actif) => {
            appliquer(def);
            qc.setQueryData(['definition', workflowId], def);
            qc.invalidateQueries({ queryKey: ['workflow', workflowId] });
            qc.invalidateQueries({ queryKey: ['workflows'] });
            toast.success(actif ? 'Enregistré — workflow actif' : 'Définition enregistrée');
        },
        onError: (e: Error) => toast.error(e.message),
    });

    function activer() {
        if (problemes.length) {
            setVoirProblemes(true);
            toast.error(`Impossible d’activer : ${problemes[0]}`);
            return;
        }
        enregistrer.mutate(true);
    }

    // Lancement depuis l'application : route authentifiée par JWT, le secret du webhook n'est pas utilisé par le navigateur
    const tester = useMutation({
        mutationFn: () => api.post<{ run_id?: string }>(`/workflows/${workflowId}/trigger`, { text: 'Test depuis l’éditeur', test: true }),
        onSuccess: r => toast.success(`Exécution démarrée${r.run_id ? ` — ${r.run_id.slice(0, 8)}…` : ''}`),
        onError: (e: Error) => toast.error(e.message),
    });

    const triggerWebhook = nodes.find(n => n.type === NODE_TRIGGER)?.data.def.type === 'webhook';
    const actif = meta?.actif ?? false;
    const noeudSelectionne = selection?.type === 'node' ? (nodes.find(n => n.id === selection.id) as EditorNode | undefined) : undefined;
    const lienSelectionne = selection?.type === 'edge' ? (edges.find(e => e.id === selection.id) as EditorEdge | undefined) : undefined;
    const nomDe = (id: string) => (nodes.find(n => n.id === id)?.data.def.nom) ?? '—';

    if (isError) {
        return (
            <div className="page">
                <div className="card p-8 border-orange-200">
                    <p className="font-semibold text-slate-900">Impossible de charger ce workflow</p>
                    <p className="text-sm text-slate-500 mt-1">{(error as Error)?.message}</p>
                    <Link to="/workflows" className="btn-secondary mt-4">Retour aux workflows</Link>
                </div>
            </div>
        );
    }

    const norme = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const requete = norme(recherche.trim());
    const filtrer = <T extends { label: string; description: string }>(liste: T[]) =>
        requete ? liste.filter(e => norme(`${e.label} ${e.description}`).includes(requete)) : liste;
    const declencheurs = filtrer(TRIGGER_CATALOG);
    const actions = filtrer(STEP_CATALOG);

    return (
        <div className="h-full flex flex-col bg-navy-50">
            {/* Barre d'actions : à gauche le workflow, au centre les sections, à droite les actions */}
            <header className="bg-surface border-b border-slate-200/70 px-3 sm:px-4 py-2 flex flex-wrap items-center gap-x-3 gap-y-2 lg:grid lg:grid-cols-[1fr_auto_1fr]">
                <div className="flex items-center gap-1 min-w-0 flex-1 lg:flex-none">
                    <Link to="/workflows" className="p-2 -ml-1 rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900" aria-label="Retour aux workflows">
                        <ArrowLeft className="w-4 h-4" />
                    </Link>
                    <h1 className="font-semibold text-[15px] text-slate-900 truncate">{meta?.nom ?? 'Éditeur'}</h1>
                    {modifie && (
                        <span className="ml-1 inline-flex items-center gap-1.5 whitespace-nowrap text-xs text-amber-700" title="Modifications non enregistrées">
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-500" aria-hidden />
                            <span className="hidden sm:inline">Non enregistré</span>
                            <span className="sr-only sm:hidden">Modifications non enregistrées</span>
                        </span>
                    )}
                </div>

                <nav aria-label="Sections du workflow"
                     className="order-3 basis-full lg:order-none lg:basis-auto flex items-center gap-1 rounded-lg bg-slate-100 p-1 text-[13px] font-medium">
                    <span aria-current="page" className="flex-1 lg:flex-none text-center px-3 py-1 rounded-md bg-surface text-slate-900 shadow-sm">Éditeur</span>
                    <Link to={`/workflows/${workflowId}/monitoring`} className="flex-1 lg:flex-none text-center px-3 py-1 rounded-md text-slate-600 hover:text-slate-900">Exécutions</Link>
                    <Link to={`/workflows/${workflowId}/results`} className="flex-1 lg:flex-none text-center px-3 py-1 rounded-md text-slate-600 hover:text-slate-900">Résultats</Link>
                </nav>

                <div className="flex items-center gap-2 sm:gap-3 shrink-0 lg:justify-self-end">
                    {problemes.length > 0 ? (
                        <button onClick={() => setVoirProblemes(v => !v)} aria-expanded={voirProblemes} aria-label={`${problemes.length} point(s) à corriger`}
                                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800 hover:bg-amber-100">
                            <AlertTriangle className="w-3.5 h-3.5" /> {problemes.length}<span className="hidden sm:inline"> à corriger</span>
                        </button>
                    ) : (
                        <span className="hidden sm:inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Graphe valide
                        </span>
                    )}
                    {triggerWebhook && (
                        <button onClick={() => tester.mutate()} disabled={!actif || modifie || tester.isPending} className="btn-secondary btn-sm"
                                title={!actif ? 'Activez le workflow pour tester' : modifie ? 'Enregistrez avant de tester' : 'Envoyer un formulaire de test'}>
                            <Zap className="w-3.5 h-3.5" /> <span className="hidden sm:inline">{tester.isPending ? 'Test…' : 'Tester'}</span>
                        </button>
                    )}

                    {/* Interrupteur : active ou met en pause, en enregistrant le graphe */}
                    <div className="flex items-center gap-2 select-none">
                        <button
                            type="button"
                            role="switch"
                            aria-checked={actif}
                            aria-label="Activer le workflow"
                            disabled={!meta || enregistrer.isPending}
                            onClick={() => (actif ? enregistrer.mutate(false) : activer())}
                            className={cn(
                                'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-150 disabled:opacity-50',
                                actif ? 'bg-emerald-600' : 'bg-slate-400'
                            )}
                        >
                            <span className={cn('inline-block h-5 w-5 rounded-full bg-white shadow transition-transform duration-150', actif ? 'translate-x-5' : 'translate-x-0.5')} />
                        </button>
                        <span className="hidden sm:inline-block text-[13px] font-medium text-slate-700 w-11" aria-live="polite">{actif ? 'Actif' : 'Inactif'}</span>
                    </div>

                    <button onClick={() => enregistrer.mutate(actif)} disabled={!meta || enregistrer.isPending || !modifie}
                            aria-label="Enregistrer" className="btn-primary btn-sm sm:px-4">
                        {enregistrer.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                        <span className="hidden sm:inline">Enregistrer</span>
                    </button>
                </div>
            </header>

            <div className="flex-1 flex overflow-hidden relative">
                {/* Palette : recherche, blocs glissables, modèles */}
                {palette && (
                    <nav className="absolute inset-y-0 left-0 z-20 w-64 lg:static shrink-0 border-r border-slate-200/70 bg-surface flex flex-col shadow-panel lg:shadow-none"
                         aria-label="Palette de blocs">
                        <div className="p-3 border-b border-slate-200/70 flex items-center gap-2">
                            <div className="relative flex-1">
                                <Search className="w-4 h-4 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden />
                                <input
                                    type="search"
                                    value={recherche}
                                    onChange={e => setRecherche(e.target.value)}
                                    placeholder="Rechercher un bloc"
                                    aria-label="Rechercher un bloc"
                                    className="input !py-1.5 pl-8 text-[13px]"
                                />
                            </div>
                            <button onClick={() => setPalette(false)} className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                                    aria-label="Masquer la palette" title="Masquer la palette">
                                <PanelLeftClose className="w-4 h-4 hidden lg:block" />
                                <X className="w-4 h-4 lg:hidden" />
                            </button>
                        </div>
                        <div className="flex-1 overflow-y-auto p-3 space-y-5">
                            {declencheurs.length > 0 && <Section titre="Déclencheurs" entrees={declencheurs} genre="trigger" onAjouter={ajouterParClic} />}
                            {actions.length > 0 && <Section titre="Agents et actions" entrees={actions} genre="step" onAjouter={ajouterParClic} />}
                            {requete && declencheurs.length === 0 && actions.length === 0 && (
                                <p className="text-sm text-slate-500 px-1">Aucun bloc ne correspond à « {recherche.trim()} ».</p>
                            )}
                            {!requete && (
                                <div>
                                    <h2 className="text-xs font-semibold text-slate-500 mb-2 px-1">Modèles</h2>
                                    <div className="space-y-1.5">
                                        <button onClick={() => appliquerModeleGmail(modeleGmailVersSheets)}
                                                className="w-full text-left rounded-lg border border-dashed border-slate-300 hover:border-indigo-400 hover:bg-indigo-50/50 px-3 py-2">
                                            <span className="block text-[13px] font-medium text-slate-800">Gmail vers Google Sheets</span>
                                            <span className="block text-[11px] text-slate-500">Chaque nouvel email ajoute une ligne dans un classeur</span>
                                        </button>
                                        <button onClick={() => appliquerModeleGmail(modeleGmailClassementSheets)}
                                                className="w-full text-left rounded-lg border border-dashed border-slate-300 hover:border-indigo-400 hover:bg-indigo-50/50 px-3 py-2">
                                            <span className="block text-[13px] font-medium text-slate-800">Gmail, IA, puis Sheets</span>
                                            <span className="block text-[11px] text-slate-500">Classe chaque email par importance, puis l’ajoute au classeur</span>
                                        </button>
                                    </div>
                                </div>
                            )}
                            <p className="text-[11px] text-slate-500 px-1">Glissez un bloc sur le schéma, ou cliquez dessus. Reliez les blocs en tirant d’un point à l’autre.</p>
                        </div>
                    </nav>
                )}

                {/* Schéma */}
                <div className="flex-1 relative min-w-0">
                    {!meta && (
                        <div className="absolute inset-0 z-10 flex items-center justify-center text-slate-500 text-sm gap-2" role="status">
                            <Loader2 className="w-4 h-4 animate-spin" /> Chargement de l’éditeur…
                        </div>
                    )}
                    {!palette && (
                        <button onClick={() => setPalette(true)}
                                className="absolute top-3 left-3 z-10 inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-surface px-3 py-2 text-[13px] font-medium text-slate-700 shadow-card hover:bg-slate-50"
                                aria-label="Afficher la palette de blocs">
                            <PanelLeftOpen className="w-4 h-4" /> Blocs
                        </button>
                    )}
                    <ReactFlow
                        nodes={noeudsAffiches}
                        edges={aretesAffichees}
                        nodeTypes={editorNodeTypes}
                        onNodesChange={surNoeuds}
                        onEdgesChange={surLiens}
                        onConnect={surConnexion}
                        onNodeClick={(_, n) => setSelection({ type: 'node', id: n.id })}
                        onEdgeClick={(_, e) => setSelection({ type: 'edge', id: e.id })}
                        onPaneClick={() => setSelection(null)}
                        onDrop={surDepot}
                        onDragOver={e => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; }}
                        deleteKeyCode={['Backspace', 'Delete']}
                        fitView
                        fitViewOptions={{ padding: 0.2, maxZoom: 1 }}
                        className="bg-navy-50"
                    >
                        <Background variant={BackgroundVariant.Dots} gap={20} size={1.6} />
                        <Controls position="bottom-left" showInteractive={false} />
                        <MiniMap nodeColor={n => (n.type === NODE_TRIGGER ? '#FF6D5A' : n.type === NODE_STEP ? '#7C5CFC' : '#94A3B8')}
                                 maskColor="rgba(15,27,61,0.06)" className="!hidden md:!block" />
                    </ReactFlow>

                    {voirProblemes && problemes.length > 0 && (
                        <div className="absolute top-3 left-3 right-3 sm:right-auto z-10 card p-4 sm:max-w-sm text-sm shadow-panel" role="alert">
                            <p className="font-semibold text-slate-900 mb-2">À corriger avant d’activer</p>
                            <ul className="list-disc pl-5 space-y-1 text-slate-600">
                                {problemes.map(p => <li key={p}>{p}</li>)}
                            </ul>
                        </div>
                    )}
                    {meta && nodes.length === 0 && (
                        <div className="absolute inset-0 flex items-center justify-center pointer-events-none px-4">
                            <div className="card p-8 text-center max-w-sm">
                                <span className="mx-auto mb-3 grid place-items-center w-10 h-10 rounded-full bg-indigo-500 text-white" aria-hidden>
                                    <Zap className="w-5 h-5" fill="currentColor" />
                                </span>
                                <p className="font-semibold text-slate-900">Commencez par un déclencheur</p>
                                <p className="text-sm text-slate-500 mt-1">
                                    Glissez « Formulaire », « Gmail » ou « Telegram » depuis la palette, puis ajoutez un agent IA et une action.
                                </p>
                            </div>
                        </div>
                    )}
                </div>

                {/* Panneau de configuration */}
                {noeudSelectionne && (
                    <NodePanel
                        key={noeudSelectionne.id}
                        node={noeudSelectionne}
                        workflowId={workflowId!}
                        credentials={Array.isArray(credentials) ? credentials : []}
                        onChange={modifierNoeud}
                        onDelete={supprimerNoeud}
                        onClose={() => setSelection(null)}
                    />
                )}
                {lienSelectionne && (
                    <EdgePanel
                        key={lienSelectionne.id}
                        edge={lienSelectionne}
                        sourceNom={nomDe(lienSelectionne.source)}
                        cibleNom={nomDe(lienSelectionne.target)}
                        sourceEstCondition={nodes.find(n => n.id === lienSelectionne.source)?.data.def.type === 'condition'}
                        onChange={modifierCondition}
                        onDelete={supprimerLien}
                        onClose={() => setSelection(null)}
                    />
                )}
            </div>
        </div>
    );
}

/** Une section de la palette : blocs glissables (ou cliquables). */
function Section({ titre, entrees, genre, onAjouter }: {
    titre: string;
    entrees: { type: string; label: string; description: string }[];
    genre: 'trigger' | 'step';
    onAjouter: (genre: 'trigger' | 'step', type: string) => void;
}) {
    return (
        <div>
            <h2 className="text-xs font-semibold text-slate-500 mb-2 px-1">{titre}</h2>
            <div className="space-y-0.5">
                {entrees.map(e => (
                    <button
                        key={e.type}
                        draggable
                        onDragStart={ev => {
                            ev.dataTransfer.setData(MIME_BLOC, JSON.stringify({ genre, type: e.type }));
                            ev.dataTransfer.effectAllowed = 'move';
                        }}
                        onClick={() => onAjouter(genre, e.type)}
                        title={e.description}
                        className="w-full text-left rounded-lg px-2 py-1.5 cursor-grab hover:bg-navy-50 active:cursor-grabbing"
                    >
                        <span className="flex items-center gap-2.5">
                            <span className={'w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ' + pastille(e.type)}>
                                <BlocIcone type={e.type} className={aUnLogo(e.type) ? 'w-5 h-5' : 'w-4 h-4'} />
                            </span>
                            <span className="min-w-0">
                                <span className="block text-[13px] font-medium text-slate-800">{e.label}</span>
                                <span className="block text-[11px] text-slate-500 truncate">{e.description}</span>
                            </span>
                        </span>
                    </button>
                ))}
            </div>
        </div>
    );
}
