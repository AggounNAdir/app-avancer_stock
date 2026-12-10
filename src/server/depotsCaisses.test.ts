import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import express from 'express';
import { store } from './store.ts';
import { createAdminToken, empreinteMotDePasse } from './security.ts';
import { bureauRouter } from './routes/bureauApi.ts';
import { stockDe } from './stock.ts';

const PID = 992001;

let server: Server;
let base = '';
let token = '';
let depotPrincipalId = 0;
let depotSecondaireId = 0;
let depotTestId = 0;
let caisseTestId = 0;
let clientId = 0;
let fournisseurId = 0;

async function api(method: string, path: string, body?: unknown) {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, body: json as any };
}

before(async () => {
  store.ensureDefaultDepotsEtCaisses();
  const admin = store.utilisateurs.find((u) => u.role === 'admin')!;
  admin.doit_changer_mdp = 0;
  token = createAdminToken(admin.id, admin.username, empreinteMotDePasse(admin.password_hash));

  depotPrincipalId = store.depots.find((d) => d.est_principal === 1)!.id;
  depotSecondaireId = store.depots.find((d) => d.est_principal === 0)!.id;
  clientId = store.clients.find((c) => c.code === 'CLT-COMPTOIR')!.id;
  fournisseurId = store.fournisseurs[0].id;

  store.produits.push({
    ...store.produits[0],
    id: PID,
    code: 'PRD-DC-TEST',
    designation: 'Article Test Multi-Dépôt',
    prix_achat: 100,
    prix_moyen_pondere: 100,
    prix_vente: 180,
    prix_detail: 180,
    prix_gros: 160,
    prix_super_gros: 150,
    prix_special: 140,
    tva: 0,
    stock_actuel: 0,
    stock_min: 0,
    supprime: 0,
    actif: 1,
  });

  const app = express();
  app.use(express.json());
  app.use('/api/bureau', bureauRouter);
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => resolve());
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server?.close();
  store.produits = store.produits.filter((p) => p.id !== PID);
  store.stock_depots = store.stock_depots.filter(
    (sd) => sd.produit_id !== PID && sd.depot_id !== depotTestId
  );
  store.transferts_depots = store.transferts_depots.filter(
    (t) =>
      t.depot_dest_id !== depotTestId &&
      t.depot_source_id !== depotTestId &&
      !t.lignes.some((l) => l.produit_id === PID)
  );
  store.depots = store.depots.filter((d) => d.id !== depotTestId);
  store.bons_achat = store.bons_achat.filter(
    (ba) => !ba.lignes.some((l) => l.produit_id === PID)
  );
  store.bons_vente = store.bons_vente.filter(
    (bv) => !bv.lignes.some((l) => l.produit_id === PID)
  );
  store.mouvements_stock = store.mouvements_stock.filter((m) => m.produit_id !== PID);
  store.mouvements_caisse = store.mouvements_caisse.filter(
    (m) => m.caisse_id !== caisseTestId
  );
  store.sessions_caisse = store.sessions_caisse.filter(
    (s) => s.caisse_id !== caisseTestId
  );
  store.transferts_caisse = store.transferts_caisse.filter(
    (t) => t.caisse_dest_id !== caisseTestId && t.caisse_source_id !== caisseTestId
  );
  store.caisses = store.caisses.filter((c) => c.id !== caisseTestId);
});

describe('multi-dépôts : création, achats, transferts et ventes ciblées', () => {
  it('crée un nouveau dépôt, y réceptionne un achat et bloque la vente depuis un autre dépôt vide', async () => {
    const depRes = await api('POST', '/api/bureau/depots', {
      nom: 'Dépôt Annexe Nord',
      adresse: 'Zone Industrielle',
      responsable: 'Karim',
    });
    assert.equal(depRes.status, 201);
    depotTestId = depRes.body.id;

    // Achat de 20 unités directement dans le Dépôt Annexe Nord
    const achatRes = await api('POST', '/api/bureau/bons-achat', {
      fournisseur_id: fournisseurId,
      depot_id: depotTestId,
      lignes: [{ produit_id: PID, quantite: 20, prix_unitaire: 100 }],
    });
    assert.equal(achatRes.status, 201);
    assert.equal(achatRes.body.depot_id, depotTestId);
    assert.equal(stockDe(PID, depotTestId), 20);
    assert.equal(stockDe(PID, depotPrincipalId), 0);
    assert.equal(store.produits.find((p) => p.id === PID)!.stock_actuel, 20);

    // Tenter de vendre depuis le dépôt principal (stock = 0) → 409 STOCK_INSUFFISANT
    const venteKo = await api('POST', '/api/bureau/bons-vente', {
      client_id: clientId,
      depot_id: depotPrincipalId,
      montant_verse: 1000,
      lignes: [{ produit_id: PID, quantite: 2, prix_unitaire: 180 }],
    });
    assert.equal(venteKo.status, 409);
    assert.equal(venteKo.body.code, 'STOCK_INSUFFISANT');
    assert.equal(venteKo.body.depotId, depotPrincipalId);
  });

  it('transfère du stock entre dépôts sans changer le stock global et supporte l’annulation', async () => {
    // Suppression impossible tant que le dépôt contient du stock
    const delKo = await api('DELETE', `/api/bureau/depots/${depotTestId}`);
    assert.equal(delKo.status, 409);

    // Transfert impossible si quantité > stock du dépôt source
    const trKo = await api('POST', '/api/bureau/transferts-depots', {
      depot_source_id: depotTestId,
      depot_dest_id: depotSecondaireId,
      lignes: [{ produit_id: PID, quantite: 50 }],
    });
    assert.equal(trKo.status, 409);

    // Transfert valide de 8 unités vers le dépôt secondaire
    const trOk = await api('POST', '/api/bureau/transferts-depots', {
      depot_source_id: depotTestId,
      depot_dest_id: depotSecondaireId,
      observations: 'Réappro comptoir',
      lignes: [{ produit_id: PID, quantite: 8 }],
    });
    assert.equal(trOk.status, 201);
    assert.equal(stockDe(PID, depotTestId), 12);
    assert.equal(stockDe(PID, depotSecondaireId), 8);
    assert.equal(store.produits.find((p) => p.id === PID)!.stock_actuel, 20);

    // Annulation du transfert de 8 unités → restitue les 8 unités à la source
    const trAnnul = await api(
      'POST',
      `/api/bureau/transferts-depots/${trOk.body.id}/annuler`
    );
    assert.equal(trAnnul.status, 200);
    assert.equal(trAnnul.body.statut, 'Annulé');
    assert.equal(stockDe(PID, depotTestId), 20);
    assert.equal(stockDe(PID, depotSecondaireId), 0);
  });
});

describe('multi-caisses : sessions, ventes routées, opérations et transferts', () => {
  it('crée une caisse, ouvre une session, encaisse une vente + versement et clôture avec écart', async () => {
    const caisseRes = await api('POST', '/api/bureau/caisses', {
      nom: 'Caisse Express Test',
      type_caisse: 'comptoir',
      depot_id: depotTestId,
      solde_initial: 5000,
    });
    assert.equal(caisseRes.status, 201);
    caisseTestId = caisseRes.body.id;

    const openRes = await api('POST', `/api/bureau/caisses/${caisseTestId}/ouvrir`, {
      fond_initial: 5000,
      notes_ouverture: 'Ouverture test',
    });
    assert.equal(openRes.status, 201);
    const sessionId = openRes.body.id;
    assert.equal(openRes.body.statut, 'Ouverte');

    // Vente de 3 unités depuis depotTestId encaissée dans caisseTestId
    const venteOk = await api('POST', '/api/bureau/bons-vente', {
      client_id: clientId,
      depot_id: depotTestId,
      caisse_id: caisseTestId,
      pos_comptoir: true,
      mode_reglement: 'Espèces',
      montant_verse: 540,
      montant_recu: 600,
      lignes: [{ produit_id: PID, quantite: 3, prix_unitaire: 180 }],
    });
    assert.equal(venteOk.status, 201);
    assert.equal(venteOk.body.caisse_id, caisseTestId);
    assert.equal(venteOk.body.depot_id, depotTestId);
    assert.equal(venteOk.body.droit_timbre, 6);
    assert.equal(stockDe(PID, depotTestId), 17);

    const caisseApresVente = store.caisses.find((c) => c.id === caisseTestId)!;
    assert.equal(caisseApresVente.solde_actuel, 5546);

    // Dépense manuelle de 140 DA sur cette caisse
    const opRes = await api('POST', `/api/bureau/caisses/${caisseTestId}/operation`, {
      sens: 'SORTIE',
      type_operation: 'DEPENSE_CAISSE',
      montant: 140,
      motif: 'Fournitures test',
    });
    assert.equal(opRes.status, 201);
    assert.equal(caisseApresVente.solde_actuel, 5406);

    // Vérifier la session ouverte : fond 5000 + règlement et timbre - sorties
    const sessList = await api('GET', `/api/bureau/caisses/sessions?caisse_id=${caisseTestId}`);
    assert.equal(sessList.status, 200);
    assert.equal(sessList.body[0].solde_theorique, 5406);

    // Clôture avec comptage réel = 5450 (+44 DA après le timbre)
    const closeRes = await api(
      'POST',
      `/api/bureau/caisses/sessions/${sessionId}/cloturer`,
      {
        montant_comptage: 5450,
        notes_fermeture: 'Fin de service test',
      }
    );
    assert.equal(closeRes.status, 200);
    assert.equal(closeRes.body.statut, 'Clôturée');
    assert.equal(closeRes.body.ecart, 44);
    assert.equal(caisseApresVente.solde_actuel, 5450);

    // Transfert inter-caisses vers la caisse principale (et refus si solde insuffisant)
    const defCaisseId = store.caisses.find((c) => c.est_defaut === 1)!.id;
    const defSoldeAvant = store.caisses.find((c) => c.id === defCaisseId)!.solde_actuel;

    const trCaisseKo = await api('POST', '/api/bureau/caisses/transferts', {
      caisse_source_id: caisseTestId,
      caisse_dest_id: defCaisseId,
      montant: 999999,
    });
    assert.equal(trCaisseKo.status, 409);

    const trCaisseOk = await api('POST', '/api/bureau/caisses/transferts', {
      caisse_source_id: caisseTestId,
      caisse_dest_id: defCaisseId,
      montant: 1000,
      observations: 'Remise coffre test',
    });
    assert.equal(trCaisseOk.status, 201);
    assert.equal(caisseApresVente.solde_actuel, 4450);
    assert.equal(
      store.caisses.find((c) => c.id === defCaisseId)!.solde_actuel,
      defSoldeAvant + 1000
    );

    // Nettoyage inverse du transfert pour laisser la caisse par défaut intacte
    await api('POST', '/api/bureau/caisses/transferts', {
      caisse_source_id: defCaisseId,
      caisse_dest_id: caisseTestId,
      montant: 1000,
      observations: 'Restitution test',
    });
    assert.equal(store.caisses.find((c) => c.id === defCaisseId)!.solde_actuel, defSoldeAvant);
  });
});
