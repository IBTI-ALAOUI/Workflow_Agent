package com.workflowagent.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Table;
import java.util.HashMap;
import java.util.Map;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/** Un « step » du workflow : agent (LLM) ou action (HTTP, email, Sheets...). */
@Entity
@Table(name = "\"Agent\"")
public class Agent extends BaseEntity {

    @Column(nullable = false)
    private String workflowId;

    @Column(nullable = false)
    private String name;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private AgentType type;

    /** Prompt système (LLM) ou mission de l'agent. */
    @Column(columnDefinition = "text")
    private String instructions;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(nullable = false)
    private Map<String, Object> config = new HashMap<>();

    private String credentialId;

    @Column(columnDefinition = "text")
    private String inputTemplate;

    /** Schéma JSON de la sortie attendue de l'agent. */
    @JdbcTypeCode(SqlTypes.JSON)
    private Map<String, Object> schemaOutput;

    @Column(nullable = false)
    private int timeoutSeconds = 30;

    @Column(nullable = false)
    private int maxRetries = 2;

    @Column(nullable = false)
    private boolean enabled = true;

    @Column(nullable = false)
    private double positionX = 300;

    @Column(nullable = false)
    private double positionY = 100;

    /** Clé de config où est rangée l'association « sortie de l'agent -> composant React d'affichage ». */
    public static final String CLE_COMPOSANT_SORTIE = "output_component";

    /** Composant React associé à la sortie de cet agent ({ type, props }), ou null s'il n'y en a pas. */
    @SuppressWarnings("unchecked")
    public Map<String, Object> composantSortie() {
        return config != null && config.get(CLE_COMPOSANT_SORTIE) instanceof Map<?, ?> m ? (Map<String, Object>) m : null;
    }

    public String getWorkflowId() { return workflowId; }
    public void setWorkflowId(String workflowId) { this.workflowId = workflowId; }
    public String getName() { return name; }
    public void setName(String name) { this.name = name; }
    public AgentType getType() { return type; }
    public void setType(AgentType type) { this.type = type; }
    public String getInstructions() { return instructions; }
    public void setInstructions(String instructions) { this.instructions = instructions; }
    public Map<String, Object> getConfig() { return config; }
    public void setConfig(Map<String, Object> config) { this.config = config; }
    public String getCredentialId() { return credentialId; }
    public void setCredentialId(String credentialId) { this.credentialId = credentialId; }
    public String getInputTemplate() { return inputTemplate; }
    public void setInputTemplate(String inputTemplate) { this.inputTemplate = inputTemplate; }
    public Map<String, Object> getSchemaOutput() { return schemaOutput; }
    public void setSchemaOutput(Map<String, Object> schemaOutput) { this.schemaOutput = schemaOutput; }
    public int getTimeoutSeconds() { return timeoutSeconds; }
    public void setTimeoutSeconds(int timeoutSeconds) { this.timeoutSeconds = timeoutSeconds; }
    public int getMaxRetries() { return maxRetries; }
    public void setMaxRetries(int maxRetries) { this.maxRetries = maxRetries; }
    public boolean isEnabled() { return enabled; }
    public void setEnabled(boolean enabled) { this.enabled = enabled; }
    public double getPositionX() { return positionX; }
    public void setPositionX(double positionX) { this.positionX = positionX; }
    public double getPositionY() { return positionY; }
    public void setPositionY(double positionY) { this.positionY = positionY; }
}
