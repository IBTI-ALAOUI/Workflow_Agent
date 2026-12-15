package com.workflowagent.web;

import com.workflowagent.dto.MonitoringDtos.BroadcastRequest;
import com.workflowagent.service.SseHub;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Routes réservées au moteur d'exécution, protégées par la clé partagée INTERNAL_KEY (pas de JWT). */
@RestController
@RequestMapping("/api/internal")
public class InternalController {

    private final SseHub hub;
    private final String cleInterne;

    public InternalController(SseHub hub, @Value("${app.engine.internal-key}") String cleInterne) {
        this.hub = hub;
        this.cleInterne = cleInterne;
    }

    /** Le moteur pousse un événement (log, run_update, step_update) vers les clients du workflow. */
    @PostMapping("/sse/broadcast")
    Map<String, Boolean> diffuser(@RequestHeader(name = "X-Internal-Key", required = false) String cle,
                                  @RequestBody BroadcastRequest corps) {
        verifierCle(cle);
        if (corps.workflowId() == null || corps.event() == null || corps.event().type() == null) {
            throw ApiException.validation("workflowId et event requis");
        }
        hub.diffuser(corps.workflowId(), corps.event().type(), corps.event().data());
        return Map.of("ok", true);
    }

    private void verifierCle(String fournie) {
        boolean valide = !cleInterne.isBlank() && fournie != null && MessageDigest.isEqual(
                cleInterne.getBytes(StandardCharsets.UTF_8), fournie.getBytes(StandardCharsets.UTF_8));
        if (!valide) throw new ApiException(HttpStatus.FORBIDDEN, "FORBIDDEN", "Clé interne invalide");
    }
}
