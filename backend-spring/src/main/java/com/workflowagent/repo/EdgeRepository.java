package com.workflowagent.repo;

import com.workflowagent.domain.Edge;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface EdgeRepository extends JpaRepository<Edge, String> {
    List<Edge> findByWorkflowIdOrderBySortOrderAsc(String workflowId);
    void deleteByWorkflowId(String workflowId);
}
