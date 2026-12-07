import crypto from 'node:crypto';

export const GENESIS = 'GENESIS';

export interface EntreeAudit {
  id: number;
  date_action: string;
  utilisateur: string;
  action: string;
  cible_type?: string | null;
  cible_id?: number | null;
  details?: string | null;
  reussite: number;
  hash_precedent?: string | null;
  hash?: string | null;
}

/** Contenu signé : tout champ métier de l'entrée, dans un ordre figé. */
export function contenuCanonique(e: EntreeAudit): string {
  return JSON.stringify([
    Number(e.id),
    String(e.date_action),
    String(e.utilisateur),
    String(e.action),
    e.cible_type ?? null,
    e.cible_id ?? null,
    e.details ?? null,
    Number(e.reussite),
  ]);
}

export function calculerHash(precedent: string, e: EntreeAudit): string {
  return crypto.createHash('sha256').update(`${precedent}|${contenuCanonique(e)}`).digest('hex');
}

/**
 * Scelle les entrées non encore chaînées (la queue du tableau, rangé par id croissant).
 * Retourne le nombre d'entrées scellées.
 */
export function sceller(entrees: EntreeAudit[]): number {
  let i = entrees.length;
  while (i > 0 && !entrees[i - 1].hash) i--;
  let precedent = i > 0 ? (entrees[i - 1].hash as string) : GENESIS;
  let n = 0;
  for (let k = i; k < entrees.length; k++) {
    const e = entrees[k];
    e.hash_precedent = precedent;
    e.hash = calculerHash(precedent, e);
    precedent = e.hash;
    n++;
  }
  return n;
}

export interface ResultatVerification {
  ok: boolean;
  total: number;
  scelles: number;
  non_scelles: number;
  /** Empreinte de la dernière entrée : à noter hors du serveur pour détecter une troncature. */
  derniere_empreinte: string | null;
  rupture?: { id: number; raison: string };
}

export function verifierChaine(entrees: EntreeAudit[]): ResultatVerification {
  const liste = [...entrees].sort((a, b) => a.id - b.id);
  let precedent = GENESIS;
  let scelles = 0;
  let nonScelles = 0;
  let dernier: string | null = null;
  let nonScelleVu = false;
  for (const e of liste) {
    if (!e.hash) {
      nonScelles++;
      nonScelleVu = true;
      continue;
    }
    if (nonScelleVu) {
      return {
        ok: false, total: liste.length, scelles, non_scelles: nonScelles, derniere_empreinte: dernier,
        rupture: { id: e.id, raison: 'entrée scellée après une entrée non scellée' },
      };
    }
    if (e.hash_precedent !== precedent) {
      return {
        ok: false, total: liste.length, scelles, non_scelles: nonScelles, derniere_empreinte: dernier,
        rupture: { id: e.id, raison: 'chaînage rompu : entrée supprimée, insérée ou déplacée' },
      };
    }
    if (e.hash !== calculerHash(precedent, e)) {
      return {
        ok: false, total: liste.length, scelles, non_scelles: nonScelles, derniere_empreinte: dernier,
        rupture: { id: e.id, raison: 'contenu modifié : empreinte invalide' },
      };
    }
    precedent = e.hash;
    dernier = e.hash;
    scelles++;
  }
  return { ok: true, total: liste.length, scelles, non_scelles: nonScelles, derniere_empreinte: dernier };
}
