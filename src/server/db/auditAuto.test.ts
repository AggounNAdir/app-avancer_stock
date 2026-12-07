import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { genererAuditAutomatique } from './auditAuto.ts';

const cols = ['id', 'code', 'designation', 'prix_vente', 'stock_actuel', 'actif', 'supprime'];

describe('audit automatique avant/après', () => {
  const anciennes = new Map<string, unknown[]>([['1', [1, 'P1', 'Huile', 100, 50, 1, 0]]]);

  it('trace le prix modifié avec avant/après, et ignore le stock', () => {
    const e = genererAuditAutomatique('produits', cols, [[1, 'P1', 'Huile', 120, 40, 1, 0]], [], anciennes);
    assert.equal(e.length, 1);
    assert.equal(e[0].action, 'DONNEE_MODIFIEE');
    const d = JSON.parse(e[0].details);
    assert.deepEqual(d.avant, { prix_vente: 100 });
    assert.deepEqual(d.apres, { prix_vente: 120 });
    assert.equal(d.code, 'P1');
  });

  it('un simple mouvement de stock ne produit aucun audit', () => {
    assert.equal(genererAuditAutomatique('produits', cols, [[1, 'P1', 'Huile', 100, 10, 1, 0]], [], anciennes).length, 0);
  });

  it('trace création et suppression', () => {
    const e = genererAuditAutomatique('produits', cols, [[2, 'P2', 'Sucre', 80, 5, 1, 0]], ['1'], anciennes);
    assert.deepEqual(e.map((x) => x.action), ['DONNEE_CREEE', 'DONNEE_SUPPRIMEE']);
    assert.equal(e[1].cible_id, 1);
    assert.equal(JSON.parse(e[1].details).avant.code, 'P1');
  });

  it('ne divulgue jamais un mot de passe : seul le changement est signalé', () => {
    const c = ['id', 'username', 'role', 'password_hash'];
    const old = new Map<string, unknown[]>([['1', [1, 'bob', 'vendeur', '$2b$ancien']]]);
    const e = genererAuditAutomatique('utilisateurs', c, [[1, 'bob', 'vendeur', '$2b$nouveau']], [], old);
    assert.equal(e.length, 1);
    assert.ok(!e[0].details.includes('$2b$'));
    assert.deepEqual(JSON.parse(e[0].details).apres, { password_hash: '[masqué]' });
  });

  it('regroupe les imports massifs en une seule entrée', () => {
    const rows = Array.from({ length: 500 }, (_, i) => [1000 + i, `X${i}`, 'd', 1, 0, 1, 0]);
    const e = genererAuditAutomatique('produits', cols, rows, [], new Map());
    assert.equal(e.length, 1);
    assert.equal(e[0].action, 'DONNEES_CREEES_MASSE');
    assert.equal(JSON.parse(e[0].details).nombre, 500);
  });

  it('table non surveillée : rien', () => {
    assert.equal(genererAuditAutomatique('mouvements_stock', ['id'], [[1]], [], new Map()).length, 0);
  });
});
