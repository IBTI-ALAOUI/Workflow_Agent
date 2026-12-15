package com.workflowagent.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.stream.Collectors;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/** Appels HTTP vers les API Google (OAuth, Gmail, Sheets). Les adresses sont configurables pour les tests. */
@Component
public class GoogleClient {

    /** Erreur renvoyée par Google, avec un message en français sans aucun jeton. */
    public static class GoogleException extends RuntimeException {
        private final int statut;

        public GoogleException(int statut, String message) {
            super(message);
            this.statut = statut;
        }

        public int getStatut() { return statut; }
    }

    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
    private final ObjectMapper json;
    private final String tokenUrl;
    private final String userinfoUrl;
    private final String gmailUrl;
    private final String sheetsUrl;

    public GoogleClient(ObjectMapper json,
                        @Value("${app.google.token-url}") String tokenUrl,
                        @Value("${app.google.userinfo-url}") String userinfoUrl,
                        @Value("${app.google.gmail-url}") String gmailUrl,
                        @Value("${app.google.sheets-url}") String sheetsUrl) {
        this.json = json;
        this.tokenUrl = tokenUrl;
        this.userinfoUrl = userinfoUrl;
        this.gmailUrl = gmailUrl;
        this.sheetsUrl = sheetsUrl;
    }

    /** Échange le code d'autorisation contre les jetons (access_token, refresh_token, expires_in, scope). */
    public JsonNode echangerCode(String code, String clientId, String clientSecret, String redirectUri) {
        return postFormulaire(tokenUrl, Map.of("code", code, "client_id", clientId, "client_secret", clientSecret,
                "redirect_uri", redirectUri, "grant_type", "authorization_code"), "OAuth Google");
    }

    /** Obtient un nouvel access_token à partir du refresh_token. */
    public JsonNode rafraichir(String refreshToken, String clientId, String clientSecret) {
        return postFormulaire(tokenUrl, Map.of("grant_type", "refresh_token", "refresh_token", refreshToken,
                "client_id", clientId, "client_secret", clientSecret), "OAuth Google (renouvellement)");
    }

    public JsonNode infosUtilisateur(String accessToken) {
        return get(userinfoUrl, accessToken, "Profil Google");
    }

    public JsonNode profilGmail(String accessToken) {
        return get(gmailUrl + "/users/me/profile", accessToken, "Gmail");
    }

    public JsonNode ongletsClasseur(String accessToken, String spreadsheetId) {
        return get(sheetsUrl + "/spreadsheets/" + URLEncoder.encode(spreadsheetId, StandardCharsets.UTF_8)
                + "?fields=sheets.properties,properties.title", accessToken, "Google Sheets");
    }

    // ── HTTP ───────────────────────────────────────────────────────────────

    private JsonNode get(String url, String accessToken, String service) {
        return envoyer(HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(15))
                .header("Authorization", "Bearer " + accessToken).GET().build(), service);
    }

    private JsonNode postFormulaire(String url, Map<String, String> champs, String service) {
        Map<String, String> ordonnes = new LinkedHashMap<>(champs);
        String corps = ordonnes.entrySet().stream()
                .map(e -> URLEncoder.encode(e.getKey(), StandardCharsets.UTF_8) + "="
                        + URLEncoder.encode(e.getValue(), StandardCharsets.UTF_8))
                .collect(Collectors.joining("&"));
        return envoyer(HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(15))
                .header("Content-Type", "application/x-www-form-urlencoded")
                .POST(HttpRequest.BodyPublishers.ofString(corps)).build(), service);
    }

    private JsonNode envoyer(HttpRequest requete, String service) {
        try {
            HttpResponse<String> reponse = http.send(requete, HttpResponse.BodyHandlers.ofString());
            if (reponse.statusCode() >= 400) throw erreur(service, reponse.statusCode());
            return json.readTree(reponse.body());
        } catch (IOException e) {
            throw new GoogleException(503, service + " : service injoignable, réessayez plus tard.");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new GoogleException(503, service + " : requête interrompue.");
        }
    }

    /** Message d'erreur lisible. Le corps de la réponse n'est volontairement pas repris (il peut contenir des jetons). */
    static GoogleException erreur(String service, int statut) {
        String message = switch (statut) {
            case 400, 401 -> service + " : autorisation refusée ou expirée. Reconnectez le compte Google.";
            case 403 -> service + " : accès refusé (API non activée, droits insuffisants ou quota).";
            case 404 -> service + " : ressource introuvable (identifiant incorrect ?).";
            case 429 -> service + " : quota dépassé, réessayez plus tard.";
            default -> service + " : erreur " + statut + " côté Google.";
        };
        return new GoogleException(statut, message);
    }
}
