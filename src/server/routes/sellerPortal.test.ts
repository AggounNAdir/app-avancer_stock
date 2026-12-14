import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { store } from '../store.ts';
import { createVendeurToken, hashPassword, nouveauSelSession } from '../security.ts';
import { incrementerStock } from '../stock.ts';
import { creerContexteTest, reqBearer, type TestContext } from './test-setup.ts';

let ctx: TestContext;
let vendeurId: number;
let vendeurToken: string;
let clientId: number;
let produitId: number;

before(async () => {
  ctx = await creerContexteTest();
  vendeurId = 9001;
  const sessionSalt = nouveauSelSession();
  store.vendeurs.push({
    id: vendeurId,
    code: 'VND-PORTAL-TEST',
    nom: 'Vendeur Portal Test',
    tel: '',
    actif: 1,
    password_hash: hashPassword('TestVendeur#2026'),
    session_salt: sessionSalt,
  });
  vendeurToken = createVendeurToken(vendeurId, 'VND-PORTAL-TEST', sessionSalt);
  clientId = ctx.clientTestId;
  const client = store.clients.find((item) => item.id === clientId)!;
  client.vendeur_id = vendeurId;
  client.solde = 0;
  client.plafond_credit = 100000;
  client.bloquer_si_depasse = 1;
  produitId = ctx.produitTestId;
  const produit = store.produits.find((item) => item.id === produitId)!;
  incrementerStock(produit, 20, ctx.depotId);
  store.stock_camion_vendeur.push({
    id: 9001,
    vendeur_id: vendeurId,
    produit_id: produitId,
    quantite_colis: 5,
    quantite_pieces: 5,
    lots: [],
    date_maj: new Date().toISOString(),
  });
  store.vendeurs.push({
    id: 9002,
    code: 'VND-OTHER-TEST',
    nom: 'Autre vendeur',
    tel: '',
    actif: 1,
    password_hash: hashPassword('AutreVendeur#2026'),
    session_salt: nouveauSelSession(),
  });
  store.stock_camion_vendeur.push({
    id: 9002,
    vendeur_id: 9002,
    produit_id: produitId,
    quantite_colis: 8,
    quantite_pieces: 8,
    lots: [],
    date_maj: new Date().toISOString(),
  });
});

after(async () => {
  if (ctx?.server) {
    await new Promise<void>((resolve, reject) =>
      ctx.server.close((err) => (err ? reject(err) : resolve()))
    );
  }
});

test('portail vendeur : authentification, isolation, vente, demandes et remise', async () => {
  const unauthenticated = await fetch(`${ctx.base}/api/portal/vendeur/me`);
  assert.equal(unauthenticated.status, 401);

  const login = await fetch(`${ctx.base}/api/portal/auth/login-vendeur`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      code_vendeur: 'vnd-portal-test',
      password: 'TestVendeur#2026',
    }),
  });
  assert.equal(login.status, 200);
  assert.equal((await login.json()).code_vendeur, 'VND-PORTAL-TEST');
  const sessionCookie = login.headers.get('set-cookie')?.split(';')[0];
  assert.ok(sessionCookie);
  const session = await fetch(
    `${ctx.base}/api/portal/auth/session?mode=vendeur`,
    { headers: { Cookie: sessionCookie } }
  );
  assert.equal((await session.json()).authenticated, true);

  const stockResponse = await reqBearer(
    ctx.base,
    'GET',
    '/api/portal/vendeur/stock',
    vendeurToken
  );
  assert.equal(stockResponse.status, 200);
  assert.equal(stockResponse.body.length, 1);
  assert.equal(stockResponse.body[0].quantite_pieces, 5);

  const saleBody = {
    client_id: clientId,
    lignes: [{ produit_id: produitId, quantite: 1, prix_unitaire: 200 }],
    montant_recu: 100,
    mode_reglement: 'Espèces',
  };
  const saleRequest = await fetch(`${ctx.base}/api/portal/vendeur/ventes`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${vendeurToken}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': 'seller-sale-test-1',
    },
    body: JSON.stringify(saleBody),
  });
  const saleResponse = {
    status: saleRequest.status,
    body: await saleRequest.json(),
  };
  assert.equal(saleResponse.status, 201);
  const sale = saleResponse.body;
  assert.equal(sale.vendeur_id, vendeurId);
  assert.equal(store.stock_camion_vendeur.find((item) => item.vendeur_id === vendeurId)?.quantite_pieces, 4);
  assert.equal(store.versements_clients.find((item) => item.reference === sale.numero)?.caisse_id, null);

  const retrySale = await fetch(`${ctx.base}/api/portal/vendeur/ventes`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${vendeurToken}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': 'seller-sale-test-1',
    },
    body: JSON.stringify(saleBody),
  });
  assert.equal(retrySale.status, 200);
  assert.equal((await retrySale.json()).id, sale.id);
  assert.equal(store.stock_camion_vendeur.find((item) => item.vendeur_id === vendeurId)?.quantite_pieces, 4);

  const outsiderSale = await fetch(`${ctx.base}/api/portal/vendeur/ventes`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${vendeurToken}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': 'seller-sale-outsider',
    },
    body: JSON.stringify({
      client_id: ctx.clientTestId + 100,
      lignes: [{ produit_id: produitId, quantite: 1 }],
    }),
  });
  assert.equal(outsiderSale.status, 404);

  const produitCharge = store.produits.find((item) => item.id === produitId)!;
  const facteurOriginal = produitCharge.facteur_conversion;
  const uniteOriginale = produitCharge.unite;
  produitCharge.facteur_conversion = 3;
  produitCharge.unite = 'Carton (3 pcs)';
  const chargeRequest = await reqBearer(
    ctx.base,
    'POST',
    '/api/portal/vendeur/chargements',
    vendeurToken,
    {
      lignes: [{ produit_id: produitId, quantite_colis: 2 }],
    }
  );
  assert.equal(chargeRequest.status, 201);
  assert.equal(chargeRequest.body.statut, 'En attente');
  assert.equal(chargeRequest.body.lignes[0].quantite_colis, 2);
  assert.equal(chargeRequest.body.lignes[0].quantite_pieces, 0);
  assert.equal(store.stock_camion_vendeur.find((item) => item.vendeur_id === vendeurId)?.quantite_pieces, 4);
  const validateLoad = await reqBearer(
    ctx.base,
    'POST',
    `/api/bureau/chargements/${chargeRequest.body.id}/valider`,
    ctx.users.adminToken,
    { depot_id: ctx.depotId }
  );
  assert.equal(validateLoad.status, 200);
  assert.equal(validateLoad.body.statut, 'Validé');
  assert.equal(store.stock_camion_vendeur.find((item) => item.vendeur_id === vendeurId)?.quantite_pieces, 10);
  produitCharge.facteur_conversion = facteurOriginal;
  produitCharge.unite = uniteOriginale;

  const submitRemittance = await reqBearer(
    ctx.base,
    'POST',
    '/api/portal/vendeur/versements',
    vendeurToken,
    { montant: 100, mode: 'Espèces' }
  );
  assert.equal(submitRemittance.status, 201);
  assert.equal(submitRemittance.body.statut, 'En attente');
  const validateRemittance = await reqBearer(
    ctx.base,
    'POST',
    `/api/bureau/versements-vendeurs/${submitRemittance.body.id}/valider`,
    ctx.users.adminToken,
    { caisse_id: store.caisses[0]?.id }
  );
  assert.equal(validateRemittance.status, 200);
  assert.equal(validateRemittance.body.statut, 'Validé');

  const cancelRemittedSale = await reqBearer(
    ctx.base,
    'POST',
    `/api/bureau/bons-vente/${sale.id}/annuler`,
    ctx.users.adminToken
  );
  assert.equal(cancelRemittedSale.status, 409);

  const pointage = await reqBearer(
    ctx.base,
    'POST',
    '/api/portal/vendeur/pointages',
    vendeurToken,
    { client_id: clientId, latitude: 36.7, longitude: 3.0 }
  );
  assert.equal(pointage.status, 201);
  assert.equal(pointage.body.vendeur_id, vendeurId);

  const vendeur = store.vendeurs.find((item) => item.id === vendeurId)!;
  vendeur.session_salt = nouveauSelSession();
  const invalidatedSession = await reqBearer(
    ctx.base,
    'GET',
    '/api/portal/vendeur/me',
    vendeurToken
  );
  assert.equal(invalidatedSession.status, 401);
});
