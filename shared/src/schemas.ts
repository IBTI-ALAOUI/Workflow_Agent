import { z } from 'zod';

// ─── Auth ─────────────────────────────────────────────────────────────────────

export const RegisterSchema = z.object({
    email: z.string().email('Email invalide'),
    password: z.string().min(8, 'Le mot de passe doit contenir au moins 8 caractères'),
});

export const LoginSchema = z.object({
    email: z.string().email('Email invalide'),
    password: z.string().min(1, 'Mot de passe requis'),
});

// ─── Workflow ─────────────────────────────────────────────────────────────────

export const CreateWorkflowSchema = z.object({
    name: z.string().min(1, 'Nom requis').max(100),
    description: z.string().max(500).optional(),
});

export const UpdateWorkflowSchema = CreateWorkflowSchema.partial();

// ─── Trigger configs ──────────────────────────────────────────────────────────

export const TelegramTriggerConfigSchema = z.object({
    allowed_chat_id: z.string().optional(),
    keyword_filter: z.string().optional(),
    skip_pending: z.boolean().optional(),
});

export const EmailImapTriggerConfigSchema = z.object({
    host: z.string().min(1, 'Hôte IMAP requis'),
    port: z.number().int().min(1).max(65535),
    ssl: z.boolean(),
    folder: z.string().default('INBOX'),
    filter_from: z.string().optional(),
    filter_subject: z.string().optional(),
    mark_as_read: z.boolean().default(true),
});

export const WebhookTriggerConfigSchema = z.object({
    secret: z.string().optional(), // généré par le backend
});

export const ScheduleTriggerConfigSchema = z.object({
    cron: z.string().min(1, 'Expression cron requise'),
});

export const GmailTriggerConfigSchema = z.object({
    filter_from: z.string().optional(),
    filter_subject: z.string().optional(),
    filter_label: z.string().optional(),
    keyword: z.string().optional(),
    max_results: z.number().int().min(1).max(50).optional(),
});

export const GoogleSheetsTriggerConfigSchema = z.object({
    spreadsheet_id: z.string().min(1, 'Identifiant du classeur requis'),
    sheet_name: z.string().optional(),
    header_row: z.boolean().optional(),
    process_existing: z.boolean().optional(),
    max_rows: z.number().int().min(1).max(100).optional(),
});

export const TriggerConfigSchema = z.discriminatedUnion('type', [
    z.object({ type: z.literal('telegram'), config: TelegramTriggerConfigSchema }),
    z.object({ type: z.literal('email_imap'), config: EmailImapTriggerConfigSchema }),
    z.object({ type: z.literal('webhook'), config: WebhookTriggerConfigSchema }),
    z.object({ type: z.literal('schedule'), config: ScheduleTriggerConfigSchema }),
    z.object({ type: z.literal('gmail'), config: GmailTriggerConfigSchema }),
    z.object({ type: z.literal('google_sheets'), config: GoogleSheetsTriggerConfigSchema }),
]);

export const CreateTriggerSchema = z.object({
    name: z.string().min(1, 'Nom requis').max(100),
    type: z.enum(['telegram', 'email_imap', 'webhook', 'schedule', 'gmail', 'google_sheets']),
    config: z.record(z.unknown()),
    credential_id: z.string().uuid().optional().nullable(),
    enabled: z.boolean().default(true),
    poll_interval_seconds: z.number().int().min(10).default(60),
    position_x: z.number().default(100),
    position_y: z.number().default(100),
});

export const UpdateTriggerSchema = CreateTriggerSchema.partial();

// ─── Agent configs ────────────────────────────────────────────────────────────

export const LlmAgentConfigSchema = z.object({
    provider: z.enum(['groq', 'gemini', 'ollama']),
    model: z.string().min(1),
    temperature: z.number().min(0).max(2).default(0.7),
    max_tokens: z.number().int().min(1).max(32000).default(1000),
});

export const HttpRequestAgentConfigSchema = z.object({
    url: z.string().url('URL invalide'),
    method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']).default('GET'),
    headers: z.record(z.string()).optional(),
    body_template: z.string().optional(),
});

export const SendTelegramAgentConfigSchema = z.object({
    chat_id: z.string().min(1, 'Chat ID requis'),
    message_template: z.string().min(1, 'Modèle de message requis'),
});

export const SendEmailAgentConfigSchema = z.object({
    to: z.string().email('Email destinataire invalide'),
    subject_template: z.string().min(1, 'Sujet requis'),
    body_template: z.string().min(1, 'Corps requis'),
    html: z.boolean().default(false),
});

export const ConditionAgentConfigSchema = z.object({
    expression: z.string().min(1, 'Expression requise'),
    true_label: z.string().default('Vrai'),
    false_label: z.string().default('Faux'),
});

export const SheetsAppendAgentConfigSchema = z.object({
    spreadsheet_id: z.string().min(1, 'ID du classeur requis'),
    sheet_name: z.string().optional(),
    columns: z.array(z.string().min(1)).min(1, 'Au moins une colonne est requise'),
});

export const CreateAgentSchema = z.object({
    name: z.string().min(1, 'Nom requis').max(100),
    type: z.enum(['llm', 'http_request', 'send_telegram', 'send_email', 'condition', 'transform', 'sheets_append', 'set_data', 'ml_prediction']),
    instructions: z.string().max(10000).optional().nullable(),
    config: z.record(z.unknown()),
    credential_id: z.string().uuid().optional().nullable(),
    input_template: z.string().max(2000).optional().nullable(),
    schema_output: z.record(z.unknown()).optional().nullable(), // JSON Schema de sortie
    timeout_seconds: z.number().int().min(1).max(300).default(30),
    max_retries: z.number().int().min(0).max(10).default(2),
    enabled: z.boolean().default(true),
    position_x: z.number().default(300),
    position_y: z.number().default(100),
});

export const UpdateAgentSchema = CreateAgentSchema.partial();

// ─── Edge ─────────────────────────────────────────────────────────────────────

export const CreateEdgeSchema = z.object({
    source_type: z.enum(['trigger', 'agent']),
    source_id: z.string().uuid(),
    target_agent_id: z.string().uuid(),
    condition: z.string().optional().nullable(),
    sort_order: z.number().int().default(0),
});

// ─── Credential ───────────────────────────────────────────────────────────────

export const CreateCredentialSchema = z.object({
    name: z.string().min(1, 'Nom requis').max(100),
    type: z.enum(['telegram', 'imap', 'llm', 'http', 'smtp', 'google_oauth']),
    data: z.record(z.unknown()),
});

export const UpdateCredentialSchema = CreateCredentialSchema.partial();

// ─── Save Graph (atomic) ─────────────────────────────────────────────────────

export const SaveGraphSchema = z.object({
    triggers: z.array(
        z.object({
            id: z.string().uuid().optional(),
            name: z.string().min(1),
            type: z.enum(['telegram', 'email_imap', 'webhook', 'schedule', 'gmail', 'google_sheets']),
            config: z.record(z.unknown()),
            credential_id: z.string().uuid().optional().nullable(),
            enabled: z.boolean().default(true),
            poll_interval_seconds: z.number().int().min(10).default(60),
            position_x: z.number(),
            position_y: z.number(),
        })
    ),
    agents: z.array(
        z.object({
            id: z.string().uuid().optional(),
            name: z.string().min(1),
            type: z.enum(['llm', 'http_request', 'send_telegram', 'send_email', 'condition', 'transform', 'sheets_append', 'set_data', 'ml_prediction']),
            instructions: z.string().optional().nullable(),
            config: z.record(z.unknown()),
            credential_id: z.string().uuid().optional().nullable(),
            input_template: z.string().optional().nullable(),
            schema_output: z.record(z.unknown()).optional().nullable(),
            timeout_seconds: z.number().int().min(1).max(300).default(30),
            max_retries: z.number().int().min(0).max(10).default(2),
            enabled: z.boolean().default(true),
            position_x: z.number(),
            position_y: z.number(),
        })
    ),
    edges: z.array(
        z.object({
            source_type: z.enum(['trigger', 'agent']),
            source_id: z.string(),
            target_agent_id: z.string(),
            condition: z.string().optional().nullable(),
            sort_order: z.number().int().default(0),
        })
    ),
});

export type RegisterInput = z.infer<typeof RegisterSchema>;
export type LoginInput = z.infer<typeof LoginSchema>;
export type CreateWorkflowInput = z.infer<typeof CreateWorkflowSchema>;
export type CreateTriggerInput = z.infer<typeof CreateTriggerSchema>;
export type CreateAgentInput = z.infer<typeof CreateAgentSchema>;
export type CreateEdgeInput = z.infer<typeof CreateEdgeSchema>;
export type CreateCredentialInput = z.infer<typeof CreateCredentialSchema>;
export type SaveGraphInput = z.infer<typeof SaveGraphSchema>;
