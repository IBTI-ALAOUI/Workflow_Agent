import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { X, Trash2, TestTube } from 'lucide-react';
import { UpdateAgentSchema, type CreateAgentInput } from '@workflow/shared';
import { api } from '../../lib/api';
import { EMAIL_REPORT_INSTRUCTIONS, DEFAULT_SHEETS_COLUMNS } from '../../lib/emailReport';
import type { Agent, Credential } from '@workflow/shared';
import ConfirmDialog from '../ConfirmDialog';
import SheetsFields from './SheetsFields';

interface Props {
    agent: Agent;
    workflowId: string;
    onClose: () => void;
    onSaved: () => void;
}

export default function AgentFormPanel({ agent, workflowId, onClose, onSaved }: Props) {
    const qc = useQueryClient();
    const [showDelete, setShowDelete] = useState(false);
    const [testResult, setTestResult] = useState<string | null>(null);
    const [testInput, setTestInput] = useState('{"text": "Test message"}');

    const { data: credentials = [] } = useQuery<Credential[]>({
        queryKey: ['credentials'],
        queryFn: () => api.get('/credentials'),
    });

    const { register, handleSubmit, watch, setValue, formState: { errors, isSubmitting } } = useForm<CreateAgentInput>({
        resolver: zodResolver(UpdateAgentSchema as any),
        defaultValues: {
            name: agent.name,
            type: agent.type,
            config: agent.config as any,
            instructions: agent.instructions || '',
            credential_id: agent.credential_id || undefined,
            input_template: agent.input_template || '',
            schema_output: (agent.schema_output ? JSON.stringify(agent.schema_output, null, 2) : '') as any,
            timeout_seconds: agent.timeout_seconds,
            max_retries: agent.max_retries,
            enabled: agent.enabled,
        },
    });

    const type = watch('type');
    const credentialId = watch('credential_id');
    const spreadsheetId = watch('config.spreadsheet_id' as any) as string | undefined;

    const updateMut = useMutation({
        mutationFn: (data: Partial<CreateAgentInput>) => {
            const rawSchema = data.schema_output as string | undefined;
            let parsedSchema: Record<string, unknown> | null = null;
            if (rawSchema && typeof rawSchema === 'string' && rawSchema.trim()) {
                try { parsedSchema = JSON.parse(rawSchema); } catch {
                    toast.error('Schéma de sortie JSON invalide');
                    return Promise.reject(new Error('Schéma JSON invalide'));
                }
            }
            const nodeData: Record<string, unknown> = {
                name: data.name,
                config: data.config,
                credential_id: data.credential_id ?? null,
                schema_output: parsedSchema,
                enabled: data.enabled,
            };
            return api.patch(`/workflows/${workflowId}/nodes/${agent.id}`, nodeData);
        },
        onSuccess: () => { onSaved(); toast.success('Agent mis à jour'); },
        onError: (e: Error) => toast.error(e.message),
    });

    const deleteMut = useMutation({
        mutationFn: () => api.delete(`/workflows/${workflowId}/nodes/${agent.id}`),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ['workflow', workflowId] });
            toast.success('Agent supprimé');
            onClose();
        },
        onError: (e: Error) => toast.error(e.message),
    });

    const testMut = useMutation({
        mutationFn: () => {
            let parsed: Record<string, unknown>;
            try { parsed = JSON.parse(testInput); } catch { parsed = { text: testInput }; }
            return api.post<{ success: boolean; output: unknown; message: string }>(`/workflows/${workflowId}/nodes/${agent.id}/test`, { input: parsed });
        },
        onSuccess: (r) => setTestResult(r.success ? JSON.stringify(r.output ?? r, null, 2) : `Erreur : ${r.message}`),
        onError: (e: Error) => setTestResult(`Erreur : ${e.message}`),
    });

    return (
        <div className="h-full flex flex-col">
            <div className="p-4 border-b border-slate-100 flex items-center justify-between">
                <h3 className="font-semibold text-slate-900 text-sm">Bloc : {agent.name}</h3>
                <button onClick={onClose} className="btn-ghost btn-sm p-1"><X className="w-4 h-4" /></button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4">
                <form onSubmit={handleSubmit((d) => updateMut.mutate(d))} className="space-y-4">
                    <div>
                        <label className="label">Nom</label>
                        <input {...register('name')} className="input" />
                    </div>
                    {type !== 'sheets_append' && (
                        <div>
                            <label className="label">Credential</label>
                            <select {...register('credential_id', { setValueAs: (v) => v === '' ? null : v })} className="input">
                                <option value="">-- Aucun --</option>
                                {credentials.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                            </select>
                        </div>
                    )}

                    {type === 'llm' && (
                        <>
                            <div>
                                <label className="label">Fournisseur</label>
                                <select {...register('config.provider' as any)} className="input">
                                    <option value="groq">Groq</option>
                                    <option value="gemini">Google Gemini</option>
                                    <option value="ollama">Ollama</option>
                                </select>
                            </div>
                            <div>
                                <label className="label">Modèle</label>
                                <input {...register('config.model' as any)} className="input" placeholder="mixtral-8x7b-32768" />
                            </div>
                            <div>
                                <label className="label">Instructions</label>
                                <textarea {...register('instructions')} className="input resize-none" rows={5} placeholder="Tu es un assistant utile..." />
                                <button
                                    type="button"
                                    className="mt-1 text-xs text-indigo-600 hover:underline"
                                    onClick={() => setValue('instructions' as any, EMAIL_REPORT_INSTRUCTIONS)}
                                >
                                    Utiliser le prompt rapport email (Gmail → Sheets)
                                </button>
                            </div>
                        </>
                    )}

                    {type === 'http_request' && (
                        <>
                            <div>
                                <label className="label">URL</label>
                                <input {...register('config.url' as any)} className="input" />
                            </div>
                            <div>
                                <label className="label">Méthode</label>
                                <select {...register('config.method' as any)} className="input">
                                    {['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map(m => <option key={m}>{m}</option>)}
                                </select>
                            </div>
                            <div>
                                <label className="label">Corps (template JSON)</label>
                                <textarea {...register('config.body_template' as any)} className="input font-mono resize-none" rows={3} placeholder='{"message": "{{text}}"}' />
                            </div>
                        </>
                    )}

                    {type === 'send_telegram' && (
                        <>
                            <div>
                                <label className="label">Chat ID</label>
                                <input {...register('config.chat_id' as any)} className="input" />
                            </div>
                            <div>
                                <label className="label">Message</label>
                                <textarea {...register('config.message_template' as any)} className="input resize-none" rows={3} />
                            </div>
                        </>
                    )}

                    {type === 'send_email' && (
                        <>
                            <div>
                                <label className="label">Destinataire</label>
                                <input {...register('config.to' as any)} className="input" />
                            </div>
                            <div>
                                <label className="label">Sujet</label>
                                <input {...register('config.subject_template' as any)} className="input" />
                            </div>
                            <div>
                                <label className="label">Corps</label>
                                <textarea {...register('config.body_template' as any)} className="input resize-none" rows={3} />
                            </div>
                        </>
                    )}

                    {type === 'condition' && (
                        <>
                            <div>
                                <label className="label">Expression</label>
                                <input {...register('config.expression' as any)} className="input font-mono" placeholder='{{text}} contains "urgent"' />
                            </div>
                            <div>
                                <label className="label">Libellé branche vraie</label>
                                <input {...register('config.true_label' as any)} className="input" placeholder="Vrai" />
                            </div>
                            <div>
                                <label className="label">Libellé branche fausse</label>
                                <input {...register('config.false_label' as any)} className="input" placeholder="Faux" />
                            </div>
                        </>
                    )}

                    {type === 'transform' && (
                        <>
                            <div className="bg-violet-50 rounded-lg p-3 text-xs text-violet-700 space-y-1">
                                <p className="font-medium mb-1">Opérations : <code>extract</code>, <code>set</code>, <code>rename</code>, <code>delete</code>, <code>pick</code>, <code>template</code>, <code>uppercase</code>, <code>lowercase</code>, <code>trim</code></p>
                                <p>Ex: <code>{`[{"op":"pick","fields":["text","from"]},{"op":"set","field":"ok","value":"true"}]`}</code></p>
                            </div>
                            <div>
                                <label className="label">Opérations (JSON array)</label>
                                <textarea
                                    {...register('config.operations' as any, {
                                        setValueAs: (v) => {
                                            try { return typeof v === 'string' ? JSON.parse(v) : v; }
                                            catch { return v; }
                                        }
                                    })}
                                    className="input font-mono resize-none"
                                    rows={6}
                                    defaultValue={JSON.stringify((agent.config as any)?.operations || [], null, 2)}
                                    placeholder={`[\n  { "op": "pick", "fields": ["text"] }\n]`}
                                />
                            </div>
                        </>
                    )}

                    {type === 'sheets_append' && (
                        <SheetsFields
                            credentials={credentials}
                            register={register}
                            setValue={setValue}
                            credentialId={credentialId}
                            spreadsheetId={spreadsheetId}
                            defaultColumns={Array.isArray((agent.config as any)?.columns) ? (agent.config as any).columns.join(', ') : DEFAULT_SHEETS_COLUMNS.join(', ')}
                        />
                    )}

                    {type === 'set_data' && (
                        <>
                            <div className="bg-cyan-50 rounded-lg p-3 text-xs text-cyan-700">
                                <p className="font-medium mb-1">Injectez des paires clé/valeur dans les données.</p>
                                <p>Utilisez <code>{'{{champ}}'}</code> pour référencer les données précédentes.</p>
                            </div>
                            <div>
                                <label className="label">Données (JSON objet)</label>
                                <textarea
                                    {...register('config.data' as any, {
                                        setValueAs: (v) => {
                                            try { return typeof v === 'string' ? JSON.parse(v) : v; }
                                            catch { return v; }
                                        }
                                    })}
                                    className="input font-mono resize-none"
                                    rows={6}
                                    defaultValue={JSON.stringify((agent.config as any)?.data || {}, null, 2)}
                                    placeholder={'{\n  "statut": "traite",\n  "message": "Email de {{from}} recu"\n}'}
                                />
                            </div>
                        </>
                    )}

                    {type === 'ml_prediction' && (
                        <>
                            <div className="bg-rose-50 rounded-lg p-3 text-xs text-rose-700">
                                <p className="font-medium mb-1">Service ML — Prédiction (cancer du sein Wisconsin)</p>
                                <p>Attend exactement 30 caractéristiques numériques. Retourne : prediction, label, probability.</p>
                            </div>
                            <div>
                                <label className="label">URL du service ML</label>
                                <input
                                    {...register('config.ml_url' as any)}
                                    className="input"
                                    defaultValue={(agent.config as any)?.ml_url || ''}
                                    placeholder="http://localhost:8001"
                                />
                                <p className="text-xs text-slate-400 mt-0.5">Laisser vide pour utiliser ML_SERVICE_URL</p>
                            </div>
                            <div>
                                <label className="label">Caractéristiques (JSON array de 30 nombres, optionnel)</label>
                                <textarea
                                    {...register('config.features' as any, {
                                        setValueAs: (v) => {
                                            if (!v || v === '') return undefined;
                                            try { return typeof v === 'string' ? JSON.parse(v) : v; }
                                            catch { return v; }
                                        }
                                    })}
                                    className="input font-mono resize-none"
                                    rows={3}
                                    defaultValue={Array.isArray((agent.config as any)?.features) ? JSON.stringify((agent.config as any).features) : ''}
                                    placeholder="[17.99, 10.38, ...] — laisser vide pour utiliser input.features"
                                />
                            </div>
                        </>
                    )}

                    <div>
                        <label className="label">Modèle d'entrée (JSON, optionnel)</label>
                        <input {...register('input_template')} className="input font-mono text-xs" placeholder='{"text": "{{text}}"}' />
                        <p className="text-xs text-slate-400 mt-0.5">Filtrer les données de l'étape précédente</p>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label className="label">Délai max (s)</label>
                            <input {...register('timeout_seconds', { valueAsNumber: true })} type="number" className="input" min={1} max={300} />
                        </div>
                        <div>
                            <label className="label">Max tentatives</label>
                            <input {...register('max_retries', { valueAsNumber: true })} type="number" className="input" min={0} max={10} />
                        </div>
                    </div>

                    <div className="flex items-center gap-2">
                        <input {...register('enabled')} type="checkbox" id={`ena-${agent.id}`} className="rounded" />
                        <label htmlFor={`ena-${agent.id}`} className="text-sm text-slate-700">Activé</label>
                    </div>

                    <button type="submit" disabled={isSubmitting} className="btn-primary w-full">
                        {isSubmitting ? 'Enregistrement...' : 'Enregistrer'}
                    </button>
                </form>

                {/* Test agent */}
                <div className="border-t border-slate-100 pt-4">
                    <label className="label">Tester l'agent</label>
                    <textarea
                        value={testInput}
                        onChange={e => setTestInput(e.target.value)}
                        className="input font-mono text-xs resize-none mb-2"
                        rows={2}
                        placeholder='{"text": "mon message"}'
                    />
                    <button onClick={() => testMut.mutate()} disabled={testMut.isPending} className="btn-secondary w-full">
                        <TestTube className="w-4 h-4" />
                        {testMut.isPending ? 'Exécution...' : 'Tester'}
                    </button>
                    {testResult && (
                        <pre className="bg-slate-50 rounded p-3 text-xs text-slate-700 mt-2 overflow-auto max-h-40">
                            {testResult}
                        </pre>
                    )}
                </div>
            </div>

            <div className="p-4 border-t border-slate-100">
                <button onClick={() => setShowDelete(true)} className="btn-danger w-full btn-sm">
                    <Trash2 className="w-3.5 h-3.5" /> Supprimer cet agent
                </button>
            </div>

            {showDelete && (
                <ConfirmDialog
                    title="Supprimer l'agent"
                    message={`Supprimer « ${agent.name} » ?`}
                    confirmLabel="Supprimer"
                    variant="danger"
                    onConfirm={() => deleteMut.mutate()}
                    onCancel={() => setShowDelete(false)}
                />
            )}
        </div>
    );
}
