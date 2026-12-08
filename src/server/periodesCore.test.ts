import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { controlerPeriodes, periodes, PeriodeVerrouilleeError } from './periodesCore.ts';

const COLS_BV = [
  'id', 'numero', 'date_bon', 'client_id', 'prospect_id', 'vendeur_id', 'total', 'total_ht', 'tva_total',
  'total_ttc', 'remise_type', 'remise_valeur', 'remise_montant', 'montant_verse', 'reste_payer', 'statut', 'depot_id',
];
const bv = (id: number, over: Record<string, unknown> = {}) => {
  const base: Record<string, unknown> = {
    id, numero: `BV-${id}`, date_bon: '2026-01-15 10:00:00', client_id: 1, prospect_id: null, vendeur_id: null,
    total: 100, total_ht: 84, tva_total: 16, total_ttc: 100, remise_type: null, remise_valeur: 0, remise_montant: 0,
    montant_verse: 0, reste_payer: 100, statut: 'Validé', depot_id: 1, ...over,
  };
  return COLS_BV.map((c) => base[c]);
};
const COLS_LV = ['id', 'bon_id', 'produit_id', 'quantite', 'prix_unitaire'];

const verrouiller = () =>
  periodes.splice(0, periodes.length, {
    id: 1, date_debut: '2026-01-01', date_fin: '2026-01-31', verrouille_par: 'admin',
    verrouille_le: '2026-02-01T00:00:00Z', motif: null,
  });

function ctl(opts: {
  rows: unknown[][];
  upserts?: unknown[][];
  deletes?: string[];
  anciennes?: unknown[][];
  lignes?: { rows: unknown[][]; upserts?: unknown[][]; deletes?: string[]; anciennes?: unknown[][] };
}) {
  const tables: any = { bons_vente: { columns: COLS_BV, rows: opts.rows } };
  const diffs: any = { bons_vente: { upserts: opts.upserts ?? [], deletes: opts.deletes ?? [] } };
  const anciennes: any = { bons_vente: new Map((opts.anciennes ?? []).map((r) => [String(r[0]), r])) };
  if (opts.lignes) {
    tables.lignes_vente = { columns: COLS_LV, rows: opts.lignes.rows };
    diffs.lignes_vente = { upserts: opts.lignes.upserts ?? [], deletes: opts.lignes.deletes ?? [] };
    anciennes.lignes_vente = new Map((opts.lignes.anciennes ?? []).map((r) => [String(r[0]), r]));
  }
  controlerPeriodes(tables, diffs, anciennes);
}

describe('contrôle des périodes verrouillées à l’enregistrement', () => {
  beforeEach(() => verrouiller());

  it('sans période verrouillée : aucun contrôle', () => {
    periodes.length = 0;
    ctl({ rows: [bv(1, { total: 5 })], upserts: [bv(1, { total: 5 })], anciennes: [bv(1)] });
  });

  it('refuse la création d’une pièce datée dans la période', () => {
    assert.throws(() => ctl({ rows: [bv(2)], upserts: [bv(2)] }), (e: any) => e instanceof PeriodeVerrouilleeError && e.operation === 'création');
  });

  it('accepte la création d’une pièce hors période', () => {
    ctl({ rows: [bv(2, { date_bon: '2026-02-03' })], upserts: [bv(2, { date_bon: '2026-02-03' })] });
  });

  it('refuse la modification d’un montant d’une pièce de la période', () => {
    const nv = bv(1, { total_ttc: 120 });
    assert.throws(() => ctl({ rows: [nv], upserts: [nv], anciennes: [bv(1)] }), (e: any) => e.operation === 'modification' && /BV-1/.test(e.message));
  });

  it('refuse l’annulation d’une pièce de la période', () => {
    const nv = bv(1, { statut: 'Annulé' });
    assert.throws(() => ctl({ rows: [nv], upserts: [nv], anciennes: [bv(1)] }), (e: any) => e.operation === 'annulation');
  });

  it('refuse la suppression d’une pièce de la période', () => {
    assert.throws(() => ctl({ rows: [], deletes: ['1'], anciennes: [bv(1)] }), (e: any) => e.operation === 'suppression');
  });

  it('refuse de DÉPLACER une pièce hors période vers la période, et inversement', () => {
    const versPeriode = bv(3, { date_bon: '2026-01-10' });
    assert.throws(() => ctl({ rows: [versPeriode], upserts: [versPeriode], anciennes: [bv(3, { date_bon: '2026-03-01' })] }));
    const horsPeriode = bv(1, { date_bon: '2026-03-01' });
    assert.throws(() => ctl({ rows: [horsPeriode], upserts: [horsPeriode], anciennes: [bv(1)] }));
  });

  it('AUTORISE un encaissement aujourd’hui sur une pièce ancienne (règlement, statut « Payée »)', () => {
    const nv = bv(1, { montant_verse: 100, reste_payer: 0, statut: 'Payée' });
    ctl({ rows: [nv], upserts: [nv], anciennes: [bv(1)] });
  });

  it('refuse la modification d’une ligne d’une pièce de la période', () => {
    const lAnc = [10, 1, 5, 2, 50];
    const lNew = [10, 1, 5, 3, 50];
    assert.throws(
      () => ctl({ rows: [bv(1)], lignes: { rows: [lNew], upserts: [lNew], anciennes: [lAnc] } }),
      (e: any) => /ligne de BV-1/.test(e.message)
    );
  });

  it('refuse la suppression d’une ligne d’une pièce de la période (parent encore présent)', () => {
    const lAnc = [10, 1, 5, 2, 50];
    assert.throws(() => ctl({ rows: [bv(1)], lignes: { rows: [], deletes: ['10'], anciennes: [lAnc] } }));
  });

  it('accepte des lignes d’une pièce hors période', () => {
    const p = bv(4, { date_bon: '2026-03-05' });
    const lNew = [11, 4, 5, 9, 50];
    ctl({ rows: [p], lignes: { rows: [lNew], upserts: [lNew], anciennes: [] } });
  });
});
