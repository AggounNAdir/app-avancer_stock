import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { appliquerRotation, chiffrerFichier, dechiffrerFichier } from './backup.ts';

function tmp(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'bk-'));
}

describe('chiffrement des sauvegardes (AES-256-GCM)', () => {
  it('chiffre puis déchiffre à l’identique', async () => {
    const d = tmp();
    const src = path.join(d, 'a.dump');
    const data = Buffer.from('contenu de test '.repeat(5000));
    fs.writeFileSync(src, data);
    await chiffrerFichier(src, `${src}.enc`, 'secret-fort');
    assert.ok(!fs.readFileSync(`${src}.enc`).includes('contenu de test'), 'le clair ne doit pas apparaître');
    await dechiffrerFichier(`${src}.enc`, path.join(d, 'b.dump'), 'secret-fort');
    assert.ok(fs.readFileSync(path.join(d, 'b.dump')).equals(data));
  });

  it('refuse une mauvaise clé', async () => {
    const d = tmp();
    const src = path.join(d, 'a.dump');
    fs.writeFileSync(src, 'x'.repeat(1000));
    await chiffrerFichier(src, `${src}.enc`, 'bonne');
    await assert.rejects(dechiffrerFichier(`${src}.enc`, path.join(d, 'b'), 'mauvaise'));
  });

  it('détecte une altération du fichier', async () => {
    const d = tmp();
    const src = path.join(d, 'a.dump');
    fs.writeFileSync(src, 'y'.repeat(2000));
    await chiffrerFichier(src, `${src}.enc`, 'k');
    const buf = fs.readFileSync(`${src}.enc`);
    buf[60] ^= 0xff;
    fs.writeFileSync(`${src}.enc`, buf);
    await assert.rejects(dechiffrerFichier(`${src}.enc`, path.join(d, 'b'), 'k'));
  });
});

describe('rotation des sauvegardes', () => {
  it('garde les N derniers jours + 1 par mois et ne supprime jamais la plus récente', () => {
    const d = tmp();
    const now = new Date(2026, 11, 5);
    const noms = [
      'gestion_stock_20260101_020000.dump', // 1er janvier : gardée (mensuelle)
      'gestion_stock_20260115_020000.dump', // ancienne, non mensuelle : supprimée
      'gestion_stock_20261110_020000.dump', // 1re de novembre : gardée (mensuelle)
      'gestion_stock_20261120_020000.dump', // novembre, >14 j, non mensuelle : supprimée
      'gestion_stock_20261201_020000.dump', // récente (<14 j)
      'gestion_stock_20261205_020000.dump', // la plus récente
    ];
    for (const n of noms) {
      fs.writeFileSync(path.join(d, n), 'x');
      fs.writeFileSync(path.join(d, `${n}.sha256`), 'x');
    }
    const supprimees = appliquerRotation(d, 14, 6, now);
    assert.deepEqual(supprimees.sort(), [
      'gestion_stock_20260115_020000.dump',
      'gestion_stock_20261120_020000.dump',
    ]);
    assert.ok(fs.existsSync(path.join(d, 'gestion_stock_20261205_020000.dump')));
    assert.ok(!fs.existsSync(path.join(d, 'gestion_stock_20260115_020000.dump.sha256')));
  });

  it('ne supprime rien quand il n’y a qu’une sauvegarde', () => {
    const d = tmp();
    fs.writeFileSync(path.join(d, 'gestion_stock_20200101_000000.dump'), 'x');
    assert.deepEqual(appliquerRotation(d, 1, 0, new Date(2026, 11, 5)), []);
  });
});
