/** Composants React du registre : tableau, carte de résultat, graphique et formulaire. */
import { useState } from 'react';
import {
    Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import {
    construirePayload, modeleCarte, modeleGraphique, modeleTableau, texte, validerFormulaire,
    type FormConfig, type FormValues, type Output,
} from './outputData';

/** Couleurs des séries du graphique (palette accessible, distinguable sans la couleur grâce à la légende). */
const COULEURS = ['#FF6D5A', '#059669', '#EA580C', '#EA4B71', '#0891B2', '#CA8A04'];

export interface OutputComponentProps {
    /** Sorties de l'agent, les plus récentes d'abord. */
    outputs: Output[];
    props?: Record<string, unknown>;
}

function Vide({ message = 'Aucune donnée à afficher' }: { message?: string }) {
    return <p className="text-sm text-slate-400 py-4">{message}</p>;
}

// ─── Tableau ───────────────────────────────────────────────────────────────────

export function ResultTable({ outputs, props }: OutputComponentProps) {
    const { columns, rows } = modeleTableau(outputs, props);
    if (rows.length === 0 || columns.length === 0) return <Vide />;
    return (
        <div className="border border-slate-200 rounded-lg overflow-x-auto">
            <table className="w-full text-sm">
                <thead className="bg-slate-50">
                    <tr>{columns.map(c => <th key={c} scope="col" className="text-left p-2.5 font-medium text-slate-500">{c}</th>)}</tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                    {rows.map((row, i) => (
                        <tr key={i} className="hover:bg-slate-50/70">
                            {columns.map(c => <td key={c} className="p-2.5 text-slate-700 align-top break-words">{texte(row[c])}</td>)}
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

// ─── Carte de résultat ─────────────────────────────────────────────────────────

export function ResultCard({ outputs, props }: OutputComponentProps) {
    const modele = modeleCarte(outputs, props);
    if (!modele) return <Vide />;
    return (
        <div className="card p-4">
            {modele.title && <h3 className="font-semibold text-slate-900 mb-3">{modele.title}</h3>}
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {modele.fields.map(f => (
                    <div key={f.label} className="bg-slate-50 rounded-lg p-3">
                        <dt className="text-[10px] uppercase tracking-wide font-medium text-slate-400">{f.label}</dt>
                        <dd className="text-sm text-slate-800 mt-0.5 break-words whitespace-pre-wrap">
                            {f.value === undefined || f.value === null ? <span className="text-slate-300">—</span> : texte(f.value)}
                        </dd>
                    </div>
                ))}
            </dl>
        </div>
    );
}

// ─── Graphique ─────────────────────────────────────────────────────────────────

export function ResultChart({ outputs, props }: OutputComponentProps) {
    const modele = modeleGraphique(outputs, props);
    if (!modele) return <Vide message="Aucune valeur numérique à tracer" />;
    const Graphique = modele.kind === 'line' ? LineChart : BarChart;
    return (
        <div className="card p-4" role="img" aria-label={`Graphique : ${modele.yKeys.join(', ')}`}>
            <ResponsiveContainer width="100%" height={240}>
                <Graphique data={modele.data}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey={modele.xKey} tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Legend />
                    {modele.yKeys.map((k, i) => modele.kind === 'line'
                        ? <Line key={k} type="monotone" dataKey={k} stroke={COULEURS[i % COULEURS.length]} strokeWidth={2} dot />
                        : <Bar key={k} dataKey={k} fill={COULEURS[i % COULEURS.length]} />)}
                </Graphique>
            </ResponsiveContainer>
        </div>
    );
}

// ─── Formulaire ────────────────────────────────────────────────────────────────

export interface DynamicFormProps {
    config: FormConfig;
    /** Envoie les données validées ; une erreur levée est affichée sous le formulaire. */
    onSubmit: (payload: Record<string, unknown>) => Promise<void>;
    disabled?: boolean;
}

/** Formulaire généré depuis sa configuration ; l'envoi déclenche le workflow (via son webhook). */
export function DynamicForm({ config, onSubmit, disabled }: DynamicFormProps) {
    const [valeurs, setValeurs] = useState<FormValues>({});
    const [erreurs, setErreurs] = useState<Record<string, string>>({});
    const [envoiEnCours, setEnvoiEnCours] = useState(false);
    const [erreurEnvoi, setErreurEnvoi] = useState<string | null>(null);

    const maj = (nom: string, v: string | boolean) => setValeurs(prev => ({ ...prev, [nom]: v }));

    async function envoyer(e: React.FormEvent) {
        e.preventDefault();
        const trouvees = validerFormulaire(config.fields, valeurs);
        setErreurs(trouvees);
        setErreurEnvoi(null);
        if (Object.keys(trouvees).length > 0) return;
        setEnvoiEnCours(true);
        try {
            await onSubmit(construirePayload(config.fields, valeurs));
            setValeurs({});
        } catch (err) {
            setErreurEnvoi((err as Error).message || 'Envoi impossible');
        } finally {
            setEnvoiEnCours(false);
        }
    }

    return (
        <form onSubmit={envoyer} noValidate className="space-y-4" aria-label={config.title || 'Formulaire'}>
            {config.title && <h2 className="text-lg font-semibold text-slate-900">{config.title}</h2>}
            {config.description && <p className="text-sm text-slate-500">{config.description}</p>}

            {config.fields.map(f => {
                const id = `form-${f.name}`;
                const erreur = erreurs[f.name];
                const commun = {
                    id, name: f.name, 'aria-invalid': Boolean(erreur), 'aria-describedby': erreur ? `${id}-err` : undefined,
                };
                return (
                    <div key={f.name}>
                        {f.type === 'checkbox' ? (
                            <label className="flex items-center gap-2 text-sm text-slate-700">
                                <input type="checkbox" {...commun} checked={Boolean(valeurs[f.name])} onChange={e => maj(f.name, e.target.checked)} />
                                {f.label}{f.required && <span aria-hidden> *</span>}
                            </label>
                        ) : (
                            <>
                                <label className="label" htmlFor={id}>{f.label}{f.required && <span aria-hidden> *</span>}</label>
                                {f.type === 'textarea' ? (
                                    <textarea {...commun} className="input" rows={4} placeholder={f.placeholder}
                                              value={String(valeurs[f.name] ?? '')} onChange={e => maj(f.name, e.target.value)} />
                                ) : f.type === 'select' ? (
                                    <select {...commun} className="input" value={String(valeurs[f.name] ?? '')} onChange={e => maj(f.name, e.target.value)}>
                                        <option value="">Choisir…</option>
                                        {(f.options ?? []).map(o => <option key={o} value={o}>{o}</option>)}
                                    </select>
                                ) : (
                                    <input {...commun} className="input" type={f.type === 'number' ? 'number' : f.type === 'email' ? 'email' : 'text'}
                                           placeholder={f.placeholder} value={String(valeurs[f.name] ?? '')}
                                           onChange={e => maj(f.name, e.target.value)} />
                                )}
                            </>
                        )}
                        {erreur && <p id={`${id}-err`} role="alert" className="text-xs text-red-600 mt-1">{erreur}</p>}
                    </div>
                );
            })}

            {erreurEnvoi && <p role="alert" className="text-sm text-red-600">{erreurEnvoi}</p>}
            <button type="submit" className="btn-primary" disabled={disabled || envoiEnCours}>
                {envoiEnCours ? 'Envoi…' : config.submit_label || 'Envoyer'}
            </button>
        </form>
    );
}
