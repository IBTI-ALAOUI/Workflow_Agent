package com.workflowagent.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import org.junit.jupiter.api.Test;

class CryptoServiceTest {

    private final CryptoService crypto = new CryptoService("cle-de-chiffrement-de-test");

    @Test
    void chiffrerPuisDechiffrerRendLeTexteOriginal() {
        String clair = "{\"access_token\":\"ya29.secret\",\"refresh_token\":\"1//abc\"}";
        String chiffre = crypto.chiffrer(clair);

        assertFalse(chiffre.contains("ya29"), "le secret ne doit pas apparaître en clair");
        assertEquals(clair, crypto.dechiffrer(chiffre));
    }

    @Test
    void chaqueChiffrementUtiliseUnVecteurInitialDifferent() {
        assertNotEquals(crypto.chiffrer("meme texte"), crypto.chiffrer("meme texte"));
    }

    @Test
    void leFormatEstIvPuisTagPuisDonneesEnHexadecimal() {
        String[] parties = crypto.chiffrer("x").split(":");
        assertEquals(3, parties.length);
        assertEquals(32, parties[0].length());   // IV de 16 octets
        assertEquals(32, parties[1].length());   // tag de 16 octets
    }

    /** Valeur produite par le moteur Node (engine/src/lib/crypto.ts) avec la même clé : les deux doivent s'entendre. */
    @Test
    void dechiffreUnSecretChiffreParLeMoteurNode() {
        String deNode = "000102030405060708090a0b0c0d0e0f:c6a71b0a87303b0c6f85c914b3099d0e:6632abb26f7289b9b8b981acacee01fbeb0d";
        assertEquals("{\"token\":\"abc-é\"}", crypto.dechiffrer(deNode));
    }

    @Test
    void refuseUneCleDifferenteOuDesDonneesAlterees() {
        String chiffre = crypto.chiffrer("secret");
        assertThrows(IllegalStateException.class, () -> new CryptoService("autre-cle").dechiffrer(chiffre));

        String[] p = chiffre.split(":");
        String altere = p[0] + ":" + p[1] + ":" + (p[2].charAt(0) == '0' ? "1" : "0") + p[2].substring(1);
        assertThrows(IllegalStateException.class, () -> crypto.dechiffrer(altere));
        assertThrows(IllegalStateException.class, () -> crypto.dechiffrer("pas-un-format-valide"));
    }

    @Test
    void refuseUneCleVide() {
        assertThrows(IllegalStateException.class, () -> new CryptoService("  "));
    }
}
