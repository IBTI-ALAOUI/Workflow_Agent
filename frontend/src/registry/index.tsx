/**
 * Registre de composants React.
 *
 * Un agent déclare un schéma de sortie JSON ; on l'associe ici à un composant qui affiche ses résultats
 * (tableau, carte de résultat, graphique). Le composant formulaire fait le chemin inverse : il envoie
 * des données au workflow via son webhook.
 */
import type { ComponentType } from 'react';
import type { FieldSpec } from '../editor/fields';
import { DynamicForm, ResultCard, ResultChart, ResultTable, type OutputComponentProps } from './components';
import type { ComponentSpec, Output, OutputComponentType } from './outputData';

export interface RegistryEntry {
    type: OutputComponentType;
    label: string;
    description: string;
    /** Réglages proposés dans l'éditeur pour ce composant. */
    propFields: FieldSpec[];
    defaultProps: Record<string, unknown>;
    Component: ComponentType<OutputComponentProps>;
}

export const OUTPUT_REGISTRY: Record<OutputComponentType, RegistryEntry> = {
    table: {
        type: 'table',
        label: 'Tableau',
        description: 'Une ligne par résultat (ou par élément d’une liste)',
        propFields: [
            { key: 'rows_key', label: 'Liste à afficher (optionnel)', kind: 'text', placeholder: 'resultats', help: 'Propriété de la sortie qui contient la liste de lignes.' },
            { key: 'columns', label: 'Colonnes (séparées par des virgules)', kind: 'list', placeholder: 'sujet, score' },
        ],
        defaultProps: {},
        Component: ResultTable,
    },
    card: {
        type: 'card',
        label: 'Carte de résultat',
        description: 'Le dernier résultat sous forme de fiche',
        propFields: [
            { key: 'title_field', label: 'Champ du titre', kind: 'text', placeholder: 'sujet' },
            { key: 'fields', label: 'Champs affichés (vide = tous)', kind: 'list', placeholder: 'resume, urgence' },
        ],
        defaultProps: {},
        Component: ResultCard,
    },
    chart: {
        type: 'chart',
        label: 'Graphique',
        description: 'Évolution de valeurs numériques',
        propFields: [
            { key: 'kind', label: 'Type', kind: 'select', options: [{ value: 'bar', label: 'Barres' }, { value: 'line', label: 'Courbe' }] },
            { key: 'x_key', label: 'Axe horizontal (optionnel)', kind: 'text', placeholder: 'date' },
            { key: 'y_keys', label: 'Valeurs tracées (vide = toutes les numériques)', kind: 'list', placeholder: 'score' },
            { key: 'rows_key', label: 'Liste à tracer (optionnel)', kind: 'text' },
        ],
        defaultProps: { kind: 'bar' },
        Component: ResultChart,
    },
};

export const OUTPUT_TYPES = Object.keys(OUTPUT_REGISTRY) as OutputComponentType[];

export const estComposantConnu = (type: string): type is OutputComponentType => type in OUTPUT_REGISTRY;

/** Affiche des sorties d'agent avec le composant associé (message clair si le composant est inconnu). */
export function ResultView({ component, outputs }: { component: ComponentSpec; outputs: Output[] }) {
    if (!estComposantConnu(component.type)) {
        return <p className="text-sm text-orange-700">Composant inconnu : « {String(component.type)} ».</p>;
    }
    const { Component } = OUTPUT_REGISTRY[component.type];
    return <Component outputs={outputs} props={component.props} />;
}

export { DynamicForm };
export type { ComponentSpec, OutputComponentType } from './outputData';
