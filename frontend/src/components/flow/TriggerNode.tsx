import { memo } from 'react';
import { Handle, Position, type NodeProps } from 'reactflow';
import { Mail, MessageCircle, Globe, Clock, Check } from 'lucide-react';
import type { Trigger } from '@workflow/shared';
import { TRIGGER_TYPE_LABELS, cn } from '../../lib/utils';

const ICONS: Record<string, React.ReactNode> = {
    telegram: <MessageCircle className="w-4 h-4" />,
    email_imap: <Mail className="w-4 h-4" />,
    webhook: <Globe className="w-4 h-4" />,
    schedule: <Clock className="w-4 h-4" />,
    gmail: <Mail className="w-4 h-4" />,
};

const ICON_BG: Record<string, string> = {
    telegram: 'bg-sky-100 text-sky-700',
    email_imap: 'bg-teal-100 text-teal-700',
    webhook: 'bg-indigo-100 text-indigo-700',
    schedule: 'bg-slate-100 text-slate-700',
    gmail: 'bg-red-100 text-red-600',
};

const STATUS_DOT: Record<string, string> = {
    success: 'bg-emerald-500',
    failed: 'bg-red-500',
    running: 'bg-indigo-500 animate-pulse',
    partial: 'bg-orange-500',
    queued: 'bg-amber-400',
};

const TriggerNode = memo(({ data, selected }: NodeProps<{ trigger: Trigger; label: string; lastStatus?: string }>) => {
    const { trigger, lastStatus } = data;
    const connected = Boolean(trigger.credential_id) || trigger.type === 'webhook' || trigger.type === 'schedule';

    return (
        <div className={cn(
            'relative bg-white rounded-xl px-4 py-3 min-w-[220px] cursor-pointer border shadow-card',
            selected ? 'border-indigo-500 ring-2 ring-indigo-100' : 'border-slate-200',
            lastStatus === 'failed' && 'border-orange-400'
        )}>
            <div className="flex items-start gap-3">
                <div className={cn('w-9 h-9 rounded-lg flex items-center justify-center shrink-0', ICON_BG[trigger.type] || 'bg-slate-100')}>
                    {ICONS[trigger.type]}
                </div>
                <div className="min-w-0 flex-1">
                    <p className="text-[10px] uppercase tracking-wide font-medium text-slate-400">Déclencheur</p>
                    <p className="font-semibold text-sm text-slate-900 truncate">{trigger.name}</p>
                    <p className="text-xs text-slate-500 truncate">{TRIGGER_TYPE_LABELS[trigger.type]}</p>
                </div>
                {lastStatus && (
                    <div className={cn('w-2 h-2 rounded-full mt-1.5', STATUS_DOT[lastStatus] || 'bg-slate-300')} />
                )}
            </div>
            <div className="mt-2.5 flex items-center gap-2 text-[11px]">
                <span className={cn(
                    'inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium',
                    connected ? 'bg-emerald-50 text-emerald-700' : 'bg-orange-50 text-orange-700'
                )}>
                    {connected ? <Check className="w-3 h-3" /> : null}
                    {connected ? 'Connecté' : 'À connecter'}
                </span>
                <span className={trigger.enabled ? 'text-slate-400' : 'text-orange-600'}>
                    {trigger.enabled ? 'Actif' : 'Désactivé'}
                </span>
            </div>
            <Handle type="source" position={Position.Right} className="!w-2.5 !h-2.5 !bg-slate-400 !border-0" />
        </div>
    );
});

export default TriggerNode;
