package com.workflowagent.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.Map;

/**
 * Définition JSON d'un workflow : { id, nom, actif, trigger, steps[] }.
 * C'est une vue au-dessus des tables Trigger / Agent / Edge.
 */
public final class DefinitionDtos {

    private DefinitionDtos() {
    }

    public record TriggerDef(
            String id,
            @NotBlank(message = "Le type du trigger est requis") String type,
            @NotBlank(message = "Le nom du trigger est requis") String nom,
            Map<String, Object> config,
            String credentialId,
            Boolean enabled,
            @Min(value = 10, message = "Intervalle minimum : 10 secondes") Integer pollIntervalSeconds,
            Double positionX,
            Double positionY) {
    }

    /**
     * Un step est un agent (type « llm », appel LLM avec prompt + schéma de sortie)
     * ou une action (http_request, send_email, sheets_append...). {@code kind} est calculé, jamais lu.
     * {@code after} liste les ids des éléments (trigger ou steps) dont ce step reçoit la sortie ;
     * s'il est absent, le step suit le précédent (chaîne linéaire).
     * {@code conditions} associe à un élément source la branche qui active ce lien
     * (ex. {"id-du-step-condition": "true"} après un step « condition »).
     * {@code outputComponent} associe la sortie du step à un composant React du registre
     * ({ "type": "table" | "card" | "chart", "props": {...} }).
     */
    public record StepDef(
            String id,
            String kind,
            @NotBlank(message = "Le type du step est requis") String type,
            @NotBlank(message = "Le nom du step est requis") String nom,
            @Size(max = 20000, message = "20000 caractères maximum") String prompt,
            Map<String, Object> config,
            String credentialId,
            String inputTemplate,
            Map<String, Object> outputSchema,
            @Min(value = 1, message = "Délai minimum : 1 seconde")
            @Max(value = 600, message = "Délai maximum : 600 secondes") Integer timeoutSeconds,
            @Min(value = 0, message = "Minimum 0 tentative")
            @Max(value = 10, message = "Maximum 10 tentatives") Integer maxRetries,
            Boolean enabled,
            Double positionX,
            Double positionY,
            List<String> after,
            Map<String, String> conditions,
            Map<String, Object> outputComponent) {
    }

    public record WorkflowDefinition(
            String id,
            @NotBlank(message = "Le nom est requis")
            @Size(max = 100, message = "100 caractères maximum") String nom,
            @Size(max = 500, message = "500 caractères maximum") String description,
            Boolean actif,
            @Valid TriggerDef trigger,
            @Valid List<@Valid StepDef> steps) {
    }
}
