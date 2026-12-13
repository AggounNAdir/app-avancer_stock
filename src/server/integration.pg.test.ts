/**
 * Tests d'intégration PostgreSQL. Ignorés si PGHOST/PGPASSWORD ne sont pas définis.
 * Nécessitent pg_dump / pg_restore dans le PATH. Utilisent une base jetable.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { Client, Pool } from 'pg';

const dispo = !!process.env.PGPASSWORD;
const nomBase = `it_${Date.now()}`;
const admin = {
  host: process.env.PGHOST || 'localhost',
  port: Number(process.env.PGPORT || 5432),
  user: process.env.PGUSER || 'postgres',
  password: process.env.PGPASSWORD || '',
};

describe('intégration PostgreSQL', { skip: !dispo }, () => {
  let pool: Pool;
  const bkDir = fs.mkdtempSync(path.join(os.tmpdir(), 'it-bk-'));

  before(async () => {
    const c = new Client({ ...admin, database: 'postgres' });
    await c.connect();
    await c.query(`CREATE DATABASE ${nomBase}`);
    await c.end();
    pool = new Pool({ ...admin, database: nomBase });
    process.env.PGDATABASE = nomBase;
    process.env.BACKUP_DIR = bkDir;
  });

  after(async () => {
    await pool.end();
    const c = new Client({ ...admin, database: 'postgres' });
    await c.connect();
    await c.query(`DROP DATABASE IF EXISTS ${nomBase}`);
    await c.end();
  });

  it('applique les migrations une fois, de façon idempotente', async () => {
    await pool.query(`
      CREATE TABLE utilisateurs (id INTEGER PRIMARY KEY);
      CREATE TABLE clients (id INTEGER PRIMARY KEY);
      CREATE TABLE bons_vente (id INTEGER PRIMARY KEY);
      CREATE TABLE versements_clients (id INTEGER PRIMARY KEY);
      CREATE TABLE versements_prospects (id INTEGER PRIMARY KEY);
      CREATE TABLE mouvements_caisse (id INTEGER PRIMARY KEY);
      CREATE TABLE factures (id INTEGER PRIMARY KEY);
      CREATE TABLE commandes_clients (id INTEGER PRIMARY KEY);
    `);
    const { appliquerMigrations } = await import('./db/migrate.ts');
    const a = await appliquerMigrations(pool);
    assert.ok(a.appliquees.length >= 2);
    const b = await appliquerMigrations(pool);
    assert.equal(b.appliquees.length, 0);
    const t = await pool.query(`SELECT to_regclass('jwt_revoques') r, to_regclass('periodes_verrouillees') p`);
    assert.ok(t.rows[0].r && t.rows[0].p);
  });

  it('refuse une migration modifiée après application', async () => {
    const { appliquerMigrations } = await import('./db/migrate.ts');
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'it-mig-'));
    fs.writeFileSync(path.join(d, '0900_t.sql'), 'CREATE TABLE IF NOT EXISTS zz_t (id int);');
    await appliquerMigrations(pool, d);
    fs.writeFileSync(path.join(d, '0900_t.sql'), 'CREATE TABLE IF NOT EXISTS zz_t (id int, x int);');
    await assert.rejects(appliquerMigrations(pool, d), /modifiée après application/);
  });

  it('annule entièrement une migration en échec', async () => {
    const { appliquerMigrations } = await import('./db/migrate.ts');
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'it-mig-'));
    fs.writeFileSync(path.join(d, '0901_ko.sql'), 'CREATE TABLE zz_ko (id int); SELECT 1/0;');
    await assert.rejects(appliquerMigrations(pool, d), /Échec de la migration 0901_ko/);
    const r = await pool.query(`SELECT to_regclass('zz_ko') r`);
    assert.equal(r.rows[0].r, null, 'la table ne doit pas exister (rollback)');
  });

  it('sauvegarde chiffrée, puis restauration vérifiée dans une base jetable', async () => {
    process.env.BACKUP_ENCRYPTION_KEY = 'cle-de-test-integration';
    await pool.query(`CREATE TABLE produits (id int primary key, code text)`);
    await pool.query(`INSERT INTO produits VALUES (1,'A'),(2,'B')`);
    const { creerSauvegarde, verifierRestauration, connDepuisEnv } = await import('./backup.ts');
    const r = await creerSauvegarde({ ...connDepuisEnv(), ...admin, database: nomBase });
    assert.ok(r.chiffre && r.fichier.endsWith('.enc'));
    const n = await verifierRestauration(r.fichier, { ...admin, database: nomBase });
    assert.equal(n.produits, 2);
    const { etatSauvegardes } = await import('./backupStatus.ts');
    assert.ok(etatSauvegardes().ageSecondes! < 60);
  });

  it('détecte une sauvegarde corrompue avant restauration', async () => {
    const { preparerDump } = await import('./backup.ts');
    const f = fs.readdirSync(bkDir).find((x) => x.endsWith('.enc'))!;
    const p = path.join(bkDir, f);
    const buf = fs.readFileSync(p);
    buf[buf.length - 40] ^= 0xff;
    fs.writeFileSync(p, buf);
    await assert.rejects(preparerDump(p), /Checksum SHA-256 invalide/);
  });
});
