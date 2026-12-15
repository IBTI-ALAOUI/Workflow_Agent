/** Éditeur du composant formulaire : les champs affichés par la page « Formulaire » du workflow. */
import { Plus, Trash2 } from 'lucide-react';
import type { FormConfig, FormField, FormFieldType } from '../registry/outputData';

const TYPES: { value: FormFieldType; label: string }[] = [
    { value: 'text', label: 'Texte' },
    { value: 'textarea', label: 'Texte long' },
    { value: 'email', label: 'Email' },
    { value: 'number', label: 'Nombre' },
    { value: 'select', label: 'Liste de choix' },
    { value: 'checkbox', label: 'Case à cocher' },
];

/** Identifiant technique proposé à partir du libellé (« Adresse e-mail » -> « adresse_e_mail »). */
export function nomDepuisLibelle(libelle: string): string {
    const base = libelle.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
        .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    return /^[0-9]/.test(base) ? `_${base}` : base;
}

export function FormBuilder({ value, onChange }: { value?: FormConfig; onChange: (v: FormConfig | undefined) => void }) {
    const config: FormConfig = value ?? { fields: [] };
    const maj = (patch: Partial<FormConfig>) => onChange({ ...config, ...patch });
    const majChamp = (i: number, patch: Partial<FormField>) =>
        maj({ fields: config.fields.map((f, j) => (j === i ? { ...f, ...patch } : f)) });

    return (
        <fieldset className="space-y-3 border border-slate-200 rounded-lg p-3">
            <legend className="px-1 text-sm font-medium text-slate-700">Formulaire de saisie</legend>
            <p className="text-xs text-slate-400">
                Affiché sur la page « Formulaire » du workflow : l’envoi lance le workflow avec ces données.
                Sans champ, un simple message est proposé.
            </p>

            <div>
                <label className="label" htmlFor="form-titre">Titre</label>
                <input id="form-titre" className="input" value={config.title ?? ''} onChange={e => maj({ title: e.target.value })} />
            </div>
            <div>
                <label className="label" htmlFor="form-bouton">Texte du bouton</label>
                <input id="form-bouton" className="input" placeholder="Envoyer" value={config.submit_label ?? ''}
                       onChange={e => maj({ submit_label: e.target.value })} />
            </div>

            {config.fields.map((f, i) => (
                <div key={i} className="rounded-lg bg-slate-50 p-3 space-y-2">
                    <div className="flex gap-2">
                        <input className="input" aria-label={`Libellé du champ ${i + 1}`} placeholder="Libellé" value={f.label}
                               onChange={e => {
                                   const libelle = e.target.value;
                                   // Le nom suit le libellé tant qu'il n'a pas été personnalisé
                                   const suit = f.name === '' || f.name === nomDepuisLibelle(f.label);
                                   majChamp(i, { label: libelle, ...(suit ? { name: nomDepuisLibelle(libelle) } : {}) });
                               }} />
                        <button onClick={() => maj({ fields: config.fields.filter((_, j) => j !== i) })}
                                className="btn-ghost btn-sm p-1.5" aria-label={`Supprimer le champ ${f.label || i + 1}`}>
                            <Trash2 className="w-3.5 h-3.5" />
                        </button>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                        <input className="input font-mono text-xs" aria-label={`Nom technique du champ ${i + 1}`} placeholder="nom_technique"
                               value={f.name} onChange={e => majChamp(i, { name: e.target.value })} />
                        <select className="input" aria-label={`Type du champ ${i + 1}`} value={f.type}
                                onChange={e => majChamp(i, { type: e.target.value as FormFieldType })}>
                            {TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                        </select>
                    </div>
                    {f.type === 'select' && (
                        <input className="input" aria-label={`Choix du champ ${i + 1}`} placeholder="Choix séparés par des virgules"
                               value={(f.options ?? []).join(', ')}
                               onChange={e => majChamp(i, { options: e.target.value.split(',').map(s => s.trim()).filter(Boolean) })} />
                    )}
                    <label className="flex items-center gap-2 text-xs text-slate-600">
                        <input type="checkbox" checked={Boolean(f.required)} onChange={e => majChamp(i, { required: e.target.checked })} />
                        Obligatoire
                    </label>
                </div>
            ))}

            <div className="flex gap-2 flex-wrap">
                <button onClick={() => maj({ fields: [...config.fields, { name: '', label: '', type: 'text' }] })} className="btn-secondary btn-sm">
                    <Plus className="w-3.5 h-3.5" /> Ajouter un champ
                </button>
                {config.fields.length > 0 && (
                    <button onClick={() => onChange(undefined)} className="btn-ghost btn-sm">Revenir au message simple</button>
                )}
            </div>
        </fieldset>
    );
}
