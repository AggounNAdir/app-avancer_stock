import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BAREME_ALGERIEN_2026,
  baremeActifPourDate,
  calculerDroitTimbre,
  calculerDroitTimbrePaiement,
  estPaiementEnEspeces,
  validerBaremeDroitTimbre,
} from './droitTimbre.ts';

test('calcule le droit de timbre progressif à travers plusieurs tranches', () => {
  assert.equal(calculerDroitTimbre(300, BAREME_ALGERIEN_2026), 0);
  assert.equal(calculerDroitTimbre(301, BAREME_ALGERIEN_2026), 5);
  assert.equal(calculerDroitTimbre(10000, BAREME_ALGERIEN_2026), 100);
  assert.equal(calculerDroitTimbre(50000, BAREME_ALGERIEN_2026), 600);
  assert.equal(calculerDroitTimbre(120000, BAREME_ALGERIEN_2026), 1750);
  assert.equal(calculerDroitTimbre(299, BAREME_ALGERIEN_2026), 0);
});

test('sélectionne le barème entré en vigueur à la date du règlement', () => {
  const ancien = { ...BAREME_ALGERIEN_2026, id: 2, date_effet: '2025-01-01' };
  assert.equal(baremeActifPourDate([BAREME_ALGERIEN_2026, ancien], '2025-12-31')?.id, 2);
  assert.equal(baremeActifPourDate([BAREME_ALGERIEN_2026, ancien], '2026-01-01')?.id, 1);
});

test('n’applique le timbre qu’aux modes espèces reconnus', () => {
  assert.equal(estPaiementEnEspeces('Espèces'), true);
  assert.equal(calculerDroitTimbrePaiement(10000, 'Cash', '2026-01-01', [BAREME_ALGERIEN_2026]), 100);
  assert.equal(calculerDroitTimbrePaiement(10000, 'Virement', '2026-01-01', [BAREME_ALGERIEN_2026]), 0);
});

test('rejette les tranches qui ne couvrent pas les montants sans plafond', () => {
  assert.match(
    validerBaremeDroitTimbre({
      date_effet: '2026-01-01',
      seuil_minimum: 300,
      minimum_perception: 5,
      plafond: null,
      tranches: [{ plafond: 30000, taux_par_100: 1 }],
    }) || '',
    /dernière tranche/
  );
});
