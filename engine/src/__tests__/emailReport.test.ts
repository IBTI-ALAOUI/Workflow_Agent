/**
 * Tests du scénario Gmail → LLM → Sheets
 * Couvre : extraction du body Gmail, construction de la ligne Sheets,
 * parsing JSON LLM, et filtres Gmail.
 * Toutes les appels réseau sont simulés — aucun vrai appel API.
 */
import { describe, it, expect } from 'vitest';
import { extractEmailBody, shouldSkipGmailMessage } from '../triggers/gmail';
import { buildSheetsRow } from '../agents/sheets_append';
import { parseJsonObject } from '@workflow/shared';
import { EMAIL_REPORT_INSTRUCTIONS, DEFAULT_SHEETS_COLUMNS } from '@workflow/shared';

// ─── Extraction du body Gmail ─────────────────────────────────────────────────

describe('extractEmailBody — scénario Gmail trigger', () => {
    it('extrait le texte depuis un message text/plain direct', () => {
        const data = Buffer.from('Bonjour, voici votre facture.', 'utf-8')
            .toString('base64')
            .replace(/\+/g, '-').replace(/\//g, '_');
        const result = extractEmailBody({ mimeType: 'text/plain', body: { data } });
        expect(result.text).toBe('Bonjour, voici votre facture.');
        expect(result.html).toBe('');
    });

    it('extrait text et html depuis un multipart/alternative', () => {
        const textB64 = Buffer.from('Texte brut', 'utf-8').toString('base64url');
        const htmlB64 = Buffer.from('<b>HTML</b>', 'utf-8').toString('base64url');
        const result = extractEmailBody({
            mimeType: 'multipart/alternative',
            parts: [
                { mimeType: 'text/plain', body: { data: textB64 } },
                { mimeType: 'text/html', body: { data: htmlB64 } },
            ],
        });
        expect(result.text).toBe('Texte brut');
        expect(result.html).toBe('<b>HTML</b>');
    });

    it('gère un payload undefined gracieusement', () => {
        const result = extractEmailBody(undefined);
        expect(result.text).toBe('');
        expect(result.html).toBe('');
    });

    it('prend la première partie text/plain disponible (multipart imbriqué)', () => {
        const t1 = Buffer.from('Premier texte', 'utf-8').toString('base64url');
        const t2 = Buffer.from('Deuxième texte', 'utf-8').toString('base64url');
        const result = extractEmailBody({
            mimeType: 'multipart/mixed',
            parts: [
                { mimeType: 'text/plain', body: { data: t1 } },
                { mimeType: 'text/plain', body: { data: t2 } },
            ],
        });
        expect(result.text).toBe('Premier texte');
    });
});

// ─── Filtres Gmail ────────────────────────────────────────────────────────────

describe('shouldSkipGmailMessage — filtres', () => {
    it('ignore DRAFT', () => expect(shouldSkipGmailMessage(['DRAFT', 'UNREAD'])).toBe(true));
    it('ignore TRASH', () => expect(shouldSkipGmailMessage(['TRASH'])).toBe(true));
    it('ignore SPAM', () => expect(shouldSkipGmailMessage(['SPAM', 'INBOX'])).toBe(true));
    it('accepte INBOX', () => expect(shouldSkipGmailMessage(['INBOX', 'UNREAD'])).toBe(false));
    it('accepte labels vides', () => expect(shouldSkipGmailMessage([])).toBe(false));
    it('accepte undefined', () => expect(shouldSkipGmailMessage(undefined)).toBe(false));
});

// ─── Parsing JSON de la réponse LLM ──────────────────────────────────────────

describe('parseJsonObject — sortie LLM agent IA', () => {
    it('parse un JSON propre', () => {
        const json = '{"from":"a@b.c","subject":"Test","date":"2026-10-27","summary":"Résumé","useful":"Aucun"}';
        const result = parseJsonObject(json);
        expect(result).toEqual({
            from: 'a@b.c',
            subject: 'Test',
            date: '2026-10-27',
            summary: 'Résumé',
            useful: 'Aucun',
        });
    });

    it('parse un JSON enveloppé dans des fences markdown', () => {
        const text = '```json\n{"from":"x@y.z","subject":"Facture","date":"","summary":"Résumé court","useful":"Montant 300€"}\n```';
        const result = parseJsonObject(text);
        expect(result?.from).toBe('x@y.z');
        expect(result?.useful).toBe('Montant 300€');
    });

    it('parse un JSON précédé de texte parasite', () => {
        const text = 'Voici mon analyse :\n{"from":"test@test.com","subject":"Test","date":"","summary":"ok","useful":""}';
        const result = parseJsonObject(text);
        expect(result?.from).toBe('test@test.com');
    });

    it('retourne null pour un texte sans JSON', () => {
        expect(parseJsonObject('Voici mon analyse en texte libre.')).toBeNull();
    });

    it('retourne null pour un JSON invalide', () => {
        expect(parseJsonObject('{"clé": valeur_invalide}')).toBeNull();
    });
});

// ─── Construction de la ligne Sheets ─────────────────────────────────────────

describe('buildSheetsRow — scénario rapport email → Sheets', () => {
    it('construit une ligne depuis la sortie LLM aplatie', () => {
        // Simule ce que l'executor fait : sortie LLM + parseJsonObject merged dans l'input
        const llmOutput = {
            from: 'client@example.com',
            subject: 'Commande #4521',
            date: '27/10/2026',
            summary: 'Le client demande une livraison urgente pour la commande 4521.',
            useful: 'Délai : 48h, montant : 250€',
            text: '{"from":"..."}', // champ brut de l'agent LLM
            model: 'llama-3.1-8b-instant',
            provider: 'groq',
        };

        const row = buildSheetsRow(DEFAULT_SHEETS_COLUMNS, llmOutput);
        expect(row).toEqual([
            'client@example.com',
            'Commande #4521',
            '27/10/2026',
            'Le client demande une livraison urgente pour la commande 4521.',
            'Délai : 48h, montant : 250€',
        ]);
    });

    it('laisse vide les colonnes manquantes', () => {
        const row = buildSheetsRow(DEFAULT_SHEETS_COLUMNS, { from: 'a@b.c', subject: 'Test' });
        expect(row[0]).toBe('a@b.c');
        expect(row[1]).toBe('Test');
        expect(row[2]).toBe(''); // date manquante
        expect(row[3]).toBe(''); // summary manquant
        expect(row[4]).toBe(''); // useful manquant
    });

    it('sérialise les tableaux et objets en JSON string', () => {
        const row = buildSheetsRow(['labels', 'meta'], {
            labels: ['INBOX', 'UNREAD'],
            meta: { score: 0.95 },
        });
        expect(row[0]).toBe('["INBOX","UNREAD"]');
        expect(row[1]).toBe('{"score":0.95}');
    });

    it('supporte les chemins imbriqués', () => {
        const row = buildSheetsRow(['message.from', 'message.subject'], {
            message: { from: 'test@test.com', subject: 'Hello' },
        });
        expect(row).toEqual(['test@test.com', 'Hello']);
    });
});

// ─── Constantes partagées ─────────────────────────────────────────────────────

describe('Constantes shared — emailReport', () => {
    it('DEFAULT_SHEETS_COLUMNS contient les 5 champs du rapport', () => {
        expect(DEFAULT_SHEETS_COLUMNS).toEqual(['from', 'subject', 'date', 'summary', 'useful']);
    });

    it('EMAIL_REPORT_INSTRUCTIONS demande un JSON avec les bons champs', () => {
        expect(EMAIL_REPORT_INSTRUCTIONS).toContain('"from"');
        expect(EMAIL_REPORT_INSTRUCTIONS).toContain('"subject"');
        expect(EMAIL_REPORT_INSTRUCTIONS).toContain('"summary"');
        expect(EMAIL_REPORT_INSTRUCTIONS).toContain('"useful"');
        expect(EMAIL_REPORT_INSTRUCTIONS).toContain('JSON');
    });
});
