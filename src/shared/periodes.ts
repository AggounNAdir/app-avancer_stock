/** Fonctions pures de l'écran « Périodes verrouillées » (dates au format AAAA-MM-JJ, sans fuseau). */

const RE = /^\d{4}-\d{2}-\d{2}$/;

export function dateIsoValide(s: unknown): s is string {
  if (typeof s !== 'string' || !RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;

/** Dernier jour du mois (m = 1..12). */
export function dernierJourDuMois(annee: number, m: number): number {
  return new Date(Date.UTC(annee, m, 0)).getUTCDate();
}

/** Mois civil précédent celui de `aujourdhui` (AAAA-MM-JJ). */
export function moisPrecedent(aujourdhui: string): { debut: string; fin: string } {
  const [y, m] = aujourdhui.split('-').map(Number);
  const annee = m === 1 ? y - 1 : y;
  const mois = m === 1 ? 12 : m - 1;
  return { debut: iso(annee, mois, 1), fin: iso(annee, mois, dernierJourDuMois(annee, mois)) };
}

/** Trimestre civil précédent. */
export function trimestrePrecedent(aujourdhui: string): { debut: string; fin: string } {
  const [y, m] = aujourdhui.split('-').map(Number);
  const trimCourant = Math.floor((m - 1) / 3); // 0..3
  const annee = trimCourant === 0 ? y - 1 : y;
  const trim = trimCourant === 0 ? 3 : trimCourant - 1;
  const moisDebut = trim * 3 + 1;
  const moisFin = moisDebut + 2;
  return { debut: iso(annee, moisDebut, 1), fin: iso(annee, moisFin, dernierJourDuMois(annee, moisFin)) };
}

/** Année civile précédente. */
export function anneePrecedente(aujourdhui: string): { debut: string; fin: string } {
  const y = Number(aujourdhui.slice(0, 4)) - 1;
  return { debut: iso(y, 1, 1), fin: iso(y, 12, 31) };
}

/** Nombre de jours, bornes incluses. */
export function nbJours(debut: string, fin: string): number {
  const a = Date.parse(`${debut}T00:00:00Z`);
  const b = Date.parse(`${fin}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000) + 1;
}

/** 2026-01-31 -> 31/01/2026 */
export function formatDateFr(s: string | null | undefined): string {
  if (!s || s.length < 10) return '—';
  return `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;
}

export interface PeriodeLigne {
  id: number;
  date_debut: string;
  date_fin: string;
}

/** Vrai si les deux intervalles (bornes incluses) se recouvrent. */
export function seChevauchent(a: { date_debut: string; date_fin: string }, b: { date_debut: string; date_fin: string }): boolean {
  return a.date_debut <= b.date_fin && b.date_debut <= a.date_fin;
}

/** Message d'erreur du formulaire, ou null s'il est valide. */
export function validerPeriode(debut: string, fin: string): string | null {
  if (!dateIsoValide(debut) || !dateIsoValide(fin)) return 'Renseignez une date de début et une date de fin valides.';
  if (fin < debut) return 'La date de fin doit être postérieure ou égale à la date de début.';
  return null;
}

/** Avertissement (non bloquant) si la période demandée recoupe une période existante. */
export function avertissementChevauchement(debut: string, fin: string, existantes: PeriodeLigne[]): string | null {
  const c = existantes.find((p) => seChevauchent({ date_debut: debut, date_fin: fin }, p));
  if (!c) return null;
  return `Cette période recoupe une période déjà verrouillée (${formatDateFr(c.date_debut)} → ${formatDateFr(c.date_fin)}).`;
}

/** Dernière date de clôture : toutes les pièces jusqu'à cette date sont figées (si les périodes sont contiguës). */
export function derniereCloture(periodes: PeriodeLigne[]): string | null {
  if (periodes.length === 0) return null;
  return periodes.reduce((max, p) => (p.date_fin > max ? p.date_fin : max), periodes[0].date_fin);
}
