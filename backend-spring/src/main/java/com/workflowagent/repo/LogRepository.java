package com.workflowagent.repo;

import com.workflowagent.domain.Log;
import com.workflowagent.domain.LogLevel;
import java.util.List;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface LogRepository extends JpaRepository<Log, String> {
    List<Log> findByWorkflowIdOrderByCreatedAtDesc(String workflowId, Pageable page);

    @Modifying
    @Query("delete from Log l where l.workflowId = :workflowId")
    int supprimerDuWorkflow(@Param("workflowId") String workflowId);

    List<Log> findByWorkflowIdAndLevelOrderByCreatedAtDesc(String workflowId, LogLevel level, Pageable page);
}
