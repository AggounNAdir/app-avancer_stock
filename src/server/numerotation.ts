/**
 * Numérotation des documents par compteur (un compteur par préfixe).
 *
 * Format : <préfixe><compteur sur 6 chiffres>, ex. « BV-20261202-000001 », « PRD-000042 ».
 * Le préfixe contient déjà la date quand elle est utilisée (ex. « BV-20261202- »).
 *
 * Atomicité : l'état de référence est en mémoire et les handlers sont synchrones,
 * donc l'incrément n'est jamais interrompu par une autre requête. Les compteurs sont
 * ensuite écrits dans la table `compteurs`, dans la MÊME transaction PostgreSQL que
 * les documents (voir flushAllOrDiff). Une contrainte UNIQUE sur `numero` protège la base.
 *
 * Migration : au premier usage d'un préfixe dans le processus, le compteur est aligné sur
 * le plus grand numéro existant (toutes collections confondues) ; il n'est jamais abaissé.
 *
 * Dépassement : au-delà de 999 999, une erreur explicite est levée (jamais de retour à 0).
 */
import type { NextFunction, Request, Response } from 'express';
import { store } from './store.ts';

export const LARGEUR_COMPTEUR = 6;
export const COMPTEUR_MAX = 10 ** LARGEUR_COMPTEUR - 1;

export class NumerotationDepasseeError extends Error {
  readonly code = 'NUMEROTATION_SATUREE' as const;
  readonly prefixe: string;
  constructor(prefixe: string) {
    super(
      `Numérotation saturée pour « ${prefixe} » : le compteur maximal (${COMPTEUR_MAX}) est atteint.`
    );
    this.name = 'NumerotationDepasseeError';
    this.prefixe = prefixe;
  }
  toJSON() {
    return { detail: this.message, code: this.code, prefixe: this.prefixe };
  }
}

// Préfixes déjà alignés sur les données existantes (une entrée par objet `compteurs`,
// donc remis à zéro automatiquement quand le magasin remplace ses compteurs).
const alignes = new WeakMap<object, Set<string>>();

/** Plus grand compteur (1 à 6 chiffres) déjà utilisé avec ce préfixe, dans tout le magasin. */
export function maxCompteurExistant(prefixe: string): number {
  let max = 0;
  for (const collection of Object.values(store)) {
    if (!Array.isArray(collection)) continue;
    for (const item of collection) {
      if (!item || typeof item !== 'object') continue;
      for (const champ of ['numero', 'code'] as const) {
        const valeur = (item as Record<string, unknown>)[champ];
        if (typeof valeur !== 'string' || !valeur.startsWith(prefixe)) continue;
        const reste = valeur.slice(prefixe.length);
        if (!/^\d{1,6}$/.test(reste)) continue; // codes libres / codes-barres : ignorés
        const n = Number(reste);
        if (n > max) max = n;
      }
    }
  }
  return max;
}

// Suivi des numéros alloués pendant une requête (pour les libérer si elle échoue).
let suivi: { prefixe: string; avant: number; apres: number }[] | null = null;

export function prochainNumero(prefixe: string): string {
  const compteurs = store.compteurs;
  let verifies = alignes.get(compteurs);
  if (!verifies) {
    verifies = new Set();
    alignes.set(compteurs, verifies);
  }
  if (!verifies.has(prefixe)) {
    compteurs[prefixe] = Math.max(compteurs[prefixe] ?? 0, maxCompteurExistant(prefixe));
    verifies.add(prefixe);
  }

  const avant = compteurs[prefixe] ?? 0;
  const apres = avant + 1;
  if (apres > COMPTEUR_MAX) throw new NumerotationDepasseeError(prefixe);

  compteurs[prefixe] = apres;
  suivi?.push({ prefixe, avant, apres });
  return `${prefixe}${String(apres).padStart(LARGEUR_COMPTEUR, '0')}`;
}

/** À appeler avant de passer la main à un handler synchrone. */
export function ouvrirSuiviNumeros(): void {
  suivi = [];
}

/**
 * À appeler juste après le handler. Si la requête a échoué (statut >= 400), les numéros
 * alloués sont rendus : pas de trou dans la numérotation. Les handlers étant synchrones,
 * aucune autre requête n'a pu allouer entre-temps ; la libération reste exacte.
 */
export function fermerSuiviNumeros(requeteEnEchec: boolean): void {
  const allocations = suivi;
  suivi = null;
  if (!allocations || !requeteEnEchec) return;
  for (const a of allocations.reverse()) {
    if (store.compteurs[a.prefixe] === a.apres) store.compteurs[a.prefixe] = a.avant;
  }
}

/** Middleware Express : libère les numéros d'une requête qui se termine en erreur. */
export function suiviNumerosMiddleware(_req: Request, res: Response, next: NextFunction): void {
  ouvrirSuiviNumeros();
  try {
    next();
  } finally {
    fermerSuiviNumeros(res.statusCode >= 400);
  }
}
