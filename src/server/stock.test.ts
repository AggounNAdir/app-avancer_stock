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

async function portalOrder(quantite: number) {
  const res = await fetch(base + '/api/portal/commandes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${portalToken}` },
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
    assert.deepEqual(decrementerStock(produit, 3), { avant: 3, apres: 0 });
    assert.equal(produit.stock_actuel, 0);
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
});
