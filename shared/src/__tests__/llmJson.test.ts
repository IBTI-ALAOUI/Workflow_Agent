import { describe, it, expect } from 'vitest';
import { parseJsonObject } from '../llmJson';

describe('parseJsonObject', () => {
    it('parse un objet JSON brut', () => {
        const r = parseJsonObject('{"from":"a@b.c","summary":"ok"}');
        expect(r).toEqual({ from: 'a@b.c', summary: 'ok' });
    });

    it('parse un JSON dans une fence markdown', () => {
        const r = parseJsonObject('Voici le rapport:\n```json\n{"subject":"Devis"}\n```');
        expect(r).toEqual({ subject: 'Devis' });
    });

    it('ignore le texte autour des accolades', () => {
        const r = parseJsonObject('Réponse: {"useful":"payer avant vendredi"} fin');
        expect(r).toEqual({ useful: 'payer avant vendredi' });
    });

    it('retourne null si ce n’est pas un objet', () => {
        expect(parseJsonObject('[1,2]')).toBeNull();
        expect(parseJsonObject('pas de json')).toBeNull();
    });
});
