package com.workflowagent.web;

import com.workflowagent.domain.Workflow;
import com.workflowagent.domain.WorkflowStatus;
import com.workflowagent.dto.DefinitionDtos.WorkflowDefinition;
import com.workflowagent.dto.WorkflowDtos.CreateWorkflowRequest;
import com.workflowagent.dto.WorkflowDtos.UpdateWorkflowRequest;
import com.workflowagent.dto.WorkflowDtos.WorkflowDetail;
import com.workflowagent.dto.WorkflowDtos.WorkflowListItem;
import com.workflowagent.security.AuthUser;
import com.workflowagent.service.DefinitionService;
import com.workflowagent.service.EngineClient;
import com.workflowagent.service.EngineClient.HookResult;
import com.workflowagent.service.HookService;
import com.workflowagent.service.WorkflowService;
import jakarta.validation.Valid;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/workflows")
public class WorkflowController {

    private final WorkflowService service;
    private final DefinitionService definitions;
    private final EngineClient engine;
    private final HookService hooks;

    public WorkflowController(WorkflowService service, DefinitionService definitions, EngineClient engine,
                              HookService hooks) {
        this.service = service;
        this.definitions = definitions;
        this.engine = engine;
        this.hooks = hooks;
    }

    // Le frontend appelle aussi la collection avec un « / » final : on accepte les deux formes
    @GetMapping({"", "/"})
    List<WorkflowListItem> lister(@AuthenticationPrincipal AuthUser user) {
        return service.lister(user.id());
    }

    @PostMapping({"", "/"})
    ResponseEntity<Workflow> creer(@AuthenticationPrincipal AuthUser user,
                                   @Valid @RequestBody CreateWorkflowRequest body) {
        return ResponseEntity.status(HttpStatus.CREATED).body(service.creer(user.id(), body));
    }

    @GetMapping("/{id}")
    WorkflowDetail lire(@AuthenticationPrincipal AuthUser user, @PathVariable String id) {
        return service.lire(user.id(), id);
    }

    @PatchMapping("/{id}")
    Workflow modifier(@AuthenticationPrincipal AuthUser user, @PathVariable String id,
                      @Valid @RequestBody UpdateWorkflowRequest body) {
        return service.modifier(user.id(), id, body);
    }

    @DeleteMapping("/{id}")
    ResponseEntity<Void> supprimer(@AuthenticationPrincipal AuthUser user, @PathVariable String id) {
        service.supprimer(user.id(), id);
        engine.recharger(id);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/{id}/activate")
    Workflow activer(@AuthenticationPrincipal AuthUser user, @PathVariable String id) {
        Workflow w = service.changerStatut(user.id(), id, WorkflowStatus.active);
        engine.recharger(id);   // le moteur prend en compte le changement sans redémarrage
        return w;
    }

    @PostMapping("/{id}/pause")
    Workflow mettreEnPause(@AuthenticationPrincipal AuthUser user, @PathVariable String id) {
        Workflow w = service.changerStatut(user.id(), id, WorkflowStatus.paused);
        engine.recharger(id);   // les triggers cessent d'être surveillés immédiatement
        return w;
    }

    /**
     * Lance le workflow depuis l'application (composant formulaire, bouton « Tester »).
     * Authentifié par JWT : contrairement à /hooks, aucun secret n'est exposé au navigateur.
     */
    @PostMapping("/{id}/trigger")
    ResponseEntity<Map<String, Object>> declencher(@AuthenticationPrincipal AuthUser user, @PathVariable String id,
                                                   @RequestBody(required = false) Map<String, Object> payload) {
        HookResult r = hooks.declencher(user.id(), id, payload == null ? new LinkedHashMap<>() : payload);
        return HooksController.reponse(r);
    }

    /** Définition JSON { id, nom, actif, trigger, steps[] }. */
    @GetMapping("/{id}/definition")
    WorkflowDefinition lireDefinition(@AuthenticationPrincipal AuthUser user, @PathVariable String id) {
        return definitions.lire(user.id(), id);
    }

    @PutMapping("/{id}/definition")
    WorkflowDefinition remplacerDefinition(@AuthenticationPrincipal AuthUser user, @PathVariable String id,
                                           @Valid @RequestBody WorkflowDefinition body) {
        WorkflowDefinition d = definitions.remplacer(user.id(), id, body);
        engine.recharger(id);
        return d;
    }
}
