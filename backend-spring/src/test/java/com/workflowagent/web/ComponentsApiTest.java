package com.workflowagent.web;

import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.hasKey;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.reset;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.workflowagent.domain.Run;
import com.workflowagent.domain.RunStatus;
import com.workflowagent.domain.RunStep;
import com.workflowagent.domain.StepStatus;
import com.workflowagent.repo.RunRepository;
import com.workflowagent.repo.RunStepRepository;
import com.workflowagent.service.EngineClient;
import com.workflowagent.service.EngineClient.HookResult;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

/** Association agent <-> composant d'affichage, page « Résultats » et lancement depuis le formulaire de l'application. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class ComponentsApiTest {

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired RunRepository runs;
    @Autowired RunStepRepository steps;
    @MockitoBean EngineClient engine;

    private String auth;
    private String workflowId;

    @BeforeEach
    void preparer() throws Exception {
        reset(engine);
        auth = "Bearer " + inscrire();
        workflowId = json.readTree(mvc.perform(post("/api/workflows").header("Authorization", auth)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"Composants\"}"))
                .andReturn().getResponse().getContentAsString()).get("id").asText();
    }

    private String inscrire() throws Exception {
        String corps = "{\"email\":\"" + UUID.randomUUID() + "@test.fr\",\"password\":\"motdepasse123\"}";
        return json.readTree(mvc.perform(post("/api/auth/register").contentType(MediaType.APPLICATION_JSON).content(corps))
                .andReturn().getResponse().getContentAsString()).get("token").asText();
    }

    private JsonNode definir(String corps) throws Exception {
        return json.readTree(mvc.perform(put("/api/workflows/" + workflowId + "/definition").header("Authorization", auth)
                        .contentType(MediaType.APPLICATION_JSON).content(corps))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
    }

    private static final String DEFINITION = """
            { "nom": "Composants", "actif": %s,
              "trigger": { "type": "webhook", "nom": "Formulaire" },
              "steps": [
                { "id": "ia", "type": "llm", "nom": "Analyse",
                  "output_schema": { "type": "object" },
                  "output_component": { "type": "table", "props": { "columns": ["sujet", "score"] } } },
                { "id": "mail", "type": "send_email", "nom": "Envoi", "config": { "to": "a@b.fr" } } ] }""";

    // ── Association agent <-> composant ────────────────────────────────────

    @Test
    void lAssociationEstEnregistreeEtRelueDansLaDefinition() throws Exception {
        JsonNode def = definir(DEFINITION.formatted(false));

        JsonNode ia = def.get("steps").get(0);
        org.junit.jupiter.api.Assertions.assertEquals("table", ia.get("output_component").get("type").asText());
        org.junit.jupiter.api.Assertions.assertEquals("score", ia.get("output_component").get("props").get("columns").get(1).asText());
        // exposée en champ à part, pas dans la config
        org.junit.jupiter.api.Assertions.assertFalse(ia.get("config").has("output_component"));
        org.junit.jupiter.api.Assertions.assertTrue(def.get("steps").get(1).get("output_component").isNull());

        // renvoyer la définition lue ne change rien
        JsonNode retour = definir(def.toString());
        org.junit.jupiter.api.Assertions.assertEquals(ia.get("output_component"), retour.get("steps").get(0).get("output_component"));
    }

    @Test
    void retirerLeComposantLeSupprimeDeLaBase() throws Exception {
        definir(DEFINITION.formatted(false));
        definir("""
                { "nom": "Composants", "trigger": { "type": "webhook", "nom": "F" },
                  "steps": [ { "type": "llm", "nom": "Analyse", "id": "ia" } ] }""");

        mvc.perform(get("/api/workflows/" + workflowId).header("Authorization", auth))
                .andExpect(jsonPath("$.agents[0].config", not(hasKey("output_component"))));
    }

    @Test
    void composantInconnuOuMalFormeEstRefuse() throws Exception {
        for (String composant : new String[]{"{\"type\":\"hologramme\"}", "{\"props\":{}}", "{\"type\":\"table\",\"props\":\"x\"}"}) {
            mvc.perform(put("/api/workflows/" + workflowId + "/definition").header("Authorization", auth)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"nom\":\"X\",\"steps\":[{\"type\":\"llm\",\"nom\":\"S\",\"output_component\":" + composant + "}]}"))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.code", is("VALIDATION_ERROR")));
        }
    }

    // ── Résultats ──────────────────────────────────────────────────────────

    private void etape(String runId, String agentId, StepStatus statut, Map<String, Object> sortie, Duration ilYa) {
        RunStep s = new RunStep();
        s.setRunId(runId);
        s.setAgentId(agentId);
        s.setStatus(statut);
        s.setOutput(sortie);
        s.setCreatedAt(Instant.now().minus(ilYa));
        steps.save(s);
    }

    private String run() {
        Run r = new Run();
        r.setWorkflowId(workflowId);
        r.setTriggerId("t");
        r.setStatus(RunStatus.success);
        return runs.save(r).getId();
    }

    @Test
    void pageResultatsRegroupeLesSortiesDesAgentsAvecComposant() throws Exception {
        JsonNode def = definir(DEFINITION.formatted(false));
        String ia = def.get("steps").get(0).get("id").asText();
        String mail = def.get("steps").get(1).get("id").asText();

        String r1 = run();
        String r2 = run();
        String r3 = run();
        etape(r1, ia, StepStatus.success, Map.of("sujet", "Devis", "score", 8), Duration.ofMinutes(30));
        etape(r2, ia, StepStatus.success, Map.of("sujet", "SAV", "score", 3), Duration.ofMinutes(10));
        etape(r3, ia, StepStatus.failed, null, Duration.ofMinutes(5));                     // échec : ignoré
        etape(r1, mail, StepStatus.success, Map.of("sent", true), Duration.ofMinutes(30)); // pas de composant : ignoré

        mvc.perform(get("/api/workflows/" + workflowId + "/results").header("Authorization", auth))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$", hasSize(1)))
                .andExpect(jsonPath("$[0].agent_name", is("Analyse")))
                .andExpect(jsonPath("$[0].component.type", is("table")))
                .andExpect(jsonPath("$[0].schema_output.type", is("object")))
                .andExpect(jsonPath("$[0].items", hasSize(2)))
                .andExpect(jsonPath("$[0].items[*].output.sujet", contains("SAV", "Devis")))   // récents d'abord
                .andExpect(jsonPath("$[0].items[0].run_id", is(r2)));

        mvc.perform(get("/api/workflows/" + workflowId + "/results").param("limit", "1").header("Authorization", auth))
                .andExpect(jsonPath("$[0].items", hasSize(1)));
    }

    @Test
    void resultatsProtegesParPropriétaire() throws Exception {
        mvc.perform(get("/api/workflows/" + workflowId + "/results").header("Authorization", "Bearer " + inscrire()))
                .andExpect(status().isNotFound());
        mvc.perform(get("/api/workflows/" + workflowId + "/results")).andExpect(status().isUnauthorized());
    }

    @Test
    void ledetailDUneExecutionIndiqueLeComposantDeChaqueAgent() throws Exception {
        JsonNode def = definir(DEFINITION.formatted(false));
        String ia = def.get("steps").get(0).get("id").asText();
        String run = run();
        etape(run, ia, StepStatus.success, Map.of("sujet", "Devis"), Duration.ofMinutes(1));

        mvc.perform(get("/api/workflows/" + workflowId + "/runs/" + run).header("Authorization", auth))
                .andExpect(jsonPath("$.steps[0].agent.output_component.type", is("table")))
                .andExpect(jsonPath("$.steps[0].agent.output_component.props.columns[0]", is("sujet")));
    }

    // ── Lancement depuis le composant formulaire ───────────────────────────

    @Test
    void leFormulaireDeLApplicationLanceLeWorkflowSansSecret() throws Exception {
        JsonNode def = definir(DEFINITION.formatted(true));
        String triggerId = def.get("trigger").get("id").asText();
        when(engine.envoyerFormulaire(anyString(), anyMap(), any())).thenReturn(new HookResult(true, "run-77", null));

        mvc.perform(post("/api/workflows/" + workflowId + "/trigger").header("Authorization", auth)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"nom\":\"Alice\",\"message\":\"Bonjour\"}"))
                .andExpect(status().isAccepted())
                .andExpect(jsonPath("$.run_id", is("run-77")));

        verify(engine).envoyerFormulaire(eq(triggerId), eq(Map.of("nom", "Alice", "message", "Bonjour")), isNull());
    }

    @Test
    void lancementRefuseSiWorkflowInactifOuAutrePropriétaire() throws Exception {
        definir(DEFINITION.formatted(false));   // en pause
        mvc.perform(post("/api/workflows/" + workflowId + "/trigger").header("Authorization", auth)
                        .contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code", is("WORKFLOW_INACTIVE")));

        mvc.perform(post("/api/workflows/" + workflowId + "/trigger").header("Authorization", "Bearer " + inscrire())
                        .contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isNotFound());
        mvc.perform(post("/api/workflows/" + workflowId + "/trigger").contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isUnauthorized());
        verify(engine, never()).envoyerFormulaire(anyString(), anyMap(), any());
    }
}
