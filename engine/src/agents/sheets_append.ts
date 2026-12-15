/**
 * Agent Sheets Append — une ligne par exécution via l'API Sheets v4.
 */
import { extraireIdClasseur } from '@workflow/shared';
import { ensureFreshGoogleToken, googleHttpError, type GoogleTokenData } from '../lib/googleAuth';

export interface SheetsAppendConfig {
    spreadsheet_id: string;
    sheet_name?: string;
    columns: string[];
}

export function getNestedValue(obj: Record<string, unknown>, path: string): unknown {
    if (!path) return obj;
    const parts = path.split('.');
    let current: unknown = obj;
    for (const part of parts) {
        if (current === null || current === undefined || typeof current !== 'object') return undefined;
        current = (current as Record<string, unknown>)[part];
    }
    return current;
}

export function buildSheetsRow(columns: string[], input: Record<string, unknown>): unknown[] {
    return columns.map(col => {
        const val = getNestedValue(input, col.trim());
        if (val === null || val === undefined) return '';
        if (typeof val === 'object') return JSON.stringify(val);
        return String(val);
    });
}

export async function runSheetsAppendAgent(
    config: SheetsAppendConfig,
    input: Record<string, unknown>,
    _credentialData: GoogleTokenData,
    credentialId: string
): Promise<{ spreadsheet_id: string; sheet_name: string; row: unknown[]; updated_range: string }> {
    // L'identifiant peut avoir été saisi sous forme d'adresse complète du classeur
    const classeur = extraireIdClasseur(config.spreadsheet_id);
    if (!classeur) throw new Error('spreadsheet_id est requis dans la configuration');
    if (!config.columns || config.columns.length === 0) throw new Error('columns est requis dans la configuration');

    const accessToken = await ensureFreshGoogleToken(credentialId);
    const sheetName = config.sheet_name || 'Sheet1';
    const row = buildSheetsRow(config.columns, input);

    const range = `${sheetName}!A1`;
    const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(classeur)}/values/${encodeURIComponent(range)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`;

    const res = await fetch(url, {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({ values: [row] }),
    });

    if (!res.ok) {
        const errBody = await res.text();
        const err = googleHttpError('Google Sheets', res.status, errBody);
        // Enrichir le message pour les erreurs communes
        if (res.status === 403) {
            throw new Error(`${err.message} — Vérifiez que le classeur ${classeur} est partagé avec le compte Google.`);
        }
        throw err;
    }

    const result = await res.json() as {
        updates?: { updatedRange: string; updatedRows: number };
    };

    return {
        spreadsheet_id: classeur,
        sheet_name: sheetName,
        row,
        updated_range: result.updates?.updatedRange || range,
    };
}
