import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
    return twMerge(clsx(inputs));
}

export function formatDuration(ms: number | null | undefined): string {
    if (ms == null) return '—';
    if (ms < 1000) return `${ms}ms`;
    if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
    const m = Math.floor(ms / 60_000);
    const s = Math.floor((ms % 60_000) / 1000);
    return `${m}m ${s}s`;
}

export function formatDate(d: string | null | undefined): string {
    if (!d) return '—';
    return new Date(d).toLocaleString('fr-FR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    });
}

export function formatRelative(d: string | null | undefined): string {
    if (!d) return '—';
    const diff = Date.now() - new Date(d).getTime();
    if (diff < 60_000) return 'à l\'instant';
    if (diff < 3_600_000) return `il y a ${Math.floor(diff / 60_000)} min`;
    if (diff < 86_400_000) return `il y a ${Math.floor(diff / 3_600_000)} h`;
    return formatDate(d);
}

export const STATUS_LABELS: Record<string, string> = {
    draft: 'Brouillon',
    active: 'Actif',
    paused: 'En pause',
    queued: 'En attente',
    running: 'En cours',
    success: 'Succès',
    failed: 'Échoué',
    partial: 'Partiel',
    pending: 'En attente',
    skipped: 'Ignoré',
    info: 'Info',
    warn: 'Avertissement',
    error: 'Erreur',
};

export const STATUS_COLORS: Record<string, string> = {
    draft: 'badge-gray',
    active: 'badge-green',
    paused: 'badge-yellow',
    queued: 'badge-blue',
    running: 'badge-blue',
    success: 'badge-green',
    failed: 'badge-red',
    partial: 'badge-yellow',
    pending: 'badge-gray',
    skipped: 'badge-gray',
};

export const AGENT_TYPE_LABELS: Record<string, string> = {
    llm: 'LLM',
    http_request: 'Requête HTTP',
    send_telegram: 'Envoyer Telegram',
    send_email: 'Envoyer Email',
    condition: 'Condition',
    transform: 'Transformer',
    sheets_append: 'Google Sheets',
};

export const TRIGGER_TYPE_LABELS: Record<string, string> = {
    telegram: 'Telegram',
    email_imap: 'Email IMAP',
    webhook: 'Webhook',
    schedule: 'Planification',
    gmail: 'Gmail',
    google_sheets: 'Google Sheets',
};
