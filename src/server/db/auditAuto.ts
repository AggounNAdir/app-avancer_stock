/**
 * Audit automatique « avant / après » des données de référence.
 * Calculé au moment de la validation en base, à partir de l'état précédent et de l'état courant :
 * aucune route à modifier, aucune modification ne peut y échapper.
 */

export interface Surveillance {
  colonnes: string[];
  /** Colonnes dont la valeur ne doit jamais apparaître dans le journal (seul le fait du changement l'est). */
  masquees: string[];
}

export const SURVEILLANCE: Record<string, Surveillance> = {
  produits: {
    colonnes: [
      'code', 'barcode', 'designation', 'marque', 'fournisseur', 'unite', 'facteur_conversion',
      'prix_achat', 'prix_super_gros', 'prix_gros', 'prix_detail', 'prix_special', 'prix_vente',
      'tva', 'stock_min', 'actif', 'supprime',
    ],
    masquees: [],
  },
  clients: {
    colonnes: [
      'code', 'nom', 'nif', 'nis', 'nrc', 'niveau_prix', 'portail_actif', 'vendeur_id',
      'plafond_credit', 'bloquer_si_depasse', 'password_hash',
    ],
    masquees: ['password_hash'],
  },
  fournisseurs: { colonnes: ['code', 'nom', 'nif'], masquees: [] },
  utilisateurs: {
    colonnes: ['username', 'nom_complet', 'role', 'actif', 'doit_changer_mdp', 'password_hash'],
    masquees: ['password_hash'],
  },
  profils_entreprise: {
    colonnes: [
      'code', 'nom', 'nif', 'nis', 'nrc', 'registre_commerce', 'art_imp', 'banque', 'rib',
      'devise', 'tva_defaut', 'prefixe_bv', 'prefixe_facture', 'est_defaut', 'actif', 'logo_data',
    ],
    masquees: ['logo_data'],
  },
};

export interface EntreeAuto {
  action: 'DONNEE_CREEE' | 'DONNEE_MODIFIEE' | 'DONNEE_SUPPRIMEE' | 'DONNEES_CREEES_MASSE' | 'DONNEES_MODIFIEES_MASSE';
  cible_type: string;
  cible_id: number | null;
  details: string;
}

const SEUIL_MASSE_CREATIONS = 20;
const SEUIL_MASSE_MODIFICATIONS = 200;
const IDENTIFIANTS = ['code', 'designation', 'nom', 'username'];

function idNumerique(pk: unknown): number | null {
  const n = Number(pk);
  return Number.isFinite(n) ? n : null;
}

function egal(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

export function genererAuditAutomatique(
  table: string,
  columns: string[],
  upserts: unknown[][],
  supprimes: string[],
  anciennes: Map<string, unknown[]>
): EntreeAuto[] {
  const surv = SURVEILLANCE[table];
  if (!surv) return [];
  const idx = new Map(columns.map((c, i) => [c, i]));
  const identite = (row: unknown[]): Record<string, unknown> => {
    const out: Record<string, unknown> = {};
    for (const c of IDENTIFIANTS) {
      const i = idx.get(c);
      if (i !== undefined && row[i] != null && row[i] !== '') out[c] = row[i];
    }
    return out;
  };

  const creations: EntreeAuto[] = [];
  const modifications: EntreeAuto[] = [];
  for (const row of upserts) {
    const pk = String(row[0]);
    const ancienne = anciennes.get(pk);
    if (!ancienne) {
      creations.push({
        action: 'DONNEE_CREEE',
        cible_type: table,
        cible_id: idNumerique(row[0]),
        details: JSON.stringify({ apres: identite(row) }),
      });
      continue;
    }
    const avant: Record<string, unknown> = {};
    const apres: Record<string, unknown> = {};
    for (const c of surv.colonnes) {
      const i = idx.get(c);
      if (i === undefined || egal(ancienne[i], row[i])) continue;
      const masque = surv.masquees.includes(c);
      avant[c] = masque ? '[masqué]' : ancienne[i] ?? null;
      apres[c] = masque ? '[masqué]' : row[i] ?? null;
    }
    if (Object.keys(apres).length > 0) {
      modifications.push({
        action: 'DONNEE_MODIFIEE',
        cible_type: table,
        cible_id: idNumerique(row[0]),
        details: JSON.stringify({ ...identite(row), avant, apres }),
      });
    }
  }

  const out: EntreeAuto[] = [];
  if (creations.length > SEUIL_MASSE_CREATIONS) {
    out.push({
      action: 'DONNEES_CREEES_MASSE',
      cible_type: table,
      cible_id: null,
      details: JSON.stringify({ nombre: creations.length }),
    });
  } else out.push(...creations);
  if (modifications.length > SEUIL_MASSE_MODIFICATIONS) {
    out.push({
      action: 'DONNEES_MODIFIEES_MASSE',
      cible_type: table,
      cible_id: null,
      details: JSON.stringify({ nombre: modifications.length }),
    });
  } else out.push(...modifications);
  for (const pk of supprimes) {
    const ancienne = anciennes.get(pk);
    out.push({
      action: 'DONNEE_SUPPRIMEE',
      cible_type: table,
      cible_id: idNumerique(pk),
      details: JSON.stringify({ avant: ancienne ? identite(ancienne) : {} }),
    });
  }
  return out;
}
