export interface TrancheDroitTimbre {
  plafond: number | null;
  taux_par_100: number;
}

export interface BaremeDroitTimbre {
  id: number;
  date_effet: string;
  seuil_minimum: number;
  minimum_perception: number;
  plafond: number | null;
  tranches: TrancheDroitTimbre[];
  source: string;
  actif: number;
}

export const BAREME_ALGERIEN_2026: BaremeDroitTimbre = {
  id: 1,
  date_effet: '2026-01-01',
  seuil_minimum: 300,
  minimum_perception: 5,
  plafond: null,
  tranches: [
    { plafond: 30000, taux_par_100: 1 },
    { plafond: 100000, taux_par_100: 1.5 },
    { plafond: null, taux_par_100: 2 },
  ],
  source: 'Valeurs initiales à confirmer selon le Code du timbre DGI en vigueur',
  actif: 1,
};

export function calculerDroitTimbre(
  montantEspeces: number,
  bareme: BaremeDroitTimbre
): number {
  const montant = Number(montantEspeces);
  if (!Number.isFinite(montant) || montant <= bareme.seuil_minimum) return 0;

  let borneInferieure = 0;
  let restant = montant;
  let brut = 0;
  for (const tranche of bareme.tranches) {
    const montantTranche =
      tranche.plafond === null
        ? restant
        : Math.max(0, Math.min(restant, tranche.plafond - borneInferieure));
    if (montantTranche > 0) {
      brut += Math.ceil(montantTranche / 100) * tranche.taux_par_100;
      restant -= montantTranche;
    }
    if (tranche.plafond === null || restant <= 0) break;
    borneInferieure = tranche.plafond;
  }
  if (restant > 0) {
    throw new Error('Le barème de droit de timbre ne couvre pas ce montant.');
  }

  const avecMinimum = Math.max(bareme.minimum_perception, brut);
  return Number(
    Math.min(bareme.plafond ?? Number.POSITIVE_INFINITY, avecMinimum).toFixed(2)
  );
}

export function estPaiementEnEspeces(mode: string): boolean {
  const normalise = String(mode || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
  return normalise === 'espece' || normalise === 'especes' || normalise === 'cash';
}

export function calculerDroitTimbrePaiement(
  montant: number,
  mode: string,
  date: string,
  baremes: BaremeDroitTimbre[]
): number {
  if (!estPaiementEnEspeces(mode)) return 0;
  const bareme = baremeActifPourDate(baremes, date);
  if (!bareme) {
    throw new Error(`Aucun barème de droit de timbre actif à la date ${date}.`);
  }
  return calculerDroitTimbre(montant, bareme);
}

export function validerBaremeDroitTimbre(
  bareme: Omit<BaremeDroitTimbre, 'id' | 'source' | 'actif'>
): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(bareme.date_effet)) {
    return 'La date d’entrée en vigueur doit être au format AAAA-MM-JJ.';
  }
  if (!Number.isFinite(Date.parse(`${bareme.date_effet}T00:00:00Z`))) {
    return 'La date d’entrée en vigueur est invalide.';
  }
  if (!Number.isFinite(bareme.seuil_minimum) || bareme.seuil_minimum < 0) {
    return 'Le seuil minimum doit être un montant positif ou nul.';
  }
  if (!Number.isFinite(bareme.minimum_perception) || bareme.minimum_perception < 0) {
    return 'Le minimum de perception doit être un montant positif ou nul.';
  }
  if (
    bareme.plafond !== null &&
    (!Number.isFinite(bareme.plafond) || bareme.plafond < 0)
  ) {
    return 'Le plafond doit être un montant positif ou nul.';
  }
  if (bareme.tranches.length === 0) return 'Ajoutez au moins une tranche.';

  let plafondPrecedent = 0;
  let trancheOuverte = false;
  for (const tranche of bareme.tranches) {
    if (!Number.isFinite(tranche.taux_par_100) || tranche.taux_par_100 < 0) {
      return 'Chaque taux par tranche de 100 DA doit être positif ou nul.';
    }
    if (trancheOuverte) return 'Une tranche ouverte doit être la dernière.';
    if (tranche.plafond === null) {
      trancheOuverte = true;
      continue;
    }
    if (!Number.isFinite(tranche.plafond) || tranche.plafond <= plafondPrecedent) {
      return 'Les plafonds des tranches doivent être strictement croissants.';
    }
    plafondPrecedent = tranche.plafond;
  }
  if (!trancheOuverte) return 'La dernière tranche doit couvrir les montants sans plafond.';
  return null;
}

export function baremeActifPourDate(
  baremes: BaremeDroitTimbre[],
  date: string
): BaremeDroitTimbre | undefined {
  return baremes
    .filter((bareme) => bareme.actif !== 0 && bareme.date_effet <= date)
    .sort((a, b) => b.date_effet.localeCompare(a.date_effet))[0];
}
