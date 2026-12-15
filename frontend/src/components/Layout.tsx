import { useEffect, useState } from 'react';
import { Outlet, NavLink, useNavigate, useLocation } from 'react-router-dom';
import { LayoutDashboard, Workflow, Key, LogOut, User, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react';
import { logout, getStoredUser } from '../hooks/useAuth';
import { cn } from '../lib/utils';
import { BrandMark, BrandWordmark } from './Brand';
import TopBar from './TopBar';

const CLE_MENU = 'menu-compact';

const NAV_ITEMS = [
    { to: '/dashboard', icon: LayoutDashboard, label: 'Tableau de bord' },
    { to: '/workflows', icon: Workflow, label: 'Workflows' },
    { to: '/credentials', icon: Key, label: 'Connexions' },
];

function lireCompact(): boolean {
    try { return localStorage.getItem(CLE_MENU) === '1'; } catch { return false; }
}

/** Contenu du menu : étendu (icône + texte) ou compact (icônes seules, libellés en infobulle). */
function Menu({ compact, onNavigate, onLogout, onToggle }: {
    compact: boolean;
    onNavigate?: () => void;
    onLogout: () => void;
    onToggle?: () => void;
}) {
    const location = useLocation();
    const user = getStoredUser();

    return (
        <>
            <div className={cn('flex items-center', compact ? 'justify-center py-5' : 'px-5 py-6')}>
                {compact ? <BrandMark size={36} /> : <BrandWordmark light />}
            </div>

            <nav className={cn('flex-1 space-y-1', compact ? 'px-2' : 'px-3')} aria-label="Navigation principale">
                {NAV_ITEMS.map(({ to, icon: Icon, label }) => (
                    <NavLink
                        key={to}
                        to={to}
                        onClick={onNavigate}
                        title={compact ? label : undefined}
                        aria-label={compact ? label : undefined}
                        className={({ isActive }) =>
                            cn(
                                'flex items-center rounded-lg text-sm font-medium transition-colors duration-150',
                                compact ? 'justify-center h-10' : 'gap-3 px-3 py-2.5',
                                isActive || (to === '/credentials' && location.pathname === '/connexions')
                                    ? 'bg-indigo-50 text-indigo-700'
                                    : 'text-navy-700 hover:bg-navy-100 hover:text-navy-900'
                            )
                        }
                    >
                        <Icon className="w-[18px] h-[18px] shrink-0" />
                        {!compact && label}
                    </NavLink>
                ))}
            </nav>

            <div className={cn('border-t border-slate-200/70 space-y-1', compact ? 'p-2' : 'p-3')}>
                {!compact && user?.email && (
                    <div className="flex items-center gap-2.5 px-3 pb-1">
                        <span className="w-8 h-8 rounded-full bg-indigo-50 text-indigo-700 flex items-center justify-center shrink-0">
                            <User className="w-4 h-4" />
                        </span>
                        <p className="text-xs text-navy-900 truncate">{user.email}</p>
                    </div>
                )}
                {onToggle && (
                    <button
                        onClick={onToggle}
                        title={compact ? 'Étendre le menu' : 'Réduire le menu'}
                        aria-label={compact ? 'Étendre le menu' : 'Réduire le menu'}
                        className={cn(
                            'hidden md:flex items-center rounded-lg text-sm font-medium text-navy-700 hover:bg-navy-100 hover:text-navy-900 transition-colors duration-150 w-full',
                            compact ? 'justify-center h-10' : 'gap-3 px-3 py-2.5'
                        )}
                    >
                        {compact ? <PanelLeftOpen className="w-[18px] h-[18px]" /> : <PanelLeftClose className="w-[18px] h-[18px]" />}
                        {!compact && 'Réduire le menu'}
                    </button>
                )}
                <button
                    onClick={onLogout}
                    title={compact ? 'Déconnexion' : undefined}
                    aria-label={compact ? 'Déconnexion' : undefined}
                    className={cn(
                        'flex items-center rounded-lg text-sm font-medium text-navy-700 hover:bg-navy-100 hover:text-navy-900 transition-colors duration-150 w-full',
                        compact ? 'justify-center h-10' : 'gap-3 px-3 py-2.5'
                    )}
                >
                    <LogOut className="w-[18px] h-[18px] shrink-0" />
                    {!compact && 'Déconnexion'}
                </button>
            </div>
        </>
    );
}

export default function Layout() {
    const navigate = useNavigate();
    const location = useLocation();
    const isEditor = location.pathname.includes('/editor');
    const [replie, setReplie] = useState(lireCompact);
    const [tiroir, setTiroir] = useState(false);

    // L'éditeur laisse toute la place au canvas : menu compact ; ailleurs, le choix de l'utilisateur
    const compact = isEditor || replie;

    // Le tiroir mobile se ferme à chaque changement de page, et avec Échap
    useEffect(() => { setTiroir(false); }, [location.pathname]);
    useEffect(() => {
        if (!tiroir) return;
        const touche = (e: KeyboardEvent) => { if (e.key === 'Escape') setTiroir(false); };
        document.addEventListener('keydown', touche);
        return () => document.removeEventListener('keydown', touche);
    }, [tiroir]);

    function basculerCompact() {
        const suivant = !replie;
        setReplie(suivant);
        try { localStorage.setItem(CLE_MENU, suivant ? '1' : '0'); } catch { /* préférence non mémorisée */ }
    }

    function handleLogout() {
        logout();
        navigate('/login');
    }

    return (
        <div className="flex h-screen bg-navy-50">
            {/* Menu fixe (écrans moyens et grands) */}
            <aside
                className={cn(
                    'hidden md:flex flex-col shrink-0 bg-surface border-r border-slate-200/70 text-navy-700 transition-[width] duration-200',
                    compact ? 'w-16' : 'w-60'
                )}
            >
                <Menu compact={compact} onLogout={handleLogout} onToggle={isEditor ? undefined : basculerCompact} />
            </aside>

            {/* Tiroir (mobile) */}
            {tiroir && (
                <div className="fixed inset-0 z-40 md:hidden" role="dialog" aria-modal="true" aria-label="Menu">
                    <div className="absolute inset-0 bg-navy-950/40" onClick={() => setTiroir(false)} aria-hidden />
                    <aside className="absolute inset-y-0 left-0 w-72 max-w-[85%] flex flex-col bg-surface shadow-panel text-navy-700">
                        <button
                            onClick={() => setTiroir(false)}
                            className="absolute top-4 right-3 p-2 rounded-lg text-navy-700 hover:bg-navy-100"
                            aria-label="Fermer le menu"
                        >
                            <X className="w-5 h-5" />
                        </button>
                        <Menu compact={false} onNavigate={() => setTiroir(false)} onLogout={handleLogout} />
                    </aside>
                </div>
            )}

            <main className={cn('flex-1 min-w-0', isEditor ? 'overflow-hidden' : 'overflow-auto')}>
                {!isEditor && <TopBar onMenu={() => setTiroir(true)} />}
                <Outlet />
            </main>
        </div>
    );
}
