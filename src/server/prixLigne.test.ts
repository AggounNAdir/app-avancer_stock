import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { store } from './store.ts';
import {
  determinerPrixLigne,
  refusDePrix,
  tracerControlesPrix,
  tracerRefusPrix,
} from './prixLigne.ts';
import type { ControleLigne } from './prixLigne.ts';

const PRODUIT_ID = 990001;
const CLIENT_ID = 990001;

// Produit de test : coût 60, détail 100, gros 90, super gros 80.
let produit: any;
let client: any;

before(() => {
  produit = {
    ...store.produits[0],
    id: PRODUIT_ID,
    designation: 'Produit de test',
    prix_achat: 60,
    prix_moyen_pondere: 60,
    prix_vente: 100,
    prix_detail: 100,
    prix_gros: 90,
    prix_super_gros: 80,
    prix_special: 0,
    supprime: 0,
  };
  client = { ...store.clients[0], id: CLIENT_ID, nom: 'Client test', niveau_prix: 'detail' };
  store.produits.push(produit);
  store.clients.push(client);
});

after(() => {
  store.produits = store.produits.filter((p) => p.id !== PRODUIT_ID);
  store.clients = store.clients.filter((c) => c.id !== CLIENT_ID);
  store.prix_speciaux_clients = store.prix_speciaux_clients.filter(
    (x) => x.produit_id !== PRODUIT_ID
  );
  store.prix_paliers = store.prix_paliers.filter((x) => x.produit_id !== PRODUIT_ID);
});

const calcul = (prixEnvoye?: unknown, extra: Record<string, unknown> = {}) =>
  determinerPrixLigne({
    produitId: PRODUIT_ID,
    clientId: CLIENT_ID,
    quantite: 1,
    prixEnvoye,
    mode: 'enforce',
    ...extra,
  });

describe('prix envoyé par le client : 3 cas demandés', () => {
  it('prix ÉGAL au tarif : accepté, aucune divergence', () => {
    const r = calcul(100);
    assert.equal(r.prixTarif, 100);
    assert.equal(r.prix, 100);
    assert.equal(r.diverge, false);
    assert.equal(r.ecart, 0);
    assert.equal(r.anomalie, null);
    assert.equal(r.bloquant, false);
  });

  it('prix PLUS HAUT que le tarif : appliqué et tracé comme divergence', () => {
    const r = calcul(130);
    assert.equal(r.prixTarif, 100);
    assert.equal(r.prix, 130);
    assert.equal(r.diverge, true);
    assert.equal(r.ecart, 30);
    assert.equal(r.anomalie, null);
    assert.equal(r.bloquant, false);
  });

  it('prix PLUS BAS que le tarif (au-dessus du coût) : appliqué et tracé, non refusé', () => {
    const r = calcul(80);
    assert.equal(r.prixTarif, 100);
    assert.equal(r.prix, 80);
    assert.equal(r.diverge, true);
    assert.equal(r.ecart, -20);
    assert.equal(r.anomalie, null);
    assert.equal(r.bloquant, false);
  });
});

describe('verifierMarge appelée sur le prix final', () => {
  it('sous le coût + enforce : ligne bloquante', () => {
    const r = calcul(50, { mode: 'enforce' });
    assert.equal(r.diverge, true);
    assert.match(r.anomalie ?? '', /inférieur au coût/);
    assert.equal(r.bloquant, true);
  });

  it('sous le coût + warn : anomalie tracée mais non bloquante', () => {
    const r = calcul(50, { mode: 'warn' });
    assert.ok(r.anomalie);
    assert.equal(r.bloquant, false);
  });

  it('sous le coût + off : aucun contrôle', () => {
    const r = calcul(50, { mode: 'off' });
    assert.equal(r.anomalie, null);
    assert.equal(r.bloquant, false);
  });

  it('le tarif lui-même est contrôlé quand aucun prix n\'est envoyé', () => {
    produit.prix_detail = 55; // tarif sous le coût (60)
    try {
      const r = calcul(undefined);
      assert.equal(r.prix, 55);
      assert.equal(r.diverge, false);
      assert.equal(r.bloquant, true);
    } finally {
      produit.prix_detail = 100;
    }
  });
});

describe('prix absent ou invalide : le tarif serveur s\'applique', () => {
  for (const valeur of [undefined, null, 0, -5, 'abc', NaN, '']) {
    it(`prix envoyé = ${String(valeur)}`, () => {
      const r = calcul(valeur);
      assert.equal(r.prix, 100);
      assert.equal(r.prixEnvoye, false);
      assert.equal(r.diverge, false);
    });
  }
});

describe('hiérarchie : prix spécial client > palier > niveau > prix standard', () => {
  // Les cas s'enchaînent (palier puis prix spécial) : on remet le magasin à zéro ensuite.
  after(() => {
    store.prix_speciaux_clients = store.prix_speciaux_clients.filter(
      (x) => x.produit_id !== PRODUIT_ID
    );
    store.prix_paliers = store.prix_paliers.filter((x) => x.produit_id !== PRODUIT_ID);
  });

  it('niveau détail par défaut', () => {
    const r = calcul(undefined);
    assert.equal(r.source, 'niveau');
    assert.equal(r.prix, 100);
  });

  it('palier de quantité > niveau', () => {
    store.prix_paliers.push({
      id: 990001, produit_id: PRODUIT_ID, niveau: 'detail',
      qte_min: 10, prix: 95, actif: 1,
    } as any);
    const r = calcul(undefined, { quantite: 12 });
    assert.equal(r.source, 'palier');
    assert.equal(r.prix, 95);
  });

  it('prix spécial client > palier', () => {
    store.prix_speciaux_clients.push({
      id: 990001, client_id: CLIENT_ID, produit_id: PRODUIT_ID,
      prix_special: 85, actif: 1,
    } as any);
    const r = calcul(undefined, { quantite: 12 });
    assert.equal(r.source, 'special_client');
    assert.equal(r.prix, 85);
  });

  it('un prix envoyé est comparé au tarif résolu (ici le prix spécial)', () => {
    const r = calcul(85, { quantite: 12 });
    assert.equal(r.diverge, false);
    const r2 = calcul(100, { quantite: 12 });
    assert.equal(r2.diverge, true);
    assert.equal(r2.ecart, 15);
  });
});

describe('modification d\'un document existant', () => {
  it('prix repris à l\'identique : ni divergence, ni contrôle de marge', () => {
    const r = calcul(50, { prixPrecedent: 50 });
    assert.equal(r.inchange, true);
    assert.equal(r.diverge, false);
    assert.equal(r.anomalie, null);
    assert.equal(r.bloquant, false);
  });

  it('prix changé par rapport à l\'existant : de nouveau contrôlé', () => {
    const r = calcul(50, { prixPrecedent: 70 });
    assert.equal(r.inchange, false);
    assert.equal(r.bloquant, true);
  });
});

describe('journal d\'audit', () => {
  const ctx = {
    utilisateur: 'Testeur', cibleType: 'bon_vente', cibleId: 1,
    reference: 'BV-TEST-0001', client: 'Client test',
  };

  it('PRIX_DIVERGENT est écrit pour une ligne qui diverge, pas pour une ligne égale', () => {
    const avant = store.journal_audit.length;
    const controles: ControleLigne[] = [
      { designation: 'Ligne égale', r: calcul(100) },
      { designation: 'Ligne basse', r: calcul(80) },
    ];
    tracerControlesPrix(controles, ctx);
    const nouveaux = store.journal_audit.slice(avant);
    assert.equal(nouveaux.length, 1);
    assert.equal(nouveaux[0].action, 'PRIX_DIVERGENT');
    assert.match(nouveaux[0].details ?? '', /tarif 100\.00 DA/);
    assert.match(nouveaux[0].details ?? '', /appliqué 80\.00 DA/);
    assert.match(nouveaux[0].details ?? '', /écart -20\.00 DA/);
  });

  it('une ligne bloquante produit un refus et un audit PRIX_REFUSE (échec)', () => {
    const controles: ControleLigne[] = [{ designation: 'Ligne à perte', r: calcul(50) }];
    assert.match(refusDePrix(controles) ?? '', /^Prix refusé/);
    const avant = store.journal_audit.length;
    tracerRefusPrix(controles, { ...ctx, cibleId: null });
    const e = store.journal_audit[avant];
    assert.equal(e.action, 'PRIX_REFUSE');
    assert.equal(e.reussite, 0);
  });

  it('aucun refus quand aucune ligne n\'est bloquante', () => {
    assert.equal(refusDePrix([{ designation: 'ok', r: calcul(130) }]), null);
  });
});
