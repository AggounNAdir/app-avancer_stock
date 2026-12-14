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
import type { StockLot } from './store.ts';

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

export interface AllocationLot {
  numero_lot: string;
  date_expiration: string;
  quantite: number;
}

function dateDuJour(): string {
  return new Date().toISOString().slice(0, 10);
}

export function dateLotValide(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function lotsDuDepot(produitId: number, depotId: number): StockLot[] {
  return store.lots_stock.filter(
    (lot) => lot.produit_id === produitId && lot.depot_id === depotId && lot.quantite > EPSILON
  );
}

function lotsDisponibles(produitId: number, depotId: number): StockLot[] {
  const today = dateDuJour();
  return lotsDuDepot(produitId, depotId)
    .filter((lot) => lot.date_expiration !== null && lot.date_expiration >= today)
    .sort((a, b) =>
      a.date_expiration!.localeCompare(b.date_expiration!) ||
      a.date_reception.localeCompare(b.date_reception) ||
      a.id - b.id
    );
}

export function quantiteLotsAffectee(produitId: number, depotId: number): number {
  return arrondir(
    lotsDuDepot(produitId, depotId).reduce((total, lot) => total + Number(lot.quantite || 0), 0)
  );
}

export function ajouterLotStock(
  produitId: number,
  depotId: number,
  numeroLot: string,
  dateExpiration: string,
  quantite: number,
  dateReception = dateDuJour()
): StockLot {
  const numero = numeroLot.trim();
  if (!numero || !dateLotValide(dateExpiration) || !Number.isFinite(quantite) || quantite <= 0) {
    throw new Error('Numéro de lot, date d’expiration ou quantité invalide.');
  }
  const existant = store.lots_stock.find(
    (lot) =>
      lot.produit_id === produitId &&
      lot.depot_id === depotId &&
      lot.numero_lot === numero &&
      lot.date_expiration === dateExpiration
  );
  if (existant) {
    existant.quantite = arrondir(existant.quantite + quantite);
    return existant;
  }
  const lot: StockLot = {
    id: store.nextId('lots_stock'),
    produit_id: produitId,
    depot_id: depotId,
    numero_lot: numero,
    date_expiration: dateExpiration,
    quantite: arrondir(quantite),
    date_reception: dateReception,
  };
  store.lots_stock.push(lot);
  return lot;
}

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
  const resolvedDepotId = resolveDepotId(depotId);
  const produit = store.produits.find((p) => p.id === produitId);
  const stockAffecte = produit?.suivi_lots
    ? Math.min(
        stockDe(produitId, resolvedDepotId),
        arrondir(
          lotsDisponibles(produitId, resolvedDepotId).reduce(
            (total, lot) => total + Number(lot.quantite || 0),
            0
          )
        )
      )
    : stockDe(produitId, resolvedDepotId);
  return Math.max(
    0,
    arrondir(stockAffecte - quantiteStockReservee(produitId, resolvedDepotId, ignorerCommandeId))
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
): { avant: number; apres: number; lots: AllocationLot[] } {
  const resolvedId = resolveDepotId(depotId);
  const row = ensureStockDepotRow(produit.id, resolvedId);
  const avant = arrondir(Number(row.quantite || 0));
  const produitComplet = store.produits.find((p) => p.id === produit.id);
  const allocations: AllocationLot[] = [];
  if (produitComplet?.suivi_lots) {
    let restante = quantite;
    for (const lot of lotsDisponibles(produit.id, resolvedId)) {
      if (restante <= EPSILON) break;
      const retiree = Math.min(Number(lot.quantite || 0), restante);
      lot.quantite = arrondir(lot.quantite - retiree);
      restante = arrondir(restante - retiree);
      allocations.push({
        numero_lot: lot.numero_lot,
        date_expiration: lot.date_expiration!,
        quantite: retiree,
      });
    }
    if (restante > EPSILON) {
      for (const allocation of allocations) {
        const lot = store.lots_stock.find(
          (item) =>
            item.produit_id === produit.id &&
            item.depot_id === resolvedId &&
            item.numero_lot === allocation.numero_lot &&
            item.date_expiration === allocation.date_expiration
        );
        if (lot) lot.quantite = arrondir(lot.quantite + allocation.quantite);
      }
      const disponible = arrondir(quantite - restante);
      throw new StockInsuffisantError(
        produit.id,
        produit.designation,
        disponible,
        quantite,
        undefined,
        depotId ? resolvedId : undefined,
        depotId ? getDepotNom(resolvedId) : undefined
      );
    }
  }
  const apres = arrondir(avant - quantite);
  if (!STOCK_NEGATIF_AUTORISE && apres < -EPSILON) {
    for (const allocation of allocations) {
      const lot = store.lots_stock.find(
        (item) =>
          item.produit_id === produit.id &&
          item.depot_id === resolvedId &&
          item.numero_lot === allocation.numero_lot &&
          item.date_expiration === allocation.date_expiration
      );
      if (lot) lot.quantite = arrondir(lot.quantite + allocation.quantite);
    }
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
  return { avant, apres: row.quantite, lots: allocations };
}

export function quantiteLotStock(
  produitId: number,
  depotId: number,
  numeroLot: string,
  dateExpiration: string
): number {
  return arrondir(
    store.lots_stock.find(
      (lot) =>
        lot.produit_id === produitId &&
        lot.depot_id === depotId &&
        lot.numero_lot === numeroLot &&
        lot.date_expiration === dateExpiration
    )?.quantite || 0
  );
}

export function decrementerLotStock(
  produit: { id: number; designation: string; stock_actuel: number },
  quantite: number,
  depotId: number,
  numeroLot: string,
  dateExpiration: string
): { avant: number; apres: number } {
  const resolvedId = resolveDepotId(depotId);
  const row = ensureStockDepotRow(produit.id, resolvedId);
  const lot = store.lots_stock.find(
    (item) =>
      item.produit_id === produit.id &&
      item.depot_id === resolvedId &&
      item.numero_lot === numeroLot &&
      item.date_expiration === dateExpiration
  );
  const disponible = Number(lot?.quantite || 0);
  if (!lot || disponible + EPSILON < quantite) {
    throw new StockInsuffisantError(
      produit.id,
      `${produit.designation} (lot ${numeroLot})`,
      disponible,
      quantite,
      undefined,
      resolvedId,
      getDepotNom(resolvedId)
    );
  }
  const avant = arrondir(Number(row.quantite || 0));
  lot.quantite = arrondir(lot.quantite - quantite);
  row.quantite = arrondir(avant - quantite);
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
  depotId?: number | null,
  options?: { numero_lot?: string; date_expiration?: string; lots?: AllocationLot[] }
): { avant: number; apres: number } {
  const resolvedId = resolveDepotId(depotId);
  const row = ensureStockDepotRow(produit.id, resolvedId);
  const avant = arrondir(Number(row.quantite || 0));
  const apres = arrondir(avant + quantite);
  row.quantite = apres;
  row.date_maj = new Date().toISOString().replace('T', ' ').slice(0, 19);
  if (store.produits.find((p) => p.id === produit.id)?.suivi_lots) {
    if (options?.numero_lot && options.date_expiration) {
      ajouterLotStock(
        produit.id,
        resolvedId,
        options.numero_lot,
        options.date_expiration,
        quantite
      );
    }
    for (const lot of options?.lots || []) {
      ajouterLotStock(
        produit.id,
        resolvedId,
        lot.numero_lot,
        lot.date_expiration,
        lot.quantite
      );
    }
  }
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
  const cible = arrondir(nouvelleQuantite);
  const produitComplet = store.produits.find((p) => p.id === produit.id);
  if (produitComplet?.suivi_lots && cible < avant) {
    let aRetirer = arrondir(avant - cible);
    const affectee = quantiteLotsAffectee(produit.id, resolvedId);
    aRetirer = arrondir(
      aRetirer - Math.min(aRetirer, Math.max(0, avant - affectee))
    );
    const lots = lotsDuDepot(produit.id, resolvedId).sort(
      (a, b) =>
        (a.date_expiration || '').localeCompare(b.date_expiration || '') ||
        a.date_reception.localeCompare(b.date_reception) ||
        a.id - b.id
    );
    for (const lot of lots) {
      if (aRetirer <= EPSILON) break;
      const retiree = Math.min(lot.quantite, aRetirer);
      lot.quantite = arrondir(lot.quantite - retiree);
      aRetirer = arrondir(aRetirer - retiree);
    }
  }
  row.quantite = cible;
  row.date_maj = new Date().toISOString().replace('T', ' ').slice(0, 19);
  syncProduitStockGlobal(produit.id);
  return { avant, apres: row.quantite };
}

type StockCamion = {
  produit_id: number;
  quantite_colis: number;
  quantite_pieces: number;
  lots?: AllocationLot[];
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
    if (prod?.suivi_lots) {
      const disponibleLots = (sc.lots || [])
        .filter((lot) => lot.date_expiration >= dateDuJour())
        .reduce((total, lot) => total + lot.quantite, 0);
      if (disponibleLots + EPSILON < pieces) {
        return new StockInsuffisantError(sc.produit_id, nom, disponibleLots, pieces, 'camion');
      }
    }
  }
  return null;
}

/** Retire du stock camion sans passer sous zéro (lève StockInsuffisantError). */
export function decrementerStockCamion(
  sc: StockCamion,
  champ: 'quantite_colis' | 'quantite_pieces',
  quantite: number,
  lotsAretirer?: AllocationLot[]
): AllocationLot[] {
  const produit = store.produits.find((p) => p.id === sc.produit_id);
  const allocations: AllocationLot[] = [];
  if (champ === 'quantite_pieces' && produit?.suivi_lots) {
    let restante = quantite;
    const lots = lotsAretirer
      ? [...lotsAretirer]
      : (sc.lots || [])
          .filter((lot) => lot.date_expiration >= dateDuJour())
          .sort((a, b) => a.date_expiration.localeCompare(b.date_expiration));
    for (const lotCible of lots) {
      if (restante <= EPSILON) break;
      const lot = (sc.lots || []).find(
        (item) =>
          item.numero_lot === lotCible.numero_lot &&
          item.date_expiration === lotCible.date_expiration
      );
      if (!lot) continue;
      const retiree = Math.min(lot.quantite, lotCible.quantite, restante);
      lot.quantite = arrondir(lot.quantite - retiree);
      restante = arrondir(restante - retiree);
      allocations.push({
        numero_lot: lot.numero_lot,
        date_expiration: lot.date_expiration,
        quantite: retiree,
      });
    }
    if (restante > EPSILON) {
      for (const allocation of allocations) {
        const lot = (sc.lots || []).find(
          (item) =>
            item.numero_lot === allocation.numero_lot &&
            item.date_expiration === allocation.date_expiration
        );
        if (lot) lot.quantite = arrondir(lot.quantite + allocation.quantite);
      }
      throw new StockInsuffisantError(
        sc.produit_id,
        produit.designation,
        quantite - restante,
        quantite,
        'camion'
      );
    }
    sc.lots = (sc.lots || []).filter((lot) => lot.quantite > EPSILON);
  }
  const apres = Number((sc[champ] - quantite).toFixed(2));
  if (apres < -EPSILON) {
    const nom = produit?.designation ?? `#${sc.produit_id}`;
    for (const allocation of allocations) {
      sc.lots = sc.lots || [];
      const lot = sc.lots.find(
        (item) =>
          item.numero_lot === allocation.numero_lot &&
          item.date_expiration === allocation.date_expiration
      );
      if (lot) lot.quantite = arrondir(lot.quantite + allocation.quantite);
      else sc.lots.push(allocation);
    }
    throw new StockInsuffisantError(sc.produit_id, nom, sc[champ], quantite, 'camion');
  }
  sc[champ] = apres < 0 ? 0 : apres;
  return allocations;
}
