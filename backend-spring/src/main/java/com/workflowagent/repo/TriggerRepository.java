package com.workflowagent.repo;

import com.workflowagent.domain.Trigger;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface TriggerRepository extends JpaRepository<Trigger, String> {
    List<Trigger> findByWorkflowId(String workflowId);
    long countByWorkflowId(String workflowId);
}
