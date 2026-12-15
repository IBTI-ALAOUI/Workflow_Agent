package com.workflowagent.dto;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** Corps et réponses des routes d'authentification. */
public final class AuthDtos {

    private AuthDtos() {
    }

    public record RegisterRequest(
            @NotBlank(message = "Email requis") @Email(message = "Email invalide") String email,
            @NotBlank(message = "Mot de passe requis")
            @Size(min = 8, message = "Le mot de passe doit contenir au moins 8 caractères") String password) {
    }

    public record LoginRequest(
            @NotBlank(message = "Email requis") @Email(message = "Email invalide") String email,
            @NotBlank(message = "Mot de passe requis") String password) {
    }

    public record UserInfo(String id, String email) {
    }

    public record AuthResponse(String token, UserInfo user) {
    }
}
