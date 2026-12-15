import { memo } from 'react';
import { Handle, Position, type NodeProps } from 'reactflow';
import { Brain, Globe, MessageCircle, Mail, GitBranch, Shuffle, Table2, Check } from 'lucide-react';
import type { Agent } from '@workflow/shared';
import { AGENT_TYPE_LABELS, cn } from '../../lib/utils';

const ICONS: Record<string, React.ReactNode> = {
    llm: <Brain className="w-4 h-4" />,
    http_request: <Globe className="w-4 h-4" />,
    send_telegram: <MessageCircle className="w-4 h-4" />,
    send_email: <Mail className="w-4 h-4" />,
    condition: <GitBranch className="w-4 h-4" />,
    transform: <Shuffle className="w-4 h-4" />,
    sheets_append: <Table2 className="w-4 h-4" />,
};

const ICON_BG: Record<string, string> = {
    llm: 'bg-violet-100 text-violet-700',
    http_request: 'bg-orange-100 text-orange-700',
    send_telegram: 'bg-sky-100 text-sky-700',
    send_email: 'bg-emerald-100 text-emerald-700',
    condition: 'bg-amber-100 text-amber-700',
    transform: 'bg-violet-50 text-violet-600',
    sheets_append: 'bg-green-100 text-green-700',
};

const KIND: Record<string, string> = {
    llm: 'Agent IA',
    http_request: 'Action',
    send_telegram: 'Action',
    send_email: 'Action',
    condition: 'Logique',
    transform: 'Logique',
    sheets_append: 'Action',
};

const STATUS_DOT: Record<string, string> = {
    success: 'bg-emerald-500',
    failed: 'bg-red-500',
    running: 'bg-indigo-500 animate-pulse',
    skipped: 'bg-slate-300',
    pending: 'bg-amber-400',
};

const AgentNode = memo(({ data, selected }: NodeProps<{ agent: Agent; label: string; lastStatus?: string }>) => {
    const { agent, lastStatus } = data;
    const needsCred = ['llm', 'send_telegram', 'send_email', 'sheets_append'].includes(agent.type);
    const connected = !needsCred || Boolean(agent.credential_id) || agent.type === 'llm';

    return (
        <div className={cn(
            'relative bg-white rounded-xl px-4 py-3 min-w-[220px] cursor-pointer border shadow-card',
            selected ? 'border-indigo-500 ring-2 ring-indigo-100' : 'border-slate-200',
            lastStatus === 'failed' && 'border-orange-400'
        )}>
            <Handle type="target" position={Position.Left} className="!w-2.5 !h-2.5 !bg-slate-400 !border-0" />
            <div className="flex items-start gap-3">
                <div className={cn('w-9 h-9 rounded-lg flex items-center justify-center shrink-0', ICON_BG[agent.type] || 'bg-slate-100')}>
                    {ICONS[agent.type]}
                </div>
                <div className="min-w-0 flex-1">
                    <p className="text-[10px] uppercase tracking-wide font-medium text-slate-400">{KIND[agent.type] || 'Agent'}</p>
                    <p className="font-semibold text-sm text-slate-900 truncate">{agent.name}</p>
                    <p className="text-xs text-slate-500 truncate">{AGENT_TYPE_LABELS[agent.type]}</p>
                </div>
                {lastStatus && (
                    <div className={cn('w-2 h-2 rounded-full mt-1.5', STATUS_DOT[lastStatus] || 'bg-slate-300')} />
                )}
            </div>
            <div className="mt-2.5 flex items-center gap-2 text-[11px]">
                <span className={cn(
                    'inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium',
                    lastStatus === 'failed' ? 'bg-orange-50 text-orange-700' :
                    connected ? 'bg-emerald-50 text-emerald-700' : 'bg-orange-50 text-orange-700'
                )}>
                    {lastStatus === 'failed' ? 'Erreur' : connected ? <><Check className="w-3 h-3" /> Connecté</> : 'À connecter'}
                </span>
                <span className={agent.enabled ? 'text-slate-400' : 'text-orange-600'}>
                    {agent.enabled ? '' : 'Désactivé'}
                </span>
            </div>
            <Handle type="source" position={Position.Right} className="!w-2.5 !h-2.5 !bg-slate-400 !border-0" />
        </div>
    );
});

export default AgentNode;
