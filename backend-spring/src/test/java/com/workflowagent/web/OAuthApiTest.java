package com.workflowagent.web;

import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.is;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import com.workflowagent.domain.Credential;
import com.workflowagent.repo.CredentialRepository;
import com.workflowagent.service.CryptoService;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;

/** Connexion Google (OAuth 2.0) testée contre un faux serveur Google local : aucun appel réseau réel. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class OAuthApiTest {

    // ── Faux serveur Google ────────────────────────────────────────────────

    static final HttpServer GOOGLE;
    static final AtomicInteger renouvellements = new AtomicInteger();
    static final List<String> appelsGmail = new CopyOnWriteArrayList<>();
    static volatile boolean envoyerRefreshToken = true;

    static {
        try {
            GOOGLE = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
        GOOGLE.createContext("/token", ex -> {
            String corps = new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
            Map<String, String> champs = formulaire(corps);
            if ("refresh_token".equals(champs.get("grant_type"))) {
                renouvellements.incrementAndGet();
                repondre(ex, 200, "{\"access_token\":\"ya29.renouvele\",\"expires_in\":3600}");
            } else if ("bon-code".equals(champs.get("code"))) {
                String refresh = envoyerRefreshToken ? ",\"refresh_token\":\"1//refresh-google\"" : "";
                repondre(ex, 200, "{\"access_token\":\"ya29.acces\",\"expires_in\":3600,\"scope\":\"gmail sheets\"" + refresh + "}");
            } else {
                repondre(ex, 400, "{\"error\":\"invalid_grant\",\"detail\":\"ya29.ne-doit-jamais-fuiter\"}");
            }
        });
        GOOGLE.createContext("/userinfo", ex -> repondre(ex, 200, "{\"email\":\"alice@gmail.test\"}"));
        GOOGLE.createContext("/gmail/users/me/profile", ex -> {
            appelsGmail.add(ex.getRequestHeaders().getFirst("Authorization"));
            repondre(ex, 200, "{\"emailAddress\":\"alice@gmail.test\",\"historyId\":\"42\"}");
        });
        GOOGLE.createContext("/sheets/spreadsheets/", ex -> {
            if (ex.getRequestURI().getPath().endsWith("/inconnu")) repondre(ex, 404, "{}");
            else repondre(ex, 200, "{\"properties\":{\"title\":\"Mes emails\"},\"sheets\":[{\"properties\":{\"sheetId\":0,\"title\":\"Feuille 1\"}},{\"properties\":{\"sheetId\":7,\"title\":\"Archive\"}}]}");
        });
        GOOGLE.start();
    }

    static void repondre(HttpExchange ex, int statut, String corps) throws IOException {
        byte[] octets = corps.getBytes(StandardCharsets.UTF_8);
        ex.getResponseHeaders().add("Content-Type", "application/json");
        ex.sendResponseHeaders(statut, octets.length);
        ex.getResponseBody().write(octets);
        ex.close();
    }

    static Map<String, String> formulaire(String corps) {
        java.util.HashMap<String, String> m = new java.util.HashMap<>();
        for (String paire : corps.split("&")) {
            String[] kv = paire.split("=", 2);
            m.put(URLDecoder.decode(kv[0], StandardCharsets.UTF_8), kv.length > 1 ? URLDecoder.decode(kv[1], StandardCharsets.UTF_8) : "");
        }
        return m;
    }

    @DynamicPropertySource
    static void proprietes(DynamicPropertyRegistry r) {
        String base = "http://127.0.0.1:" + GOOGLE.getAddress().getPort();
        r.add("app.google.client-id", () -> "client-de-test.apps.googleusercontent.com");
        r.add("app.google.client-secret", () -> "secret-de-test");
        r.add("app.google.redirect-uri", () -> "http://localhost:3001/api/oauth/google/callback");
        r.add("app.google.auth-url", () -> base + "/auth");
        r.add("app.google.token-url", () -> base + "/token");
        r.add("app.google.userinfo-url", () -> base + "/userinfo");
        r.add("app.google.gmail-url", () -> base + "/gmail");
        r.add("app.google.sheets-url", () -> base + "/sheets");
    }

    // ── Tests ──────────────────────────────────────────────────────────────

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired CredentialRepository repo;
    @Autowired CryptoService crypto;

    private String token;
    private String userId;

    @BeforeEach
    void preparer() throws Exception {
        envoyerRefreshToken = true;
        renouvellements.set(0);
        appelsGmail.clear();
        JsonNode r = json.readTree(mvc.perform(post("/api/auth/register").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + UUID.randomUUID() + "@test.fr\",\"password\":\"motdepasse123\"}"))
                .andReturn().getResponse().getContentAsString());
        token = r.get("token").asText();
        userId = r.get("user").get("id").asText();
    }

    /** Appelle /authorize et retourne le paramètre « state » de l'adresse Google. */
    private String etatDeAutorisation(String nom) throws Exception {
        String location = mvc.perform(get("/api/oauth/google/authorize").param("name", nom).header("Authorization", "Bearer " + token))
                .andExpect(status().isFound()).andReturn().getResponse().getHeader("Location");
        return formulaire(URI.create(location).getRawQuery()).get("state");
    }

    private String retour(String code, String etat) throws Exception {
        return mvc.perform(get("/api/oauth/google/callback").param("code", code).param("state", etat))
                .andExpect(status().isFound()).andReturn().getResponse().getHeader("Location");
    }

    private Credential credentialGoogle() {
        return repo.findByUserIdOrderByNameAsc(userId).get(0);
    }

    @Test
    void lAutorisationRedirigeVersGoogleAvecLesBonsParametres() throws Exception {
        String location = mvc.perform(get("/api/oauth/google/authorize").header("Authorization", "Bearer " + token))
                .andExpect(status().isFound()).andReturn().getResponse().getHeader("Location");
        Map<String, String> p = formulaire(URI.create(location).getRawQuery());

        assertTrue(location.startsWith("http://127.0.0.1:" + GOOGLE.getAddress().getPort() + "/auth?"));
        assertEquals("client-de-test.apps.googleusercontent.com", p.get("client_id"));
        assertEquals("code", p.get("response_type"));
        assertEquals("offline", p.get("access_type"));      // pour obtenir un refresh_token
        assertEquals("consent", p.get("prompt"));
        assertTrue(p.get("scope").contains("gmail.readonly") && p.get("scope").contains("spreadsheets"));
        assertNotNull(p.get("state"));
        assertFalse(location.contains("secret-de-test"), "le secret client ne doit jamais apparaître dans l'adresse");
    }

    @Test
    void lAutorisationAccepteLeJetonEnParametrePourLaNavigation() throws Exception {
        mvc.perform(get("/api/oauth/google/authorize").param("token", token)).andExpect(status().isFound());
        mvc.perform(get("/api/oauth/google/authorize")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/oauth/google/authorize").param("token", "invalide")).andExpect(status().isUnauthorized());
    }

    @Test
    void connexionCompleteEnregistreLesJetonsChiffres() throws Exception {
        String etat = etatDeAutorisation("Google — Gmail");

        String location = retour("bon-code", etat);

        assertEquals("http://localhost:5173/credentials?oauth_success=1", location);
        Credential c = credentialGoogle();
        assertEquals("Google — alice@gmail.test", c.getName());
        assertEquals("google_oauth", c.getType().name());
        assertFalse(c.getEncryptedData().contains("ya29"), "jetons chiffrés en base");

        JsonNode jetons = json.readTree(crypto.dechiffrer(c.getEncryptedData()));
        assertEquals("ya29.acces", jetons.get("access_token").asText());
        assertEquals("1//refresh-google", jetons.get("refresh_token").asText());
        assertEquals("alice@gmail.test", jetons.get("google_email").asText());
        assertTrue(jetons.get("expiry_date").asLong() > System.currentTimeMillis());
    }

    @Test
    void uneReconnexionConserveLeRefreshTokenQueGoogleNeRenvoiePas() throws Exception {
        retour("bon-code", etatDeAutorisation("Google"));
        envoyerRefreshToken = false;

        retour("bon-code", etatDeAutorisation("Google"));

        assertEquals(1, repo.findByUserIdOrderByNameAsc(userId).size(), "le compte est mis à jour, pas dupliqué");
        assertEquals("1//refresh-google", json.readTree(crypto.dechiffrer(credentialGoogle().getEncryptedData())).get("refresh_token").asText());
    }

    @Test
    void refuseUnEtatFabriqueOuUnJetonDeSessionUtiliseCommeEtat() throws Exception {
        // État « à la Node » : simple texte encodé, que n'importe qui pourrait fabriquer pour viser un autre utilisateur
        String falsifie = Base64.getUrlEncoder().withoutPadding().encodeToString((userId + ":Pirate").getBytes(StandardCharsets.UTF_8));
        assertEquals("http://localhost:5173/credentials?oauth_error=invalid_state", retour("bon-code", falsifie));
        // Le jeton de connexion n'est pas un état valide
        assertEquals("http://localhost:5173/credentials?oauth_error=invalid_state", retour("bon-code", token));
        assertEquals(0, repo.findByUserIdOrderByNameAsc(userId).size());
    }

    @Test
    void gereLesRefusDeGoogleEtLesParametresManquants() throws Exception {
        String location = mvc.perform(get("/api/oauth/google/callback").param("error", "access_denied"))
                .andExpect(status().isFound()).andReturn().getResponse().getHeader("Location");
        assertEquals("http://localhost:5173/credentials?oauth_error=access_denied", location);

        assertEquals("http://localhost:5173/credentials?oauth_error=missing_params",
                mvc.perform(get("/api/oauth/google/callback")).andReturn().getResponse().getHeader("Location"));

        // Code refusé par Google : message générique, aucun détail de la réponse (qui pourrait contenir un jeton)
        String refuse = retour("code-invalide", etatDeAutorisation("Google"));
        assertEquals("http://localhost:5173/credentials?oauth_error=token_exchange_failed", refuse);
        assertFalse(refuse.contains("ya29"));
    }

    @Test
    void statutDuCompteGoogle() throws Exception {
        retour("bon-code", etatDeAutorisation("Google"));
        String id = credentialGoogle().getId();

        mvc.perform(get("/api/credentials/" + id + "/google-status").header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.google_email", is("alice@gmail.test")))
                .andExpect(jsonPath("$.has_refresh_token", is(true)))
                .andExpect(jsonPath("$.is_expired", is(false)));
    }

    @Test
    void testerGmailEtSheetsAvecLeCompteConnecte() throws Exception {
        retour("bon-code", etatDeAutorisation("Google"));
        String id = credentialGoogle().getId();

        mvc.perform(post("/api/oauth/google/test").header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"credential_id\":\"" + id + "\",\"spreadsheet_id\":\"classeur-1\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success", is(true)))
                .andExpect(jsonPath("$.message", containsString("alice@gmail.test")))
                .andExpect(jsonPath("$.sheets.title", is("Mes emails")));
        assertEquals("Bearer ya29.acces", appelsGmail.get(0));

        // Classeur introuvable : échec expliqué, sans erreur serveur
        mvc.perform(post("/api/oauth/google/test").header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"credential_id\":\"" + id + "\",\"spreadsheet_id\":\"inconnu\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success", is(false)))
                .andExpect(jsonPath("$.message", containsString("introuvable")));
    }

    @Test
    void listeLesOngletsDUnClasseur() throws Exception {
        retour("bon-code", etatDeAutorisation("Google"));
        mvc.perform(get("/api/oauth/google/sheets").param("credential_id", credentialGoogle().getId())
                        .param("spreadsheet_id", "classeur-1").header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.title", is("Mes emails")))
                .andExpect(jsonPath("$.sheets[1].title", is("Archive")))
                .andExpect(jsonPath("$.sheets[1].id", is(7)));
    }

    @Test
    void renouvelleAutomatiquementUnJetonExpireEtLeReenregistre() throws Exception {
        retour("bon-code", etatDeAutorisation("Google"));
        Credential c = credentialGoogle();
        // Simule un jeton expiré
        Map<String, Object> donnees = json.readValue(crypto.dechiffrer(c.getEncryptedData()), new com.fasterxml.jackson.core.type.TypeReference<>() { });
        donnees.put("expiry_date", System.currentTimeMillis() - 1000);
        c.setEncryptedData(crypto.chiffrer(json.writeValueAsString(donnees)));
        repo.save(c);

        mvc.perform(post("/api/oauth/google/test").header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"credential_id\":\"" + c.getId() + "\"}"))
                .andExpect(jsonPath("$.success", is(true)));

        assertEquals(1, renouvellements.get());
        assertEquals("Bearer ya29.renouvele", appelsGmail.get(0));
        JsonNode apres = json.readTree(crypto.dechiffrer(repo.findById(c.getId()).orElseThrow().getEncryptedData()));
        assertEquals("ya29.renouvele", apres.get("access_token").asText());
        assertEquals("1//refresh-google", apres.get("refresh_token").asText());   // conservé
    }

    @Test
    void unAutreUtilisateurNePeutPasUtiliserCeCompte() throws Exception {
        retour("bon-code", etatDeAutorisation("Google"));
        String id = credentialGoogle().getId();
        String autre = json.readTree(mvc.perform(post("/api/auth/register").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + UUID.randomUUID() + "@test.fr\",\"password\":\"motdepasse123\"}"))
                .andReturn().getResponse().getContentAsString()).get("token").asText();

        mvc.perform(post("/api/oauth/google/test").header("Authorization", "Bearer " + autre)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"credential_id\":\"" + id + "\"}"))
                .andExpect(status().isNotFound());
        mvc.perform(get("/api/credentials/" + id + "/google-status").header("Authorization", "Bearer " + autre))
                .andExpect(status().isNotFound());
    }
}
