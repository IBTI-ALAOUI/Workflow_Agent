package com.workflowagent.web;

import com.workflowagent.domain.User;
import com.workflowagent.dto.AuthDtos.AuthResponse;
import com.workflowagent.dto.AuthDtos.LoginRequest;
import com.workflowagent.dto.AuthDtos.RegisterRequest;
import com.workflowagent.security.AuthUser;
import com.workflowagent.service.AuthService;
import jakarta.validation.Valid;
import java.time.Instant;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/auth")
public class AuthController {

    private final AuthService auth;

    public AuthController(AuthService auth) {
        this.auth = auth;
    }

    @PostMapping("/register")
    ResponseEntity<AuthResponse> register(@Valid @RequestBody RegisterRequest body) {
        return ResponseEntity.status(HttpStatus.CREATED).body(auth.inscrire(body.email(), body.password()));
    }

    @PostMapping("/login")
    AuthResponse login(@Valid @RequestBody LoginRequest body) {
        return auth.connecter(body.email(), body.password());
    }

    public record MoiResponse(String id, String email, Instant createdAt) {
    }

    @GetMapping("/me")
    MoiResponse me(@AuthenticationPrincipal AuthUser user) {
        User u = auth.utilisateurCourant(user.id());
        return new MoiResponse(u.getId(), u.getEmail(), u.getCreatedAt());
    }
}
