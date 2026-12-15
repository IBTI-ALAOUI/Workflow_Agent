package com.workflowagent;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.autoconfigure.security.servlet.UserDetailsServiceAutoConfiguration;

/**
 * Point d'entrée de l'API. L'authentification est gérée par notre filtre JWT :
 * on désactive donc l'utilisateur par défaut généré par Spring Security.
 */
@SpringBootApplication(exclude = UserDetailsServiceAutoConfiguration.class)
public class WorkflowAgentApplication {
    public static void main(String[] args) {
        SpringApplication.run(WorkflowAgentApplication.class, args);
    }
}
