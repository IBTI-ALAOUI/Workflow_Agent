package com.workflowagent.security;

/** Utilisateur authentifié, extrait du jeton JWT (mêmes claims que le backend Fastify). */
public record AuthUser(String id, String email) {
}
