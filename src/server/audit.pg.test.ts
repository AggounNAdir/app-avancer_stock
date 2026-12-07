/**
 * Audit infalsifiable sur PostgreSQL (ignoré sans PGPASSWORD). Base jetable.
 */
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, it } from 'node:test';
import express from 'express';
import { Client, Pool } from 'pg';
import { verifierChaine } from './auditChain.ts';

const dispo = !!process.env.PGPASSWORD;
const nomBase = `au_${Date.now()}`;
const admin = {
  host: process.env.PGHOST || 'localhost',
  port: Number(process.env.PGPORT || 5432),
  user: process.env.PGUSER || 'postgres',
  password: process.env.PGPASSWORD || '',
};
const PID = 994001;

describe('audit infalsifiable PostgreSQL', { skip: !dispo }, () => {
  let pool: Pool;
  let server: Server;
  let base = '';
  let token = '';
  let store: typeof import('./store.ts').store;
  let pg: typeof import('./db/postgres.ts');

  const post = (path: string, body: unknown = {}) =>
    fetch(`${base}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
  const lignes = async () => (await pool.query('SELECT * FROM journal_audit ORDER BY id')).rows;
  const prixEnBase = async () =>
    Number((await pool.query('SELECT prix_vente FROM produits WHERE id = $1', [PID])).rows[0]?.prix_vente);

  before(async () => {
    const c = new Client({ ...admin, database: 'postgres' });
    await c.connect();
    await c.query(`CREATE DATABASE ${nomBase}`);
    await c.end();
    process.env.PGDATABASE = nomBase;
    process.env.PG_REQUIRED = 'true';
    pool = new Pool({ ...admin, database: nomBase });

    pg = await import('./db/postgres.ts');
    await pg.initPostgresStore();
    store = (await import('./store.ts')).store;
    const { createAdminToken, empreinteMotDePasse } = await import('./security.ts');
    const { bureauRouter } = await import('./routes/bureauApi.ts');
    const { suiviNumerosMiddleware } = await import('./numerotation.ts');
    const { mutationsTransactionnelles, attendreRechargement } = await import('./mutations.ts');

    const u = store.utilisateurs.find((x) => x.role === 'admin')!;
    u.doit_changer_mdp = 0;
    token = createAdminToken(u.id, u.username, empreinteMotDePasse(u.password_hash));
    store.produits.push({
      ...store.produits[0], id: PID, code: 'PRD-AU', designation: 'Produit audit',
      prix_achat: 60, prix_vente: 100, prix_detail: 100, prix_gros: 100, prix_super_gros: 100,
      stock_actuel: 100, supprime: 0,
    } as any);
    await pg.commitStore();

    const app = express();
    app.use(express.json());
    app.use(attendreRechargement);
    app.use(mutationsTransactionnelles);
    app.post('/test/prix', (req, res) => {
      (req as any).adminUser = { username: 'tester', role: 'admin' };
      store.produits.find((p) => p.id === PID)!.prix_vente = Number(req.body.prix);
      res.json({ ok: true });
    });
    app.post('/test/refus-avec-audit', (req, res) => {
      (req as any).adminUser = { username: 'tester', role: 'admin' };
      store.produits.find((p) => p.id === PID)!.prix_vente = 1; // doit être annulé
      store.journal_audit.push({
        id: store.nextId('journal_audit'), date_action: new Date().toISOString(), utilisateur: 'tester',
        action: 'REFUS_TEST', cible_type: 'produits', cible_id: PID, details: 'refus tracé', reussite: 0,
      });
      res.status(409).json({ detail: 'refus' });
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
    await pg.libererPostgres();
    await pool.end().catch(() => {});
    const c = new Client({ ...admin, database: 'postgres' });
    await c.connect();
    await c.query(`DROP DATABASE IF EXISTS ${nomBase} WITH (FORCE)`);
    await c.end();
  });

  it('un changement de prix est tracé automatiquement avec avant, après et auteur', async () => {
    assert.equal((await post('/test/prix', { prix: 150 })).status, 200);
    const e = (await lignes()).filter((r) => r.action === 'DONNEE_MODIFIEE' && r.cible_id === PID).pop();
    assert.ok(e, 'entrée d’audit attendue');
    assert.equal(e.utilisateur, 'tester');
    const d = JSON.parse(e.details);
    assert.deepEqual(d.avant, { prix_vente: 100 });
    assert.deepEqual(d.apres, { prix_vente: 150 });
  });

  it('toutes les entrées sont chaînées et la chaîne se vérifie depuis la base', async () => {
    const r = verifierChaine(await lignes());
    assert.ok(r.ok, JSON.stringify(r));
    assert.equal(r.non_scelles, 0);
    assert.ok(r.scelles > 1);
  });

  it('la base refuse UPDATE, DELETE et TRUNCATE sur le journal', async () => {
    await assert.rejects(pool.query(`UPDATE journal_audit SET details = 'falsifié'`), /ajout seul/);
    await assert.rejects(pool.query(`DELETE FROM journal_audit`), /ajout seul/);
    await assert.rejects(pool.query(`TRUNCATE journal_audit`), /ajout seul/);
    assert.ok(verifierChaine(await lignes()).ok);
  });

  it('un refus (409) annule les données mais conserve l’audit du refus', async () => {
    const avant = await prixEnBase();
    const r = await post('/test/refus-avec-audit');
    assert.equal(r.status, 409);
    assert.equal(await prixEnBase(), avant, 'donnée annulée en base');
    assert.equal(store.produits.find((p) => p.id === PID)!.prix_vente, avant, 'donnée annulée en mémoire');
    const refus = (await lignes()).filter((x) => x.action === 'REFUS_TEST');
    assert.equal(refus.length, 1, 'audit du refus conservé');
    assert.ok(refus[0].hash, 'et scellé');
    assert.ok(verifierChaine(await lignes()).ok);
  });

  it('scelle les anciennes entrées (sans empreinte) au premier enregistrement suivant', async () => {
    await pool.query(
      `INSERT INTO journal_audit (id, date_action, utilisateur, action, details, reussite)
       VALUES (900001,'2026-01-01','ancien','VIEILLE_ACTION','avant migration',1),
              (900002,'2026-01-02','ancien','VIEILLE_ACTION','avant migration',1)`
    );
    await pg.annulerModificationsNonValidees();
    assert.equal((await post('/test/prix', { prix: 160 })).status, 200);
    const l = await lignes();
    const vieilles = l.filter((x) => x.action === 'VIEILLE_ACTION');
    assert.ok(vieilles.every((x) => x.hash && x.hash_precedent), 'anciennes entrées scellées');
    assert.ok(verifierChaine(l).ok, JSON.stringify(verifierChaine(l)));
  });

  it('une restauration complète (remplacement) ne supprime ni ne modifie le journal', async () => {
    const avant = (await lignes()).length;
    await pg.forceSyncPostgres();
    const apres = await lignes();
    assert.ok(apres.length >= avant, 'aucune entrée perdue');
    assert.ok(verifierChaine(apres).ok);
  });

  it('l’API d’intégrité répond « ok » pour un administrateur', async () => {
    const r = await fetch(`${base}/api/bureau/audit-integrite`, { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(r.status, 200);
    const body: any = await r.json();
    assert.equal(body.ok, true);
    assert.equal(body.source, 'postgresql');
    assert.ok(body.derniere_empreinte);
  });
});
