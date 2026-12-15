package com.workflowagent.web;

import com.workflowagent.security.AuthUser;
import com.workflowagent.service.SseHub;
import com.workflowagent.service.WorkflowService;
import org.springframework.http.MediaType;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

/**
 * Flux temps réel d'un workflow (événements « log », « run_update », « step_update »).
 * EventSource ne sait pas envoyer d'en-tête : le jeton JWT passe en paramètre ?token=
 * (lu par JwtAuthFilter pour les seules routes /api/sse/).
 */
@RestController
@RequestMapping("/api/sse")
public class SseController {

    private final SseHub hub;
    private final WorkflowService workflows;

    public SseController(SseHub hub, WorkflowService workflows) {
        this.hub = hub;
        this.workflows = workflows;
    }

    @GetMapping(value = "/workflows/{workflowId}/logs", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    SseEmitter flux(@AuthenticationPrincipal AuthUser user, @PathVariable String workflowId) {
        workflows.trouver(user.id(), workflowId);   // 404 si le workflow n'appartient pas à l'utilisateur
        return hub.abonner(workflowId);
    }
}
