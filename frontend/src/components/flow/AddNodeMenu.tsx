import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { toast } from 'sonner';
import {
    X, Globe, MessageCircle, Mail, Clock,
    Brain, GitBranch, ArrowLeft, Shuffle, Table2, Database, FlaskConical,
} from 'lucide-react';
import { CreateTriggerSchema, CreateAgentSchema, type CreateTriggerInput, type CreateAgentInput } from '@workflow/shared';
import { api } from '../../lib/api';
import { EMAIL_REPORT_INSTRUCTIONS, DEFAULT_SHEETS_COLUMNS } from '../../lib/emailReport';
import type { Credential } from '@workflow/shared';

interface Props {
    workflowId: string;
    onClose: () => void;
    onCreated: () => void;
    existingNodeCount?: number;
}

type Step = 'catalogue' | 'form';

const TRIGGER_CATALOGUE = [
    {
        value: 'webhook',
        label: 'Webhook',
        description: "Déclenche le workflow via une requête HTTP POST",
        icon: Globe,
        color: 'bg-blue-50 border-blue-200 text-blue-700',
        iconBg: 'bg-blue-100',
        badge: 'Recommandé',
        badgeColor: 'bg-blue-100 text-blue-700',
    },
    {
        value: 'schedule',
        label: 'Planification',
        description: 'Lance le workflow selon une expression cron',
        icon: Clock,
        color: 'bg-indigo-50 border-indigo-200 text-indigo-700',
        iconBg: 'bg-indigo-100',
        badge: undefined as string | undefined,
        badgeColor: undefined as string | undefined,
    },
    {
        value: 'telegram',
        label: 'Telegram',
        description: "Se déclenche sur réception d'un message Telegram",
        icon: MessageCircle,
        color: 'bg-sky-50 border-sky-200 text-sky-700',
        iconBg: 'bg-sky-100',
        badge: undefined as string | undefined,
        badgeColor: undefined as string | undefined,
    },
    {
        value: 'email_imap',
        label: 'Email IMAP',
        description: 'Surveille une boîte mail et déclenche sur nouveau message',
        icon: Mail,
        color: 'bg-teal-50 border-teal-200 text-teal-700',
        iconBg: 'bg-teal-100',
        badge: undefined as string | undefined,
        badgeColor: undefined as string | undefined,
    },
    {
        value: 'gmail',
        label: 'Gmail',
        description: "Surveille une boîte Gmail via l'API Google (OAuth2)",
        icon: Mail,
        color: 'bg-red-50 border-red-200 text-red-700',
        iconBg: 'bg-red-100',
        badge: 'OAuth Google',
        badgeColor: 'bg-red-100 text-red-700',
    },
];

const AGENT_CATALOGUE = [
    {
        value: 'http_request',
        label: 'Requête HTTP',
        description: "Appelle n'importe quelle API REST externe",
        icon: Globe,
        color: 'bg-orange-50 border-orange-200 text-orange-700',
        iconBg: 'bg-orange-100',
        badge: 'Sans clé API',
        badgeColor: 'bg-green-100 text-green-700',
    },
    {
        value: 'condition',
        label: 'Condition',
        description: 'Branche le flux selon une expression (vrai/faux)',
        icon: GitBranch,
        color: 'bg-amber-50 border-amber-200 text-amber-700',
        iconBg: 'bg-amber-100',
        badge: 'Sans clé API',
        badgeColor: 'bg-green-100 text-green-700',
    },
    {
        value: 'transform',
        label: 'Transformer',
        description: 'Restructure les données : extract, rename, pick...',
        icon: Shuffle,
        color: 'bg-violet-50 border-violet-200 text-violet-700',
        iconBg: 'bg-violet-100',
        badge: 'Sans clé API',
        badgeColor: 'bg-green-100 text-green-700',
    },
    {
        value: 'sheets_append',
        label: 'Google Sheets',
        description: 'Ajoute une ligne dans une feuille Google Sheets',
        icon: Table2,
        color: 'bg-green-50 border-green-200 text-green-700',
        iconBg: 'bg-green-100',
        badge: 'OAuth Google',
        badgeColor: 'bg-green-100 text-green-700',
    },
    {
        value: 'llm',
        label: 'LLM (IA)',
        description: 'Génère du texte avec Groq, Gemini ou Ollama',
        icon: Brain,
        color: 'bg-purple-50 border-purple-200 text-purple-700',
        iconBg: 'bg-purple-100',
        badge: undefined as string | undefined,
        badgeColor: undefined as string | undefined,
    },
    {
        value: 'send_telegram',
        label: 'Envoyer Telegram',
        description: 'Envoie un message à un chat Telegram',
        icon: MessageCircle,
        color: 'bg-sky-50 border-sky-200 text-sky-700',
        iconBg: 'bg-sky-100',
        badge: undefined as string | undefined,
        badgeColor: undefined as string | undefined,
    },
    {
        value: 'send_email',
        label: 'Envoyer Email',
        description: 'Envoie un email via SMTP',
        icon: Mail,
        color: 'bg-green-50 border-green-200 text-green-700',
        iconBg: 'bg-green-100',
        badge: undefined as string | undefined,
        badgeColor: undefined as string | undefined,
    },
    {
        value: 'set_data',
        label: 'Définir des données',
        description: 'Injecte des valeurs statiques ou templates dans les données',
        icon: Database,
        color: 'bg-cyan-50 border-cyan-200 text-cyan-700',
        iconBg: 'bg-cyan-100',
        badge: 'Sans clé API',
        badgeColor: 'bg-green-100 text-green-700',
    },
    {
        value: 'ml_prediction',
        label: 'Prédiction ML',
        description: 'Appelle le service ML pour une prédiction (cancer du sein)',
        icon: FlaskConical,
        color: 'bg-rose-50 border-rose-200 text-rose-700',
        iconBg: 'bg-rose-100',
        badge: 'Service ML',
        badgeColor: 'bg-rose-100 text-rose-700',
    },
];

export default function AddNodeMenu({ workflowId, onClose, onCreated, existingNodeCount = 0 }: Props) {
    const [step, setStep] = useState<Step>('catalogue');
    const [kind, setKind] = useState<'trigger' | 'agent' | null>(null);
    const [selectedType, setSelectedType] = useState<string | null>(null);

    const { data: credentials = [] } = useQuery<Credential[]>({
        queryKey: ['credentials'],
        queryFn: () => api.get('/credentials'),
    });

    function selectType(k: 'trigger' | 'agent', type: string) {
        setKind(k);
        setSelectedType(type);
        setStep('form');
    }

    function goBack() {
        setStep('catalogue');
        setKind(null);
        setSelectedType(null);
    }

    const posX = kind === 'trigger' ? 100 : 400 + (existingNodeCount % 3) * 220;
    const posY = 100 + Math.floor(existingNodeCount / 3) * 150;

    return (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
            <div className="card w-full max-w-2xl shadow-xl max-h-[90vh] overflow-y-auto">
                <div className="flex items-center justify-between p-5 border-b border-gray-100">
                    <div className="flex items-center gap-3">
                        {step === 'form' && (
                            <button onClick={goBack} className="btn-ghost btn-sm p-1">
                                <ArrowLeft className="w-4 h-4" />
                            </button>
                        )}
                        <h2 className="font-semibold text-gray-900">
                            {step === 'catalogue'
                                ? 'Ajouter un noeud'
                                : 'Configurer — ' + ([...TRIGGER_CATALOGUE, ...AGENT_CATALOGUE].find(i => i.value === selectedType)?.label ?? '')}
                        </h2>
                    </div>
                    <button onClick={onClose} className="btn-ghost btn-sm p-1"><X className="w-4 h-4" /></button>
                </div>

                <div className="p-5">
                    {step === 'catalogue' ? (
                        <Catalogue onSelect={selectType} />
                    ) : kind === 'trigger' && selectedType ? (
                        <TriggerForm
                            workflowId={workflowId}
                            type={selectedType}
                            credentials={credentials}
                            posX={posX}
                            posY={posY}
                            onClose={onClose}
                            onCreated={onCreated}
                        />
                    ) : kind === 'agent' && selectedType ? (
                        <AgentForm
                            workflowId={workflowId}
                            type={selectedType}
                            credentials={credentials}
                            posX={posX}
                            posY={posY}
                            onClose={onClose}
                            onCreated={onCreated}
                        />
                    ) : null}
                </div>
            </div>
        </div>
    );
}

function Catalogue({ onSelect }: { onSelect: (kind: 'trigger' | 'agent', type: string) => void }) {
    return (
        <div className="space-y-6">
            <div>
                <div className="flex items-center gap-2 mb-3">
                    <div className="w-2 h-2 rounded-full bg-blue-500" />
                    <h3 className="text-sm font-semibold text-gray-700 uppercase tracking-wide">Declencheurs</h3>
                    <span className="text-xs text-gray-400">— demarrent le workflow</span>
                </div>
                <div className="grid grid-cols-2 gap-3">
                    {TRIGGER_CATALOGUE.map(item => {
                        const Icon = item.icon;
                        return (
                            <button
                                key={item.value}
                                onClick={() => onSelect('trigger', item.value)}
                                className={'text-left p-4 rounded-xl border-2 hover:shadow-md transition-all ' + item.color}
                            >
                                <div className="flex items-start gap-3">
                                    <div className={'w-9 h-9 rounded-lg ' + item.iconBg + ' flex items-center justify-center flex-shrink-0'}>
                                        <Icon className="w-5 h-5" />
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <div className="flex items-center gap-2 mb-0.5">
                                            <span className="font-semibold text-sm">{item.label}</span>
                                            {item.badge && item.badgeColor && (
                                                <span className={'text-[10px] px-1.5 py-0.5 rounded-full font-medium ' + item.badgeColor}>
                                                    {item.badge}
                                                </span>
                                            )}
                                        </div>
                                        <p className="text-xs opacity-75 leading-relaxed">{item.description}</p>
                                    </div>
                                </div>
                            </button>
                        );
                    })}
                </div>
            </div>

            <div>
                <div className="flex items-center gap-2 mb-3">
                    <div className="w-2 h-2 rounded-full bg-purple-500" />
                    <h3 className="text-sm font-semibold text-gray-700 uppercase tracking-wide">Agents et actions</h3>
                    <span className="text-xs text-gray-400">— IA, logique, Sheets, HTTP...</span>
                </div>
                <div className="grid grid-cols-2 gap-3">
                    {AGENT_CATALOGUE.map(item => {
                        const Icon = item.icon;
                        return (
                            <button
                                key={item.value}
                                onClick={() => onSelect('agent', item.value)}
                                className={'text-left p-4 rounded-xl border-2 hover:shadow-md transition-all ' + item.color}
                            >
                                <div className="flex items-start gap-3">
                                    <div className={'w-9 h-9 rounded-lg ' + item.iconBg + ' flex items-center justify-center flex-shrink-0'}>
                                        <Icon className="w-5 h-5" />
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <div className="flex items-center gap-2 mb-0.5">
                                            <span className="font-semibold text-sm">{item.label}</span>
                                            {item.badge && item.badgeColor && (
                                                <span className={'text-[10px] px-1.5 py-0.5 rounded-full font-medium ' + item.badgeColor}>
                                                    {item.badge}
                                                </span>
                                            )}
                                        </div>
                                        <p className="text-xs opacity-75 leading-relaxed">{item.description}</p>
                                    </div>
                                </div>
                            </button>
                        );
                    })}
                </div>
            </div>
        </div>
    );
}

function TriggerForm({ workflowId, type, credentials, posX, posY, onClose, onCreated }: {
    workflowId: string; type: string; credentials: Credential[];
    posX: number; posY: number; onClose: () => void; onCreated: () => void;
}) {
    const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<CreateTriggerInput>({
        resolver: zodResolver(CreateTriggerSchema),
        defaultValues: {
            type: type as any,
            enabled: true,
            poll_interval_seconds: type === 'gmail' ? 120 : 60,
            config: {},
            position_x: posX,
            position_y: posY,
        },
    });

    async function onSubmit(data: CreateTriggerInput) {
        try {
            // Backend Python uses unified /nodes endpoint
            const nodeData = {
                name: data.name,
                node_type: data.type,
                config: data.config || {},
                credential_id: data.credential_id || null,
                is_trigger: true,
                enabled: data.enabled,
                poll_interval_seconds: data.poll_interval_seconds || 60,
                position_x: posX,
                position_y: posY,
            };
            await api.post('/workflows/' + workflowId + '/nodes', nodeData);
            toast.success('Trigger cree');
            onCreated();
        } catch (e: any) { toast.error(e.message); }
    }

    const googleCreds = credentials.filter(c => c.type === 'google_oauth');
    const telegramCreds = credentials.filter(c => c.type === 'telegram');
    const imapCreds = credentials.filter(c => c.type === 'imap');

    return (
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <input type="hidden" {...register('type')} value={type} />
            <input type="hidden" {...register('position_x', { valueAsNumber: true })} value={posX} />
            <input type="hidden" {...register('position_y', { valueAsNumber: true })} value={posY} />

            <div>
                <label className="label">Nom *</label>
                <input {...register('name')} className="input" placeholder="Mon trigger" autoFocus />
                {errors.name && <p className="text-red-500 text-xs mt-1">{errors.name.message}</p>}
            </div>

            {type === 'webhook' && (
                <div className="bg-blue-50 rounded-lg p-3 text-sm text-blue-700">
                    L'URL et le secret du webhook seront generes automatiquement apres creation.
                </div>
            )}

            {type === 'gmail' && (
                <div className="space-y-4">
                    <div>
                        <label className="label">Connexion Google *</label>
                        <select {...register('credential_id', { setValueAs: (v) => v === '' ? null : v })} className="input">
                            <option value="">-- Selectionner un compte Google --</option>
                            {googleCreds.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </select>
                        {googleCreds.length === 0 && (
                            <p className="text-xs text-amber-600 mt-1">
                                Aucun compte Google connecte — allez dans Credentials et cliquez "Connecter avec Google".
                            </p>
                        )}
                    </div>
                    <div>
                        <label className="label">Filtre expediteur (optionnel)</label>
                        <input {...register('config.filter_from' as any)} className="input" placeholder="noreply@github.com" />
                    </div>
                    <div>
                        <label className="label">Filtre sujet (optionnel)</label>
                        <input {...register('config.filter_subject' as any)} className="input" placeholder="[URGENT]" />
                    </div>
                    <div>
                        <label className="label">Intervalle de verification (secondes, min 30)</label>
                        <input {...register('poll_interval_seconds', { valueAsNumber: true })} type="number" className="input" min={30} />
                    </div>
                    <div className="bg-red-50 rounded-lg p-3 text-xs text-red-700">
                        Seuls les nouveaux emails apres activation du workflow sont traites.
                    </div>
                </div>
            )}

            {type === 'schedule' && (
                <div>
                    <label className="label">Expression cron *</label>
                    <input {...register('config.cron' as any)} className="input font-mono" placeholder="0 9 * * 1-5" />
                    <p className="text-xs text-gray-400 mt-1">Ex : 0 9 * * 1-5 = chaque jour ouvre a 9h</p>
                </div>
            )}

            {type === 'telegram' && (
                <div className="space-y-4">
                    <div>
                        <label className="label">Credential Telegram *</label>
                        <select {...register('credential_id', { setValueAs: (v) => v === '' ? null : v })} className="input">
                            <option value="">-- Selectionner --</option>
                            {telegramCreds.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </select>
                    </div>
                    <div>
                        <label className="label">Chat ID autorise (optionnel)</label>
                        <input {...register('config.allowed_chat_id' as any)} className="input" placeholder="123456789" />
                    </div>
                    <div>
                        <label className="label">Filtre mot-cle (optionnel)</label>
                        <input {...register('config.keyword_filter' as any)} className="input" placeholder="/start" />
                    </div>
                    <div>
                        <label className="label">Intervalle (secondes)</label>
                        <input {...register('poll_interval_seconds', { valueAsNumber: true })} type="number" className="input" min={10} />
                    </div>
                </div>
            )}

            {type === 'email_imap' && (
                <div className="space-y-4">
                    <div>
                        <label className="label">Credential IMAP *</label>
                        <select {...register('credential_id', { setValueAs: (v) => v === '' ? null : v })} className="input">
                            <option value="">-- Selectionner --</option>
                            {imapCreds.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </select>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label className="label">Hote IMAP *</label>
                            <input {...register('config.host' as any)} className="input" placeholder="imap.gmail.com" />
                        </div>
                        <div>
                            <label className="label">Port *</label>
                            <input {...register('config.port' as any)} type="number" className="input" placeholder="993" />
                        </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label className="label">SSL</label>
                            <select {...register('config.ssl' as any)} className="input">
                                <option value="true">Oui</option>
                                <option value="false">Non</option>
                            </select>
                        </div>
                        <div>
                            <label className="label">Dossier</label>
                            <input {...register('config.folder' as any)} className="input" placeholder="INBOX" />
                        </div>
                    </div>
                    <div>
                        <label className="label">Intervalle (secondes)</label>
                        <input {...register('poll_interval_seconds', { valueAsNumber: true })} type="number" className="input" min={10} />
                    </div>
                </div>
            )}

            <div className="flex items-center gap-2">
                <input {...register('enabled')} type="checkbox" id="enabled-t" className="rounded" defaultChecked />
                <label htmlFor="enabled-t" className="text-sm text-gray-700">Activer immediatement</label>
            </div>

            <div className="flex gap-3 justify-end pt-2">
                <button type="button" onClick={onClose} className="btn-secondary">Annuler</button>
                <button type="submit" disabled={isSubmitting} className="btn-primary">
                    {isSubmitting ? 'Creation...' : 'Creer le trigger'}
                </button>
            </div>
        </form>
    );
}

function AgentForm({ workflowId, type, credentials, posX, posY, onClose, onCreated }: {
    workflowId: string; type: string; credentials: Credential[];
    posX: number; posY: number; onClose: () => void; onCreated: () => void;
}) {
    const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<CreateAgentInput>({
        resolver: zodResolver(CreateAgentSchema),
        defaultValues: {
            type: type as any,
            enabled: true,
            timeout_seconds: 30,
            max_retries: 2,
            config: type === 'sheets_append'
                ? { sheet_name: 'Sheet1', columns: DEFAULT_SHEETS_COLUMNS }
                : type === 'llm'
                    ? { provider: 'groq', model: 'llama-3.1-8b-instant' }
                    : {},
            instructions: type === 'llm'
                ? EMAIL_REPORT_INSTRUCTIONS
                : undefined,
            position_x: posX,
            position_y: posY,
        },
    });

    async function onSubmit(data: CreateAgentInput) {
        try {
            // Backend Python uses unified /nodes endpoint
            const nodeData = {
                name: data.name,
                node_type: data.type,
                config: data.config || {},
                credential_id: data.credential_id || null,
                is_trigger: false,
                enabled: data.enabled,
                position_x: posX,
                position_y: posY,
            };
            await api.post('/workflows/' + workflowId + '/nodes', nodeData);
            toast.success('Agent cree');
            onCreated();
        } catch (e: any) { toast.error(e.message); }
    }

    const googleCreds = credentials.filter(c => c.type === 'google_oauth');
    const telegramCreds = credentials.filter(c => c.type === 'telegram');
    const smtpCreds = credentials.filter(c => c.type === 'smtp');
    const llmCreds = credentials.filter(c => c.type === 'llm');

    return (
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <input type="hidden" {...register('type')} value={type} />
            <input type="hidden" {...register('position_x', { valueAsNumber: true })} value={posX} />
            <input type="hidden" {...register('position_y', { valueAsNumber: true })} value={posY} />

            <div>
                <label className="label">Nom *</label>
                <input {...register('name')} className="input" placeholder="Mon agent" autoFocus />
                {errors.name && <p className="text-red-500 text-xs mt-1">{errors.name.message}</p>}
            </div>

            {type === 'http_request' && (
                <div className="space-y-4">
                    <div>
                        <label className="label">URL *</label>
                        <input {...register('config.url' as any)} className="input" placeholder="https://api.example.com/endpoint" />
                    </div>
                    <div>
                        <label className="label">Methode</label>
                        <select {...register('config.method' as any)} className="input">
                            {['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map(m => <option key={m}>{m}</option>)}
                        </select>
                    </div>
                    <div>
                        <label className="label">Corps (template JSON, optionnel)</label>
                        <textarea {...register('config.body_template' as any)} className="input font-mono resize-none" rows={3}
                            placeholder='{"message": "..."}' />
                        <p className="text-xs text-gray-400 mt-0.5">Utilise les variables du step precedent avec la syntaxe double-accolades</p>
                    </div>
                </div>
            )}

            {type === 'condition' && (
                <div className="space-y-4">
                    <div>
                        <label className="label">Expression *</label>
                        <input {...register('config.expression' as any)} className="input font-mono" placeholder='texte contains "urgent"' />
                        <p className="text-xs text-gray-400 mt-1">
                            Operateurs : contains, startsWith, ===, !==, &gt;, &lt;
                        </p>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label className="label">Libelle branche vraie</label>
                            <input {...register('config.true_label' as any)} className="input" defaultValue="Vrai" />
                        </div>
                        <div>
                            <label className="label">Libelle branche fausse</label>
                            <input {...register('config.false_label' as any)} className="input" defaultValue="Faux" />
                        </div>
                    </div>
                </div>
            )}

            {type === 'transform' && (
                <div className="space-y-4">
                    <div className="bg-violet-50 rounded-lg p-3 text-xs text-violet-700">
                        <p className="font-medium mb-1">Operations disponibles :</p>
                        <p>extract, set, rename, delete, pick, template, uppercase, lowercase, trim</p>
                    </div>
                    <div>
                        <label className="label">Operations (JSON array) *</label>
                        <textarea
                            {...register('config.operations' as any, {
                                setValueAs: (v) => {
                                    try { return typeof v === 'string' ? JSON.parse(v) : v; }
                                    catch { return v; }
                                },
                            })}
                            className="input font-mono resize-none"
                            rows={5}
                            placeholder='[{"op":"pick","fields":["text","from"]}]'
                        />
                    </div>
                </div>
            )}

            {type === 'sheets_append' && (
                <div className="space-y-4">
                    <div>
                        <label className="label">Connexion Google *</label>
                        <select {...register('credential_id', { setValueAs: (v) => v === '' ? null : v })} className="input">
                            <option value="">-- Selectionner un compte Google --</option>
                            {googleCreds.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </select>
                        {googleCreds.length === 0 && (
                            <p className="text-xs text-amber-600 mt-1">Connectez un compte Google dans la section Credentials.</p>
                        )}
                    </div>
                    <div>
                        <label className="label">ID du classeur Google Sheets *</label>
                        <input {...register('config.spreadsheet_id' as any)} className="input font-mono text-sm"
                            placeholder="1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgVE2upms" />
                        <p className="text-xs text-gray-400 mt-0.5">
                            Trouvez l'ID dans l'URL : docs.google.com/spreadsheets/d/ID/edit
                        </p>
                    </div>
                    <div>
                        <label className="label">Nom de la feuille</label>
                        <input {...register('config.sheet_name' as any)} className="input" defaultValue="Sheet1" />
                    </div>
                    <div>
                        <label className="label">Colonnes a ecrire (separees par des virgules) *</label>
                        <input
                            {...register('config.columns' as any, {
                                setValueAs: (v: string) =>
                                    typeof v === 'string'
                                        ? v.split(',').map((s: string) => s.trim()).filter(Boolean)
                                        : v,
                            })}
                            className="input"
                            defaultValue="from, subject, date, body, snippet"
                        />
                        <p className="text-xs text-gray-400 mt-0.5">
                            Pour Gmail : from, subject, date, body, snippet
                        </p>
                    </div>
                    <div className="bg-green-50 rounded-lg p-3 text-xs text-green-700">
                        Une ligne sera ajoutee pour chaque execution. Creez les en-tetes manuellement dans Sheets.
                    </div>
                </div>
            )}

            {type === 'llm' && (
                <div className="space-y-4">
                    <div>
                        <label className="label">Fournisseur IA</label>
                        <select {...register('config.provider' as any)} className="input">
                            <option value="groq">Groq</option>
                            <option value="gemini">Google Gemini</option>
                            <option value="ollama">Ollama (local)</option>
                        </select>
                    </div>
                    <div>
                        <label className="label">Modele</label>
                        <input {...register('config.model' as any)} className="input" placeholder="llama-3.1-8b-instant" />
                    </div>
                    <div>
                        <label className="label">Instructions systeme</label>
                        <textarea {...register('instructions')} className="input resize-none" rows={5}
                            placeholder="Tu es un assistant qui analyse des emails..." />
                    </div>
                    <div>
                        <label className="label">Credential (optionnel)</label>
                        <select {...register('credential_id', { setValueAs: (v) => v === '' ? null : v })} className="input">
                            <option value="">-- Cle dans .env --</option>
                            {llmCreds.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </select>
                    </div>
                </div>
            )}

            {type === 'send_telegram' && (
                <div className="space-y-4">
                    <div>
                        <label className="label">Credential Telegram *</label>
                        <select {...register('credential_id', { setValueAs: (v) => v === '' ? null : v })} className="input">
                            <option value="">-- Selectionner --</option>
                            {telegramCreds.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </select>
                    </div>
                    <div>
                        <label className="label">Chat ID *</label>
                        <input {...register('config.chat_id' as any)} className="input" placeholder="123456789" />
                    </div>
                    <div>
                        <label className="label">Message *</label>
                        <textarea {...register('config.message_template' as any)} className="input resize-none" rows={3}
                            placeholder="Bonjour !" />
                    </div>
                </div>
            )}

            {type === 'send_email' && (
                <div className="space-y-4">
                    <div>
                        <label className="label">Credential SMTP *</label>
                        <select {...register('credential_id', { setValueAs: (v) => v === '' ? null : v })} className="input">
                            <option value="">-- Selectionner --</option>
                            {smtpCreds.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </select>
                    </div>
                    <div>
                        <label className="label">Destinataire *</label>
                        <input {...register('config.to' as any)} className="input" placeholder="destinataire@example.com" />
                    </div>
                    <div>
                        <label className="label">Sujet *</label>
                        <input {...register('config.subject_template' as any)} className="input" placeholder="Notification" />
                    </div>
                    <div>
                        <label className="label">Corps *</label>
                        <textarea {...register('config.body_template' as any)} className="input resize-none" rows={3} />
                    </div>
                </div>
            )}

            {type === 'set_data' && (
                <div className="space-y-4">
                    <div className="bg-cyan-50 rounded-lg p-3 text-xs text-cyan-700">
                        <p className="font-medium mb-1">Injectez des paires clé/valeur dans les données.</p>
                        <p>Les valeurs peuvent utiliser la syntaxe <code>{'{{champ}}'}</code> pour référencer les données précédentes.</p>
                    </div>
                    <div>
                        <label className="label">Données (JSON objet) *</label>
                        <textarea
                            {...register('config.data' as any, {
                                setValueAs: (v) => {
                                    try { return typeof v === 'string' ? JSON.parse(v) : v; }
                                    catch { return v; }
                                },
                            })}
                            className="input font-mono resize-none"
                            rows={5}
                            placeholder={'{\n  "statut": "traite",\n  "message": "Email de {{from}} recu"\n}'}
                        />
                    </div>
                </div>
            )}

            {type === 'ml_prediction' && (
                <div className="space-y-4">
                    <div className="bg-rose-50 rounded-lg p-3 text-xs text-rose-700">
                        <p className="font-medium mb-1">Service ML — Prédiction (cancer du sein Wisconsin)</p>
                        <p>Le service ML doit être démarré séparément. Il attend exactement 30 caractéristiques numériques.</p>
                    </div>
                    <div>
                        <label className="label">URL du service ML</label>
                        <input
                            {...register('config.ml_url' as any)}
                            className="input"
                            placeholder="http://localhost:8001"
                        />
                        <p className="text-xs text-gray-400 mt-0.5">
                            Laisser vide pour utiliser la valeur par défaut (ML_SERVICE_URL env)
                        </p>
                    </div>
                    <div>
                        <label className="label">Caractéristiques (tableau JSON de 30 nombres, optionnel)</label>
                        <textarea
                            {...register('config.features' as any, {
                                setValueAs: (v) => {
                                    if (!v || v === '') return undefined;
                                    try { return typeof v === 'string' ? JSON.parse(v) : v; }
                                    catch { return v; }
                                },
                            })}
                            className="input font-mono resize-none"
                            rows={3}
                            placeholder="[17.99, 10.38, 122.8, ...]  — laisser vide pour utiliser input.features"
                        />
                        <p className="text-xs text-gray-400 mt-0.5">
                            Si vide, le nœud cherche <code>features</code> dans les données d'entrée.
                        </p>
                    </div>
                </div>
            )}

            <div className="grid grid-cols-2 gap-3">
                <div>
                    <label className="label">Delai max (s)</label>
                    <input {...register('timeout_seconds', { valueAsNumber: true })} type="number" className="input" min={1} max={300} />
                </div>
                <div>
                    <label className="label">Max tentatives</label>
                    <input {...register('max_retries', { valueAsNumber: true })} type="number" className="input" min={0} max={10} />
                </div>
            </div>

            <div className="flex items-center gap-2">
                <input {...register('enabled')} type="checkbox" id="enabled-a" className="rounded" defaultChecked />
                <label htmlFor="enabled-a" className="text-sm text-gray-700">Activer immediatement</label>
            </div>

            <div className="flex gap-3 justify-end pt-2">
                <button type="button" onClick={onClose} className="btn-secondary">Annuler</button>
                <button type="submit" disabled={isSubmitting} className="btn-primary">
                    {isSubmitting ? 'Creation...' : "Creer l'agent"}
                </button>
            </div>
        </form>
    );
}
