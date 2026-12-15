package com.workflowagent.service;

import com.workflowagent.domain.Agent;
import com.workflowagent.domain.RunStatus;
import com.workflowagent.domain.StepStatus;
import com.workflowagent.domain.Workflow;
import com.workflowagent.dto.MonitoringDtos.AgentStat;
import com.workflowagent.dto.MonitoringDtos.ErreurRecente;
import com.workflowagent.dto.MonitoringDtos.JourStat;
import com.workflowagent.dto.MonitoringDtos.WorkflowGlobal;
import com.workflowagent.dto.MonitoringDtos.WorkflowStats;
import com.workflowagent.repo.AgentRepository;
import com.workflowagent.repo.RunRepository;
import com.workflowagent.repo.RunRepository.Agregat;
import com.workflowagent.repo.RunRepository.RunLite;
import com.workflowagent.repo.RunStepRepository;
import com.workflowagent.repo.RunStepRepository.StepLite;
import com.workflowagent.repo.WorkflowRepository;
import com.workflowagent.web.ApiException;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Indicateurs de suivi calculés à partir des tables Run, RunStep et Log. */
@Service
public class MonitoringService {

    private static final int NB_ERREURS_RECENTES = 5;
    private static final Map<String, Duration> PERIODES = Map.of(
            "24h", Duration.ofHours(24), "7d", Duration.ofDays(7), "30d", Duration.ofDays(30));

    private final WorkflowService workflowService;
    private final WorkflowRepository workflows;
    private final RunRepository runs;
    private final RunStepRepository steps;
    private final AgentRepository agents;

    public MonitoringService(WorkflowService workflowService, WorkflowRepository workflows, RunRepository runs,
                             RunStepRepository steps, AgentRepository agents) {
        this.workflowService = workflowService;
        this.workflows = workflows;
        this.runs = runs;
        this.steps = steps;
        this.agents = agents;
    }

    @Transactional(readOnly = true)
    public WorkflowStats stats(String userId, String workflowId, String periode) {
        workflowService.trouver(userId, workflowId);
        Duration duree = PERIODES.get(periode);
        if (duree == null) throw ApiException.validation("Période invalide : « " + periode + " » (24h, 7d ou 30d)");

        Instant depuis = Instant.now().minus(duree);
        List<RunLite> liste = runs.findByWorkflowIdAndCreatedAtGreaterThanEqual(workflowId, depuis);

        int total = liste.size();
        int succes = (int) liste.stream().filter(r -> r.getStatus() == RunStatus.success).count();
        int echecs = (int) liste.stream().filter(r -> estEchec(r.getStatus())).count();
        // La durée moyenne ne porte que sur les exécutions terminées (celles qui ont une durée)
        long dureeMoyenne = Math.round(liste.stream().map(RunLite::getDurationMs).filter(d -> d != null)
                .mapToInt(Integer::intValue).average().orElse(0));

        List<StepLite> etapes = liste.isEmpty() ? List.of()
                : steps.findByRunIdIn(liste.stream().map(RunLite::getId).toList());

        return new WorkflowStats(periode, total, succes, echecs, tauxReussite(succes, total), dureeMoyenne,
                parJour(liste, depuis), parAgent(etapes), erreursRecentes(liste, etapes));
    }

    /** Un indicateur par workflow de l'utilisateur, pour la page d'accueil. */
    @Transactional(readOnly = true)
    public List<WorkflowGlobal> global(String userId) {
        List<Workflow> liste = workflows.findByUserIdOrderByUpdatedAtDesc(userId);
        if (liste.isEmpty()) return List.of();
        Map<String, Agregat> agregats = runs.agregatsParWorkflow(liste.stream().map(Workflow::getId).toList())
                .stream().collect(Collectors.toMap(Agregat::getWorkflowId, a -> a));
        return liste.stream().map(w -> {
            Agregat a = agregats.get(w.getId());
            int total = a == null ? 0 : a.getTotal().intValue();
            int succes = a == null ? 0 : valeur(a.getSucces());
            int echecs = a == null ? 0 : valeur(a.getEchecs());
            long moyenne = a == null || a.getDureeMoyenne() == null ? 0 : Math.round(a.getDureeMoyenne());
            return new WorkflowGlobal(w.getId(), w.getName(), w.getStatus(), w.getLastRunAt(),
                    total, succes, echecs, tauxReussite(succes, total), moyenne);
        }).toList();
    }

    // ── Calculs ────────────────────────────────────────────────────────────

    private static boolean estEchec(RunStatus s) {
        return s == RunStatus.failed || s == RunStatus.partial;
    }

    private static int valeur(Long n) {
        return n == null ? 0 : n.intValue();
    }

    private static int tauxReussite(int succes, int total) {
        return total == 0 ? 0 : (int) Math.round(100.0 * succes / total);
    }

    /** Exécutions par jour (UTC), séparées réussites / échecs ; les jours sans exécution valent 0. */
    private List<JourStat> parJour(List<RunLite> liste, Instant depuis) {
        Map<LocalDate, int[]> jours = new LinkedHashMap<>();
        LocalDate fin = LocalDate.now(ZoneOffset.UTC);
        for (LocalDate j = depuis.atZone(ZoneOffset.UTC).toLocalDate(); !j.isAfter(fin); j = j.plusDays(1)) {
            jours.put(j, new int[2]);
        }
        for (RunLite r : liste) {
            int[] compteurs = jours.get(r.getCreatedAt().atZone(ZoneOffset.UTC).toLocalDate());
            if (compteurs == null) continue;
            if (r.getStatus() == RunStatus.success) compteurs[0]++;
            else if (estEchec(r.getStatus())) compteurs[1]++;
        }
        return jours.entrySet().stream()
                .map(e -> new JourStat(e.getKey().toString(), e.getValue()[0], e.getValue()[1])).toList();
    }

    /** Appels, taux d'échec et durée moyenne par agent. */
    private List<AgentStat> parAgent(List<StepLite> etapes) {
        Map<String, List<StepLite>> groupes = etapes.stream().collect(Collectors.groupingBy(StepLite::getAgentId));
        Map<String, Agent> noms = agents.findAllById(groupes.keySet()).stream()
                .collect(Collectors.toMap(Agent::getId, a -> a));
        List<AgentStat> resultat = new ArrayList<>();
        groupes.forEach((agentId, liste) -> {
            // Les étapes ignorées (skipped) ne sont pas des appels
            List<StepLite> appels = liste.stream().filter(s -> s.getStatus() != StepStatus.skipped).toList();
            if (appels.isEmpty()) return;
            int echecs = (int) appels.stream().filter(s -> s.getStatus() == StepStatus.failed).count();
            long moyenne = Math.round(appels.stream().map(StepLite::getDurationMs).filter(d -> d != null)
                    .mapToInt(Integer::intValue).average().orElse(0));
            Agent agent = noms.get(agentId);
            resultat.add(new AgentStat(agentId, agent == null ? agentId.substring(0, 8) : agent.getName(),
                    appels.size(), echecs, moyenne));
        });
        resultat.sort(Comparator.comparing(AgentStat::agentName));
        return resultat;
    }

    /** Dernières erreurs : étapes en échec et erreurs globales d'exécution, les plus récentes d'abord. */
    private List<ErreurRecente> erreursRecentes(List<RunLite> liste, List<StepLite> etapes) {
        Map<String, String> nomsAgents = new HashMap<>();
        agents.findAllById(etapes.stream().map(StepLite::getAgentId).collect(Collectors.toSet()))
                .forEach(a -> nomsAgents.put(a.getId(), a.getName()));

        List<ErreurRecente> erreurs = new ArrayList<>();
        etapes.stream().filter(s -> s.getStatus() == StepStatus.failed && s.getErrorMessage() != null)
                .forEach(s -> erreurs.add(new ErreurRecente(s.getRunId(), nomsAgents.get(s.getAgentId()),
                        s.getErrorMessage(), s.getCreatedAt())));
        liste.stream().filter(r -> estEchec(r.getStatus()) && r.getErrorMessage() != null)
                .forEach(r -> erreurs.add(new ErreurRecente(r.getId(), null, r.getErrorMessage(), r.getCreatedAt())));
        return erreurs.stream().sorted(Comparator.comparing(ErreurRecente::at).reversed())
                .limit(NB_ERREURS_RECENTES).toList();
    }
}
