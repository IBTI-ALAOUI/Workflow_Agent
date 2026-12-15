package com.workflowagent.web;

import com.workflowagent.security.AuthUser;
import com.workflowagent.service.GoogleOAuthService;
import java.net.URI;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Connexion d'un compte Google (Gmail + Sheets).
 *   GET  /api/oauth/google/authorize  redirige vers Google (jeton JWT en en-tête ou en ?token=)
 *   GET  /api/oauth/google/callback   retour de Google : enregistre les jetons chiffrés, redirige vers l'interface
 *   GET  /api/oauth/google/sheets     liste les onglets d'un classeur
 *   POST /api/oauth/google/test       teste Gmail (et Sheets)
 */
@RestController
@RequestMapping("/api/oauth/google")
public class OAuthController {

    private final GoogleOAuthService oauth;
    private final String frontendUrl;

    public OAuthController(GoogleOAuthService oauth, @Value("${app.frontend-url}") String frontendUrl) {
        this.oauth = oauth;
        this.frontendUrl = frontendUrl;
    }

    @GetMapping("/authorize")
    ResponseEntity<Void> autoriser(@AuthenticationPrincipal AuthUser user,
                                   @RequestParam(defaultValue = "Google OAuth") String name) {
        // Navigation du navigateur : en cas de problème, on revient à l'interface avec un message plutôt qu'un JSON brut
        if (!oauth.estConfigure()) return redirection("/credentials?oauth_error=not_configured");
        return ResponseEntity.status(302).header(HttpHeaders.LOCATION, oauth.urlAutorisation(user.id(), name)).build();
    }

    /** Route publique (appelée par Google) : l'utilisateur est identifié par l'état signé, pas par un jeton. */
    @GetMapping("/callback")
    ResponseEntity<Void> retour(@RequestParam(required = false) String code, @RequestParam(required = false) String state,
                                @RequestParam(required = false) String error) {
        return redirection("/credentials?" + oauth.terminerConnexion(code, state, error));
    }

    @GetMapping("/sheets")
    Map<String, Object> onglets(@AuthenticationPrincipal AuthUser user,
                                @RequestParam(name = "credential_id") String credentialId,
                                @RequestParam(name = "spreadsheet_id") String spreadsheetId) {
        return oauth.onglets(user.id(), credentialId, spreadsheetId);
    }

    public record TestRequest(String credentialId, String spreadsheetId) {
    }

    @PostMapping("/test")
    Map<String, Object> tester(@AuthenticationPrincipal AuthUser user, @RequestBody TestRequest body) {
        if (body.credentialId() == null || body.credentialId().isBlank()) throw ApiException.validation("credential_id requis");
        return oauth.tester(user.id(), body.credentialId(), body.spreadsheetId());
    }

    private ResponseEntity<Void> redirection(String chemin) {
        return ResponseEntity.status(302).location(URI.create(frontendUrl + chemin)).build();
    }
}
