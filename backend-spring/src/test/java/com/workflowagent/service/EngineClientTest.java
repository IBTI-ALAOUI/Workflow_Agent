package com.workflowagent.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import com.workflowagent.service.EngineClient.HookResult;
import com.workflowagent.web.ApiException;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;

/** Vérifie le dialogue HTTP réel avec le moteur, simulé par un petit serveur local. */
class EngineClientTest {

    private HttpServer faux;
    private int statut;
    private String reponse;
    private final AtomicReference<String> cleRecue = new AtomicReference<>();
    private final AtomicReference<String> corpsRecu = new AtomicReference<>();
    private final AtomicReference<String> cheminRecu = new AtomicReference<>();

    @BeforeEach
    void demarrer() throws IOException {
        faux = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        faux.createContext("/", ex -> {
            cleRecue.set(ex.getRequestHeaders().getFirst("X-Internal-Key"));
            corpsRecu.set(new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            cheminRecu.set(ex.getRequestURI().getPath());
            byte[] octets = reponse.getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().add("Content-Type", "application/json");
            ex.sendResponseHeaders(statut, octets.length);
            ex.getResponseBody().write(octets);
            ex.close();
        });
        faux.start();
    }

    @AfterEach
    void arreter() {
        faux.stop(0);
    }

    private EngineClient client(String cle) {
        return new EngineClient(new ObjectMapper(), "http://127.0.0.1:" + faux.getAddress().getPort(), cle, 5);
    }

    private ApiException refus(int code) {
        statut = code;
        reponse = "{}";
        return assertThrows(ApiException.class, () -> client("cle").envoyerFormulaire("t1", Map.of(), null));
    }

    @Test
    void accepteEnvoieLaCleInterneEtLeCorpsAttendu() {
        statut = 202;
        reponse = "{\"accepted\":true,\"run_id\":\"run-9\"}";

        HookResult r = client("cle-secrete").envoyerFormulaire("t1", Map.of("nom", "Alice"), "form_k1");

        assertTrue(r.accepted());
        assertEquals("run-9", r.runId());
        assertEquals("cle-secrete", cleRecue.get());
        assertEquals("/internal/hooks/t1", cheminRecu.get());
        assertTrue(corpsRecu.get().contains("\"payload\":{\"nom\":\"Alice\"}"));
        assertTrue(corpsRecu.get().contains("\"external_id\":\"form_k1\""));
    }

    @Test
    void doublonRetourneNonAccepte() {
        statut = 200;
        reponse = "{\"accepted\":false,\"reason\":\"duplicate\"}";

        HookResult r = client("cle").envoyerFormulaire("t1", Map.of(), null);

        assertFalse(r.accepted());
        assertEquals("duplicate", r.reason());
        assertNull(r.runId());
    }

    @Test
    void codesDErreurDuMoteurSontTraduits() {
        assertEquals(HttpStatus.CONFLICT, refus(409).getStatus());
        assertEquals(HttpStatus.TOO_MANY_REQUESTS, refus(429).getStatus());
        assertEquals(HttpStatus.NOT_FOUND, refus(404).getStatus());
        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, refus(500).getStatus());
    }

    @Test
    void moteurInjoignableDonne503() {
        faux.stop(0);
        ApiException e = assertThrows(ApiException.class, () -> client("cle").envoyerFormulaire("t1", Map.of(), null));
        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, e.getStatus());
        assertEquals("ENGINE_UNAVAILABLE", e.getCode());
    }

    @Test
    void sansCleInterneLEnvoiEstRefuseEtLeRechargementIgnore() {
        ApiException e = assertThrows(ApiException.class, () -> client("").envoyerFormulaire("t1", Map.of(), null));
        assertEquals("ENGINE_NOT_CONFIGURED", e.getCode());
        client("").recharger("w1");   // ne lève rien et n'appelle pas le moteur
        assertNull(cheminRecu.get());
    }

    @Test
    void rechargementAppelleLaBonneRouteEtNeLeveJamaisDErreur() {
        statut = 200;
        reponse = "{\"ok\":true}";
        client("cle").recharger("w1");
        assertEquals("/internal/workflows/w1/reload", cheminRecu.get());

        faux.stop(0);
        client("cle").recharger("w1");   // moteur arrêté : simplement journalisé
    }
}
