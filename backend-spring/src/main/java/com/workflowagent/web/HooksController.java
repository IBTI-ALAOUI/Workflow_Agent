package com.workflowagent.web;

import com.workflowagent.service.EngineClient.HookResult;
import com.workflowagent.service.HookService;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Route publique du trigger formulaire : POST /hooks/{workflowId}.
 * Accepte du JSON (composant React) ou un formulaire HTML classique (urlencoded).
 * Secret : en-tête X-Webhook-Secret (recommandé) ou paramètre ?secret=.
 */
@RestController
@RequestMapping("/hooks")
public class HooksController {

    private final HookService hooks;

    public HooksController(HookService hooks) {
        this.hooks = hooks;
    }

    @PostMapping(value = "/{workflowId}", consumes = MediaType.APPLICATION_JSON_VALUE)
    ResponseEntity<Map<String, Object>> json(
            @PathVariable String workflowId,
            @RequestHeader(name = "X-Webhook-Secret", required = false) String secretEntete,
            @RequestParam(name = "secret", required = false) String secretUrl,
            @RequestHeader(name = "Idempotency-Key", required = false) String cleIdempotence,
            @RequestBody(required = false) Map<String, Object> corps) {
        Map<String, Object> payload = corps == null ? new LinkedHashMap<>() : corps;
        return reponse(hooks.recevoir(workflowId, secretEntete != null ? secretEntete : secretUrl, payload, cleIdempotence));
    }

    @PostMapping(value = "/{workflowId}", consumes = MediaType.APPLICATION_FORM_URLENCODED_VALUE)
    ResponseEntity<Map<String, Object>> formulaire(
            @PathVariable String workflowId,
            @RequestHeader(name = "X-Webhook-Secret", required = false) String secretEntete,
            @RequestHeader(name = "Idempotency-Key", required = false) String cleIdempotence,
            @RequestParam Map<String, String> champs) {
        Map<String, Object> payload = new LinkedHashMap<>(champs);
        Object secretUrl = payload.remove("secret");   // le secret n'est pas une donnée du formulaire
        String secret = secretEntete != null ? secretEntete : (secretUrl == null ? null : secretUrl.toString());
        return reponse(hooks.recevoir(workflowId, secret, payload, cleIdempotence));
    }

    /** Réponse commune aux envois de formulaire : 202 + run_id, ou 200 si l'envoi a déjà été traité. */
    static ResponseEntity<Map<String, Object>> reponse(HookResult r) {
        Map<String, Object> corps = new LinkedHashMap<>();
        corps.put("accepted", r.accepted());
        if (r.accepted()) {
            corps.put("run_id", r.runId());
            return ResponseEntity.status(HttpStatus.ACCEPTED).body(corps);
        }
        corps.put("reason", r.reason());   // ex. « duplicate » : renvoi déjà traité
        return ResponseEntity.ok(corps);
    }
}
