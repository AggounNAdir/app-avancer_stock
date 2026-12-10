import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import express from 'express';
import { store } from './store.ts';
import { createAdminToken, empreinteMotDePasse } from './security.ts';
import { bureauRouter } from './routes/bureauApi.ts';
import { calculerEtatsComptables } from '../shared/comptabilite.ts';

let server: Server;
let base = '';
let adminToken = '';

async function reqJson(
  method: string,
  path: string,
  token: string,
  body?: unknown
) {
  const res = await fetch(base + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, body: json as any };
}

before(async () => {
  const admin = store.utilisateurs.find((u) => u.role === 'admin')!;
  admin.doit_changer_mdp = 0;
  adminToken = createAdminToken(
    admin.id,
    admin.username,
    empreinteMotDePasse(admin.password_hash)
  );

  const app = express();
  app.use(express.json());
  app.use('/api/bureau', bureauRouter);
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => resolve());
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

describe('Moteur comptable partagé (HT / TVA / COGS / Variation de stock)', () => {
  it('calcule correctement CA net HT, COGS, variation de stock, TVA nette, charges et trésorerie en excluant les annulés', () => {
    const etats = calculerEtatsComptables({
      produits: [
        { id: 1, stock_actuel: 10, prix_achat: 100, prix_moyen_pondere: 100, tva: 19, actif: 1, supprime: 0 },
        { id: 2, stock_actuel: 5, prix_achat: 200, prix_moyen_pondere: 200, tva: 9, actif: 1, supprime: 0 },
      ],
      clients: [{ id: 1, solde: 1500 }],
      fournisseurs: [{ id: 1, solde: 800 }],
      bons_vente: [
        {
          id: 10,
          numero: 'BV-1',
          date_bon: '2026-03-01',
          client_id: 1,
          total: 1190,
          total_ht: 1000,
          tva_total: 190,
          total_ttc: 1190,
          statut: 'Validé',
          lignes: [{ produit_id: 1, quantite: 5 }],
        },
        {
          id: 11,
          numero: 'BV-2',
          date_bon: '2026-03-02',
          client_id: 1,
          total: 9999,
          total_ht: 8400,
          tva_total: 1599,
          total_ttc: 9999,
          statut: 'Annulé',
          lignes: [{ produit_id: 1, quantite: 20 }],
        },
      ],
      bons_achat: [
        {
          id: 20,
          numero: 'BA-1',
          date_bon: '2026-03-01',
          fournisseur_id: 1,
          total: 2380,
          total_ht: 2000,
          tva_total: 380,
          total_ttc: 2380,
          statut: 'Validé',
        },
      ],
      retours_vente: [
        {
          id: 30,
          numero: 'RV-1',
          date_retour: '2026-03-03',
          total_ht: 200,
          tva_total: 38,
          total: 238,
          statut: 'Validé',
          lignes: [{ produit_id: 1, quantite: 1 }],
        },
      ],
      retours_achat: [],
      mouvements_stock: [
        {
          id: 100,
          produit_id: 1,
          type_mouvement: 'VENTE',
          quantite: -5,
          cout_unitaire: 100,
          valeur: -500,
          document_type: 'bon_vente',
          document_id: 10,
        },
        {
          id: 101,
          produit_id: 1,
          type_mouvement: 'RETOUR_VENTE',
          quantite: 1,
          cout_unitaire: 100,
          valeur: 100,
          document_type: 'retour_vente',
          document_id: 30,
        },
      ],
      caisses: [
        { id: 1, nom: 'Caisse Espèces', type_caisse: 'comptoir', solde_actuel: 4500, actif: 1 },
        { id: 2, nom: 'Banque BNA', type_caisse: 'banque', solde_actuel: 12000, actif: 1 },
      ],
      mouvements_caisse: [
        { id: 1, sens: 'SORTIE', type_operation: 'DEPENSE_CAISSE', montant: 120 },
        { id: 2, sens: 'SORTIE', type_operation: 'TRANSFERT_SORTIE', montant: 500 },
        { id: 3, sens: 'SORTIE', type_operation: 'VERSEMENT_FOURNISSEUR', montant: 300 },
      ],
    });

    assert.equal(etats.caBrutHT, 1000);
    assert.equal(etats.retoursVenteHT, 200);
    assert.equal(etats.caNetHT, 800);
    assert.equal(etats.tvaCollecteeBrute, 190);
    assert.equal(etats.tvaRetoursVente, 38);
    assert.equal(etats.tvaCollecteeNette, 152);
    assert.equal(etats.achatsNetHT, 2000);
    assert.equal(etats.tvaDeductibleNette, 380);
    assert.equal(etats.tvaADecaisser, -228);
    assert.equal(etats.cogsBrutHT, 500);
    assert.equal(etats.cogsRetoursHT, 100);
    assert.equal(etats.cogsHT, 400);
    assert.equal(etats.variationStock, 1600);
    assert.equal(etats.margeBrute, 400);
    assert.equal(etats.chargesExploitation, 120);
    assert.equal(etats.resultatNet, 280);
    assert.equal(etats.valeurStockFinal, 2000);
    assert.equal(etats.tresorerieEspeces, 4500);
    assert.equal(etats.tresorerieBanque, 12000);
    assert.equal(etats.tresorerieTotale, 16500);
  });
});

describe('TVA réelle sur validation portail & retours clients', () => {
  it('valide une commande portail avec TVA mixte (0%, 9%, 19%) sans forcer 19%', async () => {
    const prod0 = store.nextId('produits');
    const prod9 = store.nextId('produits');
    const prod19 = store.nextId('produits');
    store.produits.push(
      {
        id: prod0,
        code: `P0-${prod0}`,
        designation: 'Produit Exonéré 0%',
        unite: 'Pcs',
        facteur_conversion: 1,
        prix_achat: 50,
        prix_moyen_pondere: 50,
        cout_total_stock: 5000,
        prix_super_gros: 100,
        prix_gros: 100,
        prix_detail: 100,
        prix_special: 100,
        prix_vente: 100,
        tva: 0,
        stock_actuel: 100,
        stock_min: 5,
        stock_retours_pieces: 0,
        actif: 1,
        supprime: 0,
      },
      {
        id: prod9,
        code: `P9-${prod9}`,
        designation: 'Produit Réduit 9%',
        unite: 'Pcs',
        facteur_conversion: 1,
        prix_achat: 50,
        prix_moyen_pondere: 50,
        cout_total_stock: 5000,
        prix_super_gros: 109,
        prix_gros: 109,
        prix_detail: 109,
        prix_special: 109,
        prix_vente: 109,
        tva: 9,
        stock_actuel: 100,
        stock_min: 5,
        stock_retours_pieces: 0,
        actif: 1,
        supprime: 0,
      },
      {
        id: prod19,
        code: `P19-${prod19}`,
        designation: 'Produit Standard 19%',
        unite: 'Pcs',
        facteur_conversion: 1,
        prix_achat: 50,
        prix_moyen_pondere: 50,
        cout_total_stock: 5000,
        prix_super_gros: 119,
        prix_gros: 119,
        prix_detail: 119,
        prix_special: 119,
        prix_vente: 119,
        tva: 19,
        stock_actuel: 100,
        stock_min: 5,
        stock_retours_pieces: 0,
        actif: 1,
        supprime: 0,
      }
    );

    const client = store.clients.find((c) => c.code !== 'CLT-COMPTOIR') || store.clients[0];
    const cmdId = store.nextId('commandes_clients');
    store.commandes_clients.push({
      id: cmdId,
      numero: `CMD-TVA-${cmdId}`,
      client_id: client.id,
      date_commande: '2026-03-10',
      statut: 'En attente',
      montant_total: 328,
      lignes: [
        { produit_id: prod0, designation: 'Produit Exonéré 0%', quantite: 1, prix_unitaire: 100, facteur_conversion: 1, total: 100 },
        { produit_id: prod9, designation: 'Produit Réduit 9%', quantite: 1, prix_unitaire: 109, facteur_conversion: 1, total: 109 },
        { produit_id: prod19, designation: 'Produit Standard 19%', quantite: 1, prix_unitaire: 119, facteur_conversion: 1, total: 119 },
      ],
    });

    const res = await reqJson(
      'POST',
      `/api/bureau/commandes-portail/${cmdId}/valider`,
      adminToken,
      { forcer_plafond: true }
    );
    assert.equal(res.status, 200);
    const bon = res.body.bon_vente;
    assert.equal(bon.total_ht, 300);
    assert.equal(bon.tva_total, 28);
    assert.equal(bon.total_ttc, 328);
    assert.equal(bon.lignes[0].tva_taux, 0);
    assert.equal(bon.lignes[0].total_tva, 0);
    assert.equal(bon.lignes[1].tva_taux, 9);
    assert.equal(bon.lignes[1].total_ht, 100);
    assert.equal(bon.lignes[1].total_tva, 9);
    assert.equal(bon.lignes[2].tva_taux, 19);
    assert.equal(bon.lignes[2].total_ht, 100);
    assert.equal(bon.lignes[2].total_tva, 19);
  });

  it('applique la TVA produit sur le retour client et gère le remboursement caisse optionnel', async () => {
    const prodId = store.nextId('produits');
    store.produits.push({
      id: prodId,
      code: `PR-${prodId}`,
      designation: 'Article Retour 19%',
      unite: 'Pcs',
      facteur_conversion: 1,
      prix_achat: 60,
      prix_moyen_pondere: 60,
      cout_total_stock: 600,
      prix_super_gros: 100,
      prix_gros: 100,
      prix_detail: 100,
      prix_special: 100,
      prix_vente: 100,
      tva: 19,
      stock_actuel: 10,
      stock_min: 2,
      stock_retours_pieces: 0,
      actif: 1,
      supprime: 0,
    });

    const client = store.clients.find((c) => c.code !== 'CLT-COMPTOIR')!;
    client.solde = 500;
    const soldeAvant = client.solde;

    const r1 = await reqJson('POST', '/api/bureau/retours', adminToken, {
      type: 'vente',
      tiers_id: client.id,
      date_retour: '2026-03-10',
      motif: 'Défaut emballage',
      lignes: [{ produit_id: prodId, quantite: 2, prix_unitaire: 100 }],
    });
    assert.equal(r1.status, 201);
    assert.equal(r1.body.total_ht, 200);
    assert.equal(r1.body.tva_total, 38);
    assert.equal(r1.body.total, 238);
    assert.equal(r1.body.lignes[0].tva_taux, 19);
    assert.equal(r1.body.lignes[0].total_ht, 200);
    assert.equal(r1.body.lignes[0].total_tva, 38);
    assert.equal(client.solde, Number((soldeAvant - 238).toFixed(2)));

    // Retour remboursé en caisse
    const caisse = store.caisses.find((c) => c.actif === 1)!;
    caisse.solde_actuel = 2000;
    const r2 = await reqJson('POST', '/api/bureau/retours', adminToken, {
      type: 'vente',
      tiers_id: client.id,
      date_retour: '2026-03-10',
      motif: 'Remboursement immédiat',
      rembourser_caisse: true,
      caisse_id: caisse.id,
      lignes: [{ produit_id: prodId, quantite: 1, prix_unitaire: 100 }],
    });
    assert.equal(r2.status, 201);
    assert.equal(r2.body.rembourse_caisse, true);
    assert.equal(caisse.solde_actuel, 1881);

    const delR2 = await reqJson(
      'DELETE',
      `/api/bureau/retours/vente/${r2.body.id}`,
      adminToken
    );
    assert.equal(delR2.status, 200);
    assert.equal(caisse.solde_actuel, 2000);
  });
});

describe('Immutabilité des factures validées et émission d’Avoir', () => {
  it('interdit la suppression et la modification des montants/TVA/date sur facture émise, et autorise un Avoir + ré-facturation', async () => {
    const client = store.clients.find((c) => c.code !== 'CLT-COMPTOIR')!;
    client.nif = client.nif || '099900000000001';
    client.rc = client.rc || client.nrc || '16/00-TEST';
    const prod = store.produits[0];
    const bonId = store.nextId('bons_vente');
    const bonNum = `BV-IMMUT-${bonId}`;
    store.bons_vente.push({
      id: bonId,
      numero: bonNum,
      date_bon: '2026-03-11',
      client_id: client.id,
      total: 1190,
      total_ht: 1000,
      tva_total: 190,
      total_ttc: 1190,
      montant_verse: 0,
      reste_payer: 1190,
      statut: 'Validé',
      lignes: [
        {
          id: store.nextId('lignes_vente'),
          bon_id: bonId,
          produit_id: prod.id,
          designation: prod.designation,
          quantite: 1,
          prix_unitaire: 1000,
          total: 1190,
          total_ht: 1000,
          tva_taux: 19,
          total_tva: 190,
          total_ttc: 1190,
        },
      ],
    });

    const createFac = await reqJson('POST', '/api/bureau/factures', adminToken, {
      bon_vente_id: bonId,
      date_facture: '2026-03-11',
    });
    assert.equal(createFac.status, 201);
    const facId = createFac.body.id;
    assert.equal(createFac.body.tva, 19);
    assert.equal(createFac.body.type_facture, 'FACTURE');

    // Suppression interdite (409)
    const delFac = await reqJson('DELETE', `/api/bureau/factures/${facId}`, adminToken);
    assert.equal(delFac.status, 409);

    // Modification TVA / montant / annulation directe interdite (409)
    const mutTva = await reqJson('PUT', `/api/bureau/factures/${facId}`, adminToken, {
      tva: 9,
    });
    assert.equal(mutTva.status, 409);

    const mutAnnul = await reqJson('PUT', `/api/bureau/factures/${facId}`, adminToken, {
      statut: 'Annulée',
    });
    assert.equal(mutAnnul.status, 409);

    // Suivi règlement autorisé
    const mutPayee = await reqJson('PUT', `/api/bureau/factures/${facId}`, adminToken, {
      statut: 'Payée',
      observations: 'Réglée par virement',
    });
    assert.equal(mutPayee.status, 200);
    assert.equal(mutPayee.body.statut, 'Payée');

    // Émission d'un avoir
    const createAvoir = await reqJson('POST', `/api/bureau/factures/${facId}/avoir`, adminToken, {
      date_facture: '2026-03-12',
      motif: 'Erreur de facturation client',
      annuler_bon: false,
    });
    assert.equal(createAvoir.status, 201);
    assert.ok(String(createAvoir.body.avoir.numero).startsWith('AV-'));
    assert.equal(createAvoir.body.avoir.type_facture, 'AVOIR');
    assert.equal(createAvoir.body.avoir.total_ht, -1000);
    assert.equal(createAvoir.body.avoir.total_ttc, -1190);
    assert.equal(createAvoir.body.avoir.facture_origine_id, facId);
    assert.equal(createAvoir.body.facture_origine.statut, 'Annulée par avoir');

    // Double avoir bloqué (409)
    const doubleAvoir = await reqJson('POST', `/api/bureau/factures/${facId}/avoir`, adminToken, {
      motif: 'Deuxième avoir',
    });
    assert.equal(doubleAvoir.status, 409);

    // Avoir lui-même immuable
    const editAvoir = await reqJson(
      'PUT',
      `/api/bureau/factures/${createAvoir.body.avoir.id}`,
      adminToken,
      { observations: 'Triche' }
    );
    assert.equal(editAvoir.status, 409);

    // Le bon non annulé peut être re-facturé proprement après avoir
    const refac = await reqJson('POST', '/api/bureau/factures', adminToken, {
      bon_vente_id: bonId,
      date_facture: '2026-03-12',
    });
    assert.equal(refac.status, 201);
    assert.notEqual(refac.body.id, facId);
  });
});
