export interface ComptaProduit {
  id: number;
  stock_actuel?: number;
  prix_achat?: number;
  prix_moyen_pondere?: number;
  tva?: number;
  actif?: number;
  supprime?: number;
}

export interface ComptaTiers {
  id: number;
  code?: string;
  nom?: string;
  solde?: number;
}

export interface ComptaLigneBon {
  produit_id: number;
  quantite?: number;
  prix_unitaire?: number;
  total?: number;
  total_ht?: number;
  tva_taux?: number;
  total_tva?: number;
  total_ttc?: number;
}

export interface ComptaBonVente {
  id: number;
  numero: string;
  date_bon: string;
  client_id: number;
  client_nom?: string;
  total?: number;
  total_ht?: number;
  tva_total?: number;
  total_ttc?: number;
  statut?: string;
  lignes?: ComptaLigneBon[];
}

export interface ComptaBonAchat {
  id: number;
  numero: string;
  date_bon: string;
  fournisseur_id: number;
  fournisseur_nom?: string;
  total?: number;
  total_ht?: number;
  tva_total?: number;
  total_ttc?: number;
  statut?: string;
  lignes?: ComptaLigneBon[];
}

export interface ComptaLigneRetour {
  produit_id: number;
  quantite?: number;
  prix_unitaire?: number;
  tva_taux?: number;
  total_ht?: number;
  total_tva?: number;
  total?: number;
}

export interface ComptaRetour {
  id: number;
  numero: string;
  date_retour: string;
  total_ht?: number;
  tva_total?: number;
  total?: number;
  statut?: string;
  lignes?: ComptaLigneRetour[];
}

export interface ComptaFacture {
  id: number;
  numero: string;
  date_facture: string;
  total_ht?: number;
  tva?: number;
  total_ttc?: number;
  statut?: string;
  type_facture?: 'FACTURE' | 'AVOIR';
  facture_origine_id?: number | null;
}

export interface ComptaCaisse {
  id: number;
  code?: string;
  nom: string;
  type_caisse?: string;
  solde_actuel?: number;
  actif?: number;
}

export interface ComptaMouvementCaisse {
  id: number;
  sens: 'ENTREE' | 'SORTIE' | string;
  type_operation: string;
  montant: number;
  motif?: string | null;
  date_mouvement?: string;
}

export interface ComptaMouvementStock {
  id: number;
  produit_id: number;
  type_mouvement: string;
  quantite: number;
  cout_unitaire: number;
  valeur?: number;
  document_type?: string | null;
  document_id?: number | null;
}

export interface ComptaStoreData {
  produits?: ComptaProduit[];
  clients?: ComptaTiers[];
  fournisseurs?: ComptaTiers[];
  bons_vente?: ComptaBonVente[];
  bons_achat?: ComptaBonAchat[];
  retours_vente?: ComptaRetour[];
  retours_achat?: ComptaRetour[];
  factures?: ComptaFacture[];
  caisses?: ComptaCaisse[];
  mouvements_caisse?: ComptaMouvementCaisse[];
  mouvements_stock?: ComptaMouvementStock[];
  depenses?: { montant?: number }[];
  versements_clients?: { montant?: number }[];
  versements_fournisseurs?: { montant?: number }[];
}

export interface LigneBalance {
  compte: string;
  intitule: string;
  classe: number;
  debit: number;
  credit: number;
  solde: number;
  sensSolde: 'Débiteur' | 'Créditeur' | 'Nul';
}

export interface EtatsComptables {
  // Ventes
  caBrutHT: number;
  retoursVenteHT: number;
  caNetHT: number;
  tvaCollecteeBrute: number;
  tvaRetoursVente: number;
  tvaCollecteeNette: number;
  ventesBrutTTC: number;
  retoursVenteTTC: number;
  ventesNetTTC: number;

  // Achats
  achatsBrutHT: number;
  retoursAchatHT: number;
  achatsNetHT: number;
  tvaDeductibleBrute: number;
  tvaRetoursAchat: number;
  tvaDeductibleNette: number;
  achatsBrutTTC: number;
  retoursAchatTTC: number;
  achatsNetTTC: number;

  // TVA
  tvaADecaisser: number;

  // Stocks & Coût des ventes (COGS)
  cogsBrutHT: number;
  cogsRetoursHT: number;
  cogsHT: number;
  variationStock: number; // achatsNetHT - cogsHT (>0 = augmentation de stock)
  valeurStockFinal: number;

  // Charges & Résultat
  chargesExploitation: number;
  margeBrute: number;
  tauxMargeBrute: number;
  resultatNet: number;

  // Trésorerie & Tiers
  creancesClients: number;
  dettesFournisseurs: number;
  tresorerieEspeces: number;
  tresorerieBanque: number;
  tresorerieTotale: number;
  totalEncaissementsClients: number;
  totalReglementsFournisseurs: number;

  // Compteurs pièces actives
  nbBonsVenteActifs: number;
  nbBonsAchatActifs: number;
  nbRetoursVenteActifs: number;
  nbRetoursAchatActifs: number;
  nbFacturesEmises: number;
  nbAvoirsEmis: number;

  // Balance générale
  balance: LigneBalance[];
  totalBalanceDebit: number;
  totalBalanceCredit: number;
}

const r2 = (n: number): number => Number(Number(n || 0).toFixed(2));

const TYPES_SORTIES_NON_CHARGES = new Set([
  'TRANSFERT_SORTIE',
  'ANNULATION_VENTE',
  'VERSEMENT_FOURNISSEUR',
  'REMBOURSEMENT_RETOUR_CLIENT',
]);

const TYPES_MOUVEMENTS_VENTE = new Set([
  'VENTE',
  'VENTE_PROSPECT',
  'VENTE_PORTAIL_AJUSTEE',
]);

function extractBonHTTVATTC(
  bon: ComptaBonVente | ComptaBonAchat
): { ht: number; tva: number; ttc: number } {
  const ttcRaw = Number(bon.total_ttc ?? bon.total ?? 0);
  if (
    bon.total_ht != null &&
    bon.tva_total != null &&
    Number.isFinite(Number(bon.total_ht)) &&
    Number.isFinite(Number(bon.tva_total))
  ) {
    return {
      ht: r2(Number(bon.total_ht)),
      tva: r2(Number(bon.tva_total)),
      ttc: r2(ttcRaw),
    };
  }
  if (Array.isArray(bon.lignes) && bon.lignes.length > 0) {
    let htSum = 0;
    let tvaSum = 0;
    let ttcSum = 0;
    for (const l of bon.lignes) {
      const lTtc = Number(l.total_ttc ?? l.total ?? 0);
      const tvaTaux = Number(l.tva_taux ?? 0);
      const lHt =
        l.total_ht != null
          ? Number(l.total_ht)
          : tvaTaux > 0
          ? lTtc / (1 + tvaTaux / 100)
          : lTtc;
      const lTva = l.total_tva != null ? Number(l.total_tva) : lTtc - lHt;
      htSum += lHt;
      tvaSum += lTva;
      ttcSum += lTtc;
    }
    return {
      ht: r2(htSum),
      tva: r2(tvaSum),
      ttc: r2(ttcRaw || ttcSum),
    };
  }
  return { ht: r2(ttcRaw), tva: 0, ttc: r2(ttcRaw) };
}

function extractRetourHTTVATTC(
  ret: ComptaRetour,
  prodById: Map<number, ComptaProduit>
): { ht: number; tva: number; ttc: number } {
  const ttcRaw = Number(ret.total ?? 0);
  if (
    ret.total_ht != null &&
    ret.tva_total != null &&
    Number.isFinite(Number(ret.total_ht)) &&
    Number.isFinite(Number(ret.tva_total))
  ) {
    return {
      ht: r2(Number(ret.total_ht)),
      tva: r2(Number(ret.tva_total)),
      ttc: r2(ttcRaw),
    };
  }
  if (Array.isArray(ret.lignes) && ret.lignes.length > 0) {
    let htSum = 0;
    let tvaSum = 0;
    let ttcSum = 0;
    for (const l of ret.lignes) {
      const lTotal = Number(l.total ?? 0);
      if (l.total_ht != null && l.total_tva != null) {
        htSum += Number(l.total_ht);
        tvaSum += Number(l.total_tva);
        ttcSum += lTotal;
      } else {
        const qte = Number(l.quantite || 0);
        const pu = Number(l.prix_unitaire || 0);
        const rawHt = r2(qte * pu);
        const prod = prodById.get(l.produit_id);
        const tvaTaux = Number(l.tva_taux ?? prod?.tva ?? 0);
        const expectedTtc = r2(rawHt * (1 + tvaTaux / 100));
        // Si l.total correspond à rawHt * (1 + TVA), la TVA était incluse dans total
        if (tvaTaux > 0 && Math.abs(lTotal - expectedTtc) <= 0.05) {
          htSum += rawHt;
          tvaSum += r2(lTotal - rawHt);
          ttcSum += lTotal;
        } else {
          // Historique sans TVA séparée : ht = lTotal, tva = 0 pour préserver HT + TVA = TTC
          htSum += lTotal;
          ttcSum += lTotal;
        }
      }
    }
    return {
      ht: r2(htSum),
      tva: r2(tvaSum),
      ttc: r2(ttcRaw || ttcSum),
    };
  }
  return { ht: r2(ttcRaw), tva: 0, ttc: r2(ttcRaw) };
}

export function calculerEtatsComptables(data: ComptaStoreData): EtatsComptables {
  const produits = data.produits || [];
  const clients = data.clients || [];
  const fournisseurs = data.fournisseurs || [];
  const bonsVente = (data.bons_vente || []).filter((b) => b.statut !== 'Annulé');
  const bonsAchat = (data.bons_achat || []).filter((b) => b.statut !== 'Annulé');
  const retoursVente = (data.retours_vente || []).filter((r) => r.statut !== 'Annulé');
  const retoursAchat = (data.retours_achat || []).filter((r) => r.statut !== 'Annulé');
  const factures = data.factures || [];
  const caisses = (data.caisses || []).filter((c) => c.actif !== 0);
  const mouvementsCaisse = data.mouvements_caisse || [];
  const mouvementsStock = data.mouvements_stock || [];

  const prodById = new Map<number, ComptaProduit>();
  for (const p of produits) {
    prodById.set(p.id, p);
  }

  // 1. Ventes & TVA Collectée
  let caBrutHT = 0;
  let tvaCollecteeBrute = 0;
  let ventesBrutTTC = 0;
  for (const bv of bonsVente) {
    const { ht, tva, ttc } = extractBonHTTVATTC(bv);
    caBrutHT += ht;
    tvaCollecteeBrute += tva;
    ventesBrutTTC += ttc;
  }

  let retoursVenteHT = 0;
  let tvaRetoursVente = 0;
  let retoursVenteTTC = 0;
  for (const rv of retoursVente) {
    const { ht, tva, ttc } = extractRetourHTTVATTC(rv, prodById);
    retoursVenteHT += ht;
    tvaRetoursVente += tva;
    retoursVenteTTC += ttc;
  }

  const caNetHT = r2(caBrutHT - retoursVenteHT);
  const tvaCollecteeNette = r2(tvaCollecteeBrute - tvaRetoursVente);
  const ventesNetTTC = r2(ventesBrutTTC - retoursVenteTTC);

  // 2. Achats & TVA Déductible
  let achatsBrutHT = 0;
  let tvaDeductibleBrute = 0;
  let achatsBrutTTC = 0;
  for (const ba of bonsAchat) {
    const { ht, tva, ttc } = extractBonHTTVATTC(ba);
    achatsBrutHT += ht;
    tvaDeductibleBrute += tva;
    achatsBrutTTC += ttc;
  }

  let retoursAchatHT = 0;
  let tvaRetoursAchat = 0;
  let retoursAchatTTC = 0;
  for (const ra of retoursAchat) {
    const { ht, tva, ttc } = extractRetourHTTVATTC(ra, prodById);
    retoursAchatHT += ht;
    tvaRetoursAchat += tva;
    retoursAchatTTC += ttc;
  }

  const achatsNetHT = r2(achatsBrutHT - retoursAchatHT);
  const tvaDeductibleNette = r2(tvaDeductibleBrute - tvaRetoursAchat);
  const achatsNetTTC = r2(achatsBrutTTC - retoursAchatTTC);
  const tvaADecaisser = r2(tvaCollecteeNette - tvaDeductibleNette);

  // 3. Coût des ventes (COGS) & Variation de stock
  const venteMvtsByBonId = new Map<number, ComptaMouvementStock[]>();
  const retourVenteMvtsById = new Map<number, ComptaMouvementStock[]>();

  for (const m of mouvementsStock) {
    if (m.document_type === 'bon_vente' && m.document_id != null && TYPES_MOUVEMENTS_VENTE.has(m.type_mouvement)) {
      const list = venteMvtsByBonId.get(m.document_id) || [];
      list.push(m);
      venteMvtsByBonId.set(m.document_id, list);
    } else if (m.document_type === 'retour_vente' && m.document_id != null && m.type_mouvement === 'RETOUR_VENTE') {
      const list = retourVenteMvtsById.get(m.document_id) || [];
      list.push(m);
      retourVenteMvtsById.set(m.document_id, list);
    }
  }

  let cogsBrutHT = 0;
  for (const bv of bonsVente) {
    const mvts = venteMvtsByBonId.get(bv.id);
    if (mvts && mvts.length > 0) {
      for (const m of mvts) {
        const val =
          m.valeur != null && Number(m.valeur) !== 0
            ? Math.abs(Number(m.valeur))
            : Math.abs(Number(m.quantite || 0)) * Number(m.cout_unitaire || 0);
        cogsBrutHT += val;
      }
    } else if (Array.isArray(bv.lignes)) {
      for (const l of bv.lignes) {
        const prod = prodById.get(l.produit_id);
        const cout = Number(prod?.prix_moyen_pondere || prod?.prix_achat || 0);
        cogsBrutHT += Number(l.quantite || 0) * cout;
      }
    }
  }

  let cogsRetoursHT = 0;
  for (const rv of retoursVente) {
    const mvts = retourVenteMvtsById.get(rv.id);
    if (mvts && mvts.length > 0) {
      for (const m of mvts) {
        const val =
          m.valeur != null && Number(m.valeur) !== 0
            ? Math.abs(Number(m.valeur))
            : Math.abs(Number(m.quantite || 0)) * Number(m.cout_unitaire || 0);
        cogsRetoursHT += val;
      }
    } else if (Array.isArray(rv.lignes)) {
      for (const l of rv.lignes) {
        const prod = prodById.get(l.produit_id);
        const cout = Number(prod?.prix_moyen_pondere || prod?.prix_achat || 0);
        cogsRetoursHT += Number(l.quantite || 0) * cout;
      }
    }
  }

  const cogsHT = r2(Math.max(0, cogsBrutHT - cogsRetoursHT));
  const variationStock = r2(achatsNetHT - cogsHT);

  const valeurStockFinal = r2(
    produits
      .filter((p) => p.supprime !== 1 && p.actif !== 0)
      .reduce((acc, p) => {
        const qte = Math.max(0, Number(p.stock_actuel || 0));
        const pmp = Number(p.prix_moyen_pondere || p.prix_achat || 0);
        return acc + qte * pmp;
      }, 0)
  );

  // 4. Charges d'exploitation (650)
  let chargesCaisse = 0;
  for (const m of mouvementsCaisse) {
    if (m.sens === 'SORTIE' && !TYPES_SORTIES_NON_CHARGES.has(m.type_operation)) {
      chargesCaisse += Math.abs(Number(m.montant || 0));
    }
  }
  const chargesDepenses = (data.depenses || []).reduce(
    (acc, d) => acc + Math.max(0, Number(d.montant || 0)),
    0
  );
  const chargesExploitation = r2(chargesCaisse + chargesDepenses);

  // 5. Marge Brute & Résultat Net HT
  const margeBrute = r2(caNetHT - cogsHT);
  const tauxMargeBrute = caNetHT > 0 ? r2((margeBrute / caNetHT) * 100) : 0;
  const resultatNet = r2(margeBrute - chargesExploitation);

  // 6. Tiers & Trésorerie réelle
  const creancesClients = r2(clients.reduce((a, c) => a + Number(c.solde || 0), 0));
  const dettesFournisseurs = r2(
    fournisseurs.reduce((a, f) => a + Number(f.solde || 0), 0)
  );

  const tresorerieBanque = r2(
    caisses
      .filter((c) => c.type_caisse === 'banque')
      .reduce((a, c) => a + Number(c.solde_actuel || 0), 0)
  );
  const tresorerieEspeces = r2(
    caisses
      .filter((c) => c.type_caisse !== 'banque')
      .reduce((a, c) => a + Number(c.solde_actuel || 0), 0)
  );
  const tresorerieTotale = r2(tresorerieEspeces + tresorerieBanque);

  const totalEncaissementsClients = r2(
    (data.versements_clients || []).reduce((a, v) => a + Number(v.montant || 0), 0)
  );
  const totalReglementsFournisseurs = r2(
    (data.versements_fournisseurs || []).reduce((a, v) => a + Number(v.montant || 0), 0)
  );

  // 7. Compteurs factures / avoirs
  const nbFacturesEmises = factures.filter(
    (f) => f.type_facture !== 'AVOIR' && f.statut !== 'Annulée'
  ).length;
  const nbAvoirsEmis = factures.filter((f) => f.type_facture === 'AVOIR').length;

  // 8. Balance Générale structurée
  const mkLigne = (
    compte: string,
    intitule: string,
    classe: number,
    debit: number,
    credit: number
  ): LigneBalance => {
    const d = r2(debit);
    const c = r2(credit);
    const diff = r2(d - c);
    return {
      compte,
      intitule,
      classe,
      debit: d,
      credit: c,
      solde: r2(Math.abs(diff)),
      sensSolde: diff > 0.005 ? 'Débiteur' : diff < -0.005 ? 'Créditeur' : 'Nul',
    };
  };

  const balance: LigneBalance[] = [
    mkLigne('300', 'Stocks de Marchandises (PMP)', 3, valeurStockFinal, 0),
    mkLigne('401', 'Fournisseurs (Dettes)', 4, 0, dettesFournisseurs),
    mkLigne('411', 'Clients (Créances)', 4, creancesClients, 0),
    mkLigne('4456', 'TVA Déductible sur Achats (Nette)', 4, tvaDeductibleNette, 0),
    mkLigne('4457', 'TVA Collectée sur Ventes (Nette)', 4, 0, tvaCollecteeNette),
    mkLigne('512', 'Banques & CCP', 5, tresorerieBanque >= 0 ? tresorerieBanque : 0, tresorerieBanque < 0 ? Math.abs(tresorerieBanque) : 0),
    mkLigne('530', 'Caisses Espèces & Comptoir', 5, tresorerieEspeces >= 0 ? tresorerieEspeces : 0, tresorerieEspeces < 0 ? Math.abs(tresorerieEspeces) : 0),
    mkLigne(
      '603',
      'Variation des Stocks de Marchandises',
      6,
      variationStock < 0 ? Math.abs(variationStock) : 0,
      variationStock >= 0 ? variationStock : 0
    ),
    mkLigne('607', 'Achats de Marchandises (Nets HT)', 6, achatsNetHT, 0),
    mkLigne('650', "Charges & Dépenses d'Exploitation", 6, chargesExploitation, 0),
    mkLigne('700', 'Ventes de Marchandises (Nettes HT)', 7, 0, caNetHT),
  ];

  const totalBalanceDebit = r2(balance.reduce((a, b) => a + b.debit, 0));
  const totalBalanceCredit = r2(balance.reduce((a, b) => a + b.credit, 0));

  return {
    caBrutHT: r2(caBrutHT),
    retoursVenteHT: r2(retoursVenteHT),
    caNetHT,
    tvaCollecteeBrute: r2(tvaCollecteeBrute),
    tvaRetoursVente: r2(tvaRetoursVente),
    tvaCollecteeNette,
    ventesBrutTTC: r2(ventesBrutTTC),
    retoursVenteTTC: r2(retoursVenteTTC),
    ventesNetTTC,
    achatsBrutHT: r2(achatsBrutHT),
    retoursAchatHT: r2(retoursAchatHT),
    achatsNetHT,
    tvaDeductibleBrute: r2(tvaDeductibleBrute),
    tvaRetoursAchat: r2(tvaRetoursAchat),
    tvaDeductibleNette,
    achatsBrutTTC: r2(achatsBrutTTC),
    retoursAchatTTC: r2(retoursAchatTTC),
    achatsNetTTC,
    tvaADecaisser,
    cogsBrutHT: r2(cogsBrutHT),
    cogsRetoursHT: r2(cogsRetoursHT),
    cogsHT,
    variationStock,
    valeurStockFinal,
    chargesExploitation,
    margeBrute,
    tauxMargeBrute,
    resultatNet,
    creancesClients,
    dettesFournisseurs,
    tresorerieEspeces,
    tresorerieBanque,
    tresorerieTotale,
    totalEncaissementsClients,
    totalReglementsFournisseurs,
    nbBonsVenteActifs: bonsVente.length,
    nbBonsAchatActifs: bonsAchat.length,
    nbRetoursVenteActifs: retoursVente.length,
    nbRetoursAchatActifs: retoursAchat.length,
    nbFacturesEmises,
    nbAvoirsEmis,
    balance,
    totalBalanceDebit,
    totalBalanceCredit,
  };
}
