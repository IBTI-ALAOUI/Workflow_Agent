package com.workflowagent.service;

import com.workflowagent.domain.Workflow;
import com.workflowagent.domain.WorkflowStatus;
import com.workflowagent.dto.WorkflowDtos.Compteurs;
import com.workflowagent.dto.WorkflowDtos.CreateWorkflowRequest;
import com.workflowagent.dto.WorkflowDtos.UpdateWorkflowRequest;
import com.workflowagent.dto.WorkflowDtos.WorkflowDetail;
import com.workflowagent.dto.WorkflowDtos.WorkflowListItem;
import com.workflowagent.repo.AgentRepository;
import com.workflowagent.repo.EdgeRepository;
import com.workflowagent.repo.LogRepository;
import com.workflowagent.repo.RunRepository;
import com.workflowagent.repo.RunStepRepository;
import com.workflowagent.repo.TriggerRepository;
import com.workflowagent.repo.WorkflowRepository;
import com.workflowagent.web.ApiException;
import java.util.List;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** CRUD des workflows. Toutes les opérations sont filtrées par propriétaire (user_id). */
@Service
public class WorkflowService {

    private final WorkflowRepository workflows;
    private final TriggerRepository triggers;
    private final AgentRepository agents;
    private final EdgeRepository edges;
    private final RunRepository runs;
    private final RunStepRepository steps;
    private final LogRepository logs;

    public WorkflowService(WorkflowRepository workflows, TriggerRepository triggers,
                           AgentRepository agents, EdgeRepository edges,
                           RunRepository runs, RunStepRepository steps, LogRepository logs) {
        this.workflows = workflows;
        this.triggers = triggers;
        this.agents = agents;
        this.edges = edges;
        this.runs = runs;
        this.steps = steps;
        this.logs = logs;
    }

    /** Charge un workflow appartenant à l'utilisateur, sinon 404 (on ne révèle pas l'existence d'un workflow tiers). */
    public Workflow trouver(String userId, String id) {
        return workflows.findByIdAndUserId(id, userId)
                .orElseThrow(() -> ApiException.notFound("Workflow introuvable"));
    }

    @Transactional(readOnly = true)
    public List<WorkflowListItem> lister(String userId) {
        return workflows.findByUserIdOrderByUpdatedAtDesc(userId).stream()
                .map(w -> new WorkflowListItem(w, new Compteurs(
                        (int) triggers.countByWorkflowId(w.getId()),
                        (int) agents.countByWorkflowId(w.getId()))))
                .toList();
    }

    @Transactional
    public Workflow creer(String userId, CreateWorkflowRequest req) {
        Workflow w = new Workflow();
        w.setUserId(userId);
        w.setName(req.name().trim());
        w.setDescription(req.description());
        return workflows.save(w);
    }

    @Transactional(readOnly = true)
    public WorkflowDetail lire(String userId, String id) {
        Workflow w = trouver(userId, id);
        return new WorkflowDetail(w, triggers.findByWorkflowId(id), agents.findByWorkflowId(id),
                edges.findByWorkflowIdOrderBySortOrderAsc(id));
    }

    @Transactional
    public Workflow modifier(String userId, String id, UpdateWorkflowRequest req) {
        Workflow w = trouver(userId, id);
        if (req.name() != null) w.setName(req.name().trim());
        if (req.description() != null) w.setDescription(req.description());
        return workflows.save(w);
    }

    /**
     * Supprime le workflow et tout son historique. L'historique est effacé explicitement d'abord : la base
     * refuse de supprimer un agent encore référencé par une étape d'exécution (RunStep -> Agent sans cascade),
     * et l'ordre des suppressions en cascade n'est pas garanti. Triggers, agents, liens et événements traités
     * partent ensuite avec le workflow (ON DELETE CASCADE).
     */
    @Transactional
    public void supprimer(String userId, String id) {
        Workflow workflow = trouver(userId, id);
        steps.supprimerDuWorkflow(id);
        runs.supprimerDuWorkflow(id);
        logs.supprimerDuWorkflow(id);
        workflows.delete(workflow);
    }

    @Transactional
    public Workflow changerStatut(String userId, String id, WorkflowStatus statut) {
        Workflow w = trouver(userId, id);
        w.setStatus(statut);
        return workflows.save(w);
    }
}
