/**
 * Agent Condition — évalue une expression simple et retourne le résultat booléen
 * Expression supportée : opérateurs ===, !==, >, <, >=, <=, contains, startsWith, endsWith
 */

interface ConditionConfig {
    expression: string;
    true_label?: string;
    false_label?: string;
}

export function runConditionAgent(
    config: ConditionConfig,
    input: Record<string, unknown>
): { result: boolean; label: string; branch: 'true' | 'false' } {
    const result = evaluateExpression(config.expression, input);
    const label = result ? (config.true_label || 'Vrai') : (config.false_label || 'Faux');
    return { result, label, branch: result ? 'true' : 'false' };
}

/**
 * Évalue une expression de la forme :
 *   {{variable}} OPÉRATEUR "valeur"
 *   {{variable}} contains "texte"
 *   {{variable}} > 10
 *   {{variable}} === true
 */
function evaluateExpression(expression: string, input: Record<string, unknown>): boolean {
    // Résoudre les variables {{...}} dans l'expression
    const resolved = expression.replace(/\{\{([^}]+)\}\}/g, (_match, path: string) => {
        const value = getNestedValue(input, path.trim());
        if (value === null || value === undefined) return 'null';
        if (typeof value === 'string') return `"${value.replace(/"/g, '\\"')}"`;
        return String(value);
    });

    // Tenter l'évaluation sécurisée
    try {
        return safeEval(resolved);
    } catch {
        // Fallback : évaluation simple par pattern matching
        return simpleEval(expression, input);
    }
}

/**
 * Évaluation sécurisée — supporte uniquement les opérateurs de comparaison
 */
function safeEval(expr: string): boolean {
    // Supporte : contains, startsWith, endsWith
    const containsMatch = expr.match(/^"(.*)"\s+contains\s+"(.*)"/i);
    if (containsMatch) return containsMatch[1].includes(containsMatch[2]);

    const startsMatch = expr.match(/^"(.*)"\s+startsWith\s+"(.*)"/i);
    if (startsMatch) return startsMatch[1].startsWith(startsMatch[2]);

    const endsMatch = expr.match(/^"(.*)"\s+endsWith\s+"(.*)"/i);
    if (endsMatch) return endsMatch[1].endsWith(endsMatch[2]);

    // Opérateurs de comparaison standards
    const ops = ['===', '!==', '>=', '<=', '>', '<'];
    for (const op of ops) {
        const idx = expr.indexOf(op);
        if (idx !== -1) {
            const left = parseValue(expr.slice(0, idx).trim());
            const right = parseValue(expr.slice(idx + op.length).trim());
            switch (op) {
                case '===': return left === right;
                case '!==': return left !== right;
                case '>=': return (left as number) >= (right as number);
                case '<=': return (left as number) <= (right as number);
                case '>': return (left as number) > (right as number);
                case '<': return (left as number) < (right as number);
            }
        }
    }

    // Valeur brute (truthy/falsy)
    const val = parseValue(expr.trim());
    return Boolean(val);
}

function parseValue(s: string): unknown {
    if (s === 'null' || s === 'undefined') return null;
    if (s === 'true') return true;
    if (s === 'false') return false;
    if (/^-?\d+(\.\d+)?$/.test(s)) return parseFloat(s);
    if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
        return s.slice(1, -1);
    }
    return s;
}

function simpleEval(expression: string, input: Record<string, unknown>): boolean {
    // Cas simple : vérifier si une variable est truthy
    const match = expression.match(/\{\{([^}]+)\}\}/);
    if (match) {
        const value = getNestedValue(input, match[1].trim());
        return Boolean(value);
    }
    return false;
}

function getNestedValue(obj: Record<string, unknown>, path: string): unknown {
    const parts = path.split('.');
    let current: unknown = obj;
    for (const part of parts) {
        if (current === null || current === undefined || typeof current !== 'object') return undefined;
        current = (current as Record<string, unknown>)[part];
    }
    return current;
}
