import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { listerMigrations, MIGRATIONS_DIR } from './db/migrate.ts';

describe('migrations versionnées', () => {
  it('ne retient que les fichiers NNNN_nom.sql, dans l’ordre', () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mig-'));
    for (const f of ['0002_b.sql', '0001_a.sql', '2026-12-02_ancienne.sql', 'notes.md', '10_court.sql'])
      fs.writeFileSync(path.join(d, f), '');
    assert.deepEqual(listerMigrations(d), ['0001_a.sql', '0002_b.sql']);
  });

  it('le dépôt contient les migrations attendues, sans trou de numérotation', () => {
    const l = listerMigrations(MIGRATIONS_DIR);
    assert.ok(l.length >= 2);
    l.forEach((f, i) => assert.equal(Number(f.slice(0, 4)), i + 1, `trou avant ${f}`));
  });
});
