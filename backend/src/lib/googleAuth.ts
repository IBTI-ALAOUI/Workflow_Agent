import { prisma } from './prisma';
import { decrypt, encrypt } from './crypto';

export interface GoogleTokenData {
    access_token: string;
    refresh_token: string | null;
    expiry_date: number;
    google_email?: string | null;
    scope?: string;
}

export function googleHttpError(service: string, status: number, body: string): Error {
    const safe = body.replace(/ya29\.[A-Za-z0-9._~-]+/g, '[REDACTED]').slice(0, 280);
    if (status === 401) return new Error(`${service} : autorisation expirée. Reconnectez le compte Google.`);
    if (status === 403) return new Error(`${service} : accès refusé (API non activée, scopes insuffisants ou quota).`);
    if (status === 429) return new Error(`${service} : quota dépassé, réessayez plus tard.`);
    return new Error(`${service} API ${status}: ${safe}`);
}

export async function loadGoogleTokens(credentialId: string, userId: string): Promise<GoogleTokenData> {
    const cred = await prisma.credential.findFirst({
        where: { id: credentialId, user_id: userId, type: 'google_oauth' },
    });
    if (!cred) throw new Error('Credential Google introuvable');
    return JSON.parse(decrypt(cred.encrypted_data)) as GoogleTokenData;
}

export async function ensureFreshGoogleToken(credentialId: string, userId: string): Promise<string> {
    const tokenData = await loadGoogleTokens(credentialId, userId);
    if (Date.now() < tokenData.expiry_date - 120_000) {
        return tokenData.access_token;
    }
    if (!tokenData.refresh_token) {
        throw new Error('Token Google expiré — aucun refresh_token. Reconnectez votre compte Google.');
    }

    const clientId = process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
    if (!clientId || !clientSecret) throw new Error('Configuration Google OAuth manquante');

    const res = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
            grant_type: 'refresh_token',
            refresh_token: tokenData.refresh_token,
            client_id: clientId,
            client_secret: clientSecret,
        }),
    });

    if (!res.ok) {
        throw googleHttpError('OAuth Google (refresh)', res.status, await res.text());
    }

    const refreshed = await res.json() as { access_token: string; expires_in: number };
    const updated: GoogleTokenData = {
        ...tokenData,
        access_token: refreshed.access_token,
        expiry_date: Date.now() + refreshed.expires_in * 1000,
    };

    await prisma.credential.update({
        where: { id: credentialId },
        data: { encrypted_data: encrypt(JSON.stringify(updated)) },
    });

    return refreshed.access_token;
}
