/** Champs de configuration affichés dans le panneau latéral, selon le type du nœud. */

export interface FieldSpec {
    key: string;
    label: string;
    kind: 'text' | 'number' | 'boolean' | 'select' | 'textarea' | 'list';
    options?: { value: string; label: string }[];
    placeholder?: string;
    help?: string;
    mono?: boolean;
}

export const TRIGGER_FIELDS: Record<string, FieldSpec[]> = {
    webhook: [],
    schedule: [],   // rythme choisi avec ScheduleBuilder (écrit config.cron)
    gmail: [
        { key: 'filter_from', label: 'Expéditeur contient', kind: 'text', placeholder: 'client@exemple.fr' },
        { key: 'filter_label', label: 'Libellé Gmail (optionnel)', kind: 'text', placeholder: 'Clients', help: 'Nom d’un de vos libellés, ou INBOX, STARRED, IMPORTANT…' },
        { key: 'keyword', label: 'Mot-clé (sujet ou contenu)', kind: 'text' },
        { key: 'filter_subject', label: 'Sujet contient', kind: 'text' },
        { key: 'max_results', label: 'Emails traités par vérification', kind: 'number', help: 'Les suivants sont traités à la vérification suivante.' },
    ],
    google_sheets: [
        { key: 'spreadsheet_id', label: 'ID du classeur', kind: 'text', help: 'Visible dans l’URL de Google Sheets, entre /d/ et /edit.' },
        { key: 'sheet_name', label: 'Onglet (vide = le premier)', kind: 'text', placeholder: 'Feuille 1' },
        { key: 'header_row', label: 'La première ligne contient les noms de colonnes', kind: 'boolean' },
        { key: 'process_existing', label: 'Traiter aussi les lignes déjà présentes à l’activation', kind: 'boolean' },
        { key: 'max_rows', label: 'Lignes traitées par vérification', kind: 'number', help: 'Les nouvelles lignes doivent être ajoutées à la fin de la feuille.' },
    ],
    telegram: [
        { key: 'allowed_chat_id', label: 'Chat autorisé (optionnel)', kind: 'text', placeholder: '123456789' },
        { key: 'keyword_filter', label: 'Le message commence par (optionnel)', kind: 'text', placeholder: '/devis' },
        { key: 'skip_pending', label: 'Ignorer les messages reçus avant l’activation', kind: 'boolean' },
    ],
    email_imap: [
        { key: 'host', label: 'Serveur IMAP', kind: 'text', placeholder: 'imap.exemple.fr' },
        { key: 'port', label: 'Port', kind: 'number' },
        { key: 'ssl', label: 'Connexion SSL', kind: 'boolean' },
        { key: 'folder', label: 'Dossier', kind: 'text' },
        { key: 'filter_from', label: 'Expéditeur contient', kind: 'text' },
        { key: 'filter_subject', label: 'Sujet contient', kind: 'text' },
        { key: 'mark_as_read', label: 'Marquer comme lu', kind: 'boolean' },
    ],
};

/** Types de trigger qui interrogent une source à intervalle régulier. */
export const POLLING_TRIGGERS = new Set(['gmail', 'telegram', 'email_imap', 'google_sheets']);

/** Triggers dont l'intervalle se règle en minutes (quotas d'API : minimum une minute). */
export const TRIGGERS_EN_MINUTES = new Set(['gmail', 'google_sheets']);

export const STEP_FIELDS: Record<string, FieldSpec[]> = {
    llm: [
        {
            key: 'provider', label: 'Fournisseur IA', kind: 'select',
            options: [{ value: 'groq', label: 'Groq' }, { value: 'gemini', label: 'Google Gemini' }, { value: 'ollama', label: 'Ollama (local)' }],
        },
        { key: 'model', label: 'Modèle', kind: 'text', placeholder: 'openai/gpt-oss-20b', help: 'Un modèle disponible chez le fournisseur (ex. Groq : openai/gpt-oss-20b).' },
        { key: 'temperature', label: 'Température', kind: 'number', help: '0 = précis, 1 = créatif' },
        { key: 'keep_input', label: 'Conserver les données de l’étape précédente', kind: 'boolean', help: 'Recommandé : la date, l’expéditeur ou le sujet d’un email restent disponibles après l’analyse de l’IA.' },
    ],
    condition: [
        { key: 'expression', label: 'Expression', kind: 'text', mono: true, placeholder: 'urgent == true', help: 'Les liens sortants prennent la valeur « true » ou « false ».' },
        { key: 'true_label', label: 'Libellé « vrai »', kind: 'text' },
        { key: 'false_label', label: 'Libellé « faux »', kind: 'text' },
    ],
    http_request: [
        {
            key: 'method', label: 'Méthode', kind: 'select',
            options: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map(m => ({ value: m, label: m })),
        },
        { key: 'url', label: 'URL', kind: 'text', placeholder: 'https://api.exemple.fr/endpoint' },
        { key: 'body_template', label: 'Corps (modèle)', kind: 'textarea', mono: true },
    ],
    send_email: [
        { key: 'to', label: 'Destinataire', kind: 'text', placeholder: 'equipe@exemple.fr' },
        { key: 'subject_template', label: 'Sujet', kind: 'text' },
        { key: 'body_template', label: 'Message', kind: 'textarea', help: 'Variables : {{champ}}' },
        { key: 'html', label: 'Corps en HTML', kind: 'boolean' },
    ],
    send_telegram: [
        { key: 'chat_id', label: 'Chat', kind: 'text', placeholder: '123456789' },
        { key: 'message_template', label: 'Message', kind: 'textarea', help: 'Variables : {{champ}}' },
    ],
    sheets_append: [
        { key: 'spreadsheet_id', label: 'ID du classeur', kind: 'text', help: 'Visible dans l’URL de Google Sheets' },
        { key: 'sheet_name', label: 'Feuille', kind: 'text' },
        { key: 'columns', label: 'Colonnes (séparées par des virgules)', kind: 'list', placeholder: 'from, subject, date, summary' },
    ],
    transform: [],
    set_data: [],
    ml_prediction: [],
};

/** Types de step qui utilisent un credential (clé API, SMTP, token de bot, compte Google). */
export const STEPS_WITH_CREDENTIAL = new Set(['llm', 'send_email', 'send_telegram', 'sheets_append']);
export const TRIGGERS_WITH_CREDENTIAL = new Set(['gmail', 'telegram', 'email_imap', 'google_sheets']);

/** Type de credential attendu par chaque bloc (sert à filtrer la liste proposée dans le panneau). */
export const CREDENTIAL_TYPES: Record<string, string[]> = {
    gmail: ['google_oauth'], google_sheets: ['google_oauth'], sheets_append: ['google_oauth'],
    telegram: ['telegram'], send_telegram: ['telegram'],
    email_imap: ['imap'], send_email: ['smtp'],
    llm: ['llm'],
};

/** Blocs qui ne peuvent pas fonctionner sans credential (le LLM peut utiliser la clé du serveur). */
export const CREDENTIAL_REQUIS = new Set(['gmail', 'google_sheets', 'telegram', 'email_imap', 'sheets_append', 'send_email', 'send_telegram']);
