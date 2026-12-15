package com.workflowagent.dto;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.fasterxml.jackson.annotation.JsonUnwrapped;
import com.workflowagent.domain.Agent;
import com.workflowagent.domain.Edge;
import com.workflowagent.domain.Trigger;
import com.workflowagent.domain.Workflow;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.util.List;

/** Corps et réponses du CRUD des workflows (mêmes champs que l'API Fastify). */
public final class WorkflowDtos {

    private WorkflowDtos() {
    }

    public record CreateWorkflowRequest(
            @NotBlank(message = "Nom requis") @Size(max = 100, message = "100 caractères maximum") String name,
            @Size(max = 500, message = "500 caractères maximum") String description) {
    }

    /** Modification partielle : seuls les champs fournis sont changés. */
    public record UpdateWorkflowRequest(
            @Size(min = 1, max = 100, message = "Le nom doit contenir entre 1 et 100 caractères") String name,
            @Size(max = 500, message = "500 caractères maximum") String description) {
    }

    /** Compteurs affichés dans la liste (le nombre d'exécutions arrive avec le monitoring, étape 4). */
    public record Compteurs(int triggers, int agents) {
    }

    public record WorkflowListItem(
            @JsonUnwrapped Workflow workflow,
            @JsonProperty("_count") Compteurs compteurs) {
    }

    public record WorkflowDetail(
            @JsonUnwrapped Workflow workflow,
            List<Trigger> triggers,
            List<Agent> agents,
            List<Edge> edges) {
    }
}
