import { describe, it, expect } from 'vitest';
import { buildSheetsRow } from '../agents/sheets_append';

describe('buildSheetsRow', () => {
    it('mappe les colonnes depuis l’input (rapport LLM aplati)', () => {
        const row = buildSheetsRow(
            ['from', 'subject', 'date', 'summary', 'useful'],
            {
                from: 'marie@ex.com',
                subject: 'Devis',
                date: '27/10/2026',
                summary: 'Relance 4200 EUR',
                useful: 'échéance vendredi',
                text: '{"from":"..."}',
            }
        );
        expect(row).toEqual(['marie@ex.com', 'Devis', '27/10/2026', 'Relance 4200 EUR', 'échéance vendredi']);
    });

    it('sérialise les objets et laisse vide les champs absents', () => {
        const row = buildSheetsRow(['from', 'labels', 'missing'], {
            from: 'a@b.c',
            labels: ['INBOX'],
        });
        expect(row[0]).toBe('a@b.c');
        expect(row[1]).toBe('["INBOX"]');
        expect(row[2]).toBe('');
    });

    it('supporte les chemins imbriqués', () => {
        const row = buildSheetsRow(['message.from'], { message: { from: 'nested@ex.com' } });
        expect(row).toEqual(['nested@ex.com']);
    });
});
