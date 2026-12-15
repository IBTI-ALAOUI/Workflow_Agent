package com.workflowagent.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.List;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

/** Lit l'en-tête « Authorization: Bearer <jwt> » et authentifie la requête. */
@Component
public class JwtAuthFilter extends OncePerRequestFilter {

    private final JwtService jwtService;

    public JwtAuthFilter(JwtService jwtService) {
        this.jwtService = jwtService;
    }

    private static boolean accepteJetonEnParametre(String uri) {
        return uri.startsWith("/api/sse/") || uri.equals("/api/oauth/google/authorize");
    }

    @Override
    protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain)
            throws ServletException, IOException {
        String entete = req.getHeader("Authorization");
        String token = null;
        if (entete != null && entete.startsWith("Bearer ")) {
            token = entete.substring(7);
        } else if (accepteJetonEnParametre(req.getRequestURI())) {
            // EventSource (SSE) et les redirections du navigateur ne peuvent pas envoyer d'en-tête :
            // jeton accepté en paramètre, pour ces routes seulement
            token = req.getParameter("token");
        }
        if (token != null) {
            jwtService.verifier(token).ifPresent(user -> {
                var auth = new UsernamePasswordAuthenticationToken(user, null, List.of());
                SecurityContextHolder.getContext().setAuthentication(auth);
            });
        }
        chain.doFilter(req, res);
    }
}
