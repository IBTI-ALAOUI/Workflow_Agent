/**
 * Logique pure de l'éditeur visuel (sans React) :
 * conversion entre la définition JSON d'un workflow ({ id, nom, actif, trigger, steps[] })
 * et le graphe React Flow (nœuds + liens), détection de cycle, validation.
 */
import type { Edge, Node } from 'reactflow';
import type { ComponentSpec } from '../registry/outputData';
import { CREDENTIAL_REQUIS, TRIGGERS_EN_MINUTES } from './fields';

// ─── Types de la définition (JSON échangé avec GET/PUT /workflows/:id/definition) ───

export interface TriggerDef {
    id?: string;
    type: string;
    nom: string;
    config: Record<string, unknown>;
    credential_id?: string | null;
    enabled?: boolean;
    poll_interval_seconds?: number;
    position_x?: number;
    position_y?: number;
}

export interface StepDef {
    id?: string;
    /** Calculé par le serveur : « agent » (LLM) ou « action ». Jamais envoyé. */
    kind?: 'agent' | 'action';
    type: string;
    nom: string;
    prompt?: string | null;
    config?: Record<string, unknown>;
    credential_id?: string | null;
    input_template?: string | null;
    output_schema?: Record<string, unknown> | null;
    /** Composant du registre React qui affiche la sortie de ce step (tableau, carte, graphique). */
    output_component?: ComponentSpec | null;
    timeout_seconds?: number;
    max_retries?: number;
    enabled?: boolean;
    position_x?: number;
    position_y?: number;
    /** Ids des éléments (trigger ou steps) dont ce step reçoit la sortie. */
    after?: string[];
    /** Branche qui active chaque lien entrant, indexée par id de la source (ex. { "id-condition": "true" }). */
    conditions?: Record<string, string>;
}

export interface WorkflowDefinition {
    id: string;
    nom: string;
    description?: string | null;
    actif: boolean;
    trigger: TriggerDef | null;
    steps: StepDef[];
}

// ─── Données portées par les nœuds React Flow ──────────────────────────────────

export type TriggerNodeData = { kind: 'trigger'; def: TriggerDef; lastStatus?: string };
export type StepNodeData = { kind: 'step'; def: StepDef; lastStatus?: string };
export type EditorNodeData = TriggerNodeData | StepNodeData;
export type EditorNode = Node<EditorNodeData>;
export type EditorEdge = Edge<{ condition?: string }>;

export const NODE_TRIGGER = 'trigger';
export const NODE_STEP = 'step';

// ─── Catalogue des blocs ───────────────────────────────────────────────────────

export interface CatalogEntry {
    type: string;
    label: string;
    description: string;
    defaults: Record<string, unknown>;
}

export const TRIGGER_CATALOG: CatalogEntry[] = [
    { type: 'webhook', label: 'Formulaire', description: 'Reçoit les données d’un formulaire (POST /hooks)', defaults: {} },
    { type: 'schedule', label: 'Planification', description: 'Se déclenche à heure fixe ou à intervalle régulier', defaults: { cron: '0 8 * * *' } },
    { type: 'gmail', label: 'Gmail', description: 'Surveille la boîte Gmail', defaults: { filter_from: '', filter_subject: '', max_results: 10 } },
    { type: 'telegram', label: 'Telegram', description: 'Reçoit les messages d’un bot', defaults: { allowed_chat_id: '', keyword_filter: '', skip_pending: false } },
    { type: 'google_sheets', label: 'Google Sheets (nouvelle ligne)', description: 'Détecte les nouvelles lignes d’une feuille', defaults: { spreadsheet_id: '', sheet_name: '', header_row: true, process_existing: false, max_rows: 20 } },
    { type: 'email_imap', label: 'Email IMAP', description: 'Surveille une boîte IMAP', defaults: { host: '', port: 993, ssl: true, folder: 'INBOX', mark_as_read: true } },
];

export const STEP_CATALOG: CatalogEntry[] = [
    { type: 'llm', label: 'Agent IA', description: 'Appel LLM avec prompt et schéma de sortie', defaults: { provider: 'groq', model: 'openai/gpt-oss-20b', temperature: 0.3, max_tokens: 1500, keep_input: true } },
    { type: 'condition', label: 'Condition', description: 'Choisit la branche suivante', defaults: { expression: '', true_label: 'Oui', false_label: 'Non' } },
    { type: 'http_request', label: 'Requête HTTP', description: 'Appelle une URL', defaults: { method: 'POST', url: '' } },
    { type: 'send_email', label: 'Envoyer un email', description: 'Envoi via SMTP', defaults: { to: '', subject_template: '', body_template: '{{text}}' } },
    { type: 'send_telegram', label: 'Envoyer Telegram', description: 'Message vers un chat', defaults: { chat_id: '', message_template: '{{text}}' } },
    { type: 'sheets_append', label: 'Google Sheets (ajouter)', description: 'Ajoute une ligne', defaults: { spreadsheet_id: '', sheet_name: 'Sheet1', columns: [] } },
    { type: 'ml_prediction', label: 'Prédiction ML', description: 'Appelle le service ML', defaults: {} },
];

export const catalogLabel = (type: string): string =>
    [...TRIGGER_CATALOG, ...STEP_CATALOG].find(e => e.type === type)?.label ?? type;

// ─── Création de nœuds ─────────────────────────────────────────────────────────

/** Identifiant provisoire d'un nœud pas encore enregistré : le serveur le remplace par un vrai UUID. */
export const nouvelId = (): string => `new-${globalThis.crypto.randomUUID()}`;

export function nouveauNoeudTrigger(type: string, position: { x: number; y: number }): Node<TriggerNodeData> {
    const entry = TRIGGER_CATALOG.find(e => e.type === type);
    if (!entry) throw new Error(`Type de trigger inconnu : ${type}`);
    const id = nouvelId();
    return {
        id,
        type: NODE_TRIGGER,
        position,
        data: { kind: 'trigger', def: { id, type, nom: entry.label, config: { ...entry.defaults }, enabled: true, poll_interval_seconds: TRIGGERS_EN_MINUTES.has(type) ? 300 : 60 } },
    };
}

export function nouveauNoeudStep(type: string, position: { x: number; y: number }): Node<StepNodeData> {
    const entry = STEP_CATALOG.find(e => e.type === type);
    if (!entry) throw new Error(`Type de step inconnu : ${type}`);
    const id = nouvelId();
    return {
        id,
        type: NODE_STEP,
        position,
        data: {
            kind: 'step',
            def: {
                id, type, nom: entry.label, config: structuredClone(entry.defaults),
                prompt: type === 'llm' ? '' : null, enabled: true, timeout_seconds: 30, max_retries: 2,
            },
        },
    };
}

// ─── Définition -> graphe ──────────────────────────────────────────────────────

export const idLien = (source: string, cible: string): string => `${source}->${cible}`;

export function definitionVersGraphe(def: WorkflowDefinition): { nodes: EditorNode[]; edges: EditorEdge[] } {
    const nodes: EditorNode[] = [];
    const edges: EditorEdge[] = [];

    if (def.trigger?.id) {
        nodes.push({
            id: def.trigger.id,
            type: NODE_TRIGGER,
            position: { x: def.trigger.position_x ?? 60, y: def.trigger.position_y ?? 120 },
            data: { kind: 'trigger', def: def.trigger },
        });
    }

    def.steps.forEach((step, i) => {
        if (!step.id) return;
        nodes.push({
            id: step.id,
            type: NODE_STEP,
            position: { x: step.position_x ?? 360 + 280 * i, y: step.position_y ?? 120 },
            data: { kind: 'step', def: step },
        });
        for (const source of step.after ?? []) {
            const condition = step.conditions?.[source];
            edges.push({
                id: idLien(source, step.id),
                source,
                target: step.id,
                label: condition || undefined,
                data: { condition },
            });
        }
    });
    return { nodes, edges };
}

// ─── Graphe -> définition ──────────────────────────────────────────────────────

/** Ordre topologique des steps (sources avant cibles) ; l'ordre d'origine départage les ex æquo. */
function ordreTopologique(steps: EditorNode[], edges: EditorEdge[]): EditorNode[] {
    const ids = new Set(steps.map(s => s.id));
    const entrants = new Map(steps.map(s => [s.id, 0]));
    for (const e of edges) {
        if (ids.has(e.source) && ids.has(e.target)) entrants.set(e.target, (entrants.get(e.target) ?? 0) + 1);
    }
    const restants = [...steps];
    const resultat: EditorNode[] = [];
    while (restants.length) {
        const i = restants.findIndex(s => (entrants.get(s.id) ?? 0) === 0);
        const [courant] = restants.splice(i === -1 ? 0 : i, 1); // i === -1 : cycle (refusé en amont), on avance quand même
        resultat.push(courant);
        for (const e of edges) {
            if (e.source === courant.id && ids.has(e.target)) entrants.set(e.target, (entrants.get(e.target) ?? 0) - 1);
        }
    }
    return resultat;
}

export function grapheVersDefinition(
    base: Pick<WorkflowDefinition, 'id' | 'nom' | 'description' | 'actif'>,
    nodes: EditorNode[],
    edges: EditorEdge[],
): WorkflowDefinition {
    const triggerNode = nodes.find(n => n.data.kind === 'trigger');
    const trigger: TriggerDef | null = triggerNode
        ? { ...(triggerNode.data.def as TriggerDef), id: triggerNode.id, position_x: Math.round(triggerNode.position.x), position_y: Math.round(triggerNode.position.y) }
        : null;

    const steps = ordreTopologique(nodes.filter(n => n.data.kind === 'step'), edges).map((n): StepDef => {
        const entrants = edges.filter(e => e.target === n.id);
        const conditions: Record<string, string> = {};
        for (const e of entrants) {
            const c = e.data?.condition?.trim();
            if (c) conditions[e.source] = c;
        }
        const { kind: _kind, ...def } = n.data.def as StepDef;   // « kind » est calculé par le serveur
        return {
            ...def,
            id: n.id,
            position_x: Math.round(n.position.x),
            position_y: Math.round(n.position.y),
            // `after` toujours explicite : un tableau vide signifie « aucune entrée », pas « suit le précédent »
            after: entrants.map(e => e.source),
            conditions,
        };
    });

    return { ...base, trigger, steps };
}

// ─── Règles du graphe ──────────────────────────────────────────────────────────

/** Vrai si ajouter source -> cible créerait une boucle (la cible mène déjà à la source). */
export function creeraitCycle(edges: Pick<Edge, 'source' | 'target'>[], source: string, cible: string): boolean {
    if (source === cible) return true;
    const suivants = new Map<string, string[]>();
    for (const e of edges) suivants.set(e.source, [...(suivants.get(e.source) ?? []), e.target]);
    const pile = [cible];
    const vus = new Set<string>();
    while (pile.length) {
        const courant = pile.pop()!;
        if (courant === source) return true;
        if (vus.has(courant)) continue;
        vus.add(courant);
        pile.push(...(suivants.get(courant) ?? []));
    }
    return false;
}

/** Problèmes bloquants ou à signaler avant d'activer un workflow (liste vide = tout est cohérent). */
export function problemesDuGraphe(nodes: EditorNode[], edges: EditorEdge[]): string[] {
    const problemes: string[] = [];
    const trigger = nodes.find(n => n.data.kind === 'trigger');
    if (!trigger) problemes.push('Ajoutez un déclencheur (formulaire, Gmail, Telegram...).');

    for (const n of nodes) {
        if (n.data.kind !== 'step') continue;
        const nom = n.data.def.nom;
        if (!edges.some(e => e.target === n.id)) problemes.push(`« ${nom} » n’est relié à aucune entrée.`);
        if (CREDENTIAL_REQUIS.has(n.data.def.type) && !n.data.def.credential_id) {
            problemes.push(`« ${nom} » : choisissez un credential (menu Connexions pour en créer un).`);
        }
        const config = (n.data.def.config ?? {}) as Record<string, unknown>;
        const requis: Record<string, string[]> = {
            http_request: ['url'], send_email: ['to'], send_telegram: ['chat_id'],
            sheets_append: ['spreadsheet_id'], condition: ['expression'],
        };
        for (const champ of requis[n.data.def.type] ?? []) {
            if (typeof config[champ] !== 'string' || !(config[champ] as string).trim()) {
                problemes.push(`« ${nom} » : le champ « ${champ} » est requis.`);
            }
        }
    }
    if (trigger && CREDENTIAL_REQUIS.has(trigger.data.def.type) && !trigger.data.def.credential_id) {
        problemes.push(`« ${trigger.data.def.nom} » : choisissez un credential (menu Connexions pour en créer un).`);
    }
    if (trigger?.data.def.type === 'webhook') problemes.push(...problemesFormulaire(trigger.data.def.config ?? {}));
    if (trigger?.data.def.type === 'google_sheets') {
        const classeur = (trigger.data.def.config as Record<string, unknown>).spreadsheet_id;
        if (typeof classeur !== 'string' || !classeur.trim()) problemes.push('Le déclencheur Google Sheets a besoin de l’identifiant du classeur.');
    }
    if (trigger?.data.def.type === 'schedule') {
        const cron = (trigger.data.def.config as Record<string, unknown>).cron;
        if (typeof cron !== 'string' || !cron.trim()) problemes.push('Le déclencheur planifié a besoin d’une expression cron.');
    }
    return problemes;
}

/** Vérifie le formulaire configuré sur le trigger « formulaire » (noms uniques et valides, choix renseignés). */
export function problemesFormulaire(config: Record<string, unknown>): string[] {
    const form = config.form as { fields?: { name?: string; label?: string; type?: string; options?: string[] }[] } | undefined;
    if (!form?.fields) return [];
    const problemes: string[] = [];
    const vus = new Set<string>();
    for (const f of form.fields) {
        const nom = (f.name ?? '').trim();
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(nom)) {
            problemes.push(`Formulaire : le nom de champ « ${nom || '(vide)'} » est invalide (lettres, chiffres et _ ; pas d’espace).`);
        } else if (vus.has(nom)) {
            problemes.push(`Formulaire : le champ « ${nom} » est en double.`);
        }
        vus.add(nom);
        if (f.type === 'select' && !(f.options?.length)) problemes.push(`Formulaire : le champ « ${nom || f.label} » (liste) n’a aucun choix.`);
    }
    return problemes;
}

// ─── Modèles ───────────────────────────────────────────────────────────────────

/** Modèle prêt à l'emploi : chaque nouvel email Gmail ajoute une ligne dans un classeur Google Sheets. */
export function modeleGmailVersSheets(): { nodes: [Node<TriggerNodeData>, Node<StepNodeData>]; edges: EditorEdge[] } {
    const declencheur = nouveauNoeudTrigger('gmail', { x: 60, y: 120 });
    declencheur.data.def.nom = 'Gmail — nouveaux emails';
    declencheur.data.def.poll_interval_seconds = 300;   // une vérification toutes les 5 minutes

    const feuille = nouveauNoeudStep('sheets_append', { x: 400, y: 120 });
    feuille.data.def.nom = 'Ajouter à Google Sheets';
    feuille.data.def.config = { spreadsheet_id: '', sheet_name: 'Sheet1', columns: ['date', 'from_name', 'from_email', 'subject', 'snippet'] };

    return {
        nodes: [declencheur, feuille],
        edges: [{ id: idLien(declencheur.id, feuille.id), source: declencheur.id, target: feuille.id, data: {} }],
    };
}

/** Consigne et schéma de l'agent qui classe les emails par importance. */
export const PROMPT_CLASSEMENT_EMAILS = [
    'Tu es un assistant qui trie la boîte mail d\'une personne. Analyse l\'email (expéditeur, sujet, contenu) et réponds UNIQUEMENT avec un objet JSON valide, sans texte autour.',
    '',
    'Champs :',
    '- importance : "urgent" (panne, problème bloquant, délai de moins de 24 h, client mécontent, échéance imminente), "important" (demande d\'un client ou d\'un collègue qui attend une réponse, facture à payer, rendez-vous à confirmer), "normal" (information utile sans action immédiate), "faible" (newsletter, publicité, notification automatique, message sans intérêt).',
    '- category : "client", "facture", "rendez-vous", "newsletter", "notification", "personnel" ou "autre".',
    '- summary : le contenu de l\'email en une phrase courte, en français.',
    '',
    'En cas de doute entre deux niveaux, choisis le plus élevé.',
].join('\n');

export const SCHEMA_CLASSEMENT_EMAILS = {
    type: 'object',
    properties: {
        importance: { type: 'enum', values: ['urgent', 'important', 'normal', 'faible'], required: true },
        category: { type: 'enum', values: ['client', 'facture', 'rendez-vous', 'newsletter', 'notification', 'personnel', 'autre'], required: true },
        summary: { type: 'string', required: true },
    },
};

/**
 * Modèle « Gmail -> agent IA -> Google Sheets » : chaque nouvel email est classé par importance,
 * puis une ligne (date, expéditeur, sujet, importance, catégorie, résumé) est ajoutée dans le classeur.
 */
export function modeleGmailClassementSheets(): { nodes: [Node<TriggerNodeData>, Node<StepNodeData>, Node<StepNodeData>]; edges: EditorEdge[] } {
    const declencheur = nouveauNoeudTrigger('gmail', { x: 60, y: 120 });
    declencheur.data.def.nom = 'Gmail — nouveaux emails';
    declencheur.data.def.poll_interval_seconds = 300;

    const ia = nouveauNoeudStep('llm', { x: 380, y: 120 });
    ia.data.def.nom = 'Classer par importance';
    ia.data.def.prompt = PROMPT_CLASSEMENT_EMAILS;
    ia.data.def.output_schema = structuredClone(SCHEMA_CLASSEMENT_EMAILS) as Record<string, unknown>;
    ia.data.def.config = { ...(ia.data.def.config ?? {}), temperature: 0.1 };
    ia.data.def.timeout_seconds = 60;
    ia.data.def.output_component = { type: 'table', props: { columns: ['subject', 'importance', 'category', 'summary'] } };

    const feuille = nouveauNoeudStep('sheets_append', { x: 720, y: 120 });
    feuille.data.def.nom = 'Ajouter à Google Sheets';
    feuille.data.def.config = {
        spreadsheet_id: '', sheet_name: 'Sheet1',
        columns: ['date', 'from_email', 'subject', 'importance', 'category', 'summary'],
    };

    return {
        nodes: [declencheur, ia, feuille],
        edges: [
            { id: idLien(declencheur.id, ia.id), source: declencheur.id, target: ia.id, data: {} },
            { id: idLien(ia.id, feuille.id), source: ia.id, target: feuille.id, data: {} },
        ],
    };
}
