/**
 * Mise en page des pages Connexion et Inscription : le formulaire à gauche, et à droite un panneau sombre avec un
 * réseau de points animé (dessiné sur un canvas : aucun fichier d'image à charger) et le texte de présentation.
 */
import { forwardRef, useEffect, useRef, useState } from 'react';
import { Activity, Eye, EyeOff, Sparkles, Zap } from 'lucide-react';
import { BrandWordmark } from './Brand';

// ─── Réseau de points animé ─────────────────────────────────────────────────────

interface Point { x: number; y: number; vx: number; vy: number; r: number; noeud: 0 | 1 | 2 }

const CORAIL = '255, 109, 90';
const VIOLET = '124, 92, 252';

/**
 * Des points qui dérivent lentement et se relient quand ils sont proches ; quelques-uns sont des « nœuds » corail ou
 * violets (clin d'œil aux workflows). L'animation s'arrête si l'onglet est masqué, et se réduit à une image fixe si le
 * système demande de réduire les animations.
 */
function ReseauAnime({ densite = 15000 }: { densite?: number }) {
    const ref = useRef<HTMLCanvasElement>(null);

    useEffect(() => {
        const canvas = ref.current;
        const ctx = canvas?.getContext('2d');
        if (!canvas || !ctx) return;

        const reduit = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
        let largeur = 0, hauteur = 0, points: Point[] = [], idAnim = 0;

        function creer() {
            const n = Math.min(70, Math.max(18, Math.round((largeur * hauteur) / densite)));
            points = Array.from({ length: n }, (_, i) => ({
                x: Math.random() * largeur,
                y: Math.random() * hauteur,
                vx: (Math.random() - 0.5) * 0.28,
                vy: (Math.random() - 0.5) * 0.28,
                r: 1.2 + Math.random() * 1.2,
                noeud: i % 9 === 0 ? 1 : i % 13 === 0 ? 2 : 0,
            }));
        }

        function dessiner() {
            ctx!.clearRect(0, 0, largeur, hauteur);
            const portee = Math.min(150, Math.max(90, largeur / 4));
            for (let i = 0; i < points.length; i++) {
                for (let j = i + 1; j < points.length; j++) {
                    const dx = points[i].x - points[j].x, dy = points[i].y - points[j].y;
                    const d = Math.hypot(dx, dy);
                    if (d < portee) {
                        const a = (1 - d / portee) * 0.28;
                        const accent = points[i].noeud || points[j].noeud;
                        ctx!.strokeStyle = accent ? `rgba(${accent === 1 ? CORAIL : VIOLET}, ${a * 1.6})` : `rgba(255, 255, 255, ${a * 0.55})`;
                        ctx!.lineWidth = accent ? 1.1 : 0.8;
                        ctx!.beginPath(); ctx!.moveTo(points[i].x, points[i].y); ctx!.lineTo(points[j].x, points[j].y); ctx!.stroke();
                    }
                }
            }
            for (const p of points) {
                if (p.noeud) {
                    const c = p.noeud === 1 ? CORAIL : VIOLET;
                    ctx!.fillStyle = `rgba(${c}, 0.18)`;
                    ctx!.beginPath(); ctx!.arc(p.x, p.y, 9, 0, Math.PI * 2); ctx!.fill();
                    ctx!.fillStyle = `rgba(${c}, 0.95)`;
                    ctx!.beginPath(); ctx!.arc(p.x, p.y, 3.2, 0, Math.PI * 2); ctx!.fill();
                } else {
                    ctx!.fillStyle = 'rgba(255, 255, 255, 0.55)';
                    ctx!.beginPath(); ctx!.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx!.fill();
                }
            }
        }

        function avancer() {
            for (const p of points) {
                p.x += p.vx; p.y += p.vy;
                if (p.x < -20) p.x = largeur + 20; else if (p.x > largeur + 20) p.x = -20;
                if (p.y < -20) p.y = hauteur + 20; else if (p.y > hauteur + 20) p.y = -20;
            }
            dessiner();
            idAnim = requestAnimationFrame(avancer);
        }

        function demarrer() {
            cancelAnimationFrame(idAnim);
            if (!reduit && !document.hidden) idAnim = requestAnimationFrame(avancer);
        }

        function dimensionner() {
            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            largeur = canvas!.clientWidth;
            hauteur = canvas!.clientHeight;
            canvas!.width = Math.round(largeur * dpr);
            canvas!.height = Math.round(hauteur * dpr);
            ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
            creer();
            dessiner();
            demarrer();
        }

        const observateur = new ResizeObserver(dimensionner);
        observateur.observe(canvas);
        document.addEventListener('visibilitychange', demarrer);
        return () => { cancelAnimationFrame(idAnim); observateur.disconnect(); document.removeEventListener('visibilitychange', demarrer); };
    }, [densite]);

    return <canvas ref={ref} className="absolute inset-0 w-full h-full" aria-hidden />;
}

/** Fond sombre : dégradé, halos qui dérivent et réseau de points. */
export function FondAnime({ densite }: { densite?: number }) {
    return (
        <>
            <div className="absolute inset-0 bg-gradient-to-br from-[#1B1D26] via-[#14161C] to-[#1A1530]" />
            <div className="absolute -top-32 -left-24 w-[34rem] h-[34rem] rounded-full bg-indigo-500/30 blur-[110px] animate-derive-a" />
            <div className="absolute -bottom-40 -right-24 w-[34rem] h-[34rem] rounded-full bg-violet-500/30 blur-[110px] animate-derive-b" />
            <ReseauAnime densite={densite} />
        </>
    );
}

/** Texte de présentation (le même sur grand écran et dans le bandeau des petits écrans). */
function TexteAccroche({ compact = false }: { compact?: boolean }) {
    return (
        <div className={compact ? 'relative z-10 text-center' : 'relative z-10 text-center max-w-md'}>
            <h2 className={compact ? 'text-lg font-semibold tracking-tight' : 'text-xl lg:text-2xl xl:text-3xl font-semibold tracking-tight'}>
                Vos e-mails, vos messages et vos feuilles de calcul, enfin reliés.
            </h2>
            <p className={compact ? 'mt-2 text-xs text-slate-300' : 'mt-3 text-sm xl:text-base text-slate-300'}>
                Créez des workflows avec des déclencheurs, des agents IA et des actions, sans écrire de code.
            </p>
            <ul className={compact
                ? 'mt-4 flex flex-wrap justify-center gap-x-4 gap-y-1.5 text-xs text-slate-200'
                : 'mt-6 flex flex-wrap justify-center gap-x-5 gap-y-2 text-sm text-slate-200'}>
                <li className="inline-flex items-center gap-1.5"><Zap className="w-4 h-4 text-indigo-400" /> Déclencheurs</li>
                <li className="inline-flex items-center gap-1.5"><Sparkles className="w-4 h-4 text-violet-400" /> Agents IA</li>
                <li className="inline-flex items-center gap-1.5"><Activity className="w-4 h-4 text-emerald-400" /> Suivi des exécutions</li>
            </ul>
        </div>
    );
}

function PanneauVisuel() {
    return (
        <aside className="force-clair hidden md:flex relative flex-1 overflow-hidden bg-[#14161C] text-white items-center justify-center p-8 lg:p-12" aria-hidden>
            <FondAnime />
            <TexteAccroche />
        </aside>
    );
}

// ─── Mise en page ───────────────────────────────────────────────────────────────

export default function AuthLayout({ titre, sousTitre, children, pied }: {
    titre: string;
    sousTitre: string;
    children: React.ReactNode;
    pied: React.ReactNode;
}) {
    return (
        <div className="min-h-screen flex bg-surface">
            <main className="relative overflow-hidden flex-1 md:flex-none md:w-[min(48%,640px)] flex flex-col px-6 lg:px-10 py-8">
                <div className="relative"><BrandWordmark /></div>

                {/* Écran étroit : un bandeau avec le dessin et le texte au-dessus du formulaire */}
                <div className="force-clair md:hidden relative mt-6 overflow-hidden rounded-2xl bg-[#14161C] text-white px-5 py-8" aria-hidden>
                    <FondAnime densite={9000} />
                    <TexteAccroche compact />
                </div>

                <div className="relative flex-1 flex items-center">
                    <div className="w-full max-w-sm mx-auto py-10">
                        <h1 className="text-3xl font-semibold tracking-tight text-slate-900">{titre}</h1>
                        <p className="text-sm text-slate-500 mt-2">{sousTitre}</p>
                        <div className="mt-8">{children}</div>
                        <p className="text-center text-sm text-slate-500 mt-8">{pied}</p>
                    </div>
                </div>
            </main>
            <PanneauVisuel />
        </div>
    );
}

// ─── Champs de formulaire ───────────────────────────────────────────────────────

type ChampProps = { id: string; label: string; erreur?: string } & React.InputHTMLAttributes<HTMLInputElement>;

// Les champs transmettent le « ref » de react-hook-form à l'input : sans cela, la valeur saisie n'est pas lue.
export const ChampTexte = forwardRef<HTMLInputElement, ChampProps>(function ChampTexte({ id, label, erreur, ...props }, ref) {
    return (
        <div>
            <label className="label" htmlFor={id}>{label}</label>
            <input ref={ref} id={id} className="input" aria-invalid={!!erreur} aria-describedby={erreur ? `${id}-erreur` : undefined} {...props} />
            {erreur && <p id={`${id}-erreur`} role="alert" className="text-red-600 text-xs mt-1">{erreur}</p>}
        </div>
    );
});

/** Champ mot de passe avec bouton afficher / masquer. */
export const ChampMotDePasse = forwardRef<HTMLInputElement, ChampProps & { aide?: string }>(function ChampMotDePasse({ id, label, erreur, aide, ...props }, ref) {
    const [visible, setVisible] = useState(false);
    return (
        <div>
            <label className="label" htmlFor={id}>{label}</label>
            <div className="relative">
                <input ref={ref} id={id} type={visible ? 'text' : 'password'} className="input !pr-10" aria-invalid={!!erreur}
                       aria-describedby={erreur ? `${id}-erreur` : aide ? `${id}-aide` : undefined} {...props} />
                <button type="button" onClick={() => setVisible(v => !v)}
                        aria-label={visible ? 'Masquer le mot de passe' : 'Afficher le mot de passe'} aria-pressed={visible}
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1.5 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100">
                    {visible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
            </div>
            {erreur
                ? <p id={`${id}-erreur`} role="alert" className="text-red-600 text-xs mt-1">{erreur}</p>
                : aide && <p id={`${id}-aide`} className="text-slate-500 text-xs mt-1">{aide}</p>}
        </div>
    );
});
