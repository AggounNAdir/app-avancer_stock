import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  anneePrecedente, avertissementChevauchement, dateIsoValide, derniereCloture, formatDateFr,
  moisPrecedent, nbJours, seChevauchent, trimestrePrecedent, validerPeriode,
} from './periodes.ts';

describe('écran périodes : calculs de dates', () => {
  it('mois précédent, y compris février bissextile et passage d’année', () => {
    assert.deepEqual(moisPrecedent('2026-12-08'), { debut: '2026-11-01', fin: '2026-11-30' });
    assert.deepEqual(moisPrecedent('2026-01-05'), { debut: '2025-12-01', fin: '2025-12-31' });
    assert.deepEqual(moisPrecedent('2024-03-15'), { debut: '2024-02-01', fin: '2024-02-29' });
    assert.deepEqual(moisPrecedent('2026-03-15'), { debut: '2026-02-01', fin: '2026-02-28' });
  });

  it('trimestre précédent', () => {
    assert.deepEqual(trimestrePrecedent('2026-12-08'), { debut: '2026-07-01', fin: '2026-09-30' });
    assert.deepEqual(trimestrePrecedent('2026-02-10'), { debut: '2025-10-01', fin: '2025-12-31' });
    assert.deepEqual(trimestrePrecedent('2026-05-01'), { debut: '2026-01-01', fin: '2026-03-31' });
  });

  it('année précédente', () => {
    assert.deepEqual(anneePrecedente('2026-12-08'), { debut: '2025-01-01', fin: '2025-12-31' });
  });

  it('nombre de jours, bornes incluses', () => {
    assert.equal(nbJours('2026-01-01', '2026-01-31'), 31);
    assert.equal(nbJours('2026-03-05', '2026-03-05'), 1);
    assert.equal(nbJours('2024-01-01', '2024-12-31'), 366);
  });

  it('format français et dates invalides', () => {
    assert.equal(formatDateFr('2026-01-31'), '31/01/2026');
    assert.equal(formatDateFr(null), '—');
    assert.equal(dateIsoValide('2026-02-30'), false);
    assert.equal(dateIsoValide('31/01/2026'), false);
  });

  it('validation du formulaire', () => {
    assert.equal(validerPeriode('2026-01-01', '2026-01-31'), null);
    assert.match(validerPeriode('', '2026-01-31')!, /valides/);
    assert.match(validerPeriode('2026-02-01', '2026-01-31')!, /postérieure/);
  });

  it('chevauchement et dernière clôture', () => {
    const p = [{ id: 1, date_debut: '2026-01-01', date_fin: '2026-01-31' }, { id: 2, date_debut: '2026-02-01', date_fin: '2026-02-28' }];
    assert.ok(seChevauchent(p[0], { date_debut: '2026-01-31', date_fin: '2026-02-10' }));
    assert.ok(!seChevauchent(p[0], { date_debut: '2026-02-01', date_fin: '2026-02-10' }));
    assert.match(avertissementChevauchement('2026-01-15', '2026-01-20', p)!, /recoupe/);
    assert.equal(avertissementChevauchement('2026-03-01', '2026-03-31', p), null);
    assert.equal(derniereCloture(p), '2026-02-28');
    assert.equal(derniereCloture([]), null);
  });
});
