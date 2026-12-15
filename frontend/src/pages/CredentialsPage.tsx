import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import {
    Plus, Trash2, Mail, Table2, MessageCircle, Key, Globe,
    Chrome, ShieldCheck, RefreshCw, AlertTriangle, CheckCircle2,
} from 'lucide-react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { CreateCredentialSchema, type CreateCredentialInput } from '@workflow/shared';
import { api } from '../lib/api';
import { formatDate, formatRelative } from '../lib/utils';
import ConfirmDialog from '../components/ConfirmDialog';
import type { Credential } from '@workflow/shared';

// ─── Types ───────────────────────────────────────────────────────────────────

interface GoogleCredStatus {
    id: string;
    name: string;
    google_email: string | null;
    has_refresh_token: boolean;
    expires_at: string;
    is_expired: boolean;
    updated_at: string;
}

// ─── Constantes ──────────────────────────────────────────────────────────────

import { BlocIcone, aUnLogo, pastille } from '../components/BlocIcone';
import { EtatVide, PageHeader, Section } from '../components/ui';

const CRED_TYPES = [
    { value: 'telegram', label: 'Telegram Bot' },
    { value: 'imap', label: 'Email IMAP' },
    { value: 'smtp', label: 'Email SMTP' },
    { value: 'llm', label: 'API IA (Groq/Gemini)' },
    { value: 'http', label: 'HTTP (clé API)' },
    { value: 'google_oauth', label: 'Google (Gmail / Sheets)' },
];

const CRED_FIELDS: Record<string, { key: string; label: string; type?: string; placeholder?: string }[]> = {
    telegram: [{ key: 'token', label: 'Token du bot', placeholder: '123456789:AAF...' }],
    imap: [
        { key: 'host', label: 'Serveur IMAP', placeholder: 'imap.gmail.com' },
        { key: 'port', label: 'Port', type: 'number', placeholder: '993' },
        { key: 'user', label: 'Utilisateur / Email', placeholder: 'vous@gmail.com' },
        { key: 'password', label: 'Mot de passe', type: 'password', placeholder: '••••••••' },
    ],
    smtp: [
        { key: 'host', label: 'Serveur SMTP', placeholder: 'smtp.gmail.com' },
        { key: 'port', label: 'Port', type: 'number', placeholder: '587' },
        { key: 'user', label: 'Utilisateur', placeholder: 'vous@gmail.com' },
        { key: 'password', label: 'Mot de passe', type: 'password', placeholder: '••••••••' },
        { key: 'from', label: 'Expéditeur (optionnel)', placeholder: 'Mon App <vous@gmail.com>' },
    ],
    llm: [
        { key: 'api_key', label: 'Clé API', type: 'password', placeholder: 'gsk_...' },
    ],
    http: [
        { key: 'api_key', label: 'Clé API', type: 'password', placeholder: 'sk-...' },
        { key: 'header_name', label: 'Nom du header', placeholder: 'Authorization' },
    ],
};

const SERVICES = [
    {
        id: 'gmail', bloc: 'gmail', type: 'google_oauth', name: 'Gmail',
        hint: 'Nouveaux emails via OAuth 2.0 — aucun mot de passe stocké',
        icon: Mail, tone: 'bg-red-50 text-red-600',
        oauthName: 'Google — Gmail',
    },
    {
        id: 'sheets', bloc: 'google_sheets', type: 'google_oauth', name: 'Google Sheets',
        hint: 'Ajout de lignes via OAuth 2.0 — même compte que Gmail',
        icon: Table2, tone: 'bg-emerald-50 text-emerald-700',
        oauthName: 'Google — Sheets',
    },
    {
        id: 'telegram', bloc: 'telegram', type: 'telegram', name: 'Telegram',
        hint: 'Bot Telegram via token BotFather',
        icon: MessageCircle, tone: 'bg-sky-50 text-sky-700',
        oauthName: null,
    },
    {
        id: 'smtp', bloc: 'send_email', type: 'smtp', name: 'Email SMTP',
        hint: 'Envoi d\'emails (Gmail SMTP, Brevo, Mailgun…)',
        icon: Mail, tone: 'bg-teal-50 text-teal-700',
        oauthName: null,
    },
    {
        id: 'llm', bloc: 'llm', type: 'llm', name: 'Agent IA',
        hint: 'Clé Groq, Gemini ou autre fournisseur LLM',
        icon: Key, tone: 'bg-violet-50 text-violet-700',
        oauthName: null,
    },
    {
        id: 'http', bloc: 'http_request', type: 'http', name: 'HTTP',
        hint: 'Clé API générique pour requêtes HTTP',
        icon: Globe, tone: 'bg-orange-50 text-orange-700',
        oauthName: null,
    },
];

// ─── Composant principal ──────────────────────────────────────────────────────

export default function CredentialsPage() {
    const qc = useQueryClient();
    const [showForm, setShowForm] = useState(false);
    const [deleteTarget, setDeleteTarget] = useState<Credential | null>(null);
    const [searchParams] = useSearchParams();

    useEffect(() => {
        if (searchParams.get('oauth_success')) {
            toast.success('Compte Google connecté avec succès');
            qc.invalidateQueries({ queryKey: ['credentials'] });
        }
        if (searchParams.get('oauth_error')) {
            const err = searchParams.get('oauth_error');
            const messages: Record<string, string> = {
                token_exchange_failed: 'Échange de token échoué — vérifiez la configuration Google Cloud',
                invalid_state: 'État OAuth invalide — réessayez',
                missing_params: 'Paramètres manquants dans le callback OAuth',
                server_error: 'Erreur serveur lors du callback OAuth',
            };
            toast.error(messages[err!] || `Erreur OAuth : ${err}`);
        }
    }, []);

    useEffect(() => {
        if (!showForm) return;
        const touche = (e: KeyboardEvent) => { if (e.key === 'Escape') { setShowForm(false); reset(); setExtraFields({}); } };
        document.addEventListener('keydown', touche);
        return () => document.removeEventListener('keydown', touche);
    }, [showForm]);

    const { data: credentials = [], isLoading } = useQuery<Credential[]>({
        queryKey: ['credentials'],
        queryFn: () => api.get('/credentials'),
    });

    const { register, handleSubmit, reset, watch, setValue, formState: { errors, isSubmitting } } = useForm<CreateCredentialInput>({
        resolver: zodResolver(CreateCredentialSchema),
        // « data » est exigé par le schéma ; il est reconstruit à l'envoi à partir des champs du type choisi
        defaultValues: { type: 'telegram', data: {} },
    });

    const [extraFields, setExtraFields] = useState<Record<string, string>>({});
    const watchedType = watch('type');

    const createMut = useMutation({
        mutationFn: (data: CreateCredentialInput) => api.post('/credentials', data),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ['credentials'] });
            toast.success('Connexion enregistrée');
            setShowForm(false);
            reset();
            setExtraFields({});
        },
        onError: (e: Error) => toast.error(e.message),
    });

    const deleteMut = useMutation({
        mutationFn: (id: string) => api.delete(`/credentials/${id}`),
        onSuccess: () => {
            qc.invalidateQueries({ queryKey: ['credentials'] });
            toast.success('Connexion supprimée');
        },
        onError: (e: Error) => toast.error(e.message),
    });

    // Validation refusée : on l'affiche au lieu de rester silencieux
    function onInvalid(erreurs: Record<string, { message?: string }>) {
        const detail = Object.entries(erreurs).map(([champ, e]) => `${champ} : ${e?.message ?? 'invalide'}`).join(' · ');
        toast.error(`Formulaire invalide (${detail})`);
    }

    function onSubmit(data: CreateCredentialInput) {
        const fields = CRED_FIELDS[data.type] || [];
        const credData: Record<string, unknown> = {};
        for (const field of fields) {
            const raw = extraFields[field.key] || '';
            credData[field.key] = field.type === 'number' ? Number(raw) : raw;
        }
        // Backend expects cred_type, not type
        createMut.mutate({ ...data, cred_type: data.type, data: credData } as any);
    }

    function openOAuth(name: string) {
        const token = localStorage.getItem('token');
        if (!token) { toast.error('Vous devez être connecté'); return; }
        // Use Vite proxy — goes through /api → /api/v1 rewrite
        window.location.href = `/api/oauth/google/authorize?name=${encodeURIComponent(name)}&token=${encodeURIComponent(token)}`;
    }

    function credsOf(type: string) {
        return credentials.filter(c => (c as any).cred_type === type || c.type === type);
    }

    return (
        <div className="page">
            <PageHeader
                titre="Connexions"
                sousTitre="Liez vos services pour déclencher et exécuter des workflows"
                actions={
                    <button onClick={() => setShowForm(true)} className="btn-primary">
                        <Plus className="w-4 h-4" /> Ajouter
                    </button>
                }
            />

            {/* Sécurité des jetons */}
            <div className="rounded-xl bg-navy-100 px-4 py-3 mb-6 flex gap-3 items-start">
                <ShieldCheck className="w-4 h-4 mt-0.5 text-indigo-700 shrink-0" aria-hidden />
                <div>
                    <p className="text-sm font-medium text-slate-900">Jetons chiffrés côté serveur (AES-256-GCM)</p>
                    <p className="text-sm text-slate-600 mt-0.5">
                        Les jetons OAuth Google sont chiffrés avant stockage. Ils ne sont jamais écrits dans les logs ni exposés au navigateur.
                        Le renouvellement automatique est géré par le moteur.
                    </p>
                </div>
            </div>

            {isLoading ? (
                <div className="grid md:grid-cols-2 gap-4" role="status" aria-label="Chargement des connexions">
                    {[1, 2, 3, 4].map(i => <div key={i} className="card h-40 animate-pulse" />)}
                </div>
            ) : (
                <div className="grid md:grid-cols-2 gap-4">
                    {SERVICES.map(svc => {
                        const list = credsOf(svc.type);
                        const connected = list.length > 0;
                        return (
                            <ServiceCard
                                key={svc.id}
                                svc={svc}
                                list={list}
                                connected={connected}
                                onConnect={() => {
                                    if (svc.oauthName) {
                                        openOAuth(svc.oauthName);
                                    } else {
                                        setValue('type', svc.type as any);
                                        setShowForm(true);
                                    }
                                }}
                                onReconnect={() => svc.oauthName && openOAuth(svc.oauthName)}
                                onTest={async () => {
                                    const cred = list[0];
                                    if (!cred) return;
                                    if (svc.type !== 'google_oauth') {
                                        toast.success('Testez le bloc dans l\'éditeur de workflow');
                                        return;
                                    }
                                    try {
                                        const r = await api.post<{ success: boolean; message: string }>(
                                            '/oauth/google/test',
                                            { credential_id: cred.id }
                                        );
                                        if (r.success) toast.success(r.message);
                                        else toast.error(r.message);
                                    } catch (e: any) {
                                        toast.error(e.message || 'Test Google échoué');
                                    }
                                }}
                            />
                        );
                    })}
                </div>
            )}

            {/* Liste complète des credentials */}
            {!isLoading && (
                <Section titre={`Comptes enregistrés (${credentials.length})`} plein className="mt-6">
                    {credentials.length === 0 ? (
                        <EtatVide
                            icone={Key}
                            titre="Aucune connexion enregistrée"
                            texte="Connectez un service ci-dessus : il sera ensuite proposé dans les blocs de vos workflows."
                        />
                    ) : (
                        <ul className="divide-y divide-slate-200/70">
                            {credentials.map(cred => (
                                <CredentialRow
                                    key={cred.id}
                                    cred={cred}
                                    onDelete={() => setDeleteTarget(cred)}
                                    onReconnect={cred.type === 'google_oauth' ? () => openOAuth(cred.name) : undefined}
                                />
                            ))}
                        </ul>
                    )}
                </Section>
            )}

            {/* Modal ajout manuel */}
            {showForm && (
                <div className="fixed inset-0 bg-navy-950/40 flex items-center justify-center z-50 p-4" onMouseDown={e => { if (e.target === e.currentTarget) { setShowForm(false); reset(); setExtraFields({}); } }}>
                    <div role="dialog" aria-modal="true" aria-labelledby="titre-connexion" className="card w-full max-w-lg p-6 shadow-panel max-h-[90vh] overflow-y-auto">
                        <h2 id="titre-connexion" className="text-lg font-semibold text-slate-900 mb-5">Nouvelle connexion</h2>
                        <form onSubmit={handleSubmit(onSubmit, onInvalid)} className="space-y-4">
                            <div>
                                <label className="label" htmlFor="cred-name">Nom *</label>
                                <input
                                    {...register('name')}
                                    id="cred-name"
                                    className="input"
                                    placeholder="Mon bot Telegram"
                                    autoFocus
                                />
                                {errors.name && <p className="text-red-600 text-xs mt-1">{errors.name.message}</p>}
                            </div>
                            <div>
                                <label className="label">Type *</label>
                                <select {...register('type')} className="input">
                                    {CRED_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                                </select>
                            </div>

                            {watchedType === 'google_oauth' ? (
                                <div className="space-y-3">
                                    <div className="bg-indigo-50 rounded-lg p-4 text-sm text-indigo-900">
                                        <p className="font-medium mb-1">Connexion Google OAuth 2.0</p>
                                        <p className="text-xs text-indigo-700">
                                            Autorise Gmail (lecture) et Google Sheets (écriture).
                                            Aucun mot de passe n'est transmis à cette application.
                                        </p>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const nameEl = document.getElementById('cred-name') as HTMLInputElement;
                                            openOAuth(nameEl?.value || 'Google OAuth');
                                        }}
                                        className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 font-medium transition-colors"
                                    >
                                        <Chrome className="w-4 h-4" />
                                        Connecter avec Google
                                    </button>
                                </div>
                            ) : (
                                (CRED_FIELDS[watchedType] || []).map(field => (
                                    <div key={field.key}>
                                        <label className="label">{field.label}</label>
                                        <input
                                            type={field.type || 'text'}
                                            className="input"
                                            placeholder={field.placeholder}
                                            value={extraFields[field.key] || ''}
                                            onChange={e => setExtraFields(prev => ({ ...prev, [field.key]: e.target.value }))}
                                        />
                                    </div>
                                ))
                            )}

                            <div className="flex gap-3 justify-end pt-2">
                                <button
                                    type="button"
                                    onClick={() => { setShowForm(false); reset(); setExtraFields({}); }}
                                    className="btn-secondary"
                                >
                                    Annuler
                                </button>
                                {watchedType !== 'google_oauth' && (
                                    <button type="submit" disabled={isSubmitting} className="btn-primary">
                                        {isSubmitting ? 'Enregistrement...' : 'Enregistrer'}
                                    </button>
                                )}
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {deleteTarget && (
                <ConfirmDialog
                    title="Supprimer la connexion"
                    message={`Supprimer « ${deleteTarget.name} » ? Les workflows qui l'utilisent ne fonctionneront plus.`}
                    confirmLabel="Supprimer"
                    variant="danger"
                    onConfirm={() => { deleteMut.mutate(deleteTarget.id); setDeleteTarget(null); }}
                    onCancel={() => setDeleteTarget(null)}
                />
            )}
        </div>
    );
}

// ─── Sous-composants ──────────────────────────────────────────────────────────

function ServiceCard({
    svc, list, connected, onConnect, onReconnect, onTest,
}: {
    svc: typeof SERVICES[number];
    list: Credential[];
    connected: boolean;
    onConnect: () => void;
    onReconnect: () => void;
    onTest: () => void;
}) {
    const logo = aUnLogo(svc.bloc);
    return (
        <div className="card p-5 flex flex-col">
            <div className="flex items-start gap-3">
                <span className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${pastille(svc.bloc)}`}>
                    <BlocIcone type={svc.bloc} className={logo ? 'w-6 h-6' : 'w-[18px] h-[18px]'} />
                </span>
                <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                        <h3 className="font-semibold text-slate-900">{svc.name}</h3>
                        {svc.type === 'google_oauth' && (
                            <span className="badge bg-slate-100 text-slate-600">OAuth 2.0</span>
                        )}
                    </div>
                    <p className="text-sm text-slate-500 mt-0.5">{svc.hint}</p>
                </div>
            </div>

            <p className={`mt-4 flex items-start gap-2 text-sm ${connected ? 'text-emerald-700' : 'text-slate-500'}`}>
                {connected
                    ? <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" aria-hidden />
                    : <span className="w-2 h-2 mt-1.5 rounded-full bg-slate-300 shrink-0" aria-hidden />}
                <span className="break-words min-w-0">{connected ? list.map(c => c.name).join(', ') : 'Non connecté'}</span>
            </p>

            <div className="flex flex-wrap gap-2 mt-auto pt-4">
                {connected ? (
                    <>
                        {svc.type === 'google_oauth' && (
                            <button className="btn-secondary btn-sm" onClick={onReconnect}>
                                <RefreshCw className="w-3.5 h-3.5" /> Reconnecter
                            </button>
                        )}
                        <button className="btn-secondary btn-sm" onClick={onTest}>
                            Tester
                        </button>
                    </>
                ) : (
                    <button className="btn-primary btn-sm" onClick={onConnect}>
                        {svc.type === 'google_oauth' ? (
                            <><Chrome className="w-3.5 h-3.5" /> Connecter avec Google</>
                        ) : 'Connecter'}
                    </button>
                )}
            </div>
        </div>
    );
}

function CredentialRow({
    cred, onDelete, onReconnect,
}: {
    cred: Credential;
    onDelete: () => void;
    onReconnect?: () => void;
}) {
    const { data: googleStatus } = useQuery<GoogleCredStatus>({
        queryKey: ['google-status', cred.id],
        queryFn: () => api.get(`/credentials/${cred.id}/google-status`),
        enabled: cred.type === 'google_oauth',
        staleTime: 60_000,
        retry: false,
    });

    return (
        <li className="px-5 py-3.5 flex flex-wrap items-center gap-x-4 gap-y-2">
            <div className="flex-1 min-w-[12rem]">
                <p className="font-medium text-slate-900 text-sm">{cred.name}</p>
                <div className="flex flex-wrap items-center gap-x-2 mt-0.5">
                    <p className="text-xs text-slate-500">
                        {(cred as any).cred_type || cred.type === 'google_oauth' ? 'Google OAuth 2.0' : (cred as any).cred_type || cred.type}
                        {', '}ajouté {formatRelative(cred.created_at)}
                    </p>
                    {googleStatus?.google_email && (
                        <span className="text-xs text-slate-600">{googleStatus.google_email}</span>
                    )}
                    {googleStatus?.is_expired && (
                        <span className="flex items-center gap-1 text-xs text-amber-700">
                            <AlertTriangle className="w-3 h-3" aria-hidden />
                            Jeton expiré : reconnectez
                        </span>
                    )}
                </div>
            </div>
            <span className="badge bg-emerald-50 text-emerald-700">Connecté</span>
            <div className="flex items-center gap-1">
                {onReconnect && (
                    <button onClick={onReconnect} className="btn-ghost btn-sm" title="Reconnecter" aria-label={`Reconnecter ${cred.name}`}>
                        <RefreshCw className="w-3.5 h-3.5" />
                    </button>
                )}
                <button onClick={onDelete} className="btn-ghost btn-sm text-red-600 hover:bg-red-50 hover:text-red-700"
                        title="Supprimer" aria-label={`Supprimer ${cred.name}`}>
                    <Trash2 className="w-4 h-4" />
                </button>
            </div>
        </li>
    );
}
