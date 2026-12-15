import { useState } from 'react';
import { toast } from 'sonner';
import { api } from '../../lib/api';
import { DEFAULT_SHEETS_COLUMNS, GMAIL_PAYLOAD_FIELDS } from '../../lib/emailReport';
import type { Credential } from '@workflow/shared';
import type { UseFormRegister, UseFormSetValue } from 'react-hook-form';

interface Props {
    credentials: Credential[];
    register: UseFormRegister<any>;
    setValue: UseFormSetValue<any>;
    credentialId?: string | null;
    spreadsheetId?: string;
    defaultColumns?: string;
}

export default function SheetsFields({
    credentials,
    register,
    setValue,
    credentialId,
    spreadsheetId,
    defaultColumns,
}: Props) {
    const [sheets, setSheets] = useState<{ id: number; title: string }[]>([]);
    const [loading, setLoading] = useState(false);
    const googleCreds = credentials.filter(c => c.type === 'google_oauth');

    async function loadSheets() {
        if (!credentialId || !spreadsheetId) {
            toast.error('Indiquez une connexion Google et l’ID du classeur');
            return;
        }
        setLoading(true);
        try {
            const data = await api.get<{ title?: string; sheets: { id: number; title: string }[] }>(
                `/oauth/google/sheets?credential_id=${encodeURIComponent(credentialId)}&spreadsheet_id=${encodeURIComponent(spreadsheetId)}`
            );
            setSheets(data.sheets || []);
            toast.success(data.title ? `Classeur : ${data.title}` : 'Feuilles chargées');
        } catch (e: any) {
            toast.error(e.message || 'Impossible de lister les feuilles');
        } finally {
            setLoading(false);
        }
    }

    return (
        <>
            <div>
                <label className="label">Connexion Google *</label>
                <select {...register('credential_id', { setValueAs: (v) => v === '' ? null : v })} className="input">
                    <option value="">-- Sélectionner un compte Google --</option>
                    {googleCreds.map(c => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                </select>
                {googleCreds.length === 0 && (
                    <p className="text-xs text-orange-600 mt-1">Connectez un compte Google dans Connexions (OAuth 2.0).</p>
                )}
            </div>
            <div>
                <label className="label">ID du classeur *</label>
                <input {...register('config.spreadsheet_id' as any)} className="input font-mono text-sm"
                    placeholder="1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgVE2upms" />
                <p className="text-xs text-slate-400 mt-0.5">
                    docs.google.com/spreadsheets/d/<strong>ID</strong>/edit
                </p>
            </div>
            <div className="flex gap-2 items-end">
                <div className="flex-1">
                    <label className="label">Nom de la feuille</label>
                    {sheets.length > 0 ? (
                        <select
                            className="input"
                            onChange={(e) => setValue('config.sheet_name' as any, e.target.value)}
                            defaultValue=""
                        >
                            <option value="">— choisir —</option>
                            {sheets.map(s => (
                                <option key={s.id} value={s.title}>{s.title}</option>
                            ))}
                        </select>
                    ) : (
                        <input {...register('config.sheet_name' as any)} className="input" placeholder="Sheet1" />
                    )}
                </div>
                <button type="button" className="btn-secondary" onClick={loadSheets} disabled={loading}>
                    {loading ? '…' : 'Lister les feuilles'}
                </button>
            </div>
            <div>
                <label className="label">Colonnes (champs de l’étape précédente)</label>
                <input
                    {...register('config.columns' as any, {
                        setValueAs: (v: string) => typeof v === 'string' ? v.split(',').map((s: string) => s.trim()).filter(Boolean) : v
                    })}
                    className="input"
                    defaultValue={defaultColumns ?? DEFAULT_SHEETS_COLUMNS.join(', ')}
                    placeholder={DEFAULT_SHEETS_COLUMNS.join(', ')}
                />
                <p className="text-xs text-slate-400 mt-0.5">
                    Après un agent IA : <code>from, subject, date, summary, useful</code>
                    <br />
                    Champs Gmail bruts disponibles : <code>{GMAIL_PAYLOAD_FIELDS.slice(0, 6).join(', ')}…</code>
                </p>
            </div>
        </>
    );
}
