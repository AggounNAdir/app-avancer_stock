/**
 * Détermination du prix d'une ligne de vente côté serveur.
 *
 * Règle (option B) :
 *  1. le moteur de prix calcule toujours le tarif attendu
 *     (prix spécial client > palier > niveau > prix standard) ;
 *  2. un prix envoyé par l'appelant est conservé (négociation au comptoir)
 *     mais s'il diffère du tarif, la divergence est tracée dans le journal d'audit ;
 *  3. verifierMarge est appelée sur le prix FINAL de chaque ligne
 *     (refus 409 en mode « enforce », trace seule en mode « warn »).
 */
import { PRIX_CONTROLE_COMMANDES } from './config.ts';
import { ajouterAudit, resoudrePrix, verifierMarge } from './pricing.ts';
import type { PrixResult } from './pricing.ts';

export const TOLERANCE_PRIX = 0.01;

export type ModeControlePrix = 'off' | 'warn' | 'enforce';

export interface LignePrixEntree {
  produitId: number;
  clientId?: number | null;
  quantite: number;
  niveau?: string | null;
  /** Prix reçu de l'appelant (non fiable). */
  prixEnvoye?: unknown;
  /**
   * Prix déjà enregistré pour cette ligne (modification d'un document).
   * S'il est repris à l'identique, il n'est ni retracé ni recontrôlé.
   */
  prixPrecedent?: number | null;
  /** Surcharge du mode (tests) ; par défaut PRIX_CONTROLE_COMMANDES. */
  mode?: ModeControlePrix;
}

export interface LignePrixResultat {
  produitId: number;
  /** Prix réellement appliqué à la ligne. */
  prix: number;
  /** Prix calculé par le moteur de prix. */
  prixTarif: number;
  source: PrixResult['source'];
  niveau: PrixResult['niveau'];
  libelleTarif: string;
  /** Un prix valide (> 0) a été envoyé par l'appelant. */
  prixEnvoye: boolean;
  /** Le prix envoyé diffère du tarif (au-delà de la tolérance). */
  diverge: boolean;
  /** prix appliqué - tarif. */
  ecart: number;
  /** Prix identique à celui déjà enregistré (modification sans changement). */
  inchange: boolean;
  /** Message verifierMarge si la marge n'est pas respectée. */
  anomalie: string | null;
  /** L'anomalie doit refuser la ligne (mode enforce). */
  bloquant: boolean;
}

export function determinerPrixLigne(e: LignePrixEntree): LignePrixResultat {
  const mode: ModeControlePrix = e.mode ?? PRIX_CONTROLE_COMMANDES;

  const tarif = resoudrePrix(e.produitId, {
    clientId: e.clientId,
    quantite: e.quantite,
    niveau: e.niveau,
  });

  const recu = Number(e.prixEnvoye ?? 0);
  const prixEnvoye = Number.isFinite(recu) && recu > 0;
  const prix = prixEnvoye ? recu : tarif.prix;

  const inchange =
    e.prixPrecedent != null &&
    Number.isFinite(e.prixPrecedent) &&
    Math.abs(prix - e.prixPrecedent) <= TOLERANCE_PRIX;

  const diverge =
    prixEnvoye && !inchange && Math.abs(prix - tarif.prix) > TOLERANCE_PRIX;

  let anomalie: string | null = null;
  if (mode !== 'off' && !inchange && prix > 0) {
    const m = verifierMarge(e.produitId, prix);
    if (!m.ok) anomalie = m.message;
  }

  return {
    produitId: e.produitId,
    prix,
    prixTarif: tarif.prix,
    source: tarif.source,
    niveau: tarif.niveau,
    libelleTarif: tarif.libelle,
    prixEnvoye,
    diverge,
    ecart: Number((prix - tarif.prix).toFixed(2)),
    inchange,
    anomalie,
    bloquant: anomalie !== null && mode === 'enforce',
  };
}

export interface ControleLigne {
  designation: string;
  r: LignePrixResultat;
}

export interface ContexteTracePrix {
  utilisateur: string;
  cibleType: string;
  cibleId: number | null;
  /** Numéro du document (BV-..., DEV-...). */
  reference: string;
  client?: string;
}

/** Message de refus si au moins une ligne est bloquante, sinon null. */
export function refusDePrix(controles: ControleLigne[]): string | null {
  const bloquantes = controles.filter((c) => c.r.bloquant);
  if (bloquantes.length === 0) return null;
  return (
    'Prix refusé : ' +
    bloquantes.map((c) => `${c.designation} : ${c.r.anomalie}`).join(' ; ')
  );
}

function detailsLigne(c: ControleLigne, ctx: ContexteTracePrix): string {
  const signe = c.r.ecart >= 0 ? '+' : '';
  return (
    `${ctx.reference} | ${c.designation} | tarif ${c.r.prixTarif.toFixed(2)} DA ` +
    `(${c.r.libelleTarif}) | appliqué ${c.r.prix.toFixed(2)} DA | ` +
    `écart ${signe}${c.r.ecart.toFixed(2)} DA` +
    (ctx.client ? ` | client ${ctx.client}` : '')
  );
}

/**
 * Trace dans le journal d'audit les lignes dont le prix diverge du tarif
 * (PRIX_DIVERGENT) et celles sous la marge tolérées en mode « warn » (PRIX_SOUS_MARGE).
 * À appeler une fois le document enregistré.
 */
export function tracerControlesPrix(
  controles: ControleLigne[],
  ctx: ContexteTracePrix
): void {
  for (const c of controles) {
    if (c.r.diverge) {
      ajouterAudit({
        action: 'PRIX_DIVERGENT',
        utilisateur: ctx.utilisateur,
        cible_type: ctx.cibleType,
        cible_id: ctx.cibleId,
        details: detailsLigne(c, ctx),
      });
    }
    if (c.r.anomalie && !c.r.bloquant) {
      ajouterAudit({
        action: 'PRIX_SOUS_MARGE',
        utilisateur: ctx.utilisateur,
        cible_type: ctx.cibleType,
        cible_id: ctx.cibleId,
        details: `${detailsLigne(c, ctx)} | ${c.r.anomalie}`,
      });
    }
  }
}

/** Trace les lignes refusées (document non enregistré). */
export function tracerRefusPrix(
  controles: ControleLigne[],
  ctx: ContexteTracePrix
): void {
  for (const c of controles) {
    if (!c.r.bloquant) continue;
    // Document non créé : son numéro sera réutilisé, on le signale explicitement.
    const ref =
      ctx.cibleId === null ? `${ctx.reference} (non enregistré)` : ctx.reference;
    ajouterAudit({
      action: 'PRIX_REFUSE',
      utilisateur: ctx.utilisateur,
      cible_type: ctx.cibleType,
      cible_id: ctx.cibleId,
      details: `${detailsLigne(c, { ...ctx, reference: ref })} | ${c.r.anomalie}`,
      reussite: false,
    });
  }
}
