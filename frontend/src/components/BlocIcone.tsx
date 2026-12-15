import {
    ClipboardList, Clock, Cpu, Database, GitBranch, Globe, Inbox, Send, Shuffle, Sparkles,
} from 'lucide-react';

/** Logos de marque (SVG simplifiés, 24×24), pour reconnaître d'un coup d'œil Gmail, Telegram et Google Sheets. */
function LogoTelegram({ className }: { className?: string }) {
    return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden>
            <circle cx="12" cy="12" r="11" fill="#2AABEE" />
            <path fill="#fff" d="M5.5 11.9l11.3-4.4c.5-.2 1 .1.8.9l-1.9 9c-.1.6-.5.8-1 .5l-2.9-2.1-1.4 1.4c-.2.2-.3.3-.6.3l.2-3 5.5-5c.2-.2 0-.3-.4-.1l-6.8 4.3-2.9-.9c-.6-.2-.6-.6.1-.9z" />
        </svg>
    );
}

function LogoGmail({ className }: { className?: string }) {
    return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden>
            <path fill="#4285F4" d="M3.5 19H6.5V10.4L2 7v10.5A1.5 1.5 0 0 0 3.5 19Z" />
            <path fill="#34A853" d="M17.5 19h3a1.5 1.5 0 0 0 1.5-1.5V7l-4.5 3.4V19Z" />
            <path fill="#FBBC04" d="M17.5 5.5v4.9L22 7V6a2 2 0 0 0-3.2-1.6l-1.3 1.1Z" />
            <path fill="#EA4335" d="M6.5 10.4V5.5L12 9.6l5.5-4.1v4.9L12 14.5l-5.5-4.1Z" />
            <path fill="#C5221F" d="M2 6v1l4.5 3.4V5.5L5.2 4.4A2 2 0 0 0 2 6Z" />
        </svg>
    );
}

function LogoSheets({ className }: { className?: string }) {
    return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden>
            <path fill="#0F9D58" d="M14 2H6.5A1.5 1.5 0 0 0 5 3.5v17A1.5 1.5 0 0 0 6.5 22h11a1.5 1.5 0 0 0 1.5-1.5V7l-5-5Z" />
            <path fill="#87CEAC" d="M14 2v4a1 1 0 0 0 1 1h4l-5-5Z" />
            <rect x="8" y="11" width="8" height="6" fill="#fff" />
            <path stroke="#0F9D58" strokeWidth="1" d="M8 13h8M8 15h8M11.5 11v6" />
        </svg>
    );
}

const LOGOS: Record<string, (p: { className?: string }) => JSX.Element> = {
    telegram: LogoTelegram,
    send_telegram: LogoTelegram,
    gmail: LogoGmail,
    google_sheets: LogoSheets,
    sheets_append: LogoSheets,
};

const ICONES_GENERIQUES: Record<string, typeof Send> = {
    webhook: ClipboardList,
    schedule: Clock,
    email_imap: Inbox,
    send_email: Send,
    llm: Sparkles,
    condition: GitBranch,
    transform: Shuffle,
    set_data: Database,
    http_request: Globe,
    ml_prediction: Cpu,
};

/** Teinte de la pastille des blocs sans logo de marque : une couleur par type, pour les distinguer d'un coup d'œil. */
const TEINTES: Record<string, string> = {
    webhook: 'bg-indigo-100 text-indigo-700',
    schedule: 'bg-amber-100 text-amber-700',
    email_imap: 'bg-teal-100 text-teal-700',
    send_email: 'bg-emerald-100 text-emerald-700',
    llm: 'bg-violet-100 text-violet-700',
    condition: 'bg-yellow-100 text-yellow-700',
    transform: 'bg-fuchsia-100 text-fuchsia-700',
    set_data: 'bg-slate-200 text-slate-700',
    http_request: 'bg-orange-100 text-orange-700',
    ml_prediction: 'bg-rose-100 text-rose-700',
};

/** Classes de la pastille qui contient l'icône : fond blanc pour un logo de marque, teinte propre au type sinon. */
export const pastille = (type: string): string =>
    aUnLogo(type) ? 'bg-white border border-slate-200' : TEINTES[type] ?? 'bg-slate-100 text-slate-600';

/** Vrai si le type a un logo de marque (à afficher sur fond blanc, sans teinte). */
export const aUnLogo = (type: string): boolean => type in LOGOS;

/** Logo de marque si le type en a un, sinon l'icône générique de l'application. */
export function BlocIcone({ type, className = 'w-4 h-4' }: { type: string; className?: string }) {
    const Logo = LOGOS[type];
    if (Logo) return <Logo className={className} />;
    const Icone = ICONES_GENERIQUES[type] ?? Globe;
    return <Icone className={className} />;
}
