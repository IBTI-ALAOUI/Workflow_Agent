/**
 * Agent LLM — supporte Groq, Google Gemini et Ollama
 */

interface LlmConfig {
    provider: 'groq' | 'gemini' | 'ollama';
    model: string;
    temperature?: number;
    max_tokens?: number;
}

interface LlmCredential {
    api_key?: string;
    base_url?: string; // Pour Ollama
}

/**
 * Longueur maximale (en caractères) du texte transmis à l'IA, soit environ 1 000 jetons. Un email très long (alerte
 * d'emploi, newsletter) dépasserait sinon la limite par minute du fournisseur (« Request too large », erreur 413).
 * Réglable avec la variable d'environnement LLM_MAX_INPUT_CHARS.
 */
export const LONGUEUR_MAX_ENTREE = Number(process.env.LLM_MAX_INPUT_CHARS) || 4000;

/** Coupe un texte trop long et le dit à l'IA, pour qu'elle sache qu'elle ne voit que le début. */
export function tronquer(texte: string, max: number = LONGUEUR_MAX_ENTREE): string {
    if (texte.length <= max) return texte;
    return `${texte.slice(0, max).trimEnd()}\n[… texte tronqué : ${texte.length - max} caractères omis]`;
}

/**
 * Délai (en ms) que Groq demande d'attendre dans un message d'erreur 429 (« Please try again in 12.1275s »,
 * « try again in 180ms », « try again in 1m2.5s ») ; null si le message n'en donne pas.
 */
export function attenteDemandeeParGroq(message: string): number | null {
    const m = message.match(/try again in (?:(\d+)m)?(\d+(?:\.\d+)?)(ms|s)\b/i);
    if (!m) return null;
    const minutes = m[1] ? Number(m[1]) : 0;
    const valeur = Number(m[2]);
    return Math.round(minutes * 60_000 + (m[3].toLowerCase() === 'ms' ? valeur : valeur * 1000));
}

export async function runLlmAgent(
    config: LlmConfig,
    instructions: string | null,
    input: Record<string, unknown>,
    credential: LlmCredential | null,
    validationError?: string
): Promise<{ text: string; model: string; provider: string }> {
    const prompt = buildPrompt(instructions, input, validationError);
    const temperature = config.temperature ?? 0.7;
    const max_tokens = config.max_tokens ?? 1000;

    switch (config.provider) {
        case 'groq':
            return runGroq(config.model, prompt, temperature, max_tokens, credential?.api_key);
        case 'gemini':
            return runGemini(config.model, prompt, temperature, max_tokens, credential?.api_key);
        case 'ollama':
            return runOllama(config.model, prompt, temperature, max_tokens, credential?.base_url);
        default:
            throw new Error(`Fournisseur LLM inconnu : ${config.provider}`);
    }
}

/**
 * Texte soumis à l'IA pour une entrée donnée. Un email (champs « from » et « subject ») est présenté avec son
 * expéditeur et son sujet, qui disent souvent plus sur l'importance d'un message que son seul contenu.
 */
export function texteDEntree(input: Record<string, unknown>): string {
    if (typeof input.text !== 'string') return tronquer(JSON.stringify(input, null, 2));
    const estUnEmail = typeof input.from === 'string' && typeof input.subject === 'string';
    if (!estUnEmail) return tronquer(input.text);
    const date = typeof input.date === 'string' && input.date ? `Date : ${input.date}\n` : '';
    return `Expéditeur : ${input.from}\n${date}Sujet : ${input.subject}\n\n${tronquer(input.text)}`;
}

export function buildPrompt(
    instructions: string | null,
    input: Record<string, unknown>,
    validationError?: string
): string {
    const inputStr = texteDEntree(input);

    let base: string;
    if (instructions) {
        base = `${instructions}\n\n---\nEntrée :\n${inputStr}`;
    } else {
        base = inputStr;
    }

    // Réinjecte l'erreur de validation pour guider le modèle vers un JSON correct
    if (validationError) {
        base += `\n\n---\n⚠️ VOTRE DERNIÈRE RÉPONSE ÉTAIT INVALIDE : ${validationError}\n` +
            `Répondez de nouveau avec un JSON valide uniquement, sans texte autour.`;
    }
    return base;
}

async function runGroq(
    model: string,
    prompt: string,
    temperature: number,
    max_tokens: number,
    apiKey?: string
): Promise<{ text: string; model: string; provider: string }> {
    const key = apiKey || process.env.GROQ_API_KEY;
    if (!key) throw new Error('Clé API Groq manquante');

    const appeler = () => fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${key}`,
        },
        body: JSON.stringify({
            model: model || 'mixtral-8x7b-32768',
            messages: [{ role: 'user', content: prompt }],
            temperature,
            max_tokens,
        }),
    });

    let res = await appeler();

    // Limite par minute atteinte : Groq indique combien de temps attendre ; on patiente une fois (20 s maximum)
    if (res.status === 429) {
        const attente = attenteDemandeeParGroq(await res.clone().text());
        if (attente !== null && attente <= 20_000) {
            await new Promise(r => setTimeout(r, attente + 300));
            res = await appeler();
        }
    }

    if (!res.ok) {
        const err = await res.text();
        throw new Error(`Groq API erreur ${res.status}: ${err}`);
    }

    const data = await res.json() as { choices: { message: { content: string } }[] };
    const text = data.choices?.[0]?.message?.content ?? '';
    return { text, model, provider: 'groq' };
}

async function runGemini(
    model: string,
    prompt: string,
    temperature: number,
    max_tokens: number,
    apiKey?: string
): Promise<{ text: string; model: string; provider: string }> {
    const key = apiKey || process.env.GEMINI_API_KEY;
    if (!key) throw new Error('Clé API Gemini manquante');

    const modelName = model || 'gemini-1.5-flash';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${key}`;

    const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { temperature, maxOutputTokens: max_tokens },
        }),
    });

    if (!res.ok) {
        const err = await res.text();
        throw new Error(`Gemini API erreur ${res.status}: ${err}`);
    }

    const data = await res.json() as {
        candidates: { content: { parts: { text: string }[] } }[];
    };
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
    return { text, model: modelName, provider: 'gemini' };
}

async function runOllama(
    model: string,
    prompt: string,
    temperature: number,
    _max_tokens: number,
    baseUrl?: string
): Promise<{ text: string; model: string; provider: string }> {
    const url = `${baseUrl || process.env.OLLAMA_URL || 'http://localhost:11434'}/api/generate`;

    const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            model: model || 'llama3',
            prompt,
            options: { temperature },
            stream: false,
        }),
    });

    if (!res.ok) {
        const err = await res.text();
        throw new Error(`Ollama erreur ${res.status}: ${err}`);
    }

    const data = await res.json() as { response: string };
    return { text: data.response ?? '', model, provider: 'ollama' };
}
