import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Bell, Menu as IconeMenu, CheckCircle2, HelpCircle, Key, LineChart, Moon, Sun, PauseCircle, ShieldCheck, User, Workflow } from 'lucide-react';
import type { WorkflowGlobalStat } from '@workflow/shared';
import { api } from '../lib/api';
import { cn, formatRelative } from '../lib/utils';
import { useTheme } from '../hooks/useTheme';

const CLE_VUS = 'notifications-echecs-vus';

/** Bouton + panneau déroulant : se ferme au clic à l'extérieur et avec Échap. */
function Menu({ bouton, label, ouvert, onToggle, onClose, largeur = 'sm:w-80', children }: {
    bouton: React.ReactNode;
    label: string;
    ouvert: boolean;
    onToggle: () => void;
    onClose: () => void;
    largeur?: string;
    children: React.ReactNode;
}) {
    const ref = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!ouvert) return;
        const clic = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) onClose(); };
        const touche = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
        document.addEventListener('mousedown', clic);
        document.addEventListener('keydown', touche);
        return () => {
            document.removeEventListener('mousedown', clic);
            document.removeEventListener('keydown', touche);
        };
    }, [ouvert, onClose]);

    return (
        <div ref={ref} className="relative">
            <button type="button" onClick={onToggle} aria-label={label} aria-haspopup="menu" aria-expanded={ouvert}
                    className="relative rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2">
                {bouton}
            </button>
            {ouvert && (
                <div role="menu" className={cn('fixed left-4 right-4 top-16 z-50 sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2 rounded-xl border border-slate-200/70 bg-surface shadow-panel max-h-[calc(100vh-5rem)] overflow-y-auto', largeur)}>
                    {children}
                </div>
            )}
        </div>
    );
}

function lireVus(): number {
    try { return Number(localStorage.getItem(CLE_VUS) ?? 0) || 0; } catch { return 0; }
}

export default function TopBar({ onMenu }: { onMenu?: () => void }) {
    const [ouvert, setOuvert] = useState<'notifications' | 'aide' | null>(null);
    const [vus, setVus] = useState(lireVus);
    const { theme, toggle } = useTheme();
    const fermer = () => setOuvert(null);
    const basculer = (m: 'notifications' | 'aide') => setOuvert(o => (o === m ? null : m));

    const { data } = useQuery<WorkflowGlobalStat[]>({
        queryKey: ['monitoring-global'],
        queryFn: () => api.get('/monitoring/global'),
        retry: false,
        refetchInterval: 60_000,
    });
    const stats = Array.isArray(data) ? data : [];
    const enEchec = stats.filter(s => s.failed_runs > 0);
    const enPause = stats.filter(s => s.status === 'paused');
    const totalEchecs = stats.reduce((n, s) => n + s.failed_runs, 0);
    const nouveaux = totalEchecs > vus;
    const nombre = enEchec.length + enPause.length;

    function ouvrirNotifications() {
        basculer('notifications');
        // Le point rouge disparaît une fois les échecs consultés ; il revient si de nouveaux échecs surviennent
        setVus(totalEchecs);
        try { localStorage.setItem(CLE_VUS, String(totalEchecs)); } catch { /* stockage indisponible : sans conséquence */ }
    }

    const lien = 'flex items-center gap-2.5 px-4 py-2.5 text-sm text-navy-700 hover:bg-navy-50 hover:text-navy-900';

    return (
        <header className="flex items-center justify-between gap-3 px-4 sm:px-8 h-16">
            <div className="flex items-center gap-2 min-w-0">
                {onMenu && (
                    <button type="button" onClick={onMenu} aria-label="Ouvrir le menu"
                            className="md:hidden -ml-2 p-2 rounded-lg text-navy-700 hover:bg-navy-100">
                        <IconeMenu className="w-5 h-5" />
                    </button>
                )}
                <span className="hidden sm:flex items-center gap-2 text-sm text-navy-700">
                    <ShieldCheck className="w-4 h-4" /> Production
                </span>
            </div>

            <div className="flex items-center gap-4 sm:gap-5 text-navy-700">
                <button type="button" onClick={toggle} aria-label={theme === 'dark' ? 'Passer en mode clair' : 'Passer en mode sombre'}
                        title={theme === 'dark' ? 'Mode clair' : 'Mode sombre'}
                        className="rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2">
                    {theme === 'dark' ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
                </button>

                <Menu label="Notifications" ouvert={ouvert === 'notifications'} onToggle={ouvrirNotifications} onClose={fermer}
                      bouton={
                          <>
                              <Bell className="w-5 h-5" />
                              {nouveaux && <span className="absolute -top-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-indigo-500 ring-2 ring-navy-50" />}
                          </>
                      }>
                    <p className="px-4 pt-3 pb-2 text-sm font-semibold text-navy-900">Notifications</p>
                    {nombre === 0 ? (
                        <p className="flex items-center gap-2 px-4 pb-4 text-sm text-navy-700">
                            <CheckCircle2 className="w-4 h-4 text-emerald-600" /> Tout est en ordre.
                        </p>
                    ) : (
                        <ul className="max-h-80 overflow-y-auto pb-2">
                            {enEchec.map(s => (
                                <li key={`e-${s.id}`}>
                                    <Link to={`/workflows/${s.id}/monitoring`} onClick={fermer} className={lien} role="menuitem">
                                        <AlertTriangle className="w-4 h-4 text-indigo-600 shrink-0" />
                                        <span className="min-w-0">
                                            <span className="block truncate font-medium text-navy-900">{s.name}</span>
                                            <span className="block text-xs">
                                                {s.failed_runs} exécution(s) en échec sur {s.total_runs}
                                                {s.last_run_at ? ` · dernière ${formatRelative(s.last_run_at)}` : ''}
                                            </span>
                                        </span>
                                    </Link>
                                </li>
                            ))}
                            {enPause.map(s => (
                                <li key={`p-${s.id}`}>
                                    <Link to={`/workflows/${s.id}/editor`} onClick={fermer} className={lien} role="menuitem">
                                        <PauseCircle className="w-4 h-4 text-navy-700 shrink-0" />
                                        <span className="min-w-0">
                                            <span className="block truncate font-medium text-navy-900">{s.name}</span>
                                            <span className="block text-xs">En pause : il ne se déclenche plus</span>
                                        </span>
                                    </Link>
                                </li>
                            ))}
                        </ul>
                    )}
                </Menu>

                <Menu label="Aide" ouvert={ouvert === 'aide'} onToggle={() => basculer('aide')} onClose={fermer}
                      bouton={<HelpCircle className="w-5 h-5" />}>
                    <p className="px-4 pt-3 pb-1 text-sm font-semibold text-navy-900">Pour bien démarrer</p>
                    <ol className="px-4 pb-2 text-sm text-navy-700 list-decimal list-inside space-y-1">
                        <li>Ajoutez vos <strong>Connexions</strong> (Telegram, Google, e-mail…).</li>
                        <li>Créez un <strong>workflow</strong> : un déclencheur, puis des agents et actions.</li>
                        <li>Reliez les blocs, <strong>enregistrez</strong>, puis passez l’interrupteur sur <strong>Actif</strong>.</li>
                        <li>Suivez les résultats dans <strong>Exécutions</strong>.</li>
                    </ol>
                    <p className="px-4 pb-2 text-xs text-navy-700">
                        Dans un message, <code className="font-mono">{'{{text}}'}</code> reprend une donnée de l’étape précédente.
                    </p>
                    <div className="border-t border-slate-100 py-1">
                        <Link to="/credentials" onClick={fermer} className={lien} role="menuitem"><Key className="w-4 h-4" /> Mes connexions</Link>
                        <Link to="/workflows" onClick={fermer} className={lien} role="menuitem"><Workflow className="w-4 h-4" /> Mes workflows</Link>
                        <a href="http://localhost:5000" target="_blank" rel="noopener noreferrer" onClick={fermer} className={lien} role="menuitem">
                            <LineChart className="w-4 h-4" /> MLflow — suivi des modèles
                        </a>
                    </div>
                </Menu>

                <Link to="/profile" aria-label="Mon profil" title="Mon profil"
                      className="rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2">
                    <span className="w-10 h-10 rounded-full bg-indigo-500 text-white flex items-center justify-center">
                        <User className="w-5 h-5" />
                    </span>
                </Link>
            </div>
        </header>
    );
}
