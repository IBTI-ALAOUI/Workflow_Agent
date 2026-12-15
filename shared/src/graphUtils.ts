/**
 * Détecte un cycle dans un graphe dirigé (algorithme DFS)
 * edges : liste de { source_id, target_agent_id }
 * newEdge : le lien à ajouter (non encore dans edges)
 * Retourne true si l'ajout crée un cycle.
 */
export function wouldCreateCycle(
    edges: { source_id: string; target_agent_id: string }[],
    newEdge: { source_id: string; target_agent_id: string }
): boolean {
    // Construire la liste d'adjacence (agent → agents suivants)
    const graph = new Map<string, string[]>();

    const addEdge = (from: string, to: string) => {
        if (!graph.has(from)) graph.set(from, []);
        graph.get(from)!.push(to);
    };

    for (const e of edges) {
        addEdge(e.source_id, e.target_agent_id);
    }
    // Ajouter le nouveau lien hypothétique
    addEdge(newEdge.source_id, newEdge.target_agent_id);

    // DFS pour détecter un cycle atteignant newEdge.source_id depuis newEdge.target_agent_id
    const visited = new Set<string>();
    const stack = [newEdge.target_agent_id];

    while (stack.length > 0) {
        const node = stack.pop()!;
        if (node === newEdge.source_id) return true;
        if (visited.has(node)) continue;
        visited.add(node);
        const neighbors = graph.get(node) || [];
        stack.push(...neighbors);
    }

    return false;
}

/**
 * Trie topologiquement les agents d'un workflow pour déterminer l'ordre d'exécution.
 * Retourne les IDs des agents dans l'ordre d'exécution (depuis le trigger).
 */
export function topologicalSort(
    triggerId: string,
    edges: { source_type: string; source_id: string; target_agent_id: string; sort_order: number }[]
): string[] {
    const result: string[] = [];
    const visited = new Set<string>();
    const queue: string[] = [];

    // Trouver les agents directement liés au trigger
    const fromTrigger = edges
        .filter((e) => e.source_type === 'trigger' && e.source_id === triggerId)
        .sort((a, b) => a.sort_order - b.sort_order)
        .map((e) => e.target_agent_id);

    queue.push(...fromTrigger);

    while (queue.length > 0) {
        const agentId = queue.shift()!;
        if (visited.has(agentId)) continue;
        visited.add(agentId);
        result.push(agentId);

        const next = edges
            .filter((e) => e.source_type === 'agent' && e.source_id === agentId)
            .sort((a, b) => a.sort_order - b.sort_order)
            .map((e) => e.target_agent_id);

        queue.push(...next);
    }

    return result;
}
