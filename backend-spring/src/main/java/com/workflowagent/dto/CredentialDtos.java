package com.workflowagent.dto;

import com.workflowagent.domain.CredentialType;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.time.Instant;
import java.util.Map;

/** Corps et réponses des routes /api/credentials. Les secrets n'apparaissent jamais dans une réponse. */
public final class CredentialDtos {

    private CredentialDtos() {
    }

    public record CreateCredentialRequest(
            @NotBlank(message = "Nom requis") @Size(max = 100, message = "100 caractères maximum") String name,
            @NotNull(message = "Type requis") CredentialType type,
            @NotNull(message = "Données requises") Map<String, Object> data) {
    }

    /** Modification partielle : seuls les champs fournis changent. */
    public record UpdateCredentialRequest(
            @Size(min = 1, max = 100, message = "Le nom doit contenir entre 1 et 100 caractères") String name,
            CredentialType type,
            Map<String, Object> data) {
    }

    /** Vue publique d'un credential : aucune donnée secrète. */
    public record CredentialView(String id, String name, CredentialType type, Instant createdAt, Instant updatedAt) {
    }

    /** État d'un compte Google connecté (adresse, présence du refresh_token, expiration du jeton). */
    public record GoogleStatus(String id, String name, String googleEmail, boolean hasRefreshToken,
                               Instant expiresAt, boolean isExpired, Instant updatedAt) {
    }
}
