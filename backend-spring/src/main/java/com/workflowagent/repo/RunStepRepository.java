package com.workflowagent.repo;

import com.workflowagent.domain.RunStep;
import com.workflowagent.domain.StepStatus;
import java.time.Instant;
import java.util.Collection;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface RunStepRepository extends JpaRepository<RunStep, String> {

    List<RunStep> findByRunIdOrderByCreatedAtAsc(String runId);

    /** Supprime les étapes de toutes les exécutions d'un workflow (avant celles des exécutions et des agents). */
    @Modifying
    @Query("delete from RunStep s where s.runId in (select r.id from Run r where r.workflowId = :workflowId)")
    int supprimerDuWorkflow(@Param("workflowId") String workflowId);

    /** Dernières étapes d'un agent dans un état donné (les plus récentes d'abord). */
    List<RunStep> findByAgentIdAndStatusOrderByCreatedAtDesc(String agentId, StepStatus status,
                                                             org.springframework.data.domain.Pageable page);

    /** Projection légère pour les statistiques par agent (sans entrées/sorties JSON). */
    interface StepLite {
        String getRunId();
        String getAgentId();
        StepStatus getStatus();
        Integer getDurationMs();
        String getErrorMessage();
        Instant getCreatedAt();
    }

    List<StepLite> findByRunIdIn(Collection<String> runIds);
}
