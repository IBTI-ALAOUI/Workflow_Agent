package com.workflowagent.service;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.annotation.PreDestroy;
import java.io.IOException;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArraySet;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

/**
 * Diffusion temps réel (Server-Sent Events) : un flux par workflow.
 * Le moteur pousse les événements (log, run_update, step_update) via /api/internal/sse/broadcast.
 */
@Service
public class SseHub {

    private static final Logger log = LoggerFactory.getLogger(SseHub.class);
    private static final long INTERVALLE_HEARTBEAT_S = 25;

    private final Map<String, Set<SseEmitter>> abonnes = new ConcurrentHashMap<>();
    private final ScheduledExecutorService heartbeat = Executors.newSingleThreadScheduledExecutor(r -> {
        Thread t = new Thread(r, "sse-heartbeat");
        t.setDaemon(true);
        return t;
    });

    public SseHub() {
        // Un commentaire périodique garde la connexion ouverte à travers les proxys
        heartbeat.scheduleAtFixedRate(this::battement, INTERVALLE_HEARTBEAT_S, INTERVALLE_HEARTBEAT_S, TimeUnit.SECONDS);
    }

    /** Abonne un client au flux d'un workflow. Pas de timeout : la connexion vit tant que le client reste. */
    public SseEmitter abonner(String workflowId) {
        SseEmitter emitter = new SseEmitter(0L);
        Set<SseEmitter> groupe = abonnes.computeIfAbsent(workflowId, k -> new CopyOnWriteArraySet<>());
        groupe.add(emitter);
        Runnable retirer = () -> groupe.remove(emitter);
        emitter.onCompletion(retirer);
        emitter.onTimeout(retirer);
        emitter.onError(e -> retirer.run());
        try {
            emitter.send(SseEmitter.event().comment("heartbeat"));   // ouvre le flux immédiatement
        } catch (IOException e) {
            retirer.run();
        }
        return emitter;
    }

    /** Envoie un événement à tous les clients d'un workflow ; les connexions mortes sont retirées. */
    public void diffuser(String workflowId, String type, JsonNode data) {
        Set<SseEmitter> groupe = abonnes.get(workflowId);
        if (groupe == null) return;
        for (SseEmitter emitter : groupe) {
            try {
                emitter.send(SseEmitter.event().name(type).data(data));
            } catch (IOException | IllegalStateException e) {
                groupe.remove(emitter);
            }
        }
    }

    public int nombreAbonnes(String workflowId) {
        Set<SseEmitter> groupe = abonnes.get(workflowId);
        return groupe == null ? 0 : groupe.size();
    }

    private void battement() {
        abonnes.forEach((workflowId, groupe) -> {
            for (SseEmitter emitter : groupe) {
                try {
                    emitter.send(SseEmitter.event().comment("heartbeat"));
                } catch (IOException | IllegalStateException e) {
                    groupe.remove(emitter);
                }
            }
        });
    }

    @PreDestroy
    void arreter() {
        heartbeat.shutdownNow();
        log.debug("Diffusion SSE arrêtée");
    }
}
