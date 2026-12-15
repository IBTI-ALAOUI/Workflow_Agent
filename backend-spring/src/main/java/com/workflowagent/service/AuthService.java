package com.workflowagent.service;

import com.workflowagent.domain.User;
import com.workflowagent.dto.AuthDtos.AuthResponse;
import com.workflowagent.dto.AuthDtos.UserInfo;
import com.workflowagent.repo.UserRepository;
import com.workflowagent.security.AuthUser;
import com.workflowagent.security.JwtService;
import com.workflowagent.web.ApiException;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AuthService {

    private final UserRepository users;
    private final PasswordEncoder encoder;
    private final JwtService jwt;

    public AuthService(UserRepository users, PasswordEncoder encoder, JwtService jwt) {
        this.users = users;
        this.encoder = encoder;
        this.jwt = jwt;
    }

    @Transactional
    public AuthResponse inscrire(String email, String motDePasse) {
        if (users.findByEmail(email).isPresent()) {
            throw new ApiException(HttpStatus.CONFLICT, "EMAIL_TAKEN", "Cet email est déjà utilisé");
        }
        User user = new User();
        user.setEmail(email);
        user.setPasswordHash(encoder.encode(motDePasse));
        users.save(user);
        return reponse(user);
    }

    @Transactional(readOnly = true)
    public AuthResponse connecter(String email, String motDePasse) {
        // Même message d'erreur pour email inconnu et mot de passe faux : pas de fuite d'information
        User user = users.findByEmail(email)
                .filter(u -> encoder.matches(motDePasse, u.getPasswordHash()))
                .orElseThrow(() -> new ApiException(HttpStatus.UNAUTHORIZED,
                        "INVALID_CREDENTIALS", "Email ou mot de passe incorrect"));
        return reponse(user);
    }

    @Transactional(readOnly = true)
    public User utilisateurCourant(String id) {
        return users.findById(id).orElseThrow(() -> ApiException.notFound("Utilisateur introuvable"));
    }

    private AuthResponse reponse(User user) {
        String token = jwt.generer(new AuthUser(user.getId(), user.getEmail()));
        return new AuthResponse(token, new UserInfo(user.getId(), user.getEmail()));
    }
}
