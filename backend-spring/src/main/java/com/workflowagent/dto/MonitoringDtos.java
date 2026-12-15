package com.workflowagent.dto;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.fasterxml.jackson.annotation.JsonUnwrapped;
import com.fasterxml.jackson.databind.JsonNode;
import com.workflowagent.domain.Run;
import com.workflowagent.domain.RunStep;
import com.workflowagent.domain.WorkflowStatus;
import java.time.Instant;
import java.util.List;
import java.util.Map;

/** Réponses du monitoring (champs en snake_case, comme le reste de l'API). */
public final class MonitoringDtos {

    private MonitoringDtos() {
    }

    // ── Statistiques d'un workflow ─────────────────────────────────────────

    public record JourStat(String date, int success, int failed) {
    }

    public record AgentStat(String agentId, String agentName, int totalCalls, int failedCalls, long avgDurationMs) {
    }

    /** Dernière erreur : étape en échec, ou erreur globale d'une exécution. */
    public record ErreurRecente(String runId, String agentName, String message, Instant at) {
    }

    public record WorkflowStats(
            String period,
            int totalRuns,
            int successRuns,
            int failedRuns,
            int successRate,
            long avgDurationMs,
            List<JourStat> runsPerDay,
            List<AgentStat> agentStats,
            List<ErreurRecente> recentErrors) {
    }

    // ── Page d'accueil : un indicateur par workflow ────────────────────────

    public record WorkflowGlobal(
            String id,
            String name,
            WorkflowStatus status,
            Instant lastRunAt,
            int totalRuns,
            int successRuns,
            int failedRuns,
            int successRate,
            long avgDurationMs) {
    }

    // ── Exécutions ─────────────────────────────────────────────────────────

    public record TriggerInfo(String name, String type) {
    }

    public record RunListItem(@JsonUnwrapped Run run, TriggerInfo trigger) {
    }

    public record AgentInfo(String id, String name, String type, Map<String, Object> schemaOutput,
                            Map<String, Object> outputComponent) {
    }

    /** Une sortie d'agent réussie, avec l'exécution dont elle provient. */
    public record ResultatItem(String runId, java.time.Instant at, Map<String, Object> output) {
    }

    /** Résultats d'un agent associé à un composant d'affichage (tableau, carte, graphique). */
    public record ResultatsAgent(String agentId, String agentName, String agentType,
                                 Map<String, Object> schemaOutput, Map<String, Object> component,
                                 List<ResultatItem> items) {
    }

    public record StepView(@JsonUnwrapped RunStep step, AgentInfo agent) {
    }

    public record RunDetail(@JsonUnwrapped Run run, TriggerInfo trigger, List<StepView> steps) {
    }

    // ── Temps réel ─────────────────────────────────────────────────────────

    /** Corps envoyé par le moteur à POST /api/internal/sse/broadcast. */
    public record BroadcastRequest(
            @JsonProperty("workflowId") String workflowId,
            @JsonProperty("event") BroadcastEvent event) {
    }

    public record BroadcastEvent(@JsonProperty("type") String type, @JsonProperty("data") JsonNode data) {
    }
}
