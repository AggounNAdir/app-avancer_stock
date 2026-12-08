/**
 * Périodes comptables verrouillées : état et règles, sans dépendance (utilisable par la couche de persistance).
 */

export interface PeriodeVerrouillee {
  id: number;
  date_debut: string; // YYYY-MM-DD
  date_fin: string;
  verrouille_par: string;
  verrouille_le: string;
  motif: string | null;
}

/** Tableau partagé, modifié sur place. */
export const periodes: PeriodeVerrouillee[] = [];

const RE_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function dateValide(s: unknown): s is string {
  if (typeof s !== 'string' || !RE_DATE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** Extrait YYYY-MM-DD d'une date ISO ou « YYYY-MM-DD HH:mm:ss » ; null si non reconnue. */
export function jour(v: unknown): string | null {
  if (typeof v !== 'string' || v.length < 10) return null;
  const j = v.slice(0, 10);
  return dateValide(j) ? j : null;
}

export function periodeVerrouilleePour(date: unknown): PeriodeVerrouillee | null {
  const j = jour(date);
  if (!j) return null;
  return periodes.find((p) => j >= p.date_debut && j <= p.date_fin) ?? null;
}

// ---------------------------------------------------------------------------
// Contrôle à l'enregistrement : création, modification, annulation, suppression de pièces
// ---------------------------------------------------------------------------

export class PeriodeVerrouilleeError extends Error {
  readonly periode: PeriodeVerrouillee;
  readonly table: string;
  readonly piece: string;
  readonly operation: string;
  constructor(periode: PeriodeVerrouillee, table: string, piece: string, operation: string, dateDoc: string) {
    super(
      `Période comptable verrouillée du ${periode.date_debut} au ${periode.date_fin} : ` +
        `${operation} refusée (${piece}, daté du ${dateDoc}).`
    );
    this.name = 'PeriodeVerrouilleeError';
    this.periode = periode;
    this.table = table;
    this.piece = piece;
    this.operation = operation;
  }
}

interface Regle {
  /** Colonne portant la date de la pièce. */
  date: string;
  /** Colonnes dont la modification altère la valeur comptable de la pièce… */
  seulement?: string[];
  /** …ou, à l'inverse, toutes les colonnes sauf celles-ci (règlements, notes, horodatages de workflow). */
  sauf?: string[];
  /** Une transition de statut vers « Annulé… » est toujours une modification comptable. */
  annulation?: boolean;
}

/**
 * Seuls les champs qui changent la valeur comptable sont protégés : encaisser aujourd'hui une facture ancienne
 * (montant_verse, reste_payer, statut « Payée »…) reste possible.
 */
export const REGLES_PIECES: Record<string, Regle> = {
  bons_vente: {
    date: 'date_bon',
    seulement: [
      'numero', 'date_bon', 'client_id', 'prospect_id', 'vendeur_id', 'total', 'total_ht', 'tva_total',
      'total_ttc', 'remise_type', 'remise_valeur', 'remise_montant', 'depot_id',
    ],
    annulation: true,
  },
  bons_achat: {
    date: 'date_bon',
    seulement: ['numero', 'date_bon', 'fournisseur_id', 'total', 'depot_id'],
    annulation: true,
  },
  factures: {
    date: 'date_facture',
    seulement: [
      'numero', 'date_facture', 'bon_vente_id', 'client_id', 'total_ht', 'tva', 'total_ttc',
      'type_facture', 'facture_origine_id', 'motif_avoir',
    ],
    annulation: true,
  },
  versements_clients: { date: 'date_vers', sauf: ['observations', 'reference'] },
  versements_fournisseurs: { date: 'date_vers', sauf: ['observations', 'reference'] },
  versements_vendeurs: {
    date: 'date_vers',
    sauf: ['observations', 'reference', 'statut', 'cree_par', 'date_creation'],
    annulation: true,
  },
  retours_vente: { date: 'date_retour', sauf: ['observations', 'motif', 'statut'], annulation: true },
  retours_achat: { date: 'date_retour', sauf: ['observations', 'motif', 'statut'], annulation: true },
  mouvements_caisse: { date: 'date_mouvement', sauf: ['motif', 'utilisateur'] },
  transferts_depots: {
    date: 'date_transfert',
    sauf: ['observations', 'statut', 'cree_par', 'date_creation'],
    annulation: true,
  },
  transferts_caisse: {
    date: 'date_transfert',
    sauf: ['observations', 'reference', 'utilisateur', 'date_creation'],
  },
};

/** Tables de lignes : elles héritent de la date (et du verrouillage) de la pièce parente. */
export const REGLES_LIGNES: Record<string, { parent: string; cle: string }> = {
  lignes_vente: { parent: 'bons_vente', cle: 'bon_id' },
  lignes_achat: { parent: 'bons_achat', cle: 'bon_id' },
};

export function tablesControlees(): string[] {
  return [...Object.keys(REGLES_PIECES), ...Object.keys(REGLES_LIGNES)];
}

interface DonneesTable {
  columns: string[];
  rows: unknown[][];
}
interface DiffMin {
  upserts: unknown[][];
  deletes: string[];
}

const egal = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const estAnnule = (v: unknown) => /^annul/i.test(String(v ?? ''));

function libellePiece(columns: string[], row: unknown[]): string {
  const i = columns.indexOf('numero');
  return i >= 0 && row[i] ? String(row[i]) : `id ${row[0]}`;
}

/**
 * Lève PeriodeVerrouilleeError si l'état à enregistrer crée, modifie, annule ou supprime une pièce
 * dont la date tombe dans une période verrouillée. Sans effet s'il n'y a aucune période verrouillée.
 */
export function controlerPeriodes(
  tables: Record<string, DonneesTable>,
  diffs: Record<string, DiffMin>,
  anciennes: Record<string, Map<string, unknown[]> | undefined>
): void {
  if (periodes.length === 0) return;

  for (const [table, regle] of Object.entries(REGLES_PIECES)) {
    const d = diffs[table];
    const t = tables[table];
    if (!d || !t || (d.upserts.length === 0 && d.deletes.length === 0)) continue;
    const idx = new Map(t.columns.map((c, i) => [c, i]));
    const iDate = idx.get(regle.date)!;
    const iStatut = idx.get('statut');
    const protegees = regle.seulement
      ? regle.seulement
      : t.columns.filter((c) => c !== 'id' && !(regle.sauf ?? []).includes(c));
    const anc = anciennes[table] ?? new Map<string, unknown[]>();

    for (const row of d.upserts) {
      const old = anc.get(String(row[0]));
      if (!old) {
        const p = periodeVerrouilleePour(row[iDate]);
        if (p) throw new PeriodeVerrouilleeError(p, table, libellePiece(t.columns, row), 'création', String(row[iDate]).slice(0, 10));
        continue;
      }
      const modifieCompta = protegees.some((c) => !egal(old[idx.get(c)!], row[idx.get(c)!]));
      const annule =
        !!regle.annulation && iStatut !== undefined && estAnnule(row[iStatut]) && !estAnnule(old[iStatut]);
      if (!modifieCompta && !annule) continue;
      const operation = annule ? 'annulation' : 'modification';
      for (const dt of [old[iDate], row[iDate]]) {
        const p = periodeVerrouilleePour(dt);
        if (p) throw new PeriodeVerrouilleeError(p, table, libellePiece(t.columns, old), operation, String(dt).slice(0, 10));
      }
    }
    for (const pk of d.deletes) {
      const old = anc.get(pk);
      if (!old) continue;
      const p = periodeVerrouilleePour(old[iDate]);
      if (p) throw new PeriodeVerrouilleeError(p, table, libellePiece(t.columns, old), 'suppression', String(old[iDate]).slice(0, 10));
    }
  }

  for (const [table, { parent, cle }] of Object.entries(REGLES_LIGNES)) {
    const d = diffs[table];
    const t = tables[table];
    const tp = tables[parent];
    if (!d || !t || !tp || (d.upserts.length === 0 && d.deletes.length === 0)) continue;
    const iCle = t.columns.indexOf(cle);
    const iDateP = tp.columns.indexOf(REGLES_PIECES[parent].date);
    const iNumP = tp.columns.indexOf('numero');
    const datesParents = new Map<string, { date: unknown; numero: string }>();
    for (const r of tp.rows) datesParents.set(String(r[0]), { date: r[iDateP], numero: String(r[iNumP] ?? `id ${r[0]}`) });
    const ancParents = anciennes[parent];
    const ancLignes = anciennes[table] ?? new Map<string, unknown[]>();
    const parentDe = (bonId: unknown) => {
      const k = String(bonId);
      const cur = datesParents.get(k);
      if (cur) return cur;
      const o = ancParents?.get(k);
      return o ? { date: o[iDateP], numero: String(o[iNumP] ?? `id ${k}`) } : undefined;
    };
    const verifier = (bonId: unknown, operation: string) => {
      const pa = parentDe(bonId);
      if (!pa) return;
      const p = periodeVerrouilleePour(pa.date);
      if (p) throw new PeriodeVerrouilleeError(p, table, `ligne de ${pa.numero}`, operation, String(pa.date).slice(0, 10));
    };
    for (const row of d.upserts) {
      const old = ancLignes.get(String(row[0]));
      verifier(row[iCle], old ? 'modification' : 'création');
      if (old) verifier(old[iCle], 'modification');
    }
    for (const pk of d.deletes) {
      const old = ancLignes.get(pk);
      if (old) verifier(old[iCle], 'suppression');
    }
  }
}
