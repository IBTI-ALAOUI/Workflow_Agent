package com.workflowagent.service;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.HexFormat;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

/**
 * Chiffrement des secrets en base : AES-256-GCM, clé = SHA-256(ENCRYPTION_KEY).
 * Format identique à celui du moteur Node (engine/src/lib/crypto.ts) : « iv:tag:données » en hexadécimal,
 * pour que les deux processus lisent les mêmes credentials.
 */
@Service
public class CryptoService {

    private static final int LONGUEUR_IV = 16;
    private static final int LONGUEUR_TAG = 16;

    private final SecretKeySpec cle;
    private final SecureRandom alea = new SecureRandom();

    public CryptoService(@Value("${app.encryption-key}") String secret) {
        if (secret == null || secret.isBlank()) {
            throw new IllegalStateException("ENCRYPTION_KEY est requise pour chiffrer les credentials");
        }
        try {
            byte[] empreinte = MessageDigest.getInstance("SHA-256").digest(secret.getBytes(StandardCharsets.UTF_8));
            this.cle = new SecretKeySpec(empreinte, "AES");
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("SHA-256 indisponible", e);
        }
    }

    public String chiffrer(String clair) {
        try {
            byte[] iv = new byte[LONGUEUR_IV];
            alea.nextBytes(iv);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, cle, new GCMParameterSpec(LONGUEUR_TAG * 8, iv));
            byte[] sortie = cipher.doFinal(clair.getBytes(StandardCharsets.UTF_8));   // données puis tag
            int finDonnees = sortie.length - LONGUEUR_TAG;
            HexFormat hex = HexFormat.of();
            return hex.formatHex(iv) + ":" + hex.formatHex(sortie, finDonnees, sortie.length) + ":"
                    + hex.formatHex(sortie, 0, finDonnees);
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("Chiffrement impossible", e);
        }
    }

    public String dechiffrer(String chiffre) {
        try {
            String[] parties = chiffre.split(":");
            if (parties.length != 3) throw new IllegalArgumentException("Format de secret invalide");
            HexFormat hex = HexFormat.of();
            byte[] iv = hex.parseHex(parties[0]);
            byte[] tag = hex.parseHex(parties[1]);
            byte[] donnees = hex.parseHex(parties[2]);
            byte[] entree = new byte[donnees.length + tag.length];   // Java attend données puis tag
            System.arraycopy(donnees, 0, entree, 0, donnees.length);
            System.arraycopy(tag, 0, entree, donnees.length, tag.length);

            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, cle, new GCMParameterSpec(LONGUEUR_TAG * 8, iv));
            return new String(cipher.doFinal(entree), StandardCharsets.UTF_8);
        } catch (GeneralSecurityException | IllegalArgumentException e) {
            // Clé incorrecte, données altérées ou format inattendu : on ne détaille jamais le contenu
            throw new IllegalStateException("Impossible de déchiffrer ce credential", e);
        }
    }
}
