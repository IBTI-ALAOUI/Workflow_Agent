package com.workflowagent.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.workflowagent.domain.Credential;
import com.workflowagent.domain.CredentialType;
import com.workflowagent.dto.CredentialDtos.CreateCredentialRequest;
import com.workflowagent.dto.CredentialDtos.CredentialView;
import com.workflowagent.dto.CredentialDtos.GoogleStatus;
import com.workflowagent.dto.CredentialDtos.UpdateCredentialRequest;
import com.workflowagent.repo.CredentialRepository;
import com.workflowagent.web.ApiException;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Gestion des credentials de l'utilisateur : stockés chiffrés, jamais renvoyés en clair. */
@Service
public class CredentialService {

    private static final TypeReference<Map<String, Object>> TYPE_MAP = new TypeReference<>() { };

    private final CredentialRepository credentials;
    private final CryptoService crypto;
    private final ObjectMapper json;

    public CredentialService(CredentialRepository credentials, CryptoService crypto, ObjectMapper json) {
        this.credentials = credentials;
        this.crypto = crypto;
        this.json = json;
    }

    @Transactional(readOnly = true)
    public List<CredentialView> lister(String userId) {
        return credentials.findByUserIdOrderByNameAsc(userId).stream().map(CredentialService::vue).toList();
    }

    @Transactional
    public CredentialView creer(String userId, CreateCredentialRequest req) {
        Credential c = new Credential();
        c.setUserId(userId);
        c.setName(req.name().trim());
        c.setType(req.type());
        c.setEncryptedData(crypto.chiffrer(serialiser(req.data())));
        return vue(credentials.save(c));
    }

    @Transactional
    public CredentialView modifier(String userId, String id, UpdateCredentialRequest req) {
        Credential c = trouver(userId, id);
        if (req.name() != null) c.setName(req.name().trim());
        if (req.type() != null) c.setType(req.type());
        if (req.data() != null) c.setEncryptedData(crypto.chiffrer(serialiser(req.data())));
        return vue(credentials.save(c));
    }

    @Transactional
    public void supprimer(String userId, String id) {
        try {
            credentials.delete(trouver(userId, id));
            credentials.flush();
        } catch (DataIntegrityViolationException e) {
            throw new ApiException(HttpStatus.CONFLICT, "IN_USE",
                    "Ce credential est utilisé par un déclencheur ou un agent : retirez-le d'abord de l'éditeur");
        }
    }

    @Transactional(readOnly = true)
    public GoogleStatus statutGoogle(String userId, String id) {
        Credential c = trouver(userId, id);
        if (c.getType() != CredentialType.google_oauth) throw ApiException.notFound("Credential introuvable");
        Map<String, Object> jetons = lireDonnees(c);
        long expiration = ((Number) jetons.getOrDefault("expiry_date", 0)).longValue();
        return new GoogleStatus(c.getId(), c.getName(), (String) jetons.get("google_email"),
                jetons.get("refresh_token") != null, Instant.ofEpochMilli(expiration),
                System.currentTimeMillis() >= expiration - 120_000, c.getUpdatedAt());
    }

    // ── Utilisé par le service OAuth Google ────────────────────────────────

    public Credential trouver(String userId, String id) {
        return credentials.findByIdAndUserId(id, userId)
                .orElseThrow(() -> ApiException.notFound("Credential introuvable"));
    }

    /** Contenu déchiffré d'un credential (à n'utiliser que côté serveur). */
    public Map<String, Object> lireDonnees(Credential c) {
        try {
            return json.readValue(crypto.dechiffrer(c.getEncryptedData()), TYPE_MAP);
        } catch (JsonProcessingException | IllegalStateException e) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "DECRYPT_ERROR", "Impossible de lire ce credential");
        }
    }

    public void ecrireDonnees(Credential c, Map<String, Object> donnees) {
        c.setEncryptedData(crypto.chiffrer(serialiser(donnees)));
        credentials.save(c);
    }

    private String serialiser(Map<String, Object> donnees) {
        try {
            return json.writeValueAsString(donnees);
        } catch (JsonProcessingException e) {
            throw ApiException.validation("Données illisibles");
        }
    }

    private static CredentialView vue(Credential c) {
        return new CredentialView(c.getId(), c.getName(), c.getType(), c.getCreatedAt(), c.getUpdatedAt());
    }
}
