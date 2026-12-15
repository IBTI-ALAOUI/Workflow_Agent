package com.workflowagent.config;

import org.hibernate.boot.model.naming.CamelCaseToUnderscoresNamingStrategy;
import org.hibernate.boot.model.naming.Identifier;
import org.hibernate.engine.jdbc.env.spi.JdbcEnvironment;

/**
 * Conventions de nommage de Prisma : les tables gardent la casse du modèle (« User », « Workflow », « RunStep »)
 * et les colonnes sont en snake_case (user_id, created_at, position_x).
 *
 * La stratégie par défaut de Spring pose deux problèmes avec PostgreSQL :
 *  - elle met les noms de tables en minuscules (« user »), que PostgreSQL ne retrouve pas ;
 *  - elle n'ajoute pas de tiret devant une majuscule finale (positionX devient « positionx » au lieu de « position_x »).
 */
public class PrismaNamingStrategy extends CamelCaseToUnderscoresNamingStrategy {

    @Override
    public Identifier toPhysicalTableName(Identifier logicalName, JdbcEnvironment jdbcEnvironment) {
        // Les noms sont déclarés tels quels dans les entités (@Table(name = "\"User\"")) : on ne les modifie pas
        return logicalName;
    }

    @Override
    public Identifier toPhysicalColumnName(Identifier logicalName, JdbcEnvironment jdbcEnvironment) {
        if (logicalName == null) return null;
        // Un tiret devant chaque majuscule qui suit une minuscule ou un chiffre, puis tout en minuscules
        String nom = logicalName.getText().replaceAll("([a-z0-9])([A-Z])", "$1_$2").toLowerCase();
        return Identifier.toIdentifier(nom, logicalName.isQuoted());
    }
}
