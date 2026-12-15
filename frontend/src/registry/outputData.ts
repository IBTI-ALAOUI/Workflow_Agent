/**
 * Logique pure du registre de composants (sans React) :
 * transforme les sorties d'un agent en modèles de données pour le tableau, la carte et le graphique,
 * suggère un composant d'après le schéma de sortie, et valide les formulaires.
 */

// ─── Types ─────────────────────────────────────────────────────────────────────

export type OutputComponentType = 'table' | 'card' | 'chart';

/** Association « sortie d'un agent -> composant » enregistrée avec l'agent. */
export interface ComponentSpec {
    type: OutputComponentType;
    props?: Record<string, unknown>;
}

export type Output = Record<string, unknown>;

const MAX_COLONNES = 12;

const estObjet = (v: unknown): v is Record<string, unknown> =>
    typeof v === 'object' && v !== null && !Array.isArray(v);

const estScalaire = (v: unknown): boolean =>
    v === null || ['string', 'number', 'boolean'].includes(typeof v);

/** Lit une propriété de liste de chaînes (ex. columns) saisie dans l'éditeur. */
export function listeDeChaines(v: unknown): string[] {
    if (Array.isArray(v)) return v.map(String).map(s => s.trim()).filter(Boolean);
    if (typeof v === 'string') return v.split(',').map(s => s.trim()).filter(Boolean);
    return [];
}

/** Texte affichable pour n'importe quelle valeur : jamais de HTML, les objets sont sérialisés en JSON. */
export function texte(v: unknown): string {
    if (v === null || v === undefined) return '';
    if (typeof v === 'string') return v;
    if (typeof v === 'number' || typeof v === 'boolean') return String(v);
    try { return JSON.stringify(v); } catch { return String(v); }
}

/** Lignes d'une sortie : le tableau désigné par rows_key s'il existe, sinon la sortie elle-même. */
function lignesDe(output: Output, rowsKey: string | undefined): Output[] {
    if (!rowsKey) return [output];
    const valeur = output[rowsKey];
    if (!Array.isArray(valeur)) return [];
    return valeur.map(v => (estObjet(v) ? v : { valeur: v }));
}

function colonnesDe(lignes: Output[], demandees: string[]): string[] {
    if (demandees.length) return demandees;
    const vues = new Set<string>();
    for (const l of lignes) for (const k of Object.keys(l)) vues.add(k);
    return [...vues].slice(0, MAX_COLONNES);
}

// ─── Tableau ───────────────────────────────────────────────────────────────────

export interface TableModel { columns: string[]; rows: Output[] }

/** Une ligne par sortie (ou par élément du tableau rows_key). Les sorties les plus récentes sont en premier. */
export function modeleTableau(outputs: Output[], props: Record<string, unknown> = {}): TableModel {
    const rowsKey = typeof props.rows_key === 'string' && props.rows_key ? props.rows_key : undefined;
    const rows = outputs.flatMap(o => lignesDe(o, rowsKey));
    return { columns: colonnesDe(rows, listeDeChaines(props.columns)), rows };
}

// ─── Carte ─────────────────────────────────────────────────────────────────────

export interface CardModel { title: string | null; fields: { label: string; value: unknown }[] }

/** La carte montre la sortie la plus récente. */
export function modeleCarte(outputs: Output[], props: Record<string, unknown> = {}): CardModel | null {
    const sortie = outputs[0];
    if (!sortie) return null;
    const titleKey = typeof props.title_field === 'string' ? props.title_field : '';
    const demandes = listeDeChaines(props.fields);
    const cles = (demandes.length ? demandes : Object.keys(sortie)).filter(k => k !== titleKey);
    return {
        title: titleKey && sortie[titleKey] != null ? texte(sortie[titleKey]) : null,
        fields: cles.map(k => ({ label: k, value: sortie[k] })),
    };
}

// ─── Graphique ─────────────────────────────────────────────────────────────────

export interface ChartModel {
    kind: 'bar' | 'line';
    xKey: string;
    yKeys: string[];
    data: Output[];
}

/**
 * Points du graphique, du plus ancien au plus récent (les sorties arrivent des plus récentes aux plus anciennes).
 * Sans x_key, l'axe horizontal numérote les points ; sans y_keys, toutes les valeurs numériques sont tracées.
 */
export function modeleGraphique(outputs: Output[], props: Record<string, unknown> = {}): ChartModel | null {
    const rowsKey = typeof props.rows_key === 'string' && props.rows_key ? props.rows_key : undefined;
    const lignes = (rowsKey ? outputs.flatMap(o => lignesDe(o, rowsKey)) : [...outputs].reverse());
    if (lignes.length === 0) return null;

    const xDemandee = typeof props.x_key === 'string' ? props.x_key : '';
    const xKey = xDemandee || '#';
    const yDemandees = listeDeChaines(props.y_keys);
    const numeriques = (l: Output) => Object.keys(l).filter(k => typeof l[k] === 'number' && k !== xDemandee);
    const yKeys = yDemandees.length ? yDemandees : [...new Set(lignes.flatMap(numeriques))].slice(0, 6);
    if (yKeys.length === 0) return null;

    const data = lignes.map((l, i) => {
        const point: Output = { [xKey]: xDemandee ? texte(l[xDemandee]) : String(i + 1) };
        for (const k of yKeys) {
            const n = Number(l[k]);
            point[k] = Number.isFinite(n) ? n : null;   // une valeur absente ou non numérique laisse un trou
        }
        return point;
    });
    return { kind: props.kind === 'line' ? 'line' : 'bar', xKey, yKeys, data };
}

// ─── Suggestion d'après le schéma de sortie ────────────────────────────────────

type Schema = { type?: string; properties?: Record<string, Schema>; items?: Schema } | null | undefined;

/**
 * Propose un composant d'après le schéma de sortie JSON de l'agent :
 *  - une propriété liste d'objets  -> tableau de cette liste
 *  - au moins 2 propriétés numériques -> graphique
 *  - sinon une propriété scalaire -> carte
 */
export function suggererComposant(schema: Schema): ComponentSpec | null {
    const proprietes = schema?.properties;
    if (!proprietes) return null;
    const entrees = Object.entries(proprietes);

    const liste = entrees.find(([, s]) => s?.type === 'array' && s.items?.type === 'object');
    if (liste) return { type: 'table', props: { rows_key: liste[0], columns: Object.keys(liste[1]?.items?.properties ?? {}) } };

    const nombres = entrees.filter(([, s]) => s?.type === 'number' || s?.type === 'integer').map(([k]) => k);
    if (nombres.length >= 2) return { type: 'chart', props: { kind: 'bar', y_keys: nombres } };

    if (entrees.length > 0) return { type: 'card', props: { fields: entrees.map(([k]) => k) } };
    return null;
}

// ─── Formulaire ────────────────────────────────────────────────────────────────

export type FormFieldType = 'text' | 'textarea' | 'number' | 'email' | 'select' | 'checkbox';

export interface FormField {
    name: string;
    label: string;
    type: FormFieldType;
    required?: boolean;
    options?: string[];
    placeholder?: string;
}

/** Configuration du composant formulaire, rangée dans la config du trigger « formulaire ». */
export interface FormConfig {
    title?: string;
    description?: string;
    submit_label?: string;
    fields: FormField[];
}

/** Formulaire proposé quand rien n'est configuré : un simple message. */
export const FORMULAIRE_PAR_DEFAUT: FormConfig = {
    fields: [{ name: 'text', label: 'Message', type: 'textarea', required: true }],
};

export function configFormulaire(configTrigger: Record<string, unknown> | undefined): FormConfig {
    const brut = configTrigger?.form;
    if (!estObjet(brut) || !Array.isArray(brut.fields) || brut.fields.length === 0) return FORMULAIRE_PAR_DEFAUT;
    return brut as unknown as FormConfig;
}

export type FormValues = Record<string, string | boolean>;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Erreurs par champ (en français) ; objet vide si tout est valide. */
export function validerFormulaire(fields: FormField[], valeurs: FormValues): Record<string, string> {
    const erreurs: Record<string, string> = {};
    for (const f of fields) {
        const v = valeurs[f.name];
        const vide = v === undefined || v === '' || v === false;
        if (f.required && vide) { erreurs[f.name] = 'Ce champ est requis'; continue; }
        if (v === undefined || v === '') continue;
        if (f.type === 'email' && !EMAIL.test(String(v))) erreurs[f.name] = 'Adresse email invalide';
        if (f.type === 'number' && !Number.isFinite(Number(v))) erreurs[f.name] = 'Nombre invalide';
        if (f.type === 'select' && f.options && !f.options.includes(String(v))) erreurs[f.name] = 'Choix invalide';
    }
    return erreurs;
}

/** Données envoyées au workflow : nombres convertis, cases à cocher en booléens, champs vides omis. */
export function construirePayload(fields: FormField[], valeurs: FormValues): Record<string, unknown> {
    const payload: Record<string, unknown> = {};
    for (const f of fields) {
        const v = valeurs[f.name];
        if (f.type === 'checkbox') payload[f.name] = Boolean(v);
        else if (v === undefined || v === '') continue;
        else payload[f.name] = f.type === 'number' ? Number(v) : String(v).trim();
    }
    return payload;
}
