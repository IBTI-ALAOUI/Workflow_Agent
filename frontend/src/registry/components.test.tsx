import { describe, it, expect } from 'vitest';
import { renderToString } from 'react-dom/server';
import { DynamicForm } from './components';
import { OUTPUT_REGISTRY, OUTPUT_TYPES, ResultView } from './index';

const html = (el: React.ReactElement) => renderToString(el);

describe('registre de composants', () => {
    it('déclare tableau, carte et graphique avec leurs réglages', () => {
        expect(OUTPUT_TYPES).toEqual(['table', 'card', 'chart']);
        for (const t of OUTPUT_TYPES) {
            const e = OUTPUT_REGISTRY[t];
            expect(e.label).toBeTruthy();
            expect(e.propFields.length).toBeGreaterThan(0);
            expect(typeof e.Component).toBe('function');
        }
    });

    it('affiche un tableau avec ses colonnes et ses lignes', () => {
        const out = html(<ResultView component={{ type: 'table', props: { columns: ['sujet', 'score'] } }}
                                     outputs={[{ sujet: 'Devis', score: 8 }, { sujet: 'SAV', score: 3 }]} />);
        expect(out).toContain('<th');
        expect(out).toContain('Devis');
        expect(out).toContain('SAV');
        expect(out.match(/<tr/g)).toHaveLength(3);   // en-tête + 2 lignes
    });

    it('affiche une carte avec titre et champs', () => {
        const out = html(<ResultView component={{ type: 'card', props: { title_field: 'sujet' } }}
                                     outputs={[{ sujet: 'Devis', urgence: 'haute' }]} />);
        expect(out).toContain('Devis');
        expect(out).toContain('urgence');
        expect(out).toContain('haute');
    });

    it('échappe le contenu des sorties : aucun HTML d\'agent n\'est exécuté', () => {
        const out = html(<ResultView component={{ type: 'table' }} outputs={[{ note: '<script>alert(1)</script>' }]} />);
        expect(out).not.toContain('<script>');
        expect(out).toContain('&lt;script&gt;');
    });

    it('affiche un message quand il n\'y a pas de données', () => {
        expect(html(<ResultView component={{ type: 'table' }} outputs={[]} />)).toContain('Aucune donnée');
        expect(html(<ResultView component={{ type: 'chart' }} outputs={[{ texte: 'seulement' }]} />)).toContain('Aucune valeur numérique');
    });

    it('prévient quand le composant associé n\'existe pas dans le registre', () => {
        expect(html(<ResultView component={{ type: 'hologramme' as any }} outputs={[{ a: 1 }]} />)).toContain('Composant inconnu');
    });

    it('rend un graphique accessible', () => {
        const out = html(<ResultView component={{ type: 'chart', props: { y_keys: ['score'] } }} outputs={[{ score: 1 }, { score: 4 }]} />);
        expect(out).toContain('aria-label="Graphique : score"');
    });
});

describe('composant formulaire', () => {
    const config = {
        title: 'Demande de devis',
        submit_label: 'Envoyer la demande',
        fields: [
            { name: 'nom', label: 'Nom', type: 'text' as const, required: true },
            { name: 'offre', label: 'Offre', type: 'select' as const, options: ['A', 'B'] },
            { name: 'cgu', label: 'J\'accepte', type: 'checkbox' as const },
        ],
    };

    it('génère les champs étiquetés depuis la configuration', () => {
        const out = html(<DynamicForm config={config} onSubmit={async () => { }} />);
        expect(out).toContain('Demande de devis');
        expect(out).toContain('for="form-nom"');
        expect(out).toContain('id="form-offre"');
        expect(out).toContain('type="checkbox"');
        expect(out).toContain('Envoyer la demande');
        expect(out).toContain('<option value="A">A</option>');
    });

    it('peut être désactivé', () => {
        expect(html(<DynamicForm config={config} onSubmit={async () => { }} disabled />)).toContain('disabled=""');
    });
});

describe('constructeur de formulaire', () => {
    it('propose un nom technique valide depuis le libellé', async () => {
        const { nomDepuisLibelle } = await import('../editor/FormBuilder');
        expect(nomDepuisLibelle('Adresse e-mail')).toBe('adresse_e_mail');
        expect(nomDepuisLibelle('  Âge  ')).toBe('age');
        expect(nomDepuisLibelle('2e choix')).toBe('_2e_choix');
        expect(nomDepuisLibelle('')).toBe('');
    });
});
