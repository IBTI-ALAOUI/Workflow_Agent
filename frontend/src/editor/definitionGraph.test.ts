import { describe, it, expect } from 'vitest';
import {
    creeraitCycle, definitionVersGraphe, grapheVersDefinition, nouveauNoeudStep, nouveauNoeudTrigger,
    modeleGmailClassementSheets, modeleGmailVersSheets, problemesDuGraphe, problemesFormulaire, type EditorEdge, type WorkflowDefinition,
} from './definitionGraph';

const definition: WorkflowDefinition = {
    id: 'w1', nom: 'Contact', actif: false,
    trigger: { id: 't1', type: 'webhook', nom: 'Formulaire', config: { secret: 's3cr3t' }, position_x: 40, position_y: 60 },
    steps: [
        { id: 'a', kind: 'agent', type: 'condition', nom: 'Urgent ?', config: { expression: 'urgent' }, after: ['t1'], position_x: 300, position_y: 80 },
        { id: 'b', kind: 'action', type: 'send_email', nom: 'Prévenir', config: { to: 'x@y.fr' }, credential_id: 'smtp-1', after: ['a'], conditions: { a: 'true' }, position_x: 600, position_y: 0 },
        { id: 'c', kind: 'action', type: 'set_data', nom: 'Archiver', config: {}, after: ['a'], conditions: { a: 'false' }, position_x: 600, position_y: 200 },
    ],
};

describe('définition -> graphe', () => {
    it('crée un nœud par élément, avec les positions enregistrées', () => {
        const { nodes } = definitionVersGraphe(definition);
        expect(nodes.map(n => [n.id, n.type])).toEqual([['t1', 'trigger'], ['a', 'step'], ['b', 'step'], ['c', 'step']]);
        expect(nodes[0].position).toEqual({ x: 40, y: 60 });
        expect(nodes[2].position).toEqual({ x: 600, y: 0 });
    });

    it('crée un lien par entrée (after) et affiche la condition de branche', () => {
        const { edges } = definitionVersGraphe(definition);
        expect(edges.map(e => [e.source, e.target, e.label])).toEqual([
            ['t1', 'a', undefined], ['a', 'b', 'true'], ['a', 'c', 'false'],
        ]);
    });

    it('place les nœuds sans position les uns à côté des autres', () => {
        const { nodes } = definitionVersGraphe({
            ...definition, trigger: null,
            steps: [{ id: 'x', type: 'llm', nom: 'X', after: [] }, { id: 'y', type: 'llm', nom: 'Y', after: ['x'] }],
        });
        expect(nodes[1].position.x).toBeGreaterThan(nodes[0].position.x);
    });
});

describe('graphe -> définition', () => {
    it('reconstitue la même définition (aller-retour), sans le champ calculé « kind »', () => {
        const { nodes, edges } = definitionVersGraphe(definition);
        const retour = grapheVersDefinition(definition, nodes, edges);

        expect(retour.trigger).toMatchObject({ id: 't1', type: 'webhook', position_x: 40, position_y: 60 });
        expect(retour.steps.map(s => s.id)).toEqual(['a', 'b', 'c']);
        expect(retour.steps.map(s => s.after)).toEqual([['t1'], ['a'], ['a']]);
        expect(retour.steps[1].conditions).toEqual({ a: 'true' });
        expect(retour.steps[0].conditions).toEqual({});
        expect(retour.steps.every(s => !('kind' in s))).toBe(true);
    });

    it('envoie les steps dans l\'ordre du graphe, quel que soit l\'ordre des nœuds', () => {
        const { nodes, edges } = definitionVersGraphe(definition);
        const melange = [nodes[0], nodes[3], nodes[2], nodes[1]];   // trigger, c, b, a
        const retour = grapheVersDefinition(definition, melange, edges);
        expect(retour.steps[0].id).toBe('a');   // « a » alimente b et c : il passe en premier
    });

    it('conserve un step sans entrée avec after vide (et non « suit le précédent »)', () => {
        const noeud = nouveauNoeudStep('llm', { x: 10, y: 20 });
        const retour = grapheVersDefinition(definition, [noeud], []);
        expect(retour.steps[0].after).toEqual([]);
        expect(retour.trigger).toBeNull();
    });

    it('arrondit les positions et garde l\'identifiant provisoire des nouveaux nœuds', () => {
        const t = nouveauNoeudTrigger('webhook', { x: 10.6, y: 20.4 });
        const s = nouveauNoeudStep('llm', { x: 300.5, y: 99.9 });
        const edge: EditorEdge = { id: 'l', source: t.id, target: s.id };
        const retour = grapheVersDefinition(definition, [t, s], [edge]);
        expect(retour.trigger).toMatchObject({ id: t.id, position_x: 11, position_y: 20 });
        expect(retour.steps[0]).toMatchObject({ id: s.id, position_x: 301, position_y: 100, after: [t.id] });
        expect(t.id.startsWith('new-')).toBe(true);
    });
});

describe('règles du graphe', () => {
    const liens = [{ source: 't', target: 'a' }, { source: 'a', target: 'b' }];

    it('détecte une boucle avant de créer le lien', () => {
        expect(creeraitCycle(liens, 'b', 'a')).toBe(true);    // a -> b existe déjà
        expect(creeraitCycle(liens, 'a', 'a')).toBe(true);    // auto-boucle
        expect(creeraitCycle(liens, 'b', 't')).toBe(true);
    });

    it('accepte les liens qui gardent le graphe acyclique', () => {
        expect(creeraitCycle(liens, 't', 'b')).toBe(false);
        expect(creeraitCycle([], 'a', 'b')).toBe(false);
    });

    it('signale ce qui empêche un workflow de fonctionner', () => {
        const trigger = nouveauNoeudTrigger('schedule', { x: 0, y: 0 });
        const email = nouveauNoeudStep('send_email', { x: 300, y: 0 });
        const problemes = problemesDuGraphe([trigger, email], []);
        expect(problemes).toContain('« Envoyer un email » n’est relié à aucune entrée.');
        expect(problemes.some(p => p.includes('« to » est requis'))).toBe(true);

        expect(problemesDuGraphe([], [])).toEqual(['Ajoutez un déclencheur (formulaire, Gmail, Telegram...).']);
    });

    it('un graphe complet n\'a aucun problème', () => {
        const { nodes, edges } = definitionVersGraphe(definition);
        expect(problemesDuGraphe(nodes, edges)).toEqual([]);
    });
});

describe('formulaire du trigger', () => {
    it('accepte un formulaire valide ou absent', () => {
        expect(problemesFormulaire({})).toEqual([]);
        expect(problemesFormulaire({ form: { fields: [{ name: 'nom', label: 'Nom', type: 'text' }, { name: 'offre', label: 'Offre', type: 'select', options: ['A'] }] } })).toEqual([]);
    });

    it('signale les noms invalides, les doublons et les listes sans choix', () => {
        const p = problemesFormulaire({ form: { fields: [
            { name: '', label: 'Vide', type: 'text' },
            { name: 'mon champ', label: 'Espace', type: 'text' },
            { name: 'a', label: 'A', type: 'text' },
            { name: 'a', label: 'A bis', type: 'text' },
            { name: 'liste', label: 'Liste', type: 'select' },
        ] } });
        expect(p).toHaveLength(4);
        expect(p.some(x => x.includes('(vide)'))).toBe(true);
        expect(p.some(x => x.includes('en double'))).toBe(true);
        expect(p.some(x => x.includes('aucun choix'))).toBe(true);
    });

    it('les problèmes du formulaire remontent dans la validation du graphe', () => {
        const t = nouveauNoeudTrigger('webhook', { x: 0, y: 0 });
        (t.data.def.config as any).form = { fields: [{ name: '1x', label: 'X', type: 'text' }] };
        expect(problemesDuGraphe([t], []).some(p => p.startsWith('Formulaire'))).toBe(true);
    });
});

describe('credentials requis', () => {
    it('signale un déclencheur Gmail ou une action sans credential, puis accepte une fois renseigné', () => {
        const { nodes, edges } = modeleGmailVersSheets();
        nodes[1].data.def.config = { ...nodes[1].data.def.config, spreadsheet_id: 'classeur-1' };

        const avant = problemesDuGraphe(nodes, edges);
        expect(avant).toHaveLength(2);
        expect(avant.every(p => p.includes('credential'))).toBe(true);

        nodes[0].data.def.credential_id = 'google-1';
        nodes[1].data.def.credential_id = 'google-1';
        expect(problemesDuGraphe(nodes, edges)).toEqual([]);
    });

    it('un agent IA peut utiliser la clé du serveur sans credential', () => {
        const t = nouveauNoeudTrigger('webhook', { x: 0, y: 0 });
        const ia = nouveauNoeudStep('llm', { x: 300, y: 0 });
        expect(problemesDuGraphe([t, ia], [{ id: 'l', source: t.id, target: ia.id }])).toEqual([]);
    });
});

describe('modèle Gmail -> Google Sheets', () => {
    it("relie un déclencheur Gmail à l'ajout d'une ligne dans Sheets", () => {
        const { nodes, edges } = modeleGmailVersSheets();
        expect(nodes.map(n => n.data.def.type)).toEqual(['gmail', 'sheets_append']);
        expect(edges).toHaveLength(1);
        expect(edges[0]).toMatchObject({ source: nodes[0].id, target: nodes[1].id });
        expect((nodes[1].data.def.config as any).columns).toEqual(['date', 'from_name', 'from_email', 'subject', 'snippet']);
        expect(nodes[0].data.def.poll_interval_seconds).toBe(300);
    });

    it('produit une définition enregistrable (identifiants distincts à chaque appel)', () => {
        const a = modeleGmailVersSheets();
        const b = modeleGmailVersSheets();
        expect(a.nodes[0].id).not.toBe(b.nodes[0].id);
        const def = grapheVersDefinition({ id: 'w', nom: 'Gmail', actif: false }, a.nodes, a.edges);
        expect(def.trigger?.type).toBe('gmail');
        expect(def.steps[0]).toMatchObject({ type: 'sheets_append', after: [a.nodes[0].id] });
    });
});

describe('trigger Google Sheets', () => {
    it('figure au catalogue avec ses réglages par défaut', () => {
        const t = nouveauNoeudTrigger('google_sheets', { x: 0, y: 0 });
        expect(t.data.def.type).toBe('google_sheets');
        expect(t.data.def.config).toMatchObject({ header_row: true, process_existing: false, max_rows: 20 });
        expect(t.data.def.poll_interval_seconds).toBe(300);   // 5 minutes par défaut, comme Gmail
    });

    it('exige un credential et l\'identifiant du classeur', () => {
        const t = nouveauNoeudTrigger('google_sheets', { x: 0, y: 0 });
        const avant = problemesDuGraphe([t], []);
        expect(avant.some(p => p.includes('credential'))).toBe(true);
        expect(avant.some(p => p.includes('identifiant du classeur'))).toBe(true);

        t.data.def.credential_id = 'google-1';
        (t.data.def.config as Record<string, unknown>).spreadsheet_id = 'classeur-1';
        expect(problemesDuGraphe([t], [])).toEqual([]);
    });

    it('le trigger Telegram exige un credential', () => {
        const t = nouveauNoeudTrigger('telegram', { x: 0, y: 0 });
        expect(problemesDuGraphe([t], []).some(p => p.includes('credential'))).toBe(true);
    });
});

describe('modèle Gmail -> IA -> Sheets (classement par importance)', () => {
    it('enchaîne Gmail, un agent IA et l\'ajout dans Sheets', () => {
        const { nodes, edges } = modeleGmailClassementSheets();
        expect(nodes.map(n => n.data.def.type)).toEqual(['gmail', 'llm', 'sheets_append']);
        expect(edges.map(e => [e.source, e.target])).toEqual([[nodes[0].id, nodes[1].id], [nodes[1].id, nodes[2].id]]);
    });

    it('l\'agent conserve les données de l\'email et a une consigne de classement', () => {
        const ia = modeleGmailClassementSheets().nodes[1].data.def as any;
        expect(ia.config.keep_input).toBe(true);
        expect(ia.prompt).toContain('urgent');
        expect(ia.prompt).toContain('UNIQUEMENT');
        expect(ia.output_component.type).toBe('table');
    });

    it('le schéma de sortie est accepté par le moteur et valide une réponse type', async () => {
        const { validateAgainstSchema } = await import('@workflow/shared');
        const schema = (modeleGmailClassementSheets().nodes[1].data.def as any).output_schema;

        expect(validateAgainstSchema(schema, { importance: 'urgent', category: 'client', summary: 'Serveur en panne.' }).success).toBe(true);
        const refuse = validateAgainstSchema(schema, { importance: 'critique', category: 'client', summary: 'x' });
        expect(refuse.success).toBe(false);
        expect(validateAgainstSchema(schema, { importance: 'normal', category: 'client' }).success).toBe(false);   // résumé manquant
    });

    it('les colonnes de la feuille correspondent à des champs réellement produits', () => {
        const colonnes = (modeleGmailClassementSheets().nodes[2].data.def.config as any).columns as string[];
        expect(colonnes).toEqual(['date', 'from_email', 'subject', 'importance', 'category', 'summary']);
    });

    it('devient « Graphe valide » une fois le compte Google et le classeur renseignés', () => {
        const { nodes, edges } = modeleGmailClassementSheets();
        expect(problemesDuGraphe(nodes, edges).length).toBeGreaterThan(0);
        nodes[0].data.def.credential_id = 'google-1';
        nodes[2].data.def.credential_id = 'google-1';
        (nodes[2].data.def.config as any).spreadsheet_id = 'classeur-1';
        expect(problemesDuGraphe(nodes, edges)).toEqual([]);
    });
});
