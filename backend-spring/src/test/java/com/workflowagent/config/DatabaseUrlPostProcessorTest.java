package com.workflowagent.config;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.core.env.MapPropertySource;
import org.springframework.core.env.StandardEnvironment;

class DatabaseUrlPostProcessorTest {

    @Test
    void convertitUneUrlPrismaEnConfigurationJdbc() {
        Map<String, Object> p = DatabaseUrlPostProcessor.convertir("postgresql://agentuser:agentpass@localhost:5432/agent_workflows");
        assertEquals("jdbc:postgresql://localhost:5432/agent_workflows?stringtype=unspecified", p.get("spring.datasource.url"));
        assertEquals("agentuser", p.get("spring.datasource.username"));
        assertEquals("agentpass", p.get("spring.datasource.password"));
    }

    @Test
    void decodeLesCaracteresSpeciauxDuMotDePasseEtUtiliseLePortParDefaut() {
        Map<String, Object> p = DatabaseUrlPostProcessor.convertir("postgres://moi:p%40ss%2Fw%3Ard@db.exemple.fr/base");
        assertEquals("jdbc:postgresql://db.exemple.fr:5432/base?stringtype=unspecified", p.get("spring.datasource.url"));
        assertEquals("p@ss/w:rd", p.get("spring.datasource.password"));
    }

    @Test
    void traduitLeSchemaPrismaEtIgnoreLesAutresParametres() {
        Map<String, Object> p = DatabaseUrlPostProcessor.convertir("postgresql://u:p@h:5432/b?schema=monschema&connection_limit=5");
        assertEquals("jdbc:postgresql://h:5432/b?stringtype=unspecified&currentSchema=monschema", p.get("spring.datasource.url"));
    }

    @Test
    void refuseUneUrlInvalide() {
        assertThrows(IllegalStateException.class, () -> DatabaseUrlPostProcessor.convertir("mysql://u:p@h/b"));
        assertThrows(IllegalStateException.class, () -> DatabaseUrlPostProcessor.convertir("postgresql://u:p@h"));
        assertThrows(IllegalStateException.class, () -> DatabaseUrlPostProcessor.convertir("pas une url"));
    }

    private StandardEnvironment environnement(Map<String, Object> variables, String... profils) {
        StandardEnvironment env = new StandardEnvironment();
        env.getPropertySources().addFirst(new MapPropertySource("variables", variables));
        env.setActiveProfiles(profils);
        return env;
    }

    @Test
    void appliqueDatabaseUrlQuandAucuneAutreConfigurationNEstDonnee() {
        StandardEnvironment env = environnement(Map.of("DATABASE_URL", "postgresql://u:p@localhost:5432/b"));
        new DatabaseUrlPostProcessor().postProcessEnvironment(env, null);
        assertEquals("u", env.getProperty("spring.datasource.username"));
    }

    @Test
    void neTouchePasLaConfigurationSiSpringDatasourceUrlEstDefinie() {
        StandardEnvironment env = environnement(Map.of("DATABASE_URL", "postgresql://u:p@localhost:5432/b", "SPRING_DATASOURCE_URL", "jdbc:autre"));
        new DatabaseUrlPostProcessor().postProcessEnvironment(env, null);
        assertNull(env.getProperty("spring.datasource.username"));
    }

    @Test
    void neLaisseJamaisLesTestsViserLaVraieBase() {
        StandardEnvironment env = environnement(Map.of("DATABASE_URL", "postgresql://u:p@localhost:5432/b"), "test");
        new DatabaseUrlPostProcessor().postProcessEnvironment(env, null);
        assertNull(env.getProperty("spring.datasource.url"));
    }
}
