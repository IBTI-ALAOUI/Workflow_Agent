package com.workflowagent.web;

import com.workflowagent.dto.CredentialDtos.CreateCredentialRequest;
import com.workflowagent.dto.CredentialDtos.CredentialView;
import com.workflowagent.dto.CredentialDtos.GoogleStatus;
import com.workflowagent.dto.CredentialDtos.UpdateCredentialRequest;
import com.workflowagent.security.AuthUser;
import com.workflowagent.service.CredentialService;
import jakarta.validation.Valid;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/credentials")
public class CredentialController {

    private final CredentialService service;

    public CredentialController(CredentialService service) {
        this.service = service;
    }

    @GetMapping({"", "/"})
    List<CredentialView> lister(@AuthenticationPrincipal AuthUser user) {
        return service.lister(user.id());
    }

    @PostMapping({"", "/"})
    ResponseEntity<CredentialView> creer(@AuthenticationPrincipal AuthUser user,
                                         @Valid @RequestBody CreateCredentialRequest body) {
        return ResponseEntity.status(HttpStatus.CREATED).body(service.creer(user.id(), body));
    }

    @PatchMapping("/{id}")
    CredentialView modifier(@AuthenticationPrincipal AuthUser user, @PathVariable String id,
                            @Valid @RequestBody UpdateCredentialRequest body) {
        return service.modifier(user.id(), id, body);
    }

    @DeleteMapping("/{id}")
    ResponseEntity<Void> supprimer(@AuthenticationPrincipal AuthUser user, @PathVariable String id) {
        service.supprimer(user.id(), id);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/{id}/google-status")
    GoogleStatus statutGoogle(@AuthenticationPrincipal AuthUser user, @PathVariable String id) {
        return service.statutGoogle(user.id(), id);
    }
}
