package com.workflowagent.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Table;

/** Secret chiffré (token de bot, mot de passe, clé API, jetons Google). Jamais renvoyé au frontend. */
@Entity
@Table(name = "\"Credential\"")
public class Credential extends BaseEntity {

    @Column(nullable = false)
    private String userId;

    @Column(nullable = false)
    private String name;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private CredentialType type;

    /** JSON chiffré AES-256-GCM, au format hex « iv:tag:données » (identique à celui du moteur). */
    @Column(nullable = false, columnDefinition = "text")
    private String encryptedData;

    public String getUserId() { return userId; }
    public void setUserId(String userId) { this.userId = userId; }
    public String getName() { return name; }
    public void setName(String name) { this.name = name; }
    public CredentialType getType() { return type; }
    public void setType(CredentialType type) { this.type = type; }
    public String getEncryptedData() { return encryptedData; }
    public void setEncryptedData(String encryptedData) { this.encryptedData = encryptedData; }
}
