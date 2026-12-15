/**
 * Briques de mise en page partagées par les pages de gestion (suivi, résultats, détail d'une exécution, connexions) :
 * même en-tête, mêmes sélecteurs, mêmes tuiles et mêmes états vide / erreur partout.
 */
import { Link, NavLink } from 'react-router-dom';
import { ArrowLeft, AlertTriangle } from 'lucide-react';
import { cn } from '../lib/utils';

/** En-tête d'une page : retour, titre, sous-titre, actions à droite. */
export function PageHeader({ titre, sousTitre, retour, retourLabel = 'Retour', actions, children }: {
    titre: React.ReactNode;
    sousTitre?: React.ReactNode;
    retour?: string;
    retourLabel?: string;
    actions?: React.ReactNode;
    children?: React.ReactNode;
}) {
    return (
        <header className="mb-6">
            <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
                <div className="flex items-start gap-2 min-w-0">
                    {retour && (
                        <Link to={retour} aria-label={retourLabel} title={retourLabel}
                              className="mt-0.5 -ml-2 p-2 rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900">
                            <ArrowLeft className="w-4 h-4" />
                        </Link>
                    )}
                    <div className="min-w-0">
                        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 break-words">{titre}</h1>
                        {sousTitre && <p className="text-sm text-slate-500 mt-1">{sousTitre}</p>}
                    </div>
                </div>
                {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
            </div>
            {children && <div className="mt-4">{children}</div>}
        </header>
    );
}

/** Onglets de navigation d'un workflow (mêmes sections que dans l'éditeur). */
export function OngletsWorkflow({ workflowId, courant, resultats = true }: {
    workflowId?: string;
    courant: 'editeur' | 'executions' | 'resultats';
    resultats?: boolean;
}) {
    const onglets = [
        { id: 'editeur', label: 'Éditeur', to: `/workflows/${workflowId}/editor` },
        { id: 'executions', label: 'Exécutions', to: `/workflows/${workflowId}/monitoring` },
        ...(resultats ? [{ id: 'resultats', label: 'Résultats', to: `/workflows/${workflowId}/results` }] : []),
    ];
    return (
        <nav aria-label="Sections du workflow" className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1 text-[13px] font-medium">
            {onglets.map(o => o.id === courant ? (
                <span key={o.id} aria-current="page" className="px-3 py-1 rounded-md bg-surface text-slate-900 shadow-sm">{o.label}</span>
            ) : (
                <NavLink key={o.id} to={o.to} className="px-3 py-1 rounded-md text-slate-600 hover:text-slate-900">{o.label}</NavLink>
            ))}
        </nav>
    );
}

/** Sélecteur à choix unique (période, filtre de logs…). */
export function Segmented<T extends string>({ options, value, onChange, label, sombre }: {
    options: { value: T; label: string }[];
    value: T;
    onChange: (v: T) => void;
    label: string;
    sombre?: boolean;
}) {
    return (
        <div role="radiogroup" aria-label={label}
             className={cn('inline-flex items-center gap-1 rounded-lg p-1 text-[13px] font-medium', sombre ? 'bg-white/10' : 'bg-slate-100')}>
            {options.map(o => {
                const actif = o.value === value;
                return (
                    <button key={o.value} type="button" role="radio" aria-checked={actif} onClick={() => onChange(o.value)}
                            className={cn(
                                'px-3 py-1 rounded-md transition-colors duration-150',
                                actif
                                    ? (sombre ? 'bg-white/20 text-white' : 'bg-surface text-slate-900 shadow-sm')
                                    : (sombre ? 'text-slate-300 hover:text-white' : 'text-slate-600 hover:text-slate-900')
                            )}>
                        {o.label}
                    </button>
                );
            })}
        </div>
    );
}

/** Tuile de statistique : libellé discret, valeur en grand. */
export function StatTile({ label, children, ton }: { label: string; children: React.ReactNode; ton?: 'ok' | 'erreur' }) {
    return (
        <div className="card p-4">
            <p className="text-xs font-medium text-slate-500">{label}</p>
            <div className={cn('mt-1 text-2xl font-semibold tracking-tight tabular-nums',
                ton === 'erreur' ? 'text-red-600' : ton === 'ok' ? 'text-emerald-600' : 'text-slate-900')}>
                {children}
            </div>
        </div>
    );
}

export function StatTileSquelette() {
    return <div className="card p-4 h-[88px] animate-pulse" aria-hidden><div className="h-3 w-20 rounded bg-slate-200" /><div className="h-6 w-14 rounded bg-slate-200 mt-3" /></div>;
}

/** Section : carte avec un titre (et une action facultative) séparé du contenu par un filet. */
export function Section({ titre, action, children, plein = false, className }: {
    titre: React.ReactNode;
    action?: React.ReactNode;
    children: React.ReactNode;
    /** Contenu sans marge interne (tableaux, listes). */
    plein?: boolean;
    className?: string;
}) {
    return (
        <section className={cn('card', className)}>
            <div className="px-5 py-3.5 border-b border-slate-200/70 flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-sm font-semibold text-slate-900">{titre}</h2>
                {action}
            </div>
            <div className={plein ? '' : 'p-5'}>{children}</div>
        </section>
    );
}

/** État vide : explique quoi faire plutôt que d'afficher du vide. */
export function EtatVide({ icone: Icone, titre, texte, action }: {
    icone: React.ElementType;
    titre: string;
    texte?: React.ReactNode;
    action?: React.ReactNode;
}) {
    return (
        <div className="px-6 py-10 text-center">
            <span className="mx-auto mb-3 grid place-items-center w-10 h-10 rounded-full bg-slate-100 text-slate-500" aria-hidden>
                <Icone className="w-5 h-5" />
            </span>
            <p className="font-medium text-slate-900">{titre}</p>
            {texte && <p className="text-sm text-slate-500 mt-1 max-w-md mx-auto">{texte}</p>}
            {action && <div className="mt-4">{action}</div>}
        </div>
    );
}

/** Message d'erreur : dit ce qui s'est passé, sans décor. */
export function Alerte({ titre, children, className }: { titre?: string; children: React.ReactNode; className?: string }) {
    return (
        <div role="alert" className={cn('rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 flex gap-3', className)}>
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden />
            <div className="min-w-0">
                {titre && <p className="font-medium">{titre}</p>}
                <div className="break-words">{children}</div>
            </div>
        </div>
    );
}
