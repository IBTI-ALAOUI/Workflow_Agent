import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { X, Trash2, TestTube, Copy, Check } from 'lucide-react';
import { UpdateTriggerSchema, type CreateTriggerInput } from '@workflow/shared';
import { api, getBaseUrl } from '../../lib/api';
import type { Trigger, Credential } from '@workflow/shared';
import ConfirmDialog from '../ConfirmDialog';
import { useState } from 'react';

interface Props {
    trigger: Trigger;
    workflowId: string;
    onClose: () => void;
    onSaved: () => void;
}

export default function TriggerFormPanel({ trigger, workflowId, onClose, onSaved }: Props) {
    const qc = useQueryClient();
    const [showDelete, setShowDelete] = useState(false);
    const [testResult, setTestResult] = useState<string | null>(null);
    const [copied, setCopied] = useState(false);

    function copyWebhookUrl() {
        const config = trigger.config as any;
        const url = `${getBaseUrl()}/api/webhooks/${trigger.id}${config?.secret ? `?secret=${config.secret}` : ''}`;
        navigator.clipboard.writeText(url).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        });
    }

    const { data: credentials = [] } = useQuery<Credential[]>({
        queryKey: ['credentials'],
        queryFn: () => api.get('/credentials'),
    });

    const { register, handleSubmit, reset, watch, formState: { errors, isSubmitting } } = useForm<CreateTriggerInput>({
        resolver: zodResolver(UpdateTriggerSchema as any),
        defaultValues: {
            name: trigger.name,
            type: trigger.type,
            config: trigger.config as any,
            credential_id: trigger.credential_id || undefined,
            enabled: trigger.enabled,
            poll_interval_seconds: trigger.poll_interval_seconds,
        },
    });

    const type = watch('type');

    const updateMut = useMutation({
        mutationFn: (data: Partial<CreateTriggerInput>) => {
            const nodeData: Record<string, unknown> = {
                name: data.name,
                config: data.config,
                credential_id: data.credential_id ?? null,
                enabled: data.enabled,
                poll_interval_seconds: data.poll_interval_seconds,
            };
            return api.patch(`/workflows/${workflowId}/nodes/${trigger.id}`, nodeData);
        },
        onSuccess: () => { onSaved(); toast.success('Trigger mis à jour'); },
        onError: (e: Error) => toast.error(e.message),
    });

    const deleteMut = useMutation({
        mutationFn: () => api.delete(`/workflows/${workflowId}/nodes/${trigger.id}`),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ['workflow', workflowId] });
            toast.success('Trigger supprimé');
            onClose();
        },
        onError: (e: Error) => toast.error(e.message),
    });

    const testMut = useMutation({
        mutationFn: () => api.post<{ success: boolean; message: string }>(`/workflows/${workflowId}/nodes/${trigger.id}/test`),
        onSuccess: (r) => setTestResult(r.success ? `✓ ${r.message}` : `✗ ${r.message}`),
        onError: (e: Error) => setTestResult(`✗ ${e.message}`),
    });

    return (
        <div className="h-full flex flex-col">
            <div className="p-4 border-b border-slate-100 flex items-center justify-between">
                <h3 className="font-semibold text-slate-900 text-sm">Déclencheur : {trigger.name}</h3>
                <button onClick={onClose} className="btn-ghost btn-sm p-1"><X className="w-4 h-4" /></button>
            </div>

            <div className="flex-1 overflow-y-auto p-4">
                <form onSubmit={handleSubmit((d) => updateMut.mutate(d))} className="space-y-4">
                    <div>
                        <label className="label">Nom</label>
                        <input {...register('name')} className="input" />
                    </div>
                    <div>
                        <label className="label">Credential</label>
                        <select {...register('credential_id', { setValueAs: (v) => v === '' ? null : v })} className="input">
                            <option value="">-- Aucun --</option>
                            {credentials.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </select>
                    </div>
                    {type === 'schedule' && (
                        <div>
                            <label className="label">Expression cron</label>
                            <input {...register('config.cron' as any)} className="input font-mono" defaultValue={(trigger.config as any)?.cron} />
                        </div>
                    )}
                    {type === 'telegram' && (
                        <>
                            <div>
                                <label className="label">Chat autorisé (optionnel)</label>
                                <input {...register('config.allowed_chat_id' as any)} className="input" defaultValue={(trigger.config as any)?.allowed_chat_id} placeholder="123456789" />
                            </div>
                            <div>
                                <label className="label">Filtre mot-clé (optionnel)</label>
                                <input {...register('config.keyword_filter' as any)} className="input" defaultValue={(trigger.config as any)?.keyword_filter} placeholder="/start" />
                            </div>
                        </>
                    )}
                    {type === 'gmail' && (
                        <>
                            <div>
                                <label className="label">Filtre expéditeur (optionnel)</label>
                                <input {...register('config.filter_from' as any)} className="input" defaultValue={(trigger.config as any)?.filter_from} placeholder="noreply@github.com" />
                            </div>
                            <div>
                                <label className="label">Filtre sujet (optionnel)</label>
                                <input {...register('config.filter_subject' as any)} className="input" defaultValue={(trigger.config as any)?.filter_subject} placeholder="[URGENT]" />
                            </div>
                            <div>
                                <label className="label">Intervalle de vérification (s)</label>
                                <input {...register('poll_interval_seconds', { valueAsNumber: true })} type="number" className="input" min={30} />
                            </div>
                        </>
                    )}
                    {type === 'email_imap' && (
                        <>
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="label">Hôte IMAP</label>
                                    <input {...register('config.host' as any)} className="input" defaultValue={(trigger.config as any)?.host} placeholder="imap.gmail.com" />
                                </div>
                                <div>
                                    <label className="label">Port</label>
                                    <input {...register('config.port' as any)} type="number" className="input" defaultValue={(trigger.config as any)?.port ?? 993} />
                                </div>
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="label">SSL</label>
                                    <select {...register('config.ssl' as any)} className="input" defaultValue={String((trigger.config as any)?.ssl ?? true)}>
                                        <option value="true">Oui</option>
                                        <option value="false">Non</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="label">Dossier</label>
                                    <input {...register('config.folder' as any)} className="input" defaultValue={(trigger.config as any)?.folder ?? 'INBOX'} />
                                </div>
                            </div>
                            <div>
                                <label className="label">Filtre expéditeur (optionnel)</label>
                                <input {...register('config.filter_from' as any)} className="input" defaultValue={(trigger.config as any)?.filter_from} placeholder="expediteur@example.com" />
                            </div>
                            <div>
                                <label className="label">Filtre sujet (optionnel)</label>
                                <input {...register('config.filter_subject' as any)} className="input" defaultValue={(trigger.config as any)?.filter_subject} placeholder="mot-clé dans le sujet" />
                            </div>
                            <div className="flex items-center gap-2">
                                <input {...register('config.mark_as_read' as any)} type="checkbox" id={`mark-read-${trigger.id}`} className="rounded" defaultChecked={(trigger.config as any)?.mark_as_read ?? true} />
                                <label htmlFor={`mark-read-${trigger.id}`} className="text-sm text-slate-700">Marquer comme lu</label>
                            </div>
                        </>
                    )}
                    {type !== 'schedule' && type !== 'webhook' && type !== 'gmail' && (
                        <div>
                            <label className="label">Intervalle (secondes)</label>
                            <input {...register('poll_interval_seconds', { valueAsNumber: true })} type="number" className="input" min={10} />
                        </div>
                    )}
                    {type === 'webhook' && (<div className="bg-indigo-50 rounded-lg p-3 space-y-2">
                        <div className="flex items-center justify-between">
                            <p className="text-xs font-medium text-indigo-800">URL complète (avec secret)</p>
                            <button
                                type="button"
                                onClick={copyWebhookUrl}
                                className="flex items-center gap-1 text-xs text-indigo-700 hover:text-indigo-900 transition-colors"
                            >
                                {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                                {copied ? 'Copié !' : 'Copier'}
                            </button>
                        </div>
                        <code className="text-xs text-indigo-950 break-all block bg-indigo-100 rounded p-2 leading-relaxed">
                            {getBaseUrl()}/api/webhooks/{trigger.id}
                            {(trigger.config as any)?.secret ? `?secret=${(trigger.config as any).secret}` : ''}
                        </code>
                    </div>
                    )}
                    <div className="flex items-center gap-2">
                        <input {...register('enabled')} type="checkbox" id={`enabled-${trigger.id}`} className="rounded" />
                        <label htmlFor={`enabled-${trigger.id}`} className="text-sm text-slate-700">Activé</label>
                    </div>
                    <button type="submit" disabled={isSubmitting} className="btn-primary w-full">
                        {isSubmitting ? 'Enregistrement...' : 'Enregistrer'}
                    </button>
                </form>

                {/* Test connection */}
                <div className="mt-4">
                    <button
                        onClick={() => testMut.mutate()}
                        disabled={testMut.isPending}
                        className="btn-secondary w-full"
                    >
                        <TestTube className="w-4 h-4" />
                        {testMut.isPending ? 'Test en cours...' : 'Tester la connexion'}
                    </button>
                    {testResult && (
                        <p className={`text-sm mt-2 p-2 rounded ${testResult.startsWith('✓') ? 'bg-emerald-50 text-emerald-700' : 'bg-orange-50 text-orange-800'}`}>
                            {testResult}
                        </p>
                    )}
                </div>
            </div>

            <div className="p-4 border-t border-slate-100">
                <button onClick={() => setShowDelete(true)} className="btn-danger w-full btn-sm">
                    <Trash2 className="w-3.5 h-3.5" /> Supprimer ce trigger
                </button>
            </div>

            {showDelete && (
                <ConfirmDialog
                    title="Supprimer le trigger"
                    message={`Supprimer « ${trigger.name} » ?`}
                    confirmLabel="Supprimer"
                    variant="danger"
                    onConfirm={() => deleteMut.mutate()}
                    onCancel={() => setShowDelete(false)}
                />
            )}
        </div>
    );
}
