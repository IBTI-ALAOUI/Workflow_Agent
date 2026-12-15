package com.workflowagent.service;

import java.util.ArrayDeque;
import java.util.Collection;
import java.util.Deque;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/** Vérifie que le graphe d'un workflow est un DAG (aucune boucle). */
public final class GraphValidator {

    /** Un lien source -> cible. */
    public record Lien(String source, String cible) {
    }

    private GraphValidator() {
    }

    /** Vrai si les liens contiennent un cycle (algorithme de Kahn : tri topologique). */
    public static boolean contientCycle(Collection<Lien> liens) {
        Map<String, Integer> degresEntrants = new HashMap<>();
        Map<String, List<String>> suivants = new HashMap<>();
        for (Lien l : liens) {
            degresEntrants.putIfAbsent(l.source(), 0);
            degresEntrants.merge(l.cible(), 1, Integer::sum);
            suivants.computeIfAbsent(l.source(), k -> new java.util.ArrayList<>()).add(l.cible());
        }
        Deque<String> pret = new ArrayDeque<>();
        degresEntrants.forEach((noeud, degre) -> {
            if (degre == 0) pret.add(noeud);
        });
        int visites = 0;
        while (!pret.isEmpty()) {
            String noeud = pret.poll();
            visites++;
            for (String suivant : suivants.getOrDefault(noeud, List.of())) {
                if (degresEntrants.merge(suivant, -1, Integer::sum) == 0) pret.add(suivant);
            }
        }
        // Si tous les nœuds n'ont pas pu être ordonnés, il reste une boucle
        return visites < degresEntrants.size();
    }

    /** Vrai si ajouter {@code nouveau} aux liens existants créerait un cycle. */
    public static boolean creeraitCycle(Collection<Lien> existants, Lien nouveau) {
        java.util.List<Lien> tous = new java.util.ArrayList<>(existants);
        tous.add(nouveau);
        return contientCycle(tous);
    }
}
