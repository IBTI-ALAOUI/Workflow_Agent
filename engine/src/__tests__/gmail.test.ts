import { describe, it, expect } from 'vitest';
import {
    analyserExpediteur, correspondAuxFiltres, extractEmailBody, planifierHistorique, shouldSkipGmailMessage, trouverIdLibelle,
    type MessageGmailLu,
} from '../triggers/gmail';

const message: MessageGmailLu = {
    from: 'Alice Martin <alice@client.fr>',
    subject: 'Demande de devis urgent',
    snippet: 'Bonjour, pouvez-vous me chiffrer',
    body: 'Je souhaite un devis pour 10 licences.',
    labelIds: ['INBOX', 'Label_12'],
};

describe('correspondAuxFiltres', () => {
    it('accepte tout quand aucun filtre n\'est configuré', () => {
        expect(correspondAuxFiltres(message, {}, null)).toBe(true);
        expect(correspondAuxFiltres(message, { filter_from: '  ', keyword: '' }, null)).toBe(true);
    });

    it('filtre par expéditeur, sans tenir compte de la casse', () => {
        expect(correspondAuxFiltres(message, { filter_from: 'ALICE@client.fr' }, null)).toBe(true);
        expect(correspondAuxFiltres(message, { filter_from: 'bob@' }, null)).toBe(false);
    });

    it('filtre par sujet', () => {
        expect(correspondAuxFiltres(message, { filter_subject: 'devis' }, null)).toBe(true);
        expect(correspondAuxFiltres(message, { filter_subject: 'facture' }, null)).toBe(false);
    });

    it('cherche le mot-clé dans le sujet, l\'extrait et le corps', () => {
        expect(correspondAuxFiltres(message, { keyword: 'urgent' }, null)).toBe(true);     // sujet
        expect(correspondAuxFiltres(message, { keyword: 'chiffrer' }, null)).toBe(true);   // extrait
        expect(correspondAuxFiltres(message, { keyword: 'licences' }, null)).toBe(true);   // corps
        expect(correspondAuxFiltres(message, { keyword: 'remboursement' }, null)).toBe(false);
    });

    it('exige le libellé demandé', () => {
        expect(correspondAuxFiltres(message, {}, 'Label_12')).toBe(true);
        expect(correspondAuxFiltres(message, {}, 'Label_99')).toBe(false);
    });

    it('combine tous les filtres (ET logique)', () => {
        expect(correspondAuxFiltres(message, { filter_from: 'alice', keyword: 'devis' }, 'INBOX')).toBe(true);
        expect(correspondAuxFiltres(message, { filter_from: 'alice', keyword: 'facture' }, 'INBOX')).toBe(false);
    });
});

describe('trouverIdLibelle', () => {
    const libelles = [{ id: 'Label_12', name: 'Clients' }, { id: 'Label_13', name: 'Factures 2026' }];

    it('retrouve un libellé par son nom, sans tenir compte de la casse', () => {
        expect(trouverIdLibelle('clients', libelles)).toBe('Label_12');
        expect(trouverIdLibelle('Factures 2026', libelles)).toBe('Label_13');
    });

    it('reconnaît les libellés système et les identifiants directs', () => {
        expect(trouverIdLibelle('inbox', [])).toBe('INBOX');
        expect(trouverIdLibelle('Label_13', libelles)).toBe('Label_13');
    });

    it('retourne null pour un libellé inconnu ou vide', () => {
        expect(trouverIdLibelle('Inexistant', libelles)).toBeNull();
        expect(trouverIdLibelle('  ', libelles)).toBeNull();
    });
});

describe('planifierHistorique', () => {
    const entree = (id: string, ...messages: string[]) => ({ id, messagesAdded: messages.map(m => ({ message: { id: m } })) });

    it('traite tout et avance au dernier historyId quand les messages tiennent dans la limite', () => {
        const plan = planifierHistorique([entree('11', 'a'), entree('12', 'b', 'c')], 10, '99');
        expect(plan).toEqual({ messageIds: ['a', 'b', 'c'], cursor: '99', complet: true });
    });

    it('s\'arrête à une frontière d\'entrée et garde le reste pour la fois suivante', () => {
        const plan = planifierHistorique([entree('11', 'a', 'b'), entree('12', 'c', 'd'), entree('13', 'e')], 3, '99');
        expect(plan).toEqual({ messageIds: ['a', 'b'], cursor: '11', complet: false });
    });

    it('ne se bloque pas quand la première entrée dépasse à elle seule la limite', () => {
        const plan = planifierHistorique([entree('11', 'a', 'b', 'c', 'd')], 2, '99');
        expect(plan.messageIds).toEqual(['a', 'b', 'c', 'd']);
        expect(plan.complet).toBe(true);
    });

    it('ignore les doublons et les entrées vides', () => {
        const plan = planifierHistorique([entree('11', 'a'), { id: '12' }, entree('13', 'a', 'b')], 10, '99');
        expect(plan.messageIds).toEqual(['a', 'b']);
    });

    it('retourne le curseur final sans message', () => {
        expect(planifierHistorique([], 10, '42')).toEqual({ messageIds: [], cursor: '42', complet: true });
    });
});

describe('shouldSkipGmailMessage', () => {
    it('ignore brouillons, corbeille et spam', () => {
        expect(shouldSkipGmailMessage(['DRAFT'])).toBe(true);
        expect(shouldSkipGmailMessage(['TRASH', 'INBOX'])).toBe(true);
        expect(shouldSkipGmailMessage(['SPAM'])).toBe(true);
    });

    it('conserve les messages inbox', () => {
        expect(shouldSkipGmailMessage(['INBOX', 'UNREAD'])).toBe(false);
        expect(shouldSkipGmailMessage([])).toBe(false);
    });
});

describe('extractEmailBody', () => {
    it('décode un message text/plain simple', () => {
        const data = Buffer.from('Bonjour', 'utf-8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_');
        const body = extractEmailBody({ mimeType: 'text/plain', body: { data } });
        expect(body.text).toBe('Bonjour');
        expect(body.html).toBe('');
    });

    it('parcourt les parties multipart imbriquées', () => {
        const text = Buffer.from('Texte', 'utf-8').toString('base64url');
        const html = Buffer.from('<p>Html</p>', 'utf-8').toString('base64url');
        const body = extractEmailBody({
            mimeType: 'multipart/mixed',
            parts: [{
                mimeType: 'multipart/alternative',
                parts: [
                    { mimeType: 'text/plain', body: { data: text } },
                    { mimeType: 'text/html', body: { data: html } },
                ],
            }],
        });
        expect(body.text).toBe('Texte');
        expect(body.html).toBe('<p>Html</p>');
    });
});

describe('analyserExpediteur', () => {
    it('sépare le nom et l\'adresse', () => {
        expect(analyserExpediteur('Alaoui Ibtissam <alaouiibtissam77@gmail.com>')).toEqual({ name: 'Alaoui Ibtissam', email: 'alaouiibtissam77@gmail.com' });
    });

    it('gère les noms entre guillemets, avec virgule ou guillemet échappé', () => {
        expect(analyserExpediteur('"Martin, Alice" <alice@exemple.fr>')).toEqual({ name: 'Martin, Alice', email: 'alice@exemple.fr' });
        expect(analyserExpediteur('"Jean \\"JB\\" Dupont" <jb@exemple.fr>').email).toBe('jb@exemple.fr');
    });

    it('gère une adresse seule, avec ou sans chevrons', () => {
        expect(analyserExpediteur('alice@exemple.fr')).toEqual({ name: '', email: 'alice@exemple.fr' });
        expect(analyserExpediteur('<alice@exemple.fr>')).toEqual({ name: '', email: 'alice@exemple.fr' });
    });

    it('met l\'adresse en minuscules et accepte les adresses avec + ou sous-domaine', () => {
        expect(analyserExpediteur('Bob <Bob.Martin+promo@Mail.Exemple.FR>').email).toBe('bob.martin+promo@mail.exemple.fr');
    });

    it('retourne des valeurs vides quand il n\'y a pas d\'adresse', () => {
        expect(analyserExpediteur('')).toEqual({ name: '', email: '' });
        expect(analyserExpediteur('Expéditeur inconnu')).toEqual({ name: '', email: '' });
        expect(analyserExpediteur(undefined as unknown as string)).toEqual({ name: '', email: '' });
    });
});
