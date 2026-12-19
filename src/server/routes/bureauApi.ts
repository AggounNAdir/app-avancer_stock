import express from 'express';
import type { Request, Response } from 'express';
import { hashPassword } from '../security.ts';
import { peut, peutVoirPage, ROLES } from '../rbac.ts';
import {
  ajouterAudit,
  enregistrerMouvementStock,
  prochainNumero,
  resoudrePrix,
  verifierPlafondCredit,
} from '../pricing.ts';
import {
  determinerPrixLigne,
  refusDePrix,
  tracerControlesPrix,
  tracerRefusPrix,
} from '../prixLigne.ts';
import {
  ajouterLotStock,
  decrementerStock,
  dateLotValide,
  definirStockDepot,
  getDepotNom,
  getStocksParDepotProduit,
  incrementerStock,
  quantiteLotsAffectee,
  refuserSiStockInsuffisant,
  reservationCommandeExpiree,
  resolveDepotId,
  stockDe,
  stockDisponible,
} from '../stock.ts';
import {
  enregistrerMouvementCaisse,
  getCaisseNom,
  getSessionOuverte,
  resolveCaisseId,
} from '../caisse.ts';
import type { ControleLigne } from '../prixLigne.ts';
import type { ProfilEntreprise, Utilisateur } from '../store.ts';
import { store } from '../store.ts';
import {
  calculerDroitTimbrePaiement,
} from '../droitTimbre.ts';
import { requireAdminUser } from './portalApi.ts';
import { depotsCaissesRouter } from './depotsCaissesApi.ts';
import { bureauExtrasRouter } from './bureauExtrasApi.ts';

import { periodesRouter, verrouilleurPeriodes } from '../periodes.ts';
import { auditIntegriteRouter } from '../auditApi.ts';
import { getPool, isPostgresActive } from '../db/postgres.ts';

export const bureauRouter = express.Router();

interface AdminReq extends Request {
  adminUser?: Utilisateur;
}

bureauRouter.use(requireAdminUser);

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

function lireDelaiApprovisionnement(value: unknown): number | null {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  const jours = Number(value);
  return Number.isInteger(jours) && jours >= 0 && jours <= 3650 ? jours : null;
}

// Verrou global : aucun rôle en lecture seule ne peut muter l'état via /api/bureau/*
bureauRouter.use((req: AdminReq, res, next) => {
  if (
    ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) &&
    req.path !== '/analyse-produits' &&
    forbidReadOnly(req, res)
  ) {
    return;
  }
  next();
});

// Périodes comptables verrouillées : écritures datées dans une période clôturée refusées (423).
bureauRouter.use(verrouilleurPeriodes);
bureauRouter.use('/periodes-verrouillees', periodesRouter);
bureauRouter.use('/audit-integrite', auditIntegriteRouter);

// ── Session Info ──
bureauRouter.get('/me', (req: AdminReq, res) => {
  const u = req.adminUser!;
  res.json({
    id: u.id,
    username: u.username,
    nom_complet: u.nom_complet,
    role: u.role,
    role_libelle: ROLES[u.role],
  });
});

// ── Dashboard KPIs & Alerts (modules/dashboardpage.py) ──
bureauRouter.get('/dashboard', checkPage('dashboard'), (_req, res) => {
  const actifs = store.produits.filter((p) => p.supprime === 0 && p.actif === 1);
  const bonsVenteValides = store.bons_vente.filter(
    (b) => b.statut === 'Validé'
  );
  const bonsAchatValides = store.bons_achat.filter(
    (b) => b.statut === 'Validé'
  );
  const alertes = actifs
    .filter((p) => p.stock_actuel <= p.stock_min)
    .sort((a, b) => a.stock_actuel - b.stock_actuel)
    .slice(0, 8);

  res.json({
    kpis: {
      nb_produits: actifs.length,
      nb_clients: store.clients.length,
      nb_fournisseurs: store.fournisseurs.length,
      nb_bons_achat: bonsAchatValides.length,
      nb_bons_vente: bonsVenteValides.length,
      nb_factures: store.factures.length,
      ca_ventes: bonsVenteValides.reduce((acc, b) => acc + b.total, 0),
      total_achats: bonsAchatValides.reduce((acc, b) => acc + b.total, 0),
      stock_alerte: actifs.filter((p) => p.stock_actuel <= p.stock_min).length,
      commandes_en_attente: store.commandes_clients.filter(
        (c) => c.statut === 'En attente'
      ).length,
    },
    alertes,
  });
});

bureauRouter.get('/store', checkPage('comptabilite'), (_req, res) => {
  const clientNameById = new Map(store.clients.map((c) => [c.id, c.nom]));
  const fournNameById = new Map(store.fournisseurs.map((f) => [f.id, f.nom]));

  const bonsAchatEnrichis = store.bons_achat.map((ba) => {
    let htSum = 0;
    let ttcSum = 0;
    for (const l of ba.lignes || []) {
      const p = store.produits.find((pr) => pr.id === l.produit_id);
      const qte = Number(l.quantite || 0);
      const pu = Number(l.prix_unitaire || 0);
      const tvaTaux = Number(l.tva_taux ?? p?.tva ?? 0);
      const ht =
        l.total_ht !== undefined ? Number(l.total_ht) : Number((qte * pu).toFixed(2));
      const ttc =
        l.total_ttc !== undefined
          ? Number(l.total_ttc)
          : Number(l.total ?? ht * (1 + tvaTaux / 100));
      htSum += ht;
      ttcSum += ttc;
    }
    const total_ht = Number(htSum.toFixed(2));
    const total_ttc = Number((ttcSum || ba.total).toFixed(2));
    const tva_total = Number(Math.max(0, total_ttc - total_ht).toFixed(2));
    return {
      ...ba,
      fournisseur_nom: fournNameById.get(ba.fournisseur_id) || `Fournisseur #${ba.fournisseur_id}`,
      total_ht,
      tva_total,
      total_ttc,
    };
  });

  res.json({
    produits: store.produits,
    clients: store.clients.map(({ password_hash: _ph, ...c }) => c),
    fournisseurs: store.fournisseurs,
    bons_vente: store.bons_vente.map((b) => ({
      ...b,
      client_nom: clientNameById.get(b.client_id) || 'Client',
    })),
    bons_achat: bonsAchatEnrichis,
    retours_vente: store.retours_vente.map((r) => ({
      ...r,
      tiers_nom: clientNameById.get(r.client_id) || 'Client',
    })),
    retours_achat: store.retours_achat.map((r) => ({
      ...r,
      tiers_nom: fournNameById.get(r.fournisseur_id) || 'Fournisseur',
    })),
    factures: store.factures.map((f) => ({
      ...f,
      client_nom: clientNameById.get(f.client_id) || '',
    })),
    caisses: store.caisses,
    mouvements_caisse: store.mouvements_caisse,
    mouvements_stock: store.mouvements_stock,
    depenses: [],
    versements_clients: store.versements_clients,
    versements_fournisseurs: store.versements_fournisseurs,
    devis: store.devis,
  });
});

// ── Produits CRUD & Grille des Prix (modules/produitpage.py, prix_niveaux.py) ──
bureauRouter.get('/produits', checkPage('produits'), (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  const inclureInactifs = req.query.inactifs === '1';
  const rows = store.produits
    .filter((p) => p.supprime === 0 && (inclureInactifs || p.actif === 1))
    .filter(
      (p) =>
        !q ||
        p.designation.toLowerCase().includes(q) ||
        p.code.toLowerCase().includes(q) ||
        (p.barcode || '').toLowerCase().includes(q)
    )
    .map((p) => ({
      ...p,
      stocks_par_depot: getStocksParDepotProduit(p.id).map((depot) => ({
        ...depot,
        stock_disponible: stockDisponible(p.id, depot.depot_id),
      })),
      stock_disponible: stockDisponible(p.id),
      paliers: store.prix_paliers.filter(
        (pal) => pal.produit_id === p.id && pal.actif === 1
      ),
    }));
  res.json(rows);
});

bureauRouter.post('/produits', checkPage('produits'), (req: AdminReq, res) => {
  if (forbidReadOnly(req, res)) return;
  const b = req.body || {};
  const designation = String(b.designation || '').trim();
  if (!designation) {
    res.status(400).json({ detail: 'La désignation du produit est obligatoire.' });
    return;
  }
  const code =
    String(b.code || '').trim() ||
    prochainNumero('PRD-'
    );
  if (store.produits.some((p) => p.code === code && p.supprime === 0)) {
    res.status(409).json({ detail: `Le code '${code}' existe déjà.` });
    return;
  }
  const prixAchat = Number(b.prix_achat || 0);
  const prixDetail = Number(b.prix_detail || b.prix_vente || 0);
  const prixVente = prixDetail > 0 ? prixDetail : Number((prixAchat * 1.35).toFixed(2));
  const stockInit = Number(b.stock_actuel || 0);
  const suiviLots = b.suivi_lots === true || Number(b.suivi_lots) === 1 ? 1 : 0;
  if (
    suiviLots &&
    stockInit > 0 &&
    (!String(b.numero_lot || '').trim() ||
      !dateLotValide(String(b.date_expiration || '')))
  ) {
    res.status(400).json({
      detail: 'Renseignez le numéro de lot et la date d’expiration du stock initial.',
    });
    return;
  }

  const prod = {
    id: store.nextId('produits'),
    code,
    barcode: b.barcode || null,
    designation,
    marque: b.marque || null,
    fournisseur: b.fournisseur || null,
    unite: String(b.unite || 'carton'),
    facteur_conversion: Math.max(1, Number(b.facteur_conversion || 1)),
    prix_achat: prixAchat,
    prix_moyen_pondere: prixAchat,
    cout_total_stock: Number((stockInit * prixAchat).toFixed(2)),
    prix_super_gros: Number(b.prix_super_gros || prixVente),
    prix_gros: Number(b.prix_gros || prixVente),
    prix_detail: prixDetail || prixVente,
    prix_special: Number(b.prix_special || prixVente),
    prix_vente: prixVente,
    tva: Number(b.tva ?? 19),
    stock_actuel: stockInit,
    stock_min: Number(b.stock_min || 0),
    suivi_lots: suiviLots,
    stock_retours_pieces: 0,
    actif: 1,
    supprime: 0,
  };
  const depotId = resolveDepotId(b.depot_id);
  const depotNom = getDepotNom(depotId);
  store.produits.push(prod);
  if (stockInit > 0) {
    const resInit = definirStockDepot(prod, stockInit, depotId);
    if (suiviLots) {
      ajouterLotStock(
        prod.id,
        depotId,
        String(b.numero_lot),
        String(b.date_expiration),
        stockInit
      );
    }
    enregistrerMouvementStock({
      produit_id: prod.id,
      depot_id: depotId,
      depot_nom: depotNom,
      type_mouvement: 'STOCK_INITIAL',
      stock_avant: resInit.avant,
      stock_apres: resInit.apres,
      cout_unitaire: prixAchat,
      pmp_apres: prixAchat,
      document_numero: 'CREATION',
      tiers_nom: depotNom,
      motif: 'Création fiche produit',
      utilisateur: req.adminUser!.nom_complet,
    });
  }
  res.status(201).json({
    ...prod,
    stocks_par_depot: getStocksParDepotProduit(prod.id),
  });
});

bureauRouter.post(
  '/produits/importer',
  checkPage('produits'),
  (req: AdminReq, res) => {
    if (forbidReadOnly(req, res)) return;
    const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    const mode =
      req.body?.mode === 'mettre_a_jour' ? 'mettre_a_jour' : 'ignorer_doublons';
    const importDepotId = resolveDepotId(req.body?.depot_id);
    const importDepotNom = getDepotNom(importDepotId);

    if (rows.length === 0) {
      res
        .status(400)
        .json({ detail: 'Aucune ligne à importer dans le fichier.' });
      return;
    }
    if (rows.length > 5000) {
      res
        .status(400)
        .json({ detail: 'Import limité à 5 000 lignes par opération.' });
      return;
    }

    let created = 0;
    let updated = 0;
    let skipped = 0;
    const errors: { ligne: number; message: string }[] = [];

    for (let idx = 0; idx < rows.length; idx++) {
      const r = rows[idx] || {};
      const ligneNum = Number(r._ligne || idx + 2);
      const designation = String(r.designation || '').trim();
      if (!designation) {
        errors.push({
          ligne: ligneNum,
          message: 'Désignation manquante (ligne ignorée).',
        });
        skipped++;
        continue;
      }

      const rawCode = String(r.code || '').trim();
      const rawBarcode = String(r.barcode || '').trim() || null;

      const existing = store.produits.find(
        (p) =>
          p.supprime === 0 &&
          ((rawCode && p.code.toLowerCase() === rawCode.toLowerCase()) ||
            (rawBarcode &&
              p.barcode &&
              p.barcode.toLowerCase() === rawBarcode.toLowerCase()))
      );

      const toNum = (v: unknown, fallback: number): number => {
        if (v === undefined || v === null || String(v).trim() === '') {
          return fallback;
        }
        const n = Number(String(v).replace(/\s+/g, '').replace(',', '.'));
        return Number.isFinite(n) ? n : fallback;
      };

      if (existing) {
        if (mode === 'ignorer_doublons') {
          skipped++;
          errors.push({
            ligne: ligneNum,
            message: `Doublon ignoré (${existing.code} — ${existing.designation}).`,
          });
          continue;
        }

        existing.designation = designation;
        if (rawBarcode !== null) existing.barcode = rawBarcode;
        if (r.marque !== undefined && String(r.marque).trim() !== '') {
          existing.marque = String(r.marque).trim();
        }
        if (r.fournisseur !== undefined && String(r.fournisseur).trim() !== '') {
          existing.fournisseur = String(r.fournisseur).trim();
        }
        if (r.unite !== undefined && String(r.unite).trim() !== '') {
          existing.unite = String(r.unite).trim();
        }
        if (r.facteur_conversion !== undefined && String(r.facteur_conversion).trim() !== '') {
          existing.facteur_conversion = Math.max(
            1,
            toNum(r.facteur_conversion, existing.facteur_conversion)
          );
        }
        if (r.prix_achat !== undefined && String(r.prix_achat).trim() !== '') {
          existing.prix_achat = Math.max(0, toNum(r.prix_achat, existing.prix_achat));
        }
        if (r.prix_super_gros !== undefined && String(r.prix_super_gros).trim() !== '') {
          existing.prix_super_gros = Math.max(
            0,
            toNum(r.prix_super_gros, existing.prix_super_gros)
          );
        }
        if (r.prix_gros !== undefined && String(r.prix_gros).trim() !== '') {
          existing.prix_gros = Math.max(0, toNum(r.prix_gros, existing.prix_gros));
        }
        if (r.prix_detail !== undefined && String(r.prix_detail).trim() !== '') {
          existing.prix_detail = Math.max(0, toNum(r.prix_detail, existing.prix_detail));
          existing.prix_vente = existing.prix_detail;
        }
        if (r.prix_special !== undefined && String(r.prix_special).trim() !== '') {
          existing.prix_special = Math.max(
            0,
            toNum(r.prix_special, existing.prix_special)
          );
        }
        if (r.tva !== undefined && String(r.tva).trim() !== '') {
          existing.tva = Math.max(0, toNum(r.tva, existing.tva));
        }
        if (r.stock_min !== undefined && String(r.stock_min).trim() !== '') {
          existing.stock_min = Math.max(0, toNum(r.stock_min, existing.stock_min));
        }
        if (r.stock_actuel !== undefined && String(r.stock_actuel).trim() !== '') {
          const nextStock = Math.max(0, toNum(r.stock_actuel, existing.stock_actuel));
          const resMaj = definirStockDepot(existing, nextStock, importDepotId);
          if (resMaj.avant !== resMaj.apres) {
            enregistrerMouvementStock({
              produit_id: existing.id,
              depot_id: importDepotId,
              depot_nom: importDepotNom,
              type_mouvement: 'AJUSTEMENT',
              stock_avant: resMaj.avant,
              stock_apres: resMaj.apres,
              cout_unitaire: existing.prix_moyen_pondere || existing.prix_achat,
              pmp_apres: existing.prix_moyen_pondere,
              document_numero: 'IMPORT',
              motif: 'Mise à jour import Excel/CSV',
              utilisateur: req.adminUser!.nom_complet,
            });
          }
        }
        existing.actif = 1;
        updated++;
        continue;
      }

      const code =
        rawCode ||
        prochainNumero('PRD-'
        );
      const prixAchat = Math.max(0, toNum(r.prix_achat, 0));
      const prixDetailInput = Math.max(0, toNum(r.prix_detail, 0));
      const prixVente =
        prixDetailInput > 0
          ? prixDetailInput
          : Number((prixAchat * 1.35).toFixed(2));
      const stockInit = Math.max(0, toNum(r.stock_actuel, 0));

      const prod = {
        id: store.nextId('produits'),
        code,
        barcode: rawBarcode,
        designation,
        marque: String(r.marque || '').trim() || null,
        fournisseur: String(r.fournisseur || '').trim() || null,
        unite: String(r.unite || '').trim() || 'Pcs',
        facteur_conversion: Math.max(1, toNum(r.facteur_conversion, 1)),
        prix_achat: prixAchat,
        prix_moyen_pondere: prixAchat,
        cout_total_stock: Number((stockInit * prixAchat).toFixed(2)),
        prix_super_gros: Math.max(0, toNum(r.prix_super_gros, prixVente)),
        prix_gros: Math.max(0, toNum(r.prix_gros, prixVente)),
        prix_detail: prixDetailInput || prixVente,
        prix_special: Math.max(0, toNum(r.prix_special, prixVente)),
        prix_vente: prixVente,
        tva: Math.max(0, toNum(r.tva, 19)),
        stock_actuel: stockInit,
        stock_min: Math.max(0, toNum(r.stock_min, 0)),
        stock_retours_pieces: 0,
        actif: 1,
        supprime: 0,
      };
      store.produits.push(prod);
      if (stockInit > 0) {
        const resInit = definirStockDepot(prod, stockInit, importDepotId);
        enregistrerMouvementStock({
          produit_id: prod.id,
          depot_id: importDepotId,
          depot_nom: importDepotNom,
          type_mouvement: 'STOCK_INITIAL',
          stock_avant: resInit.avant,
          stock_apres: resInit.apres,
          cout_unitaire: prixAchat,
          pmp_apres: prixAchat,
          document_numero: 'IMPORT',
          tiers_nom: prod.fournisseur || importDepotNom,
          motif: 'Importation catalogue produits',
          utilisateur: req.adminUser!.nom_complet,
        });
      }
      created++;
    }

    ajouterAudit({
      action: 'IMPORT_PRODUITS',
      utilisateur: req.adminUser!.nom_complet,
      cible_type: 'produits',
      details: `Import Excel/CSV (${mode}) : ${created} créé(s), ${updated} mis à jour, ${skipped} ignoré(s)`,
    });

    res.json({
      ok: true,
      created,
      updated,
      skipped,
      total_rows: rows.length,
      errors: errors.slice(0, 50),
    });
  }
);

bureauRouter.put('/produits/:id', checkPage('produits'), (req: AdminReq, res) => {
  if (forbidReadOnly(req, res)) return;
  const id = Number(req.params.id);
  const prod = store.produits.find((p) => p.id === id && p.supprime === 0);
  if (!prod) {
    res.status(404).json({ detail: 'Produit introuvable.' });
    return;
  }
  const b = req.body || {};
  if (b.designation !== undefined) prod.designation = String(b.designation).trim();
  if (b.marque !== undefined) prod.marque = b.marque || null;
  if (b.fournisseur !== undefined) prod.fournisseur = b.fournisseur || null;
  if (b.barcode !== undefined) prod.barcode = b.barcode || null;
  if (b.unite !== undefined) prod.unite = String(b.unite || 'Pcs');
  if (b.facteur_conversion !== undefined)
    prod.facteur_conversion = Math.max(1, Number(b.facteur_conversion || 1));
  if (b.prix_achat !== undefined) prod.prix_achat = Number(b.prix_achat || 0);
  if (b.prix_super_gros !== undefined)
    prod.prix_super_gros = Number(b.prix_super_gros || 0);
  if (b.prix_gros !== undefined) prod.prix_gros = Number(b.prix_gros || 0);
  if (b.prix_detail !== undefined) prod.prix_detail = Number(b.prix_detail || 0);
  if (b.prix_special !== undefined)
    prod.prix_special = Number(b.prix_special || 0);
  if (b.prix_vente !== undefined) prod.prix_vente = Number(b.prix_vente || 0);
  if (prod.prix_detail > 0) prod.prix_vente = prod.prix_detail;
  if (b.tva !== undefined) prod.tva = Number(b.tva || 0);
  if (b.stock_min !== undefined) prod.stock_min = Number(b.stock_min || 0);
  if (b.actif !== undefined) prod.actif = b.actif ? 1 : 0;
  if (b.suivi_lots !== undefined) {
    const activer = b.suivi_lots === true || Number(b.suivi_lots) === 1 ? 1 : 0;
    if (
      !activer &&
      (prod.stock_actuel > 0 ||
        store.lots_stock.some((lot) => lot.produit_id === id && lot.quantite > 0))
    ) {
      res.status(409).json({
        detail: 'Impossible de désactiver le suivi tant qu’il reste du stock en dépôt ou par lot.',
      });
      return;
    }
    prod.suivi_lots = activer;
  }

  res.json(prod);
});

bureauRouter.get(
  '/produits/:id/lots',
  checkPage('produits'),
  (req, res) => {
    const prod = store.produits.find((p) => p.id === Number(req.params.id));
    if (!prod) {
      res.status(404).json({ detail: 'Produit introuvable.' });
      return;
    }
    const stocks = getStocksParDepotProduit(prod.id).map((depot) => {
      const lots = store.lots_stock.filter(
        (lot) => lot.produit_id === prod.id && lot.depot_id === depot.depot_id
      );
      const affectee = Number(
        lots.reduce((total, lot) => total + lot.quantite, 0).toFixed(4)
      );
      return {
        ...depot,
        quantite_affectee: affectee,
        quantite_a_affecter: Number(Math.max(0, depot.quantite - affectee).toFixed(4)),
      };
    });
    res.json({
      suivi_lots: Boolean(prod.suivi_lots),
      lots: store.lots_stock
        .filter((lot) => lot.produit_id === prod.id)
        .sort((a, b) => (a.date_expiration || '').localeCompare(b.date_expiration || '')),
      stocks,
    });
  }
);

bureauRouter.post(
  '/produits/:id/lots',
  checkPage('produits'),
  (req: AdminReq, res) => {
    if (!peut(req.adminUser?.role, 'ajuster_stock')) {
      res.status(403).json({ detail: 'Votre rôle ne permet pas d’affecter des lots.' });
      return;
    }
    const prod = store.produits.find((p) => p.id === Number(req.params.id));
    if (!prod) {
      res.status(404).json({ detail: 'Produit introuvable.' });
      return;
    }
    if (!prod.suivi_lots) {
      res.status(400).json({ detail: 'Activez d’abord le suivi par lots pour ce produit.' });
      return;
    }
    const depotId = resolveDepotId(req.body?.depot_id);
    const numeroLot = String(req.body?.numero_lot || '').trim();
    const dateExpiration = String(req.body?.date_expiration || '');
    const quantite = Number(req.body?.quantite);
    if (!numeroLot || !dateLotValide(dateExpiration) || !Number.isFinite(quantite) || quantite <= 0) {
      res.status(400).json({ detail: 'Numéro de lot, date d’expiration ou quantité invalide.' });
      return;
    }
    const nonAffectee = Number(
      Math.max(0, stockDe(prod.id, depotId) - quantiteLotsAffectee(prod.id, depotId)).toFixed(4)
    );
    if (quantite > nonAffectee + 1e-6) {
      res.status(409).json({
        detail: `La quantité à affecter dépasse le stock sans lot (${nonAffectee}).`,
      });
      return;
    }
    const lot = ajouterLotStock(
      prod.id,
      depotId,
      numeroLot,
      dateExpiration,
      quantite
    );
    ajouterAudit({
      action: 'AFFECTATION_LOT_STOCK',
      utilisateur: req.adminUser!.nom_complet,
      cible_type: 'produit',
      cible_id: prod.id,
      details: `${prod.code} · lot ${numeroLot} · ${quantite} · expiration ${dateExpiration} · dépôt ${depotId}`,
    });
    res.status(201).json(lot);
  }
);

bureauRouter.post(
  '/produits/:id/ajuster-stock',
  checkPage('mouvements_stock'),
  (req: AdminReq, res) => {
    if (!peut(req.adminUser?.role, 'ajuster_stock')) {
      res
        .status(403)
        .json({ detail: 'Votre rôle ne permet pas d’ajuster le stock.' });
      return;
    }
    const prod = store.produits.find((p) => p.id === Number(req.params.id));
    if (!prod) {
      res.status(404).json({ detail: 'Produit introuvable.' });
      return;
    }
    const nouveauStock = Number(req.body?.nouveau_stock);
    if (Number.isNaN(nouveauStock) || nouveauStock < 0) {
      res.status(400).json({ detail: 'Stock cible invalide.' });
      return;
    }
    const depotId = resolveDepotId(req.body?.depot_id);
    const depotNom = getDepotNom(depotId);
    const { avant, apres } = definirStockDepot(prod, nouveauStock, depotId);
    enregistrerMouvementStock({
      produit_id: prod.id,
      depot_id: depotId,
      depot_nom: depotNom,
      type_mouvement: 'AJUSTEMENT',
      stock_avant: avant,
      stock_apres: apres,
      cout_unitaire: prod.prix_moyen_pondere || prod.prix_achat,
      pmp_apres: prod.prix_moyen_pondere,
      motif: String(req.body?.motif || 'Ajustement manuel inventaire'),
      utilisateur: req.adminUser!.nom_complet,
    });
    res.json({
      ...prod,
      depot_id: depotId,
      depot_nom: depotNom,
      stocks_par_depot: getStocksParDepotProduit(prod.id),
    });
  }
);

bureauRouter.delete(
  '/produits/:id',
  checkPage('produits'),
  (req: AdminReq, res) => {
    if (!peut(req.adminUser?.role, 'supprimer_definitivement')) {
      res.status(403).json({ detail: 'Permission insuffisante.' });
      return;
    }
    const prod = store.produits.find((p) => p.id === Number(req.params.id));
    if (!prod) {
      res.status(404).json({ detail: 'Produit introuvable.' });
      return;
    }
    prod.actif = 0;
    res.json({ ok: true });
  }
);

// Prix speciaux client
bureauRouter.get('/prix-speciaux', checkPage('grille_prix'), (_req, res) => {
  res.json(
    store.prix_speciaux_clients.map((ps) => {
      const c = store.clients.find((x) => x.id === ps.client_id);
      const p = store.produits.find((x) => x.id === ps.produit_id);
      return {
        ...ps,
        client_nom: c?.nom || '',
        client_code: c?.code || '',
        produit_designation: p?.designation || '',
        prix_standard: p ? p.prix_vente || p.prix_detail : 0,
      };
    })
  );
});

bureauRouter.post('/prix-speciaux', checkPage('grille_prix'), (req: AdminReq, res) => {
  if (forbidReadOnly(req, res)) return;
  const { client_id, produit_id, prix_special, date_debut, date_fin } =
    req.body || {};
  const cid = Number(client_id);
  const pid = Number(produit_id);
  const prix = Number(prix_special);
  if (!cid || !pid || prix <= 0) {
    res
      .status(400)
      .json({ detail: 'Client, produit et prix spécial > 0 requis.' });
    return;
  }
  const existing = store.prix_speciaux_clients.find(
    (x) => x.client_id === cid && x.produit_id === pid
  );
  const nowTs = new Date().toISOString().replace('T', ' ').slice(0, 19);
  if (existing) {
    existing.prix_special = prix;
    existing.date_debut = date_debut || null;
    existing.date_fin = date_fin || null;
    existing.actif = 1;
    existing.date_modification = nowTs;
    res.json(existing);
    return;
  }
  const item = {
    id: store.nextId('prix_speciaux_clients'),
    client_id: cid,
    produit_id: pid,
    prix_special: prix,
    date_debut: date_debut || null,
    date_fin: date_fin || null,
    actif: 1,
    date_modification: nowTs,
  };
  store.prix_speciaux_clients.push(item);
  res.status(201).json(item);
});

bureauRouter.delete(
  '/prix-speciaux/:id',
  checkPage('grille_prix'),
  (req: AdminReq, res) => {
    if (forbidReadOnly(req, res)) return;
    const idx = store.prix_speciaux_clients.findIndex(
      (x) => x.id === Number(req.params.id)
    );
    if (idx === -1) {
      res.status(404).json({ detail: 'Tarif spécial introuvable.' });
      return;
    }
    store.prix_speciaux_clients.splice(idx, 1);
    res.json({ ok: true });
  }
);

bureauRouter.get('/prix-paliers', checkPage('grille_prix'), (_req, res) => {
  res.json(
    store.prix_paliers.map((pal) => {
      const p = store.produits.find((x) => x.id === pal.produit_id);
      return {
        ...pal,
        produit_designation: p?.designation || '',
        produit_code: p?.code || '',
      };
    })
  );
});

bureauRouter.post('/prix-paliers', checkPage('grille_prix'), (req: AdminReq, res) => {
  if (forbidReadOnly(req, res)) return;
  const { produit_id, niveau, qte_min, prix } = req.body || {};
  const pid = Number(produit_id);
  const qte = Number(qte_min);
  const prx = Number(prix);
  if (!pid || qte <= 0 || prx <= 0) {
    res.status(400).json({ detail: 'Paramètres palier invalides.' });
    return;
  }
  const item = {
    id: store.nextId('prix_paliers'),
    produit_id: pid,
    niveau: niveau || 'detail',
    qte_min: qte,
    prix: prx,
    actif: 1,
  };
  store.prix_paliers.push(item);
  res.status(201).json(item);
});

// ── Clients & Fournisseurs (modules/tierspage.py) ──
bureauRouter.get('/clients', checkPage('clients'), (_req, res) => {
  res.json(
    store.clients.map(({ password_hash: _ph, ...rest }) => rest)
  );
});

bureauRouter.post('/clients', checkPage('clients'), (req: AdminReq, res) => {
  if (forbidReadOnly(req, res)) return;
  const b = req.body || {};
  const nom = String(b.nom || '').trim();
  if (!nom) {
    res.status(400).json({ detail: 'Le nom du client est obligatoire.' });
    return;
  }
  const code =
    String(b.code || '').trim() ||
    prochainNumero('CLT-'
    );
  const rawPassword = b.password ? String(b.password).trim() : '';
  if (rawPassword && rawPassword.length < 8) {
    res.status(400).json({
      detail: 'Le mot de passe du portail client doit contenir au moins 8 caractères.',
    });
    return;
  }
  const client = {
    id: store.nextId('clients'),
    code,
    nom,
    adresse: String(b.adresse || ''),
    tel: String(b.tel || ''),
    email: String(b.email || ''),
    ville: String(b.ville || ''),
    nif: String(b.nif || '').trim(),
    nis: String(b.nis || '').trim(),
    rc: String(b.rc || b.nrc || '').trim(),
    nrc: String(b.nrc || b.rc || '').trim(),
    ai: String(b.ai || '').trim(),
    solde: Number(b.solde || 0),
    niveau_prix: b.niveau_prix || 'detail',
    portail_actif: b.portail_actif ? 1 : 0,
    password_hash: rawPassword ? hashPassword(rawPassword) : null,
    latitude: b.latitude ?? null,
    longitude: b.longitude ?? null,
    vendeur_id: b.vendeur_id ? Number(b.vendeur_id) : null,
    plafond_credit: Math.max(0, Number(b.plafond_credit || 0)),
    bloquer_si_depasse: b.bloquer_si_depasse ? 1 : 0,
  };
  store.clients.push(client);
  const { password_hash: _ph, ...safe } = client;
  res.status(201).json(safe);
});

bureauRouter.get('/fournisseurs', checkPage('fournisseurs'), (_req, res) => {
  res.json(store.fournisseurs);
});

bureauRouter.post('/fournisseurs', checkPage('fournisseurs'), (req: AdminReq, res) => {
  if (forbidReadOnly(req, res)) return;
  const b = req.body || {};
  const nom = String(b.nom || '').trim();
  if (!nom) {
    res.status(400).json({ detail: 'Le nom du fournisseur est obligatoire.' });
    return;
  }
  const delaiJours =
    b.delai_approvisionnement_jours === undefined
      ? 7
      : lireDelaiApprovisionnement(b.delai_approvisionnement_jours);
  if (delaiJours === null) {
    res.status(400).json({ detail: 'Le délai fournisseur doit être un nombre entier entre 0 et 3650 jours.' });
    return;
  }
  const code =
    String(b.code || '').trim() ||
    prochainNumero('FRN-'
    );
  const f = {
    id: store.nextId('fournisseurs'),
    code,
    nom,
    adresse: String(b.adresse || ''),
    tel: String(b.tel || ''),
    email: String(b.email || ''),
    ville: String(b.ville || ''),
    nif: String(b.nif || ''),
    delai_approvisionnement_jours: delaiJours,
    solde: Number(b.solde || 0),
  };
  store.fournisseurs.push(f);
  res.status(201).json(f);
});

bureauRouter.put('/clients/:id', checkPage('clients'), (req: AdminReq, res) => {
  if (forbidReadOnly(req, res)) return;
  const client = store.clients.find((c) => c.id === Number(req.params.id));
  if (!client) {
    res.status(404).json({ detail: 'Client introuvable.' });
    return;
  }
  const b = req.body || {};
  if (b.nom !== undefined) client.nom = String(b.nom).trim();
  if (b.tel !== undefined || b.telephone !== undefined)
    client.tel = String(b.tel ?? b.telephone ?? '');
  if (b.adresse !== undefined) client.adresse = String(b.adresse || '');
  if (b.email !== undefined) client.email = String(b.email || '');
  if (b.ville !== undefined) client.ville = String(b.ville || '');
  if (b.nif !== undefined) client.nif = String(b.nif || '').trim();
  if (b.nis !== undefined) client.nis = String(b.nis || '').trim();
  if (b.rc !== undefined || b.nrc !== undefined) {
    const rc = String(b.rc ?? b.nrc ?? '').trim();
    client.rc = rc;
    client.nrc = rc;
  }
  if (b.ai !== undefined) client.ai = String(b.ai || '').trim();
  if (b.niveau_prix !== undefined) client.niveau_prix = b.niveau_prix;
  if (b.portail_actif !== undefined)
    client.portail_actif = b.portail_actif ? 1 : 0;
  if (b.plafond_credit !== undefined) {
    client.plafond_credit = Math.max(0, Number(b.plafond_credit || 0));
  }
  if (b.bloquer_si_depasse !== undefined) {
    client.bloquer_si_depasse = Number(b.bloquer_si_depasse) ? 1 : 0;
  }
  if (b.password && String(b.password).trim()) {
    const pwd = String(b.password).trim();
    if (pwd.length < 8) {
      res.status(400).json({
        detail: 'Le mot de passe du portail client doit contenir au moins 8 caractères.',
      });
      return;
    }
    client.password_hash = hashPassword(pwd);
  }
  const { password_hash: _ph, ...safe } = client;
  res.json(safe);
});

bureauRouter.put('/fournisseurs/:id', checkPage('fournisseurs'), (req: AdminReq, res) => {
  if (forbidReadOnly(req, res)) return;
  const fourn = store.fournisseurs.find((f) => f.id === Number(req.params.id));
  if (!fourn) {
    res.status(404).json({ detail: 'Fournisseur introuvable.' });
    return;
  }
  const b = req.body || {};
  if (b.nom !== undefined) fourn.nom = String(b.nom).trim();
  if (b.tel !== undefined) fourn.tel = String(b.tel || '');
  if (b.adresse !== undefined) fourn.adresse = String(b.adresse || '');
  if (b.email !== undefined) fourn.email = String(b.email || '');
  if (b.ville !== undefined) fourn.ville = String(b.ville || '');
  if (b.nif !== undefined) fourn.nif = String(b.nif || '');
  if (b.delai_approvisionnement_jours !== undefined) {
    const delaiJours = lireDelaiApprovisionnement(b.delai_approvisionnement_jours);
    if (delaiJours === null) {
      res.status(400).json({ detail: 'Le délai fournisseur doit être un nombre entier entre 0 et 3650 jours.' });
      return;
    }
    fourn.delai_approvisionnement_jours = delaiJours;
  }
  res.json(fourn);
});

bureauRouter.get('/situations/:type/:id', checkPage('situations'), (req, res) => {
  const kind = String(req.params.type);
  const id = Number(req.params.id);
  const mvts: {
    date: string;
    ordre: number;
    id: number;
    type: string;
    numero: string;
    libelle: string;
    debit: number;
    credit: number;
    solde: number;
  }[] = [];

  if (kind === 'client') {
    const client = store.clients.find((c) => c.id === id);
    if (!client) {
      res.status(404).json({ detail: 'Client introuvable.' });
      return;
    }
    for (const b of store.bons_vente) {
      if (b.client_id === id && !b.prospect_id && b.statut !== 'Annulé') {
        mvts.push({
          date: b.date_bon,
          ordre: 0,
          id: b.id,
          type: 'bon',
          numero: b.numero,
          libelle: 'Bon de vente',
          debit: b.total,
          credit: 0,
          solde: 0,
        });
      }
    }
    for (const v of store.versements_clients) {
      if (v.client_id === id) {
        mvts.push({
          date: v.date_vers,
          ordre: 1,
          id: v.id,
          type: 'versement',
          numero: v.numero,
          libelle: `Règlement (${v.mode})`,
          debit: 0,
          credit: v.montant,
          solde: 0,
        });
      }
    }
    mvts.sort((a, b) => a.date.localeCompare(b.date) || a.ordre - b.ordre || a.id - b.id);
    const net = mvts.reduce((acc, m) => acc + m.debit - m.credit, 0);
    let courant = Number((client.solde - net).toFixed(2));
    const report = courant;
    for (const m of mvts) {
      courant = Number((courant + m.debit - m.credit).toFixed(2));
      m.solde = courant;
    }
    res.json({
      tiers_nom: client.nom,
      tiers_code: client.code,
      solde_report: report,
      total_debit: Number(mvts.reduce((a, m) => a + m.debit, 0).toFixed(2)),
      total_credit: Number(mvts.reduce((a, m) => a + m.credit, 0).toFixed(2)),
      solde_final: client.solde,
      lignes: mvts,
    });
    return;
  }

  const fourn = store.fournisseurs.find((f) => f.id === id);
  if (!fourn) {
    res.status(404).json({ detail: 'Fournisseur introuvable.' });
    return;
  }
  for (const ba of store.bons_achat) {
    if (ba.fournisseur_id === id && ba.statut !== 'Annulé') {
      mvts.push({
        date: ba.date_bon,
        ordre: 0,
        id: ba.id,
        type: 'achat',
        numero: ba.numero,
        libelle: "Bon d'achat",
        debit: ba.total,
        credit: 0,
        solde: 0,
      });
    }
  }
  for (const vf of store.versements_fournisseurs) {
    if (vf.fournisseur_id === id) {
      mvts.push({
        date: vf.date_vers,
        ordre: 1,
        id: vf.id,
        type: 'versement',
        numero: vf.numero,
        libelle: `Règlement (${vf.mode})`,
        debit: 0,
        credit: vf.montant,
        solde: 0,
      });
    }
  }
  mvts.sort((a, b) => a.date.localeCompare(b.date) || a.ordre - b.ordre || a.id - b.id);
  const net = mvts.reduce((acc, m) => acc + m.debit - m.credit, 0);
  let courant = Number((fourn.solde - net).toFixed(2));
  const report = courant;
  for (const m of mvts) {
    courant = Number((courant + m.debit - m.credit).toFixed(2));
    m.solde = courant;
  }
  res.json({
    tiers_nom: fourn.nom,
    tiers_code: fourn.code,
    solde_report: report,
    total_debit: Number(mvts.reduce((a, m) => a + m.debit, 0).toFixed(2)),
    total_credit: Number(mvts.reduce((a, m) => a + m.credit, 0).toFixed(2)),
    solde_final: fourn.solde,
    lignes: mvts,
  });
});

// ── Bons de Vente & Vente Comptoir (modules/bonventepage.py) ──
bureauRouter.get('/bons-vente', checkPage('bons_vente'), (_req, res) => {
  res.json(
    store.bons_vente
      .map((b) => {
        const client = store.clients.find((c) => c.id === b.client_id);
        const facture = store.factures.find(
          (f) =>
            f.bon_vente_id === b.id &&
            f.type_facture !== 'AVOIR' &&
            f.statut !== 'Annulée par avoir' &&
            f.statut !== 'Annulée'
        );
        let totalCartons = 0;
        let totalPieces = 0;
        const lignesEnrichies = (b.lignes || []).map((l) => {
          const p = store.produits.find((pr) => pr.id === l.produit_id);
          const fc = p && p.facteur_conversion > 0 ? p.facteur_conversion : 1;
          const qte = Number(l.quantite || 0);
          const pu = Number(l.prix_unitaire || 0);
          const lineRem = Number(l.remise || 0);
          const tvaTaux = Number(l.tva_taux ?? p?.tva ?? 0);
          const ht =
            l.total_ht !== undefined
              ? Number(l.total_ht)
              : Number(Math.max(0, qte * pu - lineRem).toFixed(2));
          const tva =
            l.total_tva !== undefined
              ? Number(l.total_tva)
              : Number(((ht * tvaTaux) / 100).toFixed(2));
          const ttc =
            l.total_ttc !== undefined
              ? Number(l.total_ttc)
              : Number(l.total ?? ht + tva);
          totalCartons += qte / fc;
          totalPieces += qte;
          return {
            ...l,
            code_produit: p?.code || '',
            barcode: p?.barcode || null,
            unite: p?.unite || 'Pcs',
            facteur_conversion: fc,
            colis: Number((qte / fc).toFixed(2)),
            tva_taux: tvaTaux,
            total_ht: ht,
            total_tva: tva,
            total_ttc: ttc,
          };
        });
        return {
          ...b,
          depot_nom: b.depot_nom || getDepotNom(b.depot_id),
          caisse_nom: b.caisse_nom || getCaisseNom(b.caisse_id),
          lignes: lignesEnrichies,
          client_nom: client?.nom || 'Client',
          client_code: client?.code || '',
          client_adresse: client?.adresse || '',
          client_ville: client?.ville || '',
          client_tel: client?.tel || '',
          client_email: client?.email || '',
          client_nif: client?.nif || '',
          client_nis: client?.nis || '',
          client_rc: client?.rc || client?.nrc || '',
          client_ai: client?.ai || '',
          client_solde: Number(client?.solde ?? 0),
          facture_numero: facture?.numero || null,
          total_cartons: Number(totalCartons.toFixed(2)),
          total_pieces: Number(totalPieces.toFixed(2)),
        };
      })
      .sort((a, b) => b.id - a.id)
  );
});

bureauRouter.post(
  '/bons-vente',
  checkPage('bons_vente'),
  (req: AdminReq, res) => {
    if (forbidReadOnly(req, res)) return;
    const b = req.body || {};
    const clientId = Number(b.client_id || 1);
    const client = store.clients.find((c) => c.id === clientId);
    if (!client) {
      res.status(404).json({ detail: 'Client introuvable.' });
      return;
    }
    const lignesIn = Array.isArray(b.lignes) ? b.lignes : [];
    if (lignesIn.length === 0) {
      res.status(400).json({ detail: 'Ajoutez au moins une ligne.' });
      return;
    }

    const today = String(b.date_bon || new Date().toISOString().slice(0, 10));
    const numero = prochainNumero(`BV-${today.replace(/-/g, '')}-`
    );

    const prepared: {
      prod: (typeof store.produits)[number];
      qte: number;
      pu: number;
      lineRemise: number;
      niveau_prix: any;
      tot: number;
      ht: number;
      tvaTaux: number;
      tva: number;
    }[] = [];
    let totalHT = 0;
    let totalTVA = 0;
    let brutTTC = 0;
    const controles: ControleLigne[] = [];

    for (const l of lignesIn) {
      const prod = store.produits.find((p) => p.id === Number(l.produit_id));
      if (!prod) {
        res
          .status(404)
          .json({ detail: `Produit #${l.produit_id} introuvable.` });
        return;
      }
      const qte = Number(l.quantite || 0);
      if (qte <= 0) {
        res.status(400).json({ detail: 'Quantité doit être > 0.' });
        return;
      }
      // Prix : tarif calculé par le serveur ; le prix envoyé est tracé s'il diverge.
      const ctrl = determinerPrixLigne({
        produitId: prod.id,
        clientId,
        quantite: qte,
        niveau: l.niveau_prix,
        prixEnvoye: l.prix_unitaire,
      });
      controles.push({ designation: prod.designation, r: ctrl });
      const pu = ctrl.prix;
      const lineRemise = Math.max(0, Number(l.remise || 0));
      const ht = Math.max(0, Number((qte * pu - lineRemise).toFixed(2)));
      const tvaTaux = Number(prod.tva || 0);
      const tva = Number(((ht * tvaTaux) / 100).toFixed(2));
      const tot = Number((ht + tva).toFixed(2));

      totalHT += ht;
      totalTVA += tva;
      brutTTC += tot;
      prepared.push({
        prod,
        qte,
        pu,
        lineRemise,
        niveau_prix: l.niveau_prix,
        tot,
        ht,
        tvaTaux,
        tva,
      });
    }

    const refusPrix = refusDePrix(controles);
    if (refusPrix) {
      tracerRefusPrix(controles, {
        utilisateur: req.adminUser!.nom_complet,
        cibleType: 'bon_vente',
        cibleId: null,
        reference: numero,
        client: client.nom,
      });
      res.status(409).json({ detail: refusPrix, code: 'PRIX_SOUS_MARGE' });
      return;
    }

    const depotId = resolveDepotId(b.depot_id);
    const depotNom = getDepotNom(depotId);
    const caisseId = resolveCaisseId(b.caisse_id);
    const caisseNom = getCaisseNom(caisseId);
    const sessionOuverte = getSessionOuverte(caisseId);

    // Stock : refus 409 avant toute écriture (quantités cumulées par produit dans le dépôt ciblé).
    if (
      refuserSiStockInsuffisant(
        res,
        prepared.map((i) => ({ produitId: i.prod.id, quantite: i.qte })),
        [],
        depotId
      )
    )
      return;
    const bonId = store.nextId('bons_vente');

    const brutHT = Number(totalHT.toFixed(2));
    const remiseType = (b.remise_type || 'aucune') as
      | 'aucune'
      | 'montant'
      | 'pourcentage';
    const remiseVal = Math.max(0, Number(b.remise_valeur || 0));
    const remiseMontant =
      remiseType === 'pourcentage'
        ? Number(((brutHT * Math.min(100, remiseVal)) / 100).toFixed(2))
        : remiseType === 'montant'
        ? Number(Math.min(brutHT, remiseVal).toFixed(2))
        : 0;
    const netHT = Math.max(0, Number((brutHT - remiseMontant).toFixed(2)));
    const ratio = brutHT > 0 ? netHT / brutHT : 1;
    const tvaTotal = Number((totalTVA * ratio).toFixed(2));
    const totalTTC = Math.max(0, Number((netHT + tvaTotal).toFixed(2)));

    const hasMontantRecu =
      b.montant_recu !== undefined &&
      b.montant_recu !== null &&
      b.montant_recu !== '';
    const montantRecuInput = hasMontantRecu
      ? Math.max(0, Number(b.montant_recu || 0))
      : undefined;
    const rawVerse =
      b.montant_verse !== undefined &&
      b.montant_verse !== null &&
      b.montant_verse !== ''
        ? Math.max(0, Number(b.montant_verse || 0))
        : montantRecuInput || 0;
    const montantVerse = Number(Math.min(totalTTC, rawVerse).toFixed(2));
    const reste = Number((totalTTC - montantVerse).toFixed(2));
    const modeReglement = String(b.mode_reglement || 'Espèces');
    const droitTimbre = calculerDroitTimbrePaiement(
      montantVerse,
      modeReglement,
      today,
      store.baremes_droit_timbre
    );
    const montantEncaisseAttendu = Number((montantVerse + droitTimbre).toFixed(2));
    if (
      hasMontantRecu &&
      droitTimbre > 0 &&
      (montantRecuInput ?? 0) + 0.005 < montantEncaisseAttendu
    ) {
      res.status(400).json({
        detail: `Le montant reçu doit couvrir le règlement et le droit de timbre (${montantEncaisseAttendu.toFixed(2)} DA).`,
        droit_timbre: droitTimbre,
        montant_a_encaisser: montantEncaisseAttendu,
      });
      return;
    }
    const montantRecuRaw =
      montantRecuInput ?? montantEncaisseAttendu;
    const montantDu = droitTimbre > 0 ? montantEncaisseAttendu : totalTTC;
    const renduMonnaie = hasMontantRecu
      ? Math.max(0, Number((montantRecuRaw - montantDu).toFixed(2)))
      : 0;

    const creditCheck = verifierPlafondCredit(client, reste, {
      forcerAdmin: Boolean(b.forcer_plafond),
      role: req.adminUser?.role,
    });
    if (creditCheck.bloquant) {
      res.status(409).json({
        detail: creditCheck.avertissement,
        code: 'PLAFOND_CREDIT_DEPASSE',
        credit_info: creditCheck,
      });
      return;
    }

    const lignes = prepared.map((item) => {
      const dec = decrementerStock(item.prod, item.qte, depotId);
      enregistrerMouvementStock({
        produit_id: item.prod.id,
        depot_id: depotId,
        depot_nom: depotNom,
        type_mouvement: 'VENTE',
        stock_avant: dec.avant,
        stock_apres: dec.apres,
        cout_unitaire: item.prod.prix_moyen_pondere || item.prod.prix_achat,
        pmp_apres: item.prod.prix_moyen_pondere,
        document_type: 'bon_vente',
        document_id: bonId,
        document_numero: numero,
        tiers_nom: client.nom,
        date_document: today,
        lots: dec.lots,
        utilisateur: req.adminUser!.nom_complet,
      });

      return {
        id: store.nextId('lignes_vente'),
        bon_id: bonId,
        produit_id: item.prod.id,
        designation: item.prod.designation,
        quantite: item.qte,
        prix_unitaire: item.pu,
        remise: item.lineRemise,
        niveau_prix: item.niveau_prix,
        total: item.tot,
        total_ht: item.ht,
        tva_taux: item.tvaTaux,
        total_tva: item.tva,
        total_ttc: item.tot,
      };
    });

    if (client.code !== 'CLT-COMPTOIR') {
      client.solde = Number((client.solde + reste).toFixed(2));
    }

    if (montantVerse > 0) {
      store.versements_clients.push({
        id: store.nextId('versements_clients'),
        numero: prochainNumero(`VC-${today.replace(/-/g, '')}-`
        ),
        date_vers: today,
        client_id: client.id,
        caisse_id: caisseId,
        caisse_nom: caisseNom,
        montant: montantVerse,
        droit_timbre: droitTimbre,
        mode: modeReglement,
        reference: numero,
      });
      enregistrerMouvementCaisse({
        caisse_id: caisseId,
        sens: 'ENTREE',
        type_operation: b.pos_comptoir ? 'VENTE_POS' : 'VENTE_ENCAISSEMENT',
        montant: montantVerse + droitTimbre,
        droit_timbre: droitTimbre,
        mode: modeReglement,
        document_type: 'bon_vente',
        document_id: bonId,
        document_numero: numero,
        tiers_nom: client.nom,
        motif: `Règlement vente ${numero}`,
        utilisateur: req.adminUser!.nom_complet,
      });
    }

    const bon = {
      id: bonId,
      numero,
      date_bon: today,
      client_id: client.id,
      depot_id: depotId,
      depot_nom: depotNom,
      caisse_id: caisseId,
      caisse_nom: caisseNom,
      session_caisse_id: sessionOuverte?.id ?? null,
      total: Number(totalTTC.toFixed(2)),
      total_ht: netHT,
      tva_total: tvaTotal,
      total_ttc: Number(totalTTC.toFixed(2)),
      remise_type: remiseType,
      remise_valeur: remiseVal,
      remise_montant: remiseMontant,
      remise_motif: b.remise_motif || null,
      montant_verse: montantVerse,
      droit_timbre: droitTimbre,
      montant_recu: Number(montantRecuRaw.toFixed(2)),
      rendu_monnaie: renduMonnaie,
      mode_reglement: modeReglement,
      caissier_nom: req.adminUser?.nom_complet || null,
      reste_payer: reste,
      statut: 'Validé',
      date_echeance: b.date_echeance ? String(b.date_echeance) : null,
      observations: b.observations || null,
      lignes,
    };
    store.bons_vente.push(bon);

    tracerControlesPrix(controles, {
      utilisateur: req.adminUser!.nom_complet,
      cibleType: 'bon_vente',
      cibleId: bon.id,
      reference: bon.numero,
      client: client.nom,
    });

    if (b.pos_comptoir) {
      ajouterAudit({
        action: 'VENTE_COMPTOIR_POS',
        utilisateur: req.adminUser!.nom_complet,
        cible_type: 'bon_vente',
        cible_id: bon.id,
        details: `${bon.numero} · ${client.nom} · Total ${bon.total} DA · Reçu ${bon.montant_recu} DA · Rendu ${bon.rendu_monnaie} DA (${modeReglement})`,
      });
    }

    if (creditCheck.force_applique) {
      ajouterAudit({
        action: 'FORCAGE_PLAFOND_CREDIT',
        utilisateur: req.adminUser!.nom_complet,
        cible_type: 'bon_vente',
        cible_id: bon.id,
        details: `${bon.numero} · ${creditCheck.avertissement}`,
      });
    }

    res.status(201).json({
      ...bon,
      credit_warning: creditCheck.avertissement,
      credit_info: creditCheck,
    });
  }
);

bureauRouter.post(
  '/bons-vente/:id/annuler',
  checkPage('bons_vente'),
  (req: AdminReq, res) => {
    if (!peut(req.adminUser?.role, 'annuler_bon')) {
      res.status(403).json({ detail: 'Permission insuffisante.' });
      return;
    }
    const bon = store.bons_vente.find((b) => b.id === Number(req.params.id));
    if (!bon) {
      res.status(404).json({ detail: 'Bon introuvable.' });
      return;
    }
    if (bon.statut === 'Annulé') {
      res.status(400).json({ detail: 'Bon déjà annulé.' });
      return;
    }
    if (bon.vendeur_id) {
      const autresRecettes = store.bons_vente
        .filter(
          (item) =>
            item.vendeur_id === bon.vendeur_id &&
            item.id !== bon.id &&
            item.statut !== 'Annulé'
        )
        .reduce(
          (total, item) => total + item.montant_verse + (item.droit_timbre || 0),
          0
        );
      const remisesActives = store.versements_vendeurs
        .filter(
          (item) =>
            item.vendeur_id === bon.vendeur_id &&
            item.statut !== 'Rejeté' &&
            item.statut !== 'Annulé'
        )
        .reduce((total, item) => total + item.montant, 0);
      if (remisesActives > autresRecettes + 0.005) {
        res.status(409).json({
          detail: 'La recette de ce bon est déjà incluse dans une remise en attente ou validée; traitez d’abord cette remise.',
        });
        return;
      }
    }
    bon.statut = 'Annulé';
    const client = store.clients.find((c) => c.id === bon.client_id);
    if (client && client.code !== 'CLT-COMPTOIR') {
      client.solde = Math.max(
        0,
        Number((client.solde - bon.reste_payer).toFixed(2))
      );
    }
    const targetDepotId = resolveDepotId(bon.depot_id);
    const targetDepotNom = bon.depot_nom || getDepotNom(targetDepotId);
    for (const l of bon.lignes) {
      const prod = store.produits.find((p) => p.id === l.produit_id);
      if (prod) {
        if (bon.vendeur_id) {
          let stockCamion = store.stock_camion_vendeur.find(
            (item) =>
              item.vendeur_id === bon.vendeur_id &&
              item.produit_id === prod.id
          );
          if (!stockCamion) {
            stockCamion = {
              id: store.nextId('stock_camion_vendeur'),
              vendeur_id: bon.vendeur_id,
              produit_id: prod.id,
              quantite_colis: 0,
              quantite_pieces: 0,
              lots: [],
              date_maj: new Date().toISOString().replace('T', ' ').slice(0, 19),
            };
            store.stock_camion_vendeur.push(stockCamion);
          }
          stockCamion.quantite_pieces = Number(
            (stockCamion.quantite_pieces + l.quantite).toFixed(2)
          );
          stockCamion.quantite_colis = Number(
            (stockCamion.quantite_pieces / Math.max(1, prod.facteur_conversion)).toFixed(2)
          );
          for (const lot of l.lots || []) {
            const existing = stockCamion.lots?.find(
              (item) =>
                item.numero_lot === lot.numero_lot &&
                item.date_expiration === lot.date_expiration
            );
            if (existing) {
              existing.quantite = Number((existing.quantite + lot.quantite).toFixed(4));
            } else {
              stockCamion.lots = [...(stockCamion.lots || []), { ...lot }];
            }
          }
          stockCamion.date_maj = new Date().toISOString().replace('T', ' ').slice(0, 19);
        } else {
          const inc = incrementerStock(prod, l.quantite, targetDepotId, {
            lots: l.lots,
          });
          enregistrerMouvementStock({
            produit_id: prod.id,
            depot_id: targetDepotId,
            depot_nom: targetDepotNom,
            type_mouvement: 'ANNULATION_VENTE',
            stock_avant: inc.avant,
            stock_apres: inc.apres,
            cout_unitaire: prod.prix_moyen_pondere || prod.prix_achat,
            document_type: 'bon_vente',
            document_id: bon.id,
            document_numero: bon.numero,
            tiers_nom: client?.nom,
            utilisateur: req.adminUser!.nom_complet,
          });
        }
      }
    }
    if (bon.vendeur_id) {
      store.versements_clients = store.versements_clients.filter(
        (versement) =>
          !(
            versement.vendeur_id === bon.vendeur_id &&
            versement.reference === bon.numero
          )
      );
    } else if (bon.montant_verse > 0) {
      enregistrerMouvementCaisse({
        caisse_id: bon.caisse_id,
        sens: 'SORTIE',
        type_operation: 'ANNULATION_VENTE',
        montant: bon.montant_verse,
        mode: bon.mode_reglement || 'Espèces',
        document_type: 'bon_vente',
        document_id: bon.id,
        document_numero: bon.numero,
        tiers_nom: client?.nom,
        motif: `Annulation vente ${bon.numero}`,
        utilisateur: req.adminUser!.nom_complet,
      });
    }
    res.json(bon);
  }
);

// ── Bons d'Achat (modules/bonachatpage.py) ──
bureauRouter.get('/bons-achat', checkPage('bons_achat'), (_req, res) => {
  res.json(
    store.bons_achat
      .map((ba) => {
        const fourn = store.fournisseurs.find((f) => f.id === ba.fournisseur_id);
        let totalCartons = 0;
        let totalPieces = 0;
        const lignesEnrichies = (ba.lignes || []).map((l) => {
          const p = store.produits.find((pr) => pr.id === l.produit_id);
          const fc = p && p.facteur_conversion > 0 ? p.facteur_conversion : 1;
          const qte = Number(l.quantite || 0);
          const pu = Number(l.prix_unitaire || 0);
          const tvaTaux = Number(l.tva_taux ?? p?.tva ?? 0);
          const ht =
            l.total_ht !== undefined
              ? Number(l.total_ht)
              : Number((qte * pu).toFixed(2));
          const ttc =
            l.total_ttc !== undefined
              ? Number(l.total_ttc)
              : Number(l.total ?? ht * (1 + tvaTaux / 100));
          const tva = Number(Math.max(0, ttc - ht).toFixed(2));
          totalCartons += qte / fc;
          totalPieces += qte;
          return {
            ...l,
            code_produit: p?.code || '',
            barcode: p?.barcode || null,
            unite: p?.unite || 'Pcs',
            facteur_conversion: fc,
            colis: Number((qte / fc).toFixed(2)),
            tva_taux: tvaTaux,
            total_ht: ht,
            total_tva: tva,
            total_ttc: ttc,
          };
        });
        const totalHt = Number(
          lignesEnrichies.reduce((acc, l) => acc + l.total_ht, 0).toFixed(2)
        );
        const totalTtcLignes = Number(
          lignesEnrichies.reduce((acc, l) => acc + l.total_ttc, 0).toFixed(2)
        );
        const tvaTotal = Number(Math.max(0, totalTtcLignes - totalHt).toFixed(2));
        return {
          ...ba,
          depot_nom: ba.depot_nom || getDepotNom(ba.depot_id),
          lignes: lignesEnrichies,
          total_ht: totalHt,
          tva_total: tvaTotal,
          total_ttc: totalTtcLignes || ba.total,
          total_cartons: Number(totalCartons.toFixed(2)),
          total_pieces: Number(totalPieces.toFixed(2)),
          fournisseur_nom: fourn?.nom || '',
          fournisseur_code: fourn?.code || '',
          fournisseur_adresse: fourn?.adresse || '',
          fournisseur_ville: fourn?.ville || '',
          fournisseur_tel: fourn?.tel || '',
          fournisseur_email: fourn?.email || '',
          fournisseur_nif: fourn?.nif || '',
          fournisseur_solde: Number(fourn?.solde ?? 0),
        };
      })
      .sort((a, b) => b.id - a.id)
  );
});

bureauRouter.post(
  '/bons-achat',
  checkPage('bons_achat'),
  (req: AdminReq, res) => {
    if (forbidReadOnly(req, res)) return;
    const b = req.body || {};
    const fourn = store.fournisseurs.find(
      (f) => f.id === Number(b.fournisseur_id)
    );
    if (!fourn) {
      res.status(404).json({ detail: 'Fournisseur introuvable.' });
      return;
    }
    const lignesIn = Array.isArray(b.lignes) ? b.lignes : [];
    if (lignesIn.length === 0) {
      res.status(400).json({ detail: 'Ajoutez au moins une ligne.' });
      return;
    }
    for (const l of lignesIn) {
      const prod = store.produits.find((p) => p.id === Number(l.produit_id));
      if (!prod) {
        res.status(404).json({ detail: 'Produit introuvable.' });
        return;
      }
      if (
        prod.suivi_lots &&
        (!String(l.numero_lot || '').trim() ||
          !dateLotValide(String(l.date_expiration || '')))
      ) {
        res.status(400).json({
          detail: `Le lot et la date d’expiration sont obligatoires pour « ${prod.designation} ».`,
        });
        return;
      }
    }
    const today = String(b.date_bon || new Date().toISOString().slice(0, 10));
    const bonId = store.nextId('bons_achat');
    const numero = prochainNumero(`BA-${today.replace(/-/g, '')}-`
    );
    const depotId = resolveDepotId(b.depot_id);
    const depotNom = getDepotNom(depotId);

    const lignes = [];
    let totalHT = 0;
    let totalTVA = 0;
    let totalTTC = 0;
    for (const l of lignesIn) {
      const prod = store.produits.find((p) => p.id === Number(l.produit_id));
      if (!prod) {
        res.status(404).json({ detail: 'Produit introuvable.' });
        return;
      }
      const qte = Number(l.quantite || 0);
      const pu = Number(l.prix_unitaire ?? prod.prix_achat);
      if (qte <= 0 || pu < 0) {
        res.status(400).json({ detail: 'Quantité/prix invalide.' });
        return;
      }
      const ht = Number((qte * pu).toFixed(2));
      const tvaTaux = Number(prod.tva || 0);
      const tva = Number(((ht * tvaTaux) / 100).toFixed(2));
      const ttc = Number((ht + tva).toFixed(2));
      totalHT += ht;
      totalTVA += tva;
      totalTTC += ttc;

      const avantGlobal = prod.stock_actuel;
      const inc = incrementerStock(
        prod,
        qte,
        depotId,
        prod.suivi_lots
          ? {
              numero_lot: String(l.numero_lot),
              date_expiration: String(l.date_expiration),
            }
          : undefined
      );
      const newStockGlobal = prod.stock_actuel;
      const newCoutTotal = avantGlobal * (prod.prix_moyen_pondere || prod.prix_achat) + qte * pu;
      const newPmp = newStockGlobal > 0 ? Number((newCoutTotal / newStockGlobal).toFixed(2)) : pu;

      prod.prix_achat = pu;
      prod.prix_moyen_pondere = newPmp;
      prod.cout_total_stock = Number(newCoutTotal.toFixed(2));

      enregistrerMouvementStock({
        produit_id: prod.id,
        depot_id: depotId,
        depot_nom: depotNom,
        type_mouvement: 'ACHAT',
        stock_avant: inc.avant,
        stock_apres: inc.apres,
        cout_unitaire: pu,
        pmp_apres: newPmp,
        document_type: 'bon_achat',
        document_id: bonId,
        document_numero: numero,
        tiers_nom: fourn.nom,
        date_document: today,
        utilisateur: req.adminUser!.nom_complet,
      });

      lignes.push({
        id: store.nextId('lignes_achat'),
        bon_id: bonId,
        produit_id: prod.id,
        designation: prod.designation,
        quantite: qte,
        prix_unitaire: pu,
        total: ttc,
        tva_taux: tvaTaux,
        total_ht: ht,
        total_ttc: ttc,
        numero_lot: prod.suivi_lots ? String(l.numero_lot) : null,
        date_expiration: prod.suivi_lots ? String(l.date_expiration) : null,
      });
    }

    const totalTTCFinal = Number(totalTTC.toFixed(2));
    fourn.solde = Number((fourn.solde + totalTTCFinal).toFixed(2));
    const ba = {
      id: bonId,
      numero,
      date_bon: today,
      fournisseur_id: fourn.id,
      depot_id: depotId,
      depot_nom: depotNom,
      total: totalTTCFinal,
      statut: 'Validé',
      observations: b.observations || null,
      lignes,
    };
    store.bons_achat.push(ba);
    res.status(201).json({
      ...ba,
      total_ht: Number(totalHT.toFixed(2)),
      tva_total: Number(totalTVA.toFixed(2)),
      total_ttc: totalTTCFinal,
    });
  }
);

bureauRouter.get(
  '/reapprovisionnement/suggestions',
  checkPage('bons_achat'),
  (_req, res) => {
    const historiqueJours = 90;
    const dateFin = new Date().toISOString().slice(0, 10);
    const dateDebut = new Date(Date.now() - historiqueJours * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    const ventesNettes = new Map<number, number>();
    const ajouterQuantite = (produitId: number, quantite: number) => {
      if (!Number.isFinite(quantite) || quantite === 0) return;
      ventesNettes.set(produitId, (ventesNettes.get(produitId) || 0) + quantite);
    };

    for (const bon of store.bons_vente) {
      if (
        bon.statut !== 'Validé' ||
        bon.date_bon < dateDebut ||
        bon.date_bon > dateFin
      ) {
        continue;
      }
      for (const ligne of bon.lignes || []) {
        ajouterQuantite(ligne.produit_id, Number(ligne.quantite || 0));
      }
    }
    for (const retour of store.retours_vente) {
      if (
        retour.statut !== 'Validé' ||
        retour.date_retour < dateDebut ||
        retour.date_retour > dateFin
      ) {
        continue;
      }
      for (const ligne of retour.lignes || []) {
        ajouterQuantite(ligne.produit_id, -Number(ligne.quantite || 0));
      }
    }

    const fournisseursParNom = new Map(
      store.fournisseurs.map((f) => [f.nom.trim().toLocaleLowerCase(), f])
    );
    const suggestions = store.produits
      .filter((produit) => produit.supprime === 0 && produit.actif === 1)
      .map((produit) => {
        const fournisseurNom = String(produit.fournisseur || '').trim();
        const fournisseur = fournisseursParNom.get(fournisseurNom.toLocaleLowerCase());
        const delaiJours = Number(fournisseur?.delai_approvisionnement_jours ?? 7);
        const ventesPeriode = Math.max(0, ventesNettes.get(produit.id) || 0);
        const consommationJournaliere = ventesPeriode / historiqueJours;
        const stocksParDepot = getStocksParDepotProduit(produit.id);
        const stockDisponibleTotal = stocksParDepot.length
          ? stocksParDepot.reduce(
              (total, depot) => total + stockDisponible(produit.id, depot.depot_id),
              0
            )
          : stockDisponible(produit.id);
        const seuilReappro = Math.max(
          Number(produit.stock_min || 0),
          consommationJournaliere * delaiJours
        );
        if (stockDisponibleTotal > seuilReappro) return null;

        const stockCible = Math.max(
          Number(produit.stock_min || 0),
          consommationJournaliere * (delaiJours + 30)
        );
        const quantiteSuggeree = Math.max(0, Math.ceil(stockCible - stockDisponibleTotal));
        if (quantiteSuggeree <= 0) return null;

        return {
          produit_id: produit.id,
          code: produit.code,
          designation: produit.designation,
          unite: produit.unite,
          fournisseur_nom: fournisseur?.nom || fournisseurNom || null,
          delai_fournisseur_connu:
            fournisseur?.delai_approvisionnement_jours !== undefined,
          delai_approvisionnement_jours: delaiJours,
          ventes_90_jours: ventesPeriode,
          consommation_journaliere: Number(consommationJournaliere.toFixed(2)),
          jours_autonomie:
            consommationJournaliere > 0
              ? Number((stockDisponibleTotal / consommationJournaliere).toFixed(1))
              : null,
          stock_disponible: Number(stockDisponibleTotal.toFixed(2)),
          stock_min: Number(produit.stock_min || 0),
          stock_cible: Number(stockCible.toFixed(2)),
          quantite_suggeree: quantiteSuggeree,
        };
      })
      .filter((suggestion): suggestion is NonNullable<typeof suggestion> => suggestion !== null)
      .sort(
        (a, b) =>
          (a.jours_autonomie ?? Number.POSITIVE_INFINITY) -
          (b.jours_autonomie ?? Number.POSITIVE_INFINITY)
      );

    res.json({
      historique_jours: historiqueJours,
      date_debut: dateDebut,
      date_fin: dateFin,
      suggestions,
    });
  }
);

// ── Factures (modules/facturepage.py) ──
bureauRouter.get('/factures', checkPage('factures'), (_req, res) => {
  res.json(
    store.factures
      .map((f) => {
        const client = store.clients.find((c) => c.id === f.client_id);
        const bon = store.bons_vente.find((b) => b.id === f.bon_vente_id);
        return {
          ...f,
          client_nom: client?.nom || '',
          client_nif: f.client_nif ?? client?.nif ?? '',
          client_nis: f.client_nis ?? client?.nis ?? '',
          client_rc: f.client_rc ?? client?.rc ?? client?.nrc ?? '',
          client_ai: f.client_ai ?? client?.ai ?? '',
          droit_timbre: f.droit_timbre ?? bon?.droit_timbre ?? 0,
          emetteur_nif:
            f.emetteur_nif ??
            store.profils_entreprise.find((p) => p.est_defaut === 1)?.nif ??
            '',
          emetteur_nis:
            f.emetteur_nis ??
            store.profils_entreprise.find((p) => p.est_defaut === 1)?.nis ??
            '',
          emetteur_rc:
            f.emetteur_rc ??
            store.profils_entreprise.find((p) => p.est_defaut === 1)?.registre_commerce ??
            store.profils_entreprise.find((p) => p.est_defaut === 1)?.nrc ??
            '',
          emetteur_ai:
            f.emetteur_ai ??
            store.profils_entreprise.find((p) => p.est_defaut === 1)?.art_imp ??
            '',
          bon_numero: bon?.numero || '',
        };
      })
      .sort((a, b) => b.id - a.id)
  );
});

bureauRouter.post('/factures', checkPage('factures'), (req: AdminReq, res) => {
  if (forbidReadOnly(req, res)) return;
  const bonId = Number(req.body?.bon_vente_id);
  const bon = store.bons_vente.find((b) => b.id === bonId);
  if (!bon) {
    res.status(404).json({ detail: 'Bon de vente introuvable.' });
    return;
  }
  if (bon.statut === 'Annulé') {
    res.status(409).json({ detail: 'Impossible de facturer un bon de vente annulé.' });
    return;
  }
  if (
    store.factures.some(
      (f) =>
        f.bon_vente_id === bon.id &&
        f.type_facture !== 'AVOIR' &&
        f.statut !== 'Annulée par avoir' &&
        f.statut !== 'Annulée'
    )
  ) {
    res.status(409).json({ detail: 'Ce bon est déjà facturé par une facture active.' });
    return;
  }
  // ⛔ Validation des identifiants fiscaux avant émission
  const client = store.clients.find((c) => c.id === bon.client_id);
  if (!client) {
    res.status(404).json({ detail: 'Client introuvable.' });
    return;
  }
  const profilEmetteur =
    store.profils_entreprise.find((p) => p.est_defaut === 1 && p.actif !== 0) ||
    store.profils_entreprise.find((p) => p.actif !== 0) ||
    store.profils_entreprise[0];
  const clientNif = String(client.nif || '').trim();
  const clientRc = String(client.rc || client.nrc || '').trim();
  const emetteurNif = String(profilEmetteur?.nif || '').trim();
  const emetteurRc = String(
    profilEmetteur?.registre_commerce || profilEmetteur?.nrc || ''
  ).trim();
  const missing: string[] = [];
  if (!clientNif) missing.push('NIF client');
  if (!clientRc) missing.push('RC client');
  if (!emetteurNif) missing.push('NIF émetteur');
  if (!emetteurRc) missing.push('RC émetteur');
  if (missing.length > 0) {
    res.status(400).json({
      detail:
        `Impossible d'émettre la facture fiscale : identifiants obligatoires manquants (${missing.join(
          ', '
        )}). Veuillez compléter les informations du client et de l’émetteur.`,
    });
    return;
  }
  const today = String(req.body?.date_facture || new Date().toISOString().slice(0, 10));
  const tvaReelle =
    bon.total_ht > 0
      ? Number(((Number(bon.tva_total || 0) / bon.total_ht) * 100).toFixed(2))
      : Number(req.body?.tva ?? 0);
  const fac = {
    id: store.nextId('factures'),
    numero: prochainNumero(`FAC-${today.replace(/-/g, '')}-`),
    date_facture: today,
    bon_vente_id: bon.id,
    client_id: bon.client_id,
    total_ht: bon.total_ht,
    tva: tvaReelle,
    total_ttc: Number((bon.total_ttc + Number(bon.droit_timbre || 0)).toFixed(2)),
    droit_timbre: Number(bon.droit_timbre || 0),
    client_nif: clientNif,
    client_nis: String(client.nis || '').trim(),
    client_rc: clientRc,
    client_ai: String(client.ai || '').trim(),
    emetteur_nif: emetteurNif,
    emetteur_nis: String(profilEmetteur?.nis || '').trim(),
    emetteur_rc: emetteurRc,
    emetteur_ai: String(profilEmetteur?.art_imp || '').trim(),
    statut: 'Émise',
    type_facture: 'FACTURE' as const,
    facture_origine_id: null,
    facture_origine_numero: null,
    motif_avoir: null,
    date_echeance: req.body?.date_echeance || null,
    observations: req.body?.observations || `Facture sur ${bon.numero}`,
  };
  store.factures.push(fac);
  ajouterAudit({
    action: 'CREATION_FACTURE',
    utilisateur: req.adminUser!.nom_complet,
    cible_type: 'facture',
    cible_id: fac.id,
    details: `${fac.numero} sur ${bon.numero} · TTC ${fac.total_ttc} DA`,
  });
  res.status(201).json(fac);
});

// ── Commandes Portail (modules/commandesclientpage.py) ──
bureauRouter.get('/commandes-portail', checkPage('cmd_portail'), (_req, res) => {
  res.json(
    store.commandes_clients
      .map((c) => ({
        ...c,
        statut: reservationCommandeExpiree(c) ? 'Expirée' : c.statut,
        client_nom: store.clients.find((cl) => cl.id === c.client_id)?.nom || '',
        client_code:
          store.clients.find((cl) => cl.id === c.client_id)?.code || '',
      }))
      .sort((a, b) => b.id - a.id)
  );
});

bureauRouter.post(
  '/commandes-portail/:id/statut',
  checkPage('cmd_portail'),
  (req: AdminReq, res) => {
    if (!peut(req.adminUser?.role, 'valider_commandes')) {
      res.status(403).json({ detail: 'Permission insuffisante.' });
      return;
    }
    const cmd = store.commandes_clients.find(
      (c) => c.id === Number(req.params.id)
    );
    if (!cmd) {
      res.status(404).json({ detail: 'Commande introuvable.' });
      return;
    }

    const transitionAttendue =
      typeof cmd.statut === 'string' && cmd.statut.startsWith('Validée')
        ? 'En préparation'
        : cmd.statut === 'En préparation'
          ? 'Expédiée'
          : cmd.statut === 'Expédiée'
            ? 'Livrée'
            : null;
    if (!transitionAttendue || req.body?.statut !== transitionAttendue) {
      res.status(400).json({ detail: 'Transition de statut invalide.' });
      return;
    }

    const ancienStatut = cmd.statut;
    cmd.statut = transitionAttendue;
    ajouterAudit({
      action: 'SUIVI_COMMANDE_PORTAIL',
      utilisateur: req.adminUser!.nom_complet,
      cible_type: 'commande_client',
      cible_id: cmd.id,
      details: `${cmd.numero}: ${ancienStatut} → ${transitionAttendue}`,
    });
    res.json(cmd);
  }
);

bureauRouter.post(
  '/commandes-portail/:id/valider',
  checkPage('cmd_portail'),
  (req: AdminReq, res) => {
    if (!peut(req.adminUser?.role, 'valider_commandes')) {
      res.status(403).json({ detail: 'Permission insuffisante.' });
      return;
    }
    const cmd = store.commandes_clients.find(
      (c) => c.id === Number(req.params.id)
    );
    if (!cmd) {
      res.status(404).json({ detail: 'Commande introuvable.' });
      return;
    }
    if (cmd.statut !== 'En attente') {
      res.status(400).json({ detail: 'Commande déjà traitée.' });
      return;
    }
    if (reservationCommandeExpiree(cmd)) {
      res.status(409).json({ detail: 'La réservation de cette commande a expiré. Le stock a été libéré.' });
      return;
    }
    const client = store.clients.find((c) => c.id === cmd.client_id);
    if (!client) {
      res.status(404).json({ detail: 'Client introuvable.' });
      return;
    }

    const creditCheck = verifierPlafondCredit(client, cmd.montant_total, {
      forcerAdmin: Boolean(req.body?.forcer_plafond),
      role: req.adminUser?.role,
    });
    if (creditCheck.bloquant) {
      res.status(409).json({
        detail: creditCheck.avertissement,
        code: 'PLAFOND_CREDIT_DEPASSE',
        credit_info: creditCheck,
      });
      return;
    }

    const depotId = resolveDepotId(cmd.reservation_depot_id ?? req.body?.depot_id);
    const depotNom = getDepotNom(depotId);

    if (
      refuserSiStockInsuffisant(
        res,
        cmd.lignes.map((l) => ({
          produitId: l.produit_id,
          quantite: l.quantite * (l.facteur_conversion || 1),
        })),
        [],
        depotId,
        cmd.id
      )
    )
      return;

    const today = new Date().toISOString().slice(0, 10);
    const bonId = store.nextId('bons_vente');
    const numero = prochainNumero(`BV-${today.replace(/-/g, '')}-`
    );

    let totalHT = 0;
    let totalTVA = 0;
    let totalTTC = 0;
    const lignes = cmd.lignes.map((l) => {
      const prod = store.produits.find((p) => p.id === l.produit_id);
      const qteBase = l.quantite * (l.facteur_conversion || 1);
      if (prod) {
        const dec = decrementerStock(prod, qteBase, depotId);
        enregistrerMouvementStock({
          produit_id: prod.id,
          depot_id: depotId,
          depot_nom: depotNom,
          type_mouvement: 'VENTE',
          stock_avant: dec.avant,
          stock_apres: dec.apres,
          cout_unitaire: prod.prix_moyen_pondere || prod.prix_achat,
          document_type: 'bon_vente',
          document_id: bonId,
          document_numero: numero,
          tiers_nom: client.nom,
          date_document: today,
          lots: dec.lots,
          utilisateur: req.adminUser!.nom_complet,
        });
      }
      const tvaTaux = Number(prod?.tva ?? 0);
      const ttcLigne = Number(Number(l.total || 0).toFixed(2));
      const htLigne =
        tvaTaux > 0
          ? Number((ttcLigne / (1 + tvaTaux / 100)).toFixed(2))
          : ttcLigne;
      const tvaLigne = Number((ttcLigne - htLigne).toFixed(2));
      totalHT += htLigne;
      totalTVA += tvaLigne;
      totalTTC += ttcLigne;
      return {
        id: store.nextId('lignes_vente'),
        bon_id: bonId,
        produit_id: l.produit_id,
        designation: l.designation,
        quantite: qteBase,
        prix_unitaire: l.prix_unitaire,
        total: ttcLigne,
        total_ht: htLigne,
        tva_taux: tvaTaux,
        total_tva: tvaLigne,
        total_ttc: ttcLigne,
      };
    });

    const totalTTCFinal = Number((totalTTC || cmd.montant_total).toFixed(2));
    const totalHTFinal = Number(totalHT.toFixed(2));
    const totalTVAFinal = Number((totalTTCFinal - totalHTFinal).toFixed(2));

    const bon = {
      id: bonId,
      numero,
      date_bon: today,
      client_id: client.id,
      vendeur_id: cmd.vendeur_id ?? null,
      depot_id: depotId,
      depot_nom: depotNom,
      total: totalTTCFinal,
      total_ht: totalHTFinal,
      tva_total: totalTVAFinal,
      total_ttc: totalTTCFinal,
      montant_verse: 0,
      reste_payer: totalTTCFinal,
      statut: 'Validé',
      observations: `Validation commande ${cmd.numero}`,
      lignes,
    };
    store.bons_vente.push(bon);
    client.solde = Number((client.solde + cmd.montant_total).toFixed(2));
    cmd.statut = 'Validée';
    cmd.bon_vente_id = bon.id;
    cmd.reservation_depot_id = null;
    cmd.reservation_expire_a = null;

    if (creditCheck.force_applique) {
      ajouterAudit({
        action: 'FORCAGE_PLAFOND_CREDIT',
        utilisateur: req.adminUser!.nom_complet,
        cible_type: 'commande_client',
        cible_id: cmd.id,
        details: `${cmd.numero} -> ${bon.numero} · ${creditCheck.avertissement}`,
      });
    }

    res.json({
      commande: cmd,
      bon_vente: bon,
      credit_warning: creditCheck.avertissement,
      credit_info: creditCheck,
    });
  }
);

bureauRouter.post(
  '/commandes-portail/:id/refuser',
  checkPage('cmd_portail'),
  (req: AdminReq, res) => {
    if (!peut(req.adminUser?.role, 'valider_commandes')) {
      res.status(403).json({ detail: 'Permission insuffisante.' });
      return;
    }
    const cmd = store.commandes_clients.find(
      (c) => c.id === Number(req.params.id)
    );
    if (!cmd) {
      res.status(404).json({ detail: 'Commande introuvable.' });
      return;
    }
    cmd.statut = 'Refusée';
    cmd.reservation_depot_id = null;
    cmd.reservation_expire_a = null;
    res.json(cmd);
  }
);

bureauRouter.post(
  '/commandes-portail/:id/annuler',
  checkPage('cmd_portail'),
  (req: AdminReq, res) => {
    if (!peut(req.adminUser?.role, 'valider_commandes')) {
      res.status(403).json({ detail: 'Permission insuffisante.' });
      return;
    }
    const cmd = store.commandes_clients.find((c) => c.id === Number(req.params.id));
    if (!cmd) {
      res.status(404).json({ detail: 'Commande introuvable.' });
      return;
    }
    if (cmd.statut !== 'En attente') {
      res.status(400).json({ detail: 'Seules les commandes en attente peuvent être annulées.' });
      return;
    }
    cmd.statut = 'Annulée';
    cmd.reservation_depot_id = null;
    cmd.reservation_expire_a = null;
    ajouterAudit({
      action: 'ANNULATION_COMMANDE_PORTAIL',
      utilisateur: req.adminUser!.nom_complet,
      cible_type: 'commande_client',
      cible_id: cmd.id,
      details: cmd.numero,
    });
    res.json(cmd);
  }
);

// ── Versements & Situations (modules/versementsunifiespage.py, situationpage.py) ──
bureauRouter.get('/versements', checkPage('versements'), (_req, res) => {
  res.json({
    clients: store.versements_clients
      .map((v) => ({
        ...v,
        caisse_nom: v.caisse_nom || getCaisseNom(v.caisse_id),
        tiers_nom: store.clients.find((c) => c.id === v.client_id)?.nom || '',
      }))
      .sort((a, b) => b.id - a.id),
    fournisseurs: store.versements_fournisseurs
      .map((v) => ({
        ...v,
        caisse_nom: v.caisse_nom || getCaisseNom(v.caisse_id),
        tiers_nom:
          store.fournisseurs.find((f) => f.id === v.fournisseur_id)?.nom || '',
      }))
      .sort((a, b) => b.id - a.id),
  });
});

bureauRouter.post('/versements', checkPage('versements'), (req: AdminReq, res) => {
  if (forbidReadOnly(req, res)) return;
  const b = req.body || {};
  const type = String(b.type || 'client');
  const montant = Number(b.montant || 0);
  if (montant <= 0) {
    res.status(400).json({ detail: 'Montant doit être > 0.' });
    return;
  }
  const today = new Date().toISOString().slice(0, 10);
  const caisseId = resolveCaisseId(b.caisse_id);
  const caisseNom = getCaisseNom(caisseId);
  if (type === 'fournisseur') {
    const fourn = store.fournisseurs.find(
      (f) => f.id === Number(b.fournisseur_id)
    );
    if (!fourn) {
      res.status(404).json({ detail: 'Fournisseur introuvable.' });
      return;
    }
    const v = {
      id: store.nextId('versements_fournisseurs'),
      numero: prochainNumero(`VF-${today.replace(/-/g, '')}-`
      ),
      date_vers: today,
      fournisseur_id: fourn.id,
      caisse_id: caisseId,
      caisse_nom: caisseNom,
      montant,
      mode: String(b.mode || 'Espèces'),
      reference: b.reference || null,
    };
    store.versements_fournisseurs.push(v);
    fourn.solde = Math.max(0, Number((fourn.solde - montant).toFixed(2)));
    enregistrerMouvementCaisse({
      caisse_id: caisseId,
      sens: 'SORTIE',
      type_operation: 'VERSEMENT_FOURNISSEUR',
      montant,
      mode: v.mode,
      document_type: 'versement_fournisseur',
      document_id: v.id,
      document_numero: v.numero,
      tiers_nom: fourn.nom,
      motif: v.reference || `Règlement fournisseur ${fourn.nom}`,
      utilisateur: req.adminUser?.nom_complet || 'Bureau',
    });
    res.status(201).json(v);
    return;
  }
  const client = store.clients.find((c) => c.id === Number(b.client_id));
  if (!client) {
    res.status(404).json({ detail: 'Client introuvable.' });
    return;
  }
  const v = {
    id: store.nextId('versements_clients'),
    numero: prochainNumero(`VC-${today.replace(/-/g, '')}-`
    ),
    date_vers: today,
    client_id: client.id,
    caisse_id: caisseId,
    caisse_nom: caisseNom,
    montant,
    mode: String(b.mode || 'Espèces'),
    droit_timbre: calculerDroitTimbrePaiement(
      montant,
      String(b.mode || 'Espèces'),
      today,
      store.baremes_droit_timbre
    ),
    reference: b.reference || null,
  };
  store.versements_clients.push(v);
  client.solde = Math.max(0, Number((client.solde - montant).toFixed(2)));
  enregistrerMouvementCaisse({
    caisse_id: caisseId,
    sens: 'ENTREE',
    type_operation: 'VERSEMENT_CLIENT',
    montant: montant + v.droit_timbre,
    droit_timbre: v.droit_timbre,
    mode: v.mode,
    document_type: 'versement_client',
    document_id: v.id,
    document_numero: v.numero,
    tiers_nom: client.nom,
    motif: v.reference || `Encaissement client ${client.nom}`,
    utilisateur: req.adminUser?.nom_complet || 'Bureau',
  });
  res.status(201).json(v);
});

// ── Vendeurs & Chargements (modules/vendeurpage.py, chargementpage.py) ──
bureauRouter.get('/vendeurs', checkPage('vendeurs'), (_req, res) => {
  res.json(
    store.vendeurs.map((v) => {
      const ventes = store.bons_vente.filter(
        (b) => b.vendeur_id === v.id && b.statut !== 'Annulé'
      );
      const stockCamion = store.stock_camion_vendeur
        .filter((s) => s.vendeur_id === v.id)
        .map((s) => {
          const p = store.produits.find((pr) => pr.id === s.produit_id);
          return {
            ...s,
            code: p?.code || '',
            designation: p?.designation || '',
            prix_vente: p?.prix_vente || 0,
          };
        });
      return {
        id: v.id,
        code: v.code,
        nom: v.nom,
        tel: v.tel,
        actif: v.actif,
        ca_total: ventes.reduce((acc, b) => acc + b.total, 0),
        nb_ventes: ventes.length,
        stock_camion: stockCamion,
      };
    })
  );
});

bureauRouter.get('/chargements', checkPage('chargements'), (_req, res) => {
  res.json(
    store.bons_chargement
      .map((c) => ({
        ...c,
        depot_nom: c.depot_nom || getDepotNom(c.depot_id),
        vendeur_nom: store.vendeurs.find((v) => v.id === c.vendeur_id)?.nom || '',
      }))
      .sort((a, b) => b.id - a.id)
  );
});

bureauRouter.post(
  '/chargements',
  checkPage('chargements'),
  (req: AdminReq, res) => {
    if (!peut(req.adminUser?.role, 'gerer_chargements')) {
      res.status(403).json({ detail: 'Permission insuffisante.' });
      return;
    }
    const b = req.body || {};
    const vendeur = store.vendeurs.find((v) => v.id === Number(b.vendeur_id));
    if (!vendeur) {
      res.status(404).json({ detail: 'Vendeur introuvable.' });
      return;
    }
    const lignesIn = Array.isArray(b.lignes) ? b.lignes : [];
    if (lignesIn.length === 0) {
      res.status(400).json({ detail: 'Ajoutez au moins un produit.' });
      return;
    }
    const depotId = resolveDepotId(b.depot_id);
    const depotNom = getDepotNom(depotId);
    if (
      refuserSiStockInsuffisant(
        res,
        lignesIn.flatMap((l: any) => {
          const prod = store.produits.find((p) => p.id === Number(l.produit_id));
          const colis = Number(l.quantite_colis || 0);
          if (!prod || colis <= 0) return [];
          return [
            {
              produitId: prod.id,
              quantite: Number((colis * prod.facteur_conversion).toFixed(2)),
            },
          ];
        }),
        [],
        depotId
      )
    )
      return;

    const today = new Date().toISOString().slice(0, 10);
    const chgId = store.nextId('bons_chargement');
    const numero = prochainNumero(`CHG-${today.replace(/-/g, '')}-`
    );

    let totalColis = 0;
    let totalPieces = 0;
    const lignes = [];

    for (const l of lignesIn) {
      const prod = store.produits.find((p) => p.id === Number(l.produit_id));
      if (!prod) continue;
      const colis = Number(l.quantite_colis || 0);
      if (colis <= 0) continue;
      const pieces = Number((colis * prod.facteur_conversion).toFixed(2));
      totalColis += colis;
      totalPieces += pieces;

      const dec = decrementerStock(prod, pieces, depotId);
      enregistrerMouvementStock({
        produit_id: prod.id,
        depot_id: depotId,
        depot_nom: depotNom,
        type_mouvement: 'CHARGEMENT_CAMION',
        stock_avant: dec.avant,
        stock_apres: dec.apres,
        cout_unitaire: prod.prix_moyen_pondere || prod.prix_achat,
        document_type: 'bon_chargement',
        document_id: chgId,
        document_numero: numero,
        tiers_nom: vendeur.nom,
        date_document: today,
        lots: dec.lots,
        utilisateur: req.adminUser!.nom_complet,
      });

      const sc = store.stock_camion_vendeur.find(
        (s) => s.vendeur_id === vendeur.id && s.produit_id === prod.id
      );
      if (sc) {
        sc.quantite_colis = Number((sc.quantite_colis + colis).toFixed(2));
        sc.quantite_pieces = Number((sc.quantite_pieces + pieces).toFixed(2));
        for (const lot of dec.lots) {
          const present = sc.lots?.find(
            (item) =>
              item.numero_lot === lot.numero_lot &&
              item.date_expiration === lot.date_expiration
          );
          if (present) present.quantite = Number((present.quantite + lot.quantite).toFixed(4));
          else sc.lots = [...(sc.lots || []), lot];
        }
        sc.date_maj = new Date().toISOString().replace('T', ' ').slice(0, 19);
      } else {
        store.stock_camion_vendeur.push({
          id: store.nextId('stock_camion_vendeur'),
          vendeur_id: vendeur.id,
          produit_id: prod.id,
          quantite_colis: colis,
          quantite_pieces: pieces,
          lots: dec.lots,
          date_maj: new Date().toISOString().replace('T', ' ').slice(0, 19),
        });
      }

      lignes.push({
        produit_id: prod.id,
        designation: prod.designation,
        quantite_colis: colis,
        quantite_pieces: pieces,
        lots: dec.lots,
      });
    }

    const chg = {
      id: chgId,
      numero,
      date_chargement: today,
      vendeur_id: vendeur.id,
      depot_id: depotId,
      depot_nom: depotNom,
      statut: 'Validé',
      total_colis: totalColis,
      total_pieces: totalPieces,
      observations: b.observations || null,
      lignes,
    };
    store.bons_chargement.push(chg);
    res.status(201).json(chg);
  }
);

// ── Mouvements de stock (modules/mouvementstockpage.py) ──
bureauRouter.get(
  '/mouvements-stock',
  checkPage('mouvements_stock'),
  (req, res) => {
    const pid = req.query.produit_id ? Number(req.query.produit_id) : null;
    const type = req.query.type ? String(req.query.type) : null;
    const depotId = req.query.depot_id ? Number(req.query.depot_id) : null;
    res.json(
      store.mouvements_stock
        .filter(
          (m) =>
            (!pid || m.produit_id === pid) &&
            (!type || m.type_mouvement === type) &&
            (!depotId || m.depot_id === depotId)
        )
        .map((m) => {
          const p = store.produits.find((pr) => pr.id === m.produit_id);
          return {
            ...m,
            depot_nom: m.depot_nom || getDepotNom(m.depot_id),
            produit_code: p?.code || '',
            produit_designation: p?.designation || '',
          };
        })
        .sort((a, b) => b.id - a.id)
    );
  }
);

// ── Utilisateurs & Audit (modules/utilisateurspage.py, journalauditpage.py) ──
bureauRouter.get('/utilisateurs', checkPage('utilisateurs'), (_req, res) => {
  res.json(
    store.utilisateurs.map(({ password_hash: _ph, ...u }) => ({
      ...u,
      role_libelle: ROLES[u.role],
    }))
  );
});

bureauRouter.post(
  '/utilisateurs',
  checkPage('utilisateurs'),
  (req: AdminReq, res) => {
    if (!peut(req.adminUser?.role, 'gerer_utilisateurs')) {
      res.status(403).json({ detail: 'Réservé aux administrateurs.' });
      return;
    }
    const { username, nom_complet, password, role } = req.body || {};
    if (!username || !nom_complet || !password || String(password).length < 8) {
      res.status(400).json({
        detail: 'Identifiant, nom complet et mot de passe (min 8 car.) requis.',
      });
      return;
    }
    if (store.utilisateurs.some((u) => u.username === String(username).trim())) {
      res.status(409).json({ detail: "Ce nom d'utilisateur est déjà pris." });
      return;
    }
    const u: Utilisateur = {
      id: store.nextId('utilisateurs'),
      username: String(username).trim(),
      nom_complet: String(nom_complet).trim(),
      password_hash: hashPassword(String(password)),
      role: role in ROLES ? role : 'vendeur',
      actif: 1,
      doit_changer_mdp: 1,
      date_creation: new Date().toISOString().replace('T', ' ').slice(0, 19),
      cree_par: req.adminUser!.nom_complet,
    };
    store.utilisateurs.push(u);
    ajouterAudit({
      action: 'CREATION_UTILISATEUR',
      utilisateur: req.adminUser!.nom_complet,
      cible_type: 'utilisateur',
      cible_id: u.id,
      details: `${u.username} (${ROLES[u.role]})`,
    });
    const { password_hash: _ph, ...safe } = u;
    res.status(201).json(safe);
  }
);

bureauRouter.get('/journal-audit', checkPage('journal_audit'), (_req, res) => {
  res.json([...store.journal_audit].sort((a, b) => b.id - a.id));
});

bureauRouter.get('/profil-actif', (_req, res) => {
  const actif =
    store.profils_entreprise.find((p) => p.est_defaut === 1) ||
    store.profils_entreprise[0] ||
    null;
  res.json(actif);
});

bureauRouter.get('/profils', checkPage('profils'), (_req, res) => {
  res.json(
    [...store.profils_entreprise].sort(
      (a, b) => b.est_defaut - a.est_defaut || b.actif - a.actif || a.id - b.id
    )
  );
});

bureauRouter.post('/profils', checkPage('profils'), (req: AdminReq, res) => {
  if (req.adminUser?.role === 'lecture_seule') {
    res.status(403).json({ detail: 'Action non autorisée en lecture seule.' });
    return;
  }
  const b = req.body || {};
  const nom = String(b.nom || '').trim();
  if (!nom) {
    res.status(400).json({ detail: 'Le nom / raison sociale est requis.' });
    return;
  }
  const id = store.nextId('profils_entreprise');
  const code =
    String(b.code || '').trim() ||
    `SOCIETE_${String(id).padStart(3, '0')}`;
  if (store.profils_entreprise.some((p) => p.code.toLowerCase() === code.toLowerCase())) {
    res.status(409).json({ detail: 'Ce code de profil existe déjà.' });
    return;
  }
  const estDefaut = b.est_defaut ? 1 : 0;
  if (estDefaut === 1) {
    for (const pr of store.profils_entreprise) pr.est_defaut = 0;
  }
  const nouveau: ProfilEntreprise = {
    id,
    code,
    nom,
    type_profil: String(b.type_profil || 'complet'),
    forme_juridique: String(b.forme_juridique || 'SARL'),
    activite: String(b.activite || ''),
    capital_social: String(b.capital_social || ''),
    adresse: String(b.adresse || ''),
    telephone: String(b.telephone || ''),
    telephone2: String(b.telephone2 || ''),
    email: String(b.email || ''),
    site_web: String(b.site_web || ''),
    ville: String(b.ville || ''),
    code_postal: String(b.code_postal || ''),
    nif: String(b.nif || ''),
    nis: String(b.nis || ''),
    nrc: String(b.nrc || ''),
    art_imp: String(b.art_imp || ''),
    banque: String(b.banque || ''),
    rib: String(b.rib || ''),
    devise: String(b.devise || 'DA'),
    tva_defaut: b.tva_defaut !== undefined ? Number(b.tva_defaut) : 19,
    prefixe_bv: String(b.prefixe_bv || 'BV'),
    prefixe_facture: String(b.prefixe_facture || 'FAC'),
    pied_page: String(b.pied_page || ''),
    logo_data: b.logo_data || null,
    est_defaut: store.profils_entreprise.length === 0 ? 1 : estDefaut,
    actif: b.actif === 0 ? 0 : 1,
    date_creation: new Date().toISOString().replace('T', ' ').slice(0, 19),
  };
  store.profils_entreprise.push(nouveau);
  ajouterAudit({
    action: 'CREATION_PROFIL_ENTREPRISE',
    utilisateur: req.adminUser!.nom_complet,
    cible_type: 'profil_entreprise',
    cible_id: id,
    details: `${nouveau.nom} (${nouveau.code}) — ${nouveau.type_profil}`,
  });
  res.status(201).json(nouveau);
});

bureauRouter.put('/profils/:id', checkPage('profils'), (req: AdminReq, res) => {
  if (req.adminUser?.role === 'lecture_seule') {
    res.status(403).json({ detail: 'Action non autorisée en lecture seule.' });
    return;
  }
  const pr = store.profils_entreprise.find((x) => x.id === Number(req.params.id));
  if (!pr) {
    res.status(404).json({ detail: 'Profil entreprise introuvable.' });
    return;
  }
  const b = req.body || {};
  if (b.nom !== undefined && !String(b.nom).trim()) {
    res.status(400).json({ detail: 'Le nom / raison sociale est requis.' });
    return;
  }
  if (b.code !== undefined && String(b.code).trim()) {
    const nextCode = String(b.code).trim();
    if (
      store.profils_entreprise.some(
        (x) => x.id !== pr.id && x.code.toLowerCase() === nextCode.toLowerCase()
      )
    ) {
      res.status(409).json({ detail: 'Ce code de profil est déjà utilisé.' });
      return;
    }
    pr.code = nextCode;
  }
  if (b.nom !== undefined) pr.nom = String(b.nom).trim();
  if (b.type_profil !== undefined) pr.type_profil = String(b.type_profil);
  if (b.forme_juridique !== undefined) pr.forme_juridique = String(b.forme_juridique);
  if (b.activite !== undefined) pr.activite = String(b.activite);
  if (b.capital_social !== undefined) pr.capital_social = String(b.capital_social);
  if (b.adresse !== undefined) pr.adresse = String(b.adresse);
  if (b.telephone !== undefined) pr.telephone = String(b.telephone);
  if (b.telephone2 !== undefined) pr.telephone2 = String(b.telephone2);
  if (b.email !== undefined) pr.email = String(b.email);
  if (b.site_web !== undefined) pr.site_web = String(b.site_web);
  if (b.ville !== undefined) pr.ville = String(b.ville);
  if (b.code_postal !== undefined) pr.code_postal = String(b.code_postal);
  if (b.nif !== undefined) pr.nif = String(b.nif);
  if (b.nis !== undefined) pr.nis = String(b.nis);
  if (b.nrc !== undefined) pr.nrc = String(b.nrc);
  if (b.art_imp !== undefined) pr.art_imp = String(b.art_imp);
  if (b.banque !== undefined) pr.banque = String(b.banque);
  if (b.rib !== undefined) pr.rib = String(b.rib);
  if (b.devise !== undefined) pr.devise = String(b.devise);
  if (b.tva_defaut !== undefined) pr.tva_defaut = Number(b.tva_defaut);
  if (b.prefixe_bv !== undefined) pr.prefixe_bv = String(b.prefixe_bv);
  if (b.prefixe_facture !== undefined) pr.prefixe_facture = String(b.prefixe_facture);
  if (b.pied_page !== undefined) pr.pied_page = String(b.pied_page);
  if (b.logo_data !== undefined) pr.logo_data = b.logo_data;
  if (b.actif !== undefined) {
    if (pr.est_defaut === 1 && Number(b.actif) === 0) {
      res.status(400).json({ detail: 'Impossible de désactiver le profil actif par défaut.' });
      return;
    }
    pr.actif = Number(b.actif) ? 1 : 0;
  }
  if (b.est_defaut === 1 || b.est_defaut === true) {
    for (const x of store.profils_entreprise) x.est_defaut = 0;
    pr.est_defaut = 1;
    pr.actif = 1;
  }
  ajouterAudit({
    action: 'MODIFICATION_PROFIL_ENTREPRISE',
    utilisateur: req.adminUser!.nom_complet,
    cible_type: 'profil_entreprise',
    cible_id: pr.id,
    details: `${pr.nom} (${pr.code})`,
  });
  res.json(pr);
});

bureauRouter.post(
  '/profils/:id/defaut',
  checkPage('profils'),
  (req: AdminReq, res) => {
    if (req.adminUser?.role === 'lecture_seule') {
      res.status(403).json({ detail: 'Action non autorisée en lecture seule.' });
      return;
    }
    const pr = store.profils_entreprise.find((x) => x.id === Number(req.params.id));
    if (!pr) {
      res.status(404).json({ detail: 'Profil entreprise introuvable.' });
      return;
    }
    for (const x of store.profils_entreprise) x.est_defaut = 0;
    pr.est_defaut = 1;
    pr.actif = 1;
    ajouterAudit({
      action: 'ACTIVATION_PROFIL_ENTREPRISE',
      utilisateur: req.adminUser!.nom_complet,
      cible_type: 'profil_entreprise',
      cible_id: pr.id,
      details: `Profil actif défini sur ${pr.nom} (${pr.code})`,
    });
    res.json(pr);
  }
);

bureauRouter.post(
  '/profils/:id/dupliquer',
  checkPage('profils'),
  (req: AdminReq, res) => {
    if (req.adminUser?.role === 'lecture_seule') {
      res.status(403).json({ detail: 'Action non autorisée en lecture seule.' });
      return;
    }
    const src = store.profils_entreprise.find((x) => x.id === Number(req.params.id));
    if (!src) {
      res.status(404).json({ detail: 'Profil entreprise introuvable.' });
      return;
    }
    const id = store.nextId('profils_entreprise');
    const copy: ProfilEntreprise = {
      ...src,
      id,
      code: `${src.code}_COPIE_${id}`,
      nom: `${src.nom} (Copie)`,
      est_defaut: 0,
      actif: 1,
      date_creation: new Date().toISOString().replace('T', ' ').slice(0, 19),
    };
    store.profils_entreprise.push(copy);
    ajouterAudit({
      action: 'DUPLICATION_PROFIL_ENTREPRISE',
      utilisateur: req.adminUser!.nom_complet,
      cible_type: 'profil_entreprise',
      cible_id: id,
      details: `Dupliqué depuis ${src.code} vers ${copy.code}`,
    });
    res.status(201).json(copy);
  }
);

bureauRouter.delete(
  '/profils/:id',
  checkPage('profils'),
  (req: AdminReq, res) => {
    if (req.adminUser?.role === 'lecture_seule') {
      res.status(403).json({ detail: 'Action non autorisée en lecture seule.' });
      return;
    }
    const idx = store.profils_entreprise.findIndex(
      (x) => x.id === Number(req.params.id)
    );
    if (idx === -1) {
      res.status(404).json({ detail: 'Profil entreprise introuvable.' });
      return;
    }
    const pr = store.profils_entreprise[idx];
    if (pr.est_defaut === 1) {
      res.status(400).json({
        detail: 'Impossible de supprimer le profil actif par défaut.',
      });
      return;
    }
    if (store.profils_entreprise.length <= 1) {
      res.status(400).json({
        detail: 'Au moins un profil entreprise doit être conservé.',
      });
      return;
    }
    store.profils_entreprise.splice(idx, 1);
    ajouterAudit({
      action: 'SUPPRESSION_PROFIL_ENTREPRISE',
      utilisateur: req.adminUser!.nom_complet,
      cible_type: 'profil_entreprise',
      cible_id: pr.id,
      details: `${pr.nom} (${pr.code})`,
    });
    res.json({ ok: true });
  }
);

bureauRouter.get('/prospects', checkPage('prospects_vendeurs'), (_req, res) => {
  res.json(
    store.prospects_clients.map((p) => ({
      ...p,
      vendeur_nom: store.vendeurs.find((v) => v.id === p.vendeur_id)?.nom || '',
    }))
  );
});

bureauRouter.get('/pointages', checkPage('portail_suivi'), (_req, res) => {
  res.json(
    store.tournee_pointages
      .map((pt) => ({
        ...pt,
        vendeur_nom:
          store.vendeurs.find((v) => v.id === pt.vendeur_id)?.nom || '',
      }))
      .sort((a, b) => b.id - a.id)
  );
});

bureauRouter.get('/statistiques', checkPage('statistiques'), (_req, res) => {
  const ventesValides = store.bons_vente.filter((b) => b.statut !== 'Annulé');
  const achatsValides = store.bons_achat.filter((b) => b.statut !== 'Annulé');
  const valeurStock = store.produits
    .filter((p) => p.actif === 1)
    .reduce((acc, p) => acc + p.stock_actuel * (p.prix_moyen_pondere || p.prix_achat), 0);
  const topProduits = store.produits
    .map((p) => {
      const qteVendue = ventesValides.reduce(
        (acc, b) =>
          acc +
          b.lignes
            .filter((l) => l.produit_id === p.id)
            .reduce((s, l) => s + l.quantite, 0),
        0
      );
      const ca = ventesValides.reduce(
        (acc, b) =>
          acc +
          b.lignes
            .filter((l) => l.produit_id === p.id)
            .reduce((s, l) => s + l.total, 0),
        0
      );
      return { id: p.id, code: p.code, designation: p.designation, qte_vendue: qteVendue, ca };
    })
    .sort((a, b) => b.ca - a.ca);

  res.json({
    ca_total: ventesValides.reduce((acc, b) => acc + b.total, 0),
    achats_total: achatsValides.reduce((acc, b) => acc + b.total, 0),
    encaissements_total: store.versements_clients.reduce(
      (acc, v) => acc + v.montant,
      0
    ),
    creances_clients: store.clients.reduce((acc, c) => acc + c.solde, 0),
    dettes_fournisseurs: store.fournisseurs.reduce((acc, f) => acc + f.solde, 0),
    valeur_stock: Number(valeurStock.toFixed(2)),
    top_produits: topProduits,
  });
});

// ============================================================================
// MODULE RH - Employés
// ============================================================================

bureauRouter.get('/rh/employes', checkPage('rh_employes'), async (req, res) => {
  try {
    const pool = getPool();
    if (!pool) return res.status(503).json({ error: 'PostgreSQL requis' });

    const { search, statut, departement, page = 1, limit = 50 } = req.query;
    const offset = (Number(page) - 1) * Number(limit);

    let where = 'WHERE e.supprime_le IS NULL';
    const params: any[] = [];
    let paramIdx = 1;

    if (search) {
      where += ` AND (e.matricule ILIKE $${paramIdx} OR e.nom ILIKE $${paramIdx} OR e.prenom ILIKE $${paramIdx} OR e.email_professionnel ILIKE $${paramIdx})`;
      params.push(`%${search}%`);
      paramIdx++;
    }
    if (statut) {
      where += ` AND e.statut = $${paramIdx}`;
      params.push(statut);
      paramIdx++;
    }
    if (departement) {
      where += ` AND e.departement = $${paramIdx}`;
      params.push(departement);
      paramIdx++;
    }

    const countResult = await pool.query(`SELECT COUNT(*) FROM employes e ${where}`, params);
    const total = parseInt(countResult.rows[0].count);

    params.push(Number(limit), offset);
    const result = await pool.query(
      `SELECT e.*,
              m.nom AS manager_nom, m.prenom AS manager_prenom,
              u.username AS utilisateur_username
       FROM employes e
       LEFT JOIN employes m ON m.id = e.manager_id
       LEFT JOIN utilisateurs u ON u.id = e.utilisateur_id
       ${where}
       ORDER BY e.nom, e.prenom
       LIMIT $${paramIdx} OFFSET $${paramIdx + 1}`,
      params
    );

    res.json({ data: result.rows, total, page: Number(page), limit: Number(limit) });
  } catch (err) {
    console.error('[RH] Erreur liste employés:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

bureauRouter.get('/rh/employes/:id', checkPage('rh_employes'), async (req, res) => {
  try {
    const pool = getPool();
    if (!pool) return res.status(503).json({ error: 'PostgreSQL requis' });

    const result = await pool.query(
      `SELECT e.*,
              m.nom AS manager_nom, m.prenom AS manager_prenom,
              u.username AS utilisateur_username,
              u.role AS utilisateur_role
       FROM employes e
       LEFT JOIN employes m ON m.id = e.manager_id
       LEFT JOIN utilisateurs u ON u.id = e.utilisateur_id
       WHERE e.id = $1 AND e.supprime_le IS NULL`,
      [req.params.id]
    );

    if (result.rows.length === 0) return res.status(404).json({ error: 'Employé non trouvé' });

    const soldes = await pool.query(
      `SELECT sc.*, tc.code, tc.libelle, tc.couleur
       FROM soldes_conges sc
       JOIN types_conges tc ON tc.id = sc.type_conge_id
       WHERE sc.employe_id = $1 AND sc.annee = EXTRACT(YEAR FROM CURRENT_DATE)::int`,
      [req.params.id]
    );

    const pointages = await pool.query(
      `SELECT * FROM pointages
       WHERE employe_id = $1
       ORDER BY date_pointage DESC LIMIT 30`,
      [req.params.id]
    );

    const conges = await pool.query(
      `SELECT c.*, tc.code, tc.libelle, tc.couleur
       FROM conges c
       JOIN types_conges tc ON tc.id = c.type_conge_id
       WHERE c.employe_id = $1 AND c.statut IN ('En attente', 'Validé')
       ORDER BY c.date_debut DESC`,
      [req.params.id]
    );

    const avances = await pool.query(
      `SELECT a.*,
              COUNT(ec.id) FILTER (WHERE ec.statut IN ('A payer', 'En retard', 'Partielle')) AS echeances_restantes,
              COALESCE(SUM(ec.montant_total) FILTER (WHERE ec.statut IN ('A payer', 'En retard', 'Partielle')), 0) AS total_a_rembourser,
              COALESCE(SUM(ec.montant_paye) FILTER (WHERE ec.statut = 'Payee'), 0) AS total_rembourse
       FROM avances_employes a
       LEFT JOIN echeances_avance ec ON ec.avance_id = a.id
       WHERE a.employe_id = $1 AND a.supprime_le IS NULL
       GROUP BY a.id
       ORDER BY a.date_demande DESC`,
      [req.params.id]
    );

    const echeances = await pool.query(
      `SELECT ec.*, a.numero AS avance_numero, a.type AS avance_type
       FROM echeances_avance ec
       JOIN avances_employes a ON a.id = ec.avance_id
       WHERE ec.employe_id = $1
       ORDER BY ec.date_echeance`,
      [req.params.id]
    );

    const variables_paie = await pool.query(
      `SELECT * FROM variables_paie
       WHERE employe_id = $1
       ORDER BY periode DESC, code`,
      [req.params.id]
    );

    res.json({
      ...result.rows[0],
      soldes_conges: soldes.rows,
      pointages: pointages.rows,
      conges: conges.rows,
      avances: avances.rows,
      echeances: echeances.rows,
      variables_paie: variables_paie.rows
    });
  } catch (err) {
    console.error('[RH] Erreur détail employé:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

bureauRouter.post('/rh/employes', checkPage('rh_employes'), async (req: AdminReq, res) => {
  try {
    const pool = getPool();
    if (!pool) return res.status(503).json({ error: 'PostgreSQL requis' });

    const {
      matricule, utilisateur_id, civilite, nom, prenom, nom_jeune_fille,
      date_naissance, lieu_naissance, nationalite, sexe, situation_familiale,
      nombre_enfants, adresse, code_postal, ville, pays, telephone,
      telephone_urgence, email_personnel, email_professionnel,
      numero_securite_sociale, num_cnas, num_casnos, rib, banque,
      date_embauche, date_fin_essai, date_fin_contrat, type_contrat, statut,
      poste, departement, service, manager_id, coefficient,
      categorie_professionnelle, convention_collective,
      salaire_base, prime_anciennete, prime_responsabilite, prime_autre,
      avantages_nature, mode_paiement, jour_paiement
    } = req.body;

    if (!matricule || !nom || !prenom || !date_embauche || !poste || !type_contrat) {
      return res.status(400).json({ error: 'Champs obligatoires manquants' });
    }

    const result = await pool.query(
      `INSERT INTO employes (
        matricule, utilisateur_id, civilite, nom, prenom, nom_jeune_fille,
        date_naissance, lieu_naissance, nationalite, sexe, situation_familiale,
        nombre_enfants, adresse, code_postal, ville, pays, telephone,
        telephone_urgence, email_personnel, email_professionnel,
        numero_securite_sociale, num_cnas, num_casnos, rib, banque,
        date_embauche, date_fin_essai, date_fin_contrat, type_contrat, statut,
        poste, departement, service, manager_id, coefficient,
        categorie_professionnelle, convention_collective,
        salaire_base, prime_anciennete, prime_responsabilite, prime_autre,
        avantages_nature, mode_paiement, jour_paiement,
        cree_par
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$37,$38,$39,$40,$41,$42,$43,$44,$45)
      RETURNING *`,
      [matricule, utilisateur_id, civilite || 'M.', nom, prenom, nom_jeune_fille,
        date_naissance, lieu_naissance, nationalite || 'Algérienne', sexe, situation_familiale || 'Célibataire',
        nombre_enfants || 0, adresse, code_postal, ville, pays || 'Algérie', telephone,
        telephone_urgence, email_personnel, email_professionnel,
        numero_securite_sociale, num_cnas, num_casnos, rib, banque,
        date_embauche, date_fin_essai, date_fin_contrat, type_contrat, statut || 'Actif',
        poste, departement, service, manager_id, coefficient || 100,
        categorie_professionnelle, convention_collective,
        salaire_base || 0, prime_anciennete || 0, prime_responsabilite || 0, prime_autre || 0,
        avantages_nature, mode_paiement || 'Virement', jour_paiement || 28,
        req.adminUser?.id]
    );

    await pool.query(
      `INSERT INTO soldes_conges (employe_id, annee, type_conge_id, acquis, reporte)
       SELECT $1, EXTRACT(YEAR FROM CURRENT_DATE)::int, id,
              CASE WHEN code = 'ANN' THEN 30 ELSE 0 END, 0
       FROM types_conges WHERE actif = true`,
      [result.rows[0].id]
    );

    res.status(201).json(result.rows[0]);
  } catch (err: any) {
    if (err.code === '23505') return res.status(409).json({ error: 'Matricule déjà utilisé' });
    console.error('[RH] Erreur création employé:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

bureauRouter.put('/rh/employes/:id', checkPage('rh_employes'), async (req: AdminReq, res) => {
  try {
    const pool = getPool();
    if (!pool) return res.status(503).json({ error: 'PostgreSQL requis' });

    const allowedFields = [
      'civilite', 'nom', 'prenom', 'nom_jeune_fille', 'date_naissance', 'lieu_naissance',
      'nationalite', 'sexe', 'situation_familiale', 'nombre_enfants', 'adresse', 'code_postal',
      'ville', 'pays', 'telephone', 'telephone_urgence', 'email_personnel', 'email_professionnel',
      'numero_securite_sociale', 'num_cnas', 'num_casnos', 'rib', 'banque',
      'date_fin_essai', 'date_fin_contrat', 'type_contrat', 'statut', 'poste', 'departement',
      'service', 'manager_id', 'coefficient', 'categorie_professionnelle', 'convention_collective',
      'salaire_base', 'prime_anciennete', 'prime_responsabilite', 'prime_autre',
      'avantages_nature', 'mode_paiement', 'jour_paiement', 'notes'
    ];

    const updates: string[] = [];
    const values: any[] = [];
    let paramIdx = 1;

    for (const field of allowedFields) {
      if (req.body[field] !== undefined) {
        updates.push(`${field} = $${paramIdx}`);
        values.push(req.body[field]);
        paramIdx++;
      }
    }

    if (updates.length === 0) return res.status(400).json({ error: 'Aucun champ à modifier' });

    updates.push(`modifie_par = $${paramIdx}`);
    values.push(req.adminUser?.id);
    paramIdx++;
    updates.push(`modifie_le = now()`);

    values.push(req.params.id);

    const result = await pool.query(
      `UPDATE employes SET ${updates.join(', ')} WHERE id = $${paramIdx} AND supprime_le IS NULL RETURNING *`,
      values
    );

    if (result.rows.length === 0) return res.status(404).json({ error: 'Employé non trouvé' });
    res.json(result.rows[0]);
  } catch (err) {
    console.error('[RH] Erreur modification employé:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

bureauRouter.delete('/rh/employes/:id', checkPage('rh_employes'), async (req: AdminReq, res) => {
  try {
    const pool = getPool();
    if (!pool) return res.status(503).json({ error: 'PostgreSQL requis' });

    const result = await pool.query(
      `UPDATE employes SET supprime_le = now(), modifie_par = $1, modifie_le = now()
       WHERE id = $2 AND supprime_le IS NULL RETURNING id`,
      [req.adminUser?.id, req.params.id]
    );

    if (result.rows.length === 0) return res.status(404).json({ error: 'Employé non trouvé' });
    res.json({ success: true });
  } catch (err) {
    console.error('[RH] Erreur suppression employé:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// Types de congés
bureauRouter.get('/rh/types-conges', checkPage('rh_conges'), async (_req, res) => {
  try {
    const pool = getPool();
    if (!pool) return res.status(503).json({ error: 'PostgreSQL requis' });
    const result = await pool.query('SELECT * FROM types_conges WHERE actif = true ORDER BY ordre');
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// Congés - Liste
bureauRouter.get('/rh/conges', checkPage('rh_conges'), async (req, res) => {
  try {
    const pool = getPool();
    if (!pool) return res.status(503).json({ error: 'PostgreSQL requis' });

    const { employe_id, statut, date_debut, date_fin, page = 1, limit = 50 } = req.query;
    const offset = (Number(page) - 1) * Number(limit);

    let where = 'WHERE 1=1';
    const params: any[] = [];
    let paramIdx = 1;

    if (employe_id) { where += ` AND c.employe_id = $${paramIdx}`; params.push(employe_id); paramIdx++; }
    if (statut) { where += ` AND c.statut = $${paramIdx}`; params.push(statut); paramIdx++; }
    if (date_debut) { where += ` AND c.date_fin >= $${paramIdx}`; params.push(date_debut); paramIdx++; }
    if (date_fin) { where += ` AND c.date_debut <= $${paramIdx}`; params.push(date_fin); paramIdx++; }

    const countResult = await pool.query(`SELECT COUNT(*) FROM conges c ${where}`, params);
    const total = parseInt(countResult.rows[0].count);

    params.push(Number(limit), offset);
    const result = await pool.query(
      `SELECT c.*, e.matricule, e.nom, e.prenom, e.poste, e.departement,
              tc.code AS type_code, tc.libelle AS type_libelle, tc.couleur,
              v.nom_complet AS valide_nom_complet
       FROM conges c
       JOIN employes e ON e.id = c.employe_id
       JOIN types_conges tc ON tc.id = c.type_conge_id
       LEFT JOIN utilisateurs v ON v.id = c.valide_par
       ${where}
       ORDER BY c.cree_le DESC
       LIMIT $${paramIdx} OFFSET $${paramIdx + 1}`,
      params
    );

    res.json({ data: result.rows, total, page: Number(page), limit: Number(limit) });
  } catch (err) {
    console.error('[RH] Erreur liste congés:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// Créer demande congé
bureauRouter.post('/rh/conges', checkPage('rh_conges'), async (req: AdminReq, res) => {
  try {
    const pool = getPool();
    if (!pool) return res.status(503).json({ error: 'PostgreSQL requis' });

    const { employe_id, type_conge_id, date_debut, date_fin, nombre_jours, motif, justificatif_url, remplacant_id } = req.body;

    if (!employe_id || !type_conge_id || !date_debut || !date_fin || !nombre_jours) {
      return res.status(400).json({ error: 'Champs obligatoires manquants' });
    }

    const typeConge = await pool.query('SELECT deductible_annuel FROM types_conges WHERE id = $1', [type_conge_id]);
    if (typeConge.rows[0]?.deductible_annuel) {
      const solde = await pool.query(
        `SELECT solde FROM soldes_conges
         WHERE employe_id = $1 AND type_conge_id = $2 AND annee = EXTRACT(YEAR FROM $3)::int`,
        [employe_id, type_conge_id, date_debut]
      );
      if (solde.rows[0] && Number(solde.rows[0].solde) < Number(nombre_jours)) {
        return res.status(400).json({ error: 'Solde de congés insuffisant' });
      }
    }

    // Convert empty/0 remplacant_id to NULL for FK constraint
    const remplacantId = remplacant_id && Number(remplacant_id) > 0 ? Number(remplacant_id) : null;

    const result = await pool.query(
      `INSERT INTO conges (employe_id, type_conge_id, date_debut, date_fin, nombre_jours, motif, justificatif_url, remplacant_id, cree_par)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [employe_id, type_conge_id, date_debut, date_fin, nombre_jours, motif, justificatif_url, remplacantId, req.adminUser?.id]
    );

    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error('[RH] Erreur création congé:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// Valider/Refuser congé
bureauRouter.put('/rh/conges/:id/valider', checkPage('rh_conges'), async (req: AdminReq, res) => {
  try {
    const pool = getPool();
    if (!pool) return res.status(503).json({ error: 'PostgreSQL requis' });

    const { action, motif_refus } = req.body;
    const congeId = req.params.id;

    if (!['valider', 'refuser'].includes(action)) {
      return res.status(400).json({ error: 'Action invalide' });
    }

    const conge = await pool.query('SELECT * FROM conges WHERE id = $1', [congeId]);
    if (conge.rows.length === 0) return res.status(404).json({ error: 'Congé non trouvé' });
    if (conge.rows[0].statut !== 'En attente') return res.status(400).json({ error: 'Congé déjà traité' });

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      if (action === 'valider') {
        await client.query(
          `UPDATE conges SET statut = 'Validé', valide_par = $1, valide_le = now() WHERE id = $2`,
          [req.adminUser?.id, congeId]
        );

        const tc = await client.query('SELECT deductible_annuel FROM types_conges WHERE id = (SELECT type_conge_id FROM conges WHERE id = $1)', [congeId]);
        if (tc.rows[0]?.deductible_annuel) {
          await client.query(
            `UPDATE soldes_conges SET pris = pris + $1, mis_a_jour_le = now()
             WHERE employe_id = $2 AND type_conge_id = (SELECT type_conge_id FROM conges WHERE id = $3)
             AND annee = EXTRACT(YEAR FROM (SELECT date_debut FROM conges WHERE id = $3))::int`,
            [conge.rows[0].nombre_jours, conge.rows[0].employe_id, congeId]
          );
        }
      } else {
        await client.query(
          `UPDATE conges SET statut = 'Refusé', valide_par = $1, valide_le = now(), motif_refus = $2 WHERE id = $3`,
          [req.adminUser?.id, motif_refus, congeId]
        );
      }

      await client.query('COMMIT');
      res.json({ success: true });
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  } catch (err) {
    console.error('[RH] Erreur validation congé:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// Pointages
bureauRouter.get('/rh/pointages', checkPage('rh_pointages'), async (req, res) => {
  try {
    const pool = getPool();
    if (!pool) return res.status(503).json({ error: 'PostgreSQL requis' });

    const { employe_id, date_debut, date_fin, page = 1, limit = 100 } = req.query;
    const offset = (Number(page) - 1) * Number(limit);

    let where = 'WHERE 1=1';
    const params: any[] = [];
    let paramIdx = 1;

    if (employe_id) { where += ` AND p.employe_id = $${paramIdx}`; params.push(employe_id); paramIdx++; }
    if (date_debut) { where += ` AND p.date_pointage >= $${paramIdx}`; params.push(date_debut); paramIdx++; }
    if (date_fin) { where += ` AND p.date_pointage <= $${paramIdx}`; params.push(date_fin); paramIdx++; }

    const countResult = await pool.query(`SELECT COUNT(*) FROM pointages p ${where}`, params);
    const total = parseInt(countResult.rows[0].count);

    params.push(Number(limit), offset);
    const result = await pool.query(
      `SELECT p.*, e.matricule, e.nom, e.prenom, e.poste
       FROM pointages p
       JOIN employes e ON e.id = p.employe_id
       ${where}
       ORDER BY p.date_pointage DESC, e.nom
       LIMIT $${paramIdx} OFFSET $${paramIdx + 1}`,
      params
    );

    res.json({ data: result.rows, total, page: Number(page), limit: Number(limit) });
  } catch (err) {
    console.error('[RH] Erreur liste pointages:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// Créer/Modifier pointage
bureauRouter.post('/rh/pointages', checkPage('rh_pointages'), async (req: AdminReq, res) => {
  try {
    const pool = getPool();
    if (!pool) return res.status(503).json({ error: 'PostgreSQL requis' });

    const { employe_id, date_pointage, heure_entree_matin, heure_sortie_matin,
            heure_entree_aprem, heure_sortie_aprem, heure_entree_nuit, heure_sortie_nuit,
            justificatif } = req.body;

    if (!employe_id || !date_pointage) {
      return res.status(400).json({ error: 'Employé et date obligatoires' });
    }

    const result = await pool.query(
      `INSERT INTO pointages (employe_id, date_pointage, heure_entree_matin, heure_sortie_matin,
        heure_entree_aprem, heure_sortie_aprem, heure_entree_nuit, heure_sortie_nuit, justificatif, cree_par)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT (employe_id, date_pointage) DO UPDATE SET
        heure_entree_matin = EXCLUDED.heure_entree_matin,
        heure_sortie_matin = EXCLUDED.heure_sortie_matin,
        heure_entree_aprem = EXCLUDED.heure_entree_aprem,
        heure_sortie_aprem = EXCLUDED.heure_sortie_aprem,
        heure_entree_nuit = EXCLUDED.heure_entree_nuit,
        heure_sortie_nuit = EXCLUDED.heure_sortie_nuit,
        justificatif = EXCLUDED.justificatif,
        modifie_par = EXCLUDED.modifie_par,
        modifie_le = now()
       RETURNING *`,
      [employe_id, date_pointage, heure_entree_matin, heure_sortie_matin,
       heure_entree_aprem, heure_sortie_aprem, heure_entree_nuit, heure_sortie_nuit,
       justificatif, req.adminUser?.id]
    );

    res.json(result.rows[0]);
  } catch (err) {
    console.error('[RH] Erreur pointage:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// Export paie
bureauRouter.get('/rh/export-paie/:periode', checkPage('rh_paie'), async (req, res) => {
  try {
    const pool = getPool();
    if (!pool) return res.status(503).json({ error: 'PostgreSQL requis' });

    const { periode } = req.params;
    const { format = 'json' } = req.query;

    const result = await pool.query(
      `SELECT * FROM v_paie_mensuelle WHERE periode = $1 ORDER BY nom, prenom`,
      [periode]
    );

    if (format === 'csv') {
      const headers = [
        'Matricule', 'Nom', 'Prénom', 'Poste', 'Département',
        'Salaire Base', 'Prime Ancienneté', 'Prime Responsabilité', 'Prime Autre',
        'Total Gains', 'Total Retenues', 'Total Cotisations', 'Net à Payer',
        'Mode Paiement', 'RIB', 'Banque'
      ];
      const rows = result.rows.map(r => [
        r.matricule, r.nom, r.prenom, r.poste, r.departement,
        r.salaire_base, r.prime_anciennete, r.prime_responsabilite, r.prime_autre,
        r.total_gains, r.total_retenues, r.total_cotisations, r.net_a_payer,
        r.mode_paiement, r.rib, r.banque
      ]);
      const csv = [headers.join(';'), ...rows.map(r => r.join(';'))].join('\n');
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="paie_${periode}.csv"`);
      return res.send(csv);
    }

    res.json(result.rows);
  } catch (err) {
    console.error('[RH] Erreur export paie:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// Dashboard RH - Stats
bureauRouter.get('/rh/dashboard', checkPage('rh_dashboard'), async (req, res) => {
  try {
    const pool = getPool();
    if (!pool) return res.status(503).json({ error: 'PostgreSQL requis' });

    const [
      totalEmployes,
      employesActifs,
      congesEnAttente,
      congesCeMois,
      pointagesAujourdhui,
      employesParDept,
      alertesPaie
    ] = await Promise.all([
      pool.query(`SELECT COUNT(*) FROM employes WHERE supprime_le IS NULL`),
      pool.query(`SELECT COUNT(*) FROM employes WHERE statut = 'Actif' AND supprime_le IS NULL`),
      pool.query(`SELECT COUNT(*) FROM conges WHERE statut = 'En attente'`),
      pool.query(`SELECT COUNT(*) FROM conges WHERE date_debut <= CURRENT_DATE + INTERVAL '30 days' AND date_fin >= CURRENT_DATE AND statut = 'Validé'`),
      pool.query(`SELECT COUNT(*) FROM pointages WHERE date_pointage = CURRENT_DATE`),
      pool.query(`SELECT departement, COUNT(*) as count FROM employes WHERE supprime_le IS NULL AND departement IS NOT NULL GROUP BY departement ORDER BY count DESC`),
      pool.query(`SELECT COUNT(*) FROM employes WHERE salaire_base = 0 AND statut = 'Actif' AND supprime_le IS NULL`)
    ]);

    res.json({
      totalEmployes: parseInt(totalEmployes.rows[0].count),
      employesActifs: parseInt(employesActifs.rows[0].count),
      congesEnAttente: parseInt(congesEnAttente.rows[0].count),
      congesCeMois: parseInt(congesCeMois.rows[0].count),
      pointagesAujourdhui: parseInt(pointagesAujourdhui.rows[0].count),
      employesParDept: employesParDept.rows,
      alertesPaie: parseInt(alertesPaie.rows[0].count)
    });
  } catch (err) {
    console.error('[RH] Erreur dashboard:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// ============================================================================
// MODULE RH - Avances / Prêts employés
// ============================================================================

// Liste avances
bureauRouter.get('/rh/avances', checkPage('rh_avances'), async (req, res) => {
  try {
    const pool = getPool();
    if (!pool) return res.status(503).json({ error: 'PostgreSQL requis' });

    const { employe_id, statut, page = 1, limit = 50 } = req.query;
    const offset = (Number(page) - 1) * Number(limit);

    let where = 'WHERE a.supprime_le IS NULL';
    const params: any[] = [];
    let paramIdx = 1;

    if (employe_id) { where += ` AND a.employe_id = $${paramIdx}`; params.push(employe_id); paramIdx++; }
    if (statut) { where += ` AND a.statut = $${paramIdx}`; params.push(statut); paramIdx++; }

    const countResult = await pool.query(`SELECT COUNT(*) FROM avances_employes a ${where}`, params);
    const total = parseInt(countResult.rows[0].count);

    params.push(Number(limit), offset);
    const result = await pool.query(
      `SELECT a.*, e.matricule, e.nom, e.prenom, e.poste, e.departement, e.salaire_base,
              COUNT(ec.id) FILTER (WHERE ec.statut = 'A payer') AS echeances_restantes,
              COALESCE(SUM(ec.montant_total) FILTER (WHERE ec.statut = 'A payer'), 0) AS total_a_rembourser
       FROM avances_employes a
       JOIN employes e ON e.id = a.employe_id
       LEFT JOIN echeances_avance ec ON ec.avance_id = a.id
       ${where}
       GROUP BY a.id, e.matricule, e.nom, e.prenom, e.poste, e.departement, e.salaire_base
       ORDER BY a.date_demande DESC
       LIMIT $${paramIdx} OFFSET $${paramIdx + 1}`,
      params
    );

    res.json({ data: result.rows, total, page: Number(page), limit: Number(limit) });
  } catch (err) {
    console.error('[RH] Erreur liste avances:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// Détail avance avec échéances
bureauRouter.get('/rh/avances/:id', checkPage('rh_avances'), async (req, res) => {
  try {
    const pool = getPool();
    if (!pool) return res.status(503).json({ error: 'PostgreSQL requis' });

    const avance = await pool.query(
      `SELECT a.*, e.matricule, e.nom, e.prenom, e.poste, e.departement, e.salaire_base, e.rib, e.banque,
              u1.nom_complet AS demande_par_nom, u2.nom_complet AS approuve_par_nom, u3.nom_complet AS verse_par_nom
       FROM avances_employes a
       JOIN employes e ON e.id = a.employe_id
       LEFT JOIN utilisateurs u1 ON u1.id = a.demande_par
       LEFT JOIN utilisateurs u2 ON u2.id = a.approuve_par
       LEFT JOIN utilisateurs u3 ON u3.id = a.verse_par
       WHERE a.id = $1 AND a.supprime_le IS NULL`,
      [req.params.id]
    );

    if (avance.rows.length === 0) return res.status(404).json({ error: 'Avance non trouvée' });

    const echeances = await pool.query(
      `SELECT * FROM echeances_avance WHERE avance_id = $1 ORDER BY numero_echeance`,
      [req.params.id]
    );

    res.json({ ...avance.rows[0], echeances: echeances.rows });
  } catch (err) {
    console.error('[RH] Erreur détail avance:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// Créer demande avance
bureauRouter.post('/rh/avances', checkPage('rh_avances'), async (req: AdminReq, res) => {
  try {
    const pool = getPool();
    if (!pool) return res.status(503).json({ error: 'PostgreSQL requis' });

    const {
      employe_id, type, montant_demande, montant_accorde, mode_remboursement,
      nombre_echeances, date_premiere_echeance, taux_interet, motif, notes
    } = req.body;

    if (!employe_id || !montant_demande || Number(montant_demande) <= 0) {
      return res.status(400).json({ error: 'Employé et montant requis' });
    }

    const result = await pool.query(
      `INSERT INTO avances_employes (
        employe_id, type, montant_demande, montant_accorde, mode_remboursement,
        nombre_echeances, date_premiere_echeance, taux_interet, motif, notes,
        demande_par, cree_par
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
      RETURNING *`,
      [employe_id, type || 'Avance', montant_demande, montant_accorde || montant_demande,
        mode_remboursement || 'Mensuel', nombre_echeances || 1, date_premiere_echeance,
        taux_interet || 0, motif, notes, req.adminUser?.id, req.adminUser?.id]
    );

    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error('[RH] Erreur création avance:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// Approuver/Refuser avance
bureauRouter.put('/rh/avances/:id/approuver', checkPage('rh_avances'), async (req: AdminReq, res) => {
  try {
    const pool = getPool();
    if (!pool) return res.status(503).json({ error: 'PostgreSQL requis' });

    const { action, montant_accorde, nombre_echeances, date_premiere_echeance, motif_refus } = req.body;
    const avanceId = req.params.id;

    if (!['approuver', 'refuser'].includes(action)) {
      return res.status(400).json({ error: 'Action invalide' });
    }

    const avance = await pool.query('SELECT * FROM avances_employes WHERE id = $1 AND supprime_le IS NULL', [avanceId]);
    if (avance.rows.length === 0) return res.status(404).json({ error: 'Avance non trouvée' });
    if (avance.rows[0].statut !== 'En attente') return res.status(400).json({ error: 'Avance déjà traitée' });

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      if (action === 'approuver') {
        const montantFinal = montant_accorde || avance.rows[0].montant_demande;
        const nbEcheances = nombre_echeances || avance.rows[0].nombre_echeances || 1;
        const datePremiere = date_premiere_echeance || avance.rows[0].date_premiere_echeance || new Date().toISOString().slice(0, 10);

        await client.query(
          `UPDATE avances_employes SET
            statut = 'Approuvee', montant_accorde = $1, nombre_echeances = $2,
            date_premiere_echeance = $3, approuve_par = $4, date_approbation = CURRENT_DATE
           WHERE id = $5`,
          [montantFinal, nbEcheances, datePremiere, req.adminUser?.id, avanceId]
        );

        // Générer les échéances
        await client.query('SELECT generer_echeances_avance($1, $2, $3, $4, $5, $6)',
          [avanceId, nbEcheances, montantFinal, datePremiere,
           avance.rows[0].mode_remboursement || 'Mensuel', avance.rows[0].taux_interet || 0]);
      } else {
        await client.query(
          `UPDATE avances_employes SET statut = 'Refusee', approuve_par = $1, date_approbation = CURRENT_DATE, motif_refus = $2 WHERE id = $3`,
          [req.adminUser?.id, motif_refus, avanceId]
        );
      }

      await client.query('COMMIT');
      res.json({ success: true });
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  } catch (err) {
    console.error('[RH] Erreur approbation avance:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// Verser avance (paiement effectif)
bureauRouter.put('/rh/avances/:id/verser', checkPage('rh_avances'), async (req: AdminReq, res) => {
  try {
    const pool = getPool();
    if (!pool) return res.status(503).json({ error: 'PostgreSQL requis' });

    const { montant_verse, date_versement, mode_paiement, reference } = req.body;
    const avanceId = req.params.id;

    const avance = await pool.query('SELECT * FROM avances_employes WHERE id = $1 AND supprime_le IS NULL', [avanceId]);
    if (avance.rows.length === 0) return res.status(404).json({ error: 'Avance non trouvée' });
    if (avance.rows[0].statut !== 'Approuvee') return res.status(400).json({ error: 'Avance non approuvée' });

    const montantVerse = montant_verse || avance.rows[0].montant_accorde || avance.rows[0].montant_demande;

    await pool.query(
      `UPDATE avances_employes SET
        statut = 'Versee', montant_verse = $1, date_versement = $2, verse_par = $3
       WHERE id = $4`,
      [montantVerse, date_versement || new Date().toISOString().slice(0, 10), req.adminUser?.id, avanceId]
    );

    // Créer mouvement de caisse si besoin
    if (mode_paiement) {
      const employe = await pool.query('SELECT nom, prenom FROM employes WHERE id = (SELECT employe_id FROM avances_employes WHERE id = $1)', [avanceId]);
      const employeNom = employe.rows[0] ? `${employe.rows[0].prenom} ${employe.rows[0].nom}` : 'Employé';

      const caisseId = (await pool.query('SELECT id FROM caisses WHERE actif = 1 AND est_defaut = 1 LIMIT 1')).rows[0]?.id;
      if (caisseId) {
        const { enregistrerMouvementCaisse } = await import('../caisse.ts');
        enregistrerMouvementCaisse({
          caisse_id: caisseId,
          sens: 'SORTIE',
          type_operation: 'AVANCE_EMPLOYE',
          montant: montantVerse,
          mode: mode_paiement,
          document_type: 'avance_employe',
          document_id: Number(avanceId),
          document_numero: avance.rows[0].numero,
          tiers_nom: employeNom,
          motif: `Avance versée: ${reference || avance.rows[0].motif || 'Avance sur salaire'}`,
          utilisateur: req.adminUser?.nom_complet || 'Bureau',
        });
      }
    }

    res.json({ success: true });
  } catch (err) {
    console.error('[RH] Erreur versement avance:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// Enregistrer remboursement d'échéance
bureauRouter.post('/rh/avances/echeances/:id/payer', checkPage('rh_avances'), async (req: AdminReq, res) => {
  try {
    const pool = getPool();
    if (!pool) return res.status(503).json({ error: 'PostgreSQL requis' });

    const { montant_paye, date_paiement, mode_paiement, reference, periode_paie } = req.body;
    const echeanceId = req.params.id;

    const echeance = await pool.query('SELECT * FROM echeances_avance WHERE id = $1', [echeanceId]);
    if (echeance.rows.length === 0) return res.status(404).json({ error: 'Échéance non trouvée' });

    const montantPayer = montant_paye || echeance.rows[0].montant_total;
    const nouveauStatut = montantPayer >= Number(echeance.rows[0].montant_total) ? 'Payee' : 'Partielle';

    await pool.query(
      `UPDATE echeances_avance SET
        statut = $1, date_paiement = $2, montant_paye = $3, mode_paiement = $4,
        reference_paiement = $5, periode_paie = $6, modifie_le = now()
       WHERE id = $7`,
      [nouveauStatut, date_paiement || new Date().toISOString().slice(0, 10), montantPayer,
       mode_paiement, reference, periode_paie, echeanceId]
    );

    // Mettre à jour montant remboursé sur l'avance
    await pool.query(
      `UPDATE avances_employes SET
        montant_rembourse = (SELECT COALESCE(SUM(montant_paye), 0) FROM echeances_avance WHERE avance_id = avances_employes.id),
        date_dernier_remboursement = $1
       WHERE id = (SELECT avance_id FROM echeances_avance WHERE id = $2)`,
      [date_paiement || new Date().toISOString().slice(0, 10), echeanceId]
    );

    // Si toute l'avance est remboursée, changer statut
    const avance = await pool.query(
      `SELECT a.id FROM avances_employes a
       LEFT JOIN echeances_avance ec ON ec.avance_id = a.id
       WHERE a.id = (SELECT avance_id FROM echeances_avance WHERE id = $1)
       GROUP BY a.id
       HAVING COUNT(ec.id) FILTER (WHERE ec.statut != 'Payee') = 0`,
      [echeanceId]
    );
    if (avance.rows.length > 0) {
      await pool.query(`UPDATE avances_employes SET statut = 'Rembourse' WHERE id = $1`, [avance.rows[0].id]);
    }

    res.json({ success: true });
  } catch (err) {
    console.error('[RH] Erreur paiement échéance:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// Échéances à payer pour une période (pour intégration paie)
bureauRouter.get('/rh/avances/echeances-a-payer/:periode', checkPage('rh_paie'), async (req, res) => {
  try {
    const pool = getPool();
    if (!pool) return res.status(503).json({ error: 'PostgreSQL requis' });

    const { periode } = req.params;
    const { employe_id } = req.query;

    let where = `WHERE ec.statut IN ('A payer', 'En retard', 'Partielle') AND ec.date_echeance <= (DATE_TRUNC('month', $1::date) + INTERVAL '1 month - 1 day')::date`;
    const params: any[] = [periode + '-01'];
    let paramIdx = 2;

    if (employe_id) { where += ` AND ec.employe_id = $${paramIdx}`; params.push(employe_id); paramIdx++; }

    const result = await pool.query(
      `SELECT ec.*, a.numero AS avance_numero, a.type AS avance_type,
              e.matricule, e.nom, e.prenom, e.poste
       FROM echeances_avance ec
       JOIN avances_employes a ON a.id = ec.avance_id
       JOIN employes e ON e.id = ec.employe_id
       ${where}
       ORDER BY e.nom, e.prenom, ec.numero_echeance`,
      params
    );

    res.json(result.rows);
  } catch (err) {
    console.error('[RH] Erreur échéances à payer:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// Dashboard avances - stats
bureauRouter.get('/rh/avances/dashboard/stats', checkPage('rh_dashboard'), async (req, res) => {
  try {
    const pool = getPool();
    if (!pool) return res.status(503).json({ error: 'PostgreSQL requis' });

    const [totalAvances, enAttente, approuvees, versees, aRembourser, enRetard] = await Promise.all([
      pool.query(`SELECT COUNT(*), COALESCE(SOLDE_RESTANT, 0) FROM avances_employes WHERE supprime_le IS NULL`),
      pool.query(`SELECT COUNT(*), COALESCE(SUM(montant_demande), 0) FROM avances_employes WHERE statut = 'En attente'`),
      pool.query(`SELECT COUNT(*), COALESCE(SUM(montant_accorde), 0) FROM avances_employes WHERE statut = 'Approuvee'`),
      pool.query(`SELECT COUNT(*), COALESCE(SUM(montant_verse), 0) FROM avances_employes WHERE statut = 'Versee'`),
      pool.query(`SELECT COUNT(*), COALESCE(SUM(solde_restant), 0) FROM avances_employes WHERE statut IN ('Versee', 'Rembourse') AND solde_restant > 0`),
      pool.query(`SELECT COUNT(*), COALESCE(SUM(montant_total - montant_paye), 0) FROM echeances_avance WHERE statut IN ('A payer', 'En retard') AND date_echeance < CURRENT_DATE`)
    ]);

    res.json({
      totalAvances: { count: parseInt(totalAvances.rows[0].count), montant: totalAvances.rows[0].sum || 0 },
      enAttente: { count: parseInt(enAttente.rows[0].count), montant: enAttente.rows[0].sum || 0 },
      approuvees: { count: parseInt(approuvees.rows[0].count), montant: approuvees.rows[0].sum || 0 },
      versees: { count: parseInt(versees.rows[0].count), montant: versees.rows[0].sum || 0 },
      aRembourser: { count: parseInt(aRembourser.rows[0].count), montant: aRembourser.rows[0].sum || 0 },
      enRetard: { count: parseInt(enRetard.rows[0].count), montant: enRetard.rows[0].sum || 0 }
    });
  } catch (err) {
    console.error('[RH] Erreur stats avances:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

bureauRouter.use(depotsCaissesRouter);
bureauRouter.use(bureauExtrasRouter);

// Stub any unmigrated desktop modules cleanly
bureauRouter.all('/*', (_req, res) => {
  res.status(501).json({ error: 'Not yet migrated' });
});
