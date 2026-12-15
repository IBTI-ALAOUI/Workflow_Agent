/**
 * Agent HTTP Request — appelle une URL externe
 */

interface HttpRequestConfig {
    url: string;
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    headers?: Record<string, string>;
    body_template?: string;
}

export async function runHttpRequestAgent(
    config: HttpRequestConfig,
    input: Record<string, unknown>
): Promise<{ status: number; body: unknown; headers: Record<string, string> }> {
    const method = config.method || 'GET';
    const url = resolveTemplate(config.url, input);

    const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...config.headers,
    };

    const options: RequestInit = { method, headers };

    if (config.body_template && method !== 'GET') {
        const body = resolveTemplate(config.body_template, input);
        options.body = body;
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 30000);

    try {
        const res = await fetch(url, { ...options, signal: controller.signal });
        clearTimeout(timeoutId);

        let body: unknown;
        const contentType = res.headers.get('content-type') || '';
        if (contentType.includes('application/json')) {
            body = await res.json();
        } else {
            body = await res.text();
        }

        // Construire les headers de réponse
        const responseHeaders: Record<string, string> = {};
        res.headers.forEach((value, key) => {
            responseHeaders[key] = value;
        });

        if (!res.ok) {
            throw new Error(`HTTP ${res.status} ${res.statusText}: ${typeof body === 'string' ? body : JSON.stringify(body)}`);
        }

        return { status: res.status, body, headers: responseHeaders };
    } catch (err) {
        clearTimeout(timeoutId);
        if ((err as Error).name === 'AbortError') {
            throw new Error(`Délai d'attente dépassé pour ${url}`);
        }
        throw err;
    }
}

/**
 * Résout les templates de la forme {{variable}} ou {{nested.property}}
 * depuis l'objet input.
 */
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
        if (current === null || current === undefined || typeof current !== 'object') {
            return undefined;
        }
        current = (current as Record<string, unknown>)[part];
    }
    return current;
}
