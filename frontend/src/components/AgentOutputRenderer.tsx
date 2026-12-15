import React from 'react';
import { BarChart2, Table2, FileText, BadgeCheck } from 'lucide-react';

/**
 * AgentOutputRenderer — rendu d'une sortie d'agent selon son schéma JSON.
 * Chaque champ du schéma peut être associé à un composant :
 *   array   → tableau
 *   object  → carte
 *   number  → graphique / indicateur
 *   string  → texte
 *   boolean → badge
 *   enum    → badge coloré
 *
 * Les données reçues sont déjà validées (Zod côté engine).
 * Aucun HTML brut n'est exécuté : tout est rendu en texte pur.
 */

export type FieldSchema = {
  type: 'string' | 'number' | 'boolean' | 'enum' | 'array' | 'object';
  required?: boolean;
  values?: string[];
  items?: FieldSchema;
  properties?: Record<string, FieldSchema>;
};

function safeText(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  try { return JSON.stringify(v); } catch { return String(v); }
}

function Field({ schema, value }: { schema: FieldSchema; value: unknown }) {
  if (value === undefined || value === null) {
    return <span className="text-slate-300 text-xs">—</span>;
  }

  switch (schema.type) {
    case 'string':
      return <span className="text-sm text-slate-700 break-words">{safeText(value)}</span>;
    case 'number':
      return <span className="text-sm font-medium text-slate-900">{safeText(value)}</span>;
    case 'boolean':
      return (
        <span className={`inline-flex items-center gap-1 text-xs font-medium rounded-full px-2 py-0.5 ${
          value ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
        }`}>
          <BadgeCheck className="w-3 h-3" />{value ? 'Oui' : 'Non'}
        </span>
      );
    case 'enum':
      return (
        <span className="inline-flex items-center text-xs font-medium rounded-full px-2 py-0.5 bg-indigo-50 text-indigo-700">
          {safeText(value)}
        </span>
      );
    case 'array':
      return <ArrayView schema={schema} value={value as unknown[]} />;
    case 'object':
      return <ObjectView schema={schema} value={value as Record<string, unknown>} />;
    default:
      return <span className="text-sm text-slate-500">{safeText(value)}</span>;
  }
}

function ArrayView({ schema, value }: { schema: FieldSchema; value: unknown[] }) {
  if (!Array.isArray(value) || value.length === 0) {
    return <p className="text-xs text-slate-400">Aucun élément</p>;
  }
  const itemSchema: FieldSchema = schema.items ?? { type: 'string' };
  return (
    <div className="border border-slate-200 rounded-lg overflow-hidden">
      <table className="w-full text-xs">
        <tbody className="divide-y divide-slate-100">
          {value.map((item, i) => (
            <tr key={i} className={i % 2 ? 'bg-slate-50/50' : ''}>
              <td className="p-2 align-top">
                <Field schema={itemSchema} value={item} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ObjectView({ schema, value }: { schema: FieldSchema; value: Record<string, unknown> }) {
  const props = schema.properties ?? {};
  const keys = Object.keys(props);
  if (keys.length === 0) {
    return <pre className="bg-slate-50 rounded p-2 text-xs text-slate-600 overflow-auto">{JSON.stringify(value, null, 2)}</pre>;
  }
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
      {keys.map((key) => {
        const sub: FieldSchema = props[key];
        return (
          <div key={key} className="bg-slate-50 rounded-lg p-2.5">
            <p className="text-[10px] uppercase tracking-wide text-slate-400 font-medium mb-0.5">{key}</p>
            <Field schema={sub} value={value[key]} />
          </div>
        );
      })}
    </div>
  );
}

export function AgentOutputRenderer({
  schema,
  data,
}: {
  schema: FieldSchema | null | undefined;
  data: Record<string, unknown> | null | undefined;
}) {
  if (!data) {
    return <p className="text-xs text-slate-400">Aucune donnée</p>;
  }
  if (!schema || !schema.properties) {
    // Pas de schéma : afficher en JSON brut (sécurisé, pas d'HTML)
    return <pre className="bg-slate-50 rounded-lg p-3 text-xs text-slate-700 overflow-auto max-h-60">{JSON.stringify(data, null, 2)}</pre>;
  }
  const keys = Object.keys(schema.properties);
  return (
    <div className="space-y-2">
      {keys.map((key) => {
        const sub: FieldSchema = schema.properties![key];
        return (
          <div key={key} className="flex items-start gap-2">
            <span className="text-[11px] font-medium text-slate-400 shrink-0 w-24 pt-0.5">{key}</span>
            <div className="flex-1">
              <Field schema={sub} value={data[key]} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export const OUTPUT_COMPONENTS = {
  array: { icon: Table2, label: 'Tableau' },
  object: { icon: FileText, label: 'Carte' },
  number: { icon: BarChart2, label: 'Graphique' },
};