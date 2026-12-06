import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { diffEstVide, diffTable } from './diff.ts';

const data = (rows: unknown[][]) => ({ columns: ['id', 'nom', 'qte'], rows });

describe('diff par ligne', () => {
  it('première synchronisation : toutes les lignes sont à écrire', () => {
    const d = diffTable(data([[1, 'a', 5], [2, 'b', 7]]), undefined);
    assert.equal(d.upserts.length, 2);
    assert.equal(d.deletes.length, 0);
  });

  it('aucun changement : rien à écrire', () => {
    const d1 = diffTable(data([[1, 'a', 5], [2, 'b', 7]]), undefined);
    const d2 = diffTable(data([[1, 'a', 5], [2, 'b', 7]]), d1.hashes);
    assert.ok(diffEstVide(d2));
  });

  it('ne retient que la ligne modifiée, la ligne ajoutée et la ligne supprimée', () => {
    const d1 = diffTable(data([[1, 'a', 5], [2, 'b', 7], [3, 'c', 9]]), undefined);
    const d2 = diffTable(data([[1, 'a', 6], [3, 'c', 9], [4, 'd', 1]]), d1.hashes);
    assert.deepEqual(d2.upserts, [[1, 'a', 6], [4, 'd', 1]]);
    assert.deepEqual(d2.deletes, ['2']);
  });

  it('supporte une clé texte (compteurs) et signale les doublons', () => {
    const d = diffTable({ columns: ['prefixe', 'v'], rows: [['BV-1', 1], ['BV-1', 2]] }, undefined);
    assert.equal(d.doublons, 1);
    assert.deepEqual(d.upserts, [['BV-1', 2]]);
  });

  it('table entièrement vidée : tout est supprimé', () => {
    const d1 = diffTable(data([[1, 'a', 5], [2, 'b', 7]]), undefined);
    const d2 = diffTable(data([]), d1.hashes);
    assert.deepEqual(d2.deletes.sort(), ['1', '2']);
  });
});
