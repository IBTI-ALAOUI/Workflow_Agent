package com.workflowagent.web;

import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.hasKey;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.workflowagent.repo.CredentialRepository;
import com.workflowagent.service.CryptoService;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

/** Credentials : stockés chiffrés, jamais renvoyés, isolés par utilisateur. */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class CredentialsApiTest {

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired CredentialRepository repo;
    @Autowired CryptoService crypto;

    private String auth;

    @BeforeEach
    void preparer() throws Exception {
        auth = "Bearer " + inscrire();
    }

    private String inscrire() throws Exception {
        String corps = "{\"email\":\"" + UUID.randomUUID() + "@test.fr\",\"password\":\"motdepasse123\"}";
        return json.readTree(mvc.perform(post("/api/auth/register").contentType(MediaType.APPLICATION_JSON).content(corps))
                .andReturn().getResponse().getContentAsString()).get("token").asText();
    }

    private String creer(String nom) throws Exception {
        return json.readTree(mvc.perform(post("/api/credentials").header("Authorization", auth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"" + nom + "\",\"type\":\"smtp\",\"data\":{\"host\":\"smtp.exemple.fr\",\"password\":\"tres-secret\"}}"))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString()).get("id").asText();
    }

    @Test
    void creerPuisListerNeRenvoieJamaisLesSecrets() throws Exception {
        String id = creer("SMTP équipe");

        String corps = mvc.perform(get("/api/credentials").header("Authorization", auth))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$", hasSize(1)))
                .andExpect(jsonPath("$[0].id", is(id)))
                .andExpect(jsonPath("$[0].name", is("SMTP équipe")))
                .andExpect(jsonPath("$[0].type", is("smtp")))
                .andExpect(jsonPath("$[0]", not(hasKey("data"))))
                .andExpect(jsonPath("$[0]", not(hasKey("encrypted_data"))))
                .andReturn().getResponse().getContentAsString();
        assertFalse(corps.contains("tres-secret"));
    }

    @Test
    void leSecretEstChiffreEnBaseEtLisibleParLeMoteur() throws Exception {
        String id = creer("SMTP");
        String stocke = repo.findById(id).orElseThrow().getEncryptedData();

        assertFalse(stocke.contains("tres-secret"), "la base ne doit contenir aucun secret en clair");
        assertEquals("tres-secret", json.readTree(crypto.dechiffrer(stocke)).get("password").asText());
    }

    @Test
    void modifierLeNomEtLesDonnees() throws Exception {
        String id = creer("Ancien nom");
        mvc.perform(patch("/api/credentials/" + id).header("Authorization", auth).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Nouveau nom\",\"data\":{\"password\":\"autre\"}}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.name", is("Nouveau nom")));

        assertEquals("autre", json.readTree(crypto.dechiffrer(repo.findById(id).orElseThrow().getEncryptedData())).get("password").asText());
    }

    @Test
    void supprimerUnCredential() throws Exception {
        String id = creer("À supprimer");
        mvc.perform(delete("/api/credentials/" + id).header("Authorization", auth)).andExpect(status().isNoContent());
        mvc.perform(get("/api/credentials").header("Authorization", auth)).andExpect(jsonPath("$", hasSize(0)));
    }

    @Test
    void chaqueUtilisateurNeVoitQueSesCredentials() throws Exception {
        String id = creer("Privé");
        String autre = "Bearer " + inscrire();

        mvc.perform(get("/api/credentials").header("Authorization", autre)).andExpect(jsonPath("$", hasSize(0)));
        mvc.perform(patch("/api/credentials/" + id).header("Authorization", autre).contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Pirate\"}")).andExpect(status().isNotFound());
        mvc.perform(delete("/api/credentials/" + id).header("Authorization", autre)).andExpect(status().isNotFound());
    }

    @Test
    void validationDesChampsEtAuthentificationRequise() throws Exception {
        mvc.perform(post("/api/credentials").header("Authorization", auth).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"\",\"type\":\"inconnu\"}"))
                .andExpect(status().isBadRequest());
        mvc.perform(post("/api/credentials").header("Authorization", auth).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Sans données\",\"type\":\"smtp\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.details.fieldErrors.data").exists());
        mvc.perform(get("/api/credentials")).andExpect(status().isUnauthorized());
    }

    @Test
    void sansConfigurationGoogleLaConnexionRevientVersLInterfaceAvecUneErreur() throws Exception {
        mvc.perform(get("/api/oauth/google/authorize").header("Authorization", auth))
                .andExpect(status().isFound())
                .andExpect(header().string("Location", containsString("/credentials?oauth_error=not_configured")));
    }
}
