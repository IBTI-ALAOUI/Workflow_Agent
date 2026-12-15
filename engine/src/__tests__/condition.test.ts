import { describe, it, expect } from 'vitest';
import { runConditionAgent } from '../agents/condition';

// ─── Évaluation des conditions ────────────────────────────────────────────────

describe('runConditionAgent', () => {
    it('évalue === avec des chaînes', () => {
        const result = runConditionAgent(
            { expression: '{{status}} === "active"', true_label: 'Actif', false_label: 'Inactif' },
            { status: 'active' },
        );
        expect(result.result).toBe(true);
        expect(result.branch).toBe('true');
        expect(result.label).toBe('Actif');
    });

    it('évalue === avec un nombre', () => {
        const result = runConditionAgent(
            { expression: '{{count}} === 42' },
            { count: 42 },
        );
        expect(result.result).toBe(true);
        expect(result.branch).toBe('true');
    });

    it('évalue !== correctement', () => {
        const result = runConditionAgent(
            { expression: '{{status}} !== "active"' },
            { status: 'paused' },
        );
        expect(result.result).toBe(true);
    });

    it('évale > avec des nombres', () => {
        expect(runConditionAgent({ expression: '{{value}} > 10' }, { value: 15 }).result).toBe(true);
        expect(runConditionAgent({ expression: '{{value}} > 10' }, { value: 5 }).result).toBe(false);
    });

    it('évalue >= correctement', () => {
        expect(runConditionAgent({ expression: '{{value}} >= 10' }, { value: 10 }).result).toBe(true);
        expect(runConditionAgent({ expression: '{{value}} >= 10' }, { value: 9 }).result).toBe(false);
    });

    it('évalue < correctement', () => {
        expect(runConditionAgent({ expression: '{{value}} < 100' }, { value: 50 }).result).toBe(true);
        expect(runConditionAgent({ expression: '{{value}} < 100' }, { value: 150 }).result).toBe(false);
    });

    it('évalue <= correctement', () => {
        expect(runConditionAgent({ expression: '{{value}} <= 100' }, { value: 100 }).result).toBe(true);
        expect(runConditionAgent({ expression: '{{value}} <= 100' }, { value: 101 }).result).toBe(false);
    });

    it('évalue contains avec des chaînes', () => {
        const result = runConditionAgent(
            { expression: '{{text}} contains "urgent"' },
            { text: 'Ceci est un message urgent' },
        );
        expect(result.result).toBe(true);
    });

    it('évalue contains (cas négatif)', () => {
        const result = runConditionAgent(
            { expression: '{{text}} contains "urgent"' },
            { text: 'Message normal' },
        );
        expect(result.result).toBe(false);
    });

    it('évalue startsWith', () => {
        expect(runConditionAgent({ expression: '{{text}} startsWith "Hello"' }, { text: 'Hello world' }).result).toBe(true);
        expect(runConditionAgent({ expression: '{{text}} startsWith "Hello"' }, { text: 'Hi world' }).result).toBe(false);
    });

    it('évalue endsWith', () => {
        expect(runConditionAgent({ expression: '{{text}} endsWith ".com"' }, { text: 'example.com' }).result).toBe(true);
        expect(runConditionAgent({ expression: '{{text}} endsWith ".com"' }, { text: 'example.org' }).result).toBe(false);
    });

    it('utilise les labels personnalisés', () => {
        const result = runConditionAgent(
            { expression: '{{value}} > 10', true_label: 'Grand', false_label: 'Petit' },
            { value: 20 },
        );
        expect(result.label).toBe('Grand');
    });

    it('utilise les labels par défaut', () => {
        const result = runConditionAgent(
            { expression: '{{value}} > 10' },
            { value: 5 },
        );
        expect(result.label).toBe('Faux');
    });

    it('gère les variables imbriquées (nested)', () => {
        const result = runConditionAgent(
            { expression: '{{message.status}} === "ok"' },
            { message: { status: 'ok' } },
        );
        expect(result.result).toBe(true);
    });

    it('gère les valeurs null (fallback falsy)', () => {
        const result = runConditionAgent(
            { expression: '{{missing}} === null' },
            {},
        );
        expect(result.result).toBe(true);
    });

    it('retourne false pour une variable inexistante évaluée en truthy', () => {
        const result = runConditionAgent(
            { expression: '{{nonexistent}}' },
            {},
        );
        // La variable n'existe pas → résolue en 'null' → falsy
        expect(result.result).toBe(false);
    });

    it('retourne true pour une valeur truthy brute', () => {
        const result = runConditionAgent(
            { expression: '{{active}}' },
            { active: true },
        );
        expect(result.result).toBe(true);
    });
});
