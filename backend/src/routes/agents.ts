import { FastifyInstance } from 'fastify';
import { prisma } from '../lib/prisma';
import { CreateAgentSchema, UpdateAgentSchema, LlmAgentConfigSchema, HttpRequestAgentConfigSchema, SendTelegramAgentConfigSchema, SendEmailAgentConfigSchema, ConditionAgentConfigSchema, SheetsAppendAgentConfigSchema } from '@workflow/shared';
import { authenticate } from '../lib/auth';
import { z } from 'zod';

export async function agentRoutes(app: FastifyInstance) {
    app.addHook('preHandler', authenticate);

    // Valider la config selon le type d'agent
    function validateAgentConfig(type: string, config: Record<string, unknown>): string | null {
        const schemas: Record<string, z.ZodType> = {
            llm: LlmAgentConfigSchema,
            http_request: HttpRequestAgentConfigSchema,
            send_telegram: SendTelegramAgentConfigSchema,
            send_email: SendEmailAgentConfigSchema,
            condition: ConditionAgentConfigSchema,
            sheets_append: SheetsAppendAgentConfigSchema,
        };
        const schema = schemas[type];
        if (!schema) return null;
        const result = schema.safeParse(config);
        if (!result.success) return result.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join(', ');
        return null;
    }

    async function checkWorkflow(workflowId: string, userId: string) {
        return prisma.workflow.findFirst({ where: { id: workflowId, user_id: userId } });
    }

    // Lister
    app.get('/', async (req, reply) => {
        const { workflowId } = req.params as { workflowId: string };
        const wf = await checkWorkflow(workflowId, req.user.id);
        if (!wf) return reply.status(404).send({ code: 'NOT_FOUND', message: 'Workflow introuvable' });
        const agents = await prisma.agent.findMany({ where: { workflow_id: workflowId } });
        return reply.send(agents);
    });

    // Créer
    app.post('/', async (req, reply) => {
        const { workflowId } = req.params as { workflowId: string };
        const wf = await checkWorkflow(workflowId, req.user.id);
        if (!wf) return reply.status(404).send({ code: 'NOT_FOUND', message: 'Workflow introuvable' });

        const body = CreateAgentSchema.safeParse(req.body);
        if (!body.success) {
            return reply.status(400).send({ code: 'VALIDATION_ERROR', message: 'Données invalides', details: body.error.flatten() });
        }

        const configError = validateAgentConfig(body.data.type, body.data.config as Record<string, unknown>);
        if (configError) {
            return reply.status(400).send({ code: 'VALIDATION_ERROR', message: 'Configuration invalide', details: { config: configError } });
        }

        const agent = await prisma.agent.create({
            data: { ...body.data, workflow_id: workflowId, config: body.data.config as object },
        });
        return reply.status(201).send(agent);
    });

    // Modifier
    app.patch('/:agentId', async (req, reply) => {
        const { workflowId, agentId } = req.params as { workflowId: string; agentId: string };
        const wf = await checkWorkflow(workflowId, req.user.id);
        if (!wf) return reply.status(404).send({ code: 'NOT_FOUND', message: 'Workflow introuvable' });

        const existing = await prisma.agent.findFirst({ where: { id: agentId, workflow_id: workflowId } });
        if (!existing) return reply.status(404).send({ code: 'NOT_FOUND', message: 'Agent introuvable' });

        const body = UpdateAgentSchema.safeParse(req.body);
        if (!body.success) {
            return reply.status(400).send({ code: 'VALIDATION_ERROR', message: 'Données invalides', details: body.error.flatten() });
        }

        if (body.data.type && body.data.config) {
            const configError = validateAgentConfig(body.data.type, body.data.config as Record<string, unknown>);
            if (configError) {
                return reply.status(400).send({ code: 'VALIDATION_ERROR', message: 'Configuration invalide', details: { config: configError } });
            }
        }

        const agent = await prisma.agent.update({
            where: { id: agentId },
            data: { ...body.data, config: body.data.config as object | undefined },
        });
        return reply.send(agent);
    });

    // Supprimer
    app.delete('/:agentId', async (req, reply) => {
        const { workflowId, agentId } = req.params as { workflowId: string; agentId: string };
        const wf = await checkWorkflow(workflowId, req.user.id);
        if (!wf) return reply.status(404).send({ code: 'NOT_FOUND', message: 'Workflow introuvable' });

        await prisma.agent.delete({ where: { id: agentId } });
        return reply.status(204).send();
    });

    // Tester un agent avec une entrée d'exemple
    app.post('/:agentId/test', async (req, reply) => {
        const { workflowId, agentId } = req.params as { workflowId: string; agentId: string };
        const wf = await checkWorkflow(workflowId, req.user.id);
        if (!wf) return reply.status(404).send({ code: 'NOT_FOUND', message: 'Workflow introuvable' });

        const agent = await prisma.agent.findFirst({
            where: { id: agentId, workflow_id: workflowId },
            include: { credential: true },
        });
        if (!agent) return reply.status(404).send({ code: 'NOT_FOUND', message: 'Agent introuvable' });

        const { input } = req.body as { input?: Record<string, unknown> };
        const testInput = input || { text: 'Test' };

        try {
            const config = agent.config as Record<string, unknown>;
            let credentialData: Record<string, unknown> | null = null;
            if (agent.credential_id && agent.credential) {
                const { decrypt } = await import('../lib/crypto');
                credentialData = JSON.parse(decrypt(agent.credential.encrypted_data));
            }

            let output: Record<string, unknown>;

            switch (agent.type) {
                case 'llm': {
                    output = await testLlmAgent(config, agent.instructions, testInput, credentialData);
                    break;
                }
                case 'http_request': {
                    output = await testHttpRequestAgent(config, testInput);
                    break;
                }
                case 'send_telegram': {
                    if (!credentialData) throw new Error('Credential Telegram manquant');
                    output = await testSendTelegramAgent(config, testInput, credentialData);
                    break;
                }
                case 'send_email': {
                    if (!credentialData) throw new Error('Credential SMTP manquant');
                    output = await testSendEmailAgent(config, testInput, credentialData);
                    break;
                }
                case 'condition': {
                    output = testConditionAgent(config, testInput);
                    break;
                }
                case 'sheets_append': {
                    if (!agent.credential_id) throw new Error('Credential Google manquant');
                    const spreadsheetId = String(config.spreadsheet_id || '');
                    if (!spreadsheetId) throw new Error('spreadsheet_id manquant');
                    const { ensureFreshGoogleToken, googleHttpError } = await import('../lib/googleAuth');
                    const accessToken = await ensureFreshGoogleToken(agent.credential_id, req.user.id);
                    const sh = await fetch(
                        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=properties.title`,
                        { headers: { Authorization: `Bearer ${accessToken}` } }
                    );
                    if (!sh.ok) throw googleHttpError('Google Sheets', sh.status, await sh.text());
                    const data = await sh.json() as { properties?: { title: string } };
                    output = { accessible: true, title: data.properties?.title, spreadsheet_id: spreadsheetId };
                    break;
                }
                default:
                    throw new Error(`Type d'agent non supporté pour le test : ${agent.type}`);
            }

            return reply.send({ success: true, output, message: 'Test réussi' });
        } catch (err) {
            return reply.send({ success: false, output: null, message: (err as Error).message });
        }
    });
}

// ─── Test helpers (exécution directe sans le moteur) ─────────────────────────

function resolveTemplate(template: string, input: Record<string, unknown>): string {
    return template.replace(/\{\{([^}]+)\}\}/g, (_match, path: string) => {
        const value = getNestedValue(input, path.trim());
        return value !== undefined ? String(value) : '';
    });
}

function getNestedValue(obj: Record<string, unknown>, path: string): unknown {
    const parts = path.split('.');
    let current: unknown = obj;
    for (const part of parts) {
        if (current === null || current === undefined || typeof current !== 'object') return undefined;
        current = (current as Record<string, unknown>)[part];
    }
    return current;
}

async function testLlmAgent(
    config: Record<string, unknown>,
    instructions: string | null,
    input: Record<string, unknown>,
    credential: Record<string, unknown> | null
): Promise<Record<string, unknown>> {
    const provider = config.provider as string;
    const model = (config.model as string) || 'mixtral-8x7b-32768';
    const temperature = (config.temperature as number) ?? 0.7;
    const maxTokens = (config.max_tokens as number) ?? 1000;

    const inputStr = typeof input.text === 'string' ? input.text : JSON.stringify(input, null, 2);
    const prompt = instructions ? `${instructions}\n\n---\nEntrée :\n${inputStr}` : inputStr;

    if (provider === 'groq') {
        const apiKey = (credential?.api_key as string) || process.env.GROQ_API_KEY;
        if (!apiKey) throw new Error('Clé API Groq manquante');
        const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
            body: JSON.stringify({ model, messages: [{ role: 'user', content: prompt }], temperature, max_tokens: maxTokens }),
        });
        if (!res.ok) throw new Error(`Groq API erreur ${res.status}: ${await res.text()}`);
        const data = await res.json() as { choices: { message: { content: string } }[] };
        return { text: data.choices?.[0]?.message?.content ?? '', model, provider: 'groq' };
    }

    if (provider === 'gemini') {
        const apiKey = (credential?.api_key as string) || process.env.GEMINI_API_KEY;
        if (!apiKey) throw new Error('Clé API Gemini manquante');
        const modelName = model || 'gemini-1.5-flash';
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${apiKey}`;
        const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature, maxOutputTokens: maxTokens } }),
        });
        if (!res.ok) throw new Error(`Gemini API erreur ${res.status}: ${await res.text()}`);
        const data = await res.json() as { candidates: { content: { parts: { text: string }[] } }[] };
        return { text: data.candidates?.[0]?.content?.parts?.[0]?.text ?? '', model: modelName, provider: 'gemini' };
    }

    if (provider === 'ollama') {
        const baseUrl = (credential?.base_url as string) || process.env.OLLAMA_URL || 'http://localhost:11434';
        const res = await fetch(`${baseUrl}/api/generate`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ model: model || 'llama3', prompt, options: { temperature }, stream: false }),
        });
        if (!res.ok) throw new Error(`Ollama erreur ${res.status}: ${await res.text()}`);
        const data = await res.json() as { response: string };
        return { text: data.response ?? '', model, provider: 'ollama' };
    }

    throw new Error(`Fournisseur LLM inconnu : ${provider}`);
}

async function testHttpRequestAgent(
    config: Record<string, unknown>,
    input: Record<string, unknown>
): Promise<Record<string, unknown>> {
    const method = (config.method as string) || 'GET';
    const url = resolveTemplate(config.url as string, input);
    const headers: Record<string, string> = { 'Content-Type': 'application/json', ...(config.headers as Record<string, string> || {}) };
    const options: RequestInit = { method, headers };

    if (config.body_template && method !== 'GET') {
        options.body = resolveTemplate(config.body_template as string, input);
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 30000);
    try {
        const res = await fetch(url, { ...options, signal: controller.signal });
        clearTimeout(timeoutId);
        let body: unknown;
        const ct = res.headers.get('content-type') || '';
        if (ct.includes('application/json')) body = await res.json();
        else body = await res.text();
        if (!res.ok) throw new Error(`HTTP ${res.status}: ${typeof body === 'string' ? body : JSON.stringify(body)}`);
        return { status: res.status, body, headers: Object.fromEntries(res.headers.entries()) };
    } catch (err) {
        clearTimeout(timeoutId);
        if ((err as Error).name === 'AbortError') throw new Error('Délai d\'attente dépassé');
        throw err;
    }
}

async function testSendTelegramAgent(
    config: Record<string, unknown>,
    input: Record<string, unknown>,
    credential: Record<string, unknown>
): Promise<Record<string, unknown>> {
    const token = credential.token as string;
    if (!token) throw new Error('Token Telegram manquant');
    const text = resolveTemplate(config.message_template as string, input);
    const chatId = resolveTemplate(config.chat_id as string, input);
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML' }),
    });
    const data = await res.json() as { ok: boolean; result?: { message_id: number }; description?: string };
    if (!data.ok) throw new Error(`Telegram API erreur : ${data.description || 'Erreur inconnue'}`);
    return { message_id: data.result!.message_id, chat_id: chatId, text };
}

async function testSendEmailAgent(
    config: Record<string, unknown>,
    input: Record<string, unknown>,
    credential: Record<string, unknown>
): Promise<Record<string, unknown>> {
    const { default: nodemailer } = await import('nodemailer');
    const transporter = nodemailer.createTransport({
        host: credential.host as string,
        port: credential.port as number,
        secure: (credential.secure as boolean) ?? (credential.port as number) === 465,
        auth: { user: credential.user as string, pass: credential.password as string },
        tls: { rejectUnauthorized: false },
    });
    const to = resolveTemplate(config.to as string, input);
    const subject = resolveTemplate(config.subject_template as string, input);
    const body = resolveTemplate(config.body_template as string, input);
    const info = await transporter.sendMail({
        from: (credential.from as string) || (credential.user as string),
        to, subject,
        ...(config.html ? { html: body } : { text: body }),
    });
    return { messageId: info.messageId, to, subject };
}

function testConditionAgent(
    config: Record<string, unknown>,
    input: Record<string, unknown>
): Record<string, unknown> {
    const expression = config.expression as string;
    const resolved = expression.replace(/\{\{([^}]+)\}\}/g, (_match, path: string) => {
        const value = getNestedValue(input, path.trim());
        if (value === null || value === undefined) return 'null';
        if (typeof value === 'string') return `"${value.replace(/"/g, '\\"')}"`;
        return String(value);
    });

    // Évaluation sécurisée
    const containsMatch = resolved.match(/^"(.*)"\s+contains\s+"(.*)"/i);
    if (containsMatch) return { result: containsMatch[1].includes(containsMatch[2]), label: containsMatch[1].includes(containsMatch[2]) ? (config.true_label as string || 'Vrai') : (config.false_label as string || 'Faux'), branch: containsMatch[1].includes(containsMatch[2]) ? 'true' : 'false' };

    const ops = ['===', '!==', '>=', '<=', '>', '<'];
    for (const op of ops) {
        const idx = resolved.indexOf(op);
        if (idx !== -1) {
            const left = parseValue(resolved.slice(0, idx).trim());
            const right = parseValue(resolved.slice(idx + op.length).trim());
            let result = false;
            switch (op) {
                case '===': result = left === right; break;
                case '!==': result = left !== right; break;
                case '>=': result = (left as number) >= (right as number); break;
                case '<=': result = (left as number) <= (right as number); break;
                case '>': result = (left as number) > (right as number); break;
                case '<': result = (left as number) < (right as number); break;
            }
            return { result, label: result ? (config.true_label as string || 'Vrai') : (config.false_label as string || 'Faux'), branch: result ? 'true' : 'false' };
        }
    }

    const val = parseValue(resolved.trim());
    const result = Boolean(val);
    return { result, label: result ? (config.true_label as string || 'Vrai') : (config.false_label as string || 'Faux'), branch: result ? 'true' : 'false' };
}

function parseValue(s: string): unknown {
    if (s === 'null' || s === 'undefined') return null;
    if (s === 'true') return true;
    if (s === 'false') return false;
    if (/^-?\d+(\.\d+)?$/.test(s)) return parseFloat(s);
    if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) return s.slice(1, -1);
    return s;
}
