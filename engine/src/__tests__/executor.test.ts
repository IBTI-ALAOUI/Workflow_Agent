import { describe, it, expect } from 'vitest';

// ─── Tests de resolveInputTemplate (logique pure extraite de executor.ts) ─────

/**
 * Réplique la fonction resolveInputTemplate de executor.ts pour tester
 * la logique de résolution de templates sans dépendre de Prisma.
 *
 * Note importante : JSON.stringify ajoute des quotes pour les strings.
 * Les templates ne doivent donc PAS avoir de quotes autour des {{placeholders}}
 * pour les strings. Format correct : {"text": {{text}}}
 */
function resolveInputTemplate(
    template: string,
    currentInput: Record<string, unknown>,
    stepOutputs: Record<string, Record<string, unknown>>,
): Record<string, unknown> {
    function getNestedValue(obj: Record<string, unknown>, path: string): unknown {
        if (!path) return obj;
        const parts = path.split('.');
        let current: unknown = obj;
        for (const part of parts) {
            if (current === null || current === undefined || typeof current !== 'object') return undefined;
            current = (current as Record<string, unknown>)[part];
        }
        return current;
    }

    try {
        const resolved = template.replace(/\{\{([^}]+)\}\}/g, (_match, path: string) => {
            const trimmed = path.trim();
            if (trimmed.startsWith('outputs.')) {
                const parts = trimmed.slice(8).split('.');
                const agentId = parts[0];
                const field = parts.slice(1).join('.');
                const output = stepOutputs[agentId];
                if (output) {
                    const value = field ? getNestedValue(output, field) : output;
                    return value !== undefined ? JSON.stringify(value) : 'null';
                }
                return 'null';
            }
            const value = getNestedValue(currentInput, trimmed);
            return value !== undefined ? JSON.stringify(value) : 'null';
        });
        return JSON.parse(resolved);
    } catch {
        return currentInput;
    }
}

// ─── Résolution de templates ──────────────────────────────────────────────────

describe('resolveInputTemplate', () => {
    it('résout une variable string (sans quotes dans le template)', () => {
        // JSON.stringify("Bonjour") = "Bonjour" (avec quotes)
        // Template sans quotes : {"text": {{text}}} → {"text": "Bonjour"}
        const result = resolveInputTemplate('{"text": {{text}}}', { text: 'Bonjour' }, {});
        expect(result).toEqual({ text: 'Bonjour' });
    });

    it('résout plusieurs variables string', () => {
        const result = resolveInputTemplate(
            '{"titre": {{title}}, "corps": {{body}}}',
            { title: 'Hello', body: 'World' },
            {},
        );
        expect(result).toEqual({ titre: 'Hello', corps: 'World' });
    });

    it('résout des variables imbriquées', () => {
        const result = resolveInputTemplate(
            '{"email": {{message.from}}}',
            { message: { from: 'user@example.com', subject: 'Test' } },
            {},
        );
        expect(result).toEqual({ email: 'user@example.com' });
    });

    it('résout une référence à la sortie d\'un agent précédent', () => {
        const result = resolveInputTemplate(
            '{"reponse": {{outputs.agent-1.text}}}',
            {},
            { 'agent-1': { text: 'Réponse de l\'IA' } },
        );
        expect(result).toEqual({ reponse: 'Réponse de l\'IA' });
    });

    it('résout un champ imbriqué dans la sortie d\'un agent', () => {
        const result = resolveInputTemplate(
            '{"status": {{outputs.agent-1.data.status}}}',
            {},
            { 'agent-1': { data: { status: 'success' } } },
        );
        expect(result).toEqual({ status: 'success' });
    });

    it('retourne null pour une variable inexistante', () => {
        // La résolution renvoie 'null' (sans quotes) → JSON null
        const result = resolveInputTemplate('{"val": {{missing}}}', {}, {});
        expect(result).toEqual({ val: null });
    });

    it('retourne null pour une sortie d\'agent inexistante', () => {
        const result = resolveInputTemplate('{"val": {{outputs.agent-x.text}}}', {}, {});
        expect(result).toEqual({ val: null });
    });

    it('retourne currentInput si le template est invalide', () => {
        const fallback = { original: 'data' };
        const result = resolveInputTemplate('invalid json {{{', fallback, {});
        expect(result).toEqual(fallback);
    });

    it('résout un template avec des valeurs numériques', () => {
        // JSON.stringify(42) = "42" (sans quotes) → {"total": 42}
        const result = resolveInputTemplate(
            '{"total": {{count}}}',
            { count: 42 },
            {},
        );
        expect(result).toEqual({ total: 42 });
    });

    it('résout un template avec des booléens', () => {
        // JSON.stringify(true) = "true" (sans quotes) → {"active": true}
        const result = resolveInputTemplate(
            '{"active": {{active}}}',
            { active: true },
            {},
        );
        expect(result).toEqual({ active: true });
    });

    it('résout un template qui renvoie toute la sortie d\'un agent', () => {
        const result = resolveInputTemplate(
            '{"full": {{outputs.agent-1}}}',
            {},
            { 'agent-1': { text: 'hello', count: 3 } },
        );
        expect(result).toEqual({ full: { text: 'hello', count: 3 } });
    });
});

// ─── Anti-doublon (simulé) ──────────────────────────────────────────────────

describe('Anti-doublon (logique de processed_events)', () => {
    it('un même external_id ne doit pas être traité deux fois', () => {
        const processed = new Set<string>();

        const triggerId = 'trigger-1';
        const externalId1 = 'telegram_12345';
        const externalId2 = 'telegram_12346';
        const externalId1Dup = 'telegram_12345'; // doublon

        // Premier événement — pas encore traité
        const key1 = `${triggerId}:${externalId1}`;
        expect(processed.has(key1)).toBe(false);
        processed.add(key1);

        // Deuxième événement (différent) — pas encore traité
        const key2 = `${triggerId}:${externalId2}`;
        expect(processed.has(key2)).toBe(false);
        processed.add(key2);

        // Doublon du premier — déjà traité
        expect(processed.has(key1)).toBe(true);
    });

    it('anti-doublon pour les emails (basé sur UID)', () => {
        const processed = new Set<string>();
        const triggerId = 'trigger-email-1';

        // Email UID 100 — premier passage
        const key = `${triggerId}:email_100`;
        expect(processed.has(key)).toBe(false);
        processed.add(key);

        // Même UID — déjà traité
        expect(processed.has(key)).toBe(true);
    });

    it('anti-doublon respecte la contrainte unique (trigger_id, external_id)', () => {
        // Simule la contrainte @@unique([trigger_id, external_id]) de Prisma
        const db = new Set<string>();
        const triggerA = 'trigger-A';
        const triggerB = 'trigger-B';
        const eventId = 'event_999';

        // Même event sur triggerA → OK
        const keyA = `${triggerA}:${eventId}`;
        expect(db.has(keyA)).toBe(false);
        db.add(keyA);

        // Même event sur triggerB → OK (trigger différent)
        const keyB = `${triggerB}:${eventId}`;
        expect(db.has(keyB)).toBe(false);
        db.add(keyB);

        // Même event sur triggerA → déjà traité
        expect(db.has(keyA)).toBe(true);
    });
});
