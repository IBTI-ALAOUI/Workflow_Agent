import { describe, it, expect } from 'vitest';
import {
    configFormulaire, construirePayload, FORMULAIRE_PAR_DEFAUT, listeDeChaines, modeleCarte, modeleGraphique,
    modeleTableau, suggererComposant, texte, validerFormulaire, type FormField,
} from './outputData';

describe('tableau', () => {
    it('une ligne par sortie, colonnes déduites des clés', () => {
        const m = modeleTableau([{ sujet: 'SAV', score: 3 }, { sujet: 'Devis', score: 8, extra: true }]);
        expect(m.columns).toEqual(['sujet', 'score', 'extra']);
        expect(m.rows).toHaveLength(2);
    });

    it('respecte les colonnes demandées (liste ou texte séparé par des virgules)', () => {
        expect(modeleTableau([{ a: 1, b: 2 }], { columns: ['b'] }).columns).toEqual(['b']);
        expect(modeleTableau([{ a: 1, b: 2 }], { columns: 'b, a' }).columns).toEqual(['b', 'a']);
    });

    it('développe le tableau désigné par rows_key, y compris des valeurs simples', () => {
        const m = modeleTableau([{ items: [{ nom: 'x' }, { nom: 'y' }] }, { items: ['z'] }, { items: 'pas une liste' }], { rows_key: 'items' });
        expect(m.rows).toEqual([{ nom: 'x' }, { nom: 'y' }, { valeur: 'z' }]);
        expect(m.columns).toEqual(['nom', 'valeur']);
    });

    it('limite le nombre de colonnes automatiques', () => {
        const grosse = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`c${i}`, i]));
        expect(modeleTableau([grosse]).columns).toHaveLength(12);
    });
});

describe('carte', () => {
    it('affiche la sortie la plus récente avec un titre', () => {
        const m = modeleCarte([{ sujet: 'Devis', score: 8 }, { sujet: 'Ancien', score: 1 }], { title_field: 'sujet' });
        expect(m?.title).toBe('Devis');
        expect(m?.fields).toEqual([{ label: 'score', value: 8 }]);
    });

    it('ne montre que les champs demandés, et rien sans donnée', () => {
        expect(modeleCarte([{ a: 1, b: 2, c: 3 }], { fields: 'c, a' })?.fields.map(f => f.label)).toEqual(['c', 'a']);
        expect(modeleCarte([])).toBeNull();
    });
});

describe('graphique', () => {
    it('trace les valeurs numériques du plus ancien au plus récent', () => {
        // les sorties arrivent des plus récentes aux plus anciennes
        const m = modeleGraphique([{ score: 9, mois: 'mars' }, { score: 5, mois: 'fév' }], { x_key: 'mois' });
        expect(m?.xKey).toBe('mois');
        expect(m?.yKeys).toEqual(['score']);
        expect(m?.data.map(d => d.mois)).toEqual(['fév', 'mars']);
        expect(m?.data.map(d => d.score)).toEqual([5, 9]);
    });

    it('numérote les points sans x_key et laisse un trou pour une valeur non numérique', () => {
        const m = modeleGraphique([{ v: 'abc' }, { v: 2 }], { y_keys: ['v'], kind: 'line' });
        expect(m?.kind).toBe('line');
        expect(m?.data).toEqual([{ '#': '1', v: 2 }, { '#': '2', v: null }]);
    });

    it('retourne null quand il n\'y a rien à tracer', () => {
        expect(modeleGraphique([])).toBeNull();
        expect(modeleGraphique([{ nom: 'texte seulement' }])).toBeNull();
    });

    it('utilise rows_key pour tracer une liste', () => {
        const m = modeleGraphique([{ serie: [{ jour: 'lun', n: 1 }, { jour: 'mar', n: 4 }] }], { rows_key: 'serie', x_key: 'jour' });
        expect(m?.data).toEqual([{ jour: 'lun', n: 1 }, { jour: 'mar', n: 4 }]);
    });
});

describe('suggestion de composant', () => {
    it('liste d\'objets -> tableau', () => {
        const s = suggererComposant({ type: 'object', properties: { resultats: { type: 'array', items: { type: 'object', properties: { nom: { type: 'string' }, prix: { type: 'number' } } } } } });
        expect(s).toEqual({ type: 'table', props: { rows_key: 'resultats', columns: ['nom', 'prix'] } });
    });

    it('plusieurs nombres -> graphique ; sinon carte', () => {
        expect(suggererComposant({ properties: { a: { type: 'number' }, b: { type: 'integer' } } })?.type).toBe('chart');
        expect(suggererComposant({ properties: { resume: { type: 'string' }, urgent: { type: 'boolean' } } })).toEqual({ type: 'card', props: { fields: ['resume', 'urgent'] } });
    });

    it('rien sans schéma exploitable', () => {
        expect(suggererComposant(null)).toBeNull();
        expect(suggererComposant({ type: 'object' })).toBeNull();
    });
});

describe('formulaire', () => {
    const champs: FormField[] = [
        { name: 'nom', label: 'Nom', type: 'text', required: true },
        { name: 'email', label: 'Email', type: 'email' },
        { name: 'age', label: 'Âge', type: 'number' },
        { name: 'offre', label: 'Offre', type: 'select', options: ['A', 'B'] },
        { name: 'cgu', label: 'J\'accepte', type: 'checkbox', required: true },
    ];

    it('signale les champs requis, invalides ou hors choix', () => {
        expect(validerFormulaire(champs, {})).toEqual({ nom: 'Ce champ est requis', cgu: 'Ce champ est requis' });
        const e = validerFormulaire(champs, { nom: 'Alice', cgu: true, email: 'pas-un-email', age: 'x', offre: 'Z' });
        expect(e).toEqual({ email: 'Adresse email invalide', age: 'Nombre invalide', offre: 'Choix invalide' });
    });

    it('accepte un formulaire correct', () => {
        expect(validerFormulaire(champs, { nom: 'Alice', cgu: true, email: 'a@b.fr', age: '30', offre: 'A' })).toEqual({});
    });

    it('construit le payload : nombres convertis, cases en booléens, champs vides omis, texte nettoyé', () => {
        expect(construirePayload(champs, { nom: '  Alice ', age: '30', cgu: true, email: '' }))
            .toEqual({ nom: 'Alice', age: 30, cgu: true });
        expect(construirePayload(champs, { nom: 'Bob' })).toEqual({ nom: 'Bob', cgu: false });
    });

    it('utilise un formulaire « message » par défaut', () => {
        expect(configFormulaire({})).toBe(FORMULAIRE_PAR_DEFAUT);
        expect(configFormulaire({ form: { fields: [] } })).toBe(FORMULAIRE_PAR_DEFAUT);
        const perso = { fields: [{ name: 'x', label: 'X', type: 'text' }] };
        expect(configFormulaire({ form: perso })).toBe(perso);
    });
});

describe('utilitaires', () => {
    it('texte() ne produit jamais de HTML ni d\'erreur', () => {
        expect(texte(null)).toBe('');
        expect(texte({ a: 1 })).toBe('{"a":1}');
        expect(texte('<b>x</b>')).toBe('<b>x</b>');   // restitué tel quel : React l'échappe à l'affichage
        const circulaire: any = {}; circulaire.self = circulaire;
        expect(typeof texte(circulaire)).toBe('string');
    });

    it('listeDeChaines accepte tableau ou texte', () => {
        expect(listeDeChaines(' a , b ,, c')).toEqual(['a', 'b', 'c']);
        expect(listeDeChaines(['a', 1])).toEqual(['a', '1']);
        expect(listeDeChaines(undefined)).toEqual([]);
    });
});
