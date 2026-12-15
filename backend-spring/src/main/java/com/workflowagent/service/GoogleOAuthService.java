package com.workflowagent.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.workflowagent.domain.Credential;
import com.workflowagent.domain.CredentialType;
import com.workflowagent.repo.CredentialRepository;
import com.workflowagent.repo.UserRepository;
import com.workflowagent.security.JwtService;
import com.workflowagent.service.GoogleClient.GoogleException;
import com.workflowagent.web.ApiException;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

/**
 * Connexion d'un compte Google (OAuth 2.0) pour Gmail et Google Sheets.
 * Les jetons sont chiffrés (AES-256-GCM) avant d'être enregistrés, jamais renvoyés au navigateur
 * ni écrits dans les logs, et renouvelés automatiquement grâce au refresh_token.
 */
@Service
public class GoogleOAuthService {

    private static final Logger log = LoggerFactory.getLogger(GoogleOAuthService.class);
    private static final String SCOPES = String.join(" ",
            "https://www.googleapis.com/auth/gmail.readonly",
            "https://www.googleapis.com/auth/spreadsheets",
            "https://www.googleapis.com/auth/userinfo.email");

    private final GoogleClient google;
    private final CredentialService credentials;
    private final CredentialRepository credentialRepo;
    private final UserRepository users;
    private final JwtService jwt;
    private final String clientId;
    private final String clientSecret;
    private final String redirectUri;
    private final String authUrl;

    public GoogleOAuthService(GoogleClient google, CredentialService credentials, CredentialRepository credentialRepo,
                              UserRepository users, JwtService jwt,
                              @Value("${app.google.client-id}") String clientId,
                              @Value("${app.google.client-secret}") String clientSecret,
                              @Value("${app.google.redirect-uri}") String redirectUri,
                              @Value("${app.google.auth-url}") String authUrl) {
        this.google = google;
        this.credentials = credentials;
        this.credentialRepo = credentialRepo;
        this.users = users;
        this.jwt = jwt;
        this.clientId = clientId;
        this.clientSecret = clientSecret;
        this.redirectUri = redirectUri;
        this.authUrl = authUrl;
    }

    /** Vrai si GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET sont renseignés (les valeurs d'exemple « your-... » ne comptent pas). */
    public boolean estConfigure() {
        return valide(clientId) && valide(clientSecret);
    }

    private static boolean valide(String v) {
        return v != null && !v.isBlank() && !v.startsWith("your-");
    }

    /** Adresse de la page de consentement Google (avec un état signé identifiant l'utilisateur). */
    public String urlAutorisation(String userId, String nomCredential) {
        exigerConfiguration();
        String etat = jwt.genererEtatGoogle(userId, nomCredential);
        return authUrl + "?" + parametres(Map.of(
                "client_id", clientId, "redirect_uri", redirectUri, "response_type", "code", "scope", SCOPES,
                "access_type", "offline", "prompt", "consent", "state", etat));
    }

    /**
     * Termine la connexion après le retour de Google : crée ou met à jour le credential de l'utilisateur.
     * @return « oauth_success=1 » ou « oauth_error=<code> » à ajouter à l'adresse de redirection vers l'interface
     */
    public String terminerConnexion(String code, String etat, String erreurGoogle) {
        if (erreurGoogle != null) return "oauth_error=" + URLEncoder.encode(erreurGoogle, StandardCharsets.UTF_8);
        if (code == null || etat == null) return "oauth_error=missing_params";

        Optional<String[]> decode = jwt.verifierEtatGoogle(etat);
        if (decode.isEmpty()) return "oauth_error=invalid_state";
        String userId = decode.get()[0];
        String nom = decode.get()[1];
        if (users.findById(userId).isEmpty()) return "oauth_error=unknown_user";
        if (!estConfigure()) return "oauth_error=not_configured";

        try {
            JsonNode jetons = google.echangerCode(code, clientId, clientSecret, redirectUri);
            JsonNode profil = null;
            try {
                profil = google.infosUtilisateur(jetons.path("access_token").asText());
            } catch (GoogleException e) {
                log.warn("Profil Google indisponible : {}", e.getMessage());
            }
            String email = profil == null ? null : profil.path("email").asText(null);
            String nomFinal = email != null ? "Google — " + email : nom;

            Credential existant = credentialRepo.findFirstByUserIdAndTypeAndName(userId, CredentialType.google_oauth, nomFinal)
                    .orElse(null);
            // Google n'envoie le refresh_token qu'à la première autorisation : on conserve l'ancien s'il manque
            String ancienRefresh = null;
            if (existant != null) {
                try {
                    ancienRefresh = (String) credentials.lireDonnees(existant).get("refresh_token");
                } catch (ApiException ignore) { /* ancien blob illisible : on repart de zéro */ }
            }

            Map<String, Object> donnees = new LinkedHashMap<>();
            donnees.put("access_token", jetons.path("access_token").asText());
            donnees.put("refresh_token", jetons.hasNonNull("refresh_token") ? jetons.get("refresh_token").asText() : ancienRefresh);
            donnees.put("expiry_date", System.currentTimeMillis() + jetons.path("expires_in").asLong(3600) * 1000);
            donnees.put("scope", jetons.path("scope").asText(""));
            donnees.put("google_email", email);

            Credential cible = existant;
            if (cible == null) {
                cible = new Credential();
                cible.setUserId(userId);
                cible.setName(nomFinal);
                cible.setType(CredentialType.google_oauth);
            }
            credentials.ecrireDonnees(cible, donnees);
            return "oauth_success=1";
        } catch (GoogleException e) {
            log.error("Échange du code Google refusé (HTTP {})", e.getStatut());   // jamais le corps : il peut contenir des jetons
            return "oauth_error=token_exchange_failed";
        } catch (RuntimeException e) {
            log.error("Erreur pendant la connexion Google : {}", e.getClass().getSimpleName());
            return "oauth_error=server_error";
        }
    }

    /** Access token valide pour ce credential : renouvelé et ré-enregistré s'il expire dans moins de 2 minutes. */
    public String jetonValide(String userId, String credentialId) {
        Credential c = credentials.trouver(userId, credentialId);
        if (c.getType() != CredentialType.google_oauth) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "NOT_GOOGLE", "Ce credential n'est pas un compte Google");
        }
        Map<String, Object> donnees = new LinkedHashMap<>(credentials.lireDonnees(c));
        long expiration = ((Number) donnees.getOrDefault("expiry_date", 0)).longValue();
        if (System.currentTimeMillis() < expiration - 120_000) return (String) donnees.get("access_token");

        String refresh = (String) donnees.get("refresh_token");
        if (refresh == null) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "GOOGLE_EXPIRED",
                    "Jeton Google expiré et sans refresh_token : reconnectez votre compte Google.");
        }
        exigerConfiguration();
        JsonNode nouveau = appelerGoogle(() -> google.rafraichir(refresh, clientId, clientSecret));
        donnees.put("access_token", nouveau.path("access_token").asText());
        donnees.put("expiry_date", System.currentTimeMillis() + nouveau.path("expires_in").asLong(3600) * 1000);
        credentials.ecrireDonnees(c, donnees);
        return (String) donnees.get("access_token");
    }

    /** Teste Gmail (et Google Sheets si un classeur est indiqué) avec le compte connecté. */
    public Map<String, Object> tester(String userId, String credentialId, String spreadsheetId) {
        Map<String, Object> resultat = new LinkedHashMap<>();
        try {
            String jeton = jetonValide(userId, credentialId);
            JsonNode profil = google.profilGmail(jeton);
            String adresse = profil.path("emailAddress").asText("compte connecté");
            resultat.put("success", true);
            resultat.put("message", "Gmail OK (" + adresse + ")");
            resultat.put("gmail", Map.of("ok", true, "email", adresse));
            if (spreadsheetId != null && !spreadsheetId.isBlank()) {
                JsonNode classeur = google.ongletsClasseur(jeton, spreadsheetId);
                resultat.put("sheets", Map.of("ok", true, "title", classeur.path("properties").path("title").asText("")));
            }
        } catch (GoogleException e) {
            return Map.of("success", false, "message", e.getMessage());
        } catch (ApiException e) {
            if (e.getStatus() == HttpStatus.NOT_FOUND) throw e;
            return Map.of("success", false, "message", e.getMessage());
        }
        return resultat;
    }

    /** Onglets d'un classeur Google Sheets (pour choisir la feuille de destination). */
    public Map<String, Object> onglets(String userId, String credentialId, String spreadsheetId) {
        String jeton = jetonValide(userId, credentialId);
        JsonNode classeur = appelerGoogle(() -> google.ongletsClasseur(jeton, spreadsheetId));
        List<Map<String, Object>> feuilles = new ArrayList<>();
        for (JsonNode s : classeur.path("sheets")) {
            feuilles.add(Map.of("id", s.path("properties").path("sheetId").asLong(),
                    "title", s.path("properties").path("title").asText()));
        }
        return Map.of("title", classeur.path("properties").path("title").asText(""), "sheets", feuilles);
    }

    // ── Outils ─────────────────────────────────────────────────────────────

    private void exigerConfiguration() {
        if (!estConfigure()) {
            throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "GOOGLE_NOT_CONFIGURED",
                    "GOOGLE_CLIENT_ID et GOOGLE_CLIENT_SECRET ne sont pas configurés (voir .env.example)");
        }
    }

    private <T> T appelerGoogle(java.util.function.Supplier<T> appel) {
        try {
            return appel.get();
        } catch (GoogleException e) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "GOOGLE_ERROR", e.getMessage());
        }
    }

    private static String parametres(Map<String, String> p) {
        StringBuilder sb = new StringBuilder();
        p.forEach((k, v) -> {
            if (sb.length() > 0) sb.append('&');
            sb.append(URLEncoder.encode(k, StandardCharsets.UTF_8)).append('=').append(URLEncoder.encode(v, StandardCharsets.UTF_8));
        });
        return sb.toString();
    }
}
