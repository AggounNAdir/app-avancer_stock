/**
 * Périodes verrouillées : contrôle à l'annulation / modification / suppression de pièces existantes,
 * sur PostgreSQL (ignoré sans PGPASSWORD). Base jetable.
 */
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, it } from 'node:test';
import express from 'express';
import { Client, Pool } from 'pg';

const dispo = !!process.env.PGPASSWORD;
const nomBase = `pe_${Date.now()}`;
const admin = {
  host: process.env.PGHOST || 'localhost',
  port: Number(process.env.PGPORT || 5432),
  user: process.env.PGUSER || 'postgres',
  password: process.env.PGPASSWORD || '',
};
const PID = 995001;
const DATE_ANCIENNE = '2026-01-15 10:00:00';

describe('périodes verrouillées : pièces existantes', { skip: !dispo }, () => {
  let pool: Pool;
  let server: Server;
  let base = '';
  let token = '';
  let clientId = 0;
  let bonId = 0;
  let numero = '';
  let periodeId = 0;
  let store: typeof import('./store.ts').store;
  let pg: typeof import('./db/postgres.ts');

  const req = (method: string, path: string, body?: unknown) =>
    fetch(`${base}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const qteLigneEnBase = async () =>
    Number((await pool.query('SELECT quantite FROM lignes_vente WHERE bon_id = $1', [bonId])).rows[0]?.quantite);
  const stockEnBase = async () =>
    Number((await pool.query('SELECT stock_actuel FROM produits WHERE id = $1', [PID])).rows[0].stock_actuel);
  const bonEnBase = async () => (await pool.query('SELECT * FROM bons_vente WHERE id = $1', [bonId])).rows[0];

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
    const { reinitialiserPeriodes } = await import('./periodes.ts');
    reinitialiserPeriodes();

    const u = store.utilisateurs.find((x) => x.role === 'admin')!;
    u.doit_changer_mdp = 0;
    token = createAdminToken(u.id, u.username, empreinteMotDePasse(u.password_hash));
    store.produits.push({
      ...store.produits[0], id: PID, code: 'PRD-PE', designation: 'Produit période',
      prix_achat: 60, prix_moyen_pondere: 60, prix_vente: 100, prix_detail: 100, prix_gros: 100, prix_super_gros: 100,
      stock_actuel: 100, supprime: 0,
    } as any);
    clientId = store.clients.find((x) => x.code === 'CLT-COMPTOIR')!.id;
    await pg.commitStore();

    const app = express();
    app.use(express.json());
    app.use(attendreRechargement);
    app.use(mutationsTransactionnelles);
    const bon = () => store.bons_vente.find((b) => b.id === bonId)!;
    app.post('/test/date-ancienne', (_q, res) => {
      bon().date_bon = DATE_ANCIENNE;
      res.json({ ok: true });
    });
    app.post('/test/annuler', (_q, res) => {
      bon().statut = 'Annulé';
      res.json({ ok: true });
    });
    app.post('/test/supprimer', (_q, res) => {
      store.bons_vente = store.bons_vente.filter((b) => b.id !== bonId);
      res.json({ ok: true });
    });
    app.post('/test/encaisser', (_q, res) => {
      bon().montant_verse = bon().total_ttc;
      bon().reste_payer = 0;
      res.json({ ok: true });
    });
    app.post('/test/cloner-dans-periode', (_q, res) => {
      const copie = structuredClone(bon());
      copie.id = 777001;
      copie.numero = 'BV-CLONE-1';
      store.bons_vente.push(copie);
      res.json({ ok: true });
    });
    app.use('/api', suiviNumerosMiddleware);
    app.use('/api/bureau', bureauRouter);
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    // Une vente (aujourd'hui), puis on la date en janvier AVANT de verrouiller janvier.
    const r = await req('POST', '/api/bureau/bons-vente', {
      client_id: clientId,
      montant_verse: 0,
      lignes: [{ produit_id: PID, quantite: 2, prix_unitaire: 100 }],
    });
    assert.equal(r.status, 201);
    const b: any = await r.json();
    bonId = b.id;
    numero = b.numero;
    assert.equal((await req('POST', '/test/date-ancienne')).status, 200);
    const v = await req('POST', '/api/bureau/periodes-verrouillees', {
      date_debut: '2026-01-01', date_fin: '2026-01-31', motif: 'Clôture janvier',
    });
    assert.equal(v.status, 201);
    periodeId = ((await v.json()) as any).id;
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

  it('la vraie route de modification d’un bon est refusée (423) : bon, lignes et stock intacts', async () => {
    const stock = await stockEnBase();
    const r = await req('PUT', `/api/bureau/bons-vente/${bonId}`, {
      client_id: clientId,
      montant_verse: 0,
      lignes: [{ produit_id: PID, quantite: 3, prix_unitaire: 100 }],
    });
    assert.equal(r.status, 423);
    const body: any = await r.json();
    assert.match(body.detail, /verrouillée du 2026-01-01 au 2026-01-31/);
    assert.match(body.detail, new RegExp(numero));
    assert.equal(await qteLigneEnBase(), 2, 'ligne inchangée en base');
    assert.equal(store.bons_vente.find((b) => b.id === bonId)!.lignes[0].quantite, 2, 'et en mémoire');
    assert.equal(await stockEnBase(), stock, 'stock inchangé');
    assert.equal(store.produits.find((p) => p.id === PID)!.stock_actuel, stock);
  });

  it('l’annulation de la pièce est refusée, statut inchangé', async () => {
    const r = await req('POST', '/test/annuler');
    assert.equal(r.status, 423);
    assert.match(((await r.json()) as any).detail, /annulation refusée/);
    assert.equal((await bonEnBase()).statut, 'Validé');
    assert.equal(store.bons_vente.find((b) => b.id === bonId)!.statut, 'Validé');
  });

  it('la suppression de la pièce est refusée', async () => {
    const r = await req('POST', '/test/supprimer');
    assert.equal(r.status, 423);
    assert.ok(await bonEnBase(), 'bon toujours en base');
    assert.ok(store.bons_vente.some((b) => b.id === bonId), 'et en mémoire');
  });

  it('une pièce créée avec une date dans la période est refusée', async () => {
    const r = await req('POST', '/test/cloner-dans-periode');
    assert.equal(r.status, 423);
    assert.ok(!store.bons_vente.some((b) => b.id === 777001));
  });

  it('un encaissement sur la pièce ancienne reste possible', async () => {
    const r = await req('POST', '/test/encaisser');
    assert.equal(r.status, 200);
    assert.equal(Number((await bonEnBase()).reste_payer), 0);
  });

  it('une vente d’aujourd’hui reste possible pendant que janvier est verrouillé', async () => {
    const r = await req('POST', '/api/bureau/bons-vente', {
      client_id: clientId, montant_verse: 0, lignes: [{ produit_id: PID, quantite: 1, prix_unitaire: 100 }],
    });
    assert.equal(r.status, 201);
  });

  it('chaque refus est tracé dans le journal d’audit (chaîne intacte)', async () => {
    const { verifierChaine } = await import('./auditChain.ts');
    const l = (await pool.query('SELECT * FROM journal_audit ORDER BY id')).rows;
    const refus = l.filter((x) => x.action === 'ECRITURE_REFUSEE_PERIODE');
    assert.ok(refus.length >= 4, `refus tracés : ${refus.length}`);
    assert.equal(refus[0].reussite, 0);
    assert.ok(verifierChaine(l).ok);
  });

  it('après déverrouillage par l’administrateur, la modification passe', async () => {
    const d = await req('DELETE', `/api/bureau/periodes-verrouillees/${periodeId}`);
    assert.equal(d.status, 200);
    const r = await req('PUT', `/api/bureau/bons-vente/${bonId}`, {
      client_id: clientId,
      montant_verse: 0,
      lignes: [{ produit_id: PID, quantite: 3, prix_unitaire: 100 }],
    });
    assert.equal(r.status, 200);
    assert.equal(await qteLigneEnBase(), 3);
  });
});
