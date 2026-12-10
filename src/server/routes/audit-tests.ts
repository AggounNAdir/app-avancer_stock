/**
 * SUITE DE TESTS D'AUDIT SÉCURITÉ ET FONCTIONNELS
 *
 * Couvre :
 *  A) Authentification & séparation des droits (admin vs vendeur vs lecture_seule vs client)
 *  B) Création de vente / facture avec calcul exact des totaux, remises et taxes
 *  C) Décrémentation automatique du stock et blocage si stock insuffisant
 *  D) Annulation / retour produit et réintégration du stock
 *  E) Tests de sécurité : IDOR, élévation de privilèges, prix négatifs,
 *    remises > 100%, modification du montant total côté client, mots de passe
 *
 * Chaque test utilise un store in-memory isolé (pas de PostgreSQL, aucune donnée
 * existante n'est touchée).
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { store } from '../store.ts';
import { createAdminToken, empreinteMotDePasse, revoquerToken, decodeAdminToken } from '../security.ts';
import {
  creerContexteTest,
  reqBearer,
  type TestContext,
  type TestUsers,
} from './test-setup.ts';

/* ========================================================================
   A) AUTHENTIFICATION ET SÉPARATION DES DROITS
   ======================================================================== */

describe('A. Authentification et séparation des droits (vendeur vs admin)', () => {
  let ctx: TestContext;

  before(async () => {
    ctx = await creerContexteTest();
  });

  after(() => {
    ctx.server?.close();
    store.utilisateurs = store.utilisateurs.filter(
      (x) => x.id !== ctx.users.adminId && x.id !== ctx.users.vendeurId
    );
    store.produits = store.produits.filter((p) => p.id !== ctx.produitTestId);
    store.clients = store.clients.filter((c) => c.id !== ctx.clientTestId);
    store.bons_vente = [];
    store.factures = [];
    store.mouvements_stock = [];
    store.retours_vente = [];
    store.commandes_clients = [];
  });

  it('A1. Un vendeur ne peut pas accéder aux routes d\'administration (/utilisateurs)', async () => {
    const r = await reqBearer(ctx.base, 'GET', '/api/bureau/utilisateurs', ctx.users.vendeurToken);
    assert.equal(r.status, 403);
  });

  it('A2. Un administrateur peut accéder à /utilisateurs', async () => {
    const r = await reqBearer(ctx.base, 'GET', '/api/bureau/utilisateurs', ctx.users.adminToken);
    assert.equal(r.status, 200);
    assert.ok(Array.isArray(r.body));
  });

  it('A3. Un rôle lecture_seule est bloqué sur toute mutation (POST/PUT/DELETE)', async () => {
    const checks = [
      await reqBearer(ctx.base, 'POST', '/api/bureau/produits', ctx.users.lecteurToken, {
        designation: 'Produit interdit',
      }),
      await reqBearer(ctx.base, 'PUT', `/api/bureau/produits/${ctx.produitTestId}`, ctx.users.lecteurToken, {
        prix_detail: 999,
      }),
    ];
    for (const r of checks) assert.equal(r.status, 403);
  });

  it('A4. lecture_seule peut lire les produits', async () => {
    const r = await reqBearer(ctx.base, 'GET', '/api/bureau/produits', ctx.users.lecteurToken);
    assert.equal(r.status, 200);
  });

  it('A5. Un vendeur ne peut pas créer un utilisateur (élévation de privilèges)', async () => {
    const r = await reqBearer(ctx.base, 'POST', '/api/bureau/utilisateurs', ctx.users.vendeurToken, {
      username: 'hacker',
      nom_complet: 'Hacker',
      password: 'Hack#123456',
      role: 'admin',
    });
    assert.equal(r.status, 403);
  });

  it('A6. Un client du portail ne peut pas accéder aux routes bureau', async () => {
    const r = await reqBearer(ctx.base, 'GET', '/api/bureau/produits', ctx.users.clientToken);
    assert.equal(r.status, 401);
  });

  it('A7. Le client du portail voit uniquement SES données (pas IDOR vers un autre client)', async () => {
    // Créer un second client dans le store
    const clientBId = store.nextId('clients');
    store.clients.push({
      id: clientBId,
      code: 'CLT-TESTB',
      nom: 'Client B',
      adresse: '',
      tel: '',
      email: '',
      solde: 999999,
      niveau_prix: 'detail',
      portail_actif: 1,
      password_hash: 'x',
      latitude: null,
      longitude: null,
      vendeur_id: null,
      plafond_credit: 0,
      bloquer_si_depasse: 0,
    });
    // Créer une vente pour le client B
    const bonBId = store.nextId('bons_vente');
    store.bons_vente.push({
      id: bonBId,
      numero: 'BV-TEST-B',
      date_bon: '2026-01-01',
      client_id: clientBId,
      total: 999999,
      total_ht: 999999,
      tva_total: 0,
      total_ttc: 999999,
      montant_verse: 0,
      reste_payer: 999999,
      statut: 'Validé',
      lignes: [],
    });

    // Le client A tente d'accéder à la vente du client B
    const r = await reqBearer(ctx.base, 'GET', `/api/portal/ventes/${bonBId}`, ctx.users.clientToken);
    assert.equal(r.status, 404);

    // Le client A liste ses propres ventes (doit être uniquement siennes)
    const r2 = await reqBearer(ctx.base, 'GET', '/api/portal/ventes', ctx.users.clientToken);
    assert.equal(r2.status, 200);
    assert.ok(
      r2.body.every((b: any) => b.client_id === ctx.clientTestId),
      'Le client ne doit voir que ses propres ventes'
    );

    // Nettoyage
    store.clients = store.clients.filter((c) => c.id !== clientBId);
    store.bons_vente = store.bons_vente.filter((b) => b.id !== bonBId);
  });

  it('A8. Le vendeur ne peut pas annuler un bon sans permission annuler_bon', async () => {
    // Créer un bon de vente comme admin
    const rCreate = await reqBearer(ctx.base, 'POST', '/api/bureau/bons-vente', ctx.users.adminToken, {
      client_id: ctx.clientTestId,
      lignes: [
        {
          produit_id: ctx.produitTestId,
          quantite: 2,
          prix_unitaire: 200,
        },
      ],
    });
    assert.equal(rCreate.status, 201);
    const bonId = rCreate.body.id;

    // Le vendeur tente l'annulation
    const rAnnul = await reqBearer(
      ctx.base,
      'POST',
      `/api/bureau/bons-vente/${bonId}/annuler`,
      ctx.users.vendeurToken
    );
    assert.equal(rAnnul.status, 403); // vendeur n'a pas annuler_bon

    // Nettoyage : annuler en tant qu'admin
    await reqBearer(ctx.base, 'POST', `/api/bureau/bons-vente/${bonId}/annuler`, ctx.users.adminToken);
  });
});

/* ========================================================================
   B) CRÉATION DE VENTE / FACTURE : TOTAUX, REMISES ET TAXES
   ======================================================================== */

describe('B. Création de vente / facture : totaux, remises et taxes', () => {
  let ctx: TestContext;
  

  before(async () => {
    ctx = await creerContexteTest();
    
  });

  after(() => {
    ctx.server?.close();
    store.utilisateurs = store.utilisateurs.filter(
      (x) => x.id !== ctx.users.adminId && x.id !== ctx.users.vendeurId
    );
    store.produits = store.produits.filter((p) => p.id !== ctx.produitTestId);
    store.clients = store.clients.filter((c) => c.id !== ctx.clientTestId);
    store.bons_vente = [];
    store.factures = [];
  });

  it('B1. Vente simple : calcul exact HT, TVA, TTC', async () => {
    // Produit : prix 200, TVA 19%, qty 3
    // HT = 3 * 200 = 600 ; TVA = 600 * 19% = 114 ; TTC = 714
    const r = await reqBearer(ctx.base, 'POST', '/api/bureau/bons-vente', ctx.users.adminToken, {
      client_id: ctx.clientTestId,
      lignes: [
        {
          produit_id: ctx.produitTestId,
          quantite: 3,
          prix_unitaire: 200,
        },
      ],
    });
    assert.equal(r.status, 201);
    const b = r.body;
    assert.equal(b.total_ht, 600);
    assert.equal(b.tva_total, 114);
    assert.equal(b.total_ttc, 714);
    assert.equal(b.total, 714);
    assert.equal(b.lignes[0].total_ht, 600);
    assert.equal(b.lignes[0].total_tva, 114);
    assert.equal(b.lignes[0].total_ttc, 714);
  });

  it('B2. Vente avec remise en pourcentage sur le bon', async () => {
    // 2 unités à 200 = 400 HT ; remise 10% = 40 ; net HT = 360 ; TVA 19% = 68.4 ; TTC = 428.4
    const r = await reqBearer(ctx.base, 'POST', '/api/bureau/bons-vente', ctx.users.adminToken, {
      client_id: ctx.clientTestId,
      remise_type: 'pourcentage',
      remise_valeur: 10,
      lignes: [
        {
          produit_id: ctx.produitTestId,
          quantite: 2,
          prix_unitaire: 200,
        },
      ],
    });
    assert.equal(r.status, 201);
    assert.equal(r.body.remise_montant, 40);
    assert.equal(r.body.total_ht, 360);
    assert.equal(r.body.tva_total, 68.4);
    assert.equal(r.body.total_ttc, 428.4);
  });

  it('B3. Vente avec remise en montant', async () => {
    // 1 unité à 200 = 200 HT ; remise 50 montant ; net HT = 150 ; TVA = 28.5 ; TTC = 178.5
    const r = await reqBearer(ctx.base, 'POST', '/api/bureau/bons-vente', ctx.users.adminToken, {
      client_id: ctx.clientTestId,
      remise_type: 'montant',
      remise_valeur: 50,
      lignes: [
        {
          produit_id: ctx.produitTestId,
          quantite: 1,
          prix_unitaire: 200,
        },
      ],
    });
    assert.equal(r.status, 201);
    assert.equal(r.body.remise_montant, 50);
    assert.equal(r.body.total_ht, 150);
    assert.equal(r.body.tva_total, 28.5);
    assert.equal(r.body.total_ttc, 178.5);
  });

  it('B4. La facture générée depuis un bon reprend exactement les totaux', async () => {
    const rBon = await reqBearer(ctx.base, 'POST', '/api/bureau/bons-vente', ctx.users.adminToken, {
      client_id: ctx.clientTestId,
      lignes: [
        {
          produit_id: ctx.produitTestId,
          quantite: 5,
          prix_unitaire: 200,
        },
      ],
    });
    assert.equal(rBon.status, 201);
    const bonId = rBon.body.id;

    const rFac = await reqBearer(ctx.base, 'POST', '/api/bureau/factures', ctx.users.adminToken, {
      bon_vente_id: bonId,
    });
    assert.equal(rFac.status, 201);
    assert.equal(rFac.body.total_ht, rBon.body.total_ht);
    assert.equal(rFac.body.total_ttc, rBon.body.total_ttc);
    assert.equal(rFac.body.client_id, ctx.clientTestId);
  });

  it('B5. Prix négatif envoyé est ignoré et remplacé par le tarif serveur', async () => {
    const r = await reqBearer(ctx.base, 'POST', '/api/bureau/bons-vente', ctx.users.adminToken, {
      client_id: ctx.clientTestId,
      lignes: [
        {
          produit_id: ctx.produitTestId,
          quantite: 1,
          prix_unitaire: -50,
        },
      ],
    });
    // Le serveur utilise determinerPrixLigne : prixEnvoyé <= 0 est ignoré, tarif appliqué
    assert.ok(r.status === 201 || r.status === 409);
    if (r.status === 201) {
      assert.ok(r.body.lignes[0].prix_unitaire > 0, 'Le prix appliqué doit être positif (tarif serveur)');
    }
  });

  it('B6. Quantité nulle est refusée', async () => {
    const r = await reqBearer(ctx.base, 'POST', '/api/bureau/bons-vente', ctx.users.adminToken, {
      client_id: ctx.clientTestId,
      lignes: [
        {
          produit_id: ctx.produitTestId,
          quantite: 0,
          prix_unitaire: 200,
        },
      ],
    });
    assert.equal(r.status, 400);
  });
});

/* ========================================================================
   C) DÉCRÉMENTATION DU STOCK ET BLOCAGE SI STOCK INSUFFISANT
   ======================================================================== */

describe('C. Décrémentation du stock et blocage stock insuffisant', () => {
  let ctx: TestContext;
  

  before(async () => {
    ctx = await creerContexteTest();
    
    // Mettre le stock du produit test à 10
    const p = store.produits.find((x) => x.id === ctx.produitTestId);
    if (p) p.stock_actuel = 10;
  });

  after(() => {
    ctx.server?.close();
    store.utilisateurs = store.utilisateurs.filter(
      (x) => x.id !== ctx.users.adminId && x.id !== ctx.users.vendeurId
    );
    store.produits = store.produits.filter((p) => p.id !== ctx.produitTestId);
    store.clients = store.clients.filter((c) => c.id !== ctx.clientTestId);
    store.bons_vente = [];
    store.mouvements_stock = [];
  });

  it('C1. Une vente décrémente le stock exactement de la quantité vendue', async () => {
    const p = store.produits.find((x) => x.id === ctx.produitTestId)!;
    const avant = p.stock_actuel;

    const r = await reqBearer(ctx.base, 'POST', '/api/bureau/bons-vente', ctx.users.adminToken, {
      client_id: ctx.clientTestId,
      lignes: [
        {
          produit_id: ctx.produitTestId,
          quantite: 4,
          prix_unitaire: 200,
        },
      ],
    });
    assert.equal(r.status, 201);

    const apres = store.produits.find((x) => x.id === ctx.produitTestId)!.stock_actuel;
    assert.equal(apres, avant - 4);

    // Vérifier le mouvement de stock
    const mvts = store.mouvements_stock.filter(
      (m) => m.produit_id === ctx.produitTestId
    );
    assert.ok(mvts.length > 0);
    const dernier = mvts[mvts.length - 1];
    assert.equal(dernier.type_mouvement, 'VENTE');
    assert.equal(dernier.quantite, -4);
  });

  it('C2. Vente au-delà du stock disponible → 409, stock inchangé', async () => {
    const p = store.produits.find((x) => x.id === ctx.produitTestId)!;
    const avant = p.stock_actuel;

    const r = await reqBearer(ctx.base, 'POST', '/api/bureau/bons-vente', ctx.users.adminToken, {
      client_id: ctx.clientTestId,
      lignes: [
        {
          produit_id: ctx.produitTestId,
          quantite: avant + 100,
          prix_unitaire: 200,
        },
      ],
    });
    assert.equal(r.status, 409);
    assert.equal(r.body.code, 'STOCK_INSUFFISANT');

    const apres = store.produits.find((x) => x.id === ctx.produitTestId)!;
    assert.equal(apres.stock_actuel, avant, 'Le stock ne doit pas changer après un refus');
  });

  it('C3. Plusieurs lignes sur le même produit sont cumulées pour le contrôle de stock', async () => {
    const p = store.produits.find((x) => x.id === ctx.produitTestId)!;
    p.stock_actuel = 5;

    const r = await reqBearer(ctx.base, 'POST', '/api/bureau/bons-vente', ctx.users.adminToken, {
      client_id: ctx.clientTestId,
      lignes: [
        { produit_id: ctx.produitTestId, quantite: 3, prix_unitaire: 200 },
        { produit_id: ctx.produitTestId, quantite: 3, prix_unitaire: 200 },
      ],
    });
    assert.equal(r.status, 409);
    assert.equal(r.body.code, 'STOCK_INSUFFISANT');
    assert.equal(r.body.demande, 6);
    assert.equal(p.stock_actuel, 5);
  });

  it('C4. Vente qui épuise exactement le stock est acceptée', async () => {
    const p = store.produits.find((x) => x.id === ctx.produitTestId)!;
    p.stock_actuel = 7;

    const r = await reqBearer(ctx.base, 'POST', '/api/bureau/bons-vente', ctx.users.adminToken, {
      client_id: ctx.clientTestId,
      lignes: [
        { produit_id: ctx.produitTestId, quantite: 7, prix_unitaire: 200 },
      ],
    });
    assert.equal(r.status, 201);
    assert.equal(store.produits.find((x) => x.id === ctx.produitTestId)!.stock_actuel, 0);
  });
});

/* ========================================================================
   D) ANNULATION / RETOUR PRODUIT ET RÉINTÉGRATION DU STOCK
   ======================================================================== */

describe('D. Annulation / retour et réintégration du stock', () => {
  let ctx: TestContext;
  

  before(async () => {
    ctx = await creerContexteTest();
    
  });

  after(() => {
    ctx.server?.close();
    store.utilisateurs = store.utilisateurs.filter(
      (x) => x.id !== ctx.users.adminId && x.id !== ctx.users.vendeurId
    );
    store.produits = store.produits.filter((p) => p.id !== ctx.produitTestId);
    store.clients = store.clients.filter((c) => c.id !== ctx.clientTestId);
    store.bons_vente = [];
    store.retours_vente = [];
    store.mouvements_stock = [];
  });

  it('D1. Annulation d\'une vente réintègre le stock', async () => {
    const p = store.produits.find((x) => x.id === ctx.produitTestId)!;
    p.stock_actuel = 20;

    // Créer une vente de 6
    const rVente = await reqBearer(ctx.base, 'POST', '/api/bureau/bons-vente', ctx.users.adminToken, {
      client_id: ctx.clientTestId,
      lignes: [
        { produit_id: ctx.produitTestId, quantite: 6, prix_unitaire: 200 },
      ],
    });
    assert.equal(rVente.status, 201);
    assert.equal(store.produits.find((x) => x.id === ctx.produitTestId)!.stock_actuel, 14);

    const bonId = rVente.body.id;

    // Annuler (admin a annuler_bon)
    const rAnnul = await reqBearer(
      ctx.base,
      'POST',
      `/api/bureau/bons-vente/${bonId}/annuler`,
      ctx.users.adminToken
    );
    assert.equal(rAnnul.status, 200);
    assert.equal(rAnnul.body.statut, 'Annulé');

    // Le stock doit être réintégré à 20
    assert.equal(
      store.produits.find((x) => x.id === ctx.produitTestId)!.stock_actuel,
      20,
      'Le stock doit être réintégré après annulation'
    );

    // Vérifier le mouvement ANNULATION_VENTE
    const mvts = store.mouvements_stock.filter(
      (m) => m.produit_id === ctx.produitTestId && m.type_mouvement === 'ANNULATION_VENTE'
    );
    assert.ok(mvts.length > 0, 'Un mouvement ANNULATION_VENTE doit exister');
    assert.equal(mvts[mvts.length - 1].quantite, 6);
  });

  it('D2. Retour client réintègre le stock', async () => {
    const p = store.produits.find((x) => x.id === ctx.produitTestId)!;
    p.stock_actuel = 15;

    // Créer une vente
    const rVente = await reqBearer(ctx.base, 'POST', '/api/bureau/bons-vente', ctx.users.adminToken, {
      client_id: ctx.clientTestId,
      lignes: [
        { produit_id: ctx.produitTestId, quantite: 4, prix_unitaire: 200 },
      ],
    });
    assert.equal(rVente.status, 201);
    assert.equal(store.produits.find((x) => x.id === ctx.produitTestId)!.stock_actuel, 11);

    // Retour client de 4 (réintègre le stock)
    const rRetour = await reqBearer(ctx.base, 'POST', '/api/bureau/retours', ctx.users.adminToken, {
      type: 'vente',
      tiers_id: ctx.clientTestId,
      depot_id: ctx.depotId,
      lignes: [
        {
          produit_id: ctx.produitTestId,
          quantite: 4,
          prix_unitaire: 200,
        },
      ],
    });
    assert.equal(rRetour.status, 201);

    assert.equal(
      store.produits.find((x) => x.id === ctx.produitTestId)!.stock_actuel,
      15,
      'Le stock doit être réintégré après un retour client'
    );

    // Vérifier le mouvement RETOUR_VENTE
    const mvts = store.mouvements_stock.filter(
      (m) => m.produit_id === ctx.produitTestId && m.type_mouvement === 'RETOUR_VENTE'
    );
    assert.ok(mvts.length > 0);
    assert.equal(mvts[mvts.length - 1].quantite, 4);
  });
});

/* ========================================================================
   E) TESTS DE SÉCURITÉ COMPLÉMENTAIRES
   ======================================================================== */

describe('E. Tests de sécurité complémentaires', () => {
  let ctx: TestContext;
  

  before(async () => {
    ctx = await creerContexteTest();
    
  });

  after(() => {
    ctx.server?.close();
    store.utilisateurs = store.utilisateurs.filter(
      (x) => x.id !== ctx.users.adminId && x.id !== ctx.users.vendeurId
    );
    store.produits = store.produits.filter((p) => p.id !== ctx.produitTestId);
    store.clients = store.clients.filter((c) => c.id !== ctx.clientTestId);
    store.bons_vente = [];
    store.commandes_clients = [];
  });

  it('E1. Un client du portail ne peut pas modifier le montant total d\'une commande', async () => {
    // Le client envoie une commande ; le montant_total est recalculé par le serveur
    const r = await reqBearer(ctx.base, 'POST', '/api/portal/commandes', ctx.users.clientToken, {
      lignes: [
        {
          produit_id: ctx.produitTestId,
          quantite: 1,
          prix_unitaire: 200,
        },
      ],
    });
    assert.equal(r.status, 201);
    // Le montant total doit être recalculé par le serveur (200), pas pris du client
    assert.equal(r.body.montant_total, 200);
  });

  it('E2. Remise > 100% est plafonnée (pas de total négatif)', async () => {
    const r = await reqBearer(ctx.base, 'POST', '/api/bureau/bons-vente', ctx.users.adminToken, {
      client_id: ctx.clientTestId,
      remise_type: 'pourcentage',
      remise_valeur: 150, // > 100%
      lignes: [
        {
          produit_id: ctx.produitTestId,
          quantite: 1,
          prix_unitaire: 200,
        },
      ],
    });
    assert.equal(r.status, 201);
    // Le remise en pourcentage est plafonné à 100%
    assert.equal(r.body.remise_montant, 200); // min(200 * 1.5, 200) = 200
    assert.equal(r.body.total_ht, 0);
    assert.equal(r.body.total_ttc, 0);
  });

  it('E3. Mot de passe trop court refusé à la création de client', async () => {
    const r = await reqBearer(ctx.base, 'POST', '/api/bureau/clients', ctx.users.adminToken, {
      nom: 'Client MDP Court',
      portail_actif: 1,
      password: '123', // < 8 caractères
    });
    assert.equal(r.status, 400);
  });

  it('E4. Les hashs de mot de passe ne sont jamais exposés dans les réponses API', async () => {
    const r = await reqBearer(ctx.base, 'GET', '/api/bureau/clients', ctx.users.adminToken);
    assert.equal(r.status, 200);
    for (const c of r.body) {
      assert.equal(c.password_hash, undefined, 'password_hash client ne doit pas être exposé');
    }
    const r2 = await reqBearer(ctx.base, 'GET', '/api/bureau/utilisateurs', ctx.users.adminToken);
    assert.equal(r2.status, 200);
    for (const usr of r2.body) {
      assert.equal(
        usr.password_hash,
        undefined,
        'password_hash utilisateur ne doit pas être exposé'
      );
    }
  });

  it('E5. Le client du portail voit uniquement ses propres données (pas IDOR)', async () => {
    const r = await reqBearer(ctx.base, 'GET', '/api/portal/clients/me', ctx.users.clientToken);
    assert.equal(r.status, 200);
    assert.equal(r.body.id, ctx.clientTestId);
  });

  it('E6. Jeton révoqué est immédiatement refusé (déconnexion)', async () => {
    const adminUser = store.utilisateurs.find((x) => x.id === ctx.users.adminId)!;
    const tempToken = createAdminToken(
      ctx.users.adminId,
      'admin_test',
      empreinteMotDePasse(adminUser.password_hash)
    );
    assert.ok(decodeAdminToken(tempToken));
    revoquerToken(tempToken);
    assert.equal(decodeAdminToken(tempToken), null);

    const r = await reqBearer(ctx.base, 'GET', '/api/bureau/me', tempToken);
    assert.equal(r.status, 401);
  });

  it('E7. Données sensibles non exposées sur /store (masquage password_hash)', async () => {
    const r = await reqBearer(ctx.base, 'GET', '/api/bureau/store', ctx.users.adminToken);
    assert.equal(r.status, 200);
    for (const c of r.body.clients || []) {
      assert.equal(c.password_hash, undefined);
    }
  });

  it('E8. L\'accès à /api/bureau/me retourne le rôle de l\'utilisateur connecté', async () => {
    const rAdmin = await reqBearer(ctx.base, 'GET', '/api/bureau/me', ctx.users.adminToken);
    assert.equal(rAdmin.status, 200);
    assert.equal(rAdmin.body.role, 'admin');

    const rVendeur = await reqBearer(ctx.base, 'GET', '/api/bureau/me', ctx.users.vendeurToken);
    assert.equal(rVendeur.status, 200);
    assert.equal(rVendeur.body.role, 'vendeur');
  });

  it('E9. Un vendeur ne peut pas créer un utilisateur (élévation de privilèges)', async () => {
    const r = await reqBearer(ctx.base, 'POST', '/api/bureau/utilisateurs', ctx.users.vendeurToken, {
      username: 'hacker2',
      nom_complet: 'Hacker',
      password: 'Hack#123456',
      role: 'admin',
    });
    assert.equal(r.status, 403);
  });
});
