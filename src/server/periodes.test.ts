import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { dateValide, jour, periodesRouter, reinitialiserPeriodes, verrouilleurPeriodes } from './periodes.ts';

function appTest(role: string) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as any).adminUser = { id: 1, username: 'u', role };
    next();
  });
  app.use(verrouilleurPeriodes);
  app.use('/periodes-verrouillees', periodesRouter);
  app.post('/ventes', (_req, res) => res.json({ ok: true }));
  return app;
}

async function appeler(app: express.Express, method: string, path: string, body?: unknown) {
  const srv = app.listen(0);
  try {
    const { port } = srv.address() as AddressInfo;
    const r = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: r.status, json: await r.json().catch(() => null) };
  } finally {
    srv.close();
  }
}

describe('périodes comptables verrouillées', () => {
  beforeEach(() => reinitialiserPeriodes());

  it('valide les dates', () => {
    assert.equal(dateValide('2026-02-30'), false);
    assert.equal(dateValide('2026-12-05'), true);
    assert.equal(jour('2026-12-05 10:30:00'), '2026-12-05');
    assert.equal(jour('n/a'), null);
  });

  it('bloque une écriture datée dans la période, accepte hors période', async () => {
    const a = appTest('comptable');
    const c = await appeler(a, 'POST', '/periodes-verrouillees', { date_debut: '2026-01-01', date_fin: '2026-03-31' });
    assert.equal(c.status, 201);
    const ko = await appeler(a, 'POST', '/ventes', { date_bon: '2026-02-15' });
    assert.equal(ko.status, 423);
    const ok = await appeler(a, 'POST', '/ventes', { date_bon: '2026-04-01' });
    assert.equal(ok.status, 200);
  });

  it('réserve la création aux admin/comptable et le déverrouillage à l’admin', async () => {
    const r1 = await appeler(appTest('gestionnaire'), 'POST', '/periodes-verrouillees', { date_debut: '2026-01-01', date_fin: '2026-01-31' });
    assert.equal(r1.status, 403);
    const c = await appeler(appTest('comptable'), 'POST', '/periodes-verrouillees', { date_debut: '2026-01-01', date_fin: '2026-01-31' });
    const r2 = await appeler(appTest('comptable'), 'DELETE', `/periodes-verrouillees/${c.json.id}`);
    assert.equal(r2.status, 403);
    const r3 = await appeler(appTest('admin'), 'DELETE', `/periodes-verrouillees/${c.json.id}`);
    assert.equal(r3.status, 200);
  });

  it('rejette des bornes invalides', async () => {
    const r = await appeler(appTest('admin'), 'POST', '/periodes-verrouillees', { date_debut: '2026-05-01', date_fin: '2026-04-01' });
    assert.equal(r.status, 422);
  });
});
