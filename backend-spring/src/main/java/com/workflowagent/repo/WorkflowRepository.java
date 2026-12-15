package com.workflowagent.repo;

import com.workflowagent.domain.Workflow;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface WorkflowRepository extends JpaRepository<Workflow, String> {
    List<Workflow> findByUserIdOrderByUpdatedAtDesc(String userId);

    /** Toujours filtrer par propriétaire : un utilisateur ne voit que ses workflows. */
    Optional<Workflow> findByIdAndUserId(String id, String userId);
}
