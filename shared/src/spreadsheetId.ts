/**
 * Identifiant d'un classeur Google Sheets.
 *
 * L'identifiant est la partie de l'adresse située entre « /d/ » et « /edit » :
 *   https://docs.google.com/spreadsheets/d/1AbC…xyz/edit?gid=0#gid=0   ->   1AbC…xyz
 * Il est très courant de coller l'adresse entière : on en extrait alors l'identifiant,
 * au lieu de laisser Google répondre « classeur introuvable ».
 */
export function extraireIdClasseur(saisie: string | null | undefined): string {
    const texte = (saisie ?? '').trim();
    const dansUneAdresse = /\/spreadsheets\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]+)/.exec(texte);
    return dansUneAdresse ? dansUneAdresse[1] : texte;
}
