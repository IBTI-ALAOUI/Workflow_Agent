/** Panneau latéral : configuration du nœud ou du lien sélectionné. */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { extraireIdClasseur } from '@workflow/shared';
import { Copy, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import {
    CREDENTIAL_REQUIS, CREDENTIAL_TYPES, POLLING_TRIGGERS, TRIGGERS_EN_MINUTES, STEPS_WITH_CREDENTIAL, STEP_FIELDS, TRIGGERS_WITH_CREDENTIAL, TRIGGER_FIELDS, type FieldSpec,
} from './fields';
import { catalogLabel, type EditorEdge, type EditorNode, type StepDef, type TriggerDef } from './definitionGraph';
import { FormBuilder } from './FormBuilder';
import { BlocIcone, aUnLogo, pastille } from '../components/BlocIcone';
import { ScheduleBuilder } from './ScheduleBuilder';
import { OUTPUT_REGISTRY, OUTPUT_TYPES } from '../registry';
import { suggererComposant, type ComponentSpec, type FormConfig, type OutputComponentType } from '../registry/outputData';

export interface CredentialOption { id: string; name: string; type: string }

// ─── Champs ────────────────────────────────────────────────────────────────────

/** Éditeur JSON : n'applique la valeur que si le texte est un JSON valide, sinon affiche l'erreur. */
function JsonField({ label, value, onChange, rows = 5, help }: {
    label: string; value: unknown; onChange: (v: any) => void; rows?: number; help?: string;
}) {
    const [texte, setTexte] = useState(() => (value == null ? '' : JSON.stringify(value, null, 2)));
    const [erreur, setErreur] = useState<string | null>(null);

    // Resynchronise quand la valeur change de l'extérieur (autre nœud sélectionné)
    useEffect(() => {
        setTexte(value == null ? '' : JSON.stringify(value, null, 2));
        setErreur(null);
    }, [JSON.stringify(value)]);

    function valider(brut: string) {
        setTexte(brut);
        if (!brut.trim()) { setErreur(null); onChange(null); return; }
        try {
            onChange(JSON.parse(brut));
            setErreur(null);
        } catch {
            setErreur('JSON invalide : la valeur n’est pas enregistrée tant qu’elle n’est pas corrigée.');
        }
    }

    return (
        <div>
            <label className="label">{label}</label>
            <textarea
                className={`input font-mono text-xs ${erreur ? 'border-red-400' : ''}`}
                rows={rows}
                value={texte}
                onChange={e => valider(e.target.value)}
                spellCheck={false}
            />
            {erreur ? <p className="text-xs text-red-600 mt-1">{erreur}</p>
                : help ? <p className="text-xs text-slate-400 mt-1">{help}</p> : null}
        </div>
    );
}

function Champ({ spec, valeur, onChange }: { spec: FieldSpec; valeur: unknown; onChange: (v: unknown) => void }) {
    const id = `champ-${spec.key}`;
    const classes = `input ${spec.mono ? 'font-mono' : ''}`;
    return (
        <div>
            {spec.kind === 'boolean' ? (
                <label className="flex items-center gap-2 text-sm text-slate-700">
                    <input type="checkbox" checked={Boolean(valeur)} onChange={e => onChange(e.target.checked)} />
                    {spec.label}
                </label>
            ) : (
                <>
                    <label className="label" htmlFor={id}>{spec.label}</label>
                    {spec.kind === 'select' ? (
                        <select id={id} className={classes} value={String(valeur ?? '')} onChange={e => onChange(e.target.value)}>
                            {spec.options?.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                        </select>
                    ) : spec.kind === 'textarea' ? (
                        <textarea id={id} className={classes} rows={4} value={String(valeur ?? '')} placeholder={spec.placeholder}
                                  onChange={e => onChange(e.target.value)} />
                    ) : spec.kind === 'number' ? (
                        <input id={id} type="number" className={classes} value={valeur === undefined || valeur === null ? '' : Number(valeur)}
                               onChange={e => onChange(e.target.value === '' ? undefined : Number(e.target.value))} />
                    ) : spec.kind === 'list' ? (
                        <input id={id} className={classes} placeholder={spec.placeholder}
                               value={Array.isArray(valeur) ? valeur.join(', ') : ''}
                               onChange={e => onChange(e.target.value.split(',').map(s => s.trim()).filter(Boolean))} />
                    ) : (
                        <input id={id} className={classes} placeholder={spec.placeholder} value={String(valeur ?? '')}
                               onChange={e => onChange(e.target.value)} />
                    )}
                </>
            )}
            {spec.help && <p className="text-xs text-slate-400 mt-1">{spec.help}</p>}
        </div>
    );
}

function SelecteurCredential({ valeur, options, types, requis, onChange }: {
    valeur?: string | null; options: CredentialOption[]; types?: string[]; requis: boolean;
    onChange: (v: string | null) => void;
}) {
    // On ne propose que les credentials du bon type (ex. un compte Google pour Gmail et Sheets)
    const proposes = types ? options.filter(c => types.includes(c.type)) : options;
    return (
        <div>
            <label className="label" htmlFor="champ-credential">Credential{requis ? ' *' : ''}</label>
            <select id="champ-credential" className="input" value={valeur ?? ''} onChange={e => onChange(e.target.value || null)}>
                <option value="">{requis ? 'Choisir…' : 'Aucun (clé du serveur)'}</option>
                {proposes.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            {proposes.length === 0 && (
                <p className="text-xs text-slate-400 mt-1">
                    Aucune connexion de ce type. <Link to="/credentials" className="text-indigo-700 hover:underline">Connecter un compte</Link>
                </p>
            )}
        </div>
    );
}

function EnTete({ titre, sousTitre, type, onClose }: { titre: string; sousTitre: string; type?: string; onClose: () => void }) {
    return (
        <div className="px-5 py-4 border-b border-slate-200/70 flex items-center justify-between gap-3 sticky top-0 bg-surface z-10">
            <div className="flex items-center gap-3 min-w-0">
                {type && (
                    <span className={'w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ' + pastille(type)}>
                        <BlocIcone type={type} className={aUnLogo(type) ? 'w-6 h-6' : 'w-[18px] h-[18px]'} />
                    </span>
                )}
                <div className="min-w-0">
                    <h2 className="font-semibold text-slate-900 truncate leading-5">{titre}</h2>
                    <p className="text-xs text-slate-500 truncate">{sousTitre}</p>
                </div>
            </div>
            <button onClick={onClose} className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900" aria-label="Fermer le panneau"><X className="w-4 h-4" /></button>
        </div>
    );
}

// ─── Association agent <-> composant d'affichage ───────────────────────────────

/** Choix du composant du registre qui affiche la sortie du step, et réglage de ses propriétés. */
function ComposantSortie({ valeur, schema, onChange }: {
    valeur: ComponentSpec | null;
    schema?: Record<string, unknown> | null;
    onChange: (v: ComponentSpec | null) => void;
}) {
    const entree = valeur ? OUTPUT_REGISTRY[valeur.type] : undefined;
    const suggestion = suggererComposant(schema as any);
    const props = (valeur?.props ?? {}) as Record<string, unknown>;

    return (
        <fieldset className="space-y-3 border border-slate-200 rounded-lg p-3">
            <legend className="px-1 text-sm font-medium text-slate-700">Affichage des résultats</legend>
            <div>
                <label className="label" htmlFor="champ-composant">Composant</label>
                <select id="champ-composant" className="input" value={valeur?.type ?? ''}
                        onChange={e => {
                            const type = e.target.value as OutputComponentType | '';
                            onChange(type ? { type, props: { ...OUTPUT_REGISTRY[type].defaultProps } } : null);
                        }}>
                    <option value="">Aucun (JSON brut)</option>
                    {OUTPUT_TYPES.map(t => <option key={t} value={t}>{OUTPUT_REGISTRY[t].label}</option>)}
                </select>
                {entree && <p className="text-xs text-slate-400 mt-1">{entree.description}</p>}
            </div>
            {valeur && entree?.propFields.map(spec => (
                <Champ key={spec.key} spec={spec} valeur={props[spec.key]}
                       onChange={v => onChange({ ...valeur, props: { ...props, [spec.key]: v } })} />
            ))}
            {suggestion && suggestion.type !== valeur?.type && (
                <button onClick={() => onChange(suggestion)} className="btn-secondary btn-sm">
                    Suggérer : {OUTPUT_REGISTRY[suggestion.type].label.toLowerCase()} (d’après le schéma)
                </button>
            )}
            <p className="text-xs text-slate-400">Visible sur la page « Résultats » et dans le détail des exécutions.</p>
        </fieldset>
    );
}

// ─── Panneau d'un nœud ─────────────────────────────────────────────────────────

export function NodePanel({ node, workflowId, credentials, onChange, onDelete, onClose }: {
    node: EditorNode;
    workflowId: string;
    credentials: CredentialOption[];
    onChange: (id: string, def: TriggerDef | StepDef) => void;
    onDelete: (id: string) => void;
    onClose: () => void;
}) {
    const estTrigger = node.data.kind === 'trigger';
    const def = node.data.def as TriggerDef & StepDef;
    const config = (def.config ?? {}) as Record<string, unknown>;
    const maj = (patch: Partial<TriggerDef & StepDef>) => onChange(node.id, { ...def, ...patch });
    // Un classeur Google Sheets collé sous forme d'adresse complète est ramené à son identifiant
    const majConfig = (cle: string, v: unknown) =>
        maj({ config: { ...config, [cle]: cle === 'spreadsheet_id' && typeof v === 'string' ? extraireIdClasseur(v) : v } });

    const champs = (estTrigger ? TRIGGER_FIELDS : STEP_FIELDS)[def.type] ?? [];
    const veutCredential = estTrigger ? TRIGGERS_WITH_CREDENTIAL.has(def.type) : STEPS_WITH_CREDENTIAL.has(def.type);
    const urlHook = `${window.location.origin}/hooks/${workflowId}`;

    function copier(texte: string, quoi: string) {
        navigator.clipboard?.writeText(texte).then(() => toast.success(`${quoi} copié`), () => toast.error('Copie impossible'));
    }

    return (
        <aside className="panneau-entrant w-full sm:w-96 max-sm:absolute max-sm:inset-0 max-sm:z-30 shrink-0 border-l border-slate-200/70 bg-surface overflow-y-auto shadow-panel" aria-label="Configuration du nœud">
            <EnTete titre={def.nom || catalogLabel(def.type)} sousTitre={`${estTrigger ? 'Déclencheur' : 'Étape'} ${catalogLabel(def.type)}`} type={def.type} onClose={onClose} />
            <div className="p-5 space-y-4">
                <div>
                    <label className="label" htmlFor="champ-nom">Nom</label>
                    <input id="champ-nom" className="input" value={def.nom} onChange={e => maj({ nom: e.target.value })} />
                </div>

                <label className="flex items-center gap-2 text-sm text-slate-700">
                    <input type="checkbox" checked={def.enabled !== false} onChange={e => maj({ enabled: e.target.checked })} />
                    Activé
                </label>

                {estTrigger && def.type === 'schedule' && (
                    <ScheduleBuilder key={node.id} cron={config.cron} onChange={cron => majConfig('cron', cron)} />
                )}

                {estTrigger && def.type === 'webhook' && (
                    <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 space-y-2 text-xs">
                        <p className="font-medium text-slate-700">Adresse du formulaire</p>
                        <p className="font-mono break-all text-slate-600">POST {urlHook}</p>
                        <button onClick={() => copier(urlHook, 'URL')} className="btn-secondary btn-sm">
                            <Copy className="w-3 h-3" /> Copier l’URL
                        </button>
                        {typeof config.secret === 'string' ? (
                            <>
                                <p className="font-medium text-slate-700 pt-1">Secret (en-tête <code>X-Webhook-Secret</code>)</p>
                                <p className="font-mono break-all text-slate-600">{config.secret}</p>
                                <button onClick={() => copier(String(config.secret), 'Secret')} className="btn-secondary btn-sm">
                                    <Copy className="w-3 h-3" /> Copier le secret
                                </button>
                            </>
                        ) : (
                            <p className="text-slate-500">Le secret est généré à l’enregistrement.</p>
                        )}
                    </div>
                )}

                {champs.map(spec => (
                    <Champ key={spec.key} spec={spec} valeur={config[spec.key]} onChange={v => majConfig(spec.key, v)} />
                ))}

                {estTrigger && TRIGGERS_EN_MINUTES.has(def.type) && (
                    <div>
                        <label className="label" htmlFor="champ-intervalle">Vérifier toutes les (minutes)</label>
                        <input id="champ-intervalle" type="number" min={1} className="input"
                               value={Math.max(1, Math.round((def.poll_interval_seconds ?? 300) / 60))}
                               onChange={e => maj({ poll_interval_seconds: Math.max(1, Number(e.target.value) || 5) * 60 })} />
                        <p className="text-xs text-slate-400 mt-1">Minimum 1 minute. Seuls les nouveaux éléments sont lus, jamais ceux déjà présents.</p>
                    </div>
                )}
                {estTrigger && POLLING_TRIGGERS.has(def.type) && !TRIGGERS_EN_MINUTES.has(def.type) && (
                    <div>
                        <label className="label" htmlFor="champ-intervalle">Vérifier toutes les (secondes)</label>
                        <input id="champ-intervalle" type="number" min={10} className="input"
                               value={def.poll_interval_seconds ?? 60}
                               onChange={e => maj({ poll_interval_seconds: Math.max(10, Number(e.target.value) || 60) })} />
                    </div>
                )}

                {veutCredential && (
                    <SelecteurCredential valeur={def.credential_id} options={credentials} types={CREDENTIAL_TYPES[def.type]}
                                         requis={CREDENTIAL_REQUIS.has(def.type)} onChange={v => maj({ credential_id: v })} />
                )}

                {!estTrigger && (
                    <>
                        {def.type === 'llm' && (
                            <div>
                                <label className="label" htmlFor="champ-prompt">Instructions (prompt système)</label>
                                <textarea id="champ-prompt" className="input" rows={6} value={def.prompt ?? ''}
                                          placeholder="Résume le message en une phrase et indique s’il est urgent."
                                          onChange={e => maj({ prompt: e.target.value })} />
                            </div>
                        )}
                        <div>
                            <label className="label" htmlFor="champ-entree">Modèle d’entrée (optionnel)</label>
                            <textarea id="champ-entree" className="input font-mono text-xs" rows={3} value={def.input_template ?? ''}
                                      placeholder={'{"text": {{text}}}'}
                                      onChange={e => maj({ input_template: e.target.value || null })} />
                            <p className="text-xs text-slate-400 mt-1">Choisit les données de l’étape précédente à utiliser.</p>
                        </div>
                        {def.type === 'llm' && (
                            <JsonField label="Schéma de sortie (JSON)" value={def.output_schema} rows={7}
                                       help="Décrit la forme de la réponse attendue, par exemple { &quot;type&quot;: &quot;object&quot;, … }."
                                       onChange={v => maj({ output_schema: v })} />
                        )}
                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className="label" htmlFor="champ-delai">Délai max (s)</label>
                                <input id="champ-delai" type="number" min={1} max={600} className="input" value={def.timeout_seconds ?? 30}
                                       onChange={e => maj({ timeout_seconds: Math.min(600, Math.max(1, Number(e.target.value) || 30)) })} />
                            </div>
                            <div>
                                <label className="label" htmlFor="champ-essais">Tentatives</label>
                                <input id="champ-essais" type="number" min={0} max={10} className="input" value={def.max_retries ?? 2}
                                       onChange={e => maj({ max_retries: Math.min(10, Math.max(0, Number(e.target.value) || 0)) })} />
                            </div>
                        </div>
                    </>
                )}

                {!estTrigger && (
                    <ComposantSortie
                        valeur={def.output_component ?? null}
                        schema={def.output_schema}
                        onChange={v => maj({ output_component: v })}
                    />
                )}

                {estTrigger && def.type === 'webhook' && (
                    <FormBuilder
                        value={config.form as FormConfig | undefined}
                        onChange={form => {
                            const { form: _ancien, ...reste } = config;
                            maj({ config: form ? { ...reste, form } : reste });
                        }}
                    />
                )}

                <details className="text-sm">
                    <summary className="cursor-pointer text-slate-500">Configuration avancée (JSON)</summary>
                    <div className="mt-2">
                        <JsonField label="Configuration complète" value={def.config ?? {}} rows={8}
                                   onChange={v => maj({ config: v ?? {} })} />
                    </div>
                </details>

                <button onClick={() => onDelete(node.id)} className="btn-danger btn-sm w-full justify-center">
                    <Trash2 className="w-3.5 h-3.5" /> Supprimer ce nœud
                </button>
            </div>
        </aside>
    );
}

// ─── Panneau d'un lien ─────────────────────────────────────────────────────────

export function EdgePanel({ edge, sourceNom, cibleNom, sourceEstCondition, onChange, onDelete, onClose }: {
    edge: EditorEdge;
    sourceNom: string;
    cibleNom: string;
    sourceEstCondition: boolean;
    onChange: (id: string, condition: string) => void;
    onDelete: (id: string) => void;
    onClose: () => void;
}) {
    return (
        <aside className="panneau-entrant w-full sm:w-96 max-sm:absolute max-sm:inset-0 max-sm:z-30 shrink-0 border-l border-slate-200/70 bg-surface overflow-y-auto shadow-panel" aria-label="Configuration du lien">
            <EnTete titre={`${sourceNom} → ${cibleNom}`} sousTitre="Lien" onClose={onClose} />
            <div className="p-5 space-y-4">
                {sourceEstCondition ? (
                    <div>
                        <label className="label" htmlFor="champ-branche">Branche de la condition</label>
                        <select id="champ-branche" className="input" value={edge.data?.condition ?? ''}
                                onChange={e => onChange(edge.id, e.target.value)}>
                            <option value="">Toujours</option>
                            <option value="true">Si vrai</option>
                            <option value="false">Si faux</option>
                        </select>
                        <p className="text-xs text-slate-400 mt-1">Le lien n’est suivi que si la condition donne ce résultat.</p>
                    </div>
                ) : (
                    <p className="text-sm text-slate-500">Les données de « {sourceNom} » sont transmises à « {cibleNom} ».</p>
                )}
                <button onClick={() => onDelete(edge.id)} className="btn-danger btn-sm w-full justify-center">
                    <Trash2 className="w-3.5 h-3.5" /> Supprimer ce lien
                </button>
            </div>
        </aside>
    );
}
