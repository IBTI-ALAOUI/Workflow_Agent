/**
 * Page d'accueil publique : explique ce que fait l'application avant la connexion.
 * Contenu : ce que sont les blocs, comment on construit un workflow, quelques exemples réels et les atouts du produit.
 */
import { Link } from 'react-router-dom';
import { Activity, ArrowRight, Cpu, ShieldCheck } from 'lucide-react';
import { BrandWordmark } from '../components/Brand';
import { FondAnime } from '../components/AuthLayout';
import { BlocIcone, aUnLogo, pastille } from '../components/BlocIcone';
import { cn } from '../lib/utils';

// ─── Données de la page ────────────────────────────────────────────────────────

const DECLENCHEURS = [
    { type: 'gmail', nom: 'Gmail' }, { type: 'telegram', nom: 'Telegram' }, { type: 'webhook', nom: 'Formulaire' },
    { type: 'schedule', nom: 'Planification' }, { type: 'google_sheets', nom: 'Google Sheets' }, { type: 'email_imap', nom: 'Email IMAP' },
];
const ACTIONS = [
    { type: 'send_telegram', nom: 'Envoyer Telegram' }, { type: 'send_email', nom: 'Envoyer un e-mail' }, { type: 'sheets_append', nom: 'Ajouter à Sheets' },
    { type: 'http_request', nom: 'Requête HTTP' }, { type: 'ml_prediction', nom: 'Prédiction ML' },
];

const ETAPES = [
    { titre: 'Connectez vos services', texte: 'Ajoutez Gmail, Telegram, un compte e-mail ou une clé d’IA. Les jetons sont chiffrés avant d’être stockés.' },
    { titre: 'Dessinez votre workflow', texte: 'Glissez des blocs sur le canvas et reliez-les. Une condition choisit la branche à suivre selon le résultat.' },
    { titre: 'Activez-le', texte: 'Un interrupteur suffit. Le moteur surveille vos sources en continu et lance le workflow au bon moment.' },
    { titre: 'Suivez les résultats', texte: 'Historique, logs en temps réel et détail de chaque étape, avec le message exact en cas d’erreur.' },
];

const EXEMPLES = [
    { titre: 'Résumé des e-mails sur Telegram', texte: 'Chaque nouvel e-mail est résumé par l’IA en deux phrases, puis envoyé sur votre téléphone.', blocs: ['gmail', 'llm', 'send_telegram'] },
    { titre: 'Tri des e-mails dans Google Sheets', texte: 'L’IA classe chaque e-mail par importance et par catégorie ; une condition le range dans la bonne feuille.', blocs: ['gmail', 'llm', 'condition', 'sheets_append'] },
    { titre: 'Bot Telegram avec IA', texte: 'Votre bot répond aux messages grâce à un agent IA, sans que vous écriviez une ligne de code.', blocs: ['telegram', 'llm', 'send_telegram'] },
    { titre: 'E-mail à heure fixe', texte: 'Une planification envoie un rappel chaque matin, ou un e-mail à plusieurs personnes depuis un formulaire.', blocs: ['schedule', 'send_email'] },
];

const ATOUTS = [
    { icone: ShieldCheck, titre: 'Vos accès restent privés', texte: 'Connexion Google par OAuth, jetons chiffrés (AES-256-GCM) côté serveur, jamais écrits dans les logs.' },
    { icone: Activity, titre: 'Chaque exécution est visible', texte: 'Statut, durée, entrées et sorties de chaque étape, nouvelle tentative en un clic.' },
    { icone: Cpu, titre: 'Du machine learning dans le workflow', texte: 'Un bloc de prédiction appelle votre modèle, dont les entraînements sont suivis avec MLflow.' },
];

// ─── Éléments ──────────────────────────────────────────────────────────────────

function PuceBloc({ type, nom }: { type: string; nom: string }) {
    return (
        <li className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-surface pl-1.5 pr-3 py-1.5 text-sm text-slate-800">
            <span className={cn('w-6 h-6 rounded-md flex items-center justify-center shrink-0', pastille(type))}>
                <BlocIcone type={type} className={aUnLogo(type) ? 'w-4 h-4' : 'w-3.5 h-3.5'} />
            </span>
            {nom}
        </li>
    );
}

function BoutonsAction({ clair = false }: { clair?: boolean }) {
    return (
        <div className="flex flex-wrap items-center gap-3">
            <Link to="/register" className="btn-primary !px-5 !py-2.5">
                Commencer <ArrowRight className="w-4 h-4" aria-hidden />
            </Link>
            <Link to="/login" className={cn('btn !px-5 !py-2.5 border', clair
                ? 'border-white/25 text-white hover:bg-white/10'
                : 'border-slate-300 text-slate-800 hover:bg-slate-100')}>
                Se connecter
            </Link>
        </div>
    );
}

// ─── Page ──────────────────────────────────────────────────────────────────────

export default function LandingPage() {
    return (
        <div className="min-h-screen bg-surface text-slate-900">
            {/* Héros : fond sombre animé, le même univers que la connexion */}
            <header className="force-clair relative overflow-hidden bg-[#14161C] text-white">
                <FondAnime densite={14000} />
                <div className="relative z-10 max-w-6xl mx-auto px-6">
                    <nav className="flex items-center justify-between py-5" aria-label="Navigation principale">
                        <div className="[&_p]:text-white [&_p:last-child]:text-slate-400"><BrandWordmark light /></div>
                        <div className="flex items-center gap-1 sm:gap-2">
                            <a href="#blocs" className="hidden md:inline-block px-3 py-2 text-sm text-slate-300 hover:text-white">Les blocs</a>
                            <a href="#etapes" className="hidden md:inline-block px-3 py-2 text-sm text-slate-300 hover:text-white">Comment ça marche</a>
                            <a href="#exemples" className="hidden md:inline-block px-3 py-2 text-sm text-slate-300 hover:text-white">Exemples</a>
                            <Link to="/login" className="px-3 py-2 text-sm text-slate-200 hover:text-white">Connexion</Link>
                            <Link to="/register" className="btn-primary btn-sm !px-4">Commencer</Link>
                        </div>
                    </nav>

                    <div className="py-16 sm:py-24 lg:py-28 max-w-3xl">
                        <h1 className="text-4xl sm:text-5xl lg:text-6xl font-semibold tracking-tight leading-[1.05]">
                            Automatisez vos e-mails, vos messages et vos feuilles de calcul.
                        </h1>
                        <p className="mt-6 text-base sm:text-lg text-slate-300 max-w-2xl">
                            Nodus relie vos services avec des déclencheurs, des agents IA et des actions. Vous dessinez le workflow,
                            il s’exécute tout seul, et vous suivez chaque exécution. Aucun code à écrire.
                        </p>
                        <div className="mt-8"><BoutonsAction clair /></div>
                    </div>
                </div>
            </header>

            <main>
                {/* Les blocs */}
                <section id="blocs" className="max-w-6xl mx-auto px-6 py-16 sm:py-20 scroll-mt-4">
                    <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight max-w-2xl">Trois types de blocs, un seul schéma</h2>
                    <p className="mt-3 text-slate-600 max-w-2xl">
                        Un workflow est une chaîne : quelque chose se produit, l’IA ou une règle traite l’information, puis une action est lancée.
                    </p>

                    <div className="mt-10 grid md:grid-cols-3 gap-6">
                        <article className="card p-6">
                            <h3 className="text-lg font-semibold">Les déclencheurs</h3>
                            <p className="mt-2 text-sm text-slate-600">Ils démarrent le workflow : un e-mail arrive, un message Telegram, une heure fixe, une nouvelle ligne dans une feuille.</p>
                            <ul className="mt-5 flex flex-wrap gap-2">{DECLENCHEURS.map(b => <PuceBloc key={b.type} {...b} />)}</ul>
                        </article>
                        <article className="card p-6">
                            <h3 className="text-lg font-semibold">Les agents IA</h3>
                            <p className="mt-2 text-sm text-slate-600">Ils lisent, résument, classent ou répondent, avec Groq ou Gemini. Vous leur donnez des consignes en français.</p>
                            <ul className="mt-5 flex flex-wrap gap-2">
                                <PuceBloc type="llm" nom="Agent IA" />
                                <PuceBloc type="condition" nom="Condition" />
                            </ul>
                            <p className="mt-4 text-sm text-slate-500">Exemple : « Résume cet e-mail en deux phrases. »</p>
                        </article>
                        <article className="card p-6">
                            <h3 className="text-lg font-semibold">Les actions</h3>
                            <p className="mt-2 text-sm text-slate-600">Elles font quelque chose du résultat : prévenir, écrire, envoyer, appeler un autre service.</p>
                            <ul className="mt-5 flex flex-wrap gap-2">{ACTIONS.map(b => <PuceBloc key={b.type} {...b} />)}</ul>
                        </article>
                    </div>
                </section>

                {/* Étapes */}
                <section id="etapes" className="bg-navy-50 border-y border-slate-200/70 scroll-mt-4">
                    <div className="max-w-6xl mx-auto px-6 py-16 sm:py-20">
                        <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight">Comment ça marche</h2>
                        <ol className="mt-10 grid sm:grid-cols-2 lg:grid-cols-4 gap-x-8 gap-y-10">
                            {ETAPES.map((e, i) => (
                                <li key={e.titre}>
                                    <span className="grid place-items-center w-8 h-8 rounded-full bg-indigo-500 text-white text-sm font-semibold" aria-hidden>{i + 1}</span>
                                    <h3 className="mt-4 font-semibold">{e.titre}</h3>
                                    <p className="mt-1.5 text-sm text-slate-600">{e.texte}</p>
                                </li>
                            ))}
                        </ol>
                    </div>
                </section>

                {/* Exemples */}
                <section id="exemples" className="max-w-6xl mx-auto px-6 py-16 sm:py-20 scroll-mt-4">
                    <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight">Des exemples à reproduire</h2>
                    <p className="mt-3 text-slate-600 max-w-2xl">Quatre workflows qui fonctionnent avec les blocs de la plateforme.</p>
                    <div className="mt-10 grid md:grid-cols-2 gap-6">
                        {EXEMPLES.map(ex => (
                            <article key={ex.titre} className="card p-6">
                                <h3 className="font-semibold">{ex.titre}</h3>
                                <p className="mt-2 text-sm text-slate-600">{ex.texte}</p>
                                <ul className="mt-5 flex flex-wrap items-center gap-1.5" aria-label="Blocs utilisés">
                                    {ex.blocs.map((b, i) => (
                                        <li key={`${b}-${i}`} className="inline-flex items-center gap-1.5">
                                            {i > 0 && <span className="text-slate-300" aria-hidden>—</span>}
                                            <span className={cn('w-8 h-8 rounded-lg flex items-center justify-center', pastille(b))}>
                                                <BlocIcone type={b} className={aUnLogo(b) ? 'w-5 h-5' : 'w-4 h-4'} />
                                            </span>
                                        </li>
                                    ))}
                                </ul>
                            </article>
                        ))}
                    </div>
                </section>

                {/* Atouts */}
                <section className="bg-navy-50 border-y border-slate-200/70">
                    <div className="max-w-6xl mx-auto px-6 py-16 sm:py-20">
                        <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight">Pensé pour qu’on lui fasse confiance</h2>
                        <div className="mt-10 grid md:grid-cols-3 gap-8">
                            {ATOUTS.map(({ icone: Icone, titre, texte }) => (
                                <div key={titre} className="flex gap-4">
                                    <span className="w-10 h-10 shrink-0 rounded-lg bg-indigo-50 text-indigo-700 flex items-center justify-center" aria-hidden>
                                        <Icone className="w-5 h-5" />
                                    </span>
                                    <div>
                                        <h3 className="font-semibold">{titre}</h3>
                                        <p className="mt-1.5 text-sm text-slate-600">{texte}</p>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                </section>

                {/* Appel final */}
                <section className="max-w-6xl mx-auto px-6 py-16 sm:py-24 text-center">
                    <h2 className="text-2xl sm:text-4xl font-semibold tracking-tight">Prêt à automatiser votre quotidien ?</h2>
                    <p className="mt-3 text-slate-600">Créez un compte, connectez un service et lancez votre premier workflow.</p>
                    <div className="mt-8 flex justify-center"><BoutonsAction /></div>
                </section>
            </main>

            <footer className="border-t border-slate-200/70">
                <div className="max-w-6xl mx-auto px-6 py-8 flex flex-wrap items-center justify-between gap-4 text-sm text-slate-500">
                    <BrandWordmark />
                    <div className="flex items-center gap-5">
                        <Link to="/login" className="hover:text-slate-900">Connexion</Link>
                        <Link to="/register" className="hover:text-slate-900">Créer un compte</Link>
                    </div>
                </div>
            </footer>
        </div>
    );
}
