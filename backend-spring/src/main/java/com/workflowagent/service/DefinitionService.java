package com.workflowagent.service;

import com.workflowagent.domain.Agent;
import com.workflowagent.domain.AgentType;
import com.workflowagent.domain.Edge;
import com.workflowagent.domain.SourceType;
import com.workflowagent.domain.Trigger;
import com.workflowagent.domain.TriggerType;
import com.workflowagent.domain.Workflow;
import com.workflowagent.domain.WorkflowStatus;
import com.workflowagent.dto.DefinitionDtos.StepDef;
import com.workflowagent.dto.DefinitionDtos.TriggerDef;
import com.workflowagent.dto.DefinitionDtos.WorkflowDefinition;
import com.workflowagent.repo.AgentRepository;
import com.workflowagent.repo.EdgeRepository;
import com.workflowagent.repo.TriggerRepository;
import com.workflowagent.repo.WorkflowRepository;
import com.workflowagent.service.GraphValidator.Lien;
import com.workflowagent.web.ApiException;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.PriorityQueue;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Vue JSON { id, nom, actif, trigger, steps[] } d'un workflow.
 * Lecture : assemble Trigger + Agent + Edge. Écriture : remplace le graphe en une transaction.
 */
@Service
public class DefinitionService {

    private static final String REF_TRIGGER = "trigger";

    /** Composants du registre React qui savent afficher la sortie d'un agent. */
    private static final List<String> COMPOSANTS_SORTIE = List.of("table", "card", "chart");

    private final WorkflowService workflowService;
    private final WorkflowRepository workflows;
    private final TriggerRepository triggers;
    private final AgentRepository agents;
    private final EdgeRepository edges;

    public DefinitionService(WorkflowService workflowService, WorkflowRepository workflows,
                             TriggerRepository triggers, AgentRepository agents, EdgeRepository edges) {
        this.workflowService = workflowService;
        this.workflows = workflows;
        this.triggers = triggers;
        this.agents = agents;
        this.edges = edges;
    }

    @Transactional(readOnly = true)
    public WorkflowDefinition lire(String userId, String workflowId) {
        return construire(workflowService.trouver(userId, workflowId));
    }

    @Transactional
    public WorkflowDefinition remplacer(String userId, String workflowId, WorkflowDefinition def) {
        Workflow wf = workflowService.trouver(userId, workflowId);
        List<StepDef> steps = def.steps() == null ? List.of() : def.steps();
        boolean actif = Boolean.TRUE.equals(def.actif());

        // ── 1. Validation complète avant toute écriture ─────────────────────
        TriggerType typeTrigger = def.trigger() == null ? null
                : parserEnum(TriggerType.class, def.trigger().type(), "trigger.type");
        List<AgentType> typesSteps = new ArrayList<>();
        for (int i = 0; i < steps.size(); i++) {
            typesSteps.add(parserEnum(AgentType.class, steps.get(i).type(), "steps[" + i + "].type"));
            validerComposant(steps.get(i).outputComponent(), "steps[" + i + "].output_component");
        }
        if (actif && def.trigger() == null) {
            throw ApiException.validation("Un workflow actif doit avoir un trigger");
        }

        List<Trigger> triggersExistants = triggers.findByWorkflowId(workflowId);
        List<Agent> agentsExistants = agents.findByWorkflowId(workflowId);
        Map<String, Trigger> triggerParId = triggersExistants.stream()
                .collect(Collectors.toMap(Trigger::getId, t -> t));
        Map<String, Agent> agentParId = agentsExistants.stream()
                .collect(Collectors.toMap(Agent::getId, a -> a));

        // Id réel du trigger : celui d'un trigger existant, sinon un nouvel UUID
        String triggerIdReel = null;
        if (def.trigger() != null) {
            String fourni = def.trigger().id();
            triggerIdReel = fourni != null && triggerParId.containsKey(fourni) ? fourni : UUID.randomUUID().toString();
        }

        // Id réel de chaque step + table de correspondance « id fourni par le client » -> id réel
        Map<String, String> refs = new HashMap<>();
        if (triggerIdReel != null) {
            refs.put(REF_TRIGGER, triggerIdReel);
            if (def.trigger().id() != null) refs.put(def.trigger().id(), triggerIdReel);
        }
        List<String> idsReels = new ArrayList<>();
        Set<String> dejaVus = new HashSet<>();
        for (int i = 0; i < steps.size(); i++) {
            String fourni = steps.get(i).id();
            if (fourni != null && !dejaVus.add(fourni)) {
                throw ApiException.validation("Identifiant de step en double : " + fourni);
            }
            String reel = fourni != null && agentParId.containsKey(fourni) ? fourni : UUID.randomUUID().toString();
            idsReels.add(reel);
            if (fourni != null) refs.put(fourni, reel);
        }

        // Liens : explicites via `after`, sinon chaîne linéaire trigger -> step1 -> step2...
        List<List<String>> sourcesParStep = new ArrayList<>();
        List<Map<String, String>> conditionsParStep = new ArrayList<>();
        List<Lien> liens = new ArrayList<>();
        for (int i = 0; i < steps.size(); i++) {
            List<String> sources = new ArrayList<>();
            List<String> after = steps.get(i).after();
            if (after == null) {
                String precedent = i == 0 ? triggerIdReel : idsReels.get(i - 1);
                if (precedent != null) sources.add(precedent);
            } else {
                for (String ref : after) {
                    String reel = refs.get(ref);
                    if (reel == null) {
                        throw new ApiException(HttpStatus.BAD_REQUEST, "UNKNOWN_REFERENCE",
                                "Le step « " + steps.get(i).nom() + " » référence un élément inconnu : " + ref);
                    }
                    if (!sources.contains(reel)) sources.add(reel);
                }
            }
            sourcesParStep.add(sources);
            sources.forEach(s -> liens.add(new Lien(s, idsReels.get(sourcesParStep.size() - 1))));

            // Conditions de branche : la clé est une référence client, on la traduit en id réel
            Map<String, String> conditionsReelles = new HashMap<>();
            Map<String, String> fournies = steps.get(i).conditions();
            if (fournies != null) {
                for (Map.Entry<String, String> c : fournies.entrySet()) {
                    String reel = refs.get(c.getKey());
                    if (reel == null) {
                        throw new ApiException(HttpStatus.BAD_REQUEST, "UNKNOWN_REFERENCE",
                                "Condition sur un élément inconnu : " + c.getKey());
                    }
                    if (c.getValue() != null && !c.getValue().isBlank()) conditionsReelles.put(reel, c.getValue().trim());
                }
            }
            conditionsParStep.add(conditionsReelles);
        }
        if (GraphValidator.contientCycle(liens)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "CYCLE_DETECTED", "Le graphe contient un cycle");
        }

        // ── 2. Écriture ────────────────────────────────────────────────────
        edges.deleteByWorkflowId(workflowId);
        edges.flush();

        // Suppression des éléments retirés ; refusée si des exécutions y font référence
        Set<String> agentsGardes = new HashSet<>(idsReels);
        List<Agent> agentsSupprimes = agentsExistants.stream().filter(a -> !agentsGardes.contains(a.getId())).toList();
        final String triggerGarde = triggerIdReel;
        List<Trigger> triggersSupprimes = triggersExistants.stream()
                .filter(t -> !t.getId().equals(triggerGarde)).toList();
        try {
            agents.deleteAll(agentsSupprimes);
            triggers.deleteAll(triggersSupprimes);
            agents.flush();
        } catch (DataIntegrityViolationException e) {
            throw new ApiException(HttpStatus.CONFLICT, "IN_USE",
                    "Impossible de supprimer un trigger ou un step déjà utilisé par des exécutions");
        }

        if (def.trigger() != null) {
            Trigger t = triggerParId.getOrDefault(triggerIdReel, new Trigger());
            appliquerTrigger(t, def.trigger(), typeTrigger, triggerIdReel, workflowId);
            triggers.save(t);
        }
        for (int i = 0; i < steps.size(); i++) {
            Agent a = agentParId.getOrDefault(idsReels.get(i), new Agent());
            appliquerStep(a, steps.get(i), typesSteps.get(i), idsReels.get(i), workflowId, i);
            agents.save(a);
        }
        for (int i = 0; i < steps.size(); i++) {
            List<String> sources = sourcesParStep.get(i);
            for (int ordre = 0; ordre < sources.size(); ordre++) {
                Edge e = new Edge();
                e.setWorkflowId(workflowId);
                e.setSourceId(sources.get(ordre));
                e.setSourceType(sources.get(ordre).equals(triggerIdReel) ? SourceType.trigger : SourceType.agent);
                e.setTargetAgentId(idsReels.get(i));
                e.setCondition(conditionsParStep.get(i).get(sources.get(ordre)));
                e.setSortOrder(ordre);
                edges.save(e);
            }
        }

        wf.setName(def.nom().trim());
        wf.setDescription(def.description());
        if (actif) wf.setStatus(WorkflowStatus.active);
        else if (wf.getStatus() == WorkflowStatus.active) wf.setStatus(WorkflowStatus.paused);
        wf.touch();
        workflows.save(wf);

        return construire(wf);
    }

    // ── Conversion base -> JSON ────────────────────────────────────────────

    private WorkflowDefinition construire(Workflow wf) {
        List<Trigger> listeTriggers = triggers.findByWorkflowId(wf.getId()).stream()
                .sorted(Comparator.comparing(Trigger::getCreatedAt).thenComparing(Trigger::getId)).toList();
        List<Agent> listeAgents = agents.findByWorkflowId(wf.getId());
        List<Edge> listeLiens = edges.findByWorkflowIdOrderBySortOrderAsc(wf.getId());

        Map<String, List<String>> sourcesParCible = new HashMap<>();
        Map<String, Map<String, String>> conditionsParCible = new HashMap<>();
        for (Edge e : listeLiens) {
            sourcesParCible.computeIfAbsent(e.getTargetAgentId(), k -> new ArrayList<>()).add(e.getSourceId());
            if (e.getCondition() != null && !e.getCondition().isBlank()) {
                conditionsParCible.computeIfAbsent(e.getTargetAgentId(), k -> new LinkedHashMap<>())
                        .put(e.getSourceId(), e.getCondition());
            }
        }
        List<StepDef> steps = ordonner(listeAgents, listeLiens).stream()
                .map(a -> versStep(a, sourcesParCible.getOrDefault(a.getId(), List.of()),
                        conditionsParCible.getOrDefault(a.getId(), Map.of()))).toList();

        // Le format JSON n'expose qu'un seul trigger (le plus ancien) ; l'API graphe garde le multi-trigger.
        TriggerDef trigger = listeTriggers.isEmpty() ? null : versTriggerDef(listeTriggers.get(0));
        return new WorkflowDefinition(wf.getId(), wf.getName(), wf.getDescription(),
                wf.getStatus() == WorkflowStatus.active, trigger, steps);
    }

    /** Ordre topologique des agents (les sources avant leurs cibles), départage par position puis date. */
    private List<Agent> ordonner(List<Agent> listeAgents, List<Edge> listeLiens) {
        Map<String, Agent> parId = listeAgents.stream().collect(Collectors.toMap(Agent::getId, a -> a));
        Map<String, Integer> entrants = new HashMap<>();
        Map<String, List<String>> suivants = new HashMap<>();
        listeAgents.forEach(a -> entrants.put(a.getId(), 0));
        for (Edge e : listeLiens) {
            if (e.getSourceType() == SourceType.agent && parId.containsKey(e.getSourceId())) {
                entrants.merge(e.getTargetAgentId(), 1, Integer::sum);
                suivants.computeIfAbsent(e.getSourceId(), k -> new ArrayList<>()).add(e.getTargetAgentId());
            }
        }
        Comparator<Agent> ordre = Comparator.comparingDouble(Agent::getPositionX)
                .thenComparing(Agent::getCreatedAt).thenComparing(Agent::getId);
        PriorityQueue<Agent> pret = new PriorityQueue<>(ordre);
        listeAgents.stream().filter(a -> entrants.get(a.getId()) == 0).forEach(pret::add);
        List<Agent> resultat = new ArrayList<>();
        while (!pret.isEmpty()) {
            Agent a = pret.poll();
            resultat.add(a);
            for (String id : suivants.getOrDefault(a.getId(), List.of())) {
                if (entrants.merge(id, -1, Integer::sum) == 0) pret.add(parId.get(id));
            }
        }
        return resultat;
    }

    private TriggerDef versTriggerDef(Trigger t) {
        return new TriggerDef(t.getId(), t.getType().name(), t.getName(), t.getConfig(), t.getCredentialId(),
                t.isEnabled(), t.getPollIntervalSeconds(), t.getPositionX(), t.getPositionY());
    }

    private StepDef versStep(Agent a, List<String> after, Map<String, String> conditions) {
        // Le composant d'affichage est exposé en champ à part entière, pas dans la config
        Map<String, Object> config = new LinkedHashMap<>(a.getConfig());
        config.remove(Agent.CLE_COMPOSANT_SORTIE);
        return new StepDef(a.getId(), a.getType().kind(), a.getType().name(), a.getName(), a.getInstructions(),
                config, a.getCredentialId(), a.getInputTemplate(), a.getSchemaOutput(),
                a.getTimeoutSeconds(), a.getMaxRetries(), a.isEnabled(), a.getPositionX(), a.getPositionY(),
                List.copyOf(after), Map.copyOf(conditions), a.composantSortie());
    }

    /** Vérifie { type, props } : le type doit exister dans le registre de composants d'affichage. */
    private static void validerComposant(Map<String, Object> composant, String champ) {
        if (composant == null) return;
        Object type = composant.get("type");
        if (!(type instanceof String s) || !COMPOSANTS_SORTIE.contains(s)) {
            throw ApiException.validation(champ + ".type invalide : « " + type + " ». Valeurs possibles : "
                    + String.join(", ", COMPOSANTS_SORTIE));
        }
        Object props = composant.get("props");
        if (props != null && !(props instanceof Map<?, ?>)) {
            throw ApiException.validation(champ + ".props doit être un objet");
        }
    }

    // ── Conversion JSON -> base ────────────────────────────────────────────

    private void appliquerTrigger(Trigger t, TriggerDef d, TriggerType type, String id, String workflowId) {
        Map<String, Object> ancienneConfig = t.getConfig();
        t.setId(id);
        t.setWorkflowId(workflowId);
        t.setName(d.nom().trim());
        t.setType(type);
        Map<String, Object> config = new LinkedHashMap<>(d.config() == null ? Map.of() : d.config());
        if (type == TriggerType.webhook) {
            // Le secret n'est jamais choisi par le client : on garde l'existant, sinon on en génère un
            Object secret = ancienneConfig == null ? null : ancienneConfig.get("secret");
            config.put("secret", secret != null ? secret : nouveauSecret());
        }
        t.setConfig(config);
        t.setCredentialId(vide(d.credentialId()));
        t.setEnabled(d.enabled() == null || d.enabled());
        t.setPollIntervalSeconds(d.pollIntervalSeconds() == null ? 60 : d.pollIntervalSeconds());
        t.setPositionX(d.positionX() == null ? 100 : d.positionX());
        t.setPositionY(d.positionY() == null ? 100 : d.positionY());
    }

    private void appliquerStep(Agent a, StepDef d, AgentType type, String id, String workflowId, int index) {
        a.setId(id);
        a.setWorkflowId(workflowId);
        a.setName(d.nom().trim());
        a.setType(type);
        a.setInstructions(d.prompt());
        Map<String, Object> config = new LinkedHashMap<>(d.config() == null ? Map.of() : d.config());
        config.remove(Agent.CLE_COMPOSANT_SORTIE);   // seule la propriété output_component fait foi
        if (d.outputComponent() != null) config.put(Agent.CLE_COMPOSANT_SORTIE, d.outputComponent());
        a.setConfig(config);
        a.setCredentialId(vide(d.credentialId()));
        a.setInputTemplate(d.inputTemplate());
        a.setSchemaOutput(d.outputSchema());
        a.setTimeoutSeconds(d.timeoutSeconds() == null ? 30 : d.timeoutSeconds());
        a.setMaxRetries(d.maxRetries() == null ? 2 : d.maxRetries());
        a.setEnabled(d.enabled() == null || d.enabled());
        a.setPositionX(d.positionX() == null ? 300 + 250.0 * index : d.positionX());
        a.setPositionY(d.positionY() == null ? 100 : d.positionY());
    }

    // ── Utilitaires ────────────────────────────────────────────────────────

    private static <E extends Enum<E>> E parserEnum(Class<E> classe, String valeur, String champ) {
        try {
            return Enum.valueOf(classe, valeur);
        } catch (IllegalArgumentException | NullPointerException e) {
            String possibles = Arrays.stream(classe.getEnumConstants()).map(Enum::name)
                    .collect(Collectors.joining(", "));
            throw ApiException.validation(champ + " invalide : « " + valeur + " ». Valeurs possibles : " + possibles);
        }
    }

    private static String vide(String s) {
        return s == null || s.isBlank() ? null : s;
    }

    private static String nouveauSecret() {
        byte[] octets = new byte[16];
        new SecureRandom().nextBytes(octets);
        StringBuilder sb = new StringBuilder();
        for (byte b : octets) sb.append(String.format("%02x", b));
        return sb.toString();
    }
}
