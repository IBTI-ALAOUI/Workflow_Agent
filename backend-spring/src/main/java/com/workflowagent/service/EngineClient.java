package com.workflowagent.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.workflowagent.web.ApiException;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

/**
 * Client de l'API interne du moteur d'exécution (Node). Toutes les requêtes portent l'en-tête
 * X-Internal-Key. L'API ne surveille rien elle-même : elle relaie au moteur.
 */
@Component
public class EngineClient {

    private static final Logger log = LoggerFactory.getLogger(EngineClient.class);

    /** Résultat d'un envoi de formulaire accepté ou ignoré (doublon). */
    public record HookResult(boolean accepted, String runId, String reason) {
    }

    private final HttpClient http;
    private final ObjectMapper json;
    private final String baseUrl;
    private final String cleInterne;
    private final Duration delai;

    public EngineClient(ObjectMapper json,
                        @Value("${app.engine.url}") String baseUrl,
                        @Value("${app.engine.internal-key}") String cleInterne,
                        @Value("${app.engine.timeout-seconds}") long timeoutSeconds) {
        this.json = json;
        this.baseUrl = baseUrl.replaceAll("/+$", "");
        this.cleInterne = cleInterne;
        this.delai = Duration.ofSeconds(timeoutSeconds);
        this.http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build();
    }

    /**
     * Relaie un envoi de formulaire au moteur, qui crée l'exécution.
     * @throws ApiException 409 workflow inactif, 429 trop d'exécutions, 404, 503 moteur injoignable
     */
    public HookResult envoyerFormulaire(String triggerId, Map<String, Object> payload, String externalId) {
        if (cleInterne.isBlank()) {
            throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "ENGINE_NOT_CONFIGURED",
                    "INTERNAL_KEY n'est pas configurée : impossible de joindre le moteur");
        }
        Map<String, Object> corps = new LinkedHashMap<>();
        corps.put("payload", payload);
        if (externalId != null) corps.put("external_id", externalId);

        HttpResponse<String> reponse = appeler("/internal/hooks/" + triggerId, corps);
        JsonNode rep = lire(reponse.body());
        return switch (reponse.statusCode()) {
            case 202 -> new HookResult(true, rep.path("run_id").asText(null), null);
            case 200 -> new HookResult(false, null, rep.path("reason").asText("ignored"));
            case 404 -> throw ApiException.notFound("Trigger introuvable");
            case 409 -> throw new ApiException(HttpStatus.CONFLICT, "WORKFLOW_INACTIVE", "Le workflow est inactif");
            case 429 -> throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "TOO_MANY_RUNS",
                    "Trop d'exécutions simultanées pour ce workflow, réessayez plus tard");
            default -> {
                log.error("Réponse inattendue du moteur : HTTP {}", reponse.statusCode());
                throw indisponible();
            }
        };
    }

    /**
     * Demande au moteur de recharger un workflow (activation, pause, modification, suppression).
     * Jamais bloquant : si le moteur est injoignable, il se resynchronise tout seul au bout de 30 s.
     */
    public void recharger(String workflowId) {
        if (cleInterne.isBlank()) return;
        try {
            appeler("/internal/workflows/" + workflowId + "/reload", Map.of());
        } catch (RuntimeException e) {
            log.warn("Moteur injoignable, rechargement du workflow {} différé : {}", workflowId, e.getMessage());
        }
    }

    /**
     * Demande au moteur d'exécuter tout de suite un run en file (relance). Jamais bloquant :
     * sans réponse, le moteur reprend de lui-même les runs en file à son prochain cycle (10 s).
     */
    public void executerRun(String runId) {
        if (cleInterne.isBlank()) return;
        try {
            appeler("/internal/runs/" + runId + "/execute", Map.of());
        } catch (RuntimeException e) {
            log.warn("Moteur injoignable, le run {} sera repris à son prochain cycle : {}", runId, e.getMessage());
        }
    }

    private HttpResponse<String> appeler(String chemin, Object corps) {
        try {
            HttpRequest requete = HttpRequest.newBuilder(URI.create(baseUrl + chemin))
                    .timeout(delai)
                    .header("Content-Type", "application/json")
                    .header("X-Internal-Key", cleInterne)
                    .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(corps)))
                    .build();
            return http.send(requete, HttpResponse.BodyHandlers.ofString());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw indisponible();
        } catch (IOException e) {
            log.error("Moteur injoignable ({}) : {}", baseUrl, e.getMessage());
            throw indisponible();
        }
    }

    private JsonNode lire(String corps) {
        try {
            return json.readTree(corps == null || corps.isBlank() ? "{}" : corps);
        } catch (IOException e) {
            return json.createObjectNode();
        }
    }

    private static ApiException indisponible() {
        return new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "ENGINE_UNAVAILABLE",
                "Le moteur d'exécution est indisponible, réessayez dans un instant");
    }
}
