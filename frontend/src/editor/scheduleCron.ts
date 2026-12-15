/**
 * Planification « en clair » <-> expression cron.
 * L'éditeur propose des choix simples (chaque jour à 8h, chaque lundi…) ; le moteur, lui, reçoit toujours une
 * expression cron dans config.cron. Seules les formes produites par l'éditeur sont relues : toute autre expression
 * (écrite à la main dans le JSON) est traitée comme « personnalisée » et conservée telle quelle.
 */

export type Frequence = 'minutes' | 'heures' | 'jour' | 'semaine' | 'mois';

export interface Planning {
    frequence: Frequence;
    /** Intervalle pour « toutes les N minutes / heures ». */
    pas: number;
    heure: number;
    minute: number;
    /** Jours de la semaine, au format cron : 1 = lundi … 6 = samedi, 0 = dimanche. */
    jours: number[];
    jourDuMois: number;
}

export const PLANNING_DEFAUT: Planning = { frequence: 'jour', pas: 5, heure: 8, minute: 0, jours: [1], jourDuMois: 1 };

/** Ordre d'affichage : lundi en premier. */
export const JOURS_SEMAINE: { valeur: number; court: string; long: string }[] = [
    { valeur: 1, court: 'Lun', long: 'lundi' },
    { valeur: 2, court: 'Mar', long: 'mardi' },
    { valeur: 3, court: 'Mer', long: 'mercredi' },
    { valeur: 4, court: 'Jeu', long: 'jeudi' },
    { valeur: 5, court: 'Ven', long: 'vendredi' },
    { valeur: 6, court: 'Sam', long: 'samedi' },
    { valeur: 0, court: 'Dim', long: 'dimanche' },
];

const borne = (n: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(n) || min));

export function planningVersCron(p: Planning): string {
    const minute = borne(p.minute, 0, 59);
    const heure = borne(p.heure, 0, 23);
    switch (p.frequence) {
        case 'minutes': return `*/${borne(p.pas, 1, 59)} * * * *`;
        case 'heures': return `${minute} */${borne(p.pas, 1, 23)} * * *`;
        case 'jour': return `${minute} ${heure} * * *`;
        case 'semaine': {
            const jours = [...new Set(p.jours)].filter(j => j >= 0 && j <= 6);
            const ordre = JOURS_SEMAINE.map(j => j.valeur).filter(j => jours.includes(j));
            return `${minute} ${heure} * * ${(ordre.length ? ordre : [1]).join(',')}`;
        }
        case 'mois': return `${minute} ${heure} ${borne(p.jourDuMois, 1, 28)} * *`;
    }
}

/** Développe « 1-5 », « 1,3,5 », « 0 » ou « 7 » en liste de jours (7 = dimanche = 0) ; null si invalide. */
function lireJours(texte: string): number[] | null {
    const jours = new Set<number>();
    for (const morceau of texte.split(',')) {
        const plage = morceau.match(/^([0-7])-([0-7])$/);
        if (plage) {
            const [a, b] = [Number(plage[1]), Number(plage[2])];
            if (a > b) return null;
            for (let j = a; j <= b; j++) jours.add(j % 7);
        } else if (/^[0-7]$/.test(morceau)) {
            jours.add(Number(morceau) % 7);
        } else {
            return null;
        }
    }
    return jours.size ? [...jours] : null;
}

/** Relit une expression cron ; null si elle n'est pas dans l'une des formes de l'éditeur. */
export function cronVersPlanning(cron: unknown): Planning | null {
    if (typeof cron !== 'string') return null;
    const c = cron.trim().replace(/\s+/g, ' ');
    let m: RegExpMatchArray | null;

    if ((m = c.match(/^\*\/(\d{1,2}) \* \* \* \*$/))) {
        const pas = Number(m[1]);
        return pas >= 1 && pas <= 59 ? { ...PLANNING_DEFAUT, frequence: 'minutes', pas } : null;
    }
    if ((m = c.match(/^(\d{1,2}) \*\/(\d{1,2}) \* \* \*$/))) {
        const [minute, pas] = [Number(m[1]), Number(m[2])];
        return minute <= 59 && pas >= 1 && pas <= 23 ? { ...PLANNING_DEFAUT, frequence: 'heures', pas, minute } : null;
    }
    if ((m = c.match(/^(\d{1,2}) (\d{1,2}) \* \* \*$/))) {
        const [minute, heure] = [Number(m[1]), Number(m[2])];
        return minute <= 59 && heure <= 23 ? { ...PLANNING_DEFAUT, frequence: 'jour', minute, heure } : null;
    }
    if ((m = c.match(/^(\d{1,2}) (\d{1,2}) \* \* ([0-7,-]+)$/))) {
        const [minute, heure] = [Number(m[1]), Number(m[2])];
        const jours = lireJours(m[3]);
        return minute <= 59 && heure <= 23 && jours ? { ...PLANNING_DEFAUT, frequence: 'semaine', minute, heure, jours } : null;
    }
    if ((m = c.match(/^(\d{1,2}) (\d{1,2}) (\d{1,2}) \* \*$/))) {
        const [minute, heure, jourDuMois] = [Number(m[1]), Number(m[2]), Number(m[3])];
        return minute <= 59 && heure <= 23 && jourDuMois >= 1 && jourDuMois <= 28
            ? { ...PLANNING_DEFAUT, frequence: 'mois', minute, heure, jourDuMois } : null;
    }
    return null;
}

const deuxChiffres = (n: number) => String(n).padStart(2, '0');
export const heureTexte = (p: Pick<Planning, 'heure' | 'minute'>) => `${deuxChiffres(p.heure)}:${deuxChiffres(p.minute)}`;

/** Phrase lisible : « Chaque lundi et vendredi à 09:00 ». */
export function decrirePlanning(p: Planning): string {
    switch (p.frequence) {
        case 'minutes': return p.pas === 1 ? 'Chaque minute' : `Toutes les ${p.pas} minutes`;
        case 'heures': {
            const rythme = p.pas === 1 ? 'Chaque heure' : `Toutes les ${p.pas} heures`;
            return `${rythme}, à la minute ${deuxChiffres(p.minute)}`;
        }
        case 'jour': return `Chaque jour à ${heureTexte(p)}`;
        case 'semaine': {
            const noms = JOURS_SEMAINE.filter(j => p.jours.includes(j.valeur)).map(j => j.long);
            const liste = noms.length > 1 ? `${noms.slice(0, -1).join(', ')} et ${noms[noms.length - 1]}` : (noms[0] ?? 'lundi');
            return `Chaque ${liste} à ${heureTexte(p)}`;
        }
        case 'mois': return `Le ${p.jourDuMois === 1 ? '1er' : p.jourDuMois} de chaque mois à ${heureTexte(p)}`;
    }
}

/** Créneaux proposés dans la liste : le plus courant, en un clic. */
export const CRENEAUX: { id: string; label: string; cron: string }[] = [
    { id: 'heure', label: 'Toutes les heures', cron: '0 */1 * * *' },
    { id: 'matin', label: 'Chaque matin à 8h00', cron: '0 8 * * *' },
    { id: 'midi', label: 'Chaque jour à midi (12h00)', cron: '0 12 * * *' },
    { id: 'soir', label: 'Chaque soir à 18h00', cron: '0 18 * * *' },
    { id: 'semaine', label: 'En semaine (lundi au vendredi) à 9h00', cron: '0 9 * * 1,2,3,4,5' },
    { id: 'lundi', label: 'Chaque lundi à 9h00', cron: '0 9 * * 1' },
    { id: 'mois', label: 'Le 1er de chaque mois à 8h00', cron: '0 8 1 * *' },
];

/** Le créneau de la liste qui correspond à cette expression, s'il y en a un. */
export function creneauDe(cron: unknown): string | null {
    if (typeof cron !== 'string') return null;
    const c = cron.trim().replace(/\s+/g, ' ');
    return CRENEAUX.find(x => x.cron === c)?.id ?? null;
}
