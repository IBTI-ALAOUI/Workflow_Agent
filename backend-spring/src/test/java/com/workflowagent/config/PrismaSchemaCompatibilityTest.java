package com.workflowagent.config;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.workflowagent.domain.Agent;
import com.workflowagent.domain.Credential;
import com.workflowagent.domain.Edge;
import com.workflowagent.domain.Log;
import com.workflowagent.domain.Run;
import com.workflowagent.domain.RunStep;
import com.workflowagent.domain.Trigger;
import com.workflowagent.domain.User;
import com.workflowagent.domain.Workflow;
import jakarta.persistence.Column;
import jakarta.persistence.Table;
import java.lang.reflect.Field;
import java.lang.reflect.Modifier;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.hibernate.boot.model.naming.Identifier;
import org.junit.jupiter.api.Test;

/**
 * Compare les tables et colonnes attendues par les entités JPA au schéma Prisma (source de vérité de la base).
 * Les tests sur H2 créent leurs tables à partir des entités : sans cette vérification, un écart de nom
 * (ex. position_x / positionx) ne se verrait qu'au premier lancement sur PostgreSQL.
 */
class PrismaSchemaCompatibilityTest {

    private static final List<Class<?>> ENTITES = List.of(
            User.class, Workflow.class, Trigger.class, Agent.class, Edge.class, Run.class, RunStep.class, Log.class, Credential.class);

    private final PrismaNamingStrategy nommage = new PrismaNamingStrategy();

    /** modèle Prisma -> colonnes scalaires (relations exclues). */
    private Map<String, Set<String>> lireSchemaPrisma() throws Exception {
        String schema = Files.readString(Path.of("..", "backend", "prisma", "schema.prisma"));
        Set<String> modeles = new LinkedHashSet<>();
        Matcher m = Pattern.compile("(?m)^model\\s+(\\w+)\\s*\\{").matcher(schema);
        while (m.find()) modeles.add(m.group(1));

        Map<String, Set<String>> resultat = new HashMap<>();
        Matcher bloc = Pattern.compile("(?s)^model\\s+(\\w+)\\s*\\{(.*?)^\\}", Pattern.MULTILINE).matcher(schema);
        while (bloc.find()) {
            Set<String> colonnes = new LinkedHashSet<>();
            for (String ligne : bloc.group(2).split("\n")) {
                String l = ligne.replaceAll("//.*", "").trim();
                if (l.isEmpty() || l.startsWith("@@")) continue;
                String[] mots = l.split("\\s+");
                if (mots.length < 2) continue;
                String type = mots[1].replace("?", "").replace("[]", "");
                boolean liste = mots[1].endsWith("[]");
                boolean relation = modeles.contains(type) || liste;
                if (!relation) colonnes.add(mots[0]);
            }
            resultat.put(bloc.group(1), colonnes);
        }
        return resultat;
    }

    private static String sansGuillemets(String nom) {
        return nom.replace("\"", "");
    }

    private Set<String> colonnesDeLEntite(Class<?> classe) {
        Set<String> colonnes = new LinkedHashSet<>();
        for (Class<?> c = classe; c != null && c != Object.class; c = c.getSuperclass()) {
            for (Field champ : c.getDeclaredFields()) {
                if (Modifier.isStatic(champ.getModifiers())) continue;
                Column annotation = champ.getAnnotation(Column.class);
                String nom = annotation != null && !annotation.name().isEmpty()
                        ? sansGuillemets(annotation.name())
                        : nommage.toPhysicalColumnName(Identifier.toIdentifier(champ.getName()), null).getText();
                colonnes.add(nom);
            }
        }
        return colonnes;
    }

    @Test
    void chaqueEntiteCorrespondAUneTablePrismaEtNUtiliseQueDesColonnesExistantes() throws Exception {
        Map<String, Set<String>> prisma = lireSchemaPrisma();
        for (Class<?> entite : ENTITES) {
            String table = sansGuillemets(entite.getAnnotation(Table.class).name());
            assertTrue(prisma.containsKey(table), "Table absente du schéma Prisma : " + table);

            Set<String> inconnues = new LinkedHashSet<>(colonnesDeLEntite(entite));
            inconnues.removeAll(prisma.get(table));
            assertEquals(Set.of(), inconnues, "Colonnes de l'entité " + table + " absentes du schéma Prisma");
        }
    }

    /** Inversement, aucune colonne du schéma Prisma ne doit être oubliée par une entité (insertion impossible si elle est obligatoire). */
    @Test
    void lesEntitesGerentToutesLesColonnesDePrisma() throws Exception {
        Map<String, Set<String>> prisma = lireSchemaPrisma();
        for (Class<?> entite : ENTITES) {
            String table = sansGuillemets(entite.getAnnotation(Table.class).name());
            Set<String> manquantes = new LinkedHashSet<>(prisma.get(table));
            manquantes.removeAll(colonnesDeLEntite(entite));
            assertEquals(Set.of(), manquantes, "Colonnes Prisma non gérées par l'entité " + table);
        }
    }
}
