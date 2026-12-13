/**
 * Contrôle centralisé du stock (multi-dépôts).
 *
 * - verifierStockDisponible : lecture seule, indique si la quantité demandée est disponible (dans un dépôt donné ou le dépôt principal).
 * - refuserSiStockInsuffisant : à appeler AVANT toute écriture ; répond 409 STOCK_INSUFFISANT
 *   et renvoie true si une ligne dépasse le stock (le handler doit alors faire `return`).
 * - decrementerStock / incrementerStock / definirStockDepot : mettent à jour le dépôt ciblé
 *   puis recalculent `produit.stock_actuel` comme somme de tous les dépôts.
 *
 * Option STOCK_NEGATIF_AUTORISE=true : désactive le blocage (désactivé par défaut).
 */
import type { Response } from 'express';
import { store } from './store.ts';

const EPSILON = 1e-6;

export const STOCK_NEGATIF_AUTORISE =
  String(process.env.STOCK_NEGATIF_AUTORISE || '').toLowerCase() === 'true';

export interface DemandeStock {
  produitId: number;
  quantite: number;
}

export interface CorpsStockInsuffisant {
  detail: string;
  code: 'STOCK_INSUFFISANT';
  produitId: number;
  designation: string;
  disponible: number;
  demande: number;
  depotId?: number;
  depotNom?: string;
  /** 'camion' lorsqu'il s'agit du stock embarqué d'un vendeur. */
  lieu?: 'camion';
}

export class StockInsuffisantError extends Error {
  readonly code = 'STOCK_INSUFFISANT' as const;
  readonly produitId: number;
  readonly designation: string;
  readonly disponible: number;
  readonly demande: number;
  readonly lieu?: 'camion';
  readonly depotId?: number;
  readonly depotNom?: string;
  constructor(
    produitId: number,
    designation: string,
    disponible: number,
    demande: number,
    lieu?: 'camion',
    depotId?: number,
    depotNom?: string
  ) {
    super(
      `Stock insuffisant${lieu === 'camion' ? ' (stock camion)' : depotNom ? ` (${depotNom})` : ''} pour « ${designation} » : ` +
        `disponible ${disponible}, demandé ${demande}.`
    );
    this.name = 'StockInsuffisantError';
    this.produitId = produitId;
    this.designation = designation;
    this.disponible = disponible;
    this.demande = demande;
    this.lieu = lieu;
    this.depotId = depotId;
    this.depotNom = depotNom;
  }

  toJSON(): CorpsStockInsuffisant {
    return {
      detail: this.message,
      code: this.code,
      produitId: this.produitId,
      designation: this.designation,
      disponible: this.disponible,
      demande: this.demande,
      ...(this.lieu ? { lieu: this.lieu } : {}),
      ...(this.depotId ? { depotId: this.depotId } : {}),
      ...(this.depotNom ? { depotNom: this.depotNom } : {}),
    };
  }
}

const arrondir = (n: number) => Number(n.toFixed(4));

export function getDepotPrincipalId(): number {
  const principal =
    store.depots.find((d) => d.est_principal === 1 && d.actif === 1) ||
    store.depots.find((d) => d.actif === 1) ||
    store.depots[0];
  return principal?.id ?? 1;
}

export function resolveDepotId(depotId?: number | null): number {
  if (depotId != null && Number(depotId) > 0) {
    const found = store.depots.find((d) => d.id === Number(depotId));
    if (found) return found.id;
  }
  return getDepotPrincipalId();
}

export function getDepotNom(depotId?: number | null): string {
  const id = resolveDepotId(depotId);
  return store.depots.find((d) => d.id === id)?.nom ?? 'Dépôt Central';
}

export function getStocksParDepotProduit(produitId: number): {
  depot_id: number;
  depot_code: string;
  depot_nom: string;
  est_principal: number;
  quantite: number;
}[] {
  const prod = store.produits.find((p) => p.id === produitId);
  const principalId = getDepotPrincipalId();
  const rows = store.stock_depots.filter((sd) => sd.produit_id === produitId);
  return store.depots
    .filter((d) => d.actif === 1)
    .map((d) => {
      const sd = rows.find((r) => r.depot_id === d.id);
      let qte = sd ? Number(sd.quantite || 0) : 0;
      if (rows.length === 0 && d.id === principalId && prod) {
        qte = Number(prod.stock_actuel || 0);
      }
      return {
        depot_id: d.id,
        depot_code: d.code,
        depot_nom: d.nom,
        est_principal: d.est_principal,
        quantite: arrondir(qte),
      };
    });
}

function syncLegacySingleRowIfNeeded(
  produitId: number,
  targetDepotId: number
): void {
  const prod = store.produits.find((p) => p.id === produitId);
  if (!prod) return;
  const principalId = getDepotPrincipalId();
  const rows = store.stock_depots.filter((sd) => sd.produit_id === produitId);
  if (
    rows.length === 1 &&
    rows[0].depot_id === principalId &&
    targetDepotId === principalId &&
    Math.abs(Number(prod.stock_actuel || 0) - Number(rows[0].quantite || 0)) > EPSILON
  ) {
    rows[0].quantite = arrondir(Number(prod.stock_actuel || 0));
  }
}

export function ensureStockDepotRow(produitId: number, depotId?: number | null) {
  const dId = resolveDepotId(depotId);
  const principalId = getDepotPrincipalId();
  const nowTs = new Date().toISOString().replace('T', ' ').slice(0, 19);
  syncLegacySingleRowIfNeeded(produitId, dId);
  let row = store.stock_depots.find(
    (sd) => sd.produit_id === produitId && sd.depot_id === dId
  );
  if (!row) {
    const prod = store.produits.find((p) => p.id === produitId);
    const hasAnyRow = store.stock_depots.some((sd) => sd.produit_id === produitId);
    const initialQte =
      !hasAnyRow && dId === principalId ? Number(prod?.stock_actuel || 0) : 0;
    row = {
      id: store.nextId('stock_depots'),
      produit_id: produitId,
      depot_id: dId,
      quantite: arrondir(initialQte),
      stock_min: dId === principalId ? Number(prod?.stock_min || 0) : 0,
      date_maj: nowTs,
    };
    store.stock_depots.push(row);
  }
  return row;
}

export function syncProduitStockGlobal(produitId: number): number {
  const prod = store.produits.find((p) => p.id === produitId);
  if (!prod) return 0;
  const rows = store.stock_depots.filter((sd) => sd.produit_id === produitId);
  if (rows.length === 0) return Number(prod.stock_actuel || 0);
  const total = arrondir(rows.reduce((sum, r) => sum + Number(r.quantite || 0), 0));
  prod.stock_actuel = total;
  return total;
}

/** Stock disponible pour un produit (dans le dépôt précisé, ou le dépôt principal par défaut). */
export function stockDe(produitId: number, depotId?: number | null): number {
  const prod = store.produits.find((p) => p.id === produitId);
  if (!prod) return 0;
  const dId = resolveDepotId(depotId);
  const principalId = getDepotPrincipalId();
  syncLegacySingleRowIfNeeded(produitId, dId);
  const rows = store.stock_depots.filter((sd) => sd.produit_id === produitId);
  if (rows.length === 0) {
    return dId === principalId ? Number(prod.stock_actuel || 0) : 0;
  }
  const found = rows.find((sd) => sd.depot_id === dId);
  return arrondir(Number(found?.quantite || 0));
}

export function reservationCommandeExpiree(
  commande: { statut: string; reservation_expire_a?: string | null },
  maintenant = Date.now()
): boolean {
  if (commande.statut !== 'En attente' || !commande.reservation_expire_a) return false;
  const expiration = Date.parse(commande.reservation_expire_a);
  return Number.isFinite(expiration) && expiration <= maintenant;
}

export function quantiteStockReservee(
  produitId: number,
  depotId?: number | null,
  ignorerCommandeId?: number,
  maintenant = Date.now()
): number {
  const dId = resolveDepotId(depotId);
  let reservee = 0;
  for (const commande of store.commandes_clients) {
    if (
      commande.id === ignorerCommandeId ||
      commande.statut !== 'En attente' ||
      commande.reservation_depot_id !== dId ||
      !commande.reservation_expire_a
    ) {
      continue;
    }
    const expiration = Date.parse(commande.reservation_expire_a);
    if (!Number.isFinite(expiration) || expiration <= maintenant) continue;
    for (const ligne of commande.lignes || []) {
      if (ligne.produit_id !== produitId) continue;
      const quantite = Number(ligne.quantite) * Number(ligne.facteur_conversion || 1);
      if (Number.isFinite(quantite) && quantite > 0) reservee += quantite;
    }
  }
  return arrondir(reservee);
}

export function stockDisponible(
  produitId: number,
  depotId?: number | null,
  ignorerCommandeId?: number
): number {
  return Math.max(
    0,
    arrondir(stockDe(produitId, depotId) - quantiteStockReservee(produitId, depotId, ignorerCommandeId))
  );
}

/**
 * Indique si `quantite` est disponible pour `produitId` dans `depotId` (principal par défaut).
 * `restitue` = quantité qui va être remise en stock par la même opération.
 */
export function verifierStockDisponible(
  produitId: number,
  quantite: number,
  restitue = 0,
  depotId?: number | null,
  ignorerCommandeId?: number
): { ok: boolean; disponible: number } {
  const disponible = arrondir(stockDisponible(produitId, depotId, ignorerCommandeId) + restitue);
  const ok = STOCK_NEGATIF_AUTORISE || disponible + EPSILON >= quantite;
  return { ok, disponible };
}

function agreger(demandes: DemandeStock[]): Map<number, number> {
  const m = new Map<number, number>();
  for (const d of demandes) {
    if (!Number.isFinite(d.quantite) || d.quantite <= 0) continue;
    m.set(d.produitId, arrondir((m.get(d.produitId) || 0) + d.quantite));
  }
  return m;
}

/**
 * Première rupture parmi les demandes (cumulées par produit), ou null.
 * `restitutions` : quantités remises en stock par la même opération.
 */
export function premiereRuptureStock(
  demandes: DemandeStock[],
  restitutions: DemandeStock[] = [],
  depotId?: number | null,
  ignorerCommandeId?: number
): StockInsuffisantError | null {
  if (STOCK_NEGATIF_AUTORISE) return null;
  const dem = agreger(demandes);
  const rest = agreger(restitutions);
  const resolvedDepotId = resolveDepotId(depotId);
  const depotNom = depotId ? getDepotNom(resolvedDepotId) : undefined;
  for (const [produitId, demande] of dem) {
    const { ok, disponible } = verifierStockDisponible(
      produitId,
      demande,
      rest.get(produitId) || 0,
      depotId,
      ignorerCommandeId
    );
    if (!ok) {
      const designation =
        store.produits.find((p) => p.id === produitId)?.designation ?? `#${produitId}`;
      return new StockInsuffisantError(
        produitId,
        designation,
        disponible,
        demande,
        undefined,
        depotId ? resolvedDepotId : undefined,
        depotNom
      );
    }
  }
  return null;
}

/**
 * Contrôle préalable d'un handler. À appeler avant toute écriture.
 * Répond 409 et renvoie true si le stock est insuffisant (le handler doit `return`).
 */
export function refuserSiStockInsuffisant(
  res: Response,
  demandes: DemandeStock[],
  restitutions: DemandeStock[] = [],
  depotId?: number | null,
  ignorerCommandeId?: number
): boolean {
  const rupture = premiereRuptureStock(demandes, restitutions, depotId, ignorerCommandeId);
  if (!rupture) return false;
  res.status(409).json(rupture.toJSON());
  return true;
}

/**
 * Retire `quantite` du stock d'un produit dans le dépôt ciblé (principal par défaut)
 * sans jamais passer sous zéro, puis synchronise `produit.stock_actuel`.
 */
export function decrementerStock(
  produit: { id: number; designation: string; stock_actuel: number },
  quantite: number,
  depotId?: number | null
): { avant: number; apres: number } {
  const resolvedId = resolveDepotId(depotId);
  const row = ensureStockDepotRow(produit.id, resolvedId);
  const avant = arrondir(Number(row.quantite || 0));
  const apres = arrondir(avant - quantite);
  if (!STOCK_NEGATIF_AUTORISE && apres < -EPSILON) {
    throw new StockInsuffisantError(
      produit.id,
      produit.designation,
      avant,
      quantite,
      undefined,
      depotId ? resolvedId : undefined,
      depotId ? getDepotNom(resolvedId) : undefined
    );
  }
  row.quantite = !STOCK_NEGATIF_AUTORISE && apres < 0 ? 0 : apres;
  row.date_maj = new Date().toISOString().replace('T', ' ').slice(0, 19);
  syncProduitStockGlobal(produit.id);
  return { avant, apres: row.quantite };
}

/**
 * Ajoute `quantite` au stock d'un produit dans le dépôt ciblé (principal par défaut),
 * puis synchronise `produit.stock_actuel`.
 */
export function incrementerStock(
  produit: { id: number; designation: string; stock_actuel: number },
  quantite: number,
  depotId?: number | null
): { avant: number; apres: number } {
  const resolvedId = resolveDepotId(depotId);
  const row = ensureStockDepotRow(produit.id, resolvedId);
  const avant = arrondir(Number(row.quantite || 0));
  const apres = arrondir(avant + quantite);
  row.quantite = apres;
  row.date_maj = new Date().toISOString().replace('T', ' ').slice(0, 19);
  syncProduitStockGlobal(produit.id);
  return { avant, apres: row.quantite };
}

/**
 * Définit directement le stock d'un produit dans le dépôt ciblé (principal par défaut),
 * puis synchronise `produit.stock_actuel`.
 */
export function definirStockDepot(
  produit: { id: number; designation: string; stock_actuel: number },
  nouvelleQuantite: number,
  depotId?: number | null
): { avant: number; apres: number } {
  const resolvedId = resolveDepotId(depotId);
  const row = ensureStockDepotRow(produit.id, resolvedId);
  const avant = arrondir(Number(row.quantite || 0));
  row.quantite = arrondir(nouvelleQuantite);
  row.date_maj = new Date().toISOString().replace('T', ' ').slice(0, 19);
  syncProduitStockGlobal(produit.id);
  return { avant, apres: row.quantite };
}

type StockCamion = {
  produit_id: number;
  quantite_colis: number;
  quantite_pieces: number;
};

/** Contrôle préalable du stock embarqué : renvoie la première rupture ou null. */
export function ruptureStockCamion(
  lignes: { sc: StockCamion | undefined; colis: number; pieces: number }[]
): StockInsuffisantError | null {
  for (const { sc, colis, pieces } of lignes) {
    if (!sc) continue; // pas de ligne camion : rien à retirer
    const prod = store.produits.find((p) => p.id === sc.produit_id);
    const nom = prod?.designation ?? `#${sc.produit_id}`;
    if (sc.quantite_pieces + EPSILON < pieces) {
      return new StockInsuffisantError(sc.produit_id, nom, sc.quantite_pieces, pieces, 'camion');
    }
    if (sc.quantite_colis + EPSILON < colis) {
      return new StockInsuffisantError(sc.produit_id, nom, sc.quantite_colis, colis, 'camion');
    }
  }
  return null;
}

/** Retire du stock camion sans passer sous zéro (lève StockInsuffisantError). */
export function decrementerStockCamion(
  sc: StockCamion,
  champ: 'quantite_colis' | 'quantite_pieces',
  quantite: number
): void {
  const apres = Number((sc[champ] - quantite).toFixed(2));
  if (apres < -EPSILON) {
    const nom = store.produits.find((p) => p.id === sc.produit_id)?.designation ?? `#${sc.produit_id}`;
    throw new StockInsuffisantError(sc.produit_id, nom, sc[champ], quantite, 'camion');
  }
  sc[champ] = apres < 0 ? 0 : apres;
}
