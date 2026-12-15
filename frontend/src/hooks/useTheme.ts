import { useSyncExternalStore } from 'react';

export type Theme = 'light' | 'dark';

const CLE = 'theme';
const ecouteurs = new Set<() => void>();

function lire(): Theme {
    return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
}

function abonner(cb: () => void) {
    ecouteurs.add(cb);
    return () => { ecouteurs.delete(cb); };
}

/** Applique le thème (classe « dark » sur <html>) et le mémorise ; le choix survit au rechargement. */
export function setTheme(theme: Theme) {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try { localStorage.setItem(CLE, theme); } catch { /* stockage indisponible : le thème vaut pour la session */ }
    ecouteurs.forEach(cb => cb());
}

export function useTheme(): { theme: Theme; toggle: () => void } {
    const theme = useSyncExternalStore(abonner, lire, () => 'light' as Theme);
    return { theme, toggle: () => setTheme(theme === 'dark' ? 'light' : 'dark') };
}
