/**
 * Conservation des données de l'étape précédente par un agent IA.
 *
 * Un agent IA qui classe un email ne doit pas faire disparaître l'email : la date, l'expéditeur et le sujet
 * doivent rester disponibles pour l'étape suivante (par exemple pour les écrire dans Google Sheets à côté de
 * la classification). La sortie de l'agent est donc « entrée de l'agent + résultat de l'IA », le résultat
 * de l'IA l'emportant en cas de champ de même nom.
 */

/** Champs volumineux jamais recopiés dans la sortie (l'entrée complète reste visible dans le détail de l'étape). */
const CHAMPS_EXCLUS = new Set(['body_html']);

/** Les textes plus longs sont tronqués : la sortie est enregistrée en base pour chaque exécution. */
export const LONGUEUR_MAX_TEXTE = 2000;

export function conserverEntree(entree: Record<string, unknown>): Record<string, unknown> {
    const copie: Record<string, unknown> = {};
    for (const [cle, valeur] of Object.entries(entree)) {
        if (CHAMPS_EXCLUS.has(cle)) continue;
        copie[cle] = typeof valeur === 'string' && valeur.length > LONGUEUR_MAX_TEXTE
            ? `${valeur.slice(0, LONGUEUR_MAX_TEXTE)}…`
            : valeur;
    }
    return copie;
}

/** Sortie d'un agent IA : les données conservées (sauf si désactivé) complétées par le résultat de l'IA. */
export function fusionnerSortie(
    entree: Record<string, unknown>,
    resultat: Record<string, unknown>,
    conserver: boolean,
): Record<string, unknown> {
    return conserver ? { ...conserverEntree(entree), ...resultat } : resultat;
}
