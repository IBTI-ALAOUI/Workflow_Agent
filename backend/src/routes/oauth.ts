/**
 * Routes OAuth2 Google
 * GET  /api/oauth/google/authorize  → consent Google (JWT header ou ?token=)
 * GET  /api/oauth/google/callback   → échange le code, chiffre les tokens
 * GET  /api/oauth/google/sheets     → liste les onglets d'un classeur
 * POST /api/oauth/google/test       → teste Gmail (et Sheets si spreadsheet_id)
 */
import { FastifyInstance } from 'fastify';
import { prisma } from '../lib/prisma';
import { encrypt, decrypt } from '../lib/crypto';
import { authenticate } from '../lib/auth';
import { ensureFreshGoogleToken, googleHttpError, type GoogleTokenData } from '../lib/googleAuth';

function getOAuthClient() {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
    const redirectUri = process.env.GOOGLE_REDIRECT_URI || 'http://localhost:3001/api/oauth/google/callback';

    if (!clientId || !clientSecret) {
        throw new Error('GOOGLE_CLIENT_ID et GOOGLE_CLIENT_SECRET sont requis');
    }

    return { clientId, clientSecret, redirectUri };
}

const GOOGLE_SCOPES = [
    'https://www.googleapis.com/auth/gmail.readonly',
    'https://www.googleapis.com/auth/spreadsheets',
    'https://www.googleapis.com/auth/userinfo.email',
].join(' ');

export async function oauthRoutes(app: FastifyInstance) {
    app.get('/google/authorize', async (req, reply) => {
        const { name, token: queryToken } = req.query as { name?: string; token?: string };
        const credName = name || 'Google OAuth';

        try {
            if (queryToken && !req.headers.authorization) {
                (req.headers as Record<string, string>).authorization = `Bearer ${queryToken}`;
            }
            await req.jwtVerify();
        } catch {
            return reply.status(401).send({ code: 'UNAUTHORIZED', message: 'Authentification requise' });
        }

        const { clientId, redirectUri } = getOAuthClient();
        const state = Buffer.from(`${req.user.id}:${credName}`).toString('base64url');

        const params = new URLSearchParams({
            client_id: clientId,
            redirect_uri: redirectUri,
            response_type: 'code',
            scope: GOOGLE_SCOPES,
            access_type: 'offline',
            prompt: 'consent',
            state,
        });

        return reply.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params}`);
    });

    app.get('/google/callback', async (req, reply) => {
        const { code, state, error } = req.query as { code?: string; state?: string; error?: string };
        const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';

        if (error) {
            return reply.redirect(`${frontendUrl}/credentials?oauth_error=${encodeURIComponent(error)}`);
        }
        if (!code || !state) {
            return reply.redirect(`${frontendUrl}/credentials?oauth_error=missing_params`);
        }

        let userId: string;
        let credName: string;
        try {
            const decoded = Buffer.from(state, 'base64url').toString('utf8');
            [userId, credName] = decoded.split(':');
            if (!userId || !credName) throw new Error('State invalide');
        } catch {
            return reply.redirect(`${frontendUrl}/credentials?oauth_error=invalid_state`);
        }

        const user = await prisma.user.findUnique({ where: { id: userId } });
        if (!user) {
            return reply.redirect(`${frontendUrl}/credentials?oauth_error=unknown_user`);
        }

        try {
            const { clientId, clientSecret, redirectUri } = getOAuthClient();

            const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: new URLSearchParams({
                    code,
                    client_id: clientId,
                    client_secret: clientSecret,
                    redirect_uri: redirectUri,
                    grant_type: 'authorization_code',
                }),
            });

            if (!tokenRes.ok) {
                app.log.error({ status: tokenRes.status }, 'Google OAuth token exchange failed');
                return reply.redirect(`${frontendUrl}/credentials?oauth_error=token_exchange_failed`);
            }

            const tokens = await tokenRes.json() as {
                access_token: string;
                refresh_token?: string;
                expires_in: number;
                scope: string;
            };

            const userInfoRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
                headers: { Authorization: `Bearer ${tokens.access_token}` },
            });
            const userInfo = userInfoRes.ok
                ? await userInfoRes.json() as { email?: string }
                : null;

            const finalName = userInfo?.email ? `Google — ${userInfo.email}` : credName;

            const existing = await prisma.credential.findFirst({
                where: { user_id: userId, type: 'google_oauth', name: finalName },
            });

            let previousRefresh: string | null = null;
            if (existing) {
                try {
                    const prev = JSON.parse(decrypt(existing.encrypted_data)) as GoogleTokenData;
                    previousRefresh = prev.refresh_token;
                } catch { /* ignore corrupt blob */ }
            }

            const tokenData: GoogleTokenData = {
                access_token: tokens.access_token,
                refresh_token: tokens.refresh_token || previousRefresh || null,
                expiry_date: Date.now() + (tokens.expires_in * 1000),
                scope: tokens.scope,
                google_email: userInfo?.email || null,
            };

            const encrypted = encrypt(JSON.stringify(tokenData));

            if (existing) {
                await prisma.credential.update({
                    where: { id: existing.id },
                    data: { encrypted_data: encrypted },
                });
            } else {
                await prisma.credential.create({
                    data: {
                        user_id: userId,
                        name: finalName,
                        type: 'google_oauth',
                        encrypted_data: encrypted,
                    },
                });
            }

            return reply.redirect(`${frontendUrl}/credentials?oauth_success=1`);
        } catch (err) {
            app.log.error({ err: (err as Error).message }, 'Google OAuth callback error');
            return reply.redirect(`${frontendUrl}/credentials?oauth_error=server_error`);
        }
    });

    app.get('/google/sheets', { preHandler: authenticate }, async (req, reply) => {
        const { credential_id, spreadsheet_id } = req.query as {
            credential_id?: string;
            spreadsheet_id?: string;
        };

        if (!credential_id || !spreadsheet_id) {
            return reply.status(400).send({ code: 'MISSING_PARAMS', message: 'credential_id et spreadsheet_id requis' });
        }

        try {
            const accessToken = await ensureFreshGoogleToken(credential_id, req.user.id);
            const res = await fetch(
                `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheet_id}?fields=sheets.properties,properties.title`,
                { headers: { Authorization: `Bearer ${accessToken}` } }
            );

            if (!res.ok) {
                throw googleHttpError('Google Sheets', res.status, await res.text());
            }

            const data = await res.json() as {
                properties?: { title: string };
                sheets: { properties: { sheetId: number; title: string } }[];
            };

            return reply.send({
                title: data.properties?.title,
                sheets: data.sheets.map(s => ({
                    id: s.properties.sheetId,
                    title: s.properties.title,
                })),
            });
        } catch (err) {
            return reply.status(400).send({ code: 'SHEETS_ERROR', message: (err as Error).message });
        }
    });

    app.post('/google/test', { preHandler: authenticate }, async (req, reply) => {
        const body = (req.body || {}) as { credential_id?: string; spreadsheet_id?: string };
        if (!body.credential_id) {
            return reply.status(400).send({ code: 'MISSING_PARAMS', message: 'credential_id requis' });
        }

        try {
            const accessToken = await ensureFreshGoogleToken(body.credential_id, req.user.id);

            const gmailRes = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile', {
                headers: { Authorization: `Bearer ${accessToken}` },
            });
            if (!gmailRes.ok) throw googleHttpError('Gmail', gmailRes.status, await gmailRes.text());
            const profile = await gmailRes.json() as { emailAddress?: string; historyId?: string };

            let sheets: { ok: boolean; title?: string } | undefined;
            if (body.spreadsheet_id) {
                const sh = await fetch(
                    `https://sheets.googleapis.com/v4/spreadsheets/${body.spreadsheet_id}?fields=properties.title`,
                    { headers: { Authorization: `Bearer ${accessToken}` } }
                );
                if (!sh.ok) throw googleHttpError('Google Sheets', sh.status, await sh.text());
                const data = await sh.json() as { properties?: { title: string } };
                sheets = { ok: true, title: data.properties?.title };
            }

            return reply.send({
                success: true,
                message: `Gmail OK (${profile.emailAddress || 'compte connecté'})`,
                gmail: { ok: true, email: profile.emailAddress, historyId: profile.historyId },
                sheets,
            });
        } catch (err) {
            return reply.send({ success: false, message: (err as Error).message });
        }
    });
}
