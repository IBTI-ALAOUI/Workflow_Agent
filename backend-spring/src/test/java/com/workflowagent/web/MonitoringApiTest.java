package com.workflowagent.web;

import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.notNullValue;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.reset;
import static org.mockito.Mockito.verify;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.workflowagent.domain.Agent;
import com.workflowagent.domain.AgentType;
import com.workflowagent.domain.Log;
import com.workflowagent.domain.LogLevel;
import com.workflowagent.domain.Run;
import com.workflowagent.domain.RunStatus;
import com.workflowagent.domain.RunStep;
import com.workflowagent.domain.StepStatus;
import com.workflowagent.domain.Trigger;
import com.workflowagent.domain.TriggerType;
import com.workflowagent.repo.AgentRepository;
import com.workflowagent.repo.LogRepository;
import com.workflowagent.repo.RunRepository;
import com.workflowagent.repo.RunStepRepository;
import com.workflowagent.repo.TriggerRepository;
import com.workflowagent.service.EngineClient;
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
import org.springframework.test.web.servlet.MvcResult;

/** Teste le monitoring : statistiques, historique, détail, relance, logs et flux temps réel. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class MonitoringApiTest {

    private static final String CLE_INTERNE = "cle-interne-de-test";

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired RunRepository runs;
    @Autowired RunStepRepository steps;
    @Autowired LogRepository logs;
    @Autowired TriggerRepository triggers;
    @Autowired AgentRepository agents;
    @MockitoBean EngineClient engine;

    private String token;
    private String auth;
    private String workflowId;
    private String triggerId;
    private String agentId;

    @BeforeEach
    void preparer() throws Exception {
        reset(engine);
        token = nouveauToken();
        auth = "Bearer " + token;
        workflowId = creerWorkflow(auth);

        Trigger t = new Trigger();
        t.setWorkflowId(workflowId);
        t.setName("Formulaire contact");
        t.setType(TriggerType.webhook);
        triggerId = triggers.save(t).getId();

        Agent a = new Agent();
        a.setWorkflowId(workflowId);
        a.setName("Analyse IA");
        a.setType(AgentType.llm);
        a.setSchemaOutput(Map.of("type", "object"));
        agentId = agents.save(a).getId();
    }

    private String nouveauToken() throws Exception {
        String corps = "{\"email\":\"" + UUID.randomUUID() + "@test.fr\",\"password\":\"motdepasse123\"}";
        return json.readTree(mvc.perform(post("/api/auth/register").contentType(MediaType.APPLICATION_JSON).content(corps))
                .andReturn().getResponse().getContentAsString()).get("token").asText();
    }

    private String creerWorkflow(String authorization) throws Exception {
        return json.readTree(mvc.perform(post("/api/workflows").header("Authorization", authorization)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"Suivi\"}"))
                .andReturn().getResponse().getContentAsString()).get("id").asText();
    }

    /** Insère un run terminé ou en cours, créé il y a {@code ilYa}. */
    private Run run(RunStatus statut, Integer dureeMs, Duration ilYa, String erreur) {
        Run r = new Run();
        r.setWorkflowId(workflowId);
        r.setTriggerId(triggerId);
        r.setStatus(statut);
        r.setTriggerPayload(Map.of("nom", "Alice"));
        r.setDurationMs(dureeMs);
        r.setErrorMessage(erreur);
        r.setCreatedAt(Instant.now().minus(ilYa));
        return runs.save(r);
    }

    private RunStep etape(Run run, StepStatus statut, int dureeMs, String erreur) {
        RunStep s = new RunStep();
        s.setRunId(run.getId());
        s.setAgentId(agentId);
        s.setStatus(statut);
        s.setDurationMs(dureeMs);
        s.setErrorMessage(erreur);
        s.setInput(Map.of("text", "Bonjour"));
        s.setOutput(statut == StepStatus.success ? Map.of("summary", "ok") : null);
        s.setCreatedAt(run.getCreatedAt());
        return steps.save(s);
    }

    /** 2 succès (1 s et 3 s), 1 échec (0,5 s), 1 en cours, + 1 ancien run de 10 jours. */
    private void jeuDeDonnees() {
        etape(run(RunStatus.success, 1000, Duration.ofMinutes(5), null), StepStatus.success, 900, null);
        etape(run(RunStatus.success, 3000, Duration.ofMinutes(4), null), StepStatus.success, 2800, null);
        etape(run(RunStatus.failed, 500, Duration.ofMinutes(3), null), StepStatus.failed, 400, "Délai d'attente dépassé");
        run(RunStatus.running, null, Duration.ofMinutes(1), null);
        run(RunStatus.success, 2000, Duration.ofDays(10), null);
    }

    // ── Statistiques ───────────────────────────────────────────────────────

    @Test
    void statistiquesSurSeptJours() throws Exception {
        jeuDeDonnees();

        mvc.perform(get("/api/workflows/" + workflowId + "/monitoring/stats").param("period", "7d")
                        .header("Authorization", auth))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.period", is("7d")))
                .andExpect(jsonPath("$.total_runs", is(4)))           // le run de 10 jours est exclu
                .andExpect(jsonPath("$.success_runs", is(2)))
                .andExpect(jsonPath("$.failed_runs", is(1)))
                .andExpect(jsonPath("$.success_rate", is(50)))
                .andExpect(jsonPath("$.avg_duration_ms", is(1500)))   // moyenne des 3 runs terminés
                .andExpect(jsonPath("$.agent_stats", hasSize(1)))
                .andExpect(jsonPath("$.agent_stats[0].agent_name", is("Analyse IA")))
                .andExpect(jsonPath("$.agent_stats[0].total_calls", is(3)))
                .andExpect(jsonPath("$.agent_stats[0].failed_calls", is(1)))
                .andExpect(jsonPath("$.agent_stats[0].avg_duration_ms", is(1367)))
                .andExpect(jsonPath("$.recent_errors", hasSize(1)))
                .andExpect(jsonPath("$.recent_errors[0].message", is("Délai d'attente dépassé")))
                .andExpect(jsonPath("$.recent_errors[0].agent_name", is("Analyse IA")));
    }

    @Test
    void graphiqueParJourSepareSuccesEtEchecs() throws Exception {
        jeuDeDonnees();

        MvcResult r = mvc.perform(get("/api/workflows/" + workflowId + "/monitoring/stats").param("period", "7d")
                .header("Authorization", auth)).andExpect(status().isOk()).andReturn();
        var jours = json.readTree(r.getResponse().getContentAsString()).get("runs_per_day");

        int succes = 0;
        int echecs = 0;
        for (var j : jours) {
            succes += j.get("success").asInt();
            echecs += j.get("failed").asInt();
        }
        assertEquals(2, succes);
        assertEquals(1, echecs);
        assertTrue(jours.size() >= 7 && jours.size() <= 8, "un point par jour de la période");
    }

    @Test
    void periodeTrenteJoursInclutLesRunsPlusAnciens() throws Exception {
        jeuDeDonnees();
        mvc.perform(get("/api/workflows/" + workflowId + "/monitoring/stats").param("period", "30d")
                        .header("Authorization", auth))
                .andExpect(jsonPath("$.total_runs", is(5)));
    }

    @Test
    void workflowVideDonneDesZeros() throws Exception {
        mvc.perform(get("/api/workflows/" + workflowId + "/monitoring/stats").header("Authorization", auth))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total_runs", is(0)))
                .andExpect(jsonPath("$.success_rate", is(0)))
                .andExpect(jsonPath("$.avg_duration_ms", is(0)))
                .andExpect(jsonPath("$.agent_stats", hasSize(0)))
                .andExpect(jsonPath("$.recent_errors", hasSize(0)));
    }

    @Test
    void periodeInvalideEtWorkflowDUnAutreSontRefuses() throws Exception {
        mvc.perform(get("/api/workflows/" + workflowId + "/monitoring/stats").param("period", "1an")
                        .header("Authorization", auth))
                .andExpect(status().isBadRequest());
        mvc.perform(get("/api/workflows/" + workflowId + "/monitoring/stats")
                        .header("Authorization", "Bearer " + nouveauToken()))
                .andExpect(status().isNotFound());
    }

    // ── Historique, détail, relance ────────────────────────────────────────

    @Test
    void historiqueFiltrePagineAvecTotal() throws Exception {
        jeuDeDonnees();
        String url = "/api/workflows/" + workflowId + "/runs";

        mvc.perform(get(url).param("page_size", "2").header("Authorization", auth))
                .andExpect(status().isOk())
                .andExpect(header().string("X-Total-Count", "5"))
                .andExpect(jsonPath("$", hasSize(2)))
                .andExpect(jsonPath("$[0].status", is("running")))              // le plus récent d'abord
                .andExpect(jsonPath("$[0].trigger.name", is("Formulaire contact")));

        mvc.perform(get(url).param("status", "failed").header("Authorization", auth))
                .andExpect(header().string("X-Total-Count", "1"))
                .andExpect(jsonPath("$[0].duration_ms", is(500)));

        mvc.perform(get(url).param("status", "nimportequoi").header("Authorization", auth))
                .andExpect(status().isBadRequest());
    }

    @Test
    void detailDUneExecutionAvecSesEtapes() throws Exception {
        Run r = run(RunStatus.success, 1000, Duration.ofMinutes(5), null);
        etape(r, StepStatus.success, 900, null);

        mvc.perform(get("/api/workflows/" + workflowId + "/runs/" + r.getId()).header("Authorization", auth))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id", is(r.getId())))
                .andExpect(jsonPath("$.trigger_payload.nom", is("Alice")))
                .andExpect(jsonPath("$.steps", hasSize(1)))
                .andExpect(jsonPath("$.steps[0].status", is("success")))
                .andExpect(jsonPath("$.steps[0].output.summary", is("ok")))
                .andExpect(jsonPath("$.steps[0].agent.name", is("Analyse IA")))
                .andExpect(jsonPath("$.steps[0].agent.schema_output.type", is("object")));

        mvc.perform(get("/api/workflows/" + workflowId + "/runs/inconnu").header("Authorization", auth))
                .andExpect(status().isNotFound());
    }

    @Test
    void relancerUneExecutionEchoueeCreeUnNouveauRun() throws Exception {
        Run echec = run(RunStatus.failed, 500, Duration.ofMinutes(3), "boom");

        MvcResult r = mvc.perform(post("/api/workflows/" + workflowId + "/runs/" + echec.getId() + "/retry")
                        .header("Authorization", auth))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.status", is("queued")))
                .andExpect(jsonPath("$.trigger_payload.nom", is("Alice")))
                .andReturn();

        String nouvelId = json.readTree(r.getResponse().getContentAsString()).get("id").asText();
        assertTrue(!nouvelId.equals(echec.getId()));
        verify(engine).executerRun(nouvelId);
    }

    @Test
    void seulesLesExecutionsEchoueesPeuventEtreRelancees() throws Exception {
        Run ok = run(RunStatus.success, 1000, Duration.ofMinutes(5), null);

        mvc.perform(post("/api/workflows/" + workflowId + "/runs/" + ok.getId() + "/retry").header("Authorization", auth))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code", is("INVALID_STATUS")));
        verify(engine, never()).executerRun(anyString());
    }

    // ── Logs ───────────────────────────────────────────────────────────────

    @Test
    void derniersLogsDansLOrdreChronologiqueAvecFiltreDeNiveau() throws Exception {
        log(LogLevel.info, "premier", Duration.ofMinutes(3));
        log(LogLevel.error, "deuxième", Duration.ofMinutes(2));
        log(LogLevel.info, "troisième", Duration.ofMinutes(1));

        mvc.perform(get("/api/workflows/" + workflowId + "/logs").header("Authorization", auth))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[*].message", contains("premier", "deuxième", "troisième")));

        mvc.perform(get("/api/workflows/" + workflowId + "/logs").param("level", "error").header("Authorization", auth))
                .andExpect(jsonPath("$", hasSize(1)))
                .andExpect(jsonPath("$[0].message", is("deuxième")));
    }

    private void log(LogLevel niveau, String message, Duration ilYa) {
        Log l = new Log();
        l.setWorkflowId(workflowId);
        l.setLevel(niveau);
        l.setMessage(message);
        l.setCreatedAt(Instant.now().minus(ilYa));
        logs.save(l);
    }

    // ── Page d'accueil ─────────────────────────────────────────────────────

    @Test
    void indicateursGlobauxParWorkflow() throws Exception {
        jeuDeDonnees();
        String vide = creerWorkflow(auth);

        mvc.perform(get("/api/monitoring/global").header("Authorization", auth))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$", hasSize(2)))
                .andExpect(jsonPath("$[?(@.id=='" + workflowId + "')].total_runs", contains(5)))
                .andExpect(jsonPath("$[?(@.id=='" + workflowId + "')].success_runs", contains(3)))
                .andExpect(jsonPath("$[?(@.id=='" + workflowId + "')].failed_runs", contains(1)))
                .andExpect(jsonPath("$[?(@.id=='" + workflowId + "')].success_rate", contains(60)))
                .andExpect(jsonPath("$[?(@.id=='" + vide + "')].total_runs", contains(0)))
                .andExpect(jsonPath("$[0].status", notNullValue()));
    }

    // ── Temps réel (SSE) ───────────────────────────────────────────────────

    private String diffusion(String cle, String workflow, String type, String donnees) throws Exception {
        return String.valueOf(mvc.perform(post("/api/internal/sse/broadcast").header("X-Internal-Key", cle)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"workflowId\":\"" + workflow + "\",\"event\":{\"type\":\"" + type + "\",\"data\":" + donnees + "}}"))
                .andReturn().getResponse().getStatus());
    }

    @Test
    void leMoteurPousseUnEvenementEtLeClientLeRecoitEnTempsReel() throws Exception {
        MvcResult flux = mvc.perform(get("/api/sse/workflows/" + workflowId + "/logs").param("token", token))
                .andExpect(request().asyncStarted()).andReturn();

        assertEquals("200", diffusion(CLE_INTERNE, workflowId, "run_update", "{\"id\":\"r1\",\"status\":\"running\"}"));
        assertEquals("200", diffusion(CLE_INTERNE, workflowId, "log", "{\"level\":\"info\",\"message\":\"Début agent\"}"));

        String contenu = flux.getResponse().getContentAsString(java.nio.charset.StandardCharsets.UTF_8);
        assertTrue(contenu.contains("event:run_update"), contenu);
        assertTrue(contenu.contains("\"status\":\"running\""), contenu);
        assertTrue(contenu.contains("event:log"), contenu);
        assertTrue(contenu.contains("Début agent"), contenu);
    }

    @Test
    void unClientNeRecoitQueLesEvenementsDeSonWorkflow() throws Exception {
        MvcResult flux = mvc.perform(get("/api/sse/workflows/" + workflowId + "/logs").param("token", token))
                .andExpect(request().asyncStarted()).andReturn();

        diffusion(CLE_INTERNE, "autre-workflow", "log", "{\"message\":\"secret-autre\"}");

        assertTrue(!flux.getResponse().getContentAsString().contains("secret-autre"));
    }

    @Test
    void diffusionRefuseeSansLaBonneCleInterne() throws Exception {
        assertEquals("403", diffusion("mauvaise", workflowId, "log", "{}"));
        mvc.perform(post("/api/internal/sse/broadcast").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"workflowId\":\"" + workflowId + "\",\"event\":{\"type\":\"log\",\"data\":{}}}"))
                .andExpect(status().isForbidden());
    }

    @Test
    void fluxRefuseSansJetonOuPourUnWorkflowDUnAutre() throws Exception {
        mvc.perform(get("/api/sse/workflows/" + workflowId + "/logs")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/sse/workflows/" + workflowId + "/logs").param("token", "invalide"))
                .andExpect(status().isUnauthorized());
        mvc.perform(get("/api/sse/workflows/" + workflowId + "/logs").param("token", nouveauToken()))
                .andExpect(status().isNotFound());
    }

    @Test
    void leJetonEnParametreNEstAccepteQueSurLesRoutesSse() throws Exception {
        mvc.perform(get("/api/workflows").param("token", token)).andExpect(status().isUnauthorized());
    }

    // ── Suppression d'un workflow qui a un historique ─────────────────────

    /**
     * Sur PostgreSQL, la base refuse de supprimer un agent encore référencé par une étape d'exécution :
     * l'historique doit donc être effacé explicitement avant le workflow.
     */
    @Test
    void supprimerUnWorkflowEfface_aussi_son_historique() throws Exception {
        jeuDeDonnees();
        log(LogLevel.info, "avant suppression", Duration.ofMinutes(1));
        String autreWorkflow = creerWorkflow(auth);
        Run autre = new Run();
        autre.setWorkflowId(autreWorkflow);
        autre.setTriggerId("t");
        autre.setStatus(RunStatus.success);
        runs.save(autre);

        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete("/api/workflows/" + workflowId)
                .header("Authorization", auth)).andExpect(status().isNoContent());

        assertEquals(0, runs.findAll().stream().filter(r -> workflowId.equals(r.getWorkflowId())).count(), "exécutions supprimées");
        assertEquals(0, steps.findAll().stream().filter(s -> runs.findById(s.getRunId()).isEmpty()).count(), "aucune étape orpheline");
        assertEquals(0, logs.findAll().stream().filter(l -> workflowId.equals(l.getWorkflowId())).count(), "logs supprimés");
        // Les données des autres workflows ne sont pas touchées
        assertEquals(1, runs.findAll().stream().filter(r -> autreWorkflow.equals(r.getWorkflowId())).count());
    }
}
