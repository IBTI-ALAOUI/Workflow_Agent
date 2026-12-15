package com.workflowagent.repo;

import com.workflowagent.domain.Agent;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface AgentRepository extends JpaRepository<Agent, String> {
    List<Agent> findByWorkflowId(String workflowId);
    long countByWorkflowId(String workflowId);
}
