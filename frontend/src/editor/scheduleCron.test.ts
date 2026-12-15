import { describe, expect, it } from 'vitest';
import { CRENEAUX, PLANNING_DEFAUT, creneauDe, cronVersPlanning, decrirePlanning, planningVersCron, type Planning } from './scheduleCron';

const planning = (patch: Partial<Planning>): Planning => ({ ...PLANNING_DEFAUT, ...patch });

describe('planning -> cron', () => {
    it('écrit le cron de chaque rythme', () => {
        expect(planningVersCron(planning({ frequence: 'minutes', pas: 2 }))).toBe('*/2 * * * *');
        expect(planningVersCron(planning({ frequence: 'heures', pas: 3, minute: 15 }))).toBe('15 */3 * * *');
        expect(planningVersCron(planning({ frequence: 'jour', heure: 8, minute: 0 }))).toBe('0 8 * * *');
        expect(planningVersCron(planning({ frequence: 'semaine', heure: 9, minute: 30, jours: [5, 1] }))).toBe('30 9 * * 1,5');
        expect(planningVersCron(planning({ frequence: 'mois', heure: 8, minute: 0, jourDuMois: 15 }))).toBe('0 8 15 * *');
    });

    it('place le dimanche (0) en dernier et garde au moins un jour', () => {
        expect(planningVersCron(planning({ frequence: 'semaine', jours: [0, 3] }))).toBe('0 8 * * 3,0');
        expect(planningVersCron(planning({ frequence: 'semaine', jours: [] }))).toBe('0 8 * * 1');
    });

    it('borne les valeurs hors limites', () => {
        expect(planningVersCron(planning({ frequence: 'minutes', pas: 500 }))).toBe('*/59 * * * *');
        expect(planningVersCron(planning({ frequence: 'jour', heure: 30, minute: -4 }))).toBe('0 23 * * *');
    });
});

describe('cron -> planning', () => {
    it('relit les expressions produites par l\'éditeur (aller-retour)', () => {
        for (const cron of ['*/5 * * * *', '15 */3 * * *', '0 8 * * *', '30 9 * * 1,5', '0 8 15 * *']) {
            const p = cronVersPlanning(cron);
            expect(p, cron).not.toBeNull();
            expect(planningVersCron(p!)).toBe(cron);
        }
    });

    it('comprend les plages et le dimanche écrit 7', () => {
        expect(cronVersPlanning('0 18 * * 1-5')?.jours).toEqual([1, 2, 3, 4, 5]);
        expect(cronVersPlanning('0 10 * * 7')?.jours).toEqual([0]);
    });

    it('renvoie null pour une expression personnalisée ou invalide', () => {
        for (const cron of ['0 8 1 1 *', '*/5 8-18 * * *', '61 8 * * *', '0 25 * * *', '0 8 * *', '', undefined, 12]) {
            expect(cronVersPlanning(cron), String(cron)).toBeNull();
        }
    });
});

describe('description', () => {
    it('écrit une phrase en français', () => {
        expect(decrirePlanning(planning({ frequence: 'jour' }))).toBe('Chaque jour à 08:00');
        expect(decrirePlanning(planning({ frequence: 'minutes', pas: 1 }))).toBe('Chaque minute');
        expect(decrirePlanning(planning({ frequence: 'semaine', heure: 9, jours: [1, 5] }))).toBe('Chaque lundi et vendredi à 09:00');
        expect(decrirePlanning(planning({ frequence: 'semaine', heure: 18, jours: [1, 2, 3, 4, 5] }))).toBe('Chaque lundi, mardi, mercredi, jeudi et vendredi à 18:00');
        expect(decrirePlanning(planning({ frequence: 'mois', jourDuMois: 1 }))).toBe('Le 1er de chaque mois à 08:00');
    });
});

describe('créneaux prêts à l\'emploi', () => {
    it('chaque créneau est une expression que l\'éditeur sait relire et décrire', () => {
        for (const c of CRENEAUX) {
            const p = cronVersPlanning(c.cron);
            expect(p, c.label).not.toBeNull();
            expect(decrirePlanning(p!).length).toBeGreaterThan(5);
        }
    });

    it('reconnaît un créneau, et renvoie null pour un autre rythme', () => {
        expect(creneauDe('0 8 * * *')).toBe('matin');
        expect(creneauDe(' 0  8 * * * ')).toBe('matin');
        expect(creneauDe('0 9 * * 1,2,3,4,5')).toBe('semaine');
        expect(creneauDe('30 7 * * *')).toBeNull();
        expect(creneauDe(undefined)).toBeNull();
    });

    it('les identifiants sont uniques', () => {
        expect(new Set(CRENEAUX.map(c => c.id)).size).toBe(CRENEAUX.length);
    });
});
