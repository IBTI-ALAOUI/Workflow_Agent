/**
 * Convertit un JSON Schema (format simplifié) en schéma Zod.
 *
 * Formats supportés (MVP) :
 *   string, number, boolean, enum, array, object (imbriqué max 2 niveaux)
 *
 * Exemple de schéma :
 *   {
 *     type: "object",
 *     properties: {
 *       summary:  { type: "string",  required: true },
 *       useful:   { type: "boolean", required: true },
 *       tags:     { type: "array",   items: { type: "string" } },
 *       category: { type: "enum",    values: ["a","b"], required: true }
 *     }
 *   }
 *
 * Sécurité :
 *   - Taille maximale de la chaîne JSON du schéma : 10 Ko (limite de sortie LLM)
 *   - Profondeur maximale d'imbrication : 2 niveaux
 */

import { z } from 'zod';

const MAX_SCHEMA_SIZE = 10 * 1024; // 10 Ko
const MAX_DEPTH = 2;

export type JsonSchema = {
  type: 'string' | 'number' | 'boolean' | 'enum' | 'array' | 'object';
  required?: boolean;
  values?: string[];          // pour enum
  items?: JsonSchema;         // pour array
  properties?: Record<string, JsonSchema>; // pour object
};

export class JsonSchemaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'JsonSchemaError';
  }
}

/**
 * Valide la taille et la structure du schéma avant conversion.
 */
export function validateJsonSchema(schema: unknown): asserts schema is JsonSchema {
  if (schema === null || typeof schema !== 'object') {
    throw new JsonSchemaError('Schéma invalide : doit être un objet');
  }
  const s = schema as Record<string, unknown>;
  const raw = JSON.stringify(schema);
  if (raw.length > MAX_SCHEMA_SIZE) {
    throw new JsonSchemaError(`Schéma trop volumineux (${raw.length} > ${MAX_SCHEMA_SIZE} octets)`);
  }
  if (typeof s.type !== 'string') {
    throw new JsonSchemaError("Champ 'type' manquant ou invalide");
  }
  const allowed = ['string', 'number', 'boolean', 'enum', 'array', 'object'];
  if (!allowed.includes(s.type)) {
    throw new JsonSchemaError(`Type '${s.type}' non supporté. Autorisés : ${allowed.join(', ')}`);
  }
  if (s.type === 'enum' && (!Array.isArray(s.values) || !s.values.every((v) => typeof v === 'string'))) {
    throw new JsonSchemaError("Pour 'enum', 'values' doit être un tableau de chaînes");
  }
  if (s.type === 'array' && s.items !== undefined && typeof s.items !== 'object') {
    throw new JsonSchemaError("Pour 'array', 'items' doit être un objet");
  }
  if (s.type === 'object' && s.properties !== undefined && typeof s.properties !== 'object') {
    throw new JsonSchemaError("Pour 'object', 'properties' doit être un objet");
  }
}

/**
 * Convertit un JsonSchema en Zod (récursif, profondeur limitée).
 */
function toZod(schema: JsonSchema, depth: number): z.ZodType {
  if (depth > MAX_DEPTH) {
    throw new JsonSchemaError(`Profondeur d'imbrication maximale (${MAX_DEPTH}) dépassée`);
  }

  let base: z.ZodType;
  switch (schema.type) {
    case 'string':
      base = z.string();
      break;
    case 'number':
      base = z.number();
      break;
    case 'boolean':
      base = z.boolean();
      break;
    case 'enum':
      base = z.enum((schema.values as [string, ...string[]]) ?? []);
      break;
    case 'array':
      base = z.array(toZod(schema.items ?? { type: 'string' }, depth + 1));
      break;
    case 'object': {
      const props: Record<string, z.ZodType> = {};
      const propsObj = (schema.properties ?? {}) as Record<string, JsonSchema>;
      for (const [key, sub] of Object.entries(propsObj)) {
        props[key] = toZod(sub, depth + 1);
      }
      base = z.object(props);
      break;
    }
    default:
      throw new JsonSchemaError(`Type inconnu : ${schema.type}`);
  }

  // Les champs optionnels deviennent .optional()
  if (schema.required === false) {
    return base.optional();
  }
  return base;
}

/**
 * Convertit un JSON Schema en schéma Zod (objet complet).
 * Le résultat est un z.object dont les propriétés correspondent aux champs du schéma.
 */
export function jsonSchemaToZod(schema: unknown): z.ZodType {
  validateJsonSchema(schema);
  return toZod(schema, 0);
}

/**
 * Valide une valeur contre un JSON Schema (via Zod).
 * Retourne { success, data, error }.
 */
export function validateAgainstSchema(schema: unknown, value: unknown): { success: boolean; data?: unknown; error?: string } {
  try {
    const zod = jsonSchemaToZod(schema);
    const result = zod.safeParse(value);
    if (result.success) {
      return { success: true, data: result.data };
    }
    const msg = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    return { success: false, error: msg };
  } catch (e) {
    return { success: false, error: (e as Error).message };
  }
}

/**
 * Limite la taille d'une chaîne à MAX_SCHEMA_SIZE (sécurité : pas d'exécution de code, pas d'HTML).
 */
export function truncateForSafety(text: string, max = MAX_SCHEMA_SIZE): string {
  if (text.length <= max) return text;
  return text.slice(0, max);
}