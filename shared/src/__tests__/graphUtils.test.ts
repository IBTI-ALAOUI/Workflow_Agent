import { describe, it, expect } from 'vitest';
import { wouldCreateCycle, topologicalSort } from '../graphUtils';

// ─── Détection de cycles ──────────────────────────────────────────────────────

describe('wouldCreateCycle', () => {
    it('ne détecte pas de cycle dans un graphe linéaire', () => {
        const edges = [
            { source_id: 'trigger-1', target_agent_id: 'agent-a' },
            { source_id: 'agent-a', target_agent_id: 'agent-b' },
        ];
        expect(wouldCreateCycle(edges, { source_id: 'agent-b', target_agent_id: 'agent-c' })).toBe(false);
    });

    it('ne détecte pas de cycle pour un lien trigger → agent', () => {
        const edges: { source_id: string; target_agent_id: string }[] = [];
        expect(wouldCreateCycle(edges, { source_id: 'trigger-1', target_agent_id: 'agent-a' })).toBe(false);
    });

    it('détecte un cycle simple A → B → A', () => {
        const edges = [
            { source_id: 'agent-a', target_agent_id: 'agent-b' },
        ];
        expect(wouldCreateCycle(edges, { source_id: 'agent-b', target_agent_id: 'agent-a' })).toBe(true);
    });

    it('détecte un cycle dans un graphe complexe', () => {
        const edges = [
            { source_id: 'trigger-1', target_agent_id: 'agent-a' },
            { source_id: 'agent-a', target_agent_id: 'agent-b' },
            { source_id: 'agent-b', target_agent_id: 'agent-c' },
        ];
        // C → A crée un cycle A → B → C → A
        expect(wouldCreateCycle(edges, { source_id: 'agent-c', target_agent_id: 'agent-a' })).toBe(true);
    });

    it('ne détecte pas de cycle avec branches divergentes', () => {
        const edges = [
            { source_id: 'trigger-1', target_agent_id: 'agent-a' },
            { source_id: 'agent-a', target_agent_id: 'agent-b' },
            { source_id: 'agent-a', target_agent_id: 'agent-c' },
        ];
        // B → D ne crée pas de cycle
        expect(wouldCreateCycle(edges, { source_id: 'agent-b', target_agent_id: 'agent-d' })).toBe(false);
    });

    it('détecte un auto-cycle (A → A)', () => {
        const edges: { source_id: string; target_agent_id: string }[] = [];
        expect(wouldCreateCycle(edges, { source_id: 'agent-a', target_agent_id: 'agent-a' })).toBe(true);
    });
});

// ─── Tri topologique ──────────────────────────────────────────────────────────

describe('topologicalSort', () => {
    it('trie un graphe linéaire trigger → A → B', () => {
        const edges = [
            { source_type: 'trigger', source_id: 'trigger-1', target_agent_id: 'agent-a', sort_order: 0 },
            { source_type: 'agent', source_id: 'agent-a', target_agent_id: 'agent-b', sort_order: 0 },
        ];
        const result = topologicalSort('trigger-1', edges);
        expect(result).toEqual(['agent-a', 'agent-b']);
    });

    it('trie un graphe avec branches trigger → A → (B, C)', () => {
        const edges = [
            { source_type: 'trigger', source_id: 'trigger-1', target_agent_id: 'agent-a', sort_order: 0 },
            { source_type: 'agent', source_id: 'agent-a', target_agent_id: 'agent-b', sort_order: 0 },
            { source_type: 'agent', source_id: 'agent-a', target_agent_id: 'agent-c', sort_order: 1 },
        ];
        const result = topologicalSort('trigger-1', edges);
        expect(result).toEqual(['agent-a', 'agent-b', 'agent-c']);
    });

    it('respecte le sort_order pour les liens sortants', () => {
        const edges = [
            { source_type: 'trigger', source_id: 'trigger-1', target_agent_id: 'agent-b', sort_order: 1 },
            { source_type: 'trigger', source_id: 'trigger-1', target_agent_id: 'agent-a', sort_order: 0 },
        ];
        const result = topologicalSort('trigger-1', edges);
        expect(result).toEqual(['agent-a', 'agent-b']);
    });

    it('retourne un tableau vide si aucun agent n\'est relié au trigger', () => {
        const edges = [
            { source_type: 'agent', source_id: 'agent-a', target_agent_id: 'agent-b', sort_order: 0 },
        ];
        const result = topologicalSort('trigger-1', edges);
        expect(result).toEqual([]);
    });

    it('parcourt un graphe en diamant trigger → A → (B, C) → D', () => {
        const edges = [
            { source_type: 'trigger', source_id: 'trigger-1', target_agent_id: 'agent-a', sort_order: 0 },
            { source_type: 'agent', source_id: 'agent-a', target_agent_id: 'agent-b', sort_order: 0 },
            { source_type: 'agent', source_id: 'agent-a', target_agent_id: 'agent-c', sort_order: 1 },
            { source_type: 'agent', source_id: 'agent-b', target_agent_id: 'agent-d', sort_order: 0 },
            { source_type: 'agent', source_id: 'agent-c', target_agent_id: 'agent-d', sort_order: 0 },
        ];
        const result = topologicalSort('trigger-1', edges);
        // A en premier, puis B et C, puis D (B avant C grâce au sort_order)
        expect(result[0]).toBe('agent-a');
        expect(result[1]).toBe('agent-b');
        expect(result[2]).toBe('agent-c');
        expect(result[3]).toBe('agent-d');
    });

    it('ne visite pas un agent deux fois (anti-boucle)', () => {
        const edges = [
            { source_type: 'trigger', source_id: 'trigger-1', target_agent_id: 'agent-a', sort_order: 0 },
            { source_type: 'agent', source_id: 'agent-a', target_agent_id: 'agent-b', sort_order: 0 },
            { source_type: 'agent', source_id: 'agent-b', target_agent_id: 'agent-a', sort_order: 0 }, // boucle
        ];
        const result = topologicalSort('trigger-1', edges);
        // agent-a ne doit apparaître qu'une fois
        expect(result.filter(id => id === 'agent-a').length).toBe(1);
        expect(result).toContain('agent-b');
    });
});
