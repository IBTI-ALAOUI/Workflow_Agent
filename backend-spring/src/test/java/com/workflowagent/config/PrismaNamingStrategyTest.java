package com.workflowagent.config;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import jakarta.persistence.Table;
import org.hibernate.boot.model.naming.Identifier;
import org.junit.jupiter.api.Test;
import com.workflowagent.domain.Credential;
import com.workflowagent.domain.Log;
import com.workflowagent.domain.RunStep;
import com.workflowagent.domain.User;
import com.workflowagent.domain.Workflow;

class PrismaNamingStrategyTest {

    private final PrismaNamingStrategy strategie = new PrismaNamingStrategy();

    @Test
    void garde_la_casse_des_noms_de_tables_comme_Prisma() {
        Identifier table = strategie.toPhysicalTableName(Identifier.toIdentifier("\"User\""), null);
        assertEquals("User", table.getText());
        assertTrue(table.isQuoted());
        assertEquals("RunStep", strategie.toPhysicalTableName(Identifier.toIdentifier("\"RunStep\""), null).getText());
    }

    @Test
    void convertit_toujours_les_colonnes_en_snake_case() {
        assertEquals("password_hash", strategie.toPhysicalColumnName(Identifier.toIdentifier("passwordHash"), null).getText());
        assertEquals("workflow_id", strategie.toPhysicalColumnName(Identifier.toIdentifier("workflowId"), null).getText());
    }

    /** Les tables déclarées dans les entités correspondent exactement à celles du schéma Prisma. */
    @Test
    void les_entites_portent_les_noms_de_tables_du_schema_prisma() {
        assertEquals("\"User\"", User.class.getAnnotation(Table.class).name());
        assertEquals("\"Workflow\"", Workflow.class.getAnnotation(Table.class).name());
        assertEquals("\"RunStep\"", RunStep.class.getAnnotation(Table.class).name());
        assertEquals("\"Log\"", Log.class.getAnnotation(Table.class).name());
        assertEquals("\"Credential\"", Credential.class.getAnnotation(Table.class).name());
    }
}
