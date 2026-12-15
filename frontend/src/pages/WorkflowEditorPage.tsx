import { useCallback, useState, useEffect, useRef } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import ReactFlow, {
    Background, Controls, MiniMap,
    useNodesState, useEdgesState,
    useReactFlow,
    type Connection, type Edge as RFEdge, type Node,
    MarkerType,
    ReactFlowProvider,
} from 'reactflow';
import 'reactflow/dist/style.css';
import { Save, Play, Pause, Plus, ArrowLeft, BarChart2, Zap, Loader2 } from 'lucide-react';
import { STATUS_COLORS, STATUS_LABELS } from '../lib/utils';
import { api } from '../lib/api';
import type { WorkflowWithDetails, Run } from '@workflow/shared';
import TriggerNode from '../components/flow/TriggerNode';
import AgentNode from '../components/flow/AgentNode';
import TriggerFormPanel from '../components/flow/TriggerFormPanel';
import AgentFormPanel from '../components/flow/AgentFormPanel';
import AddNodeMenu from '../components/flow/AddNodeMenu';

const nodeTypes = { trigger: TriggerNode, agent: AgentNode };

export default function WorkflowEditorPage() {
    return (
        <ReactFlowProvider>
            <WorkflowEditorInner />
        </ReactFlowProvider>
    );
}

function WorkflowEditorInner() {
    const { id: workflowId } = useParams<{ id: string }>();
    const qc = useQueryClient();

    const [nodes, setNodes, onNodesChange] = useNodesState([]);
    const [edges, setEdges, onEdgesChange] = useEdgesState([]);
    const [selectedNode, setSelectedNode] = useState<Node | null>(null);
    const [showAddMenu, setShowAddMenu] = useState(false);
    const [dirty, setDirty] = useState(false);

    const { data: workflow } = useQuery<WorkflowWithDetails>({
        queryKey: ['workflow', workflowId],
        queryFn: () => api.get(`/workflows/${workflowId}`),
        staleTime: 0,
    });

    // Récupérer le dernier run pour afficher le statut des agents sur les nœuds
    const { data: recentRuns } = useQuery<Run[]>({
        queryKey: ['editor-runs', workflowId],
        queryFn: () => api.get(`/workflows/${workflowId}/runs?page_size=1`),
        staleTime: 5000,
    });

    const lastRun = recentRuns?.[0];

    // Détail du dernier run pour les statuts des nœuds
    const { data: lastRunDetail } = useQuery({
        queryKey: ['run-detail', lastRun?.id],
        queryFn: () => api.get(`/workflows/${workflowId}/runs/${lastRun!.id}`),
        enabled: !!lastRun?.id,
        staleTime: 5000,
    });

    const { fitView } = useReactFlow();
    const isFirstLoad = useRef(true);

    // Map node_id → dernier statut d'étape (mémoïsé pour éviter les re-renders infinis)
    const agentStatusMap = useRef(new Map<string, string>());
    if (lastRunDetail && (lastRunDetail as any).steps) {
        agentStatusMap.current.clear();
        for (const step of (lastRunDetail as any).steps) {
            // backend returns node_id (not agent_id)
            const nodeId = step.node_id || step.agent_id;
            if (nodeId) agentStatusMap.current.set(nodeId, step.status);
        }
    }

    // Build graph from workflow data
    useEffect(() => {
        if (!workflow) return;

        // Backend unified model: all nodes in workflow.nodes, distinguished by is_trigger
        const allNodes = (workflow as any).nodes || [];

        const triggerNodes: Node[] = allNodes.filter((n: any) => n.is_trigger).map((t: any) => ({
            id: `trigger-${t.id}`,
            type: 'trigger',
            position: { x: t.position_x, y: t.position_y },
            data: { trigger: t, label: t.name, lastStatus: lastRun?.status },
        }));

        const agentNodes: Node[] = allNodes.filter((n: any) => !n.is_trigger).map((a: any) => ({
            id: `agent-${a.id}`,
            type: 'agent',
            position: { x: a.position_x, y: a.position_y },
            data: { agent: a, label: a.name, lastStatus: agentStatusMap.current.get(a.id) },
        }));

        const rfEdges: RFEdge[] = (workflow.edges || []).map((e: any) => ({
            id: e.id,
            source: `trigger-${e.source_node_id}` === `trigger-${e.source_node_id}` && allNodes.find((n: any) => n.id === e.source_node_id && n.is_trigger) ? `trigger-${e.source_node_id}` : `agent-${e.source_node_id}`,
            target: `agent-${e.target_node_id}`,
            label: e.condition || '',
            markerEnd: { type: MarkerType.ArrowClosed, color: '#999999' },
            style: { stroke: '#999999', strokeWidth: 1.6 },
        }));

        setNodes([...triggerNodes, ...agentNodes]);
        setEdges(rfEdges);

        // fitView après le premier chargement et après chaque ajout de nœud
        setTimeout(() => fitView({ padding: 0.2, duration: 300 }), 50);
        isFirstLoad.current = false;
    }, [workflow, lastRun]);

    const onConnect = useCallback(async (connection: Connection) => {
        const sourceId = connection.source?.replace(/^(trigger|agent)-/, '') || '';
        const targetId = connection.target?.replace(/^(trigger|agent)-/, '') || '';

        try {
            await api.post(`/workflows/${workflowId}/edges`, {
                source_node_id: sourceId,
                target_node_id: targetId,
            });
            qc.invalidateQueries({ queryKey: ['workflow', workflowId] });
            toast.success('Lien créé');
        } catch (e: any) {
            toast.error(e.message || 'Impossible de créer ce lien');
        }
    }, [workflowId]);

    const onEdgeDelete = useCallback(async (edgesToDelete: RFEdge[]) => {
        for (const e of edgesToDelete) {
            try {
                await api.delete(`/workflows/${workflowId}/edges/${e.id}`);
                qc.invalidateQueries({ queryKey: ['workflow', workflowId] });
            } catch (err: any) {
                toast.error(err.message);
            }
        }
    }, [workflowId]);

    const onNodeClick = useCallback((_: React.MouseEvent, node: Node) => {
        setSelectedNode(node);
    }, []);

    const activateMut = useMutation({
        mutationFn: () => api.post(`/workflows/${workflowId}/activate`),
        onSuccess: () => { qc.invalidateQueries({ queryKey: ['workflow', workflowId] }); toast.success('Workflow activé'); },
        onError: (e: Error) => toast.error(e.message),
    });

    const pauseMut = useMutation({
        mutationFn: () => api.post(`/workflows/${workflowId}/pause`),
        onSuccess: () => { qc.invalidateQueries({ queryKey: ['workflow', workflowId] }); toast.success('Workflow mis en pause'); },
        onError: (e: Error) => toast.error(e.message),
    });

    const triggerMut = useMutation({
        mutationFn: () => api.post(`/workflows/${workflowId}/trigger`, { text: 'Lancement manuel', manual: true }),
        onSuccess: (r: any) => toast.success(`Exécution démarrée — run ${r.run_id?.slice(0, 8)}…`),
        onError: (e: Error) => toast.error(e.message),
    });

    // Save positions
    async function saveGraph() {
        try {
            const allNodes = (workflow as any)?.nodes || [];

            const nodeData = nodes.map(n => {
                const nodeId = n.id.replace(/^(trigger|agent)-/, '');
                const original = allNodes.find((o: any) => o.id === nodeId) || n.data.trigger || n.data.agent || {};
                return {
                    id: nodeId,
                    name: original.name || n.data.label,
                    node_type: original.node_type,
                    config: original.config || {},
                    credential_id: original.credential_id || null,
                    is_trigger: n.type === 'trigger',
                    enabled: original.enabled !== false,
                    position_x: n.position.x,
                    position_y: n.position.y,
                    poll_interval_seconds: original.poll_interval_seconds || 60,
                };
            });

            const edgeData = edges.map((e, i) => {
                const sourceId = e.source.replace(/^(trigger|agent)-/, '');
                const targetId = e.target.replace(/^(trigger|agent)-/, '');
                return {
                    source_node_id: sourceId,
                    target_node_id: targetId,
                    condition: (e.label as string) || null,
                    sort_order: i,
                };
            });

            await api.put(`/workflows/${workflowId}/graph`, { nodes: nodeData, edges: edgeData });
            qc.invalidateQueries({ queryKey: ['workflow', workflowId] });
            setDirty(false);
            toast.success('Graphe enregistré');
        } catch (e: any) {
            toast.error(e.message);
        }
    }

    const isLoading = !workflow;

    return (
        <div className="h-full flex flex-col bg-[#F5F5F5]">
            <div className="bg-white border-b border-slate-200 px-4 py-2.5 flex items-center gap-3">
                <Link to="/workflows" className="btn-ghost btn-sm p-1">
                    <ArrowLeft className="w-4 h-4" />
                </Link>
                <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                        <h1 className="font-semibold text-slate-900 text-sm truncate">{workflow?.name || 'Éditeur'}</h1>
                        {workflow && (
                            <span className={STATUS_COLORS[workflow.status]}>{STATUS_LABELS[workflow.status]}</span>
                        )}
                        {dirty && <span className="text-[11px] text-orange-600">Non enregistré</span>}
                    </div>
                </div>

                <button onClick={() => setShowAddMenu(true)} className="btn-secondary btn-sm">
                    <Plus className="w-3.5 h-3.5" /> Ajouter un bloc
                </button>

                <button onClick={saveGraph} className="btn-secondary btn-sm">
                    <Save className="w-3.5 h-3.5" /> Enregistrer
                </button>

                <button
                    onClick={() => triggerMut.mutate()}
                    disabled={triggerMut.isPending || workflow?.status !== 'active'}
                    className="btn-secondary btn-sm"
                    title={workflow?.status !== 'active' ? 'Activez le workflow pour tester' : 'Lancer une exécution'}
                >
                    <Zap className="w-3.5 h-3.5" />
                    {triggerMut.isPending ? 'Test…' : 'Tester'}
                </button>

                {workflow?.status === 'active' ? (
                    <button onClick={() => pauseMut.mutate()} className="btn-secondary btn-sm">
                        <Pause className="w-3.5 h-3.5" /> Pause
                    </button>
                ) : (
                    <button onClick={() => activateMut.mutate()} className="btn-primary btn-sm">
                        <Play className="w-3.5 h-3.5" /> Activer
                    </button>
                )}

                <Link to={`/workflows/${workflowId}/monitoring`} className="btn-ghost btn-sm">
                    <BarChart2 className="w-3.5 h-3.5" /> Exécutions
                </Link>
            </div>

            <div className="flex-1 flex overflow-hidden">
                <div className="flex-1 relative">
                    {isLoading ? (
                        <div className="absolute inset-0 flex items-center justify-center text-slate-500 text-sm gap-2">
                            <Loader2 className="w-4 h-4 animate-spin" /> Chargement de l’éditeur…
                        </div>
                    ) : null}
                    <ReactFlow
                        nodes={nodes}
                        edges={edges}
                        onNodesChange={(changes) => { onNodesChange(changes); setDirty(true); }}
                        onEdgesChange={onEdgesChange}
                        onEdgesDelete={onEdgeDelete}
                        onConnect={onConnect}
                        onNodeClick={onNodeClick}
                        onPaneClick={() => setSelectedNode(null)}
                        nodeTypes={nodeTypes}
                        fitView
                        deleteKeyCode="Delete"
                        multiSelectionKeyCode="Shift"
                        className="bg-[#F5F5F5]"
                    >
                        <Background color="#D9D9D9" gap={22} size={1} />
                        <Controls className="!shadow-card !border-slate-200 !rounded-lg overflow-hidden" />
                        <MiniMap
                            nodeColor={(n) => n.type === 'trigger' ? '#FF6D5A' : '#EA4B71'}
                            maskColor="rgba(22,27,46,0.08)"
                            className="!shadow-card !border-slate-200 !rounded-lg"
                        />
                    </ReactFlow>
                    {!isLoading && nodes.length === 0 && (
                        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                            <div className="card p-8 text-center max-w-sm pointer-events-auto">
                                <p className="font-semibold text-slate-900">Reliez un déclencheur à une action</p>
                                <p className="text-sm text-slate-500 mt-1">
                                    Commencez par Gmail, un webhook ou une planification, puis ajoutez un agent IA.
                                </p>
                                <button onClick={() => setShowAddMenu(true)} className="btn-primary mt-5">
                                    <Plus className="w-4 h-4" /> Ajouter un bloc
                                </button>
                            </div>
                        </div>
                    )}
                </div>

                {selectedNode && (
                    <div className="w-96 border-l border-slate-200 bg-white overflow-y-auto shadow-panel">
                        {selectedNode.type === 'trigger' ? (
                            <TriggerFormPanel
                                trigger={selectedNode.data.trigger}
                                workflowId={workflowId!}
                                onClose={() => setSelectedNode(null)}
                                onSaved={() => qc.invalidateQueries({ queryKey: ['workflow', workflowId] })}
                            />
                        ) : (
                            <AgentFormPanel
                                agent={selectedNode.data.agent}
                                workflowId={workflowId!}
                                onClose={() => setSelectedNode(null)}
                                onSaved={() => qc.invalidateQueries({ queryKey: ['workflow', workflowId] })}
                            />
                        )}
                    </div>
                )}
            </div>

            {/* Add node menu */}
            {showAddMenu && (
                <AddNodeMenu
                    workflowId={workflowId!}
                    existingNodeCount={nodes.length}
                    onClose={() => setShowAddMenu(false)}
                    onCreated={() => {
                        qc.invalidateQueries({ queryKey: ['workflow', workflowId] });
                        setShowAddMenu(false);
                    }}
                />
            )}
        </div>
    );
}
