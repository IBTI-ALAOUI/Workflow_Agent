import { memo } from 'react';
import { Handle, Position, type NodeProps } from 'reactflow';
import { Check, X, Zap } from 'lucide-react';
import { cn } from '../lib/utils';
import { BlocIcone, aUnLogo, pastille } from '../components/BlocIcone';
import { catalogLabel, type StepNodeData, type TriggerNodeData } from './definitionGraph';

const STATUT_LIBELLE: Record<string, string> = {
    success: 'Dernière exécution : succès',
    failed: 'Dernière exécution : échec',
    running: 'En cours',
    skipped: 'Ignoré',
    pending: 'En attente',
};

/** Points de connexion : discrets au repos, accentués au survol (voir index.css). */
const POINT = '!w-2.5 !h-2.5 !bg-slate-400 !border-2 !border-surface';

/**
 * Carte d'un nœud. Un déclencheur se reconnaît à son éclair et à son bord gauche plus arrondi : c'est lui qui
 * démarre le workflow. Un nœud en échec prend un bord rouge, un nœud en cours d'exécution pulse.
 */
function Carte({ selected, echec, enCours, declencheur, titre, statut, children }: {
    selected: boolean; echec: boolean; enCours: boolean; declencheur?: boolean; titre: string; statut?: string; children: React.ReactNode;
}) {
    return (
        <div
            title={titre}
            className={cn(
                'noeud-entree relative bg-surface min-w-[208px] max-w-[250px] cursor-pointer border px-3.5 py-3 shadow-card',
                'transition-[border-color,box-shadow,transform] duration-150 hover:shadow-panel hover:-translate-y-px',
                declencheur ? 'rounded-xl rounded-l-[28px]' : 'rounded-xl',
                selected ? 'border-indigo-500 ring-4 ring-indigo-500/15' : echec ? 'border-red-300' : 'border-slate-200 hover:border-slate-300',
                enCours && 'noeud-en-cours',
            )}
        >
            {declencheur && (
                <span className="absolute -top-2 -left-2 grid place-items-center w-5 h-5 rounded-full bg-indigo-500 text-white shadow-sm" aria-hidden>
                    <Zap className="w-3 h-3" fill="currentColor" />
                </span>
            )}
            <Statut statut={statut} />
            {children}
        </div>
    );
}

/**
 * Badge d'état à l'angle du nœud : une coche verte qui « apparaît » en cas de succès, une croix qui tremble une fois
 * en cas d'échec, un anneau qui tourne pendant l'exécution (les animations sont désactivées si le système le demande).
 */
function Statut({ statut }: { statut?: string }) {
    if (!statut) return null;
    const libelle = STATUT_LIBELLE[statut] ?? statut;
    const base = 'absolute -top-2 -right-2 grid place-items-center w-5 h-5 rounded-full ring-2 ring-surface';
    let contenu: React.ReactNode;
    switch (statut) {
        case 'success':
            contenu = <span className={cn(base, 'bg-emerald-500 text-white badge-apparait')}><Check className="w-3 h-3" strokeWidth={3} /></span>;
            break;
        case 'failed':
            contenu = <span className={cn(base, 'bg-red-500 text-white badge-secoue')}><X className="w-3 h-3" strokeWidth={3} /></span>;
            break;
        case 'running':
            contenu = <span className={cn(base, 'bg-surface')}><span className="w-3.5 h-3.5 rounded-full border-2 border-indigo-500 border-t-transparent animate-spin" /></span>;
            break;
        case 'pending':
            contenu = <span className={cn(base, 'bg-amber-400')} />;
            break;
        default:
            contenu = <span className={cn(base, 'bg-slate-300')} />;
    }
    return <span role="img" aria-label={libelle} title={libelle}>{contenu}</span>;
}

function Contenu({ type, nom }: { type: string; nom: string }) {
    const logo = aUnLogo(type);
    return (
        <div className="flex items-start gap-3">
            <div className={cn('w-10 h-10 rounded-lg flex items-center justify-center shrink-0', pastille(type))}>
                <BlocIcone type={type} className={logo ? 'w-6 h-6' : 'w-[18px] h-[18px]'} />
            </div>
            <div className="min-w-0 flex-1">
                <p className="font-semibold text-sm text-slate-900 truncate leading-5">{nom}</p>
                <p className="text-xs text-slate-500 truncate">{catalogLabel(type)}</p>
            </div>
        </div>
    );
}

/** Nœud trigger : n'a qu'une sortie (un trigger ne peut être relié qu'à des agents ou actions). */
export const EditorTriggerNode = memo(({ data, selected }: NodeProps<TriggerNodeData>) => (
    <Carte selected={selected} echec={data.lastStatus === 'failed'} enCours={data.lastStatus === 'running'} declencheur statut={data.lastStatus} titre="Déclencheur : démarre le workflow">
        <Contenu type={data.def.type} nom={data.def.nom} />
        {data.def.enabled === false && <p className="mt-2 text-xs text-orange-600">Désactivé</p>}
        <Handle type="source" position={Position.Right} className={POINT} />
    </Carte>
));

/** Nœud step : « Agent IA » pour un LLM, « Action » ou « Logique » pour les autres types. */
export const EditorStepNode = memo(({ data, selected }: NodeProps<StepNodeData>) => {
    const type = data.def.type;
    const famille = type === 'llm' ? 'Agent IA' : type === 'condition' || type === 'transform' || type === 'set_data' ? 'Logique' : 'Action';
    return (
        <Carte selected={selected} echec={data.lastStatus === 'failed'} enCours={data.lastStatus === 'running'} statut={data.lastStatus} titre={famille}>
            <Handle type="target" position={Position.Left} className={POINT} />
            <Contenu type={type} nom={data.def.nom} />
            {data.def.enabled === false && <p className="mt-2 text-xs text-orange-600">Désactivé</p>}
            <Handle type="source" position={Position.Right} className={POINT} />
        </Carte>
    );
});

export const editorNodeTypes = { trigger: EditorTriggerNode, step: EditorStepNode };
