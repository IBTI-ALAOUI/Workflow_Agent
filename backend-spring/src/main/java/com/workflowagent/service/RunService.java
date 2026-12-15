package com.workflowagent.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.workflowagent.domain.Agent;
import com.workflowagent.domain.Log;
import com.workflowagent.domain.LogLevel;
import com.workflowagent.domain.Run;
import com.workflowagent.domain.RunStatus;
import com.workflowagent.domain.Trigger;
import com.workflowagent.dto.MonitoringDtos.AgentInfo;
import com.workflowagent.dto.MonitoringDtos.RunDetail;
import com.workflowagent.domain.StepStatus;
import com.workflowagent.dto.MonitoringDtos.ResultatItem;
import com.workflowagent.dto.MonitoringDtos.ResultatsAgent;
import com.workflowagent.dto.MonitoringDtos.RunListItem;
import com.workflowagent.dto.MonitoringDtos.StepView;
import com.workflowagent.dto.MonitoringDtos.TriggerInfo;
import com.workflowagent.repo.AgentRepository;
import com.workflowagent.repo.LogRepository;
import com.workflowagent.repo.RunRepository;
import com.workflowagent.repo.RunStepRepository;
import com.workflowagent.repo.TriggerRepository;
import com.workflowagent.web.ApiException;
import jakarta.persistence.criteria.Predicate;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Historique des exécutions, détail, relance et journaux d'un workflow. */
@Service
public class RunService {

    private static final int TAILLE_PAGE_MAX = 100;
    private static final int LIMITE_LOGS_MAX = 500;

    /** Page de résultats + total, pour l'en-tête X-Total-Count. */
    public record PageRuns(List<RunListItem> elements, long total) {
    }

    private final WorkflowService workflowService;
    private final RunRepository runs;
    private final RunStepRepository steps;
    private final TriggerRepository triggers;
    private final AgentRepository agents;
    private final LogRepository logs;
    private final SseHub sse;
    private final ObjectMapper json;

    public RunService(WorkflowService workflowService, RunRepository runs, RunStepRepository steps,
                      TriggerRepository triggers, AgentRepository agents, LogRepository logs,
                      SseHub sse, ObjectMapper json) {
        this.workflowService = workflowService;
        this.runs = runs;
        this.steps = steps;
        this.triggers = triggers;
        this.agents = agents;
        this.logs = logs;
        this.sse = sse;
        this.json = json;
    }

    @Transactional(readOnly = true)
    public PageRuns lister(String userId, String workflowId, RunStatus statut, Instant depuis, Instant jusqua,
                           int page, int taille) {
        workflowService.trouver(userId, workflowId);
        int tailleEffective = Math.min(Math.max(taille, 1), TAILLE_PAGE_MAX);

        Specification<Run> filtre = (root, query, cb) -> {
            List<Predicate> conditions = new ArrayList<>();
            conditions.add(cb.equal(root.get("workflowId"), workflowId));
            if (statut != null) conditions.add(cb.equal(root.get("status"), statut));
            if (depuis != null) conditions.add(cb.greaterThanOrEqualTo(root.get("createdAt"), depuis));
            if (jusqua != null) conditions.add(cb.lessThanOrEqualTo(root.get("createdAt"), jusqua));
            return cb.and(conditions.toArray(new Predicate[0]));
        };
        Page<Run> resultat = runs.findAll(filtre,
                PageRequest.of(Math.max(page, 1) - 1, tailleEffective, Sort.by(Sort.Direction.DESC, "createdAt")));

        Map<String, TriggerInfo> infos = infosTriggers(resultat.getContent().stream().map(Run::getTriggerId).toList());
        List<RunListItem> elements = resultat.getContent().stream()
                .map(r -> new RunListItem(r, infos.get(r.getTriggerId()))).toList();
        return new PageRuns(elements, resultat.getTotalElements());
    }

    @Transactional(readOnly = true)
    public RunDetail detail(String userId, String workflowId, String runId) {
        workflowService.trouver(userId, workflowId);
        Run run = trouverRun(workflowId, runId);

        var etapes = steps.findByRunIdOrderByCreatedAtAsc(runId);
        Map<String, Agent> parId = agents.findAllById(etapes.stream().map(s -> s.getAgentId()).collect(Collectors.toSet()))
                .stream().collect(Collectors.toMap(Agent::getId, a -> a));
        List<StepView> vues = etapes.stream().map(s -> {
            Agent a = parId.get(s.getAgentId());
            AgentInfo info = a == null ? null : new AgentInfo(a.getId(), a.getName(), a.getType().name(),
                    a.getSchemaOutput(), a.composantSortie());
            return new StepView(s, info);
        }).toList();

        return new RunDetail(run, infosTriggers(List.of(run.getTriggerId())).get(run.getTriggerId()), vues);
    }

    /**
     * Relance une exécution échouée : crée un nouveau run avec le même payload.
     * L'exécution proprement dite est demandée au moteur par le contrôleur, après validation de la transaction.
     */
    @Transactional
    public Run relancer(String userId, String workflowId, String runId) {
        workflowService.trouver(userId, workflowId);
        Run original = trouverRun(workflowId, runId);
        if (original.getStatus() != RunStatus.failed && original.getStatus() != RunStatus.partial) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_STATUS",
                    "Seules les exécutions échouées peuvent être relancées");
        }
        Run nouveau = new Run();
        nouveau.setWorkflowId(workflowId);
        nouveau.setTriggerId(original.getTriggerId());
        nouveau.setStatus(RunStatus.queued);
        nouveau.setTriggerPayload(original.getTriggerPayload());
        runs.save(nouveau);

        Log journal = new Log();
        journal.setWorkflowId(workflowId);
        journal.setRunId(nouveau.getId());
        journal.setLevel(LogLevel.info);
        journal.setMessage("Relance de l'exécution " + runId.substring(0, Math.min(8, runId.length())));
        logs.save(journal);
        return nouveau;
    }

    /** Diffuse en temps réel l'état d'une exécution aux clients connectés au monitoring du workflow. */
    public void diffuserRun(Run run) {
        Map<String, Object> data = new java.util.LinkedHashMap<>();
        data.put("id", run.getId());
        data.put("status", run.getStatus().name());
        data.put("finished_at", run.getFinishedAt());
        data.put("duration_ms", run.getDurationMs());
        sse.diffuser(run.getWorkflowId(), "run_update", json.valueToTree(data));
    }

    /** Derniers logs du workflow, du plus ancien au plus récent (pour amorcer l'affichage temps réel). */
    @Transactional(readOnly = true)
    public List<Log> derniersLogs(String userId, String workflowId, LogLevel niveau, int limite) {
        workflowService.trouver(userId, workflowId);
        var page = PageRequest.of(0, Math.min(Math.max(limite, 1), LIMITE_LOGS_MAX));
        List<Log> liste = new ArrayList<>(niveau == null
                ? logs.findByWorkflowIdOrderByCreatedAtDesc(workflowId, page)
                : logs.findByWorkflowIdAndLevelOrderByCreatedAtDesc(workflowId, niveau, page));
        Collections.reverse(liste);
        return liste;
    }

    /**
     * Sorties récentes des agents associés à un composant d'affichage, regroupées par agent.
     * Seules les étapes réussies qui ont produit une sortie sont retenues.
     */
    @Transactional(readOnly = true)
    public List<ResultatsAgent> resultats(String userId, String workflowId, int limite) {
        workflowService.trouver(userId, workflowId);
        var page = PageRequest.of(0, Math.min(Math.max(limite, 1), TAILLE_PAGE_MAX));
        return agents.findByWorkflowId(workflowId).stream()
                .filter(a -> a.composantSortie() != null)
                .sorted(java.util.Comparator.comparingDouble(Agent::getPositionX).thenComparing(Agent::getName))
                .map(a -> new ResultatsAgent(a.getId(), a.getName(), a.getType().name(), a.getSchemaOutput(),
                        a.composantSortie(),
                        steps.findByAgentIdAndStatusOrderByCreatedAtDesc(a.getId(), StepStatus.success, page).stream()
                                .filter(s -> s.getOutput() != null)
                                .map(s -> new ResultatItem(s.getRunId(),
                                        s.getFinishedAt() != null ? s.getFinishedAt() : s.getCreatedAt(), s.getOutput()))
                                .toList()))
                .toList();
    }

    private Run trouverRun(String workflowId, String runId) {
        return runs.findById(runId).filter(r -> r.getWorkflowId().equals(workflowId))
                .orElseThrow(() -> ApiException.notFound("Exécution introuvable"));
    }

    private Map<String, TriggerInfo> infosTriggers(Collection<String> ids) {
        return triggers.findAllById(ids.stream().distinct().toList()).stream()
                .collect(Collectors.toMap(Trigger::getId, t -> new TriggerInfo(t.getName(), t.getType().name())));
    }
}
