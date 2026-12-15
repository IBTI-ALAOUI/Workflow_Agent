import { describe, it, expect } from 'vitest';
import {
    TelegramTriggerConfigSchema,
    EmailImapTriggerConfigSchema,
    ScheduleTriggerConfigSchema,
    WebhookTriggerConfigSchema,
    LlmAgentConfigSchema,
    HttpRequestAgentConfigSchema,
    SendTelegramAgentConfigSchema,
    SendEmailAgentConfigSchema,
    ConditionAgentConfigSchema,
    GmailTriggerConfigSchema,
    SheetsAppendAgentConfigSchema,
    CreateTriggerSchema,
    CreateAgentSchema,
    SaveGraphSchema,
} from '../schemas';

// ─── Validation des configurations de triggers ───────────────────────────────

describe('Validation des configs trigger', () => {
    it('valide une config Telegram correcte', () => {
        const result = TelegramTriggerConfigSchema.safeParse({
            allowed_chat_id: '123456',
            keyword_filter: '/start',
        });
        expect(result.success).toBe(true);
    });

    it('valide une config Telegram sans filtres', () => {
        const result = TelegramTriggerConfigSchema.safeParse({});
        expect(result.success).toBe(true);
    });

    it('valide une config Email IMAP correcte', () => {
        const result = EmailImapTriggerConfigSchema.safeParse({
            host: 'imap.gmail.com',
            port: 993,
            ssl: true,
            folder: 'INBOX',
            mark_as_read: true,
        });
        expect(result.success).toBe(true);
    });

    it('rejette une config Email IMAP sans hôte', () => {
        const result = EmailImapTriggerConfigSchema.safeParse({
            port: 993,
            ssl: true,
        });
        expect(result.success).toBe(false);
        if (!result.success) {
            expect(result.error.issues.some(i => i.path.includes('host'))).toBe(true);
        }
    });

    it('rejette une config Email IMAP avec port invalide', () => {
        const result = EmailImapTriggerConfigSchema.safeParse({
            host: 'imap.gmail.com',
            port: 99999,
            ssl: true,
        });
        expect(result.success).toBe(false);
    });

    it('valide une config Schedule avec expression cron', () => {
        const result = ScheduleTriggerConfigSchema.safeParse({ cron: '*/5 * * * *' });
        expect(result.success).toBe(true);
    });

    it('rejette une config Schedule sans cron', () => {
        const result = ScheduleTriggerConfigSchema.safeParse({});
        expect(result.success).toBe(false);
    });

    it('valide une config Webhook (secret optionnel)', () => {
        const result = WebhookTriggerConfigSchema.safeParse({ secret: 'abc123' });
        expect(result.success).toBe(true);
    });

    it('valide un trigger Telegram complet via CreateTriggerSchema', () => {
        const result = CreateTriggerSchema.safeParse({
            name: 'Mon trigger Telegram',
            type: 'telegram',
            config: { allowed_chat_id: '123' },
            enabled: true,
            poll_interval_seconds: 30,
        });
        expect(result.success).toBe(true);
    });

    it('rejette un trigger sans nom', () => {
        const result = CreateTriggerSchema.safeParse({
            type: 'telegram',
            config: {},
        });
        expect(result.success).toBe(false);
    });

    it('valide une config Gmail avec filtres', () => {
        const result = GmailTriggerConfigSchema.safeParse({
            filter_from: 'alerts@',
            filter_subject: 'urgent',
            max_results: 10,
        });
        expect(result.success).toBe(true);
    });

    it('valide un trigger Gmail via CreateTriggerSchema', () => {
        const result = CreateTriggerSchema.safeParse({
            name: 'Nouveaux emails',
            type: 'gmail',
            config: { filter_from: '' },
            credential_id: '11111111-1111-1111-1111-111111111111',
            poll_interval_seconds: 120,
        });
        expect(result.success).toBe(true);
    });

    it('rejette une config Gmail avec max_results hors limite', () => {
        expect(GmailTriggerConfigSchema.safeParse({ max_results: 0 }).success).toBe(false);
        expect(GmailTriggerConfigSchema.safeParse({ max_results: 99 }).success).toBe(false);
    });

    it('rejette un trigger avec poll_interval trop court', () => {
        const result = CreateTriggerSchema.safeParse({
            name: 'Test',
            type: 'telegram',
            config: {},
            poll_interval_seconds: 5, // minimum 10
        });
        expect(result.success).toBe(false);
    });
});

// ─── Validation des configurations d'agents ───────────────────────────────────

describe('Validation des configs agent', () => {
    it('valide une config LLM Groq', () => {
        const result = LlmAgentConfigSchema.safeParse({
            provider: 'groq',
            model: 'mixtral-8x7b-32768',
            temperature: 0.7,
            max_tokens: 1000,
        });
        expect(result.success).toBe(true);
    });

    it('valide une config LLM Gemini', () => {
        const result = LlmAgentConfigSchema.safeParse({
            provider: 'gemini',
            model: 'gemini-1.5-flash',
        });
        expect(result.success).toBe(true);
    });

    it('valide une config LLM Ollama', () => {
        const result = LlmAgentConfigSchema.safeParse({
            provider: 'ollama',
            model: 'llama3',
        });
        expect(result.success).toBe(true);
    });

    it('rejette une config LLM avec provider invalide', () => {
        const result = LlmAgentConfigSchema.safeParse({
            provider: 'openai', // non supporté
            model: 'gpt-4',
        });
        expect(result.success).toBe(false);
    });

    it('rejette une config LLM avec température hors range', () => {
        const result = LlmAgentConfigSchema.safeParse({
            provider: 'groq',
            model: 'mixtral-8x7b-32768',
            temperature: 3.0, // max 2
        });
        expect(result.success).toBe(false);
    });

    it('valide une config HTTP Request', () => {
        const result = HttpRequestAgentConfigSchema.safeParse({
            url: 'https://api.example.com/webhook',
            method: 'POST',
            headers: { 'X-Custom': 'value' },
            body_template: '{"message": "{{text}}"}',
        });
        expect(result.success).toBe(true);
    });

    it('rejette une config HTTP Request avec URL invalide', () => {
        const result = HttpRequestAgentConfigSchema.safeParse({
            url: 'pas-une-url',
            method: 'GET',
        });
        expect(result.success).toBe(false);
    });

    it('valide une config Send Telegram', () => {
        const result = SendTelegramAgentConfigSchema.safeParse({
            chat_id: '123456789',
            message_template: 'Message reçu : {{text}}',
        });
        expect(result.success).toBe(true);
    });

    it('rejette une config Send Telegram sans chat_id', () => {
        const result = SendTelegramAgentConfigSchema.safeParse({
            message_template: 'Hello',
        });
        expect(result.success).toBe(false);
    });

    it('valide une config Send Email', () => {
        const result = SendEmailAgentConfigSchema.safeParse({
            to: 'user@example.com',
            subject_template: 'Alerte : {{subject}}',
            body_template: 'Contenu : {{text}}',
            html: true,
        });
        expect(result.success).toBe(true);
    });

    it('rejette une config Send Email avec email invalide', () => {
        const result = SendEmailAgentConfigSchema.safeParse({
            to: 'pas-un-email',
            subject_template: 'Sujet',
            body_template: 'Corps',
        });
        expect(result.success).toBe(false);
    });

    it('valide une config Condition', () => {
        const result = ConditionAgentConfigSchema.safeParse({
            expression: '{{text}} contains "urgent"',
            true_label: 'Urgent',
            false_label: 'Normal',
        });
        expect(result.success).toBe(true);
    });

    it('rejette une config Condition sans expression', () => {
        const result = ConditionAgentConfigSchema.safeParse({
            true_label: 'Vrai',
        });
        expect(result.success).toBe(false);
    });

    it('valide une config Sheets append', () => {
        const result = SheetsAppendAgentConfigSchema.safeParse({
            spreadsheet_id: '1abc',
            sheet_name: 'Résumés',
            columns: ['from', 'subject', 'summary'],
        });
        expect(result.success).toBe(true);
    });

    it('rejette Sheets sans colonnes', () => {
        expect(SheetsAppendAgentConfigSchema.safeParse({
            spreadsheet_id: '1abc',
            columns: [],
        }).success).toBe(false);
    });

    it('valide un agent sheets_append via CreateAgentSchema', () => {
        const result = CreateAgentSchema.safeParse({
            name: 'Ajouter une ligne',
            type: 'sheets_append',
            config: { spreadsheet_id: '1abc', columns: ['from', 'summary'] },
            credential_id: '11111111-1111-1111-1111-111111111111',
        });
        expect(result.success).toBe(true);
    });

    it('valide un agent LLM complet via CreateAgentSchema', () => {
        const result = CreateAgentSchema.safeParse({
            name: 'Analyseur de sentiment',
            type: 'llm',
            config: { provider: 'groq', model: 'mixtral-8x7b-32768' },
            instructions: 'Analyse le sentiment du texte',
            timeout_seconds: 30,
            max_retries: 2,
        });
        expect(result.success).toBe(true);
    });

    it('rejette un agent sans nom', () => {
        const result = CreateAgentSchema.safeParse({
            type: 'llm',
            config: { provider: 'groq', model: 'mixtral-8x7b-32768' },
        });
        expect(result.success).toBe(false);
    });

    it('rejette un agent avec timeout > 300s', () => {
        const result = CreateAgentSchema.safeParse({
            name: 'Test',
            type: 'llm',
            config: { provider: 'groq', model: 'mixtral-8x7b-32768' },
            timeout_seconds: 500,
        });
        expect(result.success).toBe(false);
    });
});

// ─── Validation du graphe complet (SaveGraphSchema) ───────────────────────────

describe('SaveGraphSchema', () => {
    it('valide un graphe complet avec trigger, agent et lien', () => {
        const result = SaveGraphSchema.safeParse({
            triggers: [{
                name: 'Telegram trigger',
                type: 'telegram',
                config: {},
                position_x: 100,
                position_y: 100,
            }],
            agents: [{
                name: 'LLM agent',
                type: 'llm',
                config: { provider: 'groq', model: 'mixtral-8x7b-32768' },
                position_x: 400,
                position_y: 100,
            }],
            edges: [{
                source_type: 'trigger',
                source_id: 'trigger-id-1',
                target_agent_id: 'agent-id-1',
                sort_order: 0,
            }],
        });
        expect(result.success).toBe(true);
    });

    it('valide un graphe vide', () => {
        const result = SaveGraphSchema.safeParse({
            triggers: [],
            agents: [],
            edges: [],
        });
        expect(result.success).toBe(true);
    });
});
