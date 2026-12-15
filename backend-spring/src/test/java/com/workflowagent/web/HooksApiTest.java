package com.workflowagent.web;

import static org.hamcrest.Matchers.is;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.reset;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.workflowagent.service.EngineClient;
import com.workflowagent.service.EngineClient.HookResult;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

/** Teste la route publique POST /hooks/{workflowId} ; le moteur Node est remplacé par un double. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class HooksApiTest {

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @MockitoBean EngineClient engine;

    private String workflowId;
    private String triggerId;
    private String secret;
    private String auth;

    /** Crée un utilisateur et un workflow actif avec un trigger formulaire. */
    @BeforeEach
    void preparer() throws Exception {
        reset(engine);
        auth = "Bearer " + json.readTree(mvc.perform(post("/api/auth/register").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + UUID.randomUUID() + "@test.fr\",\"password\":\"motdepasse123\"}"))
                .andReturn().getResponse().getContentAsString()).get("token").asText();
        workflowId = json.readTree(mvc.perform(post("/api/workflows").header("Authorization", auth)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"Formulaire contact\"}"))
                .andReturn().getResponse().getContentAsString()).get("id").asText();
        JsonNode def = definir(true);
        triggerId = def.get("trigger").get("id").asText();
        secret = def.get("trigger").get("config").get("secret").asText();
    }

    private JsonNode definir(boolean actif) throws Exception {
        // Sans id, la définition créerait un nouveau trigger (donc un nouveau secret) : on réutilise l'existant
        String idTrigger = triggerId == null ? "" : "\"id\": \"" + triggerId + "\", ";
        String corps = """
                { "nom": "Formulaire contact", "actif": %s,
                  "trigger": { %s"type": "webhook", "nom": "Formulaire" },
                  "steps": [ { "type": "llm", "nom": "Analyse", "prompt": "Résume" } ] }""".formatted(actif, idTrigger);
        return json.readTree(mvc.perform(put("/api/workflows/" + workflowId + "/definition")
                        .header("Authorization", auth).contentType(MediaType.APPLICATION_JSON).content(corps))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
    }

    @Test
    void envoiJsonAccepteEtRelaiAuMoteur() throws Exception {
        when(engine.envoyerFormulaire(anyString(), anyMap(), any())).thenReturn(new HookResult(true, "run-1", null));

        mvc.perform(post("/hooks/" + workflowId).header("X-Webhook-Secret", secret)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"nom\":\"Alice\",\"message\":\"Bonjour\"}"))
                .andExpect(status().isAccepted())
                .andExpect(jsonPath("$.accepted", is(true)))
                .andExpect(jsonPath("$.run_id", is("run-1")));

        verify(engine).envoyerFormulaire(eq(triggerId), eq(Map.of("nom", "Alice", "message", "Bonjour")), isNull());
    }

    @Test
    void formulaireHtmlAvecSecretDansLUrlNeTransmetPasLeSecret() throws Exception {
        when(engine.envoyerFormulaire(anyString(), anyMap(), any())).thenReturn(new HookResult(true, "run-2", null));

        mvc.perform(post("/hooks/" + workflowId).param("secret", secret)
                        .contentType(MediaType.APPLICATION_FORM_URLENCODED).param("nom", "Bob"))
                .andExpect(status().isAccepted());

        verify(engine).envoyerFormulaire(eq(triggerId), eq(Map.of("nom", "Bob")), isNull());
    }

    @Test
    void cleDIdempotenceTransmiseAuMoteur() throws Exception {
        when(engine.envoyerFormulaire(anyString(), anyMap(), any())).thenReturn(new HookResult(true, "run-3", null));

        mvc.perform(post("/hooks/" + workflowId).header("X-Webhook-Secret", secret).header("Idempotency-Key", "abc-123")
                .contentType(MediaType.APPLICATION_JSON).content("{}")).andExpect(status().isAccepted());

        verify(engine).envoyerFormulaire(eq(triggerId), anyMap(), eq("form_abc-123"));
    }

    @Test
    void renvoiDejaTraiteRetourne200() throws Exception {
        when(engine.envoyerFormulaire(anyString(), anyMap(), any())).thenReturn(new HookResult(false, null, "duplicate"));

        mvc.perform(post("/hooks/" + workflowId).header("X-Webhook-Secret", secret)
                        .contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.accepted", is(false)))
                .andExpect(jsonPath("$.reason", is("duplicate")));
    }

    @Test
    void secretAbsentOuFauxRenvoie401SansToucherAuMoteur() throws Exception {
        mvc.perform(post("/hooks/" + workflowId).contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isUnauthorized());
        mvc.perform(post("/hooks/" + workflowId).header("X-Webhook-Secret", "faux")
                        .contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code", is("UNAUTHORIZED")));
        verify(engine, never()).envoyerFormulaire(anyString(), anyMap(), any());
    }

    @Test
    void workflowEnPauseRenvoie409() throws Exception {
        definir(false);   // actif=false => workflow mis en pause

        mvc.perform(post("/hooks/" + workflowId).header("X-Webhook-Secret", secret)
                        .contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code", is("WORKFLOW_INACTIVE")));
        verify(engine, never()).envoyerFormulaire(anyString(), anyMap(), any());
    }

    @Test
    void workflowInconnuRenvoie404() throws Exception {
        mvc.perform(post("/hooks/" + UUID.randomUUID()).header("X-Webhook-Secret", secret)
                        .contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isNotFound());
    }

    @Test
    void moteurIndisponibleRenvoie503() throws Exception {
        when(engine.envoyerFormulaire(anyString(), anyMap(), any())).thenThrow(
                new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "ENGINE_UNAVAILABLE", "Le moteur d'exécution est indisponible"));

        mvc.perform(post("/hooks/" + workflowId).header("X-Webhook-Secret", secret)
                        .contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.code", is("ENGINE_UNAVAILABLE")));
    }

    @Test
    void donneesTropVolumineusesRenvoient413() throws Exception {
        String gros = "{\"texte\":\"" + "x".repeat(300_000) + "\"}";

        mvc.perform(post("/hooks/" + workflowId).header("X-Webhook-Secret", secret)
                        .contentType(MediaType.APPLICATION_JSON).content(gros))
                .andExpect(status().isPayloadTooLarge())
                .andExpect(jsonPath("$.code", is("PAYLOAD_TOO_LARGE")));
        verify(engine, never()).envoyerFormulaire(anyString(), anyMap(), any());
    }

    @Test
    void activationEtPauseDemandentLeRechargementDuMoteur() throws Exception {
        mvc.perform(post("/api/workflows/" + workflowId + "/pause").header("Authorization", auth)).andExpect(status().isOk());
        mvc.perform(post("/api/workflows/" + workflowId + "/activate").header("Authorization", auth)).andExpect(status().isOk());

        // 1 fois pour la définition (preparer), puis pause et activation
        verify(engine, org.mockito.Mockito.times(3)).recharger(workflowId);
    }
}
