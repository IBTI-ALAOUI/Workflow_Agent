import { describe, it, expect } from 'vitest';
import { extraireIdClasseur } from '../spreadsheetId';

const ID = '1uetKRhHUMx6vb3c9tqseN2Me0dZloKZehpNOsYbrYj8';

describe('extraireIdClasseur', () => {
    it('extrait l\'identifiant d\'une adresse complète (cas réel collé par erreur)', () => {
        expect(extraireIdClasseur(`https://docs.google.com/spreadsheets/d/${ID}/edit?gid=0#gid=0`)).toBe(ID);
    });

    it('accepte les variantes d\'adresse', () => {
        expect(extraireIdClasseur(`https://docs.google.com/spreadsheets/d/${ID}`)).toBe(ID);
        expect(extraireIdClasseur(`docs.google.com/spreadsheets/d/${ID}/edit#gid=123`)).toBe(ID);
        expect(extraireIdClasseur(`https://docs.google.com/spreadsheets/u/1/d/${ID}/edit`)).toBe(ID);
        expect(extraireIdClasseur(`https://docs.google.com/spreadsheets/d/${ID}/copy`)).toBe(ID);
    });

    it('garde un identifiant déjà correct, en retirant les espaces autour', () => {
        expect(extraireIdClasseur(ID)).toBe(ID);
        expect(extraireIdClasseur(`  ${ID}\n`)).toBe(ID);
    });

    it('ne casse pas les valeurs vides ou inattendues', () => {
        expect(extraireIdClasseur('')).toBe('');
        expect(extraireIdClasseur(undefined)).toBe('');
        expect(extraireIdClasseur(null)).toBe('');
        expect(extraireIdClasseur('pas une adresse')).toBe('pas une adresse');
    });
});
