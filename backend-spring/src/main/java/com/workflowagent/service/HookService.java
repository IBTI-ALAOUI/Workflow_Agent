package com.workflowagent.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.workflowagent.domain.Trigger;
import com.workflowagent.domain.TriggerType;
import com.workflowagent.domain.Workflow;
import com.workflowagent.domain.WorkflowStatus;
import com.workflowagent.repo.TriggerRepository;
import com.workflowagent.repo.WorkflowRepository;
import com.workflowagent.service.EngineClient.HookResult;
import com.workflowagent.web.ApiException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Réception publique des envois de formulaire : POST /hooks/{workflowId}.
 * Vérifie le secret et l'état du workflow, puis relaie au moteur qui crée l'exécution.
 */
@Service
public class HookService {

    private static final int LONGUEUR_MAX_CLE_IDEMPOTENCE = 200;

    private final WorkflowRepository workflows;
    private final TriggerRepository triggers;
    private final EngineClient engine;
    private final ObjectMapper json;
    private final int tailleMaxOctets;

    public HookService(WorkflowRepository workflows, TriggerRepository triggers, EngineClient engine,
                       ObjectMapper json, @Value("${app.hooks.max-payload-bytes}") int tailleMaxOctets) {
        this.workflows = workflows;
        this.triggers = triggers;
        this.engine = engine;
        this.json = json;
        this.tailleMaxOctets = tailleMaxOctets;
    }

    /**
     * @param secret         secret du trigger (en-tête X-Webhook-Secret ou paramètre ?secret=)
     * @param cleIdempotence en-tête Idempotency-Key facultatif : un renvoi avec la même clé n'est traité qu'une fois
     */
    @Transactional(readOnly = true)
    public HookResult recevoir(String workflowId, String secret, Map<String, Object> payload, String cleIdempotence) {
        Workflow workflow = workflows.findById(workflowId)
                .orElseThrow(() -> ApiException.notFound("Workflow introuvable"));

        Trigger trigger = triggerFormulaire(workflowId);

        // Le secret est vérifié avant de révéler l'état du workflow
        Object attendu = trigger.getConfig().get("secret");
        if (attendu instanceof String s && !s.isEmpty() && !egalEnTempsConstant(s, secret)) {
            throw new ApiException(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED", "Secret invalide");
        }
        return relayer(workflow, trigger, payload, cleIdempotence);
    }

    /**
     * Lancement depuis l'application par un utilisateur connecté (composant formulaire de l'interface) :
     * le propriétaire du workflow est authentifié par son jeton JWT, le secret du trigger n'a donc
     * jamais besoin d'être transmis au navigateur.
     */
    @Transactional(readOnly = true)
    public HookResult declencher(String userId, String workflowId, Map<String, Object> payload) {
        Workflow workflow = workflows.findByIdAndUserId(workflowId, userId)
                .orElseThrow(() -> ApiException.notFound("Workflow introuvable"));
        Trigger trigger = triggerFormulaire(workflowId);
        return relayer(workflow, trigger, payload, null);
    }

    private Trigger triggerFormulaire(String workflowId) {
        return triggers.findByWorkflowId(workflowId).stream()
                .filter(t -> t.getType() == TriggerType.webhook && t.isEnabled())
                .findFirst()
                .orElseThrow(() -> ApiException.notFound("Ce workflow n'a pas de trigger formulaire actif"));
    }

    private HookResult relayer(Workflow workflow, Trigger trigger, Map<String, Object> payload, String cleIdempotence) {
        if (workflow.getStatus() != WorkflowStatus.active) {
            throw new ApiException(HttpStatus.CONFLICT, "WORKFLOW_INACTIVE", "Le workflow est inactif");
        }
        verifierTaille(payload);
        String externalId = cleIdempotence == null || cleIdempotence.isBlank() ? null
                : "form_" + cleIdempotence.substring(0, Math.min(cleIdempotence.length(), LONGUEUR_MAX_CLE_IDEMPOTENCE));
        return engine.envoyerFormulaire(trigger.getId(), payload, externalId);
    }

    private void verifierTaille(Map<String, Object> payload) {
        try {
            if (json.writeValueAsBytes(payload).length > tailleMaxOctets) {
                throw new ApiException(HttpStatus.PAYLOAD_TOO_LARGE, "PAYLOAD_TOO_LARGE",
                        "Données trop volumineuses (maximum " + tailleMaxOctets / 1024 + " Ko)");
            }
        } catch (JsonProcessingException e) {
            throw ApiException.validation("Données illisibles");
        }
    }

    private static boolean egalEnTempsConstant(String attendu, String fourni) {
        if (fourni == null) return false;
        return MessageDigest.isEqual(attendu.getBytes(StandardCharsets.UTF_8), fourni.getBytes(StandardCharsets.UTF_8));
    }
}
