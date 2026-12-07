import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { GENESIS, sceller, verifierChaine } from './auditChain.ts';
import type { EntreeAudit } from './auditChain.ts';

const mk = (n: number): EntreeAudit[] =>
  Array.from({ length: n }, (_, i) => ({
    id: i + 1,
    date_action: `2026-12-0${(i % 9) + 1}T10:00:00.000Z`,
    utilisateur: 'admin',
    action: 'TEST',
    cible_type: 'produits',
    cible_id: i,
    details: `entrée ${i}`,
    reussite: 1,
  }));

describe('chaîne d’audit', () => {
  it('scelle une série et la vérifie', () => {
    const e = mk(5);
    assert.equal(sceller(e), 5);
    assert.equal(e[0].hash_precedent, GENESIS);
    const r = verifierChaine(e);
    assert.ok(r.ok);
    assert.equal(r.scelles, 5);
    assert.equal(r.derniere_empreinte, e[4].hash);
  });

  it('ne rescelle que la queue non scellée, sans modifier le début', () => {
    const e = mk(6);
    sceller(e.slice(0, 3));
    const avant = e.slice(0, 3).map((x) => x.hash);
    assert.equal(sceller(e), 3);
    assert.deepEqual(e.slice(0, 3).map((x) => x.hash), avant);
    assert.ok(verifierChaine(e).ok);
  });

  it('détecte une modification de contenu', () => {
    const e = mk(5);
    sceller(e);
    e[2].details = 'falsifié';
    const r = verifierChaine(e);
    assert.equal(r.ok, false);
    assert.equal(r.rupture?.id, 3);
    assert.match(r.rupture!.raison, /contenu modifié/);
  });

  it('détecte la suppression d’une entrée au milieu', () => {
    const e = mk(6);
    sceller(e);
    e.splice(2, 1);
    const r = verifierChaine(e);
    assert.equal(r.ok, false);
    assert.equal(r.rupture?.id, 4);
    assert.match(r.rupture!.raison, /chaînage rompu/);
  });

  it('détecte une entrée insérée avec une fausse empreinte', () => {
    const e = mk(4);
    sceller(e);
    e.splice(2, 0, { ...mk(1)[0], id: 99, hash_precedent: e[1].hash, hash: 'faux' });
    e.sort((a, b) => a.id - b.id);
    assert.equal(verifierChaine(e).ok, false);
  });

  it('une chaîne vide est valide', () => {
    assert.ok(verifierChaine([]).ok);
  });

  it('la troncature de la fin passe inaperçue SANS empreinte conservée hors serveur', () => {
    const e = mk(5);
    sceller(e);
    const ancienne = e[4].hash;
    const tronquee = e.slice(0, 3);
    const r = verifierChaine(tronquee);
    assert.ok(r.ok, 'limite connue : valide en soi');
    assert.notEqual(r.derniere_empreinte, ancienne, 'mais l’empreinte finale diffère de celle notée hors serveur');
  });
});
