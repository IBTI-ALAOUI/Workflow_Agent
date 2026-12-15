package com.workflowagent.web;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.servlet.resource.NoResourceFoundException;

/** Format d'erreur uniforme : { code, message, details }. */
@RestControllerAdvice
public class ApiExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(ApiExceptionHandler.class);

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record ErreurApi(String code, String message, Object details) {
    }

    @ExceptionHandler(ApiException.class)
    ResponseEntity<ErreurApi> metier(ApiException e) {
        return ResponseEntity.status(e.getStatus()).body(new ErreurApi(e.getCode(), e.getMessage(), e.getDetails()));
    }

    /** Erreurs de validation Bean Validation, regroupées par champ (même forme que zod.flatten()). */
    @ExceptionHandler(MethodArgumentNotValidException.class)
    ResponseEntity<ErreurApi> validation(MethodArgumentNotValidException e) {
        Map<String, List<String>> champs = new LinkedHashMap<>();
        e.getBindingResult().getFieldErrors().forEach(fe ->
                champs.computeIfAbsent(fe.getField(), k -> new ArrayList<>()).add(fe.getDefaultMessage()));
        return ResponseEntity.badRequest()
                .body(new ErreurApi("VALIDATION_ERROR", "Données invalides", Map.of("fieldErrors", champs)));
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    ResponseEntity<ErreurApi> corpsIllisible(HttpMessageNotReadableException e) {
        return ResponseEntity.badRequest()
                .body(new ErreurApi("INVALID_BODY", "Corps de requête JSON invalide", null));
    }

    /** Paramètre d'URL invalide (ex. status=nimportequoi, date mal formée). */
    @ExceptionHandler(MethodArgumentTypeMismatchException.class)
    ResponseEntity<ErreurApi> parametreInvalide(MethodArgumentTypeMismatchException e) {
        return ResponseEntity.badRequest().body(new ErreurApi("VALIDATION_ERROR",
                "Paramètre « " + e.getName() + " » invalide : " + e.getValue(), null));
    }

    /** Route inexistante : 404 au format uniforme (et non une erreur 500). */
    @ExceptionHandler({NoResourceFoundException.class, HttpRequestMethodNotSupportedException.class})
    ResponseEntity<ErreurApi> routeInconnue(Exception e) {
        boolean methode = e instanceof HttpRequestMethodNotSupportedException;
        return ResponseEntity.status(methode ? HttpStatus.METHOD_NOT_ALLOWED : HttpStatus.NOT_FOUND)
                .body(new ErreurApi(methode ? "METHOD_NOT_ALLOWED" : "NOT_FOUND",
                        methode ? "Méthode non autorisée" : "Route introuvable", null));
    }

    @ExceptionHandler(Exception.class)
    ResponseEntity<ErreurApi> inattendue(Exception e) {
        log.error("Erreur inattendue", e);
        return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                .body(new ErreurApi("INTERNAL_ERROR", "Une erreur inattendue est survenue", null));
    }
}
