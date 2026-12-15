package com.workflowagent;

import com.workflowagent.domain.Agent;
import com.workflowagent.domain.AgentType;
import com.workflowagent.domain.Log;
import com.workflowagent.domain.LogLevel;
import com.workflowagent.domain.Run;
import com.workflowagent.domain.RunStatus;
import com.workflowagent.domain.RunStep;
import com.workflowagent.domain.StepStatus;
import com.workflowagent.domain.Trigger;
import com.workflowagent.domain.TriggerType;
import com.workflowagent.domain.User;
import com.workflowagent.domain.Workflow;
import com.workflowagent.domain.WorkflowStatus;
import com.workflowagent.repo.AgentRepository;
import com.workflowagent.repo.LogRepository;
import com.workflowagent.repo.RunRepository;
import com.workflowagent.repo.RunStepRepository;
import com.workflowagent.repo.TriggerRepository;
import com.workflowagent.repo.UserRepository;
import com.workflowagent.repo.WorkflowRepository;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.context.annotation.Profile;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;

/**
 * Jeu de données de démonstration pour voir la page de monitoring sans PostgreSQL ni moteur.
 * Actif uniquement avec le profil « demo » (classpath de test) :
 * <pre>./mvnw spring-boot:run -Dspring-boot.run.useTestClasspath=true -Dspring-boot.run.profiles=test,demo</pre>
 * Compte : demo@test.fr / motdepasse123 (valeurs de démonstration).
 */
@Component
@Profile("demo")
public class DemoDataSeeder implements ApplicationRunner {

    private final UserRepository users;
    private final WorkflowRepository workflows;
    private final TriggerRepository triggers;
    private final AgentRepository agents;
    private final RunRepository runs;
    private final RunStepRepository steps;
    private final LogRepository logs;
    private final PasswordEncoder encoder;

    public DemoDataSeeder(UserRepository users, WorkflowRepository workflows, TriggerRepository triggers,
                          AgentRepository agents, RunRepository runs, RunStepRepository steps,
                          LogRepository logs, PasswordEncoder encoder) {
        this.users = users;
        this.workflows = workflows;
        this.triggers = triggers;
        this.agents = agents;
        this.runs = runs;
        this.steps = steps;
        this.logs = logs;
        this.encoder = encoder;
    }

    @Override
    public void run(ApplicationArguments args) {
        User u = new User();
        u.setEmail("demo@test.fr");
        u.setPasswordHash(encoder.encode("motdepasse123"));
        users.save(u);

        Workflow w = new Workflow();
        w.setUserId(u.getId());
        w.setName("Formulaire de contact → résumé IA");
        w.setStatus(WorkflowStatus.active);
        w.setLastRunAt(Instant.now().minus(Duration.ofMinutes(2)));
        workflows.save(w);

        Trigger t = new Trigger();
        t.setWorkflowId(w.getId());
        t.setName("Formulaire contact");
        t.setType(TriggerType.webhook);
        triggers.save(t);

        Agent ia = agent(w, "Résumé IA", AgentType.llm);
        Agent envoi = agent(w, "Envoi email", AgentType.send_email);

        // 14 exécutions sur 6 jours : surtout des succès, quelques échecs
        for (int i = 0; i < 14; i++) {
            boolean echec = i % 5 == 4;
            Instant date = Instant.now().minus(Duration.ofHours(10L * i + 1));
            Run r = run(w, t, echec ? RunStatus.failed : RunStatus.success, 1200 + 350 * (i % 4), date);
            step(r, ia, StepStatus.success, 900, null, date);
            if (echec) step(r, envoi, StepStatus.failed, 300, "SMTP : connexion refusée (smtp.exemple.fr:587)", date);
            else step(r, envoi, StepStatus.success, 250, null, date);
        }
        run(w, t, RunStatus.running, null, Instant.now().minus(Duration.ofSeconds(20)));

        log(w, LogLevel.info, "Début d'exécution", 90);
        log(w, LogLevel.info, "Début agent « Résumé IA »", 89);
        log(w, LogLevel.warn, "Tentative 1/3 échouée pour « Envoi email » : timeout", 60);
        log(w, LogLevel.error, "Agent « Envoi email » échoué : SMTP : connexion refusée", 30);

        // Deuxième workflow, en pause, pour la page d'accueil
        Workflow p = new Workflow();
        p.setUserId(u.getId());
        p.setName("Gmail → Google Sheets");
        p.setStatus(WorkflowStatus.paused);
        workflows.save(p);
    }

    private Agent agent(Workflow w, String nom, AgentType type) {
        Agent a = new Agent();
        a.setWorkflowId(w.getId());
        a.setName(nom);
        a.setType(type);
        return agents.save(a);
    }

    private Run run(Workflow w, Trigger t, RunStatus statut, Integer duree, Instant date) {
        Run r = new Run();
        r.setWorkflowId(w.getId());
        r.setTriggerId(t.getId());
        r.setStatus(statut);
        r.setDurationMs(duree);
        r.setTriggerPayload(Map.of("nom", "Alice", "message", "Bonjour, je souhaite un devis."));
        r.setStartedAt(date);
        r.setCreatedAt(date);
        return runs.save(r);
    }

    private void step(Run r, Agent a, StepStatus statut, int duree, String erreur, Instant date) {
        RunStep s = new RunStep();
        s.setRunId(r.getId());
        s.setAgentId(a.getId());
        s.setStatus(statut);
        s.setDurationMs(duree);
        s.setErrorMessage(erreur);
        s.setInput(Map.of("text", "Bonjour, je souhaite un devis."));
        if (statut == StepStatus.success) {
            // Sortie « agent IA » : un sujet, un score et un résumé (pour tester tableau, carte et graphique)
            s.setOutput(Map.of("sujet", "Demande n°" + (date.getEpochSecond() % 97), "score", (int) (date.getEpochSecond() % 7) + 3,
                    "text", "Demande de devis de la part d'Alice."));
        }
        s.setCreatedAt(date);
        steps.save(s);
    }

    private void log(Workflow w, LogLevel niveau, String message, long secondes) {
        Log l = new Log();
        l.setWorkflowId(w.getId());
        l.setLevel(niveau);
        l.setMessage(message);
        l.setCreatedAt(Instant.now().minus(Duration.ofSeconds(secondes)));
        logs.save(l);
    }
}
