/**
 * Constantes et prompt pour le scénario Gmail → LLM → Sheets.
 * Partagés entre frontend (AddNodeMenu defaults) et engine (validation).
 */

export const EMAIL_REPORT_INSTRUCTIONS = `Tu analyses un email. Réponds UNIQUEMENT avec un objet JSON valide (sans markdown, sans texte avant ou après) de la forme exacte :
{"from":"expéditeur complet","subject":"sujet","date":"date de l'email","summary":"résumé en 2-3 phrases","useful":"informations utiles : montant, échéance, action demandée, lien important, etc."}
Utilise les champs from, subject, date, body ou text de l'entrée pour remplir les valeurs.
Si un champ est absent de l'email, mets une chaîne vide "".`;

/** Colonnes par défaut pour l'agent sheets_append dans le scénario email */
export const DEFAULT_SHEETS_COLUMNS: string[] = ['from', 'subject', 'date', 'summary', 'useful'];

/** Champs produits par le trigger Gmail et disponibles comme entrée */
export const GMAIL_PAYLOAD_FIELDS: string[] = [
    'from', 'to', 'subject', 'date', 'snippet', 'body', 'text',
    'body_html', 'message_id', 'thread_id', 'labels', 'internal_date',
];
