/**
 * Écritures atomiques sur PostgreSQL (ignoré sans PGPASSWORD). Base jetable.
 * Vérifie : validation AVANT réponse, annulation sur échec, annulation sur erreur 4xx
 * après modification partielle, et écritures concurrentes sans perte.
 */
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, it } from 'node:test';
import express from 'express';
import { Client, Pool } from 'pg';

const dispo = !!process.env.PGPASSWORD;
const nomBase = `tx_${Date.now()}`;
const admin = {
  host: process.env.PGHOST || 'localhost',
  port: Number(process.env.PGPORT || 5432),
  user: process.env.PGUSER || 'postgres',
  password: process.env.PGPASSWORD || '',
};
const PID = 993001;

describe('écritures atomiques PostgreSQL', { skip: !dispo }, () => {
  let pool: Pool;
  let server: Server;
  let base = '';
  let token = '';
  let clientId = 0;
  let store: typeof import('./store.ts').store;

  const post = (path: string, body: unknown = {}) =>
    fetch(`${base}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
  const vente = (quantite = 1) =>
    post('/api/bureau/bons-vente', {
      client_id: clientId,
      montant_verse: 1_000_000,
      lignes: [{ produit_id: PID, quantite, prix_unitaire: 100 }],
    });
  const stockEnBase = async () =>
    Number((await pool.query('SELECT stock_actuel FROM produits WHERE id = $1', [PID])).rows[0]?.stock_actuel);

  before(async () => {
    const c = new Client({ ...admin, database: 'postgres' });
    await c.connect();
    await c.query(`CREATE DATABASE ${nomBase}`);
    await c.end();
    process.env.PGDATABASE = nomBase;
    process.env.PG_REQUIRED = 'true';
    pool = new Pool({ ...admin, database: nomBase });

    const pg = await import('./db/postgres.ts');
    await pg.initPostgresStore();
    assert.ok(pg.isPostgresActive(), 'PostgreSQL doit être actif');
    store = (await import('./store.ts')).store;
    const { createAdminToken, empreinteMotDePasse } = await import('./security.ts');
    const { bureauRouter } = await import('./routes/bureauApi.ts');
    const { suiviNumerosMiddleware } = await import('./numerotation.ts');
    const { mutationsTransactionnelles, attendreRechargement } = await import('./mutations.ts');

    const u = store.utilisateurs.find((x) => x.role === 'admin')!;
    u.doit_changer_mdp = 0;
    token = createAdminToken(u.id, u.username, empreinteMotDePasse(u.password_hash));
    store.produits.push({
      ...store.produits[0],
      id: PID,
      code: 'PRD-TX',
      designation: 'Produit transaction',
      prix_achat: 60,
      prix_moyen_pondere: 60,
      prix_vente: 100,
      prix_detail: 100,
      prix_gros: 100,
      prix_super_gros: 100,
      stock_actuel: 100,
      supprime: 0,
    } as any);
    clientId = store.clients.find((x) => x.code === 'CLT-COMPTOIR')!.id;
    await pg.commitStore();

    const app = express();
    app.use(express.json());
    app.use(attendreRechargement);
    app.use(mutationsTransactionnelles);
    // Routes de test : échec de validation en base, erreur applicative après modification partielle.
    app.post('/test/echec-validation', (_req, res) => {
      store.produits.find((p) => p.id === PID)!.stock_actuel = 7777;
      store.compteurs['TEST-NEGATIF-'] = -1; // viole CHECK (derniere_valeur >= 0)
      res.json({ ok: true });
    });
    app.post('/test/erreur-partielle', (_req, res) => {
      store.produits.find((p) => p.id === PID)!.stock_actuel = 4242;
      res.status(409).json({ detail: 'refus applicatif après modification' });
    });
    app.post('/test/suppression', (_req, res) => {
      store.produits = store.produits.filter((p) => p.id !== PID);
      res.json({ ok: true });
    });
    app.use('/api', suiviNumerosMiddleware);
    app.use('/api/bureau', bureauRouter);
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  after(async () => {
    server?.close();
    const pg = await import('./db/postgres.ts');
    await pg.libererPostgres();
    await pool.end().catch(() => {});
    const c = new Client({ ...admin, database: 'postgres' });
    await c.connect();
    await c.query(`DROP DATABASE IF EXISTS ${nomBase} WITH (FORCE)`);
    await c.end();
  });

  it('la vente est déjà en base au moment où le client reçoit la réponse', async () => {
    const avant = await stockEnBase();
    const r = await vente(3);
    assert.equal(r.status, 201);
    const body: any = await r.json();
    const enBase = await pool.query('SELECT numero FROM bons_vente WHERE numero = $1', [body.numero]);
    assert.equal(enBase.rowCount, 1, 'le bon doit être en base avant la réponse');
    assert.equal(await stockEnBase(), avant - 3);
  });

  it('un échec de validation en base renvoie 500 et annule tout (mémoire + base)', async () => {
    const avant = await stockEnBase();
    const r = await post('/test/echec-validation');
    assert.equal(r.status, 500);
    assert.equal(store.produits.find((p) => p.id === PID)!.stock_actuel, avant, 'mémoire restaurée');
    assert.equal(store.compteurs['TEST-NEGATIF-'], undefined);
    assert.equal(await stockEnBase(), avant, 'base inchangée');
  });

  it('une erreur applicative après modification partielle ne laisse aucune trace', async () => {
    const avant = await stockEnBase();
    const r = await post('/test/erreur-partielle');
    assert.equal(r.status, 409);
    assert.equal(store.produits.find((p) => p.id === PID)!.stock_actuel, avant);
    assert.equal(await stockEnBase(), avant);
  });

  it('une vente refusée (stock insuffisant) ne modifie ni stock, ni numérotation', async () => {
    const avant = await stockEnBase();
    const r = await vente(avant + 1);
    assert.equal(r.status, 409);
    assert.equal(await stockEnBase(), avant);
    const ok = await vente(1);
    assert.equal(ok.status, 201);
  });

  it('25 ventes simultanées : aucune perte, aucun doublon, stock exact en mémoire ET en base', async () => {
    const avant = await stockEnBase();
    const nbBons = Number((await pool.query('SELECT COUNT(*)::int n FROM bons_vente')).rows[0].n);
    const reps = await Promise.all(Array.from({ length: 25 }, () => vente(1)));
    assert.deepEqual(new Set(reps.map((r) => r.status)), new Set([201]));
    const numeros = (await Promise.all(reps.map((r) => r.json()))).map((b: any) => b.numero);
    assert.equal(new Set(numeros).size, 25, 'numéros distincts');
    assert.equal(await stockEnBase(), avant - 25);
    assert.equal(store.produits.find((p) => p.id === PID)!.stock_actuel, avant - 25);
    const n = Number((await pool.query('SELECT COUNT(*)::int n FROM bons_vente')).rows[0].n);
    assert.equal(n, nbBons + 25);
  });

  it('une suppression est répercutée en base sans toucher aux autres lignes', async () => {
    const nbProduits = Number((await pool.query('SELECT COUNT(*)::int n FROM produits')).rows[0].n);
    const r = await post('/test/suppression');
    assert.equal(r.status, 200);
    assert.equal((await pool.query('SELECT 1 FROM produits WHERE id = $1', [PID])).rowCount, 0);
    assert.equal(Number((await pool.query('SELECT COUNT(*)::int n FROM produits')).rows[0].n), nbProduits - 1);
  });
});
