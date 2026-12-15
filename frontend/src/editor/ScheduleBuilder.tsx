import { useState } from 'react';
import { Clock } from 'lucide-react';
import {
    CRENEAUX, JOURS_SEMAINE, PLANNING_DEFAUT, creneauDe, cronVersPlanning, decrirePlanning, heureTexte, planningVersCron,
    type Frequence, type Planning,
} from './scheduleCron';

const FREQUENCES: { value: Frequence; label: string }[] = [
    { value: 'minutes', label: 'Toutes les X minutes' },
    { value: 'heures', label: 'Toutes les X heures' },
    { value: 'jour', label: 'Chaque jour' },
    { value: 'semaine', label: 'Chaque semaine' },
    { value: 'mois', label: 'Chaque mois' },
];

/** Planification en clair : l'utilisateur choisit un rythme, l'éditeur écrit l'expression cron attendue par le moteur. */
export function ScheduleBuilder({ cron, onChange }: { cron: unknown; onChange: (cron: string) => void }) {
    const planning = cronVersPlanning(cron);
    const texteCron = typeof cron === 'string' ? cron : '';
    const creneau = creneauDe(cron);
    // « Personnalisé » reste choisi même si les réglages retombent sur un créneau de la liste
    const [perso, setPerso] = useState(creneau === null);
    const modePerso = perso || creneau === null;

    const choisir = (valeur: string) => {
        if (valeur === 'personnalise') { setPerso(true); return; }
        setPerso(false);
        const choisi = CRENEAUX.find(c => c.id === valeur);
        if (choisi) onChange(choisi.cron);
    };

    const choixCreneau = (
        <div>
            <label className="label" htmlFor="planif-creneau">Créneau</label>
            <select id="planif-creneau" className="input" value={modePerso ? 'personnalise' : creneau ?? ''} onChange={e => choisir(e.target.value)}>
                {CRENEAUX.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
                <option value="personnalise">Personnalisé…</option>
            </select>
        </div>
    );

    if (!planning) {
        return (
            <fieldset className="space-y-3 border border-slate-200 rounded-lg p-3">
                <legend className="px-1 text-sm font-medium text-slate-700">Planification</legend>
                {choixCreneau}
                <p className="text-sm text-slate-600">
                    Cette planification est une expression personnalisée (<code className="font-mono">{texteCron || 'vide'}</code>).
                </p>
                <button type="button" className="btn-secondary btn-sm" onClick={() => onChange(planningVersCron(PLANNING_DEFAUT))}>
                    <Clock className="w-3.5 h-3.5" /> Choisir un rythme simple
                </button>
            </fieldset>
        );
    }

    const maj = (patch: Partial<Planning>) => onChange(planningVersCron({ ...planning, ...patch }));
    const { frequence } = planning;
    // « Toutes les X minutes » n'est plus proposé, mais reste affiché pour un workflow qui l'utilise déjà
    const frequencesProposees = FREQUENCES.filter(f => f.value !== 'minutes' || frequence === 'minutes');
    const aUneHeure = frequence === 'jour' || frequence === 'semaine' || frequence === 'mois';

    function basculerJour(jour: number) {
        const jours = planning!.jours.includes(jour) ? planning!.jours.filter(j => j !== jour) : [...planning!.jours, jour];
        if (jours.length > 0) maj({ jours });   // au moins un jour reste coché
    }

    return (
        <fieldset className="space-y-3 border border-slate-200 rounded-lg p-3">
            <legend className="px-1 text-sm font-medium text-slate-700">Planification</legend>

            {choixCreneau}

            {modePerso && (
            <>
            <div>
                <label className="label" htmlFor="planif-frequence">Répéter</label>
                <select id="planif-frequence" className="input" value={frequence} onChange={e => maj({ frequence: e.target.value as Frequence })}>
                    {frequencesProposees.map(f => <option key={f.value} value={f.value}>{f.label}</option>)}
                </select>
            </div>

            {(frequence === 'minutes' || frequence === 'heures') && (
                <div className="grid grid-cols-2 gap-3">
                    <div>
                        <label className="label" htmlFor="planif-pas">{frequence === 'minutes' ? 'Toutes les (minutes)' : 'Toutes les (heures)'}</label>
                        <input id="planif-pas" type="number" className="input" min={1} max={frequence === 'minutes' ? 59 : 23}
                               value={planning.pas} onChange={e => maj({ pas: Number(e.target.value) })} />
                    </div>
                    {frequence === 'heures' && (
                        <div>
                            <label className="label" htmlFor="planif-minute">À la minute</label>
                            <input id="planif-minute" type="number" className="input" min={0} max={59}
                                   value={planning.minute} onChange={e => maj({ minute: Number(e.target.value) })} />
                        </div>
                    )}
                </div>
            )}

            {frequence === 'semaine' && (
                <div>
                    <span className="label">Jours</span>
                    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Jours de la semaine">
                        {JOURS_SEMAINE.map(j => {
                            const actif = planning.jours.includes(j.valeur);
                            return (
                                <button key={j.valeur} type="button" onClick={() => basculerJour(j.valeur)} aria-pressed={actif}
                                        className={`rounded-md px-2.5 py-1 text-xs font-medium border ${actif
                                            ? 'bg-indigo-500 text-white border-indigo-600'
                                            : 'bg-surface text-slate-600 border-slate-300 hover:border-indigo-300'}`}>
                                    {j.court}
                                </button>
                            );
                        })}
                    </div>
                </div>
            )}

            {frequence === 'mois' && (
                <div>
                    <label className="label" htmlFor="planif-jour-mois">Le jour du mois</label>
                    <input id="planif-jour-mois" type="number" className="input" min={1} max={28}
                           value={planning.jourDuMois} onChange={e => maj({ jourDuMois: Number(e.target.value) })} />
                    <p className="text-xs text-slate-400 mt-1">De 1 à 28, pour que le mois le plus court soit couvert.</p>
                </div>
            )}

            {aUneHeure && (
                <div>
                    <label className="label" htmlFor="planif-heure">À l’heure</label>
                    <input id="planif-heure" type="time" className="input" value={heureTexte(planning)}
                           onChange={e => {
                               const [h, m] = e.target.value.split(':').map(Number);
                               if (Number.isFinite(h) && Number.isFinite(m)) maj({ heure: h, minute: m });
                           }} />
                </div>
            )}
            </>
            )}

            <p className="flex items-center gap-2 rounded-md bg-navy-100 px-3 py-2 text-sm text-navy-900">
                <Clock className="w-4 h-4 text-indigo-600 shrink-0" />
                {decrirePlanning(planning)}
            </p>
            <p className="text-xs text-slate-400">Heure de l’ordinateur qui exécute les workflows.</p>
        </fieldset>
    );
}
