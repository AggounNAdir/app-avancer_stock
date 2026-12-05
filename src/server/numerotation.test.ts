import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import express from 'express';
import { store } from './store.ts';
import { createAdminToken, empreinteMotDePasse } from './security.ts';
import { bureauRouter } from './routes/bureauApi.ts';
import {
  COMPTEUR_MAX,
  NumerotationDepasseeError,
  maxCompteurExistant,
  prochainNumero,
  suiviNumerosMiddleware,
} from './numerotation.ts';

const PID = 992001;
const aujourdhui = () => new Date().toISOString().slice(0, 10).replace(/-/g, '');
const PREFIXE_BV = () => `BV-${aujourdhui()}-`;
const suffixe = (numero: string) => Number(numero.slice(-6));

let server: Server;
let base = '';
let token = '';
let clientId = 0;

async function creerVente(quantite = 1) {
  const res = await fetch(`${base}/api/bureau/bons-vente`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      client_id: clientId,
      montant_verse: 1_000_000,
      lignes: [{ produit_id: PID, quantite, prix_unitaire: 100 }],
    }),
  });
  return { status: res.status, body: (await res.json()) as any };
}

before(async () => {
  const admin = store.utilisateurs.find((u) => u.role === 'admin')!;
  admin.doit_changer_mdp = 0;
  token = createAdminToken(admin.id, admin.username, empreinteMotDePasse(admin.password_hash));

  store.produits.push({
    ...store.produits[0],
    id: PID,
    designation: 'Produit numérotation',
    prix_achat: 60,
    prix_moyen_pondere: 60,
    prix_vente: 100,
    prix_detail: 100,
    prix_gros: 100,
    prix_super_gros: 100,
    stock_actuel: 100_000,
    supprime: 0,
  } as any);
  clientId = store.clients.find((c) => c.code === 'CLT-COMPTOIR')!.id;

  const app = express();
  app.use(express.json());
  app.use('/api', suiviNumerosMiddleware);
  app.use('/api/bureau', bureauRouter);
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => resolve());
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server?.close();
  store.produits = store.produits.filter((p) => p.id !== PID);
  store.bons_vente = store.bons_vente.filter((b) => !b.lignes.some((l) => l.produit_id === PID));
  store.mouvements_stock = store.mouvements_stock.filter((m) => m.produit_id !== PID);
});

describe('créations simultanées', () => {
  it('3 documents créés en parallèle (Promise.all) : 3 numéros distincts et séquentiels', async () => {
    const depart = maxCompteurExistant(PREFIXE_BV());

    const reponses = await Promise.all([creerVente(), creerVente(), creerVente()]);

    assert.deepEqual(reponses.map((r) => r.status), [201, 201, 201]);
    const numeros = reponses.map((r) => r.body.numero as string);
    assert.equal(new Set(numeros).size, 3, 'trois numéros distincts');
    for (const n of numeros) assert.match(n, /^BV-\d{8}-\d{6}$/, 'compteur sur 6 chiffres');

    const suites = numeros.map(suffixe).sort((a, b) => a - b);
    assert.deepEqual(suites, [depart + 1, depart + 2, depart + 3], 'numéros consécutifs');
  });

  it('50 documents créés en parallèle : aucun doublon, suite continue', async () => {
    const depart = maxCompteurExistant(PREFIXE_BV());
    const reponses = await Promise.all(Array.from({ length: 50 }, () => creerVente()));
    assert.ok(reponses.every((r) => r.status === 201));
    const suites = reponses.map((r) => suffixe(r.body.numero)).sort((a, b) => a - b);
    assert.equal(new Set(suites).size, 50);
    assert.deepEqual(suites, Array.from({ length: 50 }, (_, i) => depart + 1 + i));
  });

  it('tous les numéros de bons de vente stockés sont uniques', () => {
    const numeros = store.bons_vente.map((b) => b.numero);
    assert.equal(new Set(numeros).size, numeros.length);
  });
});

describe('numérotation sans trou', () => {
  it('une requête refusée (409 stock) rend son numéro : le suivant n\'a pas de trou', async () => {
    const a = await creerVente();
    const refusee = await creerVente(1_000_000); // dépasse largement le stock
    const b = await creerVente();

    assert.equal(a.status, 201);
    assert.equal(refusee.status, 409);
    assert.equal(refusee.body.code, 'STOCK_INSUFFISANT');
    assert.equal(b.status, 201);
    assert.equal(suffixe(b.body.numero), suffixe(a.body.numero) + 1);
  });
});

describe('prochainNumero', () => {
  it('ne revient pas à 0000 après 9999 : 9999 -> 010000 (plus de doublon)', () => {
    const ancien = { numero: 'BV-20990101-9999' } as any;
    store.bons_vente.push(ancien);
    try {
      assert.equal(prochainNumero('BV-20990101-'), 'BV-20990101-010000');
      assert.equal(prochainNumero('BV-20990101-'), 'BV-20990101-010001');
    } finally {
      store.bons_vente = store.bons_vente.filter((b) => b !== ancien);
    }
  });

  it('migration : démarre au plus grand numéro existant + 1, codes libres ignorés', () => {
    const faux = [
      { code: 'QQ-0007' },
      { code: 'QQ-0003' },
      { code: 'QQ-123456789' }, // code-barres : plus de 6 chiffres, ignoré
      { code: 'QQ-ABC' },
    ] as any[];
    store.fournisseurs.push(...faux);
    try {
      assert.equal(prochainNumero('QQ-'), 'QQ-000008');
    } finally {
      store.fournisseurs = store.fournisseurs.filter((f) => !faux.includes(f));
    }
  });

  it('le compteur enregistré l\'emporte sur les documents supprimés (pas de réutilisation)', () => {
    store.compteurs['YY-'] = 57; // dernier numéro attribué avant suppression du document
    assert.equal(prochainNumero('YY-'), 'YY-000058');
  });

  it('dépassement : erreur explicite, jamais de retour à zéro', () => {
    store.compteurs['ZZ-'] = COMPTEUR_MAX;
    assert.throws(
      () => prochainNumero('ZZ-'),
      (e: unknown) => {
        assert.ok(e instanceof NumerotationDepasseeError);
        assert.equal(e.code, 'NUMEROTATION_SATUREE');
        assert.equal(e.prefixe, 'ZZ-');
        return true;
      }
    );
    assert.equal(store.compteurs['ZZ-'], COMPTEUR_MAX, 'le compteur reste inchangé');
  });
});
