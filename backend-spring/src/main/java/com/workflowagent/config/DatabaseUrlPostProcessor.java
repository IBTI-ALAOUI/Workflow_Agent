package com.workflowagent.config;

import java.net.URI;
import java.net.URISyntaxException;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.env.EnvironmentPostProcessor;
import org.springframework.core.Ordered;
import org.springframework.core.env.ConfigurableEnvironment;
import org.springframework.core.env.MapPropertySource;
import org.springframework.core.env.Profiles;

/**
 * Réutilise DATABASE_URL (format Prisma : postgresql://utilisateur:motdepasse@hôte:port/base) pour configurer
 * la connexion JDBC : l'API, le moteur et Prisma partagent ainsi la même variable, sans dupliquer l'identifiant
 * et le mot de passe dans POSTGRES_USER / POSTGRES_PASSWORD.
 *
 * Ne s'applique pas si SPRING_DATASOURCE_URL est définie (choix explicite) ni sous le profil « test »
 * (base H2 en mémoire : on ne doit jamais pointer les tests vers une vraie base).
 */
public class DatabaseUrlPostProcessor implements EnvironmentPostProcessor, Ordered {

    @Override
    public void postProcessEnvironment(ConfigurableEnvironment environment, SpringApplication application) {
        if (environment.acceptsProfiles(Profiles.of("test"))) return;
        if (environment.getProperty("SPRING_DATASOURCE_URL") != null) return;
        String databaseUrl = environment.getProperty("DATABASE_URL");
        if (databaseUrl == null || databaseUrl.isBlank()) return;

        Map<String, Object> proprietes = convertir(databaseUrl);
        // Priorité sur application.yml, mais pas sur les arguments de la ligne de commande
        environment.getPropertySources().addAfter("systemEnvironment", new MapPropertySource("databaseUrl", proprietes));
    }

    /** postgresql://user:pass@host:5432/base?schema=public  ->  spring.datasource.url / username / password. */
    static Map<String, Object> convertir(String databaseUrl) {
        URI uri;
        try {
            uri = new URI(databaseUrl.trim());
        } catch (URISyntaxException e) {
            throw new IllegalStateException("DATABASE_URL invalide (attendu : postgresql://utilisateur:motdepasse@hôte:5432/base)");
        }
        String schema = uri.getScheme();
        if (!"postgresql".equals(schema) && !"postgres".equals(schema)) {
            throw new IllegalStateException("DATABASE_URL doit commencer par postgresql://");
        }
        if (uri.getHost() == null || uri.getPath() == null || uri.getPath().length() < 2) {
            throw new IllegalStateException("DATABASE_URL incomplète : hôte et nom de base requis");
        }

        int port = uri.getPort() == -1 ? 5432 : uri.getPort();
        StringBuilder jdbc = new StringBuilder("jdbc:postgresql://").append(uri.getHost()).append(':').append(port)
                .append(uri.getPath()).append("?stringtype=unspecified");   // permet d'écrire dans les enums créées par Prisma
        // Le paramètre Prisma « schema » correspond à currentSchema en JDBC ; les autres paramètres Prisma sont ignorés
        String requete = uri.getRawQuery();
        if (requete != null) {
            for (String paire : requete.split("&")) {
                if (paire.startsWith("schema=")) jdbc.append("&currentSchema=").append(paire.substring("schema=".length()));
            }
        }

        Map<String, Object> proprietes = new HashMap<>();
        proprietes.put("spring.datasource.url", jdbc.toString());
        String identifiants = uri.getRawUserInfo();
        if (identifiants != null) {
            int deuxPoints = identifiants.indexOf(':');
            String utilisateur = deuxPoints < 0 ? identifiants : identifiants.substring(0, deuxPoints);
            String motDePasse = deuxPoints < 0 ? "" : identifiants.substring(deuxPoints + 1);
            proprietes.put("spring.datasource.username", URLDecoder.decode(utilisateur, StandardCharsets.UTF_8));
            proprietes.put("spring.datasource.password", URLDecoder.decode(motDePasse, StandardCharsets.UTF_8));
        }
        return proprietes;
    }

    @Override
    public int getOrder() {
        return Ordered.LOWEST_PRECEDENCE;
    }
}
