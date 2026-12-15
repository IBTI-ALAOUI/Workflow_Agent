package com.workflowagent.service;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.workflowagent.service.GraphValidator.Lien;
import java.util.List;
import org.junit.jupiter.api.Test;

class GraphValidatorTest {

    @Test
    void grapheLineaireSansCycle() {
        assertFalse(GraphValidator.contientCycle(List.of(new Lien("t", "a"), new Lien("a", "b"))));
    }

    @Test
    void grapheVideSansCycle() {
        assertFalse(GraphValidator.contientCycle(List.of()));
    }

    @Test
    void branchesEtFusionsSansCycle() {
        // t -> a, t -> b, a -> c, b -> c (losange)
        assertFalse(GraphValidator.contientCycle(List.of(
                new Lien("t", "a"), new Lien("t", "b"), new Lien("a", "c"), new Lien("b", "c"))));
    }

    @Test
    void cycleSimpleDetecte() {
        assertTrue(GraphValidator.contientCycle(List.of(new Lien("a", "b"), new Lien("b", "a"))));
    }

    @Test
    void autoBoucleDetectee() {
        assertTrue(GraphValidator.contientCycle(List.of(new Lien("a", "a"))));
    }

    @Test
    void cycleLointainDetecte() {
        assertTrue(GraphValidator.contientCycle(List.of(
                new Lien("t", "a"), new Lien("a", "b"), new Lien("b", "c"), new Lien("c", "a"))));
    }

    @Test
    void creeraitCycleAvantEcriture() {
        List<Lien> existants = List.of(new Lien("t", "a"), new Lien("a", "b"));
        assertTrue(GraphValidator.creeraitCycle(existants, new Lien("b", "a")));
        assertFalse(GraphValidator.creeraitCycle(existants, new Lien("t", "b")));
    }
}
