package com.workflowagent.security;

import io.jsonwebtoken.Claims;
import io.jsonwebtoken.JwtException;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Date;
import java.util.Optional;
import javax.crypto.SecretKey;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

/**
 * Émission et vérification des jetons JWT (HS256, claims id + email).
 * Le format est identique à celui de @fastify/jwt : les jetons des deux backends sont interchangeables.
 */
@Service
public class JwtService {

    private final SecretKey cle;
    private final Duration duree;

    public JwtService(@Value("${app.jwt.secret}") String secret,
                      @Value("${app.jwt.expires-in}") String expiresIn) {
        if (secret == null || secret.getBytes(StandardCharsets.UTF_8).length < 32) {
            throw new IllegalStateException("JWT_SECRET doit contenir au moins 32 caractères");
        }
        this.cle = Keys.hmacShaKeyFor(secret.getBytes(StandardCharsets.UTF_8));
        this.duree = parserDuree(expiresIn);
    }

    public String generer(AuthUser user) {
        Date maintenant = new Date();
        return Jwts.builder()
                .claim("id", user.id())
                .claim("email", user.email())
                .issuedAt(maintenant)
                .expiration(new Date(maintenant.getTime() + duree.toMillis()))
                .signWith(cle)
                .compact();
    }

    /** Retourne l'utilisateur si le jeton est valide et non expiré, sinon vide. */
    public Optional<AuthUser> verifier(String token) {
        try {
            Claims claims = Jwts.parser().verifyWith(cle).build().parseSignedClaims(token).getPayload();
            String id = claims.get("id", String.class);
            String email = claims.get("email", String.class);
            return id == null ? Optional.empty() : Optional.of(new AuthUser(id, email));
        } catch (JwtException | IllegalArgumentException e) {
            return Optional.empty();
        }
    }

    // ── État du flux OAuth : jeton signé à courte durée de vie ─────────────

    private static final String OBJET_ETAT_GOOGLE = "google_oauth_state";
    private static final long DUREE_ETAT_MS = 10 * 60 * 1000;

    /**
     * Paramètre « state » de l'autorisation Google. Signé et valable 10 minutes : impossible de le fabriquer
     * pour rattacher un compte Google à un autre utilisateur (contrairement à un simple texte encodé).
     */
    public String genererEtatGoogle(String userId, String nomCredential) {
        Date maintenant = new Date();
        return Jwts.builder()
                .claim("purpose", OBJET_ETAT_GOOGLE)
                .claim("uid", userId)
                .claim("name", nomCredential)
                .expiration(new Date(maintenant.getTime() + DUREE_ETAT_MS))
                .signWith(cle)
                .compact();
    }

    /** Retourne { userId, nom } si l'état est authentique et non expiré. */
    public Optional<String[]> verifierEtatGoogle(String etat) {
        try {
            Claims claims = Jwts.parser().verifyWith(cle).build().parseSignedClaims(etat).getPayload();
            if (!OBJET_ETAT_GOOGLE.equals(claims.get("purpose", String.class))) return Optional.empty();
            return Optional.of(new String[]{claims.get("uid", String.class), claims.get("name", String.class)});
        } catch (JwtException | IllegalArgumentException e) {
            return Optional.empty();
        }
    }

    /** Accepte les formats "7d", "12h", "30m", "45s" (comme JWT_EXPIRES_IN côté Node). */
    static Duration parserDuree(String valeur) {
        if (valeur == null || !valeur.matches("\\d+[smhd]")) {
            throw new IllegalStateException("JWT_EXPIRES_IN invalide (exemples : 7d, 12h, 30m) : " + valeur);
        }
        long n = Long.parseLong(valeur.substring(0, valeur.length() - 1));
        return switch (valeur.charAt(valeur.length() - 1)) {
            case 's' -> Duration.ofSeconds(n);
            case 'm' -> Duration.ofMinutes(n);
            case 'h' -> Duration.ofHours(n);
            default -> Duration.ofDays(n);
        };
    }
}
