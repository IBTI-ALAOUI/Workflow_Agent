package com.workflowagent.web;

import com.workflowagent.dto.MonitoringDtos.WorkflowGlobal;
import com.workflowagent.dto.MonitoringDtos.WorkflowStats;
import com.workflowagent.security.AuthUser;
import com.workflowagent.service.MonitoringService;
import java.util.List;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api")
public class MonitoringController {

    private final MonitoringService monitoring;

    public MonitoringController(MonitoringService monitoring) {
        this.monitoring = monitoring;
    }

    /** Statistiques d'un workflow sur 24h, 7d ou 30d. */
    @GetMapping("/workflows/{workflowId}/monitoring/stats")
    WorkflowStats stats(@AuthenticationPrincipal AuthUser user, @PathVariable String workflowId,
                        @RequestParam(defaultValue = "7d") String period) {
        return monitoring.stats(user.id(), workflowId, period);
    }

    /** Indicateurs de tous les workflows de l'utilisateur (page d'accueil). */
    @GetMapping("/monitoring/global")
    List<WorkflowGlobal> global(@AuthenticationPrincipal AuthUser user) {
        return monitoring.global(user.id());
    }
}
