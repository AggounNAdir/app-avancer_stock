import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import express from 'express';
import { store } from './store.ts';
import { createAccessToken, createAdminToken, empreinteMotDePasse } from './security.ts';
import { bureauRouter } from './routes/bureauApi.ts';
import { portalRouter } from './routes/portalApi.ts';
import { mutationsTransactionnelles } from './mutations.ts';
import {
  ajouterLotStock,
  StockInsuffisantError,
  decrementerStock,
  definirStockDepot,
  getDepotPrincipalId,
  premiereRuptureStock,
  quantiteStockReservee,
  reservationCommandeExpiree,
  stockDisponible,
  verifierStockDisponible,
} from './stock.ts';

const PID = 991001;

let server: Server;
let base = '';
let token = '';
let portalToken = '';
let portalClientId = 0;
let produit: any;
let clientId = 0;

const stockActuel = () => store.produits.find((p) => p.id === PID)!.stock_actuel;
const mouvementsDuProduit = () => store.mouvements_stock.filter((m) => m.produit_id === PID);

async function api(method: string, path: string, body?: unknown) {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, body: json as any };
}

const vente = (lignes: { quantite: number }[]) =>
  api('POST', '/api/bureau/bons-vente', {
    client_id: clientId,
    montant_verse: 1_000_000,
    lignes: lignes.map((l) => ({ produit_id: PID, quantite: l.quantite, prix_unitaire: 100 })),
  });

async function portalOrder(quantite: number, idempotencyKey?: string) {
  const res = await fetch(base + '/api/portal/commandes', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${portalToken}`,
      ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
    },
    body: JSON.stringify({ lignes: [{ produit_id: PID, quantite }] }),
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, body: json as any };
}

before(async () => {
  const admin = store.utilisateurs.find((u) => u.role === 'admin')!;
  admin.doit_changer_mdp = 0;
  token = createAdminToken(admin.id, admin.username, empreinteMotDePasse(admin.password_hash));
  const portalClient = store.clients.find((c) => c.code === 'CLT-0003')!;
  portalClientId = portalClient.id;
  portalToken = createAccessToken(
    portalClient.id,
    portalClient.code,
    empreinteMotDePasse(portalClient.password_hash)
  );

  produit = {
    ...store.produits[0],
    id: PID,
    designation: 'Produit stock test',
    prix_achat: 60,
    prix_moyen_pondere: 60,
    prix_vente: 100,
    prix_detail: 100,
    prix_gros: 100,
    prix_super_gros: 100,
    facteur_conversion: 1,
    stock_actuel: 3,
    supprime: 0,
  };
  store.produits.push(produit);
  clientId = store.clients.find((c) => c.code === 'CLT-COMPTOIR')!.id;

  const app = express();
  app.use(express.json());
  app.use(mutationsTransactionnelles);
  app.use('/api/bureau', bureauRouter);
  app.use('/api/portal', portalRouter);
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => resolve());
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server?.close();
  store.produits = store.produits.filter((p) => p.id !== PID);
  store.stock_depots = store.stock_depots.filter((s) => s.produit_id !== PID);
  store.commandes_clients = store.commandes_clients.filter(
    (c) => !c.lignes.some((l) => l.produit_id === PID)
  );
  store.bons_vente = store.bons_vente.filter((b) => !b.lignes.some((l) => l.produit_id === PID));
  store.mouvements_stock = store.mouvements_stock.filter((m) => m.produit_id !== PID);
  store.bons_achat = store.bons_achat.filter((b) => b.id !== PID);
});

describe('vente : stock insuffisant', () => {
  it('vendre 5 unités d\'un produit à stock 3 → 409, stock inchangé, aucun mouvement, aucun bon', async () => {
    const bonsAvant = store.bons_vente.length;
    const mouvementsAvant = mouvementsDuProduit().length;

    const r = await vente([{ quantite: 5 }]);

    assert.equal(r.status, 409);
    assert.equal(r.body.code, 'STOCK_INSUFFISANT');
    assert.equal(r.body.produitId, PID);
    assert.equal(r.body.disponible, 3);
    assert.equal(r.body.demande, 5);
    assert.equal(stockActuel(), 3, 'le stock ne doit pas changer');
    assert.equal(mouvementsDuProduit().length, mouvementsAvant, 'aucun mouvement ne doit être créé');
    assert.equal(store.bons_vente.length, bonsAvant, 'aucun bon ne doit être créé');
  });

  it('la même référence sur deux lignes est cumulée (2 + 2 > 3) → 409', async () => {
    const r = await vente([{ quantite: 2 }, { quantite: 2 }]);
    assert.equal(r.status, 409);
    assert.equal(r.body.code, 'STOCK_INSUFFISANT');
    assert.equal(r.body.demande, 4);
    assert.equal(r.body.disponible, 3);
    assert.equal(stockActuel(), 3);
    assert.equal(mouvementsDuProduit().length, 0);
  });

  it('vendre exactement le stock (3) est accepté ; le mouvement porte 3, pas une quantité tronquée', async () => {
    const r = await vente([{ quantite: 3 }]);
    assert.equal(r.status, 201);
    assert.equal(stockActuel(), 0);
    const mvts = mouvementsDuProduit();
    assert.equal(mvts.length, 1);
    assert.equal(mvts[0].quantite, -3);
    assert.equal(mvts[0].stock_avant, 3);
    assert.equal(mvts[0].stock_apres, 0);
  });

  it('stock à 0 : vendre 1 → 409 avec disponible = 0, rien ne change', async () => {
    const avant = mouvementsDuProduit().length;
    const r = await vente([{ quantite: 1 }]);
    assert.equal(r.status, 409);
    assert.equal(r.body.disponible, 0);
    assert.equal(r.body.demande, 1);
    assert.equal(stockActuel(), 0);
    assert.equal(mouvementsDuProduit().length, avant);
  });
});

describe('modification d\'un bon de vente', () => {
  it('le stock de l\'ancien bon est restitué : même quantité acceptée, quantité supérieure refusée', async () => {
    const bon = store.bons_vente.find((b) => b.lignes.some((l) => l.produit_id === PID))!;
    assert.equal(stockActuel(), 0);

    const ok = await api('PUT', `/api/bureau/bons-vente/${bon.id}`, {
      client_id: clientId,
      montant_verse: 1_000_000,
      lignes: [{ produit_id: PID, quantite: 3, prix_unitaire: 100 }],
    });
    assert.equal(ok.status, 200);
    assert.equal(stockActuel(), 0);

    const mvtsAvant = mouvementsDuProduit().length;
    const refuse = await api('PUT', `/api/bureau/bons-vente/${bon.id}`, {
      client_id: clientId,
      montant_verse: 1_000_000,
      lignes: [{ produit_id: PID, quantite: 4, prix_unitaire: 100 }],
    });
    assert.equal(refuse.status, 409);
    assert.equal(refuse.body.code, 'STOCK_INSUFFISANT');
    assert.equal(refuse.body.disponible, 3);
    assert.equal(refuse.body.demande, 4);
    assert.equal(stockActuel(), 0, 'stock inchangé après refus');
    assert.equal(mouvementsDuProduit().length, mvtsAvant, 'aucun mouvement créé par le refus');
    assert.equal(
      store.bons_vente.find((b) => b.id === bon.id)!.lignes[0].quantite,
      3,
      'le bon garde ses quantités'
    );
  });
});

describe('annulation d\'un achat dont le stock est déjà sorti', () => {
  it('annuler un achat de 10 alors que le stock est 0 → 409, achat et stock inchangés', async () => {
    store.bons_achat.push({
      id: PID,
      numero: 'BA-TEST-0001',
      date_bon: '2026-01-01',
      fournisseur_id: store.fournisseurs[0].id,
      total: 600,
      statut: 'Validé',
      observations: '',
      lignes: [
        {
          id: PID,
          bon_id: PID,
          produit_id: PID,
          designation: 'Produit stock test',
          quantite: 10,
          prix_unitaire: 60,
          total: 600,
          tva_taux: 0,
          total_ht: 600,
          total_ttc: 600,
        },
      ],
    } as any);
    const mvtsAvant = mouvementsDuProduit().length;

    const r = await api('POST', `/api/bureau/bons-achat/${PID}/annuler`);

    assert.equal(r.status, 409);
    assert.equal(r.body.code, 'STOCK_INSUFFISANT');
    assert.equal(r.body.demande, 10);
    assert.equal(stockActuel(), 0);
    assert.equal(store.bons_achat.find((b) => b.id === PID)!.statut, 'Validé');
    assert.equal(mouvementsDuProduit().length, mvtsAvant);
  });
});

describe('fonctions de stock', () => {
  it('verifierStockDisponible renvoie {ok, disponible}', () => {
    produit.stock_actuel = 3;
    assert.deepEqual(verifierStockDisponible(PID, 3), { ok: true, disponible: 3 });
    assert.deepEqual(verifierStockDisponible(PID, 5), { ok: false, disponible: 3 });
    assert.deepEqual(verifierStockDisponible(PID, 5, 2), { ok: true, disponible: 5 });
    produit.stock_actuel = 0;
  });

  it('decrementerStock refuse de passer sous zéro et ne modifie rien', () => {
    produit.stock_actuel = 3;
    assert.throws(() => decrementerStock(produit, 5), (e: unknown) => {
      assert.ok(e instanceof StockInsuffisantError);
      assert.deepEqual(
        { code: e.code, produitId: e.produitId, disponible: e.disponible, demande: e.demande },
        { code: 'STOCK_INSUFFISANT', produitId: PID, disponible: 3, demande: 5 }
      );
      return true;
    });
    assert.equal(produit.stock_actuel, 3);
    assert.deepEqual(decrementerStock(produit, 3), { avant: 3, apres: 0, lots: [] });
    assert.equal(produit.stock_actuel, 0);
  });

  it('sort les lots FEFO, exclut les lots expirés et le stock non affecté', () => {
    const ancienSuivi = produit.suivi_lots;
    store.lots_stock = store.lots_stock.filter((lot) => lot.produit_id !== PID);
    produit.suivi_lots = 1;
    definirStockDepot(produit, 10);
    const date = (jours: number) =>
      new Date(Date.now() + jours * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

    try {
      ajouterLotStock(PID, getDepotPrincipalId(), 'EXP', date(-1), 2);
      ajouterLotStock(PID, getDepotPrincipalId(), 'LOT-A', date(2), 3);
      ajouterLotStock(PID, getDepotPrincipalId(), 'LOT-B', date(5), 5);
      assert.equal(stockDisponible(PID), 8);

      const retrait = decrementerStock(produit, 4);
      assert.deepEqual(retrait.lots, [
        { numero_lot: 'LOT-A', date_expiration: date(2), quantite: 3 },
        { numero_lot: 'LOT-B', date_expiration: date(5), quantite: 1 },
      ]);
      assert.equal(stockActuel(), 6);
      assert.equal(stockDisponible(PID), 4);
    } finally {
      store.lots_stock = store.lots_stock.filter((lot) => lot.produit_id !== PID);
      produit.suivi_lots = ancienSuivi;
      definirStockDepot(produit, 0);
    }
  });

  it('n’affecte que du stock non affecté et réserve uniquement les lots valides', async () => {
    const ancienSuivi = produit.suivi_lots;
    store.lots_stock = store.lots_stock.filter((lot) => lot.produit_id !== PID);
    store.commandes_clients = store.commandes_clients.filter(
      (commande) => !commande.lignes.some((ligne) => ligne.produit_id === PID)
    );
    produit.suivi_lots = 1;
    definirStockDepot(produit, 3);
    const portalClient = store.clients.find((client) => client.id === portalClientId)!;
    const soldeAvant = portalClient.solde;
    const dateExpiration = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);

    try {
      const affectation = await api('POST', `/api/bureau/produits/${PID}/lots`, {
        numero_lot: 'LOT-AFFECTATION',
        date_expiration: dateExpiration,
        quantite: 2,
      });
      assert.equal(affectation.status, 201);
      assert.equal(stockDisponible(PID), 2);

      const trop = await api('POST', `/api/bureau/produits/${PID}/lots`, {
        numero_lot: 'LOT-EN-TROP',
        date_expiration: dateExpiration,
        quantite: 2,
      });
      assert.equal(trop.status, 409);

      const commande = await portalOrder(1);
      assert.equal(commande.status, 201);
      assert.equal(stockDisponible(PID), 1);
      const validation = await api(
        'POST',
        `/api/bureau/commandes-portail/${commande.body.id}/valider`,
        { forcer_plafond: true }
      );
      assert.equal(validation.status, 200);
      const mouvementVente = store.mouvements_stock.find(
        (mouvement) =>
          mouvement.document_type === 'bon_vente' &&
          mouvement.document_id === validation.body.bon_vente.id &&
          mouvement.produit_id === PID
      );
      assert.deepEqual(mouvementVente?.lots, [
        { numero_lot: 'LOT-AFFECTATION', date_expiration: dateExpiration, quantite: 1 },
      ]);
      assert.equal(stockDisponible(PID), 1);

      const sansLotValide = await portalOrder(2);
      assert.equal(sansLotValide.status, 409);
    } finally {
      store.commandes_clients = store.commandes_clients.filter(
        (commande) => !commande.lignes.some((ligne) => ligne.produit_id === PID)
      );
      store.bons_vente = store.bons_vente.filter(
        (bon) => !bon.lignes.some((ligne) => ligne.produit_id === PID)
      );
      store.mouvements_stock = store.mouvements_stock.filter(
        (mouvement) => mouvement.produit_id !== PID
      );
      portalClient.solde = soldeAvant;
      store.lots_stock = store.lots_stock.filter((lot) => lot.produit_id !== PID);
      produit.suivi_lots = ancienSuivi;
      definirStockDepot(produit, 0);
    }
  });

  it('enregistre un lot à la réception d’un achat et annule le même lot', async () => {
    const ancienSuivi = produit.suivi_lots;
    const depotId = getDepotPrincipalId();
    const fournisseur = store.fournisseurs[0];
    const soldeFournisseur = fournisseur.solde;
    store.lots_stock = store.lots_stock.filter((lot) => lot.produit_id !== PID);
    produit.suivi_lots = 1;
    definirStockDepot(produit, 0, depotId);
    const dateExpiration = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    let bonId = 0;

    try {
      const achat = await api('POST', '/api/bureau/bons-achat', {
        fournisseur_id: fournisseur.id,
        depot_id: depotId,
        lignes: [{
          produit_id: PID,
          quantite: 2,
          prix_unitaire: 60,
          numero_lot: 'LOT-ACHAT',
          date_expiration: dateExpiration,
        }],
      });
      assert.equal(achat.status, 201);
      bonId = achat.body.id;
      assert.equal(stockActuel(), 2);
      assert.equal(
        store.lots_stock.find((lot) => lot.produit_id === PID)?.numero_lot,
        'LOT-ACHAT'
      );

      const annulation = await api('POST', `/api/bureau/bons-achat/${bonId}/annuler`);
      assert.equal(annulation.status, 200);
      assert.equal(stockActuel(), 0);
      assert.equal(
        store.lots_stock.find((lot) => lot.produit_id === PID)?.quantite,
        0
      );
    } finally {
      store.bons_achat = store.bons_achat.filter((bon) => bon.id !== bonId);
      store.mouvements_stock = store.mouvements_stock.filter(
        (mouvement) => mouvement.document_id !== bonId
      );
      store.lots_stock = store.lots_stock.filter((lot) => lot.produit_id !== PID);
      fournisseur.solde = soldeFournisseur;
      produit.suivi_lots = ancienSuivi;
      definirStockDepot(produit, 0, depotId);
    }
  });

  it('premiereRuptureStock cumule les demandes par produit', () => {
    produit.stock_actuel = 3;
    const e = premiereRuptureStock([
      { produitId: PID, quantite: 2 },
      { produitId: PID, quantite: 2 },
    ]);
    assert.ok(e);
    assert.equal(e!.demande, 4);
    assert.equal(
      premiereRuptureStock([{ produitId: PID, quantite: 3 }]),
      null
    );
    produit.stock_actuel = 0;
  });

  it('soustrait les réservations actives et libère le stock après annulation ou expiration', () => {
    produit.stock_actuel = 3;
    const commandeId = PID + 1;
    const commande = {
      id: commandeId,
      numero: 'CMD-RESERVATION-TEST',
      client_id: clientId,
      date_commande: '2026-01-01',
      statut: 'En attente',
      montant_total: 200,
      reservation_depot_id: getDepotPrincipalId(),
      reservation_expire_a: new Date(Date.now() + 60_000).toISOString(),
      lignes: [{
        produit_id: PID,
        designation: produit.designation,
        quantite: 2,
        facteur_conversion: 1,
        prix_unitaire: 100,
        total: 200,
      }],
    };
    store.commandes_clients.push(commande);

    assert.equal(quantiteStockReservee(PID), 2);
    assert.equal(stockDisponible(PID), 1);
    assert.equal(premiereRuptureStock([{ produitId: PID, quantite: 2 }])?.disponible, 1);
    assert.equal(
      premiereRuptureStock([{ produitId: PID, quantite: 2 }], [], undefined, commandeId),
      null,
      'la validation peut consommer sa propre réservation'
    );

    commande.reservation_expire_a = new Date(Date.now() - 1_000).toISOString();
    assert.equal(reservationCommandeExpiree(commande), true);
    assert.equal(stockDisponible(PID), 3);

    commande.statut = 'Annulée';
    assert.equal(quantiteStockReservee(PID), 0);
    store.commandes_clients = store.commandes_clients.filter((c) => c.id !== commandeId);
    produit.stock_actuel = 0;
  });

  it('réserve le stock une seule fois pour deux commandes portail simultanées', async () => {
    definirStockDepot(produit, 3);
    const avant = store.commandes_clients.length;
    const [premiere, seconde] = await Promise.all([portalOrder(2), portalOrder(2)]);

    assert.deepEqual([premiere.status, seconde.status].sort(), [201, 409], JSON.stringify({ premiere, seconde }));
    const commandesCreees = store.commandes_clients.slice(avant);
    assert.equal(commandesCreees.length, 1);
    assert.equal(commandesCreees[0].reservation_depot_id, getDepotPrincipalId());
    assert.equal(stockDisponible(PID), 1);
    assert.ok(Date.parse(commandesCreees[0].reservation_expire_a!) > Date.now());
    assert.equal(
      [premiere, seconde].find((r) => r.status === 409)?.body.code,
      'STOCK_INSUFFISANT'
    );

    store.commandes_clients = store.commandes_clients.filter((c) => c.id !== commandesCreees[0].id);
    definirStockDepot(produit, 0);
  });

  it('fait avancer le suivi uniquement dans l’ordre prévu sans modifier stock ni bons', async () => {
    const commandeId = store.nextId('commandes_clients');
    store.commandes_clients.push({
      id: commandeId,
      numero: `CMD-SUIVI-${commandeId}`,
      client_id: clientId,
      date_commande: '2026-01-01',
      statut: 'Validée (Ajustée)',
      montant_total: 200,
      lignes: [],
    });
    const stockAvant = stockActuel();
    const bonsAvant = store.bons_vente.length;

    try {
      const saut = await api('POST', `/api/bureau/commandes-portail/${commandeId}/statut`, {
        statut: 'Expédiée',
      });
      assert.equal(saut.status, 400);

      for (const statut of ['En préparation', 'Expédiée', 'Livrée']) {
        const resultat = await api(
          'POST',
          `/api/bureau/commandes-portail/${commandeId}/statut`,
          { statut }
        );
        assert.equal(resultat.status, 200);
        assert.equal(resultat.body.statut, statut);
      }

      assert.equal(stockActuel(), stockAvant);
      assert.equal(store.bons_vente.length, bonsAvant);
    } finally {
      store.commandes_clients = store.commandes_clients.filter((c) => c.id !== commandeId);
    }
  });

  it('renvoie la commande existante quand une requête est répétée avec la même clé', async () => {
    definirStockDepot(produit, 3);
    const avant = store.commandes_clients.length;
    const key = `portal-order-${Date.now()}`;
    const [premiere, reprise] = await Promise.all([
      portalOrder(1, key),
      portalOrder(1, key),
    ]);

    assert.deepEqual([premiere.status, reprise.status].sort(), [200, 201]);
    assert.equal(premiere.body.id, reprise.body.id);
    assert.equal(premiere.body.numero, reprise.body.numero);
    const commandesCreees = store.commandes_clients.slice(avant);
    assert.equal(commandesCreees.length, 1);
    assert.equal(commandesCreees[0].cle_idempotence, key);
    assert.equal(stockDisponible(PID), 2);

    store.commandes_clients = store.commandes_clients.filter((c) => c.id !== commandesCreees[0].id);
    definirStockDepot(produit, 0);
  });
});

describe('suggestions de réapprovisionnement', () => {
  it('utilise les ventes nettes, le délai fournisseur et le stock disponible', async () => {
    const produitId = PID + 500;
    const fournisseurId = Math.max(0, ...store.fournisseurs.map((f) => f.id)) + 500;
    const fournisseur = {
      id: fournisseurId,
      code: `FRN-REAPP-${fournisseurId}`,
      nom: `Fournisseur réappro ${fournisseurId}`,
      adresse: '',
      tel: '',
      email: '',
      delai_approvisionnement_jours: 10,
      solde: 0,
    };
    const produitReappro = {
      ...produit,
      id: produitId,
      code: `PRD-REAPP-${produitId}`,
      designation: 'Produit à réapprovisionner',
      fournisseur: fournisseur.nom,
      stock_actuel: 3,
      stock_min: 5,
      suivi_lots: 0,
    };
    const dateVente = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    const dateRetour = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    const bonId = 900_501;
    const retourId = 900_502;
    store.produits.push(produitReappro);
    store.fournisseurs.push(fournisseur);
    definirStockDepot(produitReappro, 3);
    store.bons_vente.push({
      id: bonId,
      numero: `BV-REAPP-${bonId}`,
      date_bon: dateVente,
      client_id: clientId,
      total: 10_000,
      total_ht: 10_000,
      tva_total: 0,
      total_ttc: 10_000,
      montant_verse: 10_000,
      reste_payer: 0,
      statut: 'Validé',
      lignes: [{
        id: bonId,
        bon_id: bonId,
        produit_id: produitId,
        designation: produitReappro.designation,
        quantite: 100,
        prix_unitaire: 100,
        total: 10_000,
        total_ht: 10_000,
        tva_taux: 0,
        total_tva: 0,
        total_ttc: 10_000,
      }],
    });
    store.retours_vente.push({
      id: retourId,
      numero: `RV-REAPP-${retourId}`,
      date_retour: dateRetour,
      client_id: clientId,
      total: 1_000,
      statut: 'Validé',
      lignes: [{
        id: retourId,
        produit_id: produitId,
        designation: produitReappro.designation,
        quantite: 10,
        prix_unitaire: 100,
        total: 1_000,
      }],
    } as any);

    try {
      const suggestions = await api('GET', '/api/bureau/reapprovisionnement/suggestions');
      assert.equal(suggestions.status, 200);
      const recommendation = suggestions.body.suggestions.find(
        (item: any) => item.produit_id === produitId
      );
      assert.ok(recommendation);
      assert.equal(recommendation.delai_approvisionnement_jours, 10);
      assert.equal(recommendation.delai_fournisseur_connu, true);
      assert.equal(recommendation.ventes_90_jours, 90);
      assert.equal(recommendation.stock_disponible, 3);
      assert.equal(recommendation.stock_cible, 40);
      assert.equal(recommendation.quantite_suggeree, 37);

      const delaiInvalide = await api(
        'PUT',
        `/api/bureau/fournisseurs/${fournisseurId}`,
        { delai_approvisionnement_jours: -1 }
      );
      assert.equal(delaiInvalide.status, 400);
    } finally {
      store.produits = store.produits.filter((p) => p.id !== produitId);
      store.fournisseurs = store.fournisseurs.filter((f) => f.id !== fournisseurId);
      store.stock_depots = store.stock_depots.filter((s) => s.produit_id !== produitId);
      store.bons_vente = store.bons_vente.filter((b) => b.id !== bonId);
      store.retours_vente = store.retours_vente.filter((r) => r.id !== retourId);
    }
  });
});
