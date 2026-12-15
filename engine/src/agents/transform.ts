/**
 * Agent Transform — restructure et transforme les données JSON entre étapes
 *
 * Opérations supportées :
 *   - extract   : extrait un champ  { op: "extract", field: "body.items" }
 *   - set       : ajoute/écrase     { op: "set", field: "status", value: "ok" }
 *   - rename    : renomme un champ  { op: "rename", from: "msg", to: "text" }
 *   - delete    : supprime un champ { op: "delete", field: "headers" }
 *   - template  : construit un objet JSON avec templates {{var}}
 *                 { op: "template", output: "{\"message\": \"{{text}}\"}" }
 *   - pick      : garde seulement certains champs { op: "pick", fields: ["text","from"] }
 *   - number    : convertit en nombre { op: "number", field: "count" }
 *   - uppercase : met en majuscules  { op: "uppercase", field: "text" }
 *   - lowercase : met en minuscules  { op: "lowercase", field: "text" }
 *   - trim      : supprime espaces   { op: "trim", field: "text" }
 */

export interface TransformOperation {
    op: 'extract' | 'set' | 'rename' | 'delete' | 'template' | 'pick' | 'number' | 'uppercase' | 'lowercase' | 'trim';
    field?: string;
    from?: string;
    to?: string;
    value?: unknown;
    output?: string;
    fields?: string[];
}

export interface TransformConfig {
    operations: TransformOperation[];
}

export function runTransformAgent(
    config: TransformConfig,
    input: Record<string, unknown>
): Record<string, unknown> {
    if (!config.operations || !Array.isArray(config.operations)) {
        return input;
    }

    let result: Record<string, unknown> = { ...input };

    for (const op of config.operations) {
        try {
            result = applyOperation(op, result, input);
        } catch (err) {
            // Log l'erreur mais continue les opérations suivantes
            console.warn(`Transform op "${op.op}" échouée:`, (err as Error).message);
        }
    }

    return result;
}

function applyOperation(
    op: TransformOperation,
    current: Record<string, unknown>,
    original: Record<string, unknown>
): Record<string, unknown> {
    switch (op.op) {
        case 'extract': {
            if (!op.field) return current;
            const value = getNestedValue(current, op.field);
            if (value !== undefined && typeof value === 'object' && value !== null && !Array.isArray(value)) {
                return value as Record<string, unknown>;
            }
            // Si c'est un tableau ou une valeur primitive, l'encapsuler
            return { value, _source: op.field };
        }

        case 'set': {
            if (!op.field) return current;
            const val = typeof op.value === 'string'
                ? resolveTemplate(op.value, current)
                : op.value;
            return setNestedValue({ ...current }, op.field, val);
        }

        case 'rename': {
            if (!op.from || !op.to) return current;
            const copy = { ...current };
            const val = getNestedValue(copy, op.from);
            if (val !== undefined) {
                setNestedValue(copy, op.to, val);
                deleteNestedValue(copy, op.from);
            }
            return copy;
        }

        case 'delete': {
            if (!op.field) return current;
            const copy = { ...current };
            deleteNestedValue(copy, op.field);
            return copy;
        }

        case 'template': {
            if (!op.output) return current;
            try {
                const resolved = resolveTemplate(op.output, current);
                const parsed = JSON.parse(resolved);
                if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
                    return parsed as Record<string, unknown>;
                }
                return { value: parsed };
            } catch {
                return { text: resolveTemplate(op.output, current) };
            }
        }

        case 'pick': {
            if (!op.fields || !Array.isArray(op.fields)) return current;
            const picked: Record<string, unknown> = {};
            for (const field of op.fields) {
                const val = getNestedValue(current, field);
                if (val !== undefined) {
                    setNestedValue(picked, field, val);
                }
            }
            return picked;
        }

        case 'number': {
            if (!op.field) return current;
            const copy = { ...current };
            const val = getNestedValue(copy, op.field);
            const num = Number(val);
            if (!isNaN(num)) {
                setNestedValue(copy, op.field, num);
            }
            return copy;
        }

        case 'uppercase': {
            if (!op.field) return current;
            const copy = { ...current };
            const val = getNestedValue(copy, op.field);
            if (typeof val === 'string') {
                setNestedValue(copy, op.field, val.toUpperCase());
            }
            return copy;
        }

        case 'lowercase': {
            if (!op.field) return current;
            const copy = { ...current };
            const val = getNestedValue(copy, op.field);
            if (typeof val === 'string') {
                setNestedValue(copy, op.field, val.toLowerCase());
            }
            return copy;
        }

        case 'trim': {
            if (!op.field) return current;
            const copy = { ...current };
            const val = getNestedValue(copy, op.field);
            if (typeof val === 'string') {
                setNestedValue(copy, op.field, val.trim());
            }
            return copy;
        }

        default:
            return current;
    }
}

function resolveTemplate(template: string, input: Record<string, unknown>): string {
    return template.replace(/\{\{([^}]+)\}\}/g, (_match, path: string) => {
        const value = getNestedValue(input, path.trim());
        if (value === undefined || value === null) return '';
        if (typeof value === 'object') return JSON.stringify(value);
        return String(value);
    });
}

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

function setNestedValue(obj: Record<string, unknown>, path: string, value: unknown): Record<string, unknown> {
    const parts = path.split('.');
    let current: Record<string, unknown> = obj;
    for (let i = 0; i < parts.length - 1; i++) {
        if (typeof current[parts[i]] !== 'object' || current[parts[i]] === null) {
            current[parts[i]] = {};
        }
        current = current[parts[i]] as Record<string, unknown>;
    }
    current[parts[parts.length - 1]] = value;
    return obj;
}

function deleteNestedValue(obj: Record<string, unknown>, path: string): void {
    const parts = path.split('.');
    let current: Record<string, unknown> = obj;
    for (let i = 0; i < parts.length - 1; i++) {
        if (typeof current[parts[i]] !== 'object' || current[parts[i]] === null) return;
        current = current[parts[i]] as Record<string, unknown>;
    }
    delete current[parts[parts.length - 1]];
}
