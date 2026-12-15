/**
 * Serveur HTTP interne du moteur (port ENGINE_PORT). Appelé uniquement par l'API, jamais exposé au public.
 *   POST /internal/hooks/:triggerId        relaie l'envoi d'un formulaire (corps : { payload, external_id? })
 *   POST /internal/workflows/:id/reload    recharge la configuration d'un workflow sans redémarrage
 *   POST /internal/runs/:id/execute        exécute tout de suite un run en file (relance depuis l'API)
 *   GET  /health
 * Les routes /internal/* exigent l'en-tête X-Internal-Key (= INTERNAL_KEY).
 */
import http from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { FormTrigger, TriggerNotListeningError } from './triggers/form';
import type { TriggerManager } from './triggers/manager';

const TAILLE_MAX_CORPS = 1024 * 1024; // 1 Mo

interface Deps {
    forms: FormTrigger;
    manager: TriggerManager;
    /** Clé partagée avec l'API. Si vide, toutes les routes internes sont refusées. */
    internalKey: string;
    /** Appelé après un reload pour resynchroniser aussi le planificateur (cron, Telegram, Gmail...). */
    onReload?: () => Promise<void>;
    /** Lance un run en file ; retourne false s'il n'est plus en file ou n'existe pas. */
    executeRun?: (runId: string) => Promise<boolean>;
}

function repondre(res: http.ServerResponse, status: number, body: unknown): void {
    const json = JSON.stringify(body);
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(json);
}

function cleValide(fournie: string | string[] | undefined, attendue: string): boolean {
    if (!attendue || typeof fournie !== 'string') return false;
    const a = Buffer.from(fournie);
    const b = Buffer.from(attendue);
    return a.length === b.length && timingSafeEqual(a, b);
}

function lireCorps(req: http.IncomingMessage): Promise<Record<string, unknown>> {
    return new Promise((resolve, reject) => {
        const morceaux: Buffer[] = [];
        let taille = 0;
        req.on('data', (c: Buffer) => {
            taille += c.length;
            if (taille > TAILLE_MAX_CORPS) {
                reject(Object.assign(new Error('Corps trop volumineux'), { status: 413 }));
                req.destroy();
                return;
            }
            morceaux.push(c);
        });
        req.on('end', () => {
            if (taille === 0) return resolve({});
            try {
                const valeur = JSON.parse(Buffer.concat(morceaux).toString('utf8'));
                if (valeur === null || typeof valeur !== 'object' || Array.isArray(valeur)) {
                    return reject(Object.assign(new Error('Le corps doit être un objet JSON'), { status: 400 }));
                }
                resolve(valeur as Record<string, unknown>);
            } catch {
                reject(Object.assign(new Error('JSON invalide'), { status: 400 }));
            }
        });
        req.on('error', reject);
    });
}

export function createEngineServer(deps: Deps): http.Server {
    return http.createServer(async (req, res) => {
        try {
            const url = new URL(req.url ?? '/', 'http://engine');
            if (req.method === 'GET' && url.pathname === '/health') {
                return repondre(res, 200, { status: 'ok' });
            }
            if (!url.pathname.startsWith('/internal/')) {
                return repondre(res, 404, { code: 'NOT_FOUND', message: 'Route inconnue' });
            }
            if (!cleValide(req.headers['x-internal-key'], deps.internalKey)) {
                return repondre(res, 403, { code: 'FORBIDDEN', message: 'Clé interne invalide' });
            }

            const hook = /^\/internal\/hooks\/([\w-]+)$/.exec(url.pathname);
            if (req.method === 'POST' && hook) {
                const corps = await lireCorps(req);
                const payload = (corps.payload && typeof corps.payload === 'object' ? corps.payload : {}) as Record<string, unknown>;
                const externalId = typeof corps.external_id === 'string' ? corps.external_id : undefined;
                const result = await deps.forms.receive(hook[1], payload, externalId);
                if (result.accepted) return repondre(res, 202, { accepted: true, run_id: result.runId });
                switch (result.reason) {
                    case 'duplicate': return repondre(res, 200, { accepted: false, reason: 'duplicate' });
                    case 'limit': return repondre(res, 429, { code: 'TOO_MANY_RUNS', message: 'Trop d\'exécutions simultanées pour ce workflow' });
                    case 'not_found': return repondre(res, 404, { code: 'NOT_FOUND', message: 'Trigger introuvable' });
                    default: return repondre(res, 409, { code: 'WORKFLOW_INACTIVE', message: 'Le workflow est inactif' });
                }
            }

            // Exécution immédiate d'un run en file (le moteur le reprendrait sinon au prochain cycle de 10 s)
            const execute = /^\/internal\/runs\/([\w-]+)\/execute$/.exec(url.pathname);
            if (req.method === 'POST' && execute) {
                const started = deps.executeRun ? await deps.executeRun(execute[1]) : false;
                return repondre(res, 202, { started });
            }

            const reload = /^\/internal\/workflows\/([\w-]+)\/reload$/.exec(url.pathname);
            if (req.method === 'POST' && reload) {
                await deps.manager.reload(reload[1]);
                await deps.onReload?.();
                return repondre(res, 200, { ok: true });
            }

            return repondre(res, 404, { code: 'NOT_FOUND', message: 'Route inconnue' });
        } catch (err) {
            if (err instanceof TriggerNotListeningError) {
                return repondre(res, 409, { code: 'WORKFLOW_INACTIVE', message: 'Le workflow n\'est pas actif' });
            }
            const status = (err as { status?: number }).status ?? 500;
            if (status === 500) console.error('Erreur serveur interne du moteur:', err);
            return repondre(res, status, {
                code: status === 500 ? 'INTERNAL_ERROR' : 'BAD_REQUEST',
                message: status === 500 ? 'Erreur interne du moteur' : (err as Error).message,
            });
        }
    });
}
