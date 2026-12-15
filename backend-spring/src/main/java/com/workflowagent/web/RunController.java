package com.workflowagent.web;

import com.workflowagent.domain.Log;
import com.workflowagent.domain.LogLevel;
import com.workflowagent.domain.Run;
import com.workflowagent.domain.RunStatus;
import com.workflowagent.dto.MonitoringDtos.ResultatsAgent;
import com.workflowagent.dto.MonitoringDtos.RunDetail;
import com.workflowagent.dto.MonitoringDtos.RunListItem;
import com.workflowagent.security.AuthUser;
import com.workflowagent.service.EngineClient;
import com.workflowagent.service.RunService;
import com.workflowagent.service.RunService.PageRuns;
import java.time.Instant;
import java.util.List;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/workflows/{workflowId}")
public class RunController {

    private final RunService runs;
    private final EngineClient engine;

    public RunController(RunService runs, EngineClient engine) {
        this.runs = runs;
        this.engine = engine;
    }

    /**
     * Historique paginé, du plus récent au plus ancien. Le corps est un tableau ;
     * le nombre total d'éléments est dans l'en-tête X-Total-Count.
     * Filtres : status, from, to (dates ISO). Pagination : page, page_size (ou pageSize).
     */
    @GetMapping("/runs")
    ResponseEntity<List<RunListItem>> lister(
            @AuthenticationPrincipal AuthUser user, @PathVariable String workflowId,
            @RequestParam(required = false) RunStatus status,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) Instant from,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) Instant to,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(name = "page_size", required = false) Integer pageSizeSnake,
            @RequestParam(name = "pageSize", required = false) Integer pageSizeCamel) {
        int taille = pageSizeSnake != null ? pageSizeSnake : pageSizeCamel != null ? pageSizeCamel : 20;
        PageRuns resultat = runs.lister(user.id(), workflowId, status, from, to, page, taille);
        return ResponseEntity.ok()
                .header("X-Total-Count", String.valueOf(resultat.total()))
                .header("Access-Control-Expose-Headers", "X-Total-Count")
                .body(resultat.elements());
    }

    @GetMapping("/runs/{runId}")
    RunDetail detail(@AuthenticationPrincipal AuthUser user, @PathVariable String workflowId,
                     @PathVariable String runId) {
        return runs.detail(user.id(), workflowId, runId);
    }

    /** Relance une exécution échouée (nouveau run avec le même payload). */
    @PostMapping("/runs/{runId}/retry")
    ResponseEntity<Run> relancer(@AuthenticationPrincipal AuthUser user, @PathVariable String workflowId,
                                 @PathVariable String runId) {
        Run nouveau = runs.relancer(user.id(), workflowId, runId);
        runs.diffuserRun(nouveau);            // les écrans ouverts voient « en file » tout de suite
        engine.executerRun(nouveau.getId());  // exécution immédiate si le moteur répond
        return ResponseEntity.status(HttpStatus.CREATED).body(nouveau);
    }

    /** Sorties récentes des agents associés à un composant d'affichage (page « Résultats »). */
    @GetMapping("/results")
    List<ResultatsAgent> resultats(@AuthenticationPrincipal AuthUser user, @PathVariable String workflowId,
                                   @RequestParam(defaultValue = "50") int limit) {
        return runs.resultats(user.id(), workflowId, limit);
    }

    /** Derniers logs (du plus ancien au plus récent) pour amorcer la console temps réel. */
    @GetMapping("/logs")
    List<Log> logs(@AuthenticationPrincipal AuthUser user, @PathVariable String workflowId,
                   @RequestParam(required = false) LogLevel level,
                   @RequestParam(defaultValue = "100") int limit) {
        return runs.derniersLogs(user.id(), workflowId, level, limit);
    }
}
