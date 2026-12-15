/**
 * Client API — wrapper fetch avec gestion JWT et erreurs
 */

const BASE_URL = '';

export function getBaseUrl(): string {
    return BASE_URL;
}

function getToken(): string | null {
    return localStorage.getItem('token');
}

export function setToken(token: string) {
    localStorage.setItem('token', token);
}

export function clearToken() {
    localStorage.removeItem('token');
}

async function request<T>(
    path: string,
    options: RequestInit = {}
): Promise<T> {
    const token = getToken();
    const headers: Record<string, string> = {
        ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers as Record<string, string>),
    };
    if (token) headers['Authorization'] = `Bearer ${token}`;

    const res = await fetch(`${BASE_URL}/api${path}`, {
        ...options,
        headers,
    });

    if (res.status === 401 && token && !path.startsWith('/auth/')) {
        clearToken();
        // Show toast before redirect so user sees the message
        const { toast } = await import('sonner');
        toast.error('Session expirée — reconnexion requise');
        setTimeout(() => { window.location.href = '/login'; }, 1500);
        throw new Error('Session expirée');
    }

    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
        const msg = (data as any)?.message || `Erreur ${res.status}`;
        throw new Error(msg);
    }

    return data as T;
}

export const api = {
    get: <T>(path: string) => request<T>(path),
    post: <T>(path: string, body?: unknown) =>
        request<T>(path, {
            method: 'POST',
            ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        }),
    patch: <T>(path: string, body?: unknown) =>
        request<T>(path, { method: 'PATCH', body: JSON.stringify(body) }),
    put: <T>(path: string, body?: unknown) =>
        request<T>(path, { method: 'PUT', body: JSON.stringify(body) }),
    delete: <T>(path: string) => request<T>(path, { method: 'DELETE' }),
};

// SSE helper
export function createSSE(workflowId: string): EventSource {
    const token = getToken();
    const url = `${BASE_URL}/api/sse/workflows/${workflowId}/logs?token=${token}`;
    return new EventSource(url);
}
