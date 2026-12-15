/**
 * set_data agent — merge static key/value pairs into the current data context.
 * Values support {{field}} and {{nested.field}} template references.
 */

export interface SetDataConfig {
    data: Record<string, unknown>;
}

function resolveTemplate(template: string, ctx: Record<string, unknown>): string {
    return template.replace(/\{\{([^}]+)\}\}/g, (_match, path: string) => {
        const val = getNestedValue(ctx, path.trim());
        if (val === undefined || val === null) return '';
        if (typeof val === 'object') return JSON.stringify(val);
        return String(val);
    });
}

function resolveValue(value: unknown, ctx: Record<string, unknown>): unknown {
    if (typeof value === 'string') return resolveTemplate(value, ctx);
    if (Array.isArray(value)) return value.map(v => resolveValue(v, ctx));
    if (value !== null && typeof value === 'object') {
        return Object.fromEntries(
            Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, resolveValue(v, ctx)])
        );
    }
    return value;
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

export function runSetDataAgent(
    config: SetDataConfig,
    input: Record<string, unknown>
): Record<string, unknown> {
    const result = { ...input };
    for (const [key, rawVal] of Object.entries(config.data ?? {})) {
        result[key] = resolveValue(rawVal, input);
    }
    return result;
}
