package com.workflowagent.web;

import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.notNullValue;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

/** Teste l'API complète (auth, CRUD, définition JSON) sur une base H2 en mémoire. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class WorkflowApiTest {

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;

    /** Inscrit un utilisateur unique et retourne son jeton JWT. */
    private String nouvelUtilisateur() throws Exception {
        String corps = "{\"email\":\"" + UUID.randomUUID() + "@test.fr\",\"password\":\"motdepasse123\"}";
        MvcResult r = mvc.perform(post("/api/auth/register").contentType(MediaType.APPLICATION_JSON).content(corps))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.token", notNullValue())).andReturn();
        return json.readTree(r.getResponse().getContentAsString()).get("token").asText();
    }

    private String creerWorkflow(String token, String nom) throws Exception {
        MvcResult r = mvc.perform(post("/api/workflows").header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"" + nom + "\"}"))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.status", is("draft"))).andReturn();
        return json.readTree(r.getResponse().getContentAsString()).get("id").asText();
    }

    @Test
    void routeProtegeeSansJetonRenvoie401() throws Exception {
        mvc.perform(get("/api/workflows"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code", is("UNAUTHORIZED")));
    }

    @Test
    void connexionAvecMauvaisMotDePasseRenvoie401() throws Exception {
        String email = UUID.randomUUID() + "@test.fr";
        mvc.perform(post("/api/auth/register").contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"" + email + "\",\"password\":\"motdepasse123\"}")).andExpect(status().isCreated());
        mvc.perform(post("/api/auth/login").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + email + "\",\"password\":\"mauvais\"}"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code", is("INVALID_CREDENTIALS")));
    }

    @Test
    void inscriptionInvalideRenvoieErreurDeValidation() throws Exception {
        mvc.perform(post("/api/auth/register").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"pas-un-email\",\"password\":\"court\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code", is("VALIDATION_ERROR")))
                .andExpect(jsonPath("$.details.fieldErrors.email").exists())
                .andExpect(jsonPath("$.details.fieldErrors.password").exists());
    }

    @Test
    void crudComplet() throws Exception {
        String token = nouvelUtilisateur();
        String auth = "Bearer " + token;
        String id = creerWorkflow(token, "Mon workflow");

        mvc.perform(get("/api/workflows").header("Authorization", auth))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$", hasSize(1)))
                .andExpect(jsonPath("$[0].name", is("Mon workflow")))
                .andExpect(jsonPath("$[0]._count.triggers", is(0)));

        mvc.perform(patch("/api/workflows/" + id).header("Authorization", auth)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"Renommé\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.name", is("Renommé")));

        mvc.perform(post("/api/workflows/" + id + "/activate").header("Authorization", auth))
                .andExpect(status().isOk()).andExpect(jsonPath("$.status", is("active")));
        mvc.perform(post("/api/workflows/" + id + "/pause").header("Authorization", auth))
                .andExpect(status().isOk()).andExpect(jsonPath("$.status", is("paused")));

        mvc.perform(get("/api/workflows/" + id).header("Authorization", auth))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.triggers", hasSize(0)))
                .andExpect(jsonPath("$.created_at", notNullValue()));

        mvc.perform(delete("/api/workflows/" + id).header("Authorization", auth)).andExpect(status().isNoContent());
        mvc.perform(get("/api/workflows/" + id).header("Authorization", auth)).andExpect(status().isNotFound());
    }

    @Test
    void unUtilisateurNeVoitPasLesWorkflowsDesAutres() throws Exception {
        String id = creerWorkflow(nouvelUtilisateur(), "Privé");
        String autre = "Bearer " + nouvelUtilisateur();

        mvc.perform(get("/api/workflows/" + id).header("Authorization", autre)).andExpect(status().isNotFound());
        mvc.perform(delete("/api/workflows/" + id).header("Authorization", autre)).andExpect(status().isNotFound());
        mvc.perform(get("/api/workflows").header("Authorization", autre)).andExpect(jsonPath("$", hasSize(0)));
    }

    @Test
    void definitionJsonAllerRetourEtMiseAJour() throws Exception {
        String token = nouvelUtilisateur();
        String auth = "Bearer " + token;
        String id = creerWorkflow(token, "Pipeline");

        String definition = """
                {
                  "nom": "Pipeline email",
                  "actif": true,
                  "trigger": { "type": "webhook", "nom": "Formulaire", "config": {} },
                  "steps": [
                    { "id": "analyse", "type": "llm", "nom": "Analyse",
                      "prompt": "Résume le message",
                      "outputSchema": { "type": "object", "properties": { "summary": { "type": "string" } } } },
                    { "id": "envoi", "type": "send_email", "nom": "Envoi", "config": { "to": "a@b.fr" } }
                  ]
                }""";

        MvcResult r = mvc.perform(put("/api/workflows/" + id + "/definition").header("Authorization", auth)
                        .contentType(MediaType.APPLICATION_JSON).content(definition))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.actif", is(true)))
                .andExpect(jsonPath("$.trigger.type", is("webhook")))
                // le secret du webhook est généré par le serveur
                .andExpect(jsonPath("$.trigger.config.secret", notNullValue()))
                .andExpect(jsonPath("$.steps", hasSize(2)))
                .andExpect(jsonPath("$.steps[0].kind", is("agent")))
                .andExpect(jsonPath("$.steps[0].prompt", is("Résume le message")))
                .andExpect(jsonPath("$.steps[1].kind", is("action")))
                .andReturn();

        JsonNode rep = json.readTree(r.getResponse().getContentAsString());
        String idAnalyse = rep.get("steps").get(0).get("id").asText();
        String idTrigger = rep.get("trigger").get("id").asText();
        String secret = rep.get("trigger").get("config").get("secret").asText();
        // chaîne linéaire par défaut : trigger -> analyse -> envoi
        assertEquals(idTrigger, rep.get("steps").get(0).get("after").get(0).asText());
        assertEquals(idAnalyse, rep.get("steps").get(1).get("after").get(0).asText());

        // Le workflow est bien actif côté CRUD, et le graphe est visible par l'API classique
        mvc.perform(get("/api/workflows/" + id).header("Authorization", auth))
                .andExpect(jsonPath("$.status", is("active")))
                .andExpect(jsonPath("$.agents", hasSize(2)))
                .andExpect(jsonPath("$.edges", hasSize(2)));

        // Renvoyer la définition lue la laisse inchangée : ids stables et secret conservé
        MvcResult r2 = mvc.perform(put("/api/workflows/" + id + "/definition").header("Authorization", auth)
                        .contentType(MediaType.APPLICATION_JSON).content(r.getResponse().getContentAsString()))
                .andExpect(status().isOk()).andReturn();
        JsonNode rep2 = json.readTree(r2.getResponse().getContentAsString());
        assertEquals(idAnalyse, rep2.get("steps").get(0).get("id").asText());
        assertEquals(secret, rep2.get("trigger").get("config").get("secret").asText());

        // Désactiver met le workflow en pause et retirer un step le supprime
        String reduite = """
                { "nom": "Pipeline email", "actif": false,
                  "trigger": { "id": "%s", "type": "webhook", "nom": "Formulaire" },
                  "steps": [ { "id": "%s", "type": "llm", "nom": "Analyse" } ] }""".formatted(idTrigger, idAnalyse);
        mvc.perform(put("/api/workflows/" + id + "/definition").header("Authorization", auth)
                        .contentType(MediaType.APPLICATION_JSON).content(reduite))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.actif", is(false)))
                .andExpect(jsonPath("$.steps", hasSize(1)));
        mvc.perform(get("/api/workflows/" + id).header("Authorization", auth))
                .andExpect(jsonPath("$.status", is("paused")));
    }

    @Test
    void brancheConditionnelleEtPositionsSontConservees() throws Exception {
        String token = nouvelUtilisateur();
        String auth = "Bearer " + token;
        String id = creerWorkflow(token, "Branches");
        String definition = """
                { "nom": "Branches", "trigger": { "id": "t", "type": "webhook", "nom": "Formulaire",
                                                  "position_x": 40, "position_y": 60 },
                  "steps": [
                    { "id": "test", "type": "condition", "nom": "Urgent ?", "after": ["t"],
                      "config": { "expression": "urgent == true" }, "position_x": 300, "position_y": 80 },
                    { "id": "oui", "type": "send_email", "nom": "Prévenir", "after": ["test"],
                      "conditions": { "test": "true" }, "position_x": 600, "position_y": 0 },
                    { "id": "non", "type": "set_data", "nom": "Archiver", "after": ["test"],
                      "conditions": { "test": "false" }, "position_x": 600, "position_y": 200 } ] }""";

        MvcResult r = mvc.perform(put("/api/workflows/" + id + "/definition").header("Authorization", auth)
                        .contentType(MediaType.APPLICATION_JSON).content(definition))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.trigger.position_x", is(40.0)))
                .andExpect(jsonPath("$.steps", hasSize(3)))
                .andReturn();

        JsonNode steps = json.readTree(r.getResponse().getContentAsString()).get("steps");
        String idTest = steps.get(0).get("id").asText();
        assertEquals("condition", steps.get(0).get("type").asText());
        for (int i = 1; i <= 2; i++) {
            assertEquals(idTest, steps.get(i).get("after").get(0).asText());
        }
        // Chaque branche garde sa condition, indexée par l'id réel du step « condition »
        String conditions = steps.get(1).get("conditions").toString() + steps.get(2).get("conditions").toString();
        assertTrue(conditions.contains("\"" + idTest + "\":\"true\""), conditions);
        assertTrue(conditions.contains("\"" + idTest + "\":\"false\""), conditions);

        // L'API classique expose la condition sur les liens (utilisée par le moteur pour choisir la branche)
        mvc.perform(get("/api/workflows/" + id).header("Authorization", auth))
                .andExpect(jsonPath("$.edges[?(@.condition=='true')]", hasSize(1)))
                .andExpect(jsonPath("$.edges[?(@.condition=='false')]", hasSize(1)));
    }

    @Test
    void conditionSurUnElementInconnuEstRefusee() throws Exception {
        String token = nouvelUtilisateur();
        String id = creerWorkflow(token, "Condition");
        mvc.perform(put("/api/workflows/" + id + "/definition").header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"nom\":\"X\",\"steps\":[{\"type\":\"llm\",\"nom\":\"S\",\"conditions\":{\"fantome\":\"true\"}}]}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code", is("UNKNOWN_REFERENCE")));
    }

    @Test
    void lesTriggersTelegramEtGoogleSheetsSontAcceptes() throws Exception {
        String token = nouvelUtilisateur();
        String auth = "Bearer " + token;
        for (String type : new String[]{"telegram", "google_sheets"}) {
            String id = creerWorkflow(token, "Trigger " + type);
            mvc.perform(put("/api/workflows/" + id + "/definition").header("Authorization", auth)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"nom\":\"X\",\"trigger\":{\"type\":\"" + type + "\",\"nom\":\"T\",\"poll_interval_seconds\":120,"
                                    + "\"config\":{\"spreadsheet_id\":\"abc\"}},\"steps\":[{\"type\":\"llm\",\"nom\":\"S\"}]}"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.trigger.type", is(type)))
                    .andExpect(jsonPath("$.trigger.poll_interval_seconds", is(120)));
        }
    }

    @Test
    void definitionAvecCycleEstRefusee() throws Exception {
        String token = nouvelUtilisateur();
        String id = creerWorkflow(token, "Boucle");
        String definition = """
                { "nom": "Boucle", "trigger": { "type": "webhook", "nom": "T", "id": "t" },
                  "steps": [
                    { "id": "a", "type": "llm", "nom": "A", "after": ["trigger", "b"] },
                    { "id": "b", "type": "llm", "nom": "B", "after": ["a"] } ] }""";
        mvc.perform(put("/api/workflows/" + id + "/definition").header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON).content(definition))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code", is("CYCLE_DETECTED")));
    }

    @Test
    void definitionAvecTypeInconnuOuReferenceInconnueEstRefusee() throws Exception {
        String token = nouvelUtilisateur();
        String auth = "Bearer " + token;
        String id = creerWorkflow(token, "Invalide");

        mvc.perform(put("/api/workflows/" + id + "/definition").header("Authorization", auth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"nom\":\"X\",\"steps\":[{\"type\":\"magie\",\"nom\":\"S\"}]}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code", is("VALIDATION_ERROR")));

        mvc.perform(put("/api/workflows/" + id + "/definition").header("Authorization", auth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"nom\":\"X\",\"steps\":[{\"type\":\"llm\",\"nom\":\"S\",\"after\":[\"fantome\"]}]}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code", is("UNKNOWN_REFERENCE")));

        // Un workflow actif sans trigger est refusé
        mvc.perform(put("/api/workflows/" + id + "/definition").header("Authorization", auth)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"nom\":\"X\",\"actif\":true}"))
                .andExpect(status().isBadRequest());
    }
}
