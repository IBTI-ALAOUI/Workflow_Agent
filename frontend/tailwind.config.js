import colors from 'tailwindcss/colors';
import plugin from 'tailwindcss/plugin';

// ── Thème clair / sombre ────────────────────────────────────────────────────
// Chaque palette ci-dessous est exposée à Tailwind via des variables CSS (--c-<nom>-<teinte>) :
// la classe « dark » sur <html> en change les valeurs, sans devoir ajouter « dark: » à chaque composant.

const NEUTRES = colors.neutral;

const INDIGO = { // accent de l'application : le corail de n8n (#FF6D5A)
    50: '#FFF2F0', 100: '#FFE2DE', 200: '#FFC8C1', 300: '#FFA499', 400: '#FF8978',
    500: '#FF6D5A', 600: '#F2523D', 700: '#D43E2A', 800: '#A6301F', 900: '#7D261A', 950: '#4F1710',
};
const VIOLET = colors.violet; // agents IA : violet (le secondaire de n8n)
const NAVY_CLAIR = { 50: '#F8F8FA', 100: '#EFF0F3', 700: '#5A5E6B', 800: '#383B47', 900: '#23262F', 950: '#14161C' };
const NAVY_SOMBRE = { 50: '#141417', 100: '#222228', 700: '#B6B8C3', 800: '#DCDDE4', 900: '#F4F4F7', 950: '#050507' };

const TEINTES = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];

/** Palette « d'accent » en mode sombre : les extrémités s'inversent (fonds pâles -> foncés, textes foncés -> clairs), le milieu (boutons) reste. */
function inverserExtremites(p) {
    const dernier = (t) => p[t] ?? p[900];
    return {
        50: dernier(950), 100: p[900], 200: p[800], 300: p[700],
        400: p[400], 500: p[500], 600: p[600],
        700: p[300], 800: p[200], 900: p[100], 950: p[50],
    };
}

/** Neutres en mode sombre : l'échelle est entièrement inversée. */
function inverserTout(p) {
    const o = {};
    TEINTES.forEach((t, i) => { o[t] = p[TEINTES[TEINTES.length - 1 - i]]; });
    return o;
}

const PALETTES = {
    slate: { clair: NEUTRES, sombre: inverserTout(NEUTRES) },
    navy: { clair: NAVY_CLAIR, sombre: NAVY_SOMBRE },
    indigo: { clair: INDIGO, sombre: inverserExtremites(INDIGO) },
    violet: { clair: VIOLET, sombre: inverserExtremites(VIOLET) },
    emerald: { clair: colors.green, sombre: inverserExtremites(colors.green) },
};
['amber', 'orange', 'yellow', 'teal', 'sky', 'red', 'blue', 'fuchsia', 'rose', 'purple', 'green'].forEach(nom => {
    PALETTES[nom] = { clair: colors[nom], sombre: inverserExtremites(colors[nom]) };
});

const canaux = (hex) => {
    const h = hex.replace('#', '');
    return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)).join(' ');
};

const couleurs = {};
const variablesClair = { '--c-surface': canaux('#FFFFFF') };
const variablesSombre = { '--c-surface': canaux('#1C1C21') };
for (const [nom, { clair, sombre }] of Object.entries(PALETTES)) {
    couleurs[nom] = {};
    for (const t of Object.keys(clair)) {
        couleurs[nom][t] = `rgb(var(--c-${nom}-${t}) / <alpha-value>)`;
        variablesClair[`--c-${nom}-${t}`] = canaux(clair[t]);
        variablesSombre[`--c-${nom}-${t}`] = canaux(sombre[t] ?? clair[t]);
    }
}
couleurs.gray = couleurs.slate;
couleurs.primary = couleurs.indigo;
couleurs.surface = 'rgb(var(--c-surface) / <alpha-value>)';

/** @type {import('tailwindcss').Config} */
export default {
    content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
    darkMode: 'class',
    theme: {
        extend: {
            colors: couleurs,
            fontFamily: {
                sans: ['Geist', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
                mono: ['Geist Mono', 'ui-monospace', 'Menlo', 'Consolas', 'monospace'],
            },
            boxShadow: {
                card: '0 2px 10px rgba(15, 27, 61, 0.05)',
                panel: '0 8px 24px rgba(23, 24, 31, 0.10)',
            },
        },
    },
    plugins: [
        plugin(({ addBase }) => {
            addBase({
                ':root': variablesClair,
                '.dark': { ...variablesSombre, 'color-scheme': 'dark' },
                // Zone qui garde les couleurs du thème clair même en mode sombre (ex. panneau d'illustration de la connexion)
                '.force-clair': { ...variablesClair, 'color-scheme': 'light' },
            });
        }),
    ],
};
