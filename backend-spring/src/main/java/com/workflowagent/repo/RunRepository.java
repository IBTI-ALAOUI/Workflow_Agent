package com.workflowagent.repo;

import com.workflowagent.domain.Run;
import com.workflowagent.domain.RunStatus;
import java.time.Instant;
import java.util.Collection;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface RunRepository extends JpaRepository<Run, String>, JpaSpecificationExecutor<Run> {

    /** Projection légère pour les statistiques : on ne charge pas le payload JSON de chaque run. */
    interface RunLite {
        String getId();
        RunStatus getStatus();
        Integer getDurationMs();
        Instant getCreatedAt();
        String getErrorMessage();
    }

    List<RunLite> findByWorkflowIdAndCreatedAtGreaterThanEqual(String workflowId, Instant depuis);

    /** Supprime toutes les exécutions d'un workflow (leurs étapes doivent déjà avoir été supprimées). */
    @Modifying
    @Query("delete from Run r where r.workflowId = :workflowId")
    int supprimerDuWorkflow(@Param("workflowId") String workflowId);

    /** Agrégats par workflow pour la page d'accueil. */
    interface Agregat {
        String getWorkflowId();
        Long getTotal();
        Long getSucces();
        Long getEchecs();
        Double getDureeMoyenne();
    }

    @Query("""
            select r.workflowId as workflowId, count(r) as total,
                   sum(case when r.status = com.workflowagent.domain.RunStatus.success then 1 else 0 end) as succes,
                   sum(case when r.status = com.workflowagent.domain.RunStatus.failed
                             or r.status = com.workflowagent.domain.RunStatus.partial then 1 else 0 end) as echecs,
                   avg(r.durationMs) as dureeMoyenne
            from Run r where r.workflowId in :ids group by r.workflowId""")
    List<Agregat> agregatsParWorkflow(@Param("ids") Collection<String> ids);
}
