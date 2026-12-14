import express from 'express';
import type { Request, Response } from 'express';
import { peut, peutVoirPage } from '../rbac.ts';
import { ajouterAudit, enregistrerMouvementStock, prochainNumero } from '../pricing.ts';
import {
  decrementerLotStock,
  decrementerStock,
  getDepotPrincipalId,
  incrementerStock,
  quantiteLotStock,
  refuserSiStockInsuffisant,
  stockDe,
} from '../stock.ts';
import {
  enregistrerMouvementCaisse,
  getCaisseDefautId,
  getSessionOuverte,
} from '../caisse.ts';
import type {
  Caisse,
  Depot,
  SessionCaisse,
  TransfertCaisse,
  TransfertDepot,
  TypeCaisse,
  Utilisateur,
} from '../store.ts';
import { store } from '../store.ts';

export const depotsCaissesRouter = express.Router();

interface AdminReq extends Request {
  adminUser?: Utilisateur;
}

const r2 = (n: number) => Number(Number(n || 0).toFixed(2));
const r4 = (n: number) => Number(Number(n || 0).toFixed(4));

function checkPage(pageKey: string) {
  return (req: AdminReq, res: Response, next: express.NextFunction) => {
    if (!peutVoirPage(req.adminUser?.role, pageKey)) {
      res
        .status(403)
        .json({ detail: 'Accès refusé à cette section pour votre rôle.' });
      return;
    }
    next();
  };
}

function forbidReadOnly(req: AdminReq, res: Response): boolean {
  if (req.adminUser?.role === 'lecture_seule') {
    res.status(403).json({ detail: 'Action non autorisée en lecture seule.' });
    return true;
  }
  return false;
}

// ══════════════════════════════════════════════════════════════
// MULTI-DÉPÔTS
// ══════════════════════════════════════════════════════════════

depotsCaissesRouter.get('/depots', (_req, res) => {
  store.ensureDefaultDepotsEtCaisses();
  const actifs = store.produits.filter((p) => p.supprime === 0 && p.actif === 1);
  const rows = store.depots
    .map((d) => {
      let nbProduits = 0;
      let totalUnites = 0;
      let valeurStock = 0;
      const stocks = actifs
        .map((p) => {
          const qte = stockDe(p.id, d.id);
          const cout = p.prix_moyen_pondere || p.prix_achat || 0;
          const val = r2(qte * cout);
          if (qte > 0) nbProduits += 1;
          totalUnites += qte;
          valeurStock += val;
          return {
            produit_id: p.id,
            code: p.code,
            designation: p.designation,
            unite: p.unite,
            quantite: r4(qte),
            cout_unitaire: r2(cout),
            valeur: val,
          };
        })
        .filter((s) => s.quantite > 0);
      return {
        ...d,
        nb_produits: nbProduits,
        total_unites: r4(totalUnites),
        valeur_stock: r2(valeurStock),
        stocks,
      };
    })
    .sort((a, b) => b.est_principal - a.est_principal || b.actif - a.actif || a.id - b.id);
  res.json(rows);
});

depotsCaissesRouter.post('/depots', checkPage('depots'), (req: AdminReq, res) => {
  if (forbidReadOnly(req, res)) return;
  if (!peut(req.adminUser?.role, 'gerer_depots')) {
    res.status(403).json({ detail: 'Permission insuffisante pour créer un dépôt.' });
    return;
  }
  const b = req.body || {};
  const nom = String(b.nom || '').trim();
  if (!nom) {
    res.status(400).json({ detail: 'Le nom du dépôt est obligatoire.' });
    return;
  }
  const id = store.nextId('depots');
  const code = String(b.code || '').trim() || `DEP-${String(id).padStart(3, '0')}`;
  if (store.depots.some((d) => d.code.toLowerCase() === code.toLowerCase())) {
    res.status(409).json({ detail: `Le code dépôt '${code}' existe déjà.` });
    return;
  }
  const estPrincipal = b.est_principal ? 1 : 0;
  if (estPrincipal === 1) {
    for (const d of store.depots) d.est_principal = 0;
  }
  const nowTs = new Date().toISOString().replace('T', ' ').slice(0, 19);
  const depot: Depot = {
    id,
    code,
    nom,
    adresse: String(b.adresse || '').trim() || null,
    responsable: String(b.responsable || '').trim() || null,
    tel: String(b.tel || '').trim() || null,
    est_principal: store.depots.length === 0 ? 1 : estPrincipal,
    actif: b.actif === 0 ? 0 : 1,
    date_creation: nowTs,
  };
  store.depots.push(depot);
  ajouterAudit({
    action: 'CREATION_DEPOT',
    utilisateur: req.adminUser!.nom_complet,
    cible_type: 'depot',
    cible_id: depot.id,
    details: `${depot.code} — ${depot.nom}`,
  });
  res.status(201).json(depot);
});

depotsCaissesRouter.put('/depots/:id', checkPage('depots'), (req: AdminReq, res) => {
  if (forbidReadOnly(req, res)) return;
  if (!peut(req.adminUser?.role, 'gerer_depots')) {
    res.status(403).json({ detail: 'Permission insuffisante pour modifier un dépôt.' });
    return;
  }
  const depot = store.depots.find((d) => d.id === Number(req.params.id));
  if (!depot) {
    res.status(404).json({ detail: 'Dépôt introuvable.' });
    return;
  }
  const b = req.body || {};
  if (b.nom !== undefined) {
    const nom = String(b.nom).trim();
    if (!nom) {
      res.status(400).json({ detail: 'Le nom du dépôt est obligatoire.' });
      return;
    }
    depot.nom = nom;
  }
  if (b.code !== undefined && String(b.code).trim()) {
    const code = String(b.code).trim();
    if (store.depots.some((d) => d.id !== depot.id && d.code.toLowerCase() === code.toLowerCase())) {
      res.status(409).json({ detail: `Le code dépôt '${code}' est déjà utilisé.` });
      return;
    }
    depot.code = code;
  }
  if (b.adresse !== undefined) depot.adresse = String(b.adresse || '').trim() || null;
  if (b.responsable !== undefined) depot.responsable = String(b.responsable || '').trim() || null;
  if (b.tel !== undefined) depot.tel = String(b.tel || '').trim() || null;
  if (b.actif !== undefined) {
    if (depot.est_principal === 1 && Number(b.actif) === 0) {
      res.status(400).json({ detail: 'Impossible de désactiver le dépôt principal.' });
      return;
    }
    depot.actif = Number(b.actif) ? 1 : 0;
  }
  if (b.est_principal === 1 || b.est_principal === true) {
    for (const d of store.depots) d.est_principal = 0;
    depot.est_principal = 1;
    depot.actif = 1;
  }
  ajouterAudit({
    action: 'MODIFICATION_DEPOT',
    utilisateur: req.adminUser!.nom_complet,
    cible_type: 'depot',
    cible_id: depot.id,
    details: `${depot.code} — ${depot.nom}`,
  });
  res.json(depot);
});

depotsCaissesRouter.post('/depots/:id/principal', checkPage('depots'), (req: AdminReq, res) => {
  if (forbidReadOnly(req, res)) return;
  if (!peut(req.adminUser?.role, 'gerer_depots')) {
    res.status(403).json({ detail: 'Permission insuffisante.' });
    return;
  }
  const depot = store.depots.find((d) => d.id === Number(req.params.id));
  if (!depot) {
    res.status(404).json({ detail: 'Dépôt introuvable.' });
    return;
  }
  for (const d of store.depots) d.est_principal = 0;
  depot.est_principal = 1;
  depot.actif = 1;
  ajouterAudit({
    action: 'DEPOT_PRINCIPAL_DEFINI',
    utilisateur: req.adminUser!.nom_complet,
    cible_type: 'depot',
    cible_id: depot.id,
    details: `${depot.code} — ${depot.nom}`,
  });
  res.json(depot);
});

depotsCaissesRouter.delete('/depots/:id', checkPage('depots'), (req: AdminReq, res) => {
  if (forbidReadOnly(req, res)) return;
  if (!peut(req.adminUser?.role, 'gerer_depots')) {
    res.status(403).json({ detail: 'Permission insuffisante.' });
    return;
  }
  const idx = store.depots.findIndex((d) => d.id === Number(req.params.id));
  if (idx === -1) {
    res.status(404).json({ detail: 'Dépôt introuvable.' });
    return;
  }
  const depot = store.depots[idx];
  if (depot.est_principal === 1) {
    res.status(400).json({ detail: 'Impossible de supprimer le dépôt principal.' });
    return;
  }
  const totalQte = store.stock_depots
    .filter((sd) => sd.depot_id === depot.id)
    .reduce((s, sd) => s + Number(sd.quantite || 0), 0);
  if (totalQte > 0.0001) {
    res.status(409).json({
      detail: `Suppression impossible : ce dépôt contient encore ${r4(totalQte)} unité(s). Transférez d'abord le stock.`,
    });
    return;
  }
  store.depots.splice(idx, 1);
  store.stock_depots = store.stock_depots.filter((sd) => sd.depot_id !== depot.id);
  ajouterAudit({
    action: 'SUPPRESSION_DEPOT',
    utilisateur: req.adminUser!.nom_complet,
    cible_type: 'depot',
    cible_id: depot.id,
    details: `${depot.code} — ${depot.nom}`,
  });
  res.json({ ok: true });
});

// ── Transferts inter-dépôts ──
depotsCaissesRouter.get('/transferts-depots', checkPage('depots'), (_req, res) => {
  res.json(
    store.transferts_depots
      .map((t) => {
        const src = store.depots.find((d) => d.id === t.depot_source_id);
        const dst = store.depots.find((d) => d.id === t.depot_dest_id);
        const totalQte = t.lignes.reduce((s, l) => s + Number(l.quantite || 0), 0);
        const valeurTotale = t.lignes.reduce(
          (s, l) => s + Number(l.quantite || 0) * Number(l.cout_unitaire || 0),
          0
        );
        return {
          ...t,
          depot_source_nom: src?.nom || `Dépôt #${t.depot_source_id}`,
          depot_dest_nom: dst?.nom || `Dépôt #${t.depot_dest_id}`,
          total_quantite: r4(totalQte),
          valeur_totale: r2(valeurTotale),
        };
      })
      .sort((a, b) => b.id - a.id)
  );
});

depotsCaissesRouter.post('/transferts-depots', checkPage('depots'), (req: AdminReq, res) => {
  if (forbidReadOnly(req, res)) return;
  if (!peut(req.adminUser?.role, 'transferer_depots')) {
    res.status(403).json({ detail: 'Permission insuffisante pour transférer entre dépôts.' });
    return;
  }
  const b = req.body || {};
  const srcId = Number(b.depot_source_id || getDepotPrincipalId());
  const dstId = Number(b.depot_dest_id || 0);
  const src = store.depots.find((d) => d.id === srcId && d.actif === 1);
  const dst = store.depots.find((d) => d.id === dstId && d.actif === 1);
  if (!src) {
    res.status(404).json({ detail: 'Dépôt source introuvable ou inactif.' });
    return;
  }
  if (!dst) {
    res.status(404).json({ detail: 'Dépôt destinataire introuvable ou inactif.' });
    return;
  }
  if (src.id === dst.id) {
    res.status(400).json({ detail: 'Les dépôts source et destination doivent être différents.' });
    return;
  }
  const lignesIn = Array.isArray(b.lignes) ? b.lignes : [];
  if (lignesIn.length === 0) {
    res.status(400).json({ detail: 'Ajoutez au moins un produit à transférer.' });
    return;
  }

  const prepared: {
    prod: (typeof store.produits)[number];
    qte: number;
    cout: number;
  }[] = [];

  for (const l of lignesIn) {
    const prod = store.produits.find((p) => p.id === Number(l.produit_id) && p.supprime === 0);
    if (!prod) {
      res.status(404).json({ detail: `Produit #${l.produit_id} introuvable.` });
      return;
    }
    const qte = Number(l.quantite || 0);
    if (qte <= 0) {
      res.status(400).json({ detail: `Quantité invalide pour ${prod.designation}.` });
      return;
    }
    prepared.push({
      prod,
      qte,
      cout: prod.prix_moyen_pondere || prod.prix_achat || 0,
    });
  }

  if (
    refuserSiStockInsuffisant(
      res,
      prepared.map((i) => ({ produitId: i.prod.id, quantite: i.qte })),
      [],
      src.id
    )
  )
    return;

  const today = String(b.date_transfert || new Date().toISOString().slice(0, 10));
  const nowTs = new Date().toISOString().replace('T', ' ').slice(0, 19);
  const trId = store.nextId('transferts_depots');
  const numero = prochainNumero(`TR-${today.replace(/-/g, '')}-`);

  const lignes = prepared.map((item) => {
    const dec = decrementerStock(item.prod, item.qte, src.id);
    enregistrerMouvementStock({
      produit_id: item.prod.id,
      depot_id: src.id,
      depot_nom: src.nom,
      type_mouvement: 'TRANSFERT_SORTIE',
      stock_avant: dec.avant,
      stock_apres: dec.apres,
      cout_unitaire: item.cout,
      pmp_apres: item.prod.prix_moyen_pondere,
      document_type: 'transfert_depot',
      document_id: trId,
      document_numero: numero,
      tiers_nom: `Vers ${dst.nom}`,
      date_document: today,
      motif: b.observations || `Transfert vers ${dst.nom}`,
      lots: dec.lots,
      utilisateur: req.adminUser!.nom_complet,
    });

    const inc = incrementerStock(item.prod, item.qte, dst.id, {
      lots: dec.lots,
    });
    enregistrerMouvementStock({
      produit_id: item.prod.id,
      depot_id: dst.id,
      depot_nom: dst.nom,
      type_mouvement: 'TRANSFERT_ENTREE',
      stock_avant: inc.avant,
      stock_apres: inc.apres,
      cout_unitaire: item.cout,
      pmp_apres: item.prod.prix_moyen_pondere,
      document_type: 'transfert_depot',
      document_id: trId,
      document_numero: numero,
      tiers_nom: `Depuis ${src.nom}`,
      date_document: today,
      motif: b.observations || `Réception depuis ${src.nom}`,
      lots: dec.lots,
      utilisateur: req.adminUser!.nom_complet,
    });

    return {
      produit_id: item.prod.id,
      designation: item.prod.designation,
      quantite: item.qte,
      cout_unitaire: r2(item.cout),
      lots: dec.lots,
    };
  });

  const transfert: TransfertDepot = {
    id: trId,
    numero,
    date_transfert: today,
    depot_source_id: src.id,
    depot_dest_id: dst.id,
    statut: 'Validé',
    observations: String(b.observations || '').trim() || null,
    cree_par: req.adminUser!.nom_complet,
    date_creation: nowTs,
    lignes,
  };
  store.transferts_depots.push(transfert);
  ajouterAudit({
    action: 'TRANSFERT_INTER_DEPOTS',
    utilisateur: req.adminUser!.nom_complet,
    cible_type: 'transfert_depot',
    cible_id: trId,
    details: `${numero} : ${src.nom} → ${dst.nom} (${lignes.length} article(s))`,
  });

  res.status(201).json({
    ...transfert,
    depot_source_nom: src.nom,
    depot_dest_nom: dst.nom,
  });
});

depotsCaissesRouter.post(
  '/transferts-depots/:id/annuler',
  checkPage('depots'),
  (req: AdminReq, res) => {
    if (forbidReadOnly(req, res)) return;
    if (!peut(req.adminUser?.role, 'transferer_depots')) {
      res.status(403).json({ detail: 'Permission insuffisante.' });
      return;
    }
    const tr = store.transferts_depots.find((t) => t.id === Number(req.params.id));
    if (!tr) {
      res.status(404).json({ detail: 'Transfert introuvable.' });
      return;
    }
    if (tr.statut === 'Annulé') {
      res.status(400).json({ detail: 'Ce transfert est déjà annulé.' });
      return;
    }
    for (const l of tr.lignes) {
      const prod = store.produits.find((p) => p.id === l.produit_id);
      if (!prod?.suivi_lots) continue;
      if (!l.lots?.length) {
        res.status(409).json({
          detail: `Le transfert ${tr.numero} ne contient pas l’affectation des lots nécessaire à son annulation.`,
        });
        return;
      }
      for (const lot of l.lots) {
        if (
          quantiteLotStock(
            l.produit_id,
            tr.depot_dest_id,
            lot.numero_lot,
            lot.date_expiration
          ) + 1e-6 < lot.quantite
        ) {
          res.status(409).json({
            detail: `Le lot ${lot.numero_lot} du transfert ${tr.numero} n’est plus disponible au dépôt destinataire.`,
          });
          return;
        }
      }
    }
    if (
      refuserSiStockInsuffisant(
        res,
        tr.lignes
          .filter((l) => !store.produits.find((p) => p.id === l.produit_id)?.suivi_lots)
          .map((l) => ({ produitId: l.produit_id, quantite: l.quantite })),
        [],
        tr.depot_dest_id
      )
    ) return;

    const src = store.depots.find((d) => d.id === tr.depot_source_id);
    const dst = store.depots.find((d) => d.id === tr.depot_dest_id);
    const today = new Date().toISOString().slice(0, 10);

    for (const l of tr.lignes) {
      const prod = store.produits.find((p) => p.id === l.produit_id);
      if (!prod) continue;
      const avant = stockDe(prod.id, tr.depot_dest_id);
      if (prod.suivi_lots && l.lots?.length) {
        for (const lot of l.lots) {
          decrementerLotStock(
            prod,
            lot.quantite,
            tr.depot_dest_id,
            lot.numero_lot,
            lot.date_expiration
          );
        }
      } else {
        decrementerStock(prod, l.quantite, tr.depot_dest_id);
      }
      const dec = { avant, apres: stockDe(prod.id, tr.depot_dest_id) };
      enregistrerMouvementStock({
        produit_id: prod.id,
        depot_id: tr.depot_dest_id,
        depot_nom: dst?.nom || null,
        type_mouvement: 'ANNULATION_TRANSFERT',
        stock_avant: dec.avant,
        stock_apres: dec.apres,
        cout_unitaire: l.cout_unitaire,
        document_type: 'transfert_depot',
        document_id: tr.id,
        document_numero: tr.numero,
        tiers_nom: src?.nom || null,
        date_document: today,
        motif: `Annulation transfert ${tr.numero}`,
        lots: l.lots || [],
        utilisateur: req.adminUser!.nom_complet,
      });

      const inc = incrementerStock(prod, l.quantite, tr.depot_source_id, {
        lots: l.lots || [],
      });
      enregistrerMouvementStock({
        produit_id: prod.id,
        depot_id: tr.depot_source_id,
        depot_nom: src?.nom || null,
        type_mouvement: 'ANNULATION_TRANSFERT',
        stock_avant: inc.avant,
        stock_apres: inc.apres,
        cout_unitaire: l.cout_unitaire,
        document_type: 'transfert_depot',
        document_id: tr.id,
        document_numero: tr.numero,
        tiers_nom: dst?.nom || null,
        date_document: today,
        motif: `Retour stock annulation transfert ${tr.numero}`,
        lots: l.lots || [],
        utilisateur: req.adminUser!.nom_complet,
      });
    }

    tr.statut = 'Annulé';
    ajouterAudit({
      action: 'ANNULATION_TRANSFERT_DEPOT',
      utilisateur: req.adminUser!.nom_complet,
      cible_type: 'transfert_depot',
      cible_id: tr.id,
      details: `${tr.numero} annulé`,
    });
    res.json(tr);
  }
);

// ══════════════════════════════════════════════════════════════
// MULTI-CAISSES & TRÉSORERIE
// ══════════════════════════════════════════════════════════════

depotsCaissesRouter.get('/caisses', (_req, res) => {
  store.ensureDefaultDepotsEtCaisses();
  const rows = store.caisses
    .map((c) => {
      const depot = c.depot_id ? store.depots.find((d) => d.id === c.depot_id) : null;
      const sessionOuverte = getSessionOuverte(c.id) || null;
      const nbMouvements = store.mouvements_caisse.filter((m) => m.caisse_id === c.id).length;
      return {
        ...c,
        depot_nom: depot?.nom || null,
        session_ouverte: sessionOuverte,
        nb_mouvements: nbMouvements,
      };
    })
    .sort((a, b) => b.est_defaut - a.est_defaut || b.actif - a.actif || a.id - b.id);
  res.json(rows);
});

depotsCaissesRouter.post('/caisses', checkPage('caisses'), (req: AdminReq, res) => {
  if (forbidReadOnly(req, res)) return;
  if (!peut(req.adminUser?.role, 'gerer_caisses')) {
    res.status(403).json({ detail: 'Permission insuffisante pour créer une caisse.' });
    return;
  }
  const b = req.body || {};
  const nom = String(b.nom || '').trim();
  if (!nom) {
    res.status(400).json({ detail: 'Le nom de la caisse est obligatoire.' });
    return;
  }
  const id = store.nextId('caisses');
  const typeCaisse = (['comptoir', 'especes', 'coffre', 'banque'].includes(b.type_caisse)
    ? b.type_caisse
    : 'comptoir') as TypeCaisse;
  const prefix = typeCaisse === 'banque' ? 'BNQ-' : 'CAI-';
  const code = String(b.code || '').trim() || `${prefix}${String(id).padStart(3, '0')}`;
  if (store.caisses.some((c) => c.code.toLowerCase() === code.toLowerCase())) {
    res.status(409).json({ detail: `Le code caisse '${code}' existe déjà.` });
    return;
  }
  const soldeInitial = r2(Math.max(0, Number(b.solde_initial || 0)));
  const depotId = b.depot_id ? Number(b.depot_id) : null;
  if (depotId && !store.depots.some((d) => d.id === depotId)) {
    res.status(404).json({ detail: 'Dépôt associé introuvable.' });
    return;
  }
  const estDefaut = b.est_defaut ? 1 : 0;
  if (estDefaut === 1) {
    for (const c of store.caisses) c.est_defaut = 0;
  }
  const nowTs = new Date().toISOString().replace('T', ' ').slice(0, 19);
  const caisse: Caisse = {
    id,
    code,
    nom,
    type_caisse: typeCaisse,
    depot_id: depotId,
    solde_initial: soldeInitial,
    solde_actuel: soldeInitial,
    est_defaut: store.caisses.length === 0 ? 1 : estDefaut,
    actif: b.actif === 0 ? 0 : 1,
    date_creation: nowTs,
  };
  store.caisses.push(caisse);
  ajouterAudit({
    action: 'CREATION_CAISSE',
    utilisateur: req.adminUser!.nom_complet,
    cible_type: 'caisse',
    cible_id: caisse.id,
    details: `${caisse.code} — ${caisse.nom} (${caisse.type_caisse}, solde initial ${soldeInitial} DA)`,
  });
  res.status(201).json(caisse);
});

depotsCaissesRouter.put('/caisses/:id', checkPage('caisses'), (req: AdminReq, res) => {
  if (forbidReadOnly(req, res)) return;
  if (!peut(req.adminUser?.role, 'gerer_caisses')) {
    res.status(403).json({ detail: 'Permission insuffisante pour modifier une caisse.' });
    return;
  }
  const caisse = store.caisses.find((c) => c.id === Number(req.params.id));
  if (!caisse) {
    res.status(404).json({ detail: 'Caisse introuvable.' });
    return;
  }
  const b = req.body || {};
  if (b.nom !== undefined) {
    const nom = String(b.nom).trim();
    if (!nom) {
      res.status(400).json({ detail: 'Le nom de la caisse est obligatoire.' });
      return;
    }
    caisse.nom = nom;
  }
  if (b.code !== undefined && String(b.code).trim()) {
    const code = String(b.code).trim();
    if (store.caisses.some((c) => c.id !== caisse.id && c.code.toLowerCase() === code.toLowerCase())) {
      res.status(409).json({ detail: `Le code caisse '${code}' est déjà utilisé.` });
      return;
    }
    caisse.code = code;
  }
  if (
    b.type_caisse !== undefined &&
    ['comptoir', 'especes', 'coffre', 'banque'].includes(b.type_caisse)
  ) {
    caisse.type_caisse = b.type_caisse;
  }
  if (b.depot_id !== undefined) {
    caisse.depot_id = b.depot_id ? Number(b.depot_id) : null;
  }
  if (b.actif !== undefined) {
    if (caisse.est_defaut === 1 && Number(b.actif) === 0) {
      res.status(400).json({ detail: 'Impossible de désactiver la caisse par défaut.' });
      return;
    }
    caisse.actif = Number(b.actif) ? 1 : 0;
  }
  if (b.est_defaut === 1 || b.est_defaut === true) {
    for (const c of store.caisses) c.est_defaut = 0;
    caisse.est_defaut = 1;
    caisse.actif = 1;
  }
  ajouterAudit({
    action: 'MODIFICATION_CAISSE',
    utilisateur: req.adminUser!.nom_complet,
    cible_type: 'caisse',
    cible_id: caisse.id,
    details: `${caisse.code} — ${caisse.nom}`,
  });
  res.json(caisse);
});

depotsCaissesRouter.post('/caisses/:id/defaut', checkPage('caisses'), (req: AdminReq, res) => {
  if (forbidReadOnly(req, res)) return;
  if (!peut(req.adminUser?.role, 'gerer_caisses')) {
    res.status(403).json({ detail: 'Permission insuffisante.' });
    return;
  }
  const caisse = store.caisses.find((c) => c.id === Number(req.params.id));
  if (!caisse) {
    res.status(404).json({ detail: 'Caisse introuvable.' });
    return;
  }
  for (const c of store.caisses) c.est_defaut = 0;
  caisse.est_defaut = 1;
  caisse.actif = 1;
  ajouterAudit({
    action: 'CAISSE_DEFAUT_DEFINIE',
    utilisateur: req.adminUser!.nom_complet,
    cible_type: 'caisse',
    cible_id: caisse.id,
    details: `${caisse.code} — ${caisse.nom}`,
  });
  res.json(caisse);
});

depotsCaissesRouter.delete('/caisses/:id', checkPage('caisses'), (req: AdminReq, res) => {
  if (forbidReadOnly(req, res)) return;
  if (!peut(req.adminUser?.role, 'gerer_caisses')) {
    res.status(403).json({ detail: 'Permission insuffisante.' });
    return;
  }
  const idx = store.caisses.findIndex((c) => c.id === Number(req.params.id));
  if (idx === -1) {
    res.status(404).json({ detail: 'Caisse introuvable.' });
    return;
  }
  const caisse = store.caisses[idx];
  if (caisse.est_defaut === 1) {
    res.status(400).json({ detail: 'Impossible de supprimer la caisse par défaut.' });
    return;
  }
  if (getSessionOuverte(caisse.id)) {
    res.status(409).json({ detail: 'Impossible de supprimer une caisse avec une session ouverte.' });
    return;
  }
  if (store.mouvements_caisse.some((m) => m.caisse_id === caisse.id)) {
    res.status(409).json({
      detail: 'Cette caisse possède un historique de mouvements. Désactivez-la plutôt que de la supprimer.',
    });
    return;
  }
  store.caisses.splice(idx, 1);
  ajouterAudit({
    action: 'SUPPRESSION_CAISSE',
    utilisateur: req.adminUser!.nom_complet,
    cible_type: 'caisse',
    cible_id: caisse.id,
    details: `${caisse.code} — ${caisse.nom}`,
  });
  res.json({ ok: true });
});

// ── Sessions de caisse (Ouverture / Clôture) ──
depotsCaissesRouter.get('/caisses/sessions', checkPage('caisses'), (req, res) => {
  const caisseId = req.query.caisse_id ? Number(req.query.caisse_id) : 0;
  res.json(
    store.sessions_caisse
      .filter((s) => !caisseId || s.caisse_id === caisseId)
      .map((s) => {
        const c = store.caisses.find((x) => x.id === s.caisse_id);
        return {
          ...s,
          caisse_code: c?.code || '',
          caisse_nom: c?.nom || `Caisse #${s.caisse_id}`,
        };
      })
      .sort((a, b) => b.id - a.id)
  );
});

depotsCaissesRouter.post('/caisses/:id/ouvrir', checkPage('caisses'), (req: AdminReq, res) => {
  if (forbidReadOnly(req, res)) return;
  if (!peut(req.adminUser?.role, 'ouvrir_cloturer_caisse')) {
    res.status(403).json({ detail: "Permission insuffisante pour ouvrir une session de caisse." });
    return;
  }
  const caisse = store.caisses.find((c) => c.id === Number(req.params.id) && c.actif === 1);
  if (!caisse) {
    res.status(404).json({ detail: 'Caisse introuvable ou inactive.' });
    return;
  }
  if (getSessionOuverte(caisse.id)) {
    res.status(409).json({ detail: `Une session est déjà ouverte sur ${caisse.nom}.` });
    return;
  }
  const b = req.body || {};
  const fondInitial =
    b.fond_initial !== undefined && b.fond_initial !== null && b.fond_initial !== ''
      ? r2(Math.max(0, Number(b.fond_initial)))
      : r2(caisse.solde_actuel);
  const nowTs = new Date().toISOString().replace('T', ' ').slice(0, 19);
  const todayCompact = nowTs.slice(0, 10).replace(/-/g, '');
  const session: SessionCaisse = {
    id: store.nextId('sessions_caisse'),
    numero: prochainNumero(`SC-${todayCompact}-`),
    caisse_id: caisse.id,
    utilisateur: req.adminUser!.nom_complet,
    date_ouverture: nowTs,
    date_fermeture: null,
    fond_initial: fondInitial,
    total_entrees: 0,
    total_sorties: 0,
    solde_theorique: fondInitial,
    montant_comptage: null,
    ecart: null,
    statut: 'Ouverte',
    notes_ouverture: String(b.notes_ouverture || '').trim() || null,
    notes_fermeture: null,
    cloture_par: null,
  };
  if (Math.abs(fondInitial - caisse.solde_actuel) > 0.01) {
    const diff = r2(fondInitial - caisse.solde_actuel);
    caisse.solde_actuel = fondInitial;
    store.mouvements_caisse.push({
      id: store.nextId('mouvements_caisse'),
      date_mouvement: nowTs,
      caisse_id: caisse.id,
      session_caisse_id: session.id,
      sens: diff > 0 ? 'ENTREE' : 'SORTIE',
      type_operation: 'AJUSTEMENT_OUVERTURE',
      montant: r2(Math.abs(diff)),
      solde_avant: r2(fondInitial - diff),
      solde_apres: fondInitial,
      mode: 'Espèces',
      document_type: 'session_caisse',
      document_id: session.id,
      document_numero: session.numero,
      motif: 'Ajustement fond de caisse à l’ouverture',
      utilisateur: req.adminUser!.nom_complet,
    });
  }
  store.sessions_caisse.push(session);
  ajouterAudit({
    action: 'OUVERTURE_SESSION_CAISSE',
    utilisateur: req.adminUser!.nom_complet,
    cible_type: 'session_caisse',
    cible_id: session.id,
    details: `${session.numero} · ${caisse.nom} · Fond initial ${fondInitial} DA`,
  });
  res.status(201).json(session);
});

depotsCaissesRouter.post(
  '/caisses/sessions/:sessionId/cloturer',
  checkPage('caisses'),
  (req: AdminReq, res) => {
    if (forbidReadOnly(req, res)) return;
    if (!peut(req.adminUser?.role, 'ouvrir_cloturer_caisse')) {
      res.status(403).json({ detail: 'Permission insuffisante pour clôturer une session.' });
      return;
    }
    const session = store.sessions_caisse.find(
      (s) => s.id === Number(req.params.sessionId)
    );
    if (!session) {
      res.status(404).json({ detail: 'Session de caisse introuvable.' });
      return;
    }
    if (session.statut === 'Clôturée') {
      res.status(400).json({ detail: 'Cette session est déjà clôturée.' });
      return;
    }
    const caisse = store.caisses.find((c) => c.id === session.caisse_id);
    const b = req.body || {};
    const comptage =
      b.montant_comptage !== undefined && b.montant_comptage !== null && b.montant_comptage !== ''
        ? r2(Math.max(0, Number(b.montant_comptage)))
        : r2(session.solde_theorique);
    const ecart = r2(comptage - session.solde_theorique);
    const nowTs = new Date().toISOString().replace('T', ' ').slice(0, 19);

    if (b.ajuster_solde !== false && Math.abs(ecart) > 0.01 && caisse) {
      enregistrerMouvementCaisse({
        caisse_id: caisse.id,
        sens: ecart > 0 ? 'ENTREE' : 'SORTIE',
        type_operation: 'ECART_CLOTURE',
        montant: Math.abs(ecart),
        mode: 'Espèces',
        document_type: 'session_caisse',
        document_id: session.id,
        document_numero: session.numero,
        motif: `Régularisation écart clôture (${ecart > 0 ? '+' : ''}${ecart} DA)`,
        utilisateur: req.adminUser!.nom_complet,
        date_mouvement: nowTs,
      });
    }

    session.montant_comptage = comptage;
    session.ecart = ecart;
    session.date_fermeture = nowTs;
    session.notes_fermeture = String(b.notes_fermeture || '').trim() || null;
    session.cloture_par = req.adminUser!.nom_complet;
    session.statut = 'Clôturée';

    ajouterAudit({
      action: 'CLOTURE_SESSION_CAISSE',
      utilisateur: req.adminUser!.nom_complet,
      cible_type: 'session_caisse',
      cible_id: session.id,
      details: `${session.numero} · ${caisse?.nom || ''} · Théorique ${session.solde_theorique} DA · Compté ${comptage} DA · Écart ${ecart} DA`,
    });
    res.json(session);
  }
);

// ── Mouvements & Opérations manuelles de caisse ──
depotsCaissesRouter.get('/caisses/mouvements', checkPage('caisses'), (req, res) => {
  const caisseId = req.query.caisse_id ? Number(req.query.caisse_id) : 0;
  const sens = String(req.query.sens || '').trim();
  const q = String(req.query.q || '').trim().toLowerCase();
  res.json(
    store.mouvements_caisse
      .filter((m) => (!caisseId || m.caisse_id === caisseId))
      .filter((m) => (!sens || m.sens === sens))
      .filter(
        (m) =>
          !q ||
          (m.document_numero || '').toLowerCase().includes(q) ||
          (m.tiers_nom || '').toLowerCase().includes(q) ||
          (m.motif || '').toLowerCase().includes(q) ||
          m.type_operation.toLowerCase().includes(q)
      )
      .map((m) => {
        const c = store.caisses.find((x) => x.id === m.caisse_id);
        return {
          ...m,
          caisse_code: c?.code || '',
          caisse_nom: c?.nom || `Caisse #${m.caisse_id}`,
        };
      })
      .sort((a, b) => b.id - a.id)
  );
});

depotsCaissesRouter.post('/caisses/:id/operation', checkPage('caisses'), (req: AdminReq, res) => {
  if (forbidReadOnly(req, res)) return;
  if (
    !peut(req.adminUser?.role, 'gerer_caisses') &&
    !peut(req.adminUser?.role, 'ouvrir_cloturer_caisse')
  ) {
    res.status(403).json({ detail: 'Permission insuffisante.' });
    return;
  }
  const caisse = store.caisses.find((c) => c.id === Number(req.params.id) && c.actif === 1);
  if (!caisse) {
    res.status(404).json({ detail: 'Caisse introuvable ou inactive.' });
    return;
  }
  const b = req.body || {};
  const sens = b.sens === 'SORTIE' ? 'SORTIE' : 'ENTREE';
  const montant = r2(Number(b.montant || 0));
  if (montant <= 0) {
    res.status(400).json({ detail: 'Le montant doit être supérieur à 0.' });
    return;
  }
  if (sens === 'SORTIE' && caisse.solde_actuel + 0.005 < montant) {
    res.status(409).json({
      detail: `Solde insuffisant dans ${caisse.nom} (${caisse.solde_actuel.toFixed(2)} DA disponible).`,
    });
    return;
  }
  const typeOp = String(b.type_operation || (sens === 'ENTREE' ? 'APPORT_CAISSE' : 'DEPENSE_CAISSE'));
  const mvt = enregistrerMouvementCaisse({
    caisse_id: caisse.id,
    sens,
    type_operation: typeOp,
    montant,
    mode: String(b.mode || 'Espèces'),
    tiers_nom: String(b.tiers_nom || '').trim() || null,
    motif: String(b.motif || '').trim() || (sens === 'ENTREE' ? 'Apport de fonds' : 'Dépense / Sortie de caisse'),
    utilisateur: req.adminUser!.nom_complet,
  });
  ajouterAudit({
    action: sens === 'ENTREE' ? 'ENTREE_CAISSE_MANUELLE' : 'SORTIE_CAISSE_MANUELLE',
    utilisateur: req.adminUser!.nom_complet,
    cible_type: 'caisse',
    cible_id: caisse.id,
    details: `${caisse.nom} : ${sens} ${montant} DA (${typeOp})`,
  });
  res.status(201).json({ mouvement: mvt, caisse });
});

// ── Transferts inter-caisses ──
depotsCaissesRouter.get('/caisses/transferts', checkPage('caisses'), (_req, res) => {
  res.json(
    store.transferts_caisse
      .map((t) => ({
        ...t,
        caisse_source_nom:
          store.caisses.find((c) => c.id === t.caisse_source_id)?.nom || `Caisse #${t.caisse_source_id}`,
        caisse_dest_nom:
          store.caisses.find((c) => c.id === t.caisse_dest_id)?.nom || `Caisse #${t.caisse_dest_id}`,
      }))
      .sort((a, b) => b.id - a.id)
  );
});

depotsCaissesRouter.post('/caisses/transferts', checkPage('caisses'), (req: AdminReq, res) => {
  if (forbidReadOnly(req, res)) return;
  if (!peut(req.adminUser?.role, 'gerer_caisses')) {
    res.status(403).json({ detail: 'Permission insuffisante pour transférer des fonds.' });
    return;
  }
  const b = req.body || {};
  const srcId = Number(b.caisse_source_id || getCaisseDefautId());
  const dstId = Number(b.caisse_dest_id || 0);
  const src = store.caisses.find((c) => c.id === srcId && c.actif === 1);
  const dst = store.caisses.find((c) => c.id === dstId && c.actif === 1);
  if (!src || !dst) {
    res.status(404).json({ detail: 'Caisse source ou destination introuvable.' });
    return;
  }
  if (src.id === dst.id) {
    res.status(400).json({ detail: 'Les caisses source et destination doivent être différentes.' });
    return;
  }
  const montant = r2(Number(b.montant || 0));
  if (montant <= 0) {
    res.status(400).json({ detail: 'Le montant du transfert doit être > 0.' });
    return;
  }
  if (src.solde_actuel + 0.005 < montant) {
    res.status(409).json({
      detail: `Solde insuffisant dans ${src.nom} (${src.solde_actuel.toFixed(2)} DA disponible).`,
    });
    return;
  }

  const today = String(b.date_transfert || new Date().toISOString().slice(0, 10));
  const nowTs = new Date().toISOString().replace('T', ' ').slice(0, 19);
  const id = store.nextId('transferts_caisse');
  const numero = prochainNumero(`TC-${today.replace(/-/g, '')}-`);
  const mode = String(b.mode || 'Espèces');

  const tr: TransfertCaisse = {
    id,
    numero,
    date_transfert: today,
    caisse_source_id: src.id,
    caisse_dest_id: dst.id,
    montant,
    mode,
    reference: String(b.reference || '').trim() || null,
    observations: String(b.observations || '').trim() || null,
    utilisateur: req.adminUser!.nom_complet,
    date_creation: nowTs,
  };
  store.transferts_caisse.push(tr);

  enregistrerMouvementCaisse({
    caisse_id: src.id,
    sens: 'SORTIE',
    type_operation: 'TRANSFERT_CAISSE_SORTIE',
    montant,
    mode,
    document_type: 'transfert_caisse',
    document_id: tr.id,
    document_numero: tr.numero,
    tiers_nom: dst.nom,
    motif: tr.observations || `Transfert vers ${dst.nom}`,
    utilisateur: req.adminUser!.nom_complet,
    date_mouvement: nowTs,
  });

  enregistrerMouvementCaisse({
    caisse_id: dst.id,
    sens: 'ENTREE',
    type_operation: 'TRANSFERT_CAISSE_ENTREE',
    montant,
    mode,
    document_type: 'transfert_caisse',
    document_id: tr.id,
    document_numero: tr.numero,
    tiers_nom: src.nom,
    motif: tr.observations || `Réception depuis ${src.nom}`,
    utilisateur: req.adminUser!.nom_complet,
    date_mouvement: nowTs,
  });

  ajouterAudit({
    action: 'TRANSFERT_INTER_CAISSES',
    utilisateur: req.adminUser!.nom_complet,
    cible_type: 'transfert_caisse',
    cible_id: tr.id,
    details: `${tr.numero} : ${src.nom} → ${dst.nom} (${montant} DA)`,
  });

  res.status(201).json({
    ...tr,
    caisse_source_nom: src.nom,
    caisse_dest_nom: dst.nom,
  });
});
