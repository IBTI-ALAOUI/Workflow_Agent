package com.workflowagent.domain;

import jakarta.persistence.Id;
import jakarta.persistence.MappedSuperclass;
import jakarta.persistence.PrePersist;
import jakarta.persistence.PreUpdate;
import java.time.Instant;
import java.util.UUID;

/**
 * Colonnes communes à toutes les tables (id UUID texte, created_at, updated_at).
 * Prisma génère ces valeurs côté client : on le fait donc ici aussi.
 */
@MappedSuperclass
public abstract class BaseEntity {

    @Id
    private String id;

    private Instant createdAt;
    private Instant updatedAt;

    @PrePersist
    void avantInsertion() {
        if (id == null) id = UUID.randomUUID().toString();
        Instant now = Instant.now();
        if (createdAt == null) createdAt = now;
        updatedAt = now;
    }

    @PreUpdate
    void avantMiseAJour() {
        updatedAt = Instant.now();
    }

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public Instant getCreatedAt() { return createdAt; }
    /** Permet d'importer ou de reconstituer des données datées (ex. jeux de test du monitoring). */
    public void setCreatedAt(Instant createdAt) { this.createdAt = createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }

    /** Force la mise à jour de updated_at (ex. quand seul le graphe a changé). */
    public void touch() { this.updatedAt = Instant.now(); }
}
