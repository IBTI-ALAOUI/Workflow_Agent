import { describe, it, expect } from 'vitest';
import { EMAIL_REPORT_INSTRUCTIONS, DEFAULT_SHEETS_COLUMNS, GMAIL_PAYLOAD_FIELDS } from '../emailReport';

describe('emailReport constants', () => {
    it('DEFAULT_SHEETS_COLUMNS contient exactement les 5 champs attendus', () => {
        expect(DEFAULT_SHEETS_COLUMNS).toEqual(['from', 'subject', 'date', 'summary', 'useful']);
    });

    it('EMAIL_REPORT_INSTRUCTIONS demande un JSON avec tous les champs requis', () => {
        const inst = EMAIL_REPORT_INSTRUCTIONS;
        expect(inst).toContain('"from"');
        expect(inst).toContain('"subject"');
        expect(inst).toContain('"date"');
        expect(inst).toContain('"summary"');
        expect(inst).toContain('"useful"');
        // Doit demander uniquement du JSON (pas de markdown)
        expect(inst.toLowerCase()).toContain('json');
    });

    it('GMAIL_PAYLOAD_FIELDS inclut les champs clés du payload Gmail', () => {
        expect(GMAIL_PAYLOAD_FIELDS).toContain('from');
        expect(GMAIL_PAYLOAD_FIELDS).toContain('subject');
        expect(GMAIL_PAYLOAD_FIELDS).toContain('body');
        expect(GMAIL_PAYLOAD_FIELDS).toContain('text');
        expect(GMAIL_PAYLOAD_FIELDS).toContain('message_id');
    });
});
