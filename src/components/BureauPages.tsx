import React, { Suspense, lazy, useEffect, useState } from 'react';
import {
  Archive,
  Building2,
  CalendarClock,
  DollarSign,
  Download,
  Factory,
  FileCode2,
  FileSpreadsheet,
  Globe,
  Home,
  Inbox,
  MapPin,
  Package,
  Printer,
  Receipt,
  RefreshCw,
  ShoppingCart,
  Tag,
  Target,
  Upload,
  Users,
} from 'lucide-react';
import { apiFetch, fmtDA } from '../api.ts';
import type { ThemeKey } from '../api.ts';
import { useLanguage } from '../i18n.tsx';
import { RetoursPage, RetoursVendeursPage } from './RetoursPages.tsx';
import { VendeursPage, ChargementsPage } from './VendeursEtChargements.tsx';
import {
  VersementsPage,
  SituationsPage,
  MouvementsStockPage,
} from './FinancesEtStockPages.tsx';
import {
  UtilisateursPage,
  JournalAuditPage,
  ProfilDocsAndSystemSection,
} from './AdministrationPages.tsx';
import { DevisPage } from './DevisPage.tsx';
import { EcheancierRelancesPanel } from './EcheancierRelancesPage.tsx';
import { PosCaissePage, Ticket80mmModal } from './PosCaissePage.tsx';
import { RHEmployesPage } from './RHEmployesPage.tsx';
import { RHCongesPage } from './RHCongesPage.tsx';
import { RHPointagesPage } from './RHPointagesPage.tsx';
import { RHPaiePage } from './RHPaiePage.tsx';
import { RHAvancesPage } from './RHAvancesPage.tsx';
import { RHDashboardPage } from './RHDashboardPage.tsx';
const StatistiquesPage = lazy(() =>
  import('./StatistiquesEtAnalyse.tsx').then((m) => ({ default: m.StatistiquesPage }))
);
const ComptabilitePage = lazy(() =>
  import('./ComptabilitePage.tsx').then((m) => ({ default: m.ComptabilitePage }))
);
const PeriodesVerrouilleesPage = lazy(() =>
  import('./PeriodesVerrouilleesPage.tsx').then((m) => ({ default: m.PeriodesVerrouilleesPage }))
);
const ImportProduitsModal = lazy(() =>
  import('./ImportProduitsModal.tsx').then((m) => ({ default: m.ImportProduitsModal }))
);
import { BonPrintModal, montantEnLettresDA } from './EnterprisePrintModal.tsx';
import { DepotsPage, CaissesPage } from './DepotsCaissesPages.tsx';

function downloadTextFile(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

const UNITES_STANDARD = [
  'Pcs',
  'carton',
  'kg',
  'g',
  'L',
  'mL',
  'boîte',
  'fardeau',
  'pack',
  'sac',
  'palette',
];

const TYPES_PROFIL = [
  { value: 'complet', label: 'Complet (Toutes fonctionnalités)' },
  { value: 'gros', label: 'Grossiste / Distributeur' },
  { value: 'detail', label: 'Détaillant / Comptoir' },
  { value: 'simple', label: 'Simplifié' },
  { value: 'export', label: 'Facturation & Export' },
];

const FORMES_JURIDIQUES = [
  'SARL',
  'EURL',
  'SPA',
  'SNC',
  'Personne Physique',
  'Auto-Entrepreneur',
  'Autre',
];

export function BureauPageContent({
  pageKey,
  token,
  userRole,
  onNavigate,
  themeKey,
  onChangeTheme,
}: {
  pageKey: string;
  token: string;
  userRole?: string;
  onNavigate: (key: string) => void;
  themeKey?: ThemeKey;
  onChangeTheme?: (k: ThemeKey) => void;
}) {
  const { t: translate } = useLanguage();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [confirmKey, setConfirmKey] = useState<string | null>(null);
  const [reapproSuggestions, setReapproSuggestions] = useState<any>(null);
  const [showReapproSuggestions, setShowReapproSuggestions] = useState(false);
  const [loadingReapproSuggestions, setLoadingReapproSuggestions] = useState(false);

  // Produits filters & referentiels
  const [unitFilter, setUnitFilter] = useState('Tous');
  const [sortBy, setSortBy] = useState('Désignation');
  const [showArchived, setShowArchived] = useState(false);
  const [fournisseursList, setFournisseursList] = useState<any[]>([]);
  const [marquesList, setMarquesList] = useState<string[]>([]);
  const [panneauMarque, setPanneauMarque] = useState(false);
  const [nouvelleMarque, setNouvelleMarque] = useState('');
  const [marquesGerees, setMarquesGerees] = useState<
    { id: number; nom: string; nb_produits: number }[]
  >([]);
  const [renomId, setRenomId] = useState<number | null>(null);
  const [renomVal, setRenomVal] = useState('');
  const [marqueMsg, setMarqueMsg] = useState<string | null>(null);

  const chargerMarques = async () => {
    try {
      const liste = await apiFetch<{ id: number; nom: string; nb_produits: number }[]>(
        '/api/bureau/produits/marques',
        { token }
      );
      setMarquesGerees(liste);
      setMarquesList(liste.map((m) => m.nom));
    } catch (err) {
      setMarqueMsg(err instanceof Error ? err.message : 'Erreur de chargement des marques.');
    }
  };
  const [unitesList, setUnitesList] = useState<string[]>(UNITES_STANDARD);
  const [mvtProdFilter, setMvtProdFilter] = useState<number | null>(null);

  // Produit Create / Edit Modal
  const [showProdModal, setShowProdModal] = useState(false);
  const [showImportProdModal, setShowImportProdModal] = useState(false);
  const [editingProdId, setEditingProdId] = useState<number | null>(null);
  const [lotModalProd, setLotModalProd] = useState<any>(null);
  const [lotModalData, setLotModalData] = useState<any>(null);
  const [lotForm, setLotForm] = useState({
    depot_id: '',
    numero_lot: '',
    date_expiration: '',
    quantite: '',
  });
  const [uniteChoice, setUniteChoice] = useState('carton');
  const [uniteCustom, setUniteCustom] = useState('');
  const [margePct, setMargePct] = useState('25');
  const [prodForm, setProdForm] = useState({
    code: '',
    barcode: '',
    designation: '',
    marque: '',
    fournisseur: '',
    facteur_conversion: '12',
    prix_achat: '100',
    prix_super_gros: '115',
    prix_gros: '125',
    prix_detail: '135',
    prix_special: '110',
    stock_actuel: '100',
    stock_min: '20',
    tva: '19',
    suivi_lots: false,
    numero_lot: '',
    date_expiration: '',
  });

  // Ajustement stock modal
  const [ajustProd, setAjustProd] = useState<any>(null);
  const [ajustStockVal, setAjustStockVal] = useState('');
  const [ajustMotif, setAjustMotif] = useState('Inventaire physique');

  // Multi-Dépôts & Multi-Caisses state
  const [depotsList, setDepotsList] = useState<any[]>([]);
  const [caissesList, setCaissesList] = useState<any[]>([]);
  const [prodDepotId, setProdDepotId] = useState<number>(0);
  const [ajustDepotId, setAjustDepotId] = useState<number>(0);
  const [venteDepotId, setVenteDepotId] = useState<number>(0);
  const [venteCaisseId, setVenteCaisseId] = useState<number>(0);
  const [achatDepotId, setAchatDepotId] = useState<number>(0);
  const [cmdDepotId, setCmdDepotId] = useState<number>(0);
  const [detteCaisseId, setDetteCaisseId] = useState<number>(0);

  const getStockInDepot = (p: any, depId: number): number => {
    if (!p) return 0;
    if (depId && Array.isArray(p.stocks_par_depot) && p.stocks_par_depot.length > 0) {
      const entry = p.stocks_par_depot.find((s: any) => Number(s.depot_id) === Number(depId));
      return entry ? Number(entry.quantite || 0) : 0;
    }
    return Number(p.stock_actuel || 0);
  };

  // Tiers Create / Edit + Dette / Solde initial Modal
  const [showTiersModal, setShowTiersModal] = useState(false);
  const [editingTiersId, setEditingTiersId] = useState<number | null>(null);
  const [tiersForm, setTiersForm] = useState({
    code: '',
    nom: '',
    tel: '',
    adresse: '',
    email: '',
    ville: '',
    nif: '',
    nis: '',
    rc: '',
    ai: '',
    niveau_prix: 'detail',
    portail_actif: true,
    password: '',
    plafond_credit: '0',
    bloquer_si_depasse: false,
    delai_approvisionnement_jours: '7',
  });
  const [clientsDepasseOnly, setClientsDepasseOnly] = useState(false);
  const [detteTiers, setDetteTiers] = useState<{ kind: 'client' | 'fournisseur'; item: any } | null>(null);
  const [detteForm, setDetteForm] = useState({
    mode: 'solde_initial' as 'solde_initial' | 'remboursement',
    montant: '',
    mode_reglement: 'Espèces',
    motif: '',
  });

  // Bons Vente / Comptoir / Bons Achat state & modals
  const [bvClientFilter, setBvClientFilter] = useState('Tous');
  const [bvStatutFilter, setBvStatutFilter] = useState<'Tous' | 'Validé' | 'Annulé' | 'Payé' | 'Crédit'>('Tous');
  const [bvDateStart, setBvDateStart] = useState('');
  const [bvDateEnd, setBvDateEnd] = useState('');
  const [detailBon, setDetailBon] = useState<any>(null);
  const [printBon, setPrintBon] = useState<{ bon: any; kind: 'vente' | 'achat' } | null>(null);
  const [bonLivraisonProfil, setBonLivraisonProfil] = useState<any>(null);
  const [ticketBon, setTicketBon] = useState<any>(null);
  const [detailCmd, setDetailCmd] = useState<any>(null);

  const [showVenteModal, setShowVenteModal] = useState(false);
  const [editingVenteId, setEditingVenteId] = useState<number | null>(null);
  const [isComptoir, setIsComptoir] = useState(false);
  const [venteModalError, setVenteModalError] = useState<string | null>(null);
  const [ventePrintAfterSave, setVentePrintAfterSave] = useState(false);
  const [venteDate, setVenteDate] = useState(new Date().toISOString().slice(0, 10));
  const [venteDateEcheance, setVenteDateEcheance] = useState('');
  const [venteBarcode, setVenteBarcode] = useState('');
  const [showQuickClient, setShowQuickClient] = useState(false);
  const [quickClientForm, setQuickClientForm] = useState({ nom: '', tel: '' });
  const [venteClients, setVenteClients] = useState<any[]>([]);
  const [venteProduits, setVenteProduits] = useState<any[]>([]);
  const [venteClientId, setVenteClientId] = useState<number>(1);
  const [venteVerse, setVenteVerse] = useState<string>('0');
  const [venteModeRegl, setVenteModeRegl] = useState('Espèces');
  const [venteRemiseType, setVenteRemiseType] = useState<'aucune' | 'montant' | 'pourcentage'>('aucune');
  const [venteRemiseVal, setVenteRemiseVal] = useState('0');
  const [venteRemiseMotif, setVenteRemiseMotif] = useState('');
  const [venteObs, setVenteObs] = useState('');
  const [venteForcerPlafond, setVenteForcerPlafond] = useState(false);
  const [venteEditingBon, setVenteEditingBon] = useState<any>(null);
  const [cmdForcerPlafond, setCmdForcerPlafond] = useState(false);
  const [venteLignes, setVenteLignes] = useState<
    {
      produit_id: number;
      quantite: number;
      prix_unitaire: number;
      remise: number;
      niveau_prix: string;
      mode_unite?: 'piece' | 'colis';
    }[]
  >([]);

  const [showAchatModal, setShowAchatModal] = useState(false);
  const [editingAchatId, setEditingAchatId] = useState<number | null>(null);
  const [achatDate, setAchatDate] = useState(new Date().toISOString().slice(0, 10));
  const [achatFournisseurs, setAchatFournisseurs] = useState<any[]>([]);
  const [achatFournId, setAchatFournId] = useState<number>(1);
  const [achatObs, setAchatObs] = useState('');
  const [achatLignes, setAchatLignes] = useState<
    {
      produit_id: number;
      quantite: number;
      prix_unitaire: number;
      mode_unite?: 'piece' | 'colis';
      numero_lot?: string;
      date_expiration?: string;
    }[]
  >([]);

  // Factures tabs & modals
  const [facturesTab, setFacturesTab] = useState<'liste' | 'echeancier'>('liste');
  const [detailFacture, setDetailFacture] = useState<any>(null);
  const [editFacture, setEditFacture] = useState<any>(null);
  const [editFacForm, setEditFacForm] = useState({
    date_facture: '',
    date_echeance: '',
    tva: '19',
    statut: 'Émise',
    observations: '',
  });
  const [showNewFacModal, setShowNewFacModal] = useState(false);
  const [unbilledBons, setUnbilledBons] = useState<any[]>([]);
  const [newFacForm, setNewFacForm] = useState({
    bon_vente_id: 0,
    date_facture: new Date().toISOString().slice(0, 10),
    tva: '19',
    date_echeance: '',
    observations: '',
  });
  const [avoirFacture, setAvoirFacture] = useState<any>(null);
  const [avoirForm, setAvoirForm] = useState({
    date_facture: new Date().toISOString().slice(0, 10),
    motif: 'Erreur de facturation / Retour total',
    annuler_bon: false,
  });

  // Prospects & Suivi portail filters
  const [prospectStatutFilter, setProspectStatutFilter] = useState('Tous');
  const [suiviTab, setSuiviTab] = useState<'commandes' | 'tournee'>('commandes');

  const [sitType, setSitType] = useState<'client' | 'fournisseur'>('client');
  const [sitTiersId, setSitTiersId] = useState<number>(0);

  const [psForm, setPsForm] = useState({
    client_id: 0,
    produit_id: 0,
    prix_special: '',
  });

  const [palForm, setPalForm] = useState({
    produit_id: 0,
    niveau: 'gros',
    qte_min: '',
    prix: '',
  });

  // Profils Entreprise state & modal
  const [activeProfil, setActiveProfil] = useState<any>(null);
  const [profilTypeFilter, setProfilTypeFilter] = useState('Tous');
  const [profilStatutFilter, setProfilStatutFilter] = useState('Tous');
  const [showProfilModal, setShowProfilModal] = useState(false);
  const [editingProfilId, setEditingProfilId] = useState<number | null>(null);
  const [profilModalTab, setProfilModalTab] = useState<'general' | 'fiscal' | 'docs'>('general');
  const [confirmDeleteProfilId, setConfirmDeleteProfilId] = useState<number | null>(null);
  const [profilForm, setProfilForm] = useState({
    code: '',
    nom: '',
    type_profil: 'complet',
    forme_juridique: 'SARL',
    activite: '',
    capital_social: '',
    adresse: '',
    ville: '',
    code_postal: '',
    telephone: '',
    telephone2: '',
    email: '',
    site_web: '',
    nif: '',
    nis: '',
    nrc: '',
    art_imp: '',
    banque: '',
    rib: '',
    devise: 'DA',
    tva_defaut: '19',
    prefixe_bv: 'BV',
    prefixe_facture: 'FAC',
    pied_page: '',
    logo_data: '' as string | null,
    est_defaut: false,
    actif: true,
  });

  const loadPage = async (archivedOverride?: boolean) => {
    const delegatedPages = [
      'retours',
      'retours_vendeur',
      'vendeurs',
      'chargements',
      'statistiques',
      'versements',
      'situations',
      'mouvements_stock',
      'depots',
      'caisses',
      'utilisateurs',
      'journal_audit',
      'devis',
      'pos_caisse',
      'comptabilite',
      'periodes',
    ];
    if (delegatedPages.includes(pageKey)) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    const incArch = archivedOverride ?? showArchived;
    try {
      if (pageKey === 'dashboard') {
        setData(await apiFetch('/api/bureau/dashboard', { token }));
      } else if (pageKey === 'produits') {
        const [prods, fourns, refs] = await Promise.all([
          apiFetch(`/api/bureau/produits${incArch ? '?inactifs=1' : ''}`, { token }),
          apiFetch<any[]>('/api/bureau/fournisseurs', { token }).catch(() => []),
          apiFetch<{ marques: string[]; unites: string[] }>('/api/bureau/produits/referentiels', {
            token,
          }).catch(() => ({ marques: [], unites: UNITES_STANDARD })),
        ]);
        setData(prods);
        setFournisseursList(fourns);
        setMarquesList(refs.marques || []);
        setUnitesList(refs.unites?.length ? refs.unites : UNITES_STANDARD);
      } else if (pageKey === 'grille_prix') {
        const [prods, ps, pal, cls] = await Promise.all([
          apiFetch('/api/bureau/produits', { token }),
          apiFetch('/api/bureau/prix-speciaux', { token }),
          apiFetch('/api/bureau/prix-paliers', { token }),
          apiFetch('/api/bureau/clients', { token }),
        ]);
        setData({ prods, ps, pal, cls });
      } else if (pageKey === 'clients') {
        setData(await apiFetch('/api/bureau/clients', { token }));
      } else if (pageKey === 'fournisseurs') {
        setData(await apiFetch('/api/bureau/fournisseurs', { token }));
      } else if (pageKey === 'prospects_vendeurs') {
        setData(await apiFetch('/api/bureau/prospects', { token }));
      } else if (pageKey === 'bons_vente') {
        setData(await apiFetch('/api/bureau/bons-vente', { token }));
      } else if (pageKey === 'bons_achat') {
        setData(await apiFetch('/api/bureau/bons-achat', { token }));
      } else if (pageKey === 'factures') {
        setData(await apiFetch('/api/bureau/factures', { token }));
      } else if (pageKey === 'cmd_portail') {
        setData(await apiFetch('/api/bureau/commandes-portail', { token }));
      } else if (pageKey === 'portail_suivi') {
        const [pointages, commandes] = await Promise.all([
          apiFetch<any[]>('/api/bureau/pointages', { token }),
          apiFetch<any[]>('/api/bureau/commandes-prospects', { token }).catch(() => []),
        ]);
        setData({ pointages, commandes });
      } else if (pageKey === 'profils') {
        const list = await apiFetch<any[]>('/api/bureau/profils', { token });
        setData(list);
        setActiveProfil(list.find((p) => p.est_defaut === 1) || list[0] || null);
      } else if (pageKey === 'echeancier') {
        setData({ standalone: true });
      } else {
        setData({ unmigrated: true });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur chargement');
    } finally {
      setLoading(false);
    }
  };

  const chargerSuggestionsReappro = async () => {
    setLoadingReapproSuggestions(true);
    try {
      const suggestions = await apiFetch<any>(
        '/api/bureau/reapprovisionnement/suggestions',
        { token }
      );
      setReapproSuggestions(suggestions);
      setShowReapproSuggestions(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur de chargement des suggestions');
    } finally {
      setLoadingReapproSuggestions(false);
    }
  };

  const chargerDepotsEtCaisses = async () => {
    const [deps, caiss] = await Promise.all([
      apiFetch<any[]>('/api/bureau/depots', { token }).catch(() => []),
      apiFetch<any[]>('/api/bureau/caisses', { token }).catch(() => []),
    ]);
    const depsActifs = (Array.isArray(deps) ? deps : []).filter((d) => d.actif === 1);
    const caissActives = (Array.isArray(caiss) ? caiss : []).filter((c) => c.actif === 1);
    setDepotsList(depsActifs);
    setCaissesList(caissActives);
    const defDep = depsActifs.find((d) => d.est_principal === 1) || depsActifs[0];
    const defCaiss = caissActives.find((c) => c.est_defaut === 1) || caissActives[0];
    if (defDep) {
      setProdDepotId((prev) => (depsActifs.some((d) => d.id === prev) ? prev : defDep.id));
      setAjustDepotId((prev) => (depsActifs.some((d) => d.id === prev) ? prev : defDep.id));
      setVenteDepotId((prev) => (depsActifs.some((d) => d.id === prev) ? prev : defDep.id));
      setAchatDepotId((prev) => (depsActifs.some((d) => d.id === prev) ? prev : defDep.id));
      setCmdDepotId((prev) => (depsActifs.some((d) => d.id === prev) ? prev : defDep.id));
    }
    if (defCaiss) {
      setVenteCaisseId((prev) => (caissActives.some((c) => c.id === prev) ? prev : defCaiss.id));
      setDetteCaisseId((prev) => (caissActives.some((c) => c.id === prev) ? prev : defCaiss.id));
    }
    return { depsActifs, caissActives, defDep, defCaiss };
  };

  useEffect(() => {
    apiFetch('/api/bureau/profil-actif', { token })
      .then((p) => setActiveProfil(p))
      .catch(() => {});
    apiFetch<{ profil?: any }>('/api/bureau/profil-document/bon_livraison', { token })
      .then((res) => {
        if (res?.profil) setBonLivraisonProfil(res.profil);
      })
      .catch(() => {});
    chargerDepotsEtCaisses();
  }, [token]);

  useEffect(() => {
    setMessage(null);
    setError(null);
    setSearch('');
    setConfirmKey(null);
    setConfirmDeleteProfilId(null);
    loadPage();
    chargerDepotsEtCaisses();
  }, [pageKey, token, mvtProdFilter]);

  const openNewProduit = () => {
    setEditingProdId(null);
    setUniteChoice('carton');
    setUniteCustom('');
    const defDep = depotsList.find((d) => d.est_principal === 1) || depotsList[0];
    if (defDep) setProdDepotId(defDep.id);
    setProdForm({
      code: '',
      barcode: '',
      designation: '',
      marque: '',
      fournisseur: fournisseursList[0]?.nom || '',
      facteur_conversion: '12',
      prix_achat: '100',
      prix_super_gros: '115',
      prix_gros: '125',
      prix_detail: '135',
      prix_special: '110',
      stock_actuel: '100',
      stock_min: '20',
      tva: '19',
      suivi_lots: false,
      numero_lot: '',
      date_expiration: '',
    });
    setShowProdModal(true);
  };

  const openEditProduit = (p: any) => {
    setEditingProdId(p.id);
    const u = p.unite || 'Pcs';
    if (UNITES_STANDARD.includes(u)) {
      setUniteChoice(u);
      setUniteCustom('');
    } else {
      setUniteChoice('Autre...');
      setUniteCustom(u);
    }
    setProdForm({
      code: p.code || '',
      barcode: p.barcode || '',
      designation: p.designation || '',
      marque: p.marque || '',
      fournisseur: p.fournisseur || '',
      facteur_conversion: String(p.facteur_conversion ?? 1),
      prix_achat: String(p.prix_achat ?? 0),
      prix_super_gros: String(p.prix_super_gros ?? 0),
      prix_gros: String(p.prix_gros ?? 0),
      prix_detail: String(p.prix_detail ?? p.prix_vente ?? 0),
      prix_special: String(p.prix_special ?? 0),
      stock_actuel: String(p.stock_actuel ?? 0),
      stock_min: String(p.stock_min ?? 0),
      tva: String(p.tva ?? 19),
      suivi_lots: Boolean(p.suivi_lots),
      numero_lot: '',
      date_expiration: '',
    });
    setShowProdModal(true);
  };

  const ouvrirLotsProduit = async (p: any) => {
    try {
      const details = await apiFetch<any>(`/api/bureau/produits/${p.id}/lots`, { token });
      setLotModalData(details);
      setLotModalProd(p);
      setLotForm({
        depot_id: String(
          details.stocks.find((s: any) => s.quantite_a_affecter > 0)?.depot_id ||
            details.stocks[0]?.depot_id ||
            ''
        ),
        numero_lot: '',
        date_expiration: '',
        quantite: '',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur de chargement des lots');
    }
  };

  const affecterLotProduit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lotModalProd) return;
    try {
      await apiFetch(`/api/bureau/produits/${lotModalProd.id}/lots`, {
        method: 'POST',
        token,
        body: JSON.stringify({
          ...lotForm,
          depot_id: Number(lotForm.depot_id),
          quantite: Number(lotForm.quantite),
        }),
      });
      setMessage(`Lot ${lotForm.numero_lot} affecté à ${lotModalProd.designation}.`);
      await ouvrirLotsProduit(lotModalProd);
      await loadPage();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur d’affectation du lot');
    }
  };

  const appliquerMargeSurPrixAchat = () => {
    const pa = Number(prodForm.prix_achat || 0);
    const pct = Number(margePct || 0);
    if (pa <= 0) return;
    const pv = (pa * (1 + pct / 100)).toFixed(2);
    setProdForm((prev) => ({
      ...prev,
      prix_detail: pv,
      prix_gros: (pa * (1 + (pct * 0.75) / 100)).toFixed(2),
      prix_super_gros: (pa * (1 + (pct * 0.5) / 100)).toFixed(2),
    }));
  };

  const submitProduit = async (e: React.FormEvent) => {
    e.preventDefault();
    const uniteFinale =
      uniteChoice === 'Autre...'
        ? uniteCustom.trim() || 'Pcs'
        : uniteChoice;
    try {
      const payload: any = {
        ...prodForm,
        unite: uniteFinale,
        ...(editingProdId ? {} : { depot_id: prodDepotId || undefined }),
      };
      if (editingProdId) {
        await apiFetch(`/api/bureau/produits/${editingProdId}`, {
          method: 'PUT',
          token,
          body: JSON.stringify(payload),
        });
        setMessage('Produit modifié avec succès.');
      } else {
        await apiFetch('/api/bureau/produits', {
          method: 'POST',
          token,
          body: JSON.stringify(payload),
        });
        setMessage('Produit ajouté au catalogue.');
      }
      setShowProdModal(false);
      await loadPage();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur produit');
    }
  };

  const exportProduitsCsv = (rows: any[]) => {
    const header = [
      'Code',
      'Code Barre',
      'Désignation',
      'Marque',
      'Unité',
      'Facteur',
      'Prix Achat',
      'PMP',
      'Prix Vente',
      'TVA',
      'Stock',
      'Stock Min',
    ].join(';');
    const lines = rows.map((p) =>
      [
        p.code,
        p.barcode || '',
        `"${(p.designation || '').replace(/"/g, '""')}"`,
        p.marque || '',
        p.unite,
        p.facteur_conversion,
        p.prix_achat,
        p.prix_moyen_pondere,
        p.prix_detail || p.prix_vente,
        p.tva,
        p.stock_actuel,
        p.stock_min,
      ].join(';')
    );
    const blob = new Blob([[header, ...lines].join('\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `inventaire_produits_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const prixPourClientEtProduit = (clientId: number, prod: any): number => {
    const cl = venteClients.find((c) => c.id === clientId);
    const niv = cl?.niveau_prix || 'detail';
    if (niv === 'super_gros' && prod.prix_super_gros > 0)
      return prod.prix_super_gros;
    if (niv === 'gros' && prod.prix_gros > 0) return prod.prix_gros;
    if (niv === 'special' && prod.prix_special > 0) return prod.prix_special;
    return prod.prix_detail || prod.prix_vente || 0;
  };

  const prixParNiveau = (prod: any, niveau: string, clientId: number): number => {
    if (niveau === 'super_gros' && prod.prix_super_gros > 0) return prod.prix_super_gros;
    if (niveau === 'gros' && prod.prix_gros > 0) return prod.prix_gros;
    if (niveau === 'special' && prod.prix_special > 0) return prod.prix_special;
    if (niveau === 'detail' && (prod.prix_detail > 0 || prod.prix_vente > 0))
      return prod.prix_detail || prod.prix_vente;
    return prixPourClientEtProduit(clientId, prod);
  };

  const openNewVente = async (comptoir = false) => {
    const [cls, prods, dc] = await Promise.all([
      apiFetch<any[]>('/api/bureau/clients', { token }),
      apiFetch<any[]>('/api/bureau/produits', { token }),
      chargerDepotsEtCaisses(),
    ]);
    setVenteClients(cls);
    setVenteProduits(prods);
    if (dc.defDep) setVenteDepotId(dc.defDep.id);
    if (dc.defCaiss) setVenteCaisseId(dc.defCaiss.id);
    setEditingVenteId(null);
    setIsComptoir(comptoir);
    setVenteModalError(null);
    setVentePrintAfterSave(comptoir);
    setVenteDate(new Date().toISOString().slice(0, 10));
    setVenteDateEcheance('');
    setVenteBarcode('');
    setShowQuickClient(false);
    const defaultClient = comptoir
      ? cls.find((c) => c.code === 'CLT-COMPTOIR')?.id || cls[0]?.id || 1
      : cls.find((c) => c.code !== 'CLT-COMPTOIR')?.id || cls[0]?.id || 1;
    setVenteClientId(defaultClient);
    const firstProd = prods[0];
    const pu = firstProd ? prixParNiveau(firstProd, 'client', defaultClient) : 0;
    const firstTtc = Number((pu * (1 + Number(firstProd?.tva || 0) / 100)).toFixed(2));
    setVenteVerse(comptoir ? String(firstTtc) : '0');
    setVenteModeRegl('Espèces');
    setVenteRemiseType('aucune');
    setVenteRemiseVal('0');
    setVenteRemiseMotif('');
    setVenteObs(comptoir ? 'Vente comptoir' : '');
    setVenteForcerPlafond(false);
    setVenteEditingBon(null);
    setVenteLignes(
      firstProd
        ? [
            {
              produit_id: firstProd.id,
              quantite: 1,
              prix_unitaire: pu,
              remise: 0,
              niveau_prix: 'client',
              mode_unite: 'piece',
            },
          ]
        : []
    );
    setShowVenteModal(true);
  };

  const openEditVente = async (bon: any) => {
    const [cls, prods, dc] = await Promise.all([
      apiFetch<any[]>('/api/bureau/clients', { token }),
      apiFetch<any[]>('/api/bureau/produits', { token }),
      chargerDepotsEtCaisses(),
    ]);
    setVenteClients(cls);
    setVenteProduits(prods);
    setVenteDepotId(Number(bon.depot_id || dc.defDep?.id || 0));
    setVenteCaisseId(Number(bon.caisse_id || dc.defCaiss?.id || 0));
    setEditingVenteId(bon.id);
    setVenteEditingBon(bon);
    setVenteModalError(null);
    setVentePrintAfterSave(false);
    setVenteForcerPlafond(false);
    setIsComptoir(false);
    setVenteDate(bon.date_bon || new Date().toISOString().slice(0, 10));
    setVenteDateEcheance(bon.date_echeance || '');
    setVenteBarcode('');
    setShowQuickClient(false);
    setVenteClientId(bon.client_id);
    setVenteVerse(String(bon.montant_verse || 0));
    setVenteModeRegl(bon.mode_reglement || 'Espèces');
    setVenteRemiseType(bon.remise_type || 'aucune');
    setVenteRemiseVal(String(bon.remise_valeur || 0));
    setVenteRemiseMotif(bon.remise_motif || '');
    setVenteObs(bon.observations || '');
    setVenteLignes(
      (bon.lignes || []).map((l: any) => ({
        produit_id: l.produit_id,
        quantite: l.quantite,
        prix_unitaire: l.prix_unitaire,
        remise: l.remise || 0,
        niveau_prix: l.niveau_prix || 'client',
        mode_unite: 'piece',
      }))
    );
    setShowVenteModal(true);
  };

  const openNewAchat = async () => {
    const [fourns, prods, dc] = await Promise.all([
      apiFetch<any[]>('/api/bureau/fournisseurs', { token }),
      apiFetch<any[]>('/api/bureau/produits', { token }),
      chargerDepotsEtCaisses(),
    ]);
    setAchatFournisseurs(fourns);
    setVenteProduits(prods);
    if (dc.defDep) setAchatDepotId(dc.defDep.id);
    setEditingAchatId(null);
    setAchatDate(new Date().toISOString().slice(0, 10));
    setAchatFournId(fourns[0]?.id || 1);
    setAchatObs('');
    setAchatLignes(
      prods[0]
        ? [
            {
              produit_id: prods[0].id,
              quantite: 1,
              prix_unitaire: prods[0].prix_achat,
              mode_unite:
                Number(prods[0].facteur_conversion || 1) > 1 ? 'colis' : 'piece',
              numero_lot: '',
              date_expiration: '',
            },
          ]
        : []
    );
    setShowAchatModal(true);
  };

  const openEditAchat = async (ba: any) => {
    const [fourns, prods, dc] = await Promise.all([
      apiFetch<any[]>('/api/bureau/fournisseurs', { token }),
      apiFetch<any[]>('/api/bureau/produits', { token }),
      chargerDepotsEtCaisses(),
    ]);
    setAchatFournisseurs(fourns);
    setVenteProduits(prods);
    setAchatDepotId(Number(ba.depot_id || dc.defDep?.id || 0));
    setEditingAchatId(ba.id);
    setAchatDate(ba.date_bon || new Date().toISOString().slice(0, 10));
    setAchatFournId(ba.fournisseur_id);
    setAchatObs(ba.observations || '');
    setAchatLignes(
      (ba.lignes || []).map((l: any) => ({
        produit_id: l.produit_id,
        quantite: l.quantite,
        prix_unitaire: l.prix_unitaire,
        mode_unite: 'piece',
        numero_lot: l.numero_lot || '',
        date_expiration: l.date_expiration || '',
      }))
    );
    setShowAchatModal(true);
  };

  const submitVente = async (e: React.FormEvent) => {
    e.preventDefault();
    setVenteModalError(null);
    try {
      const lignesConverties = venteLignes
        .map((l) => {
          const prod = venteProduits.find((x) => x.id === l.produit_id);
          const facteur = Math.max(1, Number(prod?.facteur_conversion || 1));
          const qtePieces =
            l.mode_unite === 'colis' && facteur > 1
              ? Number((Number(l.quantite || 0) * facteur).toFixed(4))
              : Number(l.quantite || 0);
          return {
            produit_id: l.produit_id,
            quantite: qtePieces,
            prix_unitaire: Number(l.prix_unitaire || 0),
            remise: Number(l.remise || 0),
            niveau_prix: l.niveau_prix || 'client',
          };
        })
        .filter((l) => l.quantite > 0);

      if (lignesConverties.length === 0) {
        setVenteModalError('Ajoutez au moins une ligne avec une quantité supérieure à 0.');
        return;
      }

      const payload = {
        client_id: venteClientId,
        date_bon: venteDate,
        date_echeance: venteDateEcheance || null,
        montant_verse: Number(venteVerse || 0),
        mode_reglement: venteModeRegl,
        remise_type: venteRemiseType,
        remise_valeur: Number(venteRemiseVal || 0),
        remise_motif: venteRemiseMotif,
        observations: venteObs,
        forcer_plafond: venteForcerPlafond,
        depot_id: venteDepotId || undefined,
        caisse_id: venteCaisseId || undefined,
        lignes: lignesConverties,
      };
      if (editingVenteId) {
        const res = await apiFetch<any>(`/api/bureau/bons-vente/${editingVenteId}`, {
          method: 'PUT',
          token,
          body: JSON.stringify(payload),
        });
        setMessage(
          `Bon de vente modifié avec recalcul du stock et du solde.${
            res?.credit_warning ? ` ⚠️ ${res.credit_warning}` : ''
          }`
        );
      } else {
        const res = await apiFetch<any>('/api/bureau/bons-vente', {
          method: 'POST',
          token,
          body: JSON.stringify(payload),
        });
        setMessage(
          `Bon de vente enregistré avec mise à jour du stock et du solde.${
            res?.credit_warning ? ` ⚠️ ${res.credit_warning}` : ''
          }`
        );
        if (ventePrintAfterSave && res) {
          const cl = venteClients.find((c) => c.id === venteClientId);
          setTicketBon({
            ...res,
            client_nom: res.client_nom || cl?.nom || 'Client',
          });
        }
      }
      setShowVenteModal(false);
      await loadPage();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur vente';
      setVenteModalError(msg);
      setError(msg);
    }
  };

  const submitAchat = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const lignesConverties = achatLignes.map((l) => {
        const prod = venteProduits.find((x) => x.id === l.produit_id);
        const facteur = Math.max(1, Number(prod?.facteur_conversion || 1));
        const qtePieces =
          l.mode_unite === 'colis'
            ? Number((Number(l.quantite || 0) * facteur).toFixed(4))
            : Number(l.quantite || 0);
        return {
          produit_id: l.produit_id,
          quantite: qtePieces,
          prix_unitaire: Number(l.prix_unitaire || 0),
          numero_lot: l.numero_lot || '',
          date_expiration: l.date_expiration || '',
        };
      });
      const payload = {
        fournisseur_id: achatFournId,
        date_bon: achatDate,
        observations: achatObs,
        depot_id: achatDepotId || undefined,
        lignes: lignesConverties,
      };
      if (editingAchatId) {
        await apiFetch(`/api/bureau/bons-achat/${editingAchatId}`, {
          method: 'PUT',
          token,
          body: JSON.stringify(payload),
        });
        setMessage("Bon d'achat modifié.");
      } else {
        await apiFetch('/api/bureau/bons-achat', {
          method: 'POST',
          token,
          body: JSON.stringify(payload),
        });
        setMessage("Bon d'achat validé (stock et PMP recalculés).");
      }
      setShowAchatModal(false);
      await loadPage();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur achat');
    }
  };

  const submitTiers = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const base =
        pageKey === 'clients' ? '/api/bureau/clients' : '/api/bureau/fournisseurs';
      const bodyPayload =
        pageKey === 'clients'
          ? {
              ...tiersForm,
              plafond_credit: Math.max(0, Number(tiersForm.plafond_credit || 0)),
              bloquer_si_depasse: tiersForm.bloquer_si_depasse ? 1 : 0,
            }
          : {
              ...tiersForm,
              delai_approvisionnement_jours: Number(
                tiersForm.delai_approvisionnement_jours || 7
              ),
            };
      if (editingTiersId) {
        await apiFetch(`${base}/${editingTiersId}`, {
          method: 'PUT',
          token,
          body: JSON.stringify(bodyPayload),
        });
        setMessage('Fiche mise à jour.');
      } else {
        await apiFetch(base, {
          method: 'POST',
          token,
          body: JSON.stringify(bodyPayload),
        });
        setMessage('Fiche enregistrée.');
      }
      setShowTiersModal(false);
      await loadPage();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur enregistrement');
    }
  };

  const openNewProfil = () => {
    setEditingProfilId(null);
    setProfilModalTab('general');
    setProfilForm({
      code: '',
      nom: '',
      type_profil: 'complet',
      forme_juridique: 'SARL',
      activite: '',
      capital_social: '',
      adresse: '',
      ville: '',
      code_postal: '',
      telephone: '',
      telephone2: '',
      email: '',
      site_web: '',
      nif: '',
      nis: '',
      nrc: '',
      art_imp: '',
      banque: '',
      rib: '',
      devise: 'DA',
      tva_defaut: '19',
      prefixe_bv: 'BV',
      prefixe_facture: 'FAC',
      pied_page: '',
      logo_data: null,
      est_defaut: false,
      actif: true,
    });
    setShowProfilModal(true);
  };

  const openEditProfil = (pr: any) => {
    setEditingProfilId(pr.id);
    setProfilModalTab('general');
    setProfilForm({
      code: pr.code || '',
      nom: pr.nom || '',
      type_profil: pr.type_profil || 'complet',
      forme_juridique: pr.forme_juridique || 'SARL',
      activite: pr.activite || '',
      capital_social: pr.capital_social || '',
      adresse: pr.adresse || '',
      ville: pr.ville || '',
      code_postal: pr.code_postal || '',
      telephone: pr.telephone || '',
      telephone2: pr.telephone2 || '',
      email: pr.email || '',
      site_web: pr.site_web || '',
      nif: pr.nif || '',
      nis: pr.nis || '',
      nrc: pr.nrc || '',
      art_imp: pr.art_imp || '',
      banque: pr.banque || '',
      rib: pr.rib || '',
      devise: pr.devise || 'DA',
      tva_defaut: String(pr.tva_defaut ?? 19),
      prefixe_bv: pr.prefixe_bv || 'BV',
      prefixe_facture: pr.prefixe_facture || 'FAC',
      pied_page: pr.pied_page || '',
      logo_data: pr.logo_data || null,
      est_defaut: pr.est_defaut === 1,
      actif: pr.actif !== 0,
    });
    setShowProfilModal(true);
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1500000) {
      setError('Le logo ne doit pas dépasser 1,5 Mo.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setProfilForm((prev) => ({
        ...prev,
        logo_data: typeof reader.result === 'string' ? reader.result : null,
      }));
    };
    reader.readAsDataURL(file);
  };

  const submitProfil = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        ...profilForm,
        tva_defaut: Number(profilForm.tva_defaut || 19),
        actif: profilForm.actif ? 1 : 0,
        est_defaut: profilForm.est_defaut ? 1 : 0,
      };
      if (editingProfilId) {
        await apiFetch(`/api/bureau/profils/${editingProfilId}`, {
          method: 'PUT',
          token,
          body: JSON.stringify(payload),
        });
        setMessage('Profil entreprise mis à jour.');
      } else {
        await apiFetch('/api/bureau/profils', {
          method: 'POST',
          token,
          body: JSON.stringify(payload),
        });
        setMessage('Nouveau profil entreprise créé.');
      }
      setShowProfilModal(false);
      await loadPage();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur profil entreprise');
    }
  };

  const activerProfilDefaut = async (pr: any) => {
    try {
      await apiFetch(`/api/bureau/profils/${pr.id}/defaut`, {
        method: 'POST',
        token,
      });
      setMessage(`Profil "${pr.nom}" défini comme profil actif par défaut.`);
      await loadPage();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur activation');
    }
  };

  const dupliquerProfil = async (pr: any) => {
    try {
      await apiFetch(`/api/bureau/profils/${pr.id}/dupliquer`, {
        method: 'POST',
        token,
      });
      setMessage(`Profil "${pr.nom}" dupliqué.`);
      await loadPage();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur duplication');
    }
  };

  const toggleActifProfil = async (pr: any) => {
    try {
      await apiFetch(`/api/bureau/profils/${pr.id}`, {
        method: 'PUT',
        token,
        body: JSON.stringify({ actif: pr.actif === 1 ? 0 : 1 }),
      });
      setMessage(pr.actif === 1 ? 'Profil désactivé.' : 'Profil réactivé.');
      await loadPage();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur statut');
    }
  };

  const supprimerProfil = async (id: number) => {
    try {
      await apiFetch(`/api/bureau/profils/${id}`, {
        method: 'DELETE',
        token,
      });
      setConfirmDeleteProfilId(null);
      setMessage('Profil supprimé.');
      await loadPage();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur suppression');
    }
  };

  // Filtered & sorted products
  const produitsAffiches =
    pageKey === 'produits' && Array.isArray(data)
      ? data
          .filter((p: any) => (showArchived ? p.actif === 0 : p.actif === 1))
          .filter(
            (p: any) =>
              unitFilter === 'Tous' ||
              (p.unite || '').toLowerCase().includes(unitFilter.toLowerCase())
          )
          .filter(
            (p: any) =>
              !search ||
              p.designation.toLowerCase().includes(search.toLowerCase()) ||
              p.code.toLowerCase().includes(search.toLowerCase()) ||
              (p.barcode || '').toLowerCase().includes(search.toLowerCase()) ||
              (p.marque || '').toLowerCase().includes(search.toLowerCase())
          )
          .sort((a: any, b: any) => {
            if (sortBy === 'Stock') return a.stock_actuel - b.stock_actuel;
            if (sortBy === 'Prix Achat') return b.prix_achat - a.prix_achat;
            if (sortBy === 'Prix Vente') return b.prix_detail - a.prix_detail;
            return a.designation.localeCompare(b.designation);
          })
      : [];

  return (
    <div>
      {error && <div className="alert-box alert-error">{error}</div>}
      {message && <div className="alert-box alert-success">{message}</div>}
      {loading && <div className="page-subtitle">{translate("Chargement...")}</div>}

      {/* ── DASHBOARD ── */}
      {pageKey === 'dashboard' && data?.kpis && (
        <>
          <div className="page-header">
            <div>
              <h2 className="page-title">
                <Home size={20} strokeWidth={1.9} /> {" "}{translate("Tableau de Bord")}</h2>
              <p className="page-subtitle">{translate("Vue d'ensemble de votre activité")}</p>
            </div>
            <button className="btn" onClick={() => loadPage()}>
              <RefreshCw size={15} strokeWidth={1.8} /> {" "}{translate("Actualiser")}</button>
          </div>

          <div className="kpi-grid">
            <div className="card">
              <div className="kpi-label">
                <Package size={14} strokeWidth={1.8} /> {" "}{translate("Produits")}</div>
              <div className="kpi-value" style={{ color: 'var(--accent)' }}>
                {data.kpis.nb_produits}
              </div>
            </div>
            <div className="card">
              <div className="kpi-label">
                <Users size={14} strokeWidth={1.8} /> {" "}{translate("Clients")}</div>
              <div className="kpi-value" style={{ color: 'var(--green)' }}>
                {data.kpis.nb_clients}
              </div>
            </div>
            <div className="card">
              <div className="kpi-label">{translate("🏭 Fournisseurs")}</div>
              <div className="kpi-value" style={{ color: 'var(--orange)' }}>
                {data.kpis.nb_fournisseurs}
              </div>
            </div>
            <div className="card">
              <div className="kpi-label">{translate("🛒 Bons d'Achat")}</div>
              <div className="kpi-value" style={{ color: 'var(--accent)' }}>
                {data.kpis.nb_bons_achat}
              </div>
            </div>
            <div className="card">
              <div className="kpi-label">{translate("🏷️ Bons de Vente")}</div>
              <div className="kpi-value" style={{ color: 'var(--green)' }}>
                {data.kpis.nb_bons_vente}
              </div>
            </div>
            <div className="card">
              <div className="kpi-label">{translate("🧾 Factures")}</div>
              <div className="kpi-value" style={{ color: 'var(--accent)' }}>
                {data.kpis.nb_factures}
              </div>
            </div>
            <div className="card">
              <div className="kpi-label">{translate("💰 CA Ventes")}</div>
              <div className="kpi-value" style={{ color: 'var(--green)' }}>
                {fmtDA(data.kpis.ca_ventes)}
              </div>
            </div>
            <div className="card">
              <div className="kpi-label">{translate("📥 Total Achats")}</div>
              <div className="kpi-value" style={{ color: 'var(--orange)' }}>
                {fmtDA(data.kpis.total_achats)}
              </div>
            </div>
            <div className="card">
              <div className="kpi-label">{translate("⚠️ Alertes Stock")}</div>
              <div className="kpi-value" style={{ color: 'var(--red)' }}>
                {data.kpis.stock_alerte}
              </div>
            </div>
          </div>

          <h3 style={{ color: 'var(--orange)', marginBottom: 10 }}>
            {translate("⚠️ Alertes & Notifications")}</h3>
          {data.alertes?.length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {data.alertes.map((a: any) => {
                const f = a.facteur_conversion || 1;
                return (
                  <div
                    key={a.id}
                    className="card"
                    style={{
                      padding: '10px 14px',
                      color: 'var(--red)',
                      fontWeight: 600,
                    }}
                  >
                    📦 {a.designation} ({a.code}{translate(") — Stock:")}{' '}
                    {(a.stock_actuel / f).toFixed(1)} ({a.stock_actuel} {" "}{translate("pcs) / Min:")}{' '}
                    {(a.stock_min / f).toFixed(1)} ({a.stock_min} {" "}{translate("pcs)")}</div>
                );
              })}
            </div>
          ) : (
            <div className="card" style={{ color: 'var(--green)' }}>
              {translate("✅ Aucune alerte — Tous les stocks sont suffisants")}</div>
          )}
        </>
      )}

      {/* ── DÉLÉGATION VERS MODULES RESTAURÉS ── */}
      {pageKey === 'retours' && <RetoursPage token={token} />}
      {pageKey === 'retours_vendeur' && <RetoursVendeursPage token={token} />}
      {pageKey === 'vendeurs' && <VendeursPage token={token} />}
      {pageKey === 'chargements' && <ChargementsPage token={token} />}
      {pageKey === 'statistiques' && (
        <Suspense fallback={null}>
          <StatistiquesPage token={token} />
        </Suspense>
      )}
      {pageKey === 'versements' && <VersementsPage token={token} />}
      {pageKey === 'situations' && (
        <SituationsPage
          token={token}
          initialType={sitType}
          initialTiersId={sitTiersId}
        />
      )}
      {pageKey === 'mouvements_stock' && (
        <MouvementsStockPage
          token={token}
          mvtProdFilter={mvtProdFilter}
          onClearProdFilter={() => setMvtProdFilter(null)}
        />
      )}
      {pageKey === 'depots' && <DepotsPage token={token} userRole={userRole} />}
      {pageKey === 'caisses' && <CaissesPage token={token} userRole={userRole} />}
      {pageKey === 'utilisateurs' && <UtilisateursPage token={token} />}
      {pageKey === 'journal_audit' && <JournalAuditPage token={token} />}
      {pageKey === 'devis' && (
        <DevisPage token={token} userRole={userRole} onNavigate={onNavigate} />
      )}
      {pageKey === 'pos_caisse' && (
        <PosCaissePage token={token} userRole={userRole} onNavigate={onNavigate} />
      )}
      {pageKey === 'echeancier' && (
        <EcheancierRelancesPanel token={token} userRole={userRole} standaloneTitle />
      )}
      {pageKey === 'periodes' && (
        <Suspense fallback={null}>
          <PeriodesVerrouilleesPage token={token} userRole={userRole} />
        </Suspense>
      )}
      {pageKey === 'comptabilite' && (
        <Suspense fallback={null}>
          <ComptabilitePage token={token} />
        </Suspense>
      )}

      {/* ── MODULE RH ── */}
      {pageKey === 'rh_dashboard' && (
        <RHDashboardPage token={token} />
      )}
      {pageKey === 'rh_employes' && (
        <RHEmployesPage token={token} />
      )}
      {pageKey === 'rh_conges' && (
        <RHCongesPage token={token} />
      )}
      {pageKey === 'rh_pointages' && (
        <RHPointagesPage token={token} />
      )}
      {pageKey === 'rh_paie' && (
        <RHPaiePage token={token} />
      )}
      {pageKey === 'rh_avances' && (
        <RHAvancesPage token={token} />
      )}

      {/* ── PRODUITS ── */}
      {pageKey === 'produits' && Array.isArray(data) && (
        <>
          <div className="page-header">
            <h2 className="page-title">
              <Package size={20} strokeWidth={1.9} /> {" "}{translate("Gestion des Produits")}{" "}{showArchived ? '(Archivés)' : ''}
            </h2>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                className="btn btn-muted"
                onClick={() => exportProduitsCsv(produitsAffiches)}
              >
                <FileSpreadsheet size={15} strokeWidth={1.8} /> {" "}{translate("Export CSV")}</button>
              <button
                className="btn btn-muted"
                onClick={() => {
                  const rowsHtml = produitsAffiches
                    .map(
                      (p: any) =>
                        `<tr><td>${p.code}</td><td>${p.designation}</td><td>${p.marque || ''}</td><td>${p.unite}</td><td>${p.prix_achat}</td><td>${p.prix_detail}</td><td>${p.stock_actuel}</td></tr>`
                    )
                    .join('');
                  downloadTextFile(
                    `<!doctype html><html><head><meta charset="utf-8"><title>Catalogue Produits</title><style>body{font-family:Arial;padding:24px}table{width:100%;border-collapse:collapse}th,td{border:1px solid #ccc;padding:6px;font-size:12px}</style></head><body><h2>Catalogue Produits (${produitsAffiches.length})</h2><table><thead><tr><th>Code</th><th>Désignation</th><th>Marque</th><th>Unité</th><th>P. Achat</th><th>P. Détail</th><th>Stock</th></tr></thead><tbody>${rowsHtml}</tbody></table></body></html>`,
                    `catalogue_produits_${new Date().toISOString().slice(0, 10)}.html`,
                    'text/html;charset=utf-8;'
                  );
                }}
              >
                <FileCode2 size={15} strokeWidth={1.8} /> {" "}{translate("Export HTML")}</button>
              <button
                className="btn btn-muted"
                onClick={() => window.print()}
              >
                <Printer size={15} strokeWidth={1.8} /> {" "}{translate("Imprimer")}</button>
              <button
                className={`btn ${showArchived ? 'btn-orange' : 'btn-muted'}`}
                onClick={() => {
                  const next = !showArchived;
                  setShowArchived(next);
                  loadPage(next);
                }}
              >
                <Archive size={15} strokeWidth={1.8} /> {showArchived ? 'Voir Actifs' : 'Voir Archivés'}
              </button>
              {userRole !== 'lecture_seule' && (
                <button
                  className="btn"
                  onClick={() => setShowImportProdModal(true)}
                >
                  <Upload size={15} strokeWidth={1.8} /> {" "}{translate("Importer Excel/CSV")}</button>
              )}
              <button className="btn btn-green" onClick={openNewProduit}>
                {translate("+ Nouveau Produit")}</button>
            </div>
          </div>

          <div className="toolbar">
            <input
              className="input"
              style={{ width: 250 }}
              placeholder={translate("Rechercher code, barre, désignation, marque...")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <label style={{ color: 'var(--muted)', fontSize: 12 }}>
              {translate("Filtrer unité :")}</label>
            <select
              className="select"
              value={unitFilter}
              onChange={(e) => setUnitFilter(e.target.value)}
            >
              <option value="Tous">{translate("Tous")}</option>
              {unitesList.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
            <label style={{ color: 'var(--muted)', fontSize: 12 }}>
              {translate("Trier par :")}</label>
            <select
              className="select"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
            >
              <option value="Désignation">{translate("Désignation")}</option>
              <option value="Stock">{translate("Stock (croissant)")}</option>
              <option value="Prix Achat">{translate("Prix Achat")}</option>
              <option value="Prix Vente">{translate("Prix Vente")}</option>
            </select>
            <span style={{ color: 'var(--muted)' }}>
              {produitsAffiches.length} {" "}{translate("produit(s)")}</span>
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{translate("Code")}</th>
                  <th>{translate("Code Barre")}</th>
                  <th>{translate("Désignation")}</th>
                  <th>{translate("Marque")}</th>
                  <th>{translate("Unité")}</th>
                  <th>{translate("Facteur")}</th>
                  <th>{translate("P. Achat")}</th>
                  <th>{translate("PMP")}</th>
                  <th>{translate("S. Gros")}</th>
                  <th>{translate("Gros")}</th>
                  <th>{translate("Détail")}</th>
                  <th>{translate("TVA")}</th>
                  <th>{translate("Stock")}</th>
                  <th>{translate("Min")}</th>
                  <th>{translate("Actions")}</th>
                </tr>
              </thead>
              <tbody>
                {produitsAffiches.map((p: any) => (
                  <tr key={p.id}>
                    <td>{p.code}</td>
                    <td>{p.barcode || '—'}</td>
                    <td style={{ fontWeight: 600 }}>{p.designation}</td>
                    <td>{p.marque || '—'}</td>
                    <td>{p.unite}</td>
                    <td>{translate("x")}{p.facteur_conversion}</td>
                    <td>{fmtDA(p.prix_achat)}</td>
                    <td>{fmtDA(p.prix_moyen_pondere)}</td>
                    <td>{fmtDA(p.prix_super_gros)}</td>
                    <td>{fmtDA(p.prix_gros)}</td>
                    <td style={{ fontWeight: 700 }}>{fmtDA(p.prix_detail)}</td>
                    <td>{p.tva}%</td>
                    <td
                      style={{
                        fontWeight: 700,
                        color:
                          (p.stock_disponible ?? p.stock_actuel) <= p.stock_min
                            ? 'var(--red)'
                            : 'var(--green)',
                      }}
                    >
                      {p.stock_actuel} {" "}{translate("pcs")}{Array.isArray(p.stocks_par_depot) && p.stocks_par_depot.length > 1 && (
                        <div style={{ fontSize: 10, fontWeight: 400, color: 'var(--muted)', marginTop: 2 }}>
                          {p.stocks_par_depot
                            .map((sd: any) => `${sd.depot_code || sd.depot_nom}: ${sd.quantite}`)
                            .join(' · ')}
                        </div>
                      )}
                      {Boolean(p.suivi_lots) && (
                        <div style={{ fontSize: 10, fontWeight: 500, color: 'var(--muted)' }}>
                          {translate("Vendable :")} {p.stock_disponible ?? 0}
                        </div>
                      )}
                    </td>
                    <td>{p.stock_min}</td>
                    <td style={{ display: 'flex', gap: 4, flexWrap: 'nowrap' }}>
                      {p.suivi_lots === 1 && (
                        <button
                          className="btn btn-orange"
                          style={{ padding: '4px 7px', fontSize: 11 }}
                          title={translate("Voir et affecter les lots")}
                          onClick={() => ouvrirLotsProduit(p)}
                        >
                          {translate("Lots")}
                        </button>
                      )}
                      <button
                        className="btn"
                        style={{ padding: '4px 7px', fontSize: 11 }}
                        title={translate("Modifier")}
                        onClick={() => openEditProduit(p)}
                      >
                        ✏
                      </button>
                      <button
                        className="btn btn-orange"
                        style={{ padding: '4px 7px', fontSize: 11 }}
                        title={translate("Ajuster Stock")}
                        onClick={() => {
                          const defDep = depotsList.find((d) => d.est_principal === 1) || depotsList[0];
                          const targetDepId = defDep ? defDep.id : ajustDepotId;
                          if (targetDepId) setAjustDepotId(targetDepId);
                          setAjustProd(p);
                          setAjustStockVal(String(getStockInDepot(p, targetDepId)));
                          setAjustMotif('Inventaire physique');
                        }}
                      >
                        ⚙
                      </button>
                      <button
                        className="btn btn-muted"
                        style={{ padding: '4px 7px', fontSize: 11 }}
                        title={translate("Mouvements de stock")}
                        onClick={() => {
                          setMvtProdFilter(p.id);
                          onNavigate('mouvements_stock');
                        }}
                      >
                        📋
                      </button>
                      {p.actif === 1 ? (
                        <button
                          className="btn btn-red"
                          style={{ padding: '4px 7px', fontSize: 11 }}
                          title={translate("Archiver")}
                          onClick={async () => {
                            await apiFetch(`/api/bureau/produits/${p.id}`, {
                              method: 'DELETE',
                              token,
                            });
                            setMessage(`${p.designation} archivé.`);
                            loadPage();
                          }}
                        >
                          🗑
                        </button>
                      ) : (
                        <>
                          <button
                            className="btn btn-green"
                            style={{ padding: '4px 7px', fontSize: 11 }}
                            title={translate("Restaurer")}
                            onClick={async () => {
                              await apiFetch(`/api/bureau/produits/${p.id}`, {
                                method: 'PUT',
                                token,
                                body: JSON.stringify({ actif: 1 }),
                              });
                              setMessage(`${p.designation} restauré.`);
                              loadPage();
                            }}
                          >
                            ♻
                          </button>
                          {confirmKey === `prod-def-${p.id}` ? (
                            <>
                              <button
                                className="btn btn-red"
                                style={{ padding: '4px 7px', fontSize: 11 }}
                                onClick={async () => {
                                  await apiFetch(`/api/bureau/produits/${p.id}/definitif`, {
                                    method: 'DELETE',
                                    token,
                                  });
                                  setConfirmKey(null);
                                  setMessage(`${p.designation} supprimé définitivement.`);
                                  loadPage();
                                }}
                              >
                                {translate("Confirmer")}</button>
                              <button
                                className="btn btn-muted"
                                style={{ padding: '4px 7px', fontSize: 11 }}
                                onClick={() => setConfirmKey(null)}
                              >
                                {translate("Non")}</button>
                            </>
                          ) : (
                            <button
                              className="btn btn-red"
                              style={{ padding: '4px 7px', fontSize: 11 }}
                              title={translate("Supprimer définitivement")}
                              onClick={() => setConfirmKey(`prod-def-${p.id}`)}
                            >
                              ⚠️
                            </button>
                          )}
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* ── GRILLE DES PRIX ── */}
      {pageKey === 'grille_prix' && data?.prods && (
        <>
          <div className="page-header">
            <h2 className="page-title">
              <DollarSign size={20} strokeWidth={1.9} /> {" "}{translate("Grille des Prix, Paliers & Prix Spéciaux")}</h2>
          </div>

          <div className="card" style={{ marginBottom: 16 }}>
            <h4 style={{ margin: '0 0 10px' }}>
              {translate("★ Attribuer un Prix Spécial Client")}</h4>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await apiFetch('/api/bureau/prix-speciaux', {
                  method: 'POST',
                  token,
                  body: JSON.stringify(psForm),
                });
                setMessage('Prix spécial enregistré.');
                loadPage();
              }}
              style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}
            >
              <select
                className="select"
                value={psForm.client_id}
                onChange={(e) =>
                  setPsForm({ ...psForm, client_id: Number(e.target.value) })
                }
                required
              >
                <option value={0}>{translate("Client...")}</option>
                {data.cls.map((c: any) => (
                  <option key={c.id} value={c.id}>
                    {c.nom} ({c.code})
                  </option>
                ))}
              </select>
              <select
                className="select"
                value={psForm.produit_id}
                onChange={(e) =>
                  setPsForm({ ...psForm, produit_id: Number(e.target.value) })
                }
                required
              >
                <option value={0}>{translate("Produit...")}</option>
                {data.prods.map((p: any) => (
                  <option key={p.id} value={p.id}>
                    {p.designation}
                  </option>
                ))}
              </select>
              <input
                type="number"
                className="input"
                placeholder={translate("Prix spécial (DA)")}
                value={psForm.prix_special}
                onChange={(e) =>
                  setPsForm({ ...psForm, prix_special: e.target.value })
                }
                required
              />
              <button className="btn btn-green" type="submit">
                {translate("+ Enregistrer")}</button>
            </form>
          </div>

          <div className="table-wrap" style={{ marginBottom: 16 }}>
            <table>
              <thead>
                <tr>
                  <th>{translate("Client")}</th>
                  <th>{translate("Produit")}</th>
                  <th>{translate("Prix Standard")}</th>
                  <th>{translate("Prix Spécial")}</th>
                  <th>{translate("Action")}</th>
                </tr>
              </thead>
              <tbody>
                {data.ps.map((ps: any) => (
                  <tr key={ps.id}>
                    <td>{ps.client_nom}</td>
                    <td>{ps.produit_designation}</td>
                    <td>{fmtDA(ps.prix_standard)}</td>
                    <td style={{ fontWeight: 700, color: 'var(--green)' }}>
                      {fmtDA(ps.prix_special)}
                    </td>
                    <td>
                      <button
                        className="btn btn-red"
                        onClick={async () => {
                          await apiFetch(`/api/bureau/prix-speciaux/${ps.id}`, {
                            method: 'DELETE',
                            token,
                          });
                          loadPage();
                        }}
                      >
                        {translate("Supprimer")}</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="card" style={{ marginBottom: 12 }}>
            <h4 style={{ margin: '0 0 10px' }}>{translate("📊 Paliers de Quantité")}</h4>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await apiFetch('/api/bureau/prix-paliers', {
                  method: 'POST',
                  token,
                  body: JSON.stringify(palForm),
                });
                setMessage('Palier ajouté.');
                loadPage();
              }}
              style={{
                display: 'flex',
                gap: 8,
                flexWrap: 'wrap',
                marginBottom: 12,
              }}
            >
              <select
                className="select"
                value={palForm.produit_id}
                onChange={(e) =>
                  setPalForm({ ...palForm, produit_id: Number(e.target.value) })
                }
                required
              >
                <option value={0}>{translate("Produit...")}</option>
                {data.prods.map((p: any) => (
                  <option key={p.id} value={p.id}>
                    {p.designation}
                  </option>
                ))}
              </select>
              <select
                className="select"
                value={palForm.niveau}
                onChange={(e) =>
                  setPalForm({ ...palForm, niveau: e.target.value })
                }
              >
                <option value="super_gros">{translate("Super Gros")}</option>
                <option value="gros">{translate("Gros")}</option>
                <option value="detail">{translate("Détail")}</option>
                <option value="special">{translate("Spécial")}</option>
              </select>
              <input
                type="number"
                className="input"
                placeholder={translate("Qté min (pièces)")}
                value={palForm.qte_min}
                onChange={(e) =>
                  setPalForm({ ...palForm, qte_min: e.target.value })
                }
                required
              />
              <input
                type="number"
                className="input"
                placeholder={translate("Prix palier (DA)")}
                value={palForm.prix}
                onChange={(e) =>
                  setPalForm({ ...palForm, prix: e.target.value })
                }
                required
              />
              <button className="btn" type="submit">
                {translate("+ Ajouter Palier")}</button>
            </form>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{translate("Produit")}</th>
                    <th>{translate("Niveau")}</th>
                    <th>{translate("À partir de")}</th>
                    <th>{translate("Prix")}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.pal.map((p: any) => (
                    <tr key={p.id}>
                      <td>{p.produit_designation}</td>
                      <td>{p.niveau.toUpperCase()}</td>
                      <td>{p.qte_min} {" "}{translate("pcs")}</td>
                      <td style={{ fontWeight: 700 }}>{fmtDA(p.prix)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* ── CLIENTS / FOURNISSEURS ── */}
      {(pageKey === 'clients' || pageKey === 'fournisseurs') &&
        Array.isArray(data) && (
          <>
            <div className="page-header">
              <h2 className="page-title">
                {pageKey === 'clients' ? (
                  <>
                    <Users size={20} strokeWidth={1.9} /> {" "}{translate("Clients")}</>
                ) : (
                  <>
                    <Factory size={20} strokeWidth={1.9} /> {" "}{translate("Fournisseurs")}</>
                )}
              </h2>
              <button
                className="btn btn-green"
                onClick={() => {
                  setEditingTiersId(null);
                  setTiersForm({
                    code: '',
                    nom: '',
                    tel: '',
                    adresse: '',
                    email: '',
                    ville: '',
                    nif: '',
                    nis: '',
                    rc: '',
                    ai: '',
                    niveau_prix: 'detail',
                    portail_actif: true,
                    password: '',
                    plafond_credit: '0',
                    bloquer_si_depasse: false,
                    delai_approvisionnement_jours: '7',
                  });
                  setShowTiersModal(true);
                }}
              >
                {translate("+ Nouveau")}{" "}{pageKey === 'clients' ? 'Client' : 'Fournisseur'}
              </button>
            </div>
            {pageKey === 'clients' && (() => {
              const nbDepasse = data.filter(
                (c: any) => Number(c.plafond_credit || 0) > 0 && Number(c.solde || 0) > Number(c.plafond_credit || 0)
              ).length;
              return nbDepasse > 0 ? (
                <div className="alert-box alert-warn" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <span>
                    🚨 <strong>{nbDepasse} {" "}{translate("client(s)")}</strong> {" "}{translate("dépassent actuellement leur plafond de crédit autorisé.")}</span>
                  <button
                    type="button"
                    className="btn btn-muted"
                    style={{ padding: '4px 10px', fontSize: 11 }}
                    onClick={() => setClientsDepasseOnly(!clientsDepasseOnly)}
                  >
                    {clientsDepasseOnly ? 'Afficher tous les clients' : 'Filtrer dépassements'}
                  </button>
                </div>
              ) : null;
            })()}
            <div className="toolbar">
              <input
                className="input"
                style={{ width: 260 }}
                placeholder={translate("Rechercher par nom, code, tél...")}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {pageKey === 'clients' && (
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={clientsDepasseOnly}
                    onChange={(e) => setClientsDepasseOnly(e.target.checked)}
                  />
                  {translate("En dépassement de plafond uniquement")}</label>
              )}
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{translate("Code")}</th>
                    <th>{translate("Nom")}</th>
                    <th>{translate("Téléphone")}</th>
                    <th>{translate("Adresse")}</th>
                    {pageKey === 'fournisseurs' && <th>{translate("Délai fournisseur")}</th>}
                    {pageKey === 'clients' && <th>{translate("Niveau Tarif")}</th>}
                    {pageKey === 'clients' && <th>{translate("Portail")}</th>}
                    <th>{translate("Solde")}</th>
                    {pageKey === 'clients' && <th>{translate("Plafond / Crédit")}</th>}
                    <th>{translate("Actions")}</th>
                  </tr>
                </thead>
                <tbody>
                  {data
                    .filter(
                      (t: any) =>
                        (!search ||
                          t.nom.toLowerCase().includes(search.toLowerCase()) ||
                          t.code.toLowerCase().includes(search.toLowerCase()) ||
                          (t.tel || '').includes(search)) &&
                        (pageKey !== 'clients' ||
                          !clientsDepasseOnly ||
                          (Number(t.plafond_credit || 0) > 0 &&
                            Number(t.solde || 0) > Number(t.plafond_credit || 0)))
                    )
                    .map((t: any) => {
                      const plafond = Number(t.plafond_credit || 0);
                      const solde = Number(t.solde || 0);
                      const pct = plafond > 0 ? Math.round((solde / plafond) * 100) : 0;
                      const isOver = plafond > 0 && solde > plafond;
                      const isWarn = plafond > 0 && !isOver && pct >= 80;
                      const barColor = isOver
                        ? 'var(--red)'
                        : isWarn
                        ? 'var(--orange)'
                        : 'var(--green)';
                      return (
                      <tr key={t.id}>
                        <td>{t.code}</td>
                        <td style={{ fontWeight: 600 }}>
                          {t.nom}
                          {pageKey === 'clients' && (t.nif || t.nis || t.rc || t.nrc || t.ai) && (
                            <div style={{ fontSize: 10, color: 'var(--muted)', fontWeight: 400, marginTop: 3 }}>
                              {[
                                t.nif && `NIF: ${t.nif}`,
                                t.nis && `NIS: ${t.nis}`,
                                (t.rc || t.nrc) && `RC: ${t.rc || t.nrc}`,
                                t.ai && `AI: ${t.ai}`,
                              ].filter(Boolean).join(' · ')}
                            </div>
                          )}
                        </td>
                        <td>{t.tel || '—'}</td>
                        <td>
                          {t.adresse || '—'}
                          {t.latitude != null && t.longitude != null && (
                            <a
                              href={`https://maps.google.com/?q=${t.latitude},${t.longitude}`}
                              target="_blank"
                              rel="noreferrer"
                              style={{ marginLeft: 6, fontSize: 11, color: 'var(--accent)' }}
                            >
                              {translate("📍 Maps")}</a>
                          )}
                        </td>
                        {pageKey === 'fournisseurs' && (
                          <td>{Number(t.delai_approvisionnement_jours ?? 7)} j</td>
                        )}
                        {pageKey === 'clients' && (
                          <td>
                            <span className="badge badge-blue">
                              {(t.niveau_prix || 'detail').toUpperCase()}
                            </span>
                          </td>
                        )}
                        {pageKey === 'clients' && (
                          <td>
                            {t.portail_actif ? (
                              <span className="badge badge-green">{translate("Actif")}</span>
                            ) : (
                              <span className="badge badge-orange">{translate("Inactif")}</span>
                            )}
                          </td>
                        )}
                        <td
                          style={{
                            fontWeight: 700,
                            color: isOver
                              ? 'var(--red)'
                              : solde > 0
                              ? 'var(--orange)'
                              : 'var(--green)',
                          }}
                        >
                          {fmtDA(t.solde)}
                        </td>
                        {pageKey === 'clients' && (
                          <td style={{ minWidth: 165 }}>
                            {plafond > 0 ? (
                              <div>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, fontSize: 11, marginBottom: 4 }}>
                                  <span>{fmtDA(plafond)}</span>
                                  <span
                                    className={`badge ${
                                      isOver
                                        ? 'badge-red'
                                        : isWarn
                                        ? 'badge-orange'
                                        : 'badge-green'
                                    }`}
                                  >
                                    {pct}%{isOver ? ' Dépassement' : ''}
                                  </span>
                                </div>
                                <div
                                  style={{
                                    height: 6,
                                    width: '100%',
                                    background: 'var(--border)',
                                    borderRadius: 4,
                                    overflow: 'hidden',
                                  }}
                                >
                                  <div
                                    style={{
                                      height: '100%',
                                      width: `${Math.min(100, Math.max(0, pct))}%`,
                                      background: barColor,
                                    }}
                                  />
                                </div>
                                {Boolean(t.bloquer_si_depasse) && (
                                  <div style={{ fontSize: 10, color: isOver ? 'var(--red)' : 'var(--muted)', marginTop: 2 }}>
                                    {translate("🔒 Blocage auto")}{" "}{isOver ? '(Actif)' : 'si dépassé'}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <span style={{ fontSize: 11, color: 'var(--muted)' }}>
                                {translate("Illimité")}</span>
                            )}
                          </td>
                        )}
                        <td style={{ display: 'flex', gap: 5, flexWrap: 'nowrap' }}>
                          <button
                            className="btn"
                            style={{ padding: '4px 7px', fontSize: 11 }}
                            onClick={() => {
                              setEditingTiersId(t.id);
                              setTiersForm({
                                code: t.code || '',
                                nom: t.nom || '',
                                tel: t.tel || '',
                                adresse: t.adresse || '',
                                email: t.email || '',
                                ville: t.ville || '',
                                nif: t.nif || '',
                                nis: t.nis || '',
                                rc: t.rc || t.nrc || '',
                                ai: t.ai || '',
                                niveau_prix: t.niveau_prix || 'detail',
                                portail_actif: Boolean(t.portail_actif),
                                password: '',
                                plafond_credit: String(t.plafond_credit || 0),
                                bloquer_si_depasse: Boolean(t.bloquer_si_depasse),
                                delai_approvisionnement_jours: String(
                                  t.delai_approvisionnement_jours ?? 7
                                ),
                              });
                              setShowTiersModal(true);
                            }}
                          >
                            ✏
                          </button>
                          <button
                            className="btn btn-orange"
                            style={{ padding: '4px 7px', fontSize: 11 }}
                            title={translate("Dette / Solde Initial")}
                            onClick={() => {
                              setDetteTiers({
                                kind: pageKey === 'clients' ? 'client' : 'fournisseur',
                                item: t,
                              });
                              setDetteForm({
                                mode: 'solde_initial',
                                montant: String(t.solde_initial || ''),
                                mode_reglement: 'Espèces',
                                motif: '',
                              });
                            }}
                          >
                            {translate("💵 Dette")}</button>
                          {pageKey === 'clients' && (
                            <button
                              className="btn btn-muted"
                              style={{ padding: '4px 7px', fontSize: 11 }}
                              title={translate("Prix Spéciaux Client")}
                              onClick={() => {
                                setPsForm({ ...psForm, client_id: t.id });
                                onNavigate('grille_prix');
                              }}
                            >
                              {translate("★ Prix")}</button>
                          )}
                          <button
                            className="btn btn-muted"
                            style={{ padding: '4px 7px', fontSize: 11 }}
                            onClick={() => {
                              setSitType(pageKey === 'clients' ? 'client' : 'fournisseur');
                              setSitTiersId(t.id);
                              onNavigate('situations');
                            }}
                          >
                            {translate("📊 Situation")}</button>
                          {t.code !== 'CLT-COMPTOIR' &&
                            (confirmKey === `tiers-${t.id}` ? (
                              <>
                                <button
                                  className="btn btn-red"
                                  style={{ padding: '4px 7px', fontSize: 11 }}
                                  onClick={async () => {
                                    const ep =
                                      pageKey === 'clients' ? 'clients' : 'fournisseurs';
                                    await apiFetch(`/api/bureau/${ep}/${t.id}`, {
                                      method: 'DELETE',
                                      token,
                                    });
                                    setConfirmKey(null);
                                    setMessage(`${t.nom} supprimé.`);
                                    loadPage();
                                  }}
                                >
                                  {translate("Confirmer")}</button>
                                <button
                                  className="btn btn-muted"
                                  style={{ padding: '4px 7px', fontSize: 11 }}
                                  onClick={() => setConfirmKey(null)}
                                >
                                  {translate("Non")}</button>
                              </>
                            ) : (
                              <button
                                className="btn btn-red"
                                style={{ padding: '4px 7px', fontSize: 11 }}
                                onClick={() => setConfirmKey(`tiers-${t.id}`)}
                              >
                                🗑
                              </button>
                            ))}
                        </td>
                      </tr>
                    );
                    })}
                </tbody>
              </table>
            </div>
          </>
        )}

      {/* ── BONS DE VENTE ── */}
      {pageKey === 'bons_vente' && Array.isArray(data) && (() => {
        const q = search.trim().toLowerCase();
        const filteredBons = data
          .filter((b: any) => bvClientFilter === 'Tous' || b.client_nom === bvClientFilter)
          .filter((b: any) => {
            if (bvStatutFilter === 'Tous') return true;
            if (bvStatutFilter === 'Validé') return b.statut === 'Validé';
            if (bvStatutFilter === 'Annulé') return b.statut === 'Annulé';
            if (bvStatutFilter === 'Payé')
              return b.statut !== 'Annulé' && Number(b.reste_payer || 0) <= 0.01;
            if (bvStatutFilter === 'Crédit')
              return b.statut !== 'Annulé' && Number(b.reste_payer || 0) > 0.01;
            return true;
          })
          .filter((b: any) => !bvDateStart || (b.date_bon || '') >= bvDateStart)
          .filter((b: any) => !bvDateEnd || (b.date_bon || '') <= bvDateEnd)
          .filter(
            (b: any) =>
              !q ||
              (b.numero || '').toLowerCase().includes(q) ||
              (b.client_nom || '').toLowerCase().includes(q) ||
              (b.observations || '').toLowerCase().includes(q)
          );

        const bonsValides = filteredBons.filter((b: any) => b.statut !== 'Annulé');
        const bonsAnnules = filteredBons.length - bonsValides.length;
        const totalVentes = bonsValides.reduce((s: number, b: any) => s + Number(b.total || 0), 0);
        const totalEncaisse = bonsValides.reduce((s: number, b: any) => s + Number(b.montant_verse || 0), 0);
        const totalReste = bonsValides.reduce((s: number, b: any) => s + Number(b.reste_payer || 0), 0);
        const readOnly = userRole === 'lecture_seule';

        return (
          <>
            <div className="page-header">
              <h2 className="page-title">
                <Tag size={20} strokeWidth={1.9} /> {" "}{translate("Bons de Vente & Comptoir")}</h2>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  className="btn btn-muted"
                  onClick={() => {
                    const header = [
                      'Numéro',
                      'Date',
                      'Client',
                      'Cartons',
                      'Total',
                      'Versé',
                      'Reste',
                      'Mode',
                      'Statut',
                      'Facture',
                    ].join(';');
                    const lines = filteredBons.map((b: any) =>
                      [
                        b.numero,
                        b.date_bon,
                        `"${(b.client_nom || '').replace(/"/g, '""')}"`,
                        b.total_cartons ?? 0,
                        b.total,
                        b.montant_verse,
                        b.reste_payer,
                        b.mode_reglement || 'Espèces',
                        b.statut,
                        b.facture_numero || '',
                      ].join(';')
                    );
                    downloadTextFile(
                      [header, ...lines].join('\n'),
                      `bons_vente_${new Date().toISOString().slice(0, 10)}.csv`,
                      'text/csv;charset=utf-8;'
                    );
                  }}
                >
                  {translate("📊 Export CSV (")}{filteredBons.length})
                </button>
                <button className="btn btn-muted" onClick={() => window.print()}>
                  {translate("🖨 Imprimer")}</button>
                {!readOnly && (
                  <>
                    <button className="btn btn-green" onClick={() => openNewVente(false)}>
                      {translate("+ Nouveau Bon")}</button>
                    <button className="btn btn-orange" onClick={() => openNewVente(true)}>
                      {translate("🛒 Vente Comptoir")}</button>
                  </>
                )}
                <button className="btn" onClick={() => onNavigate('pos_caisse')}>
                  {translate("🖥️ Mode Caisse POS")}</button>
              </div>
            </div>

            <div className="kpi-grid" style={{ marginBottom: 14 }}>
              <div className="kpi-card">
                <div className="kpi-label">{translate("Bons affichés")}</div>
                <div className="kpi-val">{filteredBons.length}</div>
                <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>
                  {bonsValides.length} {" "}{translate("validés")}{bonsAnnules > 0 ? ` • ${bonsAnnules} annulés` : ''}
                </div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">{translate("Total Ventes (Validés)")}</div>
                <div className="kpi-val" style={{ color: 'var(--accent)' }}>
                  {fmtDA(totalVentes)}
                </div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">{translate("Total Encaissé")}</div>
                <div className="kpi-val" style={{ color: 'var(--green)' }}>
                  {fmtDA(totalEncaisse)}
                </div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">{translate("Reste à Recouvrer")}</div>
                <div
                  className="kpi-val"
                  style={{ color: totalReste > 0 ? 'var(--orange)' : 'var(--muted)' }}
                >
                  {fmtDA(totalReste)}
                </div>
              </div>
            </div>

            <div className="toolbar" style={{ flexWrap: 'wrap', gap: 8 }}>
              <input
                className="input"
                style={{ width: 220 }}
                placeholder={translate("Rechercher N°, client, note...")}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <label style={{ color: 'var(--muted)', fontSize: 12 }}>{translate("Client :")}</label>
              <select
                className="select"
                value={bvClientFilter}
                onChange={(e) => setBvClientFilter(e.target.value)}
              >
                <option value="Tous">{translate("Tous")}</option>
                {Array.from(new Set(data.map((b: any) => b.client_nom))).map((cn: any) => (
                  <option key={cn} value={cn}>
                    {cn}
                  </option>
                ))}
              </select>
              <label style={{ color: 'var(--muted)', fontSize: 12 }}>{translate("Statut :")}</label>
              <select
                className="select"
                value={bvStatutFilter}
                onChange={(e) => setBvStatutFilter(e.target.value as any)}
              >
                <option value="Tous">{translate("Tous")}</option>
                <option value="Validé">{translate("Validés")}</option>
                <option value="Payé">{translate("Payés (Soldés)")}</option>
                <option value="Crédit">{translate("À crédit (Reste > 0)")}</option>
                <option value="Annulé">{translate("Annulés")}</option>
              </select>
              <label style={{ color: 'var(--muted)', fontSize: 12 }}>{translate("Du :")}</label>
              <input
                type="date"
                className="input"
                style={{ width: 140 }}
                value={bvDateStart}
                onChange={(e) => setBvDateStart(e.target.value)}
              />
              <label style={{ color: 'var(--muted)', fontSize: 12 }}>{translate("Au :")}</label>
              <input
                type="date"
                className="input"
                style={{ width: 140 }}
                value={bvDateEnd}
                onChange={(e) => setBvDateEnd(e.target.value)}
              />
              {(bvClientFilter !== 'Tous' ||
                bvStatutFilter !== 'Tous' ||
                bvDateStart ||
                bvDateEnd ||
                search) && (
                <button
                  type="button"
                  className="btn btn-muted"
                  style={{ padding: '6px 10px', fontSize: 12 }}
                  onClick={() => {
                    setSearch('');
                    setBvClientFilter('Tous');
                    setBvStatutFilter('Tous');
                    setBvDateStart('');
                    setBvDateEnd('');
                  }}
                >
                  {translate("↺ Réinitialiser")}</button>
              )}
            </div>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{translate("Numéro")}</th>
                    <th>{translate("Date")}</th>
                    <th>{translate("Client")}</th>
                    <th>{translate("Lignes / Cartons")}</th>
                    <th>{translate("Total")}</th>
                    <th>{translate("Versé")}</th>
                    <th>{translate("Reste")}</th>
                    <th>{translate("Statut")}</th>
                    <th>{translate("Facturé")}</th>
                    <th>{translate("Actions")}</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredBons.length === 0 && (
                    <tr>
                      <td colSpan={10} style={{ textAlign: 'center', color: 'var(--muted)', padding: 24 }}>
                        {translate("Aucun bon de vente ne correspond aux filtres sélectionnés.")}</td>
                    </tr>
                  )}
                  {filteredBons.map((b: any) => {
                    const resteVal = Number(b.reste_payer || 0);
                    return (
                      <tr key={b.id}>
                        <td style={{ fontWeight: 600 }}>
                          {b.numero}
                          {b.observations && (
                            <div style={{ fontSize: 10, color: 'var(--muted)', fontWeight: 400 }}>
                              {b.observations}
                            </div>
                          )}
                        </td>
                        <td>
                          {b.date_bon}
                          {b.depot_nom && (
                            <div style={{ fontSize: 10, color: 'var(--muted)' }}>
                              🏭 {b.depot_nom}
                            </div>
                          )}
                          {b.date_echeance && (
                            <div style={{ fontSize: 10, color: 'var(--muted)' }}>
                              {translate("Éch.")}{" "}{b.date_echeance}
                            </div>
                          )}
                        </td>
                        <td>{b.client_nom}</td>
                        <td>
                          {(b.lignes || []).length} {" "}{translate("art. •")}{" "}<strong>{b.total_cartons}</strong> {" "}{translate("col.")}</td>
                        <td style={{ fontWeight: 700 }}>{fmtDA(b.total)}</td>
                        <td>
                          {fmtDA(b.montant_verse)}
                          {(b.mode_reglement || b.caisse_nom) && (
                            <div style={{ fontSize: 10, color: 'var(--muted)' }}>
                              {[b.mode_reglement, b.caisse_nom].filter(Boolean).join(' · ')}
                            </div>
                          )}
                        </td>
                        <td>
                          {b.statut === 'Annulé' ? (
                            <span style={{ color: 'var(--muted)' }}>—</span>
                          ) : resteVal > 0.01 ? (
                            <span style={{ color: 'var(--orange)', fontWeight: 700 }}>
                              {fmtDA(resteVal)}
                            </span>
                          ) : (
                            <span className="badge badge-green">{translate("Soldé")}</span>
                          )}
                        </td>
                        <td>
                          <span
                            className={`badge ${
                              b.statut === 'Annulé' ? 'badge-red' : 'badge-green'
                            }`}
                          >
                            {b.statut}
                          </span>
                        </td>
                        <td>{b.facture_numero ? `✅ ${b.facture_numero}` : '❌ Non'}</td>
                        <td style={{ display: 'flex', gap: 5, flexWrap: 'nowrap' }}>
                          <button
                            className="btn btn-muted"
                            style={{ padding: '4px 7px', fontSize: 11 }}
                            onClick={() => setDetailBon(b)}
                            title={translate("Détail complet")}
                          >
                            👁
                          </button>
                          <button
                            className="btn btn-green"
                            style={{ padding: '4px 7px', fontSize: 11 }}
                            onClick={() => setPrintBon({ bon: b, kind: 'vente' })}
                            title={translate("Imprimer A4 / A5 Pro")}
                          >
                            {translate("🖨 A4")}</button>
                          <button
                            className="btn btn-muted"
                            style={{ padding: '4px 7px', fontSize: 11 }}
                            onClick={() => setTicketBon(b)}
                            title={translate("Ticket de Caisse 80mm")}
                          >
                            {translate("🧾 Ticket")}</button>
                          {!readOnly && b.statut !== 'Annulé' && (
                            <button
                              className="btn"
                              style={{ padding: '4px 7px', fontSize: 11 }}
                              onClick={() => openEditVente(b)}
                              title={translate("Modifier")}
                            >
                              ✏
                            </button>
                          )}
                          {!readOnly && !b.facture_numero && b.statut !== 'Annulé' && (
                            <button
                              className="btn"
                              style={{ padding: '4px 7px', fontSize: 11 }}
                              onClick={async () => {
                                await apiFetch('/api/bureau/factures', {
                                  method: 'POST',
                                  token,
                                  body: JSON.stringify({ bon_vente_id: b.id }),
                                });
                                setMessage(`Facture émise pour ${b.numero}.`);
                                loadPage();
                              }}
                            >
                              {translate("Facturer")}</button>
                          )}
                          {!readOnly && b.statut !== 'Annulé' && (
                            <button
                              className="btn btn-orange"
                              style={{ padding: '4px 7px', fontSize: 11 }}
                              onClick={async () => {
                                await apiFetch(`/api/bureau/bons-vente/${b.id}/annuler`, {
                                  method: 'POST',
                                  token,
                                });
                                setMessage(`Bon ${b.numero} annulé.`);
                                loadPage();
                              }}
                            >
                              {translate("Annuler")}</button>
                          )}
                          {!readOnly &&
                            (confirmKey === `bv-${b.id}` ? (
                              <>
                                <button
                                  className="btn btn-red"
                                  style={{ padding: '4px 7px', fontSize: 11 }}
                                  onClick={async () => {
                                    await apiFetch(`/api/bureau/bons-vente/${b.id}`, {
                                      method: 'DELETE',
                                      token,
                                    });
                                    setConfirmKey(null);
                                    setMessage(`Bon ${b.numero} supprimé.`);
                                    loadPage();
                                  }}
                                >
                                  {translate("Confirmer")}</button>
                                <button
                                  className="btn btn-muted"
                                  style={{ padding: '4px 7px', fontSize: 11 }}
                                  onClick={() => setConfirmKey(null)}
                                >
                                  {translate("Non")}</button>
                              </>
                            ) : (
                              <button
                                className="btn btn-red"
                                style={{ padding: '4px 7px', fontSize: 11 }}
                                onClick={() => setConfirmKey(`bv-${b.id}`)}
                                title={translate("Supprimer")}
                              >
                                🗑
                              </button>
                            ))}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        );
      })()}

      {/* ── BONS D'ACHAT ── */}
      {pageKey === 'bons_achat' && Array.isArray(data) && (
        <>
          <div className="page-header">
            <h2 className="page-title">
              <ShoppingCart size={20} strokeWidth={1.9} /> {" "}{translate("Bons d'Achat")}</h2>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                className="btn btn-muted"
                onClick={() => {
                  const header = ['Numéro', 'Date', 'Fournisseur', 'Total HT', 'TVA', 'Total TTC', 'Statut'].join(';');
                  const lines = data.map((ba: any) =>
                    [
                      ba.numero,
                      ba.date_bon,
                      `"${ba.fournisseur_nom}"`,
                      ba.total_ht ?? ba.total,
                      ba.tva_total ?? 0,
                      ba.total,
                      ba.statut,
                    ].join(';')
                  );
                  downloadTextFile([header, ...lines].join('\n'), `bons_achat_${new Date().toISOString().slice(0, 10)}.csv`, 'text/csv;charset=utf-8;');
                }}
              >
                <Download size={15} strokeWidth={1.8} /> {" "}{translate("Export CSV")}</button>
              <button className="btn btn-muted" onClick={() => window.print()}>
                <Printer size={15} strokeWidth={1.8} /> {" "}{translate("Imprimer")}</button>
              <button
                className="btn btn-muted"
                onClick={() =>
                  showReapproSuggestions
                    ? setShowReapproSuggestions(false)
                    : void chargerSuggestionsReappro()
                }
                disabled={loadingReapproSuggestions}
              >
                {loadingReapproSuggestions
                  ? translate("Calcul...")
                  : showReapproSuggestions
                    ? translate("Masquer suggestions")
                    : translate("Suggestions réappro")}
              </button>
              <button className="btn btn-green" onClick={openNewAchat}>
                {translate("+ Nouveau Bon d'Achat")}</button>
            </div>
          </div>
          {showReapproSuggestions && reapproSuggestions && (
            <section
              style={{
                marginBottom: 16,
                padding: 16,
                border: '1px solid var(--border)',
                borderRadius: 12,
                background: 'var(--surface)',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 10,
                  flexWrap: 'wrap',
                  marginBottom: 8,
                }}
              >
                <div>
                  <strong>{translate("Suggestions de réapprovisionnement")}</strong>
                  <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 4 }}>
                    {translate("Calcul basé sur les ventes nettes des 90 derniers jours. La suggestion couvre le délai fournisseur et 30 jours de stock; elle ne crée pas de bon d'achat.")}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    className="btn btn-muted"
                    onClick={() => {
                      const header = [
                        'Code',
                        'Produit',
                        'Fournisseur',
                        'Délai (jours)',
                        'Ventes 90 jours',
                        'Stock disponible',
                        'Stock cible',
                        'Quantité suggérée',
                      ].join(';');
                      const rows = (reapproSuggestions.suggestions || []).map((s: any) =>
                        [
                          s.code,
                          `"${String(s.designation || '').replace(/"/g, '""')}"`,
                          `"${String(s.fournisseur_nom || '').replace(/"/g, '""')}"`,
                          s.delai_approvisionnement_jours,
                          s.ventes_90_jours,
                          s.stock_disponible,
                          s.stock_cible,
                          s.quantite_suggeree,
                        ].join(';')
                      );
                      downloadTextFile(
                        [header, ...rows].join('\n'),
                        `suggestions_reappro_${new Date().toISOString().slice(0, 10)}.csv`,
                        'text/csv;charset=utf-8;'
                      );
                    }}
                    disabled={!reapproSuggestions.suggestions?.length}
                  >
                    {translate("Exporter CSV")}
                  </button>
                  <button
                    className="btn btn-muted"
                    onClick={() => void chargerSuggestionsReappro()}
                    disabled={loadingReapproSuggestions}
                  >
                    {translate("Actualiser")}
                  </button>
                </div>
              </div>
              {reapproSuggestions.suggestions?.length ? (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>{translate("Produit")}</th>
                        <th>{translate("Fournisseur")}</th>
                        <th>{translate("Délai")}</th>
                        <th>{translate("Ventes / 90 j")}</th>
                        <th>{translate("Stock disponible")}</th>
                        <th>{translate("Autonomie")}</th>
                        <th>{translate("À commander")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {reapproSuggestions.suggestions.map((suggestion: any) => (
                        <tr key={suggestion.produit_id}>
                          <td>
                            <strong>{suggestion.designation}</strong>
                            <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                              {suggestion.code}
                            </div>
                          </td>
                          <td>{suggestion.fournisseur_nom || '—'}</td>
                          <td>
                            {suggestion.delai_approvisionnement_jours} j
                            {!suggestion.delai_fournisseur_connu && (
                              <div style={{ fontSize: 10, color: 'var(--muted)' }}>
                                {translate("délai par défaut")}
                              </div>
                            )}
                          </td>
                          <td>{Number(suggestion.ventes_90_jours).toFixed(1)} pcs</td>
                          <td>{Number(suggestion.stock_disponible).toFixed(1)} pcs</td>
                          <td>
                            {suggestion.jours_autonomie == null
                              ? '—'
                              : `${suggestion.jours_autonomie} j`}
                          </td>
                          <td style={{ fontWeight: 700, color: 'var(--orange)' }}>
                            {suggestion.quantite_suggeree} pcs
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div style={{ padding: 12, color: 'var(--muted)', fontSize: 13 }}>
                  {translate("Aucun produit ne nécessite de réapprovisionnement pour le moment.")}
                </div>
              )}
            </section>
          )}
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{translate("Numéro")}</th>
                  <th>{translate("Date")}</th>
                  <th>{translate("Fournisseur")}</th>
                  <th>{translate("Total HT")}</th>
                  <th>{translate("TVA")}</th>
                  <th>{translate("Total TTC")}</th>
                  <th>{translate("Statut")}</th>
                  <th>{translate("Actions")}</th>
                </tr>
              </thead>
              <tbody>
                {data.map((ba: any) => (
                  <tr key={ba.id}>
                    <td style={{ fontWeight: 600 }}>
                      {ba.numero}
                      {ba.depot_nom && (
                        <div style={{ fontSize: 10, color: 'var(--muted)', fontWeight: 400 }}>
                          🏭 {ba.depot_nom}
                        </div>
                      )}
                    </td>
                    <td>{ba.date_bon}</td>
                    <td>{ba.fournisseur_nom}</td>
                    <td>{fmtDA(ba.total_ht ?? ba.total)}</td>
                    <td style={{ color: 'var(--muted)' }}>
                      {Number(ba.tva_total || 0) > 0 ? `+${fmtDA(ba.tva_total)}` : '—'}
                    </td>
                    <td style={{ fontWeight: 700, color: 'var(--accent)' }}>{fmtDA(ba.total_ttc ?? ba.total)}</td>
                    <td>
                      <span
                        className={`badge ${
                          ba.statut === 'Annulé' ? 'badge-red' : 'badge-green'
                        }`}
                      >
                        {ba.statut}
                      </span>
                    </td>
                    <td style={{ display: 'flex', gap: 5, flexWrap: 'nowrap' }}>
                      <button
                        className="btn btn-muted"
                        style={{ padding: '4px 7px', fontSize: 11 }}
                        onClick={() => setDetailBon(ba)}
                        title={translate("Détail complet")}
                      >
                        {translate("👁 Détail")}</button>
                      <button
                        className="btn btn-green"
                        style={{ padding: '4px 7px', fontSize: 11 }}
                        onClick={() => setPrintBon({ bon: ba, kind: 'achat' })}
                        title={translate("Imprimer Bon d'Achat A4 / A5 Pro")}
                      >
                        {translate("🖨 A4")}</button>
                      {ba.statut !== 'Annulé' && (
                        <>
                          <button
                            className="btn"
                            style={{ padding: '4px 7px', fontSize: 11 }}
                            onClick={() => openEditAchat(ba)}
                          >
                            ✏
                          </button>
                          <button
                            className="btn btn-orange"
                            style={{ padding: '4px 7px', fontSize: 11 }}
                            onClick={async () => {
                              await apiFetch(`/api/bureau/bons-achat/${ba.id}/annuler`, {
                                method: 'POST',
                                token,
                              });
                              setMessage(`Bon d'achat ${ba.numero} annulé.`);
                              loadPage();
                            }}
                          >
                            {translate("Annuler")}</button>
                        </>
                      )}
                      {confirmKey === `ba-${ba.id}` ? (
                        <>
                          <button
                            className="btn btn-red"
                            style={{ padding: '4px 7px', fontSize: 11 }}
                            onClick={async () => {
                              await apiFetch(`/api/bureau/bons-achat/${ba.id}`, {
                                method: 'DELETE',
                                token,
                              });
                              setConfirmKey(null);
                              setMessage(`Bon d'achat ${ba.numero} supprimé.`);
                              loadPage();
                            }}
                          >
                            {translate("Confirmer")}</button>
                          <button
                            className="btn btn-muted"
                            style={{ padding: '4px 7px', fontSize: 11 }}
                            onClick={() => setConfirmKey(null)}
                          >
                            {translate("Non")}</button>
                        </>
                      ) : (
                        <button
                          className="btn btn-red"
                          style={{ padding: '4px 7px', fontSize: 11 }}
                          onClick={() => setConfirmKey(`ba-${ba.id}`)}
                        >
                          🗑
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* ── FACTURES ── */}
      {pageKey === 'factures' && Array.isArray(data) && (
        <>
          <div className="page-header">
            <h2 className="page-title">
              <Receipt size={20} strokeWidth={1.9} /> {" "}{translate("Factures & Échéancier")}</h2>
            {facturesTab === 'liste' && (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  className="btn btn-muted"
                  onClick={() => {
                    const header = ['Numéro', 'Date', 'Client', 'Bon', 'HT', 'TVA%', 'TTC', 'Statut', 'Échéance'].join(';');
                    const lines = data.map((f: any) =>
                      [f.numero, f.date_facture, `"${f.client_nom}"`, f.bon_numero, f.total_ht, f.tva, f.total_ttc, f.statut, f.date_echeance || ''].join(';')
                    );
                    downloadTextFile([header, ...lines].join('\n'), `factures_${new Date().toISOString().slice(0, 10)}.csv`, 'text/csv;charset=utf-8;');
                  }}
                >
                  <Download size={15} strokeWidth={1.8} /> {" "}{translate("Export CSV")}</button>
                <button className="btn btn-muted" onClick={() => window.print()}>
                  <Printer size={15} strokeWidth={1.8} /> {" "}{translate("Imprimer")}</button>
                <button
                  className="btn btn-green"
                  onClick={async () => {
                    const bons = await apiFetch<any[]>('/api/bureau/bons-vente', { token });
                    const dispo = bons.filter((b) => !b.facture_numero && b.statut !== 'Annulé');
                    setUnbilledBons(dispo);
                    setNewFacForm({
                      bon_vente_id: dispo[0]?.id || 0,
                      date_facture: new Date().toISOString().slice(0, 10),
                      tva: String(activeProfil?.tva_defaut ?? 19),
                      date_echeance: '',
                      observations: '',
                    });
                    setShowNewFacModal(true);
                  }}
                >
                  {translate("+ Nouvelle Facture")}</button>
              </div>
            )}
          </div>

          <div className="tabs" style={{ marginBottom: 14 }}>
            <button
              type="button"
              className={`tab-btn ${facturesTab === 'liste' ? 'active' : ''}`}
              onClick={() => setFacturesTab('liste')}
            >
              <Receipt size={15} strokeWidth={1.8} /> {" "}{translate("Factures (")}{data.length})
            </button>
            <button
              type="button"
              className={`tab-btn ${facturesTab === 'echeancier' ? 'active' : ''}`}
              onClick={() => setFacturesTab('echeancier')}
            >
              <CalendarClock size={15} strokeWidth={1.8} /> {" "}{translate("Échéancier & Relances")}</button>
          </div>

          {facturesTab === 'echeancier' ? (
            <EcheancierRelancesPanel token={token} userRole={userRole} />
          ) : (
            <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{translate("Numéro")}</th>
                  <th>{translate("Date")}</th>
                  <th>{translate("Client")}</th>
                  <th>{translate("Bon de Vente")}</th>
                  <th>{translate("HT")}</th>
                  <th>{translate("TVA")}</th>
                  <th>{translate("Total TTC")}</th>
                  <th>{translate("Statut")}</th>
                  <th>{translate("Actions")}</th>
                </tr>
              </thead>
              <tbody>
                {data.map((f: any) => {
                  const estAvoir = f.type_facture === 'AVOIR';
                  const estAnnuleeParAvoir = f.statut === 'Annulée par avoir';
                  const estBrouillon = f.statut === 'Brouillon';
                  const badgeCls =
                    f.statut === 'Payée'
                      ? 'badge-green'
                      : estAnnuleeParAvoir || f.statut === 'Annulée'
                      ? 'badge-red'
                      : f.statut === 'Partielle'
                      ? 'badge-orange'
                      : 'badge-blue';
                  return (
                    <tr key={f.id}>
                      <td style={{ fontWeight: 600 }}>
                        {f.numero}
                        {estAvoir && (
                          <div style={{ fontSize: 10, color: 'var(--red)' }}>
                            {translate("AVOIR sur")}{" "}{f.facture_origine_numero || `#${f.facture_origine_id}`}
                          </div>
                        )}
                      </td>
                      <td>{f.date_facture}</td>
                      <td>{f.client_nom}</td>
                      <td>{f.bon_numero}</td>
                      <td>{fmtDA(f.total_ht)}</td>
                      <td>{f.tva}%</td>
                      <td style={{ fontWeight: 700, color: estAvoir ? 'var(--red)' : undefined }}>
                        {fmtDA(f.total_ttc)}
                      </td>
                      <td>
                        <span className={`badge ${badgeCls}`}>{f.statut}</span>
                      </td>
                      <td style={{ display: 'flex', gap: 5, flexWrap: 'nowrap' }}>
                        <button
                          className="btn btn-muted"
                          style={{ padding: '4px 7px', fontSize: 11 }}
                          onClick={() => setDetailFacture(f)}
                        >
                          {translate("👁 Détail")}</button>
                        {!estAvoir && !estAnnuleeParAvoir && (
                          <button
                            className="btn"
                            style={{ padding: '4px 7px', fontSize: 11 }}
                            title={estBrouillon ? 'Modifier' : 'Suivi règlement / échéance'}
                            onClick={() => {
                              setEditFacture(f);
                              setEditFacForm({
                                date_facture: f.date_facture || '',
                                date_echeance: f.date_echeance || '',
                                tva: String(f.tva ?? 19),
                                statut: f.statut || 'Émise',
                                observations: f.observations || '',
                              });
                            }}
                          >
                            ✏
                          </button>
                        )}
                        {!estAvoir && !estAnnuleeParAvoir && !estBrouillon && (
                          <button
                            className="btn btn-red"
                            style={{ padding: '4px 7px', fontSize: 11 }}
                            title={translate("Émettre une facture d'avoir")}
                            onClick={() => {
                              setAvoirFacture(f);
                              setAvoirForm({
                                date_facture: new Date().toISOString().slice(0, 10),
                                motif: 'Erreur de facturation / Retour total',
                                annuler_bon: false,
                              });
                            }}
                          >
                            {translate("↩ Avoir")}</button>
                        )}
                        {estBrouillon && (
                          confirmKey === `fac-${f.id}` ? (
                            <>
                              <button
                                className="btn btn-red"
                                style={{ padding: '4px 7px', fontSize: 11 }}
                                onClick={async () => {
                                  await apiFetch(`/api/bureau/factures/${f.id}`, {
                                    method: 'DELETE',
                                    token,
                                  });
                                  setConfirmKey(null);
                                  setMessage(`Brouillon ${f.numero} supprimé.`);
                                  loadPage();
                                }}
                              >
                                {translate("Confirmer")}</button>
                              <button
                                className="btn btn-muted"
                                style={{ padding: '4px 7px', fontSize: 11 }}
                                onClick={() => setConfirmKey(null)}
                              >
                                {translate("Non")}</button>
                            </>
                          ) : (
                            <button
                              className="btn btn-red"
                              style={{ padding: '4px 7px', fontSize: 11 }}
                              onClick={() => setConfirmKey(`fac-${f.id}`)}
                            >
                              🗑
                            </button>
                          )
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          )}
        </>
      )}

      {/* ── COMMANDES PORTAIL ── */}
      {pageKey === 'cmd_portail' && Array.isArray(data) && (
        <>
          <div className="page-header">
            <h2 className="page-title">
              <Inbox size={20} strokeWidth={1.9} /> {" "}{translate("Commandes Portail Client")}</h2>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              {depotsList.length > 0 && (
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
                  <span style={{ color: 'var(--muted)' }}>{translate("Dépôt d'expédition :")}</span>
                  <select
                    className="select"
                    value={cmdDepotId}
                    onChange={(e) => setCmdDepotId(Number(e.target.value))}
                  >
                    {depotsList.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.nom} ({d.code}){d.est_principal === 1 ? ' ★' : ''}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {userRole === 'admin' && (
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={cmdForcerPlafond}
                    onChange={(e) => setCmdForcerPlafond(e.target.checked)}
                  />
                  {translate("🔓 Forcer validation même si plafond crédit dépassé (Admin)")}</label>
              )}
            </div>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{translate("Numéro")}</th>
                  <th>{translate("Date")}</th>
                  <th>{translate("Client")}</th>
                  <th>{translate("Montant Total")}</th>
                  <th>{translate("Statut")}</th>
                  <th>{translate("Expiration réservation")}</th>
                  <th>{translate("Observations")}</th>
                  <th>{translate("Action")}</th>
                </tr>
              </thead>
              <tbody>
                {data.map((c: any) => (
                  <tr key={c.id}>
                    <td style={{ fontWeight: 600 }}>{c.numero}</td>
                    <td>{c.date_commande}</td>
                    <td>
                      {c.client_nom} ({c.client_code})
                    </td>
                    <td style={{ fontWeight: 700 }}>{fmtDA(c.montant_total)}</td>
                    <td>
                      <span
                        className={`badge ${
                          typeof c.statut === 'string' && c.statut.startsWith('Validée')
                            ? 'badge-green'
                            : c.statut === 'Refusée' || c.statut === 'Expirée' || c.statut === 'Annulée'
                              ? 'badge-red'
                              : c.statut === 'Livrée'
                                ? 'badge-green'
                                : c.statut === 'En préparation' || c.statut === 'Expédiée'
                                  ? 'badge-blue'
                                  : 'badge-orange'
                        }`}
                      >
                        {typeof c.statut === 'string' ? c.statut : translate("Inconnu")}
                      </span>
                    </td>
                    <td>
                      {c.reservation_expire_a
                        ? new Date(c.reservation_expire_a).toLocaleString()
                        : '—'}
                    </td>
                    <td>{c.observations || '—'}</td>
                    <td style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                      <button
                        className="btn btn-muted"
                        style={{ padding: '4px 8px', fontSize: 11 }}
                        onClick={() => setDetailCmd(c)}
                      >
                        {translate("👁 Détail")}</button>
                      {['En attente', 'Expirée'].includes(c.statut) && (
                        <>
                          {c.statut === 'En attente' && (
                            <>
                              <button
                                className="btn btn-green"
                                style={{ padding: '4px 8px', fontSize: 11 }}
                                onClick={async () => {
                                  setError(null);
                                  try {
                                    const res = await apiFetch<any>(
                                      `/api/bureau/commandes-portail/${c.id}/valider`,
                                      {
                                        method: 'POST',
                                        token,
                                        body: JSON.stringify({
                                          forcer_plafond: cmdForcerPlafond,
                                          depot_id: cmdDepotId || undefined,
                                        }),
                                      }
                                    );
                                    setMessage(
                                      `Commande ${c.numero} validée et convertie en Bon de Vente.${
                                        res?.credit_warning
                                          ? ` ⚠️ ${res.credit_warning}`
                                          : ''
                                      }`
                                    );
                                    loadPage();
                                  } catch (err) {
                                    setError(
                                      err instanceof Error
                                        ? err.message
                                        : 'Erreur validation commande'
                                    );
                                  }
                                }}
                              >
                                {translate("✔ Valider → BL")}</button>
                              <button
                                className="btn btn-orange"
                                style={{ padding: '4px 8px', fontSize: 11 }}
                                title={translate("Limiter automatiquement aux quantités disponibles en stock")}
                                onClick={async () => {
                                  setError(null);
                                  try {
                                    const res = await apiFetch<any>(
                                      `/api/bureau/commandes-portail/${c.id}/valider-ajuste`,
                                      {
                                        method: 'POST',
                                        token,
                                        body: JSON.stringify({
                                          forcer_plafond: cmdForcerPlafond,
                                          depot_id: cmdDepotId || undefined,
                                        }),
                                      }
                                    );
                                    setMessage(
                                      `Commande ${c.numero} validée (ajustée stock réel) → ${res.bon_numero}${
                                        res?.credit_warning
                                          ? ` ⚠️ ${res.credit_warning}`
                                          : ''
                                      }`
                                    );
                                    loadPage();
                                  } catch (err) {
                                    setError(
                                      err instanceof Error
                                        ? err.message
                                        : 'Erreur validation ajustée'
                                    );
                                  }
                                }}
                              >
                                {translate("⚡ Valider Ajusté")}</button>
                            </>
                          )}
                          <button
                            className="btn btn-red"
                            style={{ padding: '4px 8px', fontSize: 11 }}
                            onClick={async () => {
                              await apiFetch(
                                `/api/bureau/commandes-portail/${c.id}/refuser`,
                                { method: 'POST', token }
                              );
                              loadPage();
                            }}
                          >
                            {translate("✕ Refuser")}</button>
                          <button
                            className="btn btn-muted"
                            style={{ padding: '4px 8px', fontSize: 11 }}
                            onClick={async () => {
                              setError(null);
                              try {
                                await apiFetch(
                                  `/api/bureau/commandes-portail/${c.id}/annuler`,
                                  { method: 'POST', token }
                                );
                                setMessage(`Commande ${c.numero} annulée; sa réservation est libérée.`);
                                loadPage();
                              } catch (err) {
                                setError(err instanceof Error ? err.message : "Erreur d'annulation");
                              }
                            }}
                          >
                            {translate("Annuler")}</button>
                        </>
                      )}
                      {typeof c.statut === 'string' &&
                        (c.statut.startsWith('Validée') ||
                          c.statut === 'En préparation' ||
                          c.statut === 'Expédiée') && (
                          <button
                            className="btn btn-muted"
                            style={{ padding: '4px 8px', fontSize: 11 }}
                            onClick={async () => {
                              const statutSuivant = c.statut.startsWith('Validée')
                                ? 'En préparation'
                                : c.statut === 'En préparation'
                                  ? 'Expédiée'
                                  : 'Livrée';
                              setError(null);
                              try {
                                await apiFetch(
                                  `/api/bureau/commandes-portail/${c.id}/statut`,
                                  {
                                    method: 'POST',
                                    token,
                                    body: JSON.stringify({ statut: statutSuivant }),
                                  }
                                );
                                setMessage(`Commande ${c.numero} : ${statutSuivant}.`);
                                loadPage();
                              } catch (err) {
                                setError(
                                  err instanceof Error
                                    ? err.message
                                    : 'Erreur de mise à jour du suivi'
                                );
                              }
                            }}
                          >
                            {c.statut.startsWith('Validée')
                              ? translate("📦 Démarrer préparation")
                              : c.statut === 'En préparation'
                                ? translate("🚚 Marquer expédiée")
                                : translate("✔ Marquer livrée")}
                          </button>
                        )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* ── PROSPECTS VENDEURS ── */}
      {pageKey === 'prospects_vendeurs' && Array.isArray(data) && (
        <>
          <div className="page-header">
            <h2 className="page-title">
              <Target size={20} strokeWidth={1.9} /> {" "}{translate("Prospects Vendeurs Terrain")}</h2>
          </div>
          <div className="toolbar">
            <input
              className="input"
              style={{ width: 240 }}
              placeholder={translate("Rechercher nom, code, tél, wilaya...")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <select
              className="select"
              value={prospectStatutFilter}
              onChange={(e) => setProspectStatutFilter(e.target.value)}
            >
              <option value="Tous">{translate("Tous statuts")}</option>
              <option value="Nouveau">{translate("Nouveau")}</option>
              <option value="Visité">{translate("Visité")}</option>
              <option value="À relancer">{translate("À relancer")}</option>
              <option value="Converti">{translate("Converti")}</option>
            </select>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{translate("Code")}</th>
                  <th>{translate("Nom")}</th>
                  <th>{translate("Téléphone")}</th>
                  <th>{translate("Wilaya / GPS")}</th>
                  <th>{translate("Vendeur")}</th>
                  <th>{translate("Solde")}</th>
                  <th>{translate("Statut")}</th>
                  <th>{translate("Actions")}</th>
                </tr>
              </thead>
              <tbody>
                {data
                  .filter(
                    (p: any) =>
                      prospectStatutFilter === 'Tous' || p.statut === prospectStatutFilter
                  )
                  .filter(
                    (p: any) =>
                      !search ||
                      p.nom.toLowerCase().includes(search.toLowerCase()) ||
                      p.code.toLowerCase().includes(search.toLowerCase()) ||
                      (p.wilaya || '').toLowerCase().includes(search.toLowerCase())
                  )
                  .map((p: any) => (
                    <tr key={p.id}>
                      <td>{p.code}</td>
                      <td style={{ fontWeight: 600 }}>{p.nom}</td>
                      <td>{p.tel || '—'}</td>
                      <td>
                        {p.wilaya || '—'}
                        {p.latitude != null && p.longitude != null && (
                          <a
                            href={`https://maps.google.com/?q=${p.latitude},${p.longitude}`}
                            target="_blank"
                            rel="noreferrer"
                            style={{ marginLeft: 6, fontSize: 11, color: 'var(--accent)' }}
                          >
                            {translate("📍 Maps")}</a>
                        )}
                      </td>
                      <td>{p.vendeur_nom || '—'}</td>
                      <td style={{ fontWeight: 700 }}>{fmtDA(p.solde)}</td>
                      <td>
                        <span
                          className={`badge ${
                            p.statut === 'Converti' ? 'badge-green' : 'badge-blue'
                          }`}
                        >
                          {p.statut}
                        </span>
                      </td>
                      <td style={{ display: 'flex', gap: 5 }}>
                        {!p.client_id && (
                          <button
                            className="btn btn-green"
                            style={{ padding: '4px 8px', fontSize: 11 }}
                            onClick={async () => {
                              const res = await apiFetch<any>(
                                `/api/bureau/prospects/${p.id}/convertir`,
                                { method: 'POST', token }
                              );
                              setMessage(
                                `Prospect "${p.nom}" converti en Client officiel (${res.client?.code}).`
                              );
                              loadPage();
                            }}
                          >
                            {translate("➕ Convertir Client")}</button>
                        )}
                        {confirmKey === `prosp-${p.id}` ? (
                          <>
                            <button
                              className="btn btn-red"
                              style={{ padding: '4px 7px', fontSize: 11 }}
                              onClick={async () => {
                                await apiFetch(`/api/bureau/prospects/${p.id}`, {
                                  method: 'DELETE',
                                  token,
                                });
                                setConfirmKey(null);
                                setMessage(`Prospect "${p.nom}" supprimé.`);
                                loadPage();
                              }}
                            >
                              {translate("Confirmer")}</button>
                            <button
                              className="btn btn-muted"
                              style={{ padding: '4px 7px', fontSize: 11 }}
                              onClick={() => setConfirmKey(null)}
                            >
                              {translate("Non")}</button>
                          </>
                        ) : (
                          <button
                            className="btn btn-red"
                            style={{ padding: '4px 7px', fontSize: 11 }}
                            onClick={() => setConfirmKey(`prosp-${p.id}`)}
                          >
                            🗑
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* ── SUIVI PORTAIL (COMMANDES PROSPECTS + TOURNÉE GPS) ── */}
      {pageKey === 'portail_suivi' && data?.pointages && (
        <>
          <div className="page-header">
            <h2 className="page-title">
              <Globe size={20} strokeWidth={1.9} /> {" "}{translate("Suivi Portail & Tournées Terrain")}</h2>
          </div>

          <div className="tabs">
            <button
              className={`tab-btn ${suiviTab === 'commandes' ? 'active' : ''}`}
              onClick={() => setSuiviTab('commandes')}
            >
              <ShoppingCart size={15} strokeWidth={1.8} /> {" "}{translate("Commandes Prospects (")}{(data.commandes || []).length})
            </button>
            <button
              className={`tab-btn ${suiviTab === 'tournee' ? 'active' : ''}`}
              onClick={() => setSuiviTab('tournee')}
            >
              <MapPin size={15} strokeWidth={1.8} /> {" "}{translate("Tournée Terrain GPS (")}{(data.pointages || []).length})
            </button>
          </div>

          {suiviTab === 'commandes' && (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{translate("Numéro")}</th>
                    <th>{translate("Date")}</th>
                    <th>{translate("Prospect")}</th>
                    <th>{translate("Vendeur")}</th>
                    <th>{translate("Montant")}</th>
                    <th>{translate("Statut")}</th>
                    <th>{translate("Actions")}</th>
                  </tr>
                </thead>
                <tbody>
                  {(data.commandes || []).map((c: any) => (
                    <tr key={c.id}>
                      <td style={{ fontWeight: 600 }}>{c.numero}</td>
                      <td>{c.date_commande}</td>
                      <td>{c.prospect_nom}</td>
                      <td>{c.vendeur_nom || '—'}</td>
                      <td style={{ fontWeight: 700 }}>{fmtDA(c.montant_total)}</td>
                      <td>
                        <span
                          className={`badge ${
                            c.statut === 'Validée'
                              ? 'badge-green'
                              : c.statut === 'Rejetée'
                                ? 'badge-red'
                                : 'badge-orange'
                          }`}
                        >
                          {c.statut}
                        </span>
                      </td>
                      <td style={{ display: 'flex', gap: 5 }}>
                        <button
                          className="btn btn-muted"
                          style={{ padding: '4px 7px', fontSize: 11 }}
                          onClick={() =>
                            setDetailCmd({ ...c, client_nom: c.prospect_nom })
                          }
                        >
                          {translate("👁 Détail")}</button>
                        {c.statut === 'En attente' && (
                          <>
                            <button
                              className="btn btn-green"
                              style={{ padding: '4px 7px', fontSize: 11 }}
                              onClick={async () => {
                                await apiFetch(
                                  `/api/bureau/commandes-prospects/${c.id}/valider`,
                                  { method: 'POST', token }
                                );
                                setMessage(`Commande prospect ${c.numero} validée.`);
                                loadPage();
                              }}
                            >
                              {translate("✅ Valider")}</button>
                            <button
                              className="btn btn-red"
                              style={{ padding: '4px 7px', fontSize: 11 }}
                              onClick={async () => {
                                await apiFetch(
                                  `/api/bureau/commandes-prospects/${c.id}/rejeter`,
                                  { method: 'POST', token }
                                );
                                setMessage(`Commande prospect ${c.numero} rejetée.`);
                                loadPage();
                              }}
                            >
                              {translate("❌ Rejeter")}</button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                  {(data.commandes || []).length === 0 && (
                    <tr>
                      <td colSpan={7} style={{ textAlign: 'center', color: 'var(--muted)' }}>
                        {translate("Aucune commande prospect.")}</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {suiviTab === 'tournee' && (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{translate("Date")}</th>
                    <th>{translate("Vendeur")}</th>
                    <th>{translate("Client / Prospect")}</th>
                    <th>{translate("Coordonnées GPS")}</th>
                    <th>{translate("Observations")}</th>
                  </tr>
                </thead>
                <tbody>
                  {(data.pointages || []).map((pt: any) => (
                    <tr key={pt.id}>
                      <td>{pt.date_pointage}</td>
                      <td>{pt.vendeur_nom}</td>
                      <td>{pt.nom_client}</td>
                      <td>
                        {pt.latitude != null ? (
                          <a
                            href={`https://maps.google.com/?q=${pt.latitude},${pt.longitude}`}
                            target="_blank"
                            rel="noreferrer"
                            style={{ color: 'var(--accent)' }}
                          >
                            📍 {pt.latitude.toFixed(4)}, {pt.longitude.toFixed(4)}
                          </a>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td>{pt.observations || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {/* ── PROFILS ENTREPRISE ── */}
      {pageKey === 'profils' && Array.isArray(data) && (() => {
        const profilActifCourant = data.find((p: any) => p.est_defaut === 1) || data[0];
        const profilsFiltres = data.filter((pr: any) => {
          const matchType =
            profilTypeFilter === 'Tous' || pr.type_profil === profilTypeFilter;
          const matchStatut =
            profilStatutFilter === 'Tous' ||
            (profilStatutFilter === 'Actifs' ? pr.actif !== 0 : pr.actif === 0);
          const q = search.toLowerCase();
          const matchSearch =
            !q ||
            (pr.nom || '').toLowerCase().includes(q) ||
            (pr.code || '').toLowerCase().includes(q) ||
            (pr.ville || '').toLowerCase().includes(q) ||
            (pr.nif || '').toLowerCase().includes(q);
          return matchType && matchStatut && matchSearch;
        });
        const typeLibelle = (val: string) =>
          TYPES_PROFIL.find((t) => t.value === val)?.label || val;

        return (
          <>
            <div className="page-header">
              <div>
                <h2 className="page-title">
                  <Building2 size={20} strokeWidth={1.9} /> {" "}{translate("Profils Entreprise")}</h2>
                <p className="page-subtitle">
                  {translate("Paramètres société, coordonnées fiscales (NIF / NIS / NRC / AI), banque, logo et profil actif des documents.")}</p>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button className="btn btn-green" onClick={openNewProfil}>
                  {translate("+ Nouveau Profil")}</button>
                <button className="btn btn-muted" onClick={() => window.print()}>
                  <Printer size={15} strokeWidth={1.8} /> {" "}{translate("Imprimer Fiche")}</button>
              </div>
            </div>

            {profilActifCourant && (
              <div
                className="card"
                style={{
                  marginBottom: 16,
                  borderColor: 'var(--accent)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'flex-start',
                  gap: 16,
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start', flex: 1, minWidth: 260 }}>
                  {profilActifCourant.logo_data && (
                    <img
                      src={profilActifCourant.logo_data}
                      alt={translate("Logo")}
                      style={{
                        width: 68,
                        height: 68,
                        objectFit: 'contain',
                        borderRadius: 6,
                        border: '1px solid var(--border)',
                        background: '#fff',
                        padding: 4,
                      }}
                    />
                  )}
                  <div>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 4 }}>
                      <span className="badge badge-green">{translate("★ Profil Actif")}</span>
                      <span className="badge badge-blue">
                        {typeLibelle(profilActifCourant.type_profil)}
                      </span>
                      {profilActifCourant.forme_juridique && (
                        <span className="badge badge-orange">
                          {profilActifCourant.forme_juridique}
                        </span>
                      )}
                    </div>
                    <h3 style={{ margin: '4px 0' }}>
                      {profilActifCourant.nom}{' '}
                      <span style={{ color: 'var(--muted)', fontSize: 12 }}>
                        ({profilActifCourant.code})
                      </span>
                    </h3>
                    {profilActifCourant.activite && (
                      <div style={{ fontSize: 12, marginBottom: 4 }}>
                        {profilActifCourant.activite}
                        {profilActifCourant.capital_social
                          ? ` • Capital : ${profilActifCourant.capital_social}`
                          : ''}
                      </div>
                    )}
                    <div style={{ color: 'var(--muted)', lineHeight: 1.65, fontSize: 12 }}>
                      <div>
                        📍 {profilActifCourant.adresse || '—'}
                        {profilActifCourant.ville ? `, ${profilActifCourant.ville}` : ''}
                        {profilActifCourant.code_postal ? ` (${profilActifCourant.code_postal})` : ''}
                      </div>
                      <div>
                        📞 {profilActifCourant.telephone || '—'}
                        {profilActifCourant.telephone2 ? ` / ${profilActifCourant.telephone2}` : ''}
                        {' | '}✉ {profilActifCourant.email || '—'}
                        {profilActifCourant.site_web ? ` | 🌐 ${profilActifCourant.site_web}` : ''}
                      </div>
                      <div>
                        {translate("NIF :")}{" "}{profilActifCourant.nif || '—'} {" "}{translate("| NIS :")}{' '}
                        {profilActifCourant.nis || '—'} {" "}{translate("| NRC :")}{' '}
                        {profilActifCourant.nrc || '—'} {" "}{translate("| AI :")}{' '}
                        {profilActifCourant.art_imp || '—'}
                      </div>
                      <div>
                        🏦 {profilActifCourant.banque || '—'} {" "}{translate("| RIB :")}{' '}
                        {profilActifCourant.rib || '—'} {" "}{translate("| Devise :")}{' '}
                        {profilActifCourant.devise || 'DA'} {" "}{translate("| TVA défaut :")}{' '}
                        {profilActifCourant.tva_defaut ?? 19}{translate("% | Préfixes :")}{' '}
                        {profilActifCourant.prefixe_bv || 'BV'} /{' '}
                        {profilActifCourant.prefixe_facture || 'FAC'}
                      </div>
                    </div>
                  </div>
                </div>
                <button
                  className="btn"
                  onClick={() => openEditProfil(profilActifCourant)}
                >
                  {translate("✏ Modifier le profil actif")}</button>
              </div>
            )}

            <div className="toolbar">
              <input
                className="input"
                style={{ minWidth: 240 }}
                placeholder={translate("Rechercher nom, code, ville, NIF...")}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <select
                className="select"
                value={profilTypeFilter}
                onChange={(e) => setProfilTypeFilter(e.target.value)}
                title={translate("Filtrer par type de profil")}
              >
                <option value="Tous">{translate("Type de profil : Tous")}</option>
                {TYPES_PROFIL.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
              <select
                className="select"
                value={profilStatutFilter}
                onChange={(e) => setProfilStatutFilter(e.target.value)}
                title={translate("Filtrer par statut")}
              >
                <option value="Tous">{translate("Statut : Tous")}</option>
                <option value="Actifs">{translate("Actifs uniquement")}</option>
                <option value="Inactifs">{translate("Désactivés uniquement")}</option>
              </select>
            </div>

            <div style={{ display: 'grid', gap: 12 }}>
              {profilsFiltres.map((pr: any) => (
                <div
                  key={pr.id}
                  className="card"
                  style={{ opacity: pr.actif === 0 ? 0.65 : 1 }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'flex-start',
                      gap: 12,
                      flexWrap: 'wrap',
                    }}
                  >
                    <div style={{ flex: 1, minWidth: 240 }}>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                          flexWrap: 'wrap',
                          marginBottom: 6,
                        }}
                      >
                        <strong style={{ fontSize: 15 }}>
                          {pr.nom} ({pr.code})
                        </strong>
                        {pr.est_defaut === 1 && (
                          <span className="badge badge-green">{translate("★ Par défaut")}</span>
                        )}
                        <span className="badge badge-blue">
                          {typeLibelle(pr.type_profil)}
                        </span>
                        {pr.forme_juridique && (
                          <span className="badge badge-orange">
                            {pr.forme_juridique}
                          </span>
                        )}
                        {pr.actif === 0 && (
                          <span className="badge badge-red">{translate("Désactivé")}</span>
                        )}
                      </div>
                      <div style={{ color: 'var(--muted)', lineHeight: 1.65, fontSize: 12 }}>
                        <div>
                          {translate("Adresse :")}{" "}{pr.adresse || '—'}
                          {pr.ville ? `, ${pr.ville}` : ''} {" "}{translate("| Tél :")}{' '}
                          {pr.telephone || '—'} {" "}{translate("| Email :")}{" "}{pr.email || '—'}
                        </div>
                        <div>
                          {translate("NIF :")}{" "}{pr.nif || '—'} {" "}{translate("| NIS :")}{" "}{pr.nis || '—'} {" "}{translate("| NRC :")}{' '}
                          {pr.nrc || '—'} {" "}{translate("| Art. Imp. :")}{" "}{pr.art_imp || '—'}
                        </div>
                        {(pr.banque || pr.rib) && (
                          <div>
                            {translate("Banque :")}{" "}{pr.banque || '—'} {" "}{translate("| RIB :")}{" "}{pr.rib || '—'}
                          </div>
                        )}
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                      {pr.est_defaut !== 1 && (
                        <button
                          className="btn btn-green"
                          style={{ padding: '5px 10px' }}
                          onClick={() => activerProfilDefaut(pr)}
                        >
                          {translate("★ Activer par défaut")}</button>
                      )}
                      <button
                        className="btn btn-muted"
                        style={{ padding: '5px 10px' }}
                        onClick={() => openEditProfil(pr)}
                      >
                        {translate("✏ Modifier")}</button>
                      <button
                        className="btn btn-muted"
                        style={{ padding: '5px 10px' }}
                        onClick={() => dupliquerProfil(pr)}
                      >
                        {translate("📋 Dupliquer")}</button>
                      {pr.est_defaut !== 1 && (
                        <button
                          className="btn btn-orange"
                          style={{ padding: '5px 10px' }}
                          onClick={() => toggleActifProfil(pr)}
                        >
                          {pr.actif === 0 ? '▶ Activer' : '⏸ Désactiver'}
                        </button>
                      )}
                      {pr.est_defaut !== 1 &&
                        (confirmDeleteProfilId === pr.id ? (
                          <span style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>
                            <button
                              className="btn btn-red"
                              style={{ padding: '5px 9px' }}
                              onClick={() => supprimerProfil(pr.id)}
                            >
                              {translate("Confirmer")}</button>
                            <button
                              className="btn btn-muted"
                              style={{ padding: '5px 9px' }}
                              onClick={() => setConfirmDeleteProfilId(null)}
                            >
                              {translate("Non")}</button>
                          </span>
                        ) : (
                          <button
                            className="btn btn-red"
                            style={{ padding: '5px 10px' }}
                            onClick={() => setConfirmDeleteProfilId(pr.id)}
                          >
                            {translate("🗑 Supprimer")}</button>
                        ))}
                    </div>
                  </div>
                </div>
              ))}
              {profilsFiltres.length === 0 && (
                <div className="card" style={{ color: 'var(--muted)' }}>
                  {translate("Aucun profil entreprise ne correspond aux filtres.")}</div>
              )}
            </div>

            <ProfilDocsAndSystemSection
              token={token}
              profils={data}
              themeKey={themeKey}
              onChangeTheme={onChangeTheme}
              onMessage={(m) => setMessage(m)}
              onError={(e) => setError(e)}
              onReload={() => loadPage()}
            />
          </>
        );
      })()}

      {showImportProdModal && (
        <Suspense fallback={null}>
          <ImportProduitsModal
            token={token}
            onClose={() => setShowImportProdModal(false)}
            onImported={(summary) => {
              setMessage(summary);
              loadPage(showArchived);
            }}
          />
        </Suspense>
      )}

      {/* ── MODAL PRODUIT (CRÉATION / ÉDITION AVEC COMBOBOX UNITÉ, FOURNISSEUR, TVA, MARGE) ── */}
      {showProdModal && (
        <div className="modal-backdrop">
          <div className="modal-panel">
            <h3 style={{ marginTop: 0 }}>
              {editingProdId ? '✏ Modifier Produit' : '+ Nouveau Produit'}
            </h3>
            <form onSubmit={submitProduit} className="form-grid">
              <div className="form-field">
                <label>{translate("Code (auto si vide)")}</label>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    className="input"
                    style={{ flex: 1 }}
                    value={prodForm.code}
                    disabled={editingProdId !== null}
                    onChange={(e) =>
                      setProdForm({ ...prodForm, code: e.target.value })
                    }
                  />
                  {editingProdId === null && (
                    <button
                      type="button"
                      className="btn btn-muted"
                      title={translate("Régénérer code")}
                      onClick={() =>
                        setProdForm({
                          ...prodForm,
                          code: `PRD-${Math.floor(1000 + Math.random() * 9000)}`,
                        })
                      }
                    >
                      🔄
                    </button>
                  )}
                </div>
              </div>
              <div className="form-field">
                <label>{translate("Code Barre (EAN)")}</label>
                <input
                  className="input"
                  value={prodForm.barcode}
                  onChange={(e) =>
                    setProdForm({ ...prodForm, barcode: e.target.value })
                  }
                />
              </div>
              <div className="form-field">
                <label>{translate("Désignation *")}</label>
                <input
                  className="input"
                  value={prodForm.designation}
                  onChange={(e) =>
                    setProdForm({ ...prodForm, designation: e.target.value })
                  }
                  required
                />
              </div>
              <div className="form-field">
                <label>{translate("Marque")}</label>
                <div style={{ display: 'flex', gap: 4 }}>
                  <input
                    className="input"
                    style={{ flex: 1 }}
                    list="marques-datalist"
                    value={prodForm.marque}
                    onChange={(e) =>
                      setProdForm({ ...prodForm, marque: e.target.value })
                    }
                  />
                  <datalist id="marques-datalist">
                    {marquesList.map((m) => (
                      <option key={m} value={m} />
                    ))}
                  </datalist>
                  <button
                    type="button"
                    className="btn btn-muted"
                    title={translate("Ajouter / gérer les marques")}
                    onClick={() => {
                      setMarqueMsg(null);
                      setNouvelleMarque(prodForm.marque.trim());
                      setRenomId(null);
                      setPanneauMarque(true);
                      void chargerMarques();
                    }}
                  >
                    +
                  </button>
                </div>
                {panneauMarque && (
                  <div
                    style={{
                      marginTop: 8,
                      padding: 8,
                      border: '1px solid var(--border, #8884)',
                      borderRadius: 6,
                    }}
                  >
                    <div style={{ display: 'flex', gap: 4 }}>
                      <input
                        className="input"
                        style={{ flex: 1 }}
                        autoFocus
                        placeholder={translate("Nom de la nouvelle marque")}
                        value={nouvelleMarque}
                        onChange={(e) => setNouvelleMarque(e.target.value)}
                      />
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={async () => {
                          const nom = nouvelleMarque.trim();
                          if (!nom) {
                            setMarqueMsg('Saisissez le nom de la marque.');
                            return;
                          }
                          try {
                            const r = await apiFetch<{ nom: string; deja_existante: boolean }>(
                              '/api/bureau/produits/marques',
                              { method: 'POST', token, body: JSON.stringify({ nom }) }
                            );
                            setProdForm({ ...prodForm, marque: r.nom });
                            setNouvelleMarque('');
                            setMarqueMsg(
                              r.deja_existante
                                ? `La marque "${r.nom}" existe déjà : elle a été sélectionnée.`
                                : `✓ Marque "${r.nom}" enregistrée.`
                            );
                            await chargerMarques();
                          } catch (err) {
                            setMarqueMsg(
                              err instanceof Error ? err.message : "Impossible d'ajouter la marque."
                            );
                          }
                        }}
                      >
                        {translate("Enregistrer")}</button>
                      <button
                        type="button"
                        className="btn btn-muted"
                        onClick={() => setPanneauMarque(false)}
                      >
                        {translate("Fermer")}</button>
                    </div>
                    {marqueMsg && (
                      <small style={{ display: 'block', marginTop: 4 }}>{marqueMsg}</small>
                    )}
                    <div style={{ marginTop: 8, maxHeight: 180, overflowY: 'auto' }}>
                      {marquesGerees.map((m) => (
                        <div
                          key={m.id}
                          style={{ display: 'flex', gap: 4, alignItems: 'center', padding: '2px 0' }}
                        >
                          {renomId === m.id ? (
                            <>
                              <input
                                className="input"
                                style={{ flex: 1 }}
                                autoFocus
                                value={renomVal}
                                onChange={(e) => setRenomVal(e.target.value)}
                              />
                              <button
                                type="button"
                                className="btn btn-primary"
                                onClick={async () => {
                                  try {
                                    await apiFetch(`/api/bureau/produits/marques/${m.id}`, {
                                      method: 'PUT',
                                      token,
                                      body: JSON.stringify({ nom: renomVal }),
                                    });
                                    if (prodForm.marque.trim().toLowerCase() === m.nom.toLowerCase()) {
                                      setProdForm({ ...prodForm, marque: renomVal.trim() });
                                    }
                                    setRenomId(null);
                                    setMarqueMsg(`✓ Marque renommée en "${renomVal.trim()}".`);
                                    await chargerMarques();
                                  } catch (err) {
                                    setMarqueMsg(
                                      err instanceof Error ? err.message : 'Renommage impossible.'
                                    );
                                  }
                                }}
                              >
                                {translate("OK")}</button>
                              <button
                                type="button"
                                className="btn btn-muted"
                                onClick={() => setRenomId(null)}
                              >
                                {translate("Annuler")}</button>
                            </>
                          ) : (
                            <>
                              <span style={{ flex: 1 }}>
                                {m.nom}{' '}
                                <small style={{ opacity: 0.6 }}>({m.nb_produits} {" "}{translate("produit(s))")}</small>
                              </span>
                              <button
                                type="button"
                                className="btn btn-muted"
                                title={translate("Renommer")}
                                onClick={() => {
                                  setRenomId(m.id);
                                  setRenomVal(m.nom);
                                  setMarqueMsg(null);
                                }}
                              >
                                ✎
                              </button>
                              <button
                                type="button"
                                className="btn btn-muted"
                                title={translate("Supprimer")}
                                onClick={async () => {
                                  if (!window.confirm(`Supprimer la marque "${m.nom}" ?`)) return;
                                  try {
                                    await apiFetch(`/api/bureau/produits/marques/${m.id}`, {
                                      method: 'DELETE',
                                      token,
                                    });
                                    setMarqueMsg(`✓ Marque "${m.nom}" supprimée.`);
                                    await chargerMarques();
                                  } catch (err) {
                                    setMarqueMsg(
                                      err instanceof Error ? err.message : 'Suppression impossible.'
                                    );
                                  }
                                }}
                              >
                                🗑
                              </button>
                            </>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="form-field">
                <label>{translate("Type d'Unité *")}</label>
                <select
                  className="select"
                  value={uniteChoice}
                  onChange={(e) => setUniteChoice(e.target.value)}
                >
                  {unitesList.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                  <option value="Autre...">{translate("Autre (personnalisée)...")}</option>
                </select>
                {uniteChoice === 'Autre...' && (
                  <div style={{ display: 'flex', gap: 4, marginTop: 6 }}>
                    <input
                      className="input"
                      style={{ flex: 1 }}
                      placeholder={translate("Saisir l'unité...")}
                      value={uniteCustom}
                      onChange={(e) => setUniteCustom(e.target.value)}
                      required
                    />
                    <button
                      type="button"
                      className="btn btn-muted"
                      title={translate("Enregistrer cette unité")}
                      onClick={async () => {
                        const nom = uniteCustom.trim();
                        if (!nom) return;
                        await apiFetch('/api/bureau/produits/unites', {
                          method: 'POST',
                          token,
                          body: JSON.stringify({ nom }),
                        });
                        if (!unitesList.includes(nom)) {
                          setUnitesList([...unitesList, nom]);
                        }
                        setUniteChoice(nom);
                        setUniteCustom('');
                        setMessage(`Unité "${nom}" ajoutée.`);
                      }}
                    >
                      +
                    </button>
                  </div>
                )}
              </div>

              <div className="form-field">
                <label>{translate("Facteur conversion (pcs / unité)")}</label>
                <input
                  type="number"
                  min={1}
                  className="input"
                  value={prodForm.facteur_conversion}
                  onChange={(e) =>
                    setProdForm({
                      ...prodForm,
                      facteur_conversion: e.target.value,
                    })
                  }
                />
              </div>

              <div className="form-field">
                <label>{translate("Fournisseur principal")}</label>
                <select
                  className="select"
                  value={prodForm.fournisseur}
                  onChange={(e) =>
                    setProdForm({ ...prodForm, fournisseur: e.target.value })
                  }
                >
                  <option value="">{translate("— Aucun —")}</option>
                  {fournisseursList.map((f) => (
                    <option key={f.id} value={f.nom}>
                      {f.nom}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-field">
                <label>{translate("TVA (%)")}</label>
                <select
                  className="select"
                  value={prodForm.tva}
                  onChange={(e) =>
                    setProdForm({ ...prodForm, tva: e.target.value })
                  }
                >
                  <option value="0">{translate("0 % (Exonéré)")}</option>
                  <option value="9">{translate("9 % (Réduit)")}</option>
                  <option value="19">{translate("19 % (Normal)")}</option>
                </select>
              </div>

              <div className="form-field">
                <label>{translate("Prix d'Achat (DA)")}</label>
                <input
                  type="number"
                  step="0.01"
                  className="input"
                  value={prodForm.prix_achat}
                  onChange={(e) =>
                    setProdForm({ ...prodForm, prix_achat: e.target.value })
                  }
                />
              </div>

              <div className="form-field">
                <label>{translate("Calcul rapide par Marge (%)")}</label>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    type="number"
                    className="input"
                    style={{ width: 80 }}
                    value={margePct}
                    onChange={(e) => setMargePct(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn btn-muted"
                    onClick={appliquerMargeSurPrixAchat}
                  >
                    {translate("Appliquer %")}</button>
                </div>
              </div>

              <div className="form-field">
                <label>{translate("Prix Détail (DA)")}</label>
                <input
                  type="number"
                  step="0.01"
                  className="input"
                  value={prodForm.prix_detail}
                  onChange={(e) =>
                    setProdForm({ ...prodForm, prix_detail: e.target.value })
                  }
                />
              </div>
              <div className="form-field">
                <label>{translate("Prix Gros (DA)")}</label>
                <input
                  type="number"
                  step="0.01"
                  className="input"
                  value={prodForm.prix_gros}
                  onChange={(e) =>
                    setProdForm({ ...prodForm, prix_gros: e.target.value })
                  }
                />
              </div>
              <div className="form-field">
                <label>{translate("Prix Super Gros (DA)")}</label>
                <input
                  type="number"
                  step="0.01"
                  className="input"
                  value={prodForm.prix_super_gros}
                  onChange={(e) =>
                    setProdForm({
                      ...prodForm,
                      prix_super_gros: e.target.value,
                    })
                  }
                />
              </div>
              <div className="form-field">
                <label>{translate("Prix Spécial (DA)")}</label>
                <input
                  type="number"
                  step="0.01"
                  className="input"
                  value={prodForm.prix_special}
                  onChange={(e) =>
                    setProdForm({ ...prodForm, prix_special: e.target.value })
                  }
                />
              </div>

              {!editingProdId && (
                <>
                  <div className="form-field">
                    <label>{translate("Stock Initial (pcs)")}</label>
                    <input
                      type="number"
                      className="input"
                      value={prodForm.stock_actuel}
                      onChange={(e) =>
                        setProdForm({ ...prodForm, stock_actuel: e.target.value })
                      }
                    />
                  </div>
                  {depotsList.length > 0 && (
                    <div className="form-field">
                      <label>{translate("Dépôt du Stock Initial")}</label>
                      <select
                        className="select"
                        value={prodDepotId}
                        onChange={(e) => setProdDepotId(Number(e.target.value))}
                      >
                        {depotsList.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.nom} ({d.code}){d.est_principal === 1 ? ' ★' : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </>
              )}
              <div className="form-field" style={{ gridColumn: '1 / -1' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <input
                    type="checkbox"
                    checked={prodForm.suivi_lots}
                    onChange={(e) =>
                      setProdForm({ ...prodForm, suivi_lots: e.target.checked })
                    }
                  />
                  {translate("Produit périssable : suivre les lots et dates d’expiration")}
                </label>
                {prodForm.suivi_lots && !editingProdId && Number(prodForm.stock_actuel) > 0 && (
                  <div className="form-grid" style={{ marginTop: 8 }}>
                    <div className="form-field">
                      <label>{translate("Lot du stock initial")}</label>
                      <input
                        className="input"
                        value={prodForm.numero_lot}
                        required
                        onChange={(e) =>
                          setProdForm({ ...prodForm, numero_lot: e.target.value })
                        }
                      />
                    </div>
                    <div className="form-field">
                      <label>{translate("Expiration du stock initial")}</label>
                      <input
                        type="date"
                        className="input"
                        value={prodForm.date_expiration}
                        required
                        onChange={(e) =>
                          setProdForm({ ...prodForm, date_expiration: e.target.value })
                        }
                      />
                    </div>
                  </div>
                )}
              </div>
              <div className="form-field">
                <label>{translate("Stock Minimum Alerte (pcs)")}</label>
                <input
                  type="number"
                  className="input"
                  value={prodForm.stock_min}
                  onChange={(e) =>
                    setProdForm({ ...prodForm, stock_min: e.target.value })
                  }
                />
              </div>
              <div
                style={{
                  gridColumn: '1 / -1',
                  display: 'flex',
                  gap: 8,
                  justifyContent: 'space-between',
                  marginTop: 8,
                }}
              >
                <button
                  type="button"
                  className="btn btn-muted"
                  onClick={() => {
                    if (editingProdId) {
                      setPalForm({ ...palForm, produit_id: editingProdId });
                    }
                    setShowProdModal(false);
                    onNavigate('grille_prix');
                  }}
                >
                  {translate("📊 Gérer Paliers")}</button>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-muted"
                    onClick={() => setShowProdModal(false)}
                  >
                    {translate("Annuler")}</button>
                  <button type="submit" className="btn btn-green">
                    {editingProdId ? 'Mettre à jour' : 'Enregistrer'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {lotModalProd && lotModalData && (
        <div className="modal-backdrop">
          <div className="modal-panel" style={{ maxWidth: 720 }}>
            <h3 style={{ marginTop: 0 }}>
              {translate("Lots et expirations —")} {lotModalProd.designation}
            </h3>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{translate("Dépôt")}</th>
                    <th>{translate("Lot")}</th>
                    <th>{translate("Expiration")}</th>
                    <th>{translate("Quantité")}</th>
                    <th>{translate("État")}</th>
                  </tr>
                </thead>
                <tbody>
                  {lotModalData.lots.map((lot: any) => (
                    <tr key={lot.id}>
                      <td>{depotsList.find((d) => d.id === lot.depot_id)?.nom || lot.depot_id}</td>
                      <td>{lot.numero_lot}</td>
                      <td>{lot.date_expiration || '—'}</td>
                      <td>{lot.quantite}</td>
                      <td>
                        <span
                          className={`badge ${
                            lot.date_expiration && lot.date_expiration < new Date().toISOString().slice(0, 10)
                              ? 'badge-red'
                              : 'badge-green'
                          }`}
                        >
                          {lot.date_expiration && lot.date_expiration < new Date().toISOString().slice(0, 10)
                            ? translate("Expiré")
                            : translate("Valide")}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {lotModalData.lots.length === 0 && (
                    <tr>
                      <td colSpan={5} style={{ textAlign: 'center', color: 'var(--muted)' }}>
                        {translate("Aucun lot affecté. Le stock non affecté ne peut pas être vendu.")}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <div style={{ margin: '12px 0', fontSize: 12, color: 'var(--muted)' }}>
              {lotModalData.stocks.map((stock: any) => (
                <div key={stock.depot_id}>
                  {stock.depot_nom}: {translate("à affecter")} {stock.quantite_a_affecter}
                </div>
              ))}
            </div>
            {(userRole === 'admin' || userRole === 'gestionnaire') && (
              <form onSubmit={affecterLotProduit} className="form-grid">
                <div className="form-field">
                  <label>{translate("Dépôt")}</label>
                  <select
                    className="select"
                    value={lotForm.depot_id}
                    onChange={(e) => setLotForm({ ...lotForm, depot_id: e.target.value })}
                  >
                    {lotModalData.stocks.map((stock: any) => (
                      <option key={stock.depot_id} value={stock.depot_id}>
                        {stock.depot_nom} ({translate("à affecter")}: {stock.quantite_a_affecter})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="form-field">
                  <label>{translate("Numéro de lot")}</label>
                  <input
                    className="input"
                    required
                    value={lotForm.numero_lot}
                    onChange={(e) => setLotForm({ ...lotForm, numero_lot: e.target.value })}
                  />
                </div>
                <div className="form-field">
                  <label>{translate("Date d’expiration")}</label>
                  <input
                    type="date"
                    className="input"
                    required
                    value={lotForm.date_expiration}
                    onChange={(e) => setLotForm({ ...lotForm, date_expiration: e.target.value })}
                  />
                </div>
                <div className="form-field">
                  <label>{translate("Quantité à affecter")}</label>
                  <input
                    type="number"
                    step="any"
                    min="0.0001"
                    max={lotModalData.stocks.find((s: any) => s.depot_id === Number(lotForm.depot_id))?.quantite_a_affecter || 0}
                    className="input"
                    required
                    value={lotForm.quantite}
                    onChange={(e) => setLotForm({ ...lotForm, quantite: e.target.value })}
                  />
                </div>
                <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-muted"
                    onClick={() => {
                      setLotModalProd(null);
                      setLotModalData(null);
                    }}
                  >
                    {translate("Fermer")}
                  </button>
                  <button
                    type="submit"
                    className="btn btn-green"
                    disabled={
                      Number(lotForm.quantite) <= 0 ||
                      Number(lotForm.quantite) >
                        (lotModalData.stocks.find((s: any) => s.depot_id === Number(lotForm.depot_id))
                          ?.quantite_a_affecter || 0)
                    }
                  >
                    {translate("Affecter le lot")}
                  </button>
                </div>
              </form>
            )}
            {userRole !== 'admin' && userRole !== 'gestionnaire' && (
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className="btn btn-muted"
                  onClick={() => {
                    setLotModalProd(null);
                    setLotModalData(null);
                  }}
                >
                  {translate("Fermer")}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── MODAL AJUSTEMENT STOCK ── */}
      {ajustProd && (
        <div className="modal-backdrop">
          <div className="modal-panel" style={{ maxWidth: 440 }}>
            <h3 style={{ marginTop: 0 }}>
              {translate("⚙ Ajustement de Stock —")}{" "}{ajustProd.designation}
            </h3>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await apiFetch(
                  `/api/bureau/produits/${ajustProd.id}/ajuster-stock`,
                  {
                    method: 'POST',
                    token,
                    body: JSON.stringify({
                      nouveau_stock: Number(ajustStockVal),
                      motif: ajustMotif,
                      depot_id: ajustDepotId || undefined,
                    }),
                  }
                );
                setAjustProd(null);
                setMessage('Stock ajusté et tracé dans le journal.');
                loadPage();
              }}
              style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
            >
              {depotsList.length > 0 && (
                <div className="form-field">
                  <label>{translate("Dépôt concerné")}</label>
                  <select
                    className="select"
                    value={ajustDepotId}
                    onChange={(e) => {
                      const nextDep = Number(e.target.value);
                      setAjustDepotId(nextDep);
                      setAjustStockVal(String(getStockInDepot(ajustProd, nextDep)));
                    }}
                  >
                    {depotsList.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.nom} ({d.code}{translate(") — Stock:")}{" "}{getStockInDepot(ajustProd, d.id)} {" "}{translate("pcs")}</option>
                    ))}
                  </select>
                </div>
              )}
              <div className="form-field">
                <label>
                  {translate("Stock actuel (dépôt) :")}{" "}{getStockInDepot(ajustProd, ajustDepotId)} {" "}{translate("pcs (Global :")}{" "}{ajustProd.stock_actuel} {" "}{translate("pcs)")}</label>
                <input
                  type="number"
                  className="input"
                  value={ajustStockVal}
                  onChange={(e) => setAjustStockVal(e.target.value)}
                  required
                />
              </div>
              <div className="form-field">
                <label>{translate("Motif de l'ajustement")}</label>
                <input
                  className="input"
                  value={ajustMotif}
                  onChange={(e) => setAjustMotif(e.target.value)}
                  required
                />
              </div>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className="btn btn-muted"
                  onClick={() => setAjustProd(null)}
                >
                  {translate("Annuler")}</button>
                <button type="submit" className="btn btn-orange">
                  {translate("Valider Ajustement")}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── MODAL TIERS (CRÉATION / ÉDITION) ── */}
      {showTiersModal && (
        <div className="modal-backdrop">
          <div className="modal-panel">
            <h3 style={{ marginTop: 0 }}>
              {editingTiersId ? '✏ Modifier ' : '+ Nouveau '}
              {pageKey === 'clients' ? 'Client' : 'Fournisseur'}
            </h3>
            <form onSubmit={submitTiers} className="form-grid">
              <div className="form-field">
                <label>{translate("Code (auto si vide)")}</label>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    className="input"
                    style={{ flex: 1 }}
                    value={tiersForm.code}
                    disabled={editingTiersId !== null}
                    onChange={(e) =>
                      setTiersForm({ ...tiersForm, code: e.target.value })
                    }
                  />
                  {editingTiersId === null && (
                    <button
                      type="button"
                      className="btn btn-muted"
                      title={translate("Régénérer code")}
                      onClick={() =>
                        setTiersForm({
                          ...tiersForm,
                          code: `${pageKey === 'clients' ? 'CLT' : 'FRN'}-${Math.floor(1000 + Math.random() * 9000)}`,
                        })
                      }
                    >
                      🔄
                    </button>
                  )}
                </div>
              </div>
              <div className="form-field">
                <label>{translate("Nom *")}</label>
                <input
                  className="input"
                  value={tiersForm.nom}
                  onChange={(e) =>
                    setTiersForm({ ...tiersForm, nom: e.target.value })
                  }
                  required
                />
              </div>
              <div className="form-field">
                <label>{translate("Téléphone")}</label>
                <input
                  className="input"
                  value={tiersForm.tel}
                  onChange={(e) =>
                    setTiersForm({ ...tiersForm, tel: e.target.value })
                  }
                />
              </div>
              <div className="form-field">
                <label>{translate("Adresse")}</label>
                <input
                  className="input"
                  value={tiersForm.adresse}
                  onChange={(e) =>
                    setTiersForm({ ...tiersForm, adresse: e.target.value })
                  }
                />
              </div>
              <div className="form-field">
                <label>{translate("Email")}</label>
                <input
                  className="input"
                  value={tiersForm.email}
                  onChange={(e) =>
                    setTiersForm({ ...tiersForm, email: e.target.value })
                  }
                />
              </div>
              {pageKey === 'clients' ? (
                <>
                  <div
                    style={{
                      gridColumn: '1 / -1',
                      fontSize: 12,
                      fontWeight: 700,
                      color: 'var(--muted)',
                      borderBottom: '1px solid var(--border)',
                      paddingBottom: 6,
                    }}
                  >
                    Identifiants fiscaux du client
                  </div>
                  <div className="form-field">
                    <label>{translate("NIF")}</label>
                    <input
                      className="input"
                      value={tiersForm.nif}
                      onChange={(e) => setTiersForm({ ...tiersForm, nif: e.target.value })}
                    />
                  </div>
                  <div className="form-field">
                    <label>{translate("NIS")}</label>
                    <input
                      className="input"
                      value={tiersForm.nis}
                      onChange={(e) => setTiersForm({ ...tiersForm, nis: e.target.value })}
                    />
                  </div>
                  <div className="form-field">
                    <label>{translate("RC — Registre de commerce")}</label>
                    <input
                      className="input"
                      value={tiersForm.rc}
                      onChange={(e) => setTiersForm({ ...tiersForm, rc: e.target.value })}
                    />
                  </div>
                  <div className="form-field">
                    <label>{translate("AI — Article d’imposition")}</label>
                    <input
                      className="input"
                      value={tiersForm.ai}
                      onChange={(e) => setTiersForm({ ...tiersForm, ai: e.target.value })}
                    />
                  </div>
                  <div className="form-field">
                    <label>{translate("Niveau de Prix")}</label>
                    <select
                      className="select"
                      value={tiersForm.niveau_prix}
                      onChange={(e) =>
                        setTiersForm({
                          ...tiersForm,
                          niveau_prix: e.target.value,
                        })
                      }
                    >
                      <option value="detail">{translate("Détail")}</option>
                      <option value="gros">{translate("Gros")}</option>
                      <option value="super_gros">{translate("Super Gros")}</option>
                      <option value="special">{translate("Spécial")}</option>
                    </select>
                  </div>
                  <div className="form-field">
                    <label>{translate("Mot de passe portail (laisser vide = inchangé)")}</label>
                    <input
                      type="password"
                      className="input"
                      value={tiersForm.password}
                      onChange={(e) =>
                        setTiersForm({ ...tiersForm, password: e.target.value })
                      }
                    />
                  </div>
                  <div className="form-field">
                    <label>{translate("Plafond Crédit (DA, 0 = illimité)")}</label>
                    <input
                      type="number"
                      min="0"
                      step="100"
                      className="input"
                      value={tiersForm.plafond_credit}
                      onChange={(e) =>
                        setTiersForm({
                          ...tiersForm,
                          plafond_credit: e.target.value,
                        })
                      }
                    />
                  </div>
                  <div className="form-field" style={{ justifyContent: 'flex-end' }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <input
                        type="checkbox"
                        checked={tiersForm.bloquer_si_depasse}
                        onChange={(e) =>
                          setTiersForm({
                            ...tiersForm,
                            bloquer_si_depasse: e.target.checked,
                          })
                        }
                      />
                      {translate("Bloquer ventes/commandes si plafond dépassé")}</label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6 }}>
                      <input
                        type="checkbox"
                        checked={tiersForm.portail_actif}
                        onChange={(e) =>
                          setTiersForm({
                            ...tiersForm,
                            portail_actif: e.target.checked,
                          })
                        }
                      />
                      {translate("Accès Portail Client activé")}</label>
                  </div>
                </>
              ) : (
                <>
                  <div className="form-field">
                    <label>{translate("NIF")}</label>
                    <input
                      className="input"
                      value={tiersForm.nif}
                      onChange={(e) =>
                        setTiersForm({ ...tiersForm, nif: e.target.value })
                      }
                    />
                  </div>
                  <div className="form-field">
                    <label>{translate("Délai d’approvisionnement (jours)")}</label>
                    <input
                      type="number"
                      min="0"
                      max="3650"
                      step="1"
                      className="input"
                      value={tiersForm.delai_approvisionnement_jours}
                      onChange={(e) =>
                        setTiersForm({
                          ...tiersForm,
                          delai_approvisionnement_jours: e.target.value,
                        })
                      }
                    />
                  </div>
                </>
              )}
              <div
                style={{
                  gridColumn: '1 / -1',
                  display: 'flex',
                  gap: 8,
                  justifyContent: 'flex-end',
                  marginTop: 8,
                }}
              >
                <button
                  type="button"
                  className="btn btn-muted"
                  onClick={() => setShowTiersModal(false)}
                >
                  {translate("Annuler")}</button>
                <button type="submit" className="btn btn-green">
                  {translate("Enregistrer")}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── MODAL DETTE / SOLDE INITIAL TIERS ── */}
      {detteTiers && (
        <div className="modal-backdrop">
          <div className="modal-panel" style={{ maxWidth: 460 }}>
            <h3 style={{ marginTop: 0 }}>
              {translate("💵 Dette / Solde Initial —")}{" "}{detteTiers.item.nom}
            </h3>
            <p style={{ color: 'var(--muted)', fontSize: 12 }}>
              {translate("Solde actuel :")}{" "}<strong style={{ color: 'var(--orange)' }}>{fmtDA(detteTiers.item.solde)}</strong>
              {Number(detteTiers.item.solde_initial || 0) > 0 &&
                ` (dont solde initial : ${fmtDA(detteTiers.item.solde_initial)})`}
            </p>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const ep = detteTiers.kind === 'client' ? 'clients' : 'fournisseurs';
                await apiFetch(`/api/bureau/${ep}/${detteTiers.item.id}/solde-initial`, {
                  method: 'POST',
                  token,
                  body: JSON.stringify({
                    ...detteForm,
                    montant: Number(detteForm.montant),
                    caisse_id: detteForm.mode === 'remboursement' ? (detteCaisseId || undefined) : undefined,
                  }),
                });
                setDetteTiers(null);
                setMessage('Solde / dette mis à jour.');
                loadPage();
              }}
              style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
            >
              <div className="form-field">
                <label>{translate("Opération")}</label>
                <select
                  className="select"
                  value={detteForm.mode}
                  onChange={(e) =>
                    setDetteForm({ ...detteForm, mode: e.target.value as any })
                  }
                >
                  <option value="solde_initial">{translate("Définir Solde Initial (report dette)")}</option>
                  <option value="remboursement">{translate("Remboursement rapide")}</option>
                </select>
              </div>
              <div className="form-field">
                <label>{translate("Montant (DA)")}</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  className="input"
                  value={detteForm.montant}
                  onChange={(e) => setDetteForm({ ...detteForm, montant: e.target.value })}
                  required
                />
              </div>
              {detteForm.mode === 'remboursement' && (
                <>
                  <div className="form-field">
                    <label>{translate("Mode de règlement")}</label>
                    <select
                      className="select"
                      value={detteForm.mode_reglement}
                      onChange={(e) =>
                        setDetteForm({ ...detteForm, mode_reglement: e.target.value })
                      }
                    >
                      <option value="Espèces">{translate("Espèces")}</option>
                      <option value="Chèque">{translate("Chèque")}</option>
                      <option value="Virement">{translate("Virement")}</option>
                    </select>
                  </div>
                  {caissesList.length > 0 && (
                    <div className="form-field">
                      <label>{translate("Caisse / Trésorerie")}</label>
                      <select
                        className="select"
                        value={detteCaisseId}
                        onChange={(e) => setDetteCaisseId(Number(e.target.value))}
                      >
                        {caissesList.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.nom} ({c.code}) — {fmtDA(c.solde_actuel)}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </>
              )}
              <div className="form-field">
                <label>{translate("Motif / Référence")}</label>
                <input
                  className="input"
                  value={detteForm.motif}
                  onChange={(e) => setDetteForm({ ...detteForm, motif: e.target.value })}
                />
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginTop: 6 }}>
                {Number(detteTiers.item.solde_initial || 0) > 0 ? (
                  <button
                    type="button"
                    className="btn btn-red"
                    onClick={async () => {
                      const ep = detteTiers.kind === 'client' ? 'clients' : 'fournisseurs';
                      await apiFetch(`/api/bureau/${ep}/${detteTiers.item.id}/solde-initial`, {
                        method: 'DELETE',
                        token,
                      });
                      setDetteTiers(null);
                      setMessage('Solde initial annulé.');
                      loadPage();
                    }}
                  >
                    {translate("🗑 Effacer Solde Init.")}</button>
                ) : (
                  <span />
                )}
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="button" className="btn btn-muted" onClick={() => setDetteTiers(null)}>
                    {translate("Annuler")}</button>
                  <button type="submit" className="btn btn-green">
                    {translate("Valider")}</button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── MODAL NOUVEAU / ÉDITION BON DE VENTE & VENTE COMPTOIR ── */}
      {showVenteModal && (() => {
        const lineQtePieces = (l: (typeof venteLignes)[number]) => {
          const pr = venteProduits.find((x) => x.id === l.produit_id);
          const facteur = Math.max(1, Number(pr?.facteur_conversion || 1));
          return l.mode_unite === 'colis' && facteur > 1
            ? Number((Number(l.quantite || 0) * facteur).toFixed(4))
            : Number(l.quantite || 0);
        };

        const sousTotalHT = venteLignes.reduce((s, l) => {
          const qp = lineQtePieces(l);
          return s + Math.max(0, Number((qp * Number(l.prix_unitaire || 0) - Number(l.remise || 0)).toFixed(2)));
        }, 0);
        const remVal = Number(venteRemiseVal || 0);
        const remMontant =
          venteRemiseType === 'pourcentage'
            ? Number(((sousTotalHT * Math.min(100, Math.max(0, remVal))) / 100).toFixed(2))
            : venteRemiseType === 'montant'
              ? Number(Math.min(sousTotalHT, Math.max(0, remVal)).toFixed(2))
              : 0;
        const htFinal = Math.max(0, Number((sousTotalHT - remMontant).toFixed(2)));
        const ratioRem = sousTotalHT > 0 ? htFinal / sousTotalHT : 1;
        const totalTVABrut = venteLignes.reduce((s, l) => {
          const pr = venteProduits.find((x) => x.id === l.produit_id);
          const qp = lineQtePieces(l);
          const ht = Math.max(0, Number((qp * Number(l.prix_unitaire || 0) - Number(l.remise || 0)).toFixed(2)));
          const tvaTaux = Number(pr?.tva || 0);
          return s + Number(((ht * tvaTaux) / 100).toFixed(2));
        }, 0);
        const tvaFinale = Number((totalTVABrut * ratioRem).toFixed(2));
        const netAPayer = Number((htFinal + tvaFinale).toFixed(2));
        const totalPiecesBon = venteLignes.reduce((s, l) => s + lineQtePieces(l), 0);

        const verseNum = Number(venteVerse || 0);
        const monnaieARendre = verseNum > netAPayer ? Number((verseNum - netAPayer).toFixed(2)) : 0;
        const resteCredit = netAPayer > verseNum ? Number((netAPayer - verseNum).toFixed(2)) : 0;
        const selectedClient = venteClients.find((c) => c.id === venteClientId);

        const addProductLine = (pr: any) => {
          setVenteModalError(null);
          const idx = venteLignes.findIndex(
            (l) => l.produit_id === pr.id && (l.mode_unite || 'piece') === 'piece'
          );
          if (idx >= 0) {
            const copy = [...venteLignes];
            copy[idx] = { ...copy[idx], quantite: Number((copy[idx].quantite + 1).toFixed(4)) };
            setVenteLignes(copy);
          } else {
            setVenteLignes([
              ...venteLignes,
              {
                produit_id: pr.id,
                quantite: 1,
                prix_unitaire: prixPourClientEtProduit(venteClientId, pr),
                remise: 0,
                niveau_prix: 'client',
                mode_unite: 'piece',
              },
            ]);
          }
          setVenteBarcode('');
        };

        const quickMatches = (() => {
          const q = venteBarcode.trim().toLowerCase();
          if (q.length < 2) return [];
          return venteProduits
            .filter(
              (p) =>
                (p.barcode || '').toLowerCase().includes(q) ||
                (p.code || '').toLowerCase().includes(q) ||
                (p.designation || '').toLowerCase().includes(q)
            )
            .slice(0, 6);
        })();

        const addByBarcode = () => {
          const code = venteBarcode.trim().toLowerCase();
          if (!code) return;
          const exact = venteProduits.find(
            (p) => (p.barcode || '').toLowerCase() === code || p.code.toLowerCase() === code
          );
          if (exact) {
            addProductLine(exact);
            return;
          }
          if (quickMatches.length === 1) {
            addProductLine(quickMatches[0]);
            return;
          }
          setVenteModalError(`Aucun produit exact trouvé pour "${venteBarcode}".`);
        };

        return (
          <div className="modal-backdrop">
            <div className="modal-panel" style={{ maxWidth: 980 }}>
              <h3 style={{ marginTop: 0 }}>
                {editingVenteId
                  ? `✏ Modifier Bon de Vente #${editingVenteId}`
                  : isComptoir
                    ? '🛒 Vente Comptoir (Caisse Rapide)'
                    : '🏷️ Nouveau Bon de Vente'}
              </h3>
              {venteModalError && (
                <div className="alert-box alert-error" style={{ marginBottom: 10 }}>
                  {venteModalError}
                </div>
              )}
              <form
                onSubmit={submitVente}
                style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
              >
                <div className="form-grid">
                  <div className="form-field">
                    <label>{translate("Client")}</label>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <select
                        className="select"
                        style={{ flex: 1, minWidth: 0 }}
                        value={venteClientId}
                        onChange={(e) => {
                          const nextCid = Number(e.target.value);
                          setVenteClientId(nextCid);
                          setVenteLignes((prev) =>
                            prev.map((ln) => {
                              if ((ln.niveau_prix || 'client') !== 'client') return ln;
                              const pr = venteProduits.find((x) => x.id === ln.produit_id);
                              return pr
                                ? {
                                    ...ln,
                                    prix_unitaire: prixParNiveau(pr, 'client', nextCid),
                                  }
                                : ln;
                            })
                          );
                        }}
                      >
                        {venteClients.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.nom} ({c.code}) — {(c.niveau_prix || 'detail').toUpperCase()}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="btn btn-muted"
                        title={translate("Créer client rapide")}
                        onClick={() => setShowQuickClient(!showQuickClient)}
                      >
                        {translate("+ Client")}</button>
                    </div>
                    {selectedClient && (
                      <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 4 }}>
                        {translate("Tarif :")}{" "}<strong>{(selectedClient.niveau_prix || 'detail').toUpperCase()}</strong>
                        {selectedClient.code !== 'CLT-COMPTOIR' && (
                          <>
                            {' • '}{translate("Solde actuel :")}{' '}
                            <strong
                              style={{
                                color:
                                  Number(selectedClient.solde || 0) > 0
                                    ? 'var(--orange)'
                                    : 'var(--green)',
                              }}
                            >
                              {fmtDA(selectedClient.solde || 0)}
                            </strong>
                            {Number(selectedClient.plafond_credit || 0) > 0 && (
                              <> {" "}{translate("/ Plafond")}{" "}{fmtDA(selectedClient.plafond_credit)}</>
                            )}
                          </>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="form-field">
                    <label>{translate("Date du bon")}</label>
                    <input
                      type="date"
                      className="input"
                      value={venteDate}
                      onChange={(e) => setVenteDate(e.target.value)}
                    />
                  </div>
                  <div className="form-field">
                    <label>{translate("Date d'échéance (optionnelle)")}</label>
                    <input
                      type="date"
                      className="input"
                      value={venteDateEcheance}
                      onChange={(e) => setVenteDateEcheance(e.target.value)}
                    />
                  </div>
                  {depotsList.length > 0 && (
                    <div className="form-field">
                      <label>{translate("Dépôt de sortie stock")}</label>
                      <select
                        className="select"
                        value={venteDepotId}
                        onChange={(e) => setVenteDepotId(Number(e.target.value))}
                      >
                        {depotsList.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.nom} ({d.code}){d.est_principal === 1 ? ' ★' : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                {showQuickClient && (
                  <div
                    className="card"
                    style={{ padding: 10, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}
                  >
                    <input
                      className="input"
                      placeholder={translate("Nom client *")}
                      value={quickClientForm.nom}
                      onChange={(e) => setQuickClientForm({ ...quickClientForm, nom: e.target.value })}
                    />
                    <input
                      className="input"
                      placeholder={translate("Téléphone")}
                      value={quickClientForm.tel}
                      onChange={(e) => setQuickClientForm({ ...quickClientForm, tel: e.target.value })}
                    />
                    <button
                      type="button"
                      className="btn btn-green"
                      onClick={async () => {
                        if (!quickClientForm.nom.trim()) {
                          setVenteModalError('Le nom du client rapide est obligatoire.');
                          return;
                        }
                        try {
                          const created = await apiFetch<any>('/api/bureau/clients', {
                            method: 'POST',
                            token,
                            body: JSON.stringify({ ...quickClientForm, niveau_prix: 'detail' }),
                          });
                          setVenteClients([...venteClients, created]);
                          setVenteClientId(created.id);
                          setQuickClientForm({ nom: '', tel: '' });
                          setShowQuickClient(false);
                          setVenteModalError(null);
                        } catch (err) {
                          setVenteModalError(
                            err instanceof Error ? err.message : 'Erreur création client'
                          );
                        }
                      }}
                    >
                      {translate("Créer & Sélectionner")}</button>
                  </div>
                )}

                <div>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <input
                      className="input"
                      style={{ flex: 1 }}
                      placeholder={translate("🔎 Scanner code-barres, saisir code ou rechercher un produit par nom...")}
                      value={venteBarcode}
                      onChange={(e) => {
                        setVenteBarcode(e.target.value);
                        if (venteModalError) setVenteModalError(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addByBarcode();
                        }
                      }}
                    />
                    <button type="button" className="btn btn-muted" onClick={addByBarcode}>
                      {translate("Ajouter Code")}</button>
                  </div>
                  {quickMatches.length > 0 && (
                    <div
                      style={{
                        display: 'flex',
                        gap: 6,
                        flexWrap: 'wrap',
                        marginTop: 6,
                      }}
                    >
                      {quickMatches.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          className="btn btn-muted"
                          style={{ padding: '4px 9px', fontSize: 11 }}
                          onClick={() => addProductLine(p)}
                        >
                          + {p.designation} •{' '}
                          <strong>{fmtDA(prixPourClientEtProduit(venteClientId, p))}</strong>{' '}
                          <span style={{ color: 'var(--muted)' }}>
                            ({getStockInDepot(p, venteDepotId)} {" "}{translate("pcs)")}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns:
                      'minmax(175px, 2.2fr) 108px 124px 72px 94px 82px 98px 34px',
                    gap: 8,
                    fontSize: 11,
                    color: 'var(--muted)',
                    fontWeight: 600,
                    padding: '0 8px',
                  }}
                >
                  <span>{translate("Produit")}</span>
                  <span>{translate("Tarif")}</span>
                  <span>{translate("Unité saisie")}</span>
                  <span>{translate("Qté")}</span>
                  <span>{translate("P.U. HT / pc")}</span>
                  <span>{translate("Remise (DA)")}</span>
                  <span style={{ textAlign: 'right' }}>{translate("Total HT")}</span>
                  <span />
                </div>

                <div style={{ display: 'grid', gap: 6 }}>
                  {venteLignes.map((l, idx) => {
                    const pr = venteProduits.find((x) => x.id === l.produit_id);
                    const facteur = Math.max(1, Number(pr?.facteur_conversion || 1));
                    const modeUnite =
                      l.mode_unite === 'colis' && facteur > 1 ? 'colis' : 'piece';
                    const qtePieces =
                      modeUnite === 'colis'
                        ? Number((Number(l.quantite || 0) * facteur).toFixed(4))
                        : Number(l.quantite || 0);
                    const lineHT = Math.max(
                      0,
                      Number((qtePieces * Number(l.prix_unitaire || 0) - Number(l.remise || 0)).toFixed(2))
                    );
                    const tvaTaux = Number(pr?.tva || 0);
                    const lineTVA = Number(((lineHT * tvaTaux) / 100).toFixed(2));
                    const lineTTC = Number((lineHT + lineTVA).toFixed(2));
                    const stockDispo = getStockInDepot(pr, venteDepotId);
                    const stockInsuffisant = Boolean(pr) && qtePieces > stockDispo;

                    return (
                      <div
                        key={idx}
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 4,
                          background: 'var(--sidebar)',
                          padding: 8,
                          borderRadius: 6,
                          border: stockInsuffisant
                            ? '1px solid var(--orange)'
                            : '1px solid var(--border)',
                        }}
                      >
                        <div
                          style={{
                            display: 'grid',
                            gridTemplateColumns:
                              'minmax(175px, 2.2fr) 108px 124px 72px 94px 82px 98px 34px',
                            gap: 8,
                            alignItems: 'center',
                          }}
                        >
                          <select
                            className="select"
                            style={{ width: '100%', minWidth: 0 }}
                            value={l.produit_id}
                            onChange={(e) => {
                              const pid = Number(e.target.value);
                              const nextPr = venteProduits.find((x) => x.id === pid);
                              const nextFact = Math.max(
                                1,
                                Number(nextPr?.facteur_conversion || 1)
                              );
                              const copy = [...venteLignes];
                              copy[idx] = {
                                ...copy[idx],
                                produit_id: pid,
                                mode_unite: nextFact > 1 ? modeUnite : 'piece',
                                prix_unitaire: nextPr
                                  ? prixParNiveau(
                                      nextPr,
                                      copy[idx].niveau_prix || 'client',
                                      venteClientId
                                    )
                                  : 0,
                              };
                              setVenteLignes(copy);
                            }}
                          >
                            {venteProduits.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.designation} {" "}{translate("(Stock dépôt:")}{" "}{getStockInDepot(p, venteDepotId)}
                                {Number(p.facteur_conversion || 1) > 1
                                  ? ` | 1 ${p.unite}=${p.facteur_conversion}`
                                  : ''}
                                )
                              </option>
                            ))}
                          </select>

                          <select
                            className="select"
                            style={{ width: '100%', minWidth: 0 }}
                            title={translate("Niveau de Prix")}
                            value={l.niveau_prix || 'client'}
                            onChange={(e) => {
                              const niv = e.target.value;
                              const copy = [...venteLignes];
                              copy[idx] = {
                                ...copy[idx],
                                niveau_prix: niv,
                                prix_unitaire: pr
                                  ? prixParNiveau(pr, niv, venteClientId)
                                  : copy[idx].prix_unitaire,
                              };
                              setVenteLignes(copy);
                            }}
                          >
                            <option value="client">{translate("Tarif client")}</option>
                            <option value="detail">{translate("Détail")}</option>
                            <option value="gros">{translate("Gros")}</option>
                            <option value="super_gros">{translate("Super Gros")}</option>
                            <option value="special">{translate("Spécial")}</option>
                          </select>

                          <select
                            className="select"
                            style={{ width: '100%', minWidth: 0 }}
                            value={modeUnite}
                            onChange={(e) => {
                              const copy = [...venteLignes];
                              copy[idx] = {
                                ...copy[idx],
                                mode_unite: e.target.value as 'piece' | 'colis',
                              };
                              setVenteLignes(copy);
                            }}
                          >
                            <option value="piece">{translate("Pièces (pcs)")}</option>
                            {facteur > 1 && (
                              <option value="colis">
                                {pr?.unite || 'Carton'} (×{facteur})
                              </option>
                            )}
                          </select>

                          <input
                            type="number"
                            min="0.01"
                            step="any"
                            className="input"
                            style={{ width: '100%', minWidth: 0 }}
                            title={translate("Quantité")}
                            value={l.quantite}
                            onChange={(e) => {
                              const copy = [...venteLignes];
                              copy[idx] = { ...copy[idx], quantite: Number(e.target.value) };
                              setVenteLignes(copy);
                            }}
                          />

                          <input
                            type="number"
                            min="0"
                            step="any"
                            className="input"
                            style={{ width: '100%', minWidth: 0 }}
                            title={translate("Prix Unitaire par pièce")}
                            value={l.prix_unitaire}
                            onChange={(e) => {
                              const copy = [...venteLignes];
                              copy[idx] = {
                                ...copy[idx],
                                prix_unitaire: Number(e.target.value),
                              };
                              setVenteLignes(copy);
                            }}
                          />

                          <input
                            type="number"
                            min="0"
                            step="any"
                            className="input"
                            style={{ width: '100%', minWidth: 0 }}
                            title={translate("Remise ligne (DA)")}
                            placeholder="0"
                            value={l.remise || 0}
                            onChange={(e) => {
                              const copy = [...venteLignes];
                              copy[idx] = { ...copy[idx], remise: Number(e.target.value) };
                              setVenteLignes(copy);
                            }}
                          />

                          <div
                            style={{
                              textAlign: 'right',
                              fontWeight: 700,
                              fontSize: 12,
                              color: 'var(--accent)',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {fmtDA(lineHT)}
                          </div>

                          <div>
                            {venteLignes.length > 1 && (
                              <button
                                type="button"
                                className="btn btn-red"
                                style={{ padding: '4px 8px' }}
                                onClick={() =>
                                  setVenteLignes(venteLignes.filter((_, i) => i !== idx))
                                }
                              >
                                ✕
                              </button>
                            )}
                          </div>
                        </div>

                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            flexWrap: 'wrap',
                            gap: 8,
                            fontSize: 11,
                            color: 'var(--muted)',
                          }}
                        >
                          <span>
                            {modeUnite === 'colis' && facteur > 1 ? (
                              <>
                                {translate("Conversion :")}{" "}<strong>{l.quantite || 0}</strong>{' '}
                                {pr?.unite || 'carton'} × {facteur} ={' '}
                                <strong style={{ color: 'var(--accent)' }}>
                                  {qtePieces} {" "}{translate("pcs")}</strong>{' '}
                                {translate("• HT :")}{" "}<strong>{fmtDA(lineHT)}</strong>
                              </>
                            ) : (
                              <>
                                {translate("Stock dispo :")}{" "}<strong>{stockDispo} {" "}{translate("pcs")}</strong>
                                {facteur > 1
                                  ? ` (${(stockDispo / facteur).toFixed(1)} ${pr?.unite || 'colis'})`
                                  : ''}
                              </>
                            )}
                            {' • '}
                            {translate("TVA")}{" "}{tvaTaux}% : <strong>+{fmtDA(lineTVA)}</strong> {" "}{translate("→ TTC :")}{' '}
                            <strong style={{ color: 'var(--text)' }}>{fmtDA(lineTTC)}</strong>
                          </span>
                          {stockInsuffisant && (
                            <span style={{ color: 'var(--orange)', fontWeight: 600 }}>
                              {translate("⚠️ Stock insuffisant : demandé")}{" "}{qtePieces} {" "}{translate("pcs > dispo")}{' '}
                              {stockDispo} {" "}{translate("pcs")}</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 8,
                  }}
                >
                  <button
                    type="button"
                    className="btn btn-muted"
                    onClick={() =>
                      venteProduits[0] &&
                      setVenteLignes([
                        ...venteLignes,
                        {
                          produit_id: venteProduits[0].id,
                          quantite: 1,
                          prix_unitaire: prixPourClientEtProduit(
                            venteClientId,
                            venteProduits[0]
                          ),
                          remise: 0,
                          niveau_prix: 'client',
                          mode_unite: 'piece',
                        },
                      ])
                    }
                  >
                    {translate("+ Ajouter Ligne")}</button>
                  <span style={{ fontSize: 12, color: 'var(--muted)' }}>
                    {venteLignes.length} {" "}{translate("ligne(s) • Total quantité :")}{' '}
                    <strong>{totalPiecesBon} {" "}{translate("pièces")}</strong>
                  </span>
                </div>

                <div className="form-grid">
                  <div className="form-field">
                    <label>{translate("Remise Globale")}</label>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <select
                        className="select"
                        style={{ flex: 1, minWidth: 0 }}
                        value={venteRemiseType}
                        onChange={(e) => setVenteRemiseType(e.target.value as any)}
                      >
                        <option value="aucune">{translate("Aucune")}</option>
                        <option value="montant">{translate("Montant (DA)")}</option>
                        <option value="pourcentage">{translate("Pourcentage (%)")}</option>
                      </select>
                      {venteRemiseType !== 'aucune' && (
                        <input
                          type="number"
                          min="0"
                          step="any"
                          className="input"
                          style={{ width: 95 }}
                          value={venteRemiseVal}
                          onChange={(e) => setVenteRemiseVal(e.target.value)}
                        />
                      )}
                    </div>
                    {venteRemiseType !== 'aucune' && (
                      <input
                        className="input"
                        style={{ marginTop: 6 }}
                        value={venteRemiseMotif}
                        onChange={(e) => setVenteRemiseMotif(e.target.value)}
                        placeholder={translate("Motif de la remise...")}
                      />
                    )}
                  </div>
                  <div className="form-field">
                    <label>{translate("Observations")}</label>
                    <input
                      className="input"
                      value={venteObs}
                      onChange={(e) => setVenteObs(e.target.value)}
                      placeholder={translate("Livraison, référence client, note...")}
                    />
                  </div>
                  <div className="form-field">
                    <label>{translate("Montant Reçu / Versé (DA)")}</label>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        className="input"
                        style={{ flex: 1, minWidth: 0 }}
                        value={venteVerse}
                        onChange={(e) => setVenteVerse(e.target.value)}
                      />
                      <button
                        type="button"
                        className="btn btn-muted"
                        style={{ padding: '6px 9px', fontSize: 11, whiteSpace: 'nowrap' }}
                        onClick={() => setVenteVerse(String(netAPayer))}
                        title={translate("Régler exactement le Net à payer")}
                      >
                        {translate("Exact")}</button>
                      {selectedClient?.code !== 'CLT-COMPTOIR' && (
                        <button
                          type="button"
                          className="btn btn-muted"
                          style={{ padding: '6px 9px', fontSize: 11, whiteSpace: 'nowrap' }}
                          onClick={() => setVenteVerse('0')}
                          title={translate("Mettre tout le bon à crédit")}
                        >
                          {translate("Crédit")}</button>
                      )}
                    </div>
                  </div>
                  <div className="form-field">
                    <label>{translate("Mode de Règlement")}</label>
                    <select
                      className="select"
                      value={venteModeRegl}
                      onChange={(e) => setVenteModeRegl(e.target.value)}
                    >
                      <option value="Espèces">{translate("Espèces")}</option>
                      <option value="Chèque">{translate("Chèque")}</option>
                      <option value="Virement">{translate("Virement")}</option>
                      <option value="Carte">{translate("Carte / TPE")}</option>
                    </select>
                  </div>
                  {caissesList.length > 0 && (
                    <div className="form-field">
                      <label>{translate("Caisse d'encaissement")}</label>
                      <select
                        className="select"
                        value={venteCaisseId}
                        onChange={(e) => setVenteCaisseId(Number(e.target.value))}
                      >
                        {caissesList.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.nom} ({c.code}){c.est_defaut === 1 ? ' ★' : ''} — {fmtDA(c.solde_actuel)}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                <div
                  className="card"
                  style={{
                    padding: 10,
                    display: 'flex',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: 10,
                    fontSize: 13,
                  }}
                >
                  <span>
                    {translate("Brut HT :")}{" "}<strong>{fmtDA(sousTotalHT)}</strong>
                  </span>
                  {remMontant > 0 && (
                    <>
                      <span style={{ color: 'var(--orange)' }}>
                        {translate("Remise HT :")}{" "}<strong>-{fmtDA(remMontant)}</strong>
                      </span>
                      <span>
                        {translate("Net HT :")}{" "}<strong>{fmtDA(htFinal)}</strong>
                      </span>
                    </>
                  )}
                  <span style={{ color: 'var(--muted)' }}>
                    {translate("TVA :")}{" "}<strong>+{fmtDA(tvaFinale)}</strong>
                  </span>
                  <span>
                    {translate("Total TTC (Net à payer) :")}{' '}
                    <strong style={{ color: 'var(--accent)', fontSize: 15 }}>
                      {fmtDA(netAPayer)}
                    </strong>
                  </span>
                  {monnaieARendre > 0 && (
                    <span style={{ color: 'var(--green)' }}>
                      {translate("Monnaie à rendre :")}{" "}<strong>{fmtDA(monnaieARendre)}</strong>
                    </span>
                  )}
                  {resteCredit > 0 && (
                    <span style={{ color: 'var(--orange)' }}>
                      {translate("Reste à crédit :")}{" "}<strong>{fmtDA(resteCredit)}</strong>
                    </span>
                  )}
                </div>

                {(() => {
                  const cl = selectedClient;
                  const plafond = Number(cl?.plafond_credit || 0);
                  if (!cl || cl.code === 'CLT-COMPTOIR' || plafond <= 0) return null;
                  const soldeBase =
                    venteEditingBon &&
                    venteEditingBon.statut !== 'Annulé' &&
                    venteEditingBon.client_id === cl.id
                      ? Math.max(0, Number((cl.solde - venteEditingBon.reste_payer).toFixed(2)))
                      : Number(cl.solde || 0);
                  const soldeProjete = Number((soldeBase + resteCredit).toFixed(2));
                  const depasse = soldeProjete > plafond;
                  if (!depasse) {
                    return (
                      <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                        {translate("💳 Crédit client : solde projeté")}{' '}
                        <strong>{fmtDA(soldeProjete)}</strong> {" "}{translate("/ plafond")}{' '}
                        <strong>{fmtDA(plafond)}</strong> (
                        {Math.round((soldeProjete / plafond) * 100)}%)
                      </div>
                    );
                  }
                  const bloquant = Boolean(cl.bloquer_si_depasse) && resteCredit > 0;
                  const depassement = soldeProjete - plafond;
                  return (
                    <div
                      className={`alert-box ${bloquant ? 'alert-error' : 'alert-warn'}`}
                      style={{ marginBottom: 0 }}
                    >
                      <div style={{ fontWeight: 700, marginBottom: 4 }}>
                        {bloquant
                          ? '🚫 Dépassement du plafond de crédit (Validation bloquée)'
                          : '⚠️ Avertissement : Plafond de crédit dépassé'}
                      </div>
                      <div style={{ fontSize: 12 }}>
                        {translate("Solde actuel :")}{" "}<strong>{fmtDA(soldeBase)}</strong> {" "}{translate("+ Reste à crédit :")}{' '}
                        <strong>{fmtDA(resteCredit)}</strong> {" "}{translate("= Solde projeté :")}{' '}
                        <strong>{fmtDA(soldeProjete)}</strong> {" "}{translate("(Plafond :")}{' '}
                        <strong>{fmtDA(plafond)}</strong>{translate(", dépassement :")}{' '}
                        <strong>+{fmtDA(depassement)}</strong>)
                      </div>
                      {bloquant && (
                        <div style={{ marginTop: 8 }}>
                          {userRole === 'admin' ? (
                            <label
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 8,
                                cursor: 'pointer',
                                fontWeight: 600,
                              }}
                            >
                              <input
                                type="checkbox"
                                checked={venteForcerPlafond}
                                onChange={(e) => setVenteForcerPlafond(e.target.checked)}
                              />
                              {translate("🔓 Forcer la validation malgré le dépassement (Administrateur)")}</label>
                          ) : (
                            <span style={{ fontSize: 11 }}>
                              {translate("Augmentez le montant versé ou demandez à un administrateur de forcer la validation.")}</span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })()}

                <div
                  style={{
                    display: 'flex',
                    gap: 8,
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                  }}
                >
                  <div>
                    {!editingVenteId && (
                      <label
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                          fontSize: 12,
                          color: 'var(--muted)',
                          cursor: 'pointer',
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={ventePrintAfterSave}
                          onChange={(e) => setVentePrintAfterSave(e.target.checked)}
                        />
                        {translate("🧾 Ouvrir le ticket 80 mm après validation")}</label>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      type="button"
                      className="btn btn-muted"
                      onClick={() => setShowVenteModal(false)}
                    >
                      {translate("Annuler")}</button>
                    <button type="submit" className="btn btn-green">
                      {editingVenteId
                        ? 'Enregistrer Modifications'
                        : `Valider la Vente (${fmtDA(netAPayer)})`}
                    </button>
                  </div>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* ── MODAL NOUVEAU / ÉDITION BON D'ACHAT ── */}
      {showAchatModal && (
        <div className="modal-backdrop">
          <div className="modal-panel" style={{ maxWidth: 860 }}>
            <h3 style={{ marginTop: 0 }}>
              {editingAchatId
                ? `✏ Modifier Bon d'Achat #${editingAchatId}`
                : "🛒 Nouveau Bon d'Achat"}
            </h3>
            <form
              onSubmit={submitAchat}
              style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
            >
              <div className="form-grid">
                <div className="form-field">
                  <label>{translate("Fournisseur")}</label>
                  <select
                    className="select"
                    value={achatFournId}
                    onChange={(e) => setAchatFournId(Number(e.target.value))}
                  >
                    {achatFournisseurs.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.nom} ({f.code})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="form-field">
                  <label>{translate("Date du bon")}</label>
                  <input
                    type="date"
                    className="input"
                    value={achatDate}
                    onChange={(e) => setAchatDate(e.target.value)}
                  />
                </div>
                {depotsList.length > 0 && (
                  <div className="form-field">
                    <label>{translate("Dépôt de réception")}</label>
                    <select
                      className="select"
                      value={achatDepotId}
                      onChange={(e) => setAchatDepotId(Number(e.target.value))}
                    >
                      {depotsList.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.nom} ({d.code}){d.est_principal === 1 ? ' ★' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'minmax(160px, 2fr) 130px 78px 110px 105px 34px',
                  gap: 8,
                  fontSize: 11,
                  color: 'var(--muted)',
                  fontWeight: 600,
                  padding: '0 8px',
                }}
              >
                <span>{translate("Produit")}</span>
                <span>{translate("Unité saisie")}</span>
                <span>{translate("Quantité")}</span>
                <span>{translate("P. Achat HT / pc")}</span>
                <span style={{ textAlign: 'right' }}>{translate("Total HT")}</span>
                <span />
              </div>

              {achatLignes.map((l, idx) => {
                const pr = venteProduits.find((x) => x.id === l.produit_id);
                const facteur = Math.max(1, Number(pr?.facteur_conversion || 1));
                const modeUnite =
                  l.mode_unite === 'colis' && facteur > 1 ? 'colis' : 'piece';
                const qtePieces =
                  modeUnite === 'colis'
                    ? Number((Number(l.quantite || 0) * facteur).toFixed(4))
                    : Number(l.quantite || 0);
                const lineHT = Number(
                  (qtePieces * Number(l.prix_unitaire || 0)).toFixed(2)
                );
                const tvaTaux = Number(pr?.tva || 0);
                const lineTVA = Number(((lineHT * tvaTaux) / 100).toFixed(2));
                const lineTTC = Number((lineHT + lineTVA).toFixed(2));

                return (
                  <div
                    key={idx}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                      background: 'var(--sidebar)',
                      padding: 8,
                      borderRadius: 6,
                      border: '1px solid var(--border)',
                    }}
                  >
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'minmax(160px, 2fr) 130px 78px 110px 105px 34px',
                        gap: 8,
                        alignItems: 'center',
                      }}
                    >
                      <select
                        className="select"
                        style={{ width: '100%', minWidth: 0 }}
                        value={l.produit_id}
                        onChange={(e) => {
                          const pid = Number(e.target.value);
                          const nextPr = venteProduits.find((x) => x.id === pid);
                          const nextFact = Math.max(
                            1,
                            Number(nextPr?.facteur_conversion || 1)
                          );
                          const copy = [...achatLignes];
                          copy[idx] = {
                            ...copy[idx],
                            produit_id: pid,
                            prix_unitaire: nextPr?.prix_achat || 0,
                            mode_unite: nextFact > 1 ? modeUnite : 'piece',
                            numero_lot: '',
                            date_expiration: '',
                          };
                          setAchatLignes(copy);
                        }}
                      >
                        {venteProduits.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.designation}
                            {Number(p.facteur_conversion || 1) > 1
                              ? ` (1 ${p.unite} = ${p.facteur_conversion} pcs)`
                              : ''}
                          </option>
                        ))}
                      </select>

                      <select
                        className="select"
                        style={{ width: '100%', minWidth: 0 }}
                        value={modeUnite}
                        onChange={(e) => {
                          const copy = [...achatLignes];
                          copy[idx] = {
                            ...copy[idx],
                            mode_unite: e.target.value as 'piece' | 'colis',
                          };
                          setAchatLignes(copy);
                        }}
                      >
                        <option value="piece">{translate("Pièces (pcs)")}</option>
                        {facteur > 1 && (
                          <option value="colis">
                            {pr?.unite || 'Carton'} (×{facteur})
                          </option>
                        )}
                      </select>

                      <input
                        type="number"
                        step="any"
                        min="0.01"
                        className="input"
                        style={{ width: '100%', minWidth: 0 }}
                        value={l.quantite}
                        onChange={(e) => {
                          const copy = [...achatLignes];
                          copy[idx] = {
                            ...copy[idx],
                            quantite: Number(e.target.value),
                          };
                          setAchatLignes(copy);
                        }}
                      />

                      <input
                        type="number"
                        step="any"
                        min="0"
                        className="input"
                        style={{ width: '100%', minWidth: 0 }}
                        value={l.prix_unitaire}
                        onChange={(e) => {
                          const copy = [...achatLignes];
                          copy[idx] = {
                            ...copy[idx],
                            prix_unitaire: Number(e.target.value),
                          };
                          setAchatLignes(copy);
                        }}
                      />

                      <div
                        style={{
                          fontWeight: 700,
                          fontSize: 12,
                          textAlign: 'right',
                          color: 'var(--accent)',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {fmtDA(lineHT)}
                      </div>

                      <div>
                        {achatLignes.length > 1 && (
                          <button
                            type="button"
                            className="btn btn-red"
                            style={{ padding: '4px 8px' }}
                            onClick={() =>
                              setAchatLignes(
                                achatLignes.filter((_, i) => i !== idx)
                              )
                            }
                          >
                            ✕
                          </button>
                        )}
                      </div>
                    </div>

                    <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                      {modeUnite === 'colis' && facteur > 1 && (
                        <>
                          {translate("Conversion auto :")}{" "}<strong>{l.quantite || 0}</strong>{' '}
                          {pr?.unite || 'carton'} × {facteur} ={' '}
                          <strong style={{ color: 'var(--green)' }}>
                            {qtePieces} {" "}{translate("pièces")}</strong>{' '}
                          {translate("ajoutées au stock •")}{' '}
                        </>
                      )}
                      {translate("HT :")}{" "}<strong>{fmtDA(lineHT)}</strong> {" "}{translate("• TVA")}{" "}{tvaTaux}% :{' '}
                      <strong>+{fmtDA(lineTVA)}</strong> {" "}{translate("→ TTC :")}{' '}
                      <strong style={{ color: 'var(--text)' }}>{fmtDA(lineTTC)}</strong>
                    </div>
                    {pr?.suivi_lots && (
                      <div className="form-grid">
                        <div className="form-field">
                          <label>{translate("Numéro de lot")}</label>
                          <input
                            className="input"
                            value={l.numero_lot || ''}
                            required
                            onChange={(e) => {
                              const copy = [...achatLignes];
                              copy[idx] = { ...copy[idx], numero_lot: e.target.value };
                              setAchatLignes(copy);
                            }}
                          />
                        </div>
                        <div className="form-field">
                          <label>{translate("Date d’expiration")}</label>
                          <input
                            type="date"
                            className="input"
                            value={l.date_expiration || ''}
                            required
                            onChange={(e) => {
                              const copy = [...achatLignes];
                              copy[idx] = { ...copy[idx], date_expiration: e.target.value };
                              setAchatLignes(copy);
                            }}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}

              {(() => {
                const achatTotals = achatLignes.reduce(
                  (acc, l) => {
                    const pr = venteProduits.find((x) => x.id === l.produit_id);
                    const f = Math.max(1, Number(pr?.facteur_conversion || 1));
                    const qPcs =
                      l.mode_unite === 'colis' && f > 1
                        ? Number(l.quantite || 0) * f
                        : Number(l.quantite || 0);
                    const ht = Number((qPcs * Number(l.prix_unitaire || 0)).toFixed(2));
                    const tva = Number(((ht * Number(pr?.tva || 0)) / 100).toFixed(2));
                    return {
                      ht: acc.ht + ht,
                      tva: acc.tva + tva,
                      ttc: acc.ttc + ht + tva,
                    };
                  },
                  { ht: 0, tva: 0, ttc: 0 }
                );
                return (
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: 10,
                    }}
                  >
                    <button
                      type="button"
                      className="btn btn-muted"
                      onClick={() =>
                        venteProduits[0] &&
                        setAchatLignes([
                          ...achatLignes,
                          {
                            produit_id: venteProduits[0].id,
                            quantite: 1,
                            prix_unitaire: venteProduits[0].prix_achat,
                            mode_unite:
                              Number(venteProduits[0].facteur_conversion || 1) > 1
                                ? 'colis'
                                : 'piece',
                            numero_lot: '',
                            date_expiration: '',
                          },
                        ])
                      }
                    >
                      {translate("+ Ajouter Ligne")}</button>

                    <div
                      style={{
                        display: 'flex',
                        gap: 14,
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        fontSize: 13,
                      }}
                    >
                      <span>
                        {translate("Total HT :")}{" "}<strong>{fmtDA(achatTotals.ht)}</strong>
                      </span>
                      <span style={{ color: 'var(--muted)' }}>
                        {translate("TVA :")}{" "}<strong>+{fmtDA(achatTotals.tva)}</strong>
                      </span>
                      <span
                        style={{
                          fontSize: 14,
                          fontWeight: 800,
                          color: 'var(--accent)',
                        }}
                      >
                        {translate("Total TTC :")}{" "}{fmtDA(achatTotals.ttc)}
                      </span>
                    </div>
                  </div>
                );
              })()}

              <div className="form-field">
                <label>{translate("Observations")}</label>
                <input
                  className="input"
                  value={achatObs}
                  onChange={(e) => setAchatObs(e.target.value)}
                />
              </div>

              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className="btn btn-muted"
                  onClick={() => setShowAchatModal(false)}
                >
                  {translate("Annuler")}</button>
                <button type="submit" className="btn btn-green">
                  {editingAchatId
                    ? 'Enregistrer Modifications'
                    : "Valider l'Achat"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── MODAL DÉTAIL BON VENTE / ACHAT (FORMAT ERP COMPLET) ── */}
      {detailBon && (() => {
        const isVente = detailBon.client_id !== undefined;
        const readOnly = userRole === 'lecture_seule';
        const lignes = Array.isArray(detailBon.lignes) ? detailBon.lignes : [];
        let sumBrutHT = 0;
        let sumTVA = 0;
        let sumPieces = 0;
        let sumCartons = 0;
        const tvaMap = new Map<number, { baseHT: number; montantTVA: number }>();

        for (const l of lignes) {
          const fc = Math.max(1, Number(l.facteur_conversion || 1));
          const qte = Number(l.quantite || 0);
          const pu = Number(l.prix_unitaire || 0);
          const rem = Number(l.remise || 0);
          const taux = Number(l.tva_taux || 0);
          const ht =
            l.total_ht !== undefined
              ? Number(l.total_ht)
              : Number(Math.max(0, qte * pu - rem).toFixed(2));
          const ttc =
            l.total_ttc !== undefined
              ? Number(l.total_ttc)
              : Number((l.total ?? ht * (1 + taux / 100)).toFixed(2));
          const tva =
            l.total_tva !== undefined
              ? Number(l.total_tva)
              : Number(Math.max(0, ttc - ht).toFixed(2));

          sumBrutHT += ht;
          sumTVA += tva;
          sumPieces += qte;
          sumCartons += qte / fc;

          const prev = tvaMap.get(taux) || { baseHT: 0, montantTVA: 0 };
          tvaMap.set(taux, {
            baseHT: prev.baseHT + ht,
            montantTVA: prev.montantTVA + tva,
          });
        }

        const remiseGlobale = Number(detailBon.remise_montant || 0);
        const netHT =
          detailBon.total_ht !== undefined
            ? Number(detailBon.total_ht)
            : Number(Math.max(0, sumBrutHT - remiseGlobale).toFixed(2));
        const totalTVA =
          detailBon.tva_total !== undefined
            ? Number(detailBon.tva_total)
            : Number(sumTVA.toFixed(2));
        const totalTTC = Number(detailBon.total_ttc ?? detailBon.total ?? netHT + totalTVA);
        const ratio = sumBrutHT > 0 && remiseGlobale > 0 ? netHT / sumBrutHT : 1;
        const tvaBuckets = Array.from(tvaMap.entries())
          .sort((a, b) => b[0] - a[0])
          .map(([taux, v]) => ({
            taux,
            baseHT: Number((v.baseHT * ratio).toFixed(2)),
            montantTVA: Number((v.montantTVA * ratio).toFixed(2)),
          }));

        const montantVerse = Number(detailBon.montant_verse ?? 0);
        const restePayer = Number(
          detailBon.reste_payer ?? Math.max(0, totalTTC - montantVerse)
        );
        const renduMonnaie = Number(detailBon.rendu_monnaie ?? 0);

        const tiersNom = isVente ? detailBon.client_nom : detailBon.fournisseur_nom;
        const tiersCode = isVente ? detailBon.client_code : detailBon.fournisseur_code;
        const tiersAdresse = isVente ? detailBon.client_adresse : detailBon.fournisseur_adresse;
        const tiersVille = isVente ? detailBon.client_ville : detailBon.fournisseur_ville;
        const tiersTel = isVente ? detailBon.client_tel : detailBon.fournisseur_tel;
        const tiersEmail = isVente ? detailBon.client_email : detailBon.fournisseur_email;
        const tiersNif = isVente ? detailBon.client_nif : detailBon.fournisseur_nif;
        const tiersSolde = isVente ? detailBon.client_solde : detailBon.fournisseur_solde;
        const tiersId = isVente ? detailBon.client_id : detailBon.fournisseur_id;

        return (
          <div className="modal-backdrop">
            <div className="modal-panel" style={{ maxWidth: 960 }}>
              {/* En-tête Modal + Barre d'Actions */}
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'flex-start',
                  flexWrap: 'wrap',
                  gap: 12,
                  borderBottom: '1px solid var(--border)',
                  paddingBottom: 12,
                  marginBottom: 14,
                }}
              >
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span
                      className={`badge ${isVente ? 'badge-blue' : 'badge-orange'}`}
                      style={{ fontSize: 11, letterSpacing: '0.04em' }}
                    >
                      {isVente ? 'BON DE VENTE' : "BON D'ACHAT"}
                    </span>
                    <span
                      className={`badge ${
                        detailBon.statut === 'Annulé' ? 'badge-red' : 'badge-green'
                      }`}
                    >
                      {detailBon.statut}
                    </span>
                    {isVente && detailBon.statut !== 'Annulé' && (
                      <span
                        className={`badge ${
                          restePayer > 0.01 ? 'badge-orange' : 'badge-green'
                        }`}
                      >
                        {restePayer > 0.01 ? 'Crédit / Partiel' : 'Soldé'}
                      </span>
                    )}
                  </div>
                  <h3 style={{ margin: '6px 0 2px', fontSize: 19 }}>
                    {detailBon.numero}
                  </h3>
                  <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                    {translate("Date :")}{" "}<strong style={{ color: 'var(--text)' }}>{detailBon.date_bon}</strong>
                    {detailBon.date_echeance && (
                      <>
                        {' · '}{translate("Échéance :")}{' '}
                        <strong style={{ color: 'var(--text)' }}>{detailBon.date_echeance}</strong>
                      </>
                    )}
                    {detailBon.facture_numero && (
                      <>
                        {' · '}{translate("Facture :")}{' '}
                        <strong style={{ color: 'var(--green)' }}>{detailBon.facture_numero}</strong>
                      </>
                    )}
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                  <button
                    type="button"
                    className="btn btn-green"
                    onClick={() => {
                      const bon = detailBon;
                      setDetailBon(null);
                      setPrintBon({ bon, kind: isVente ? 'vente' : 'achat' });
                    }}
                  >
                    {translate("🖨 Imprimer A4 Pro")}</button>
                  {isVente && (
                    <button
                      type="button"
                      className="btn btn-muted"
                      onClick={() => {
                        const bon = detailBon;
                        setDetailBon(null);
                        setTicketBon(bon);
                      }}
                    >
                      {translate("🧾 Ticket 80 mm")}</button>
                  )}
                  <button
                    type="button"
                    className="btn btn-muted"
                    onClick={() => {
                      setSitType(isVente ? 'client' : 'fournisseur');
                      setSitTiersId(tiersId);
                      setDetailBon(null);
                      onNavigate('situations');
                    }}
                  >
                    {translate("📊 Situation Tiers")}</button>
                  {!readOnly && detailBon.statut !== 'Annulé' && (
                    <button
                      type="button"
                      className="btn"
                      onClick={() => {
                        const bon = detailBon;
                        setDetailBon(null);
                        if (isVente) {
                          openEditVente(bon);
                        } else {
                          openEditAchat(bon);
                        }
                      }}
                    >
                      {translate("✏ Modifier")}</button>
                  )}
                  {isVente && !readOnly && !detailBon.facture_numero && detailBon.statut !== 'Annulé' && (
                    <button
                      type="button"
                      className="btn btn-orange"
                      onClick={async () => {
                        await apiFetch('/api/bureau/factures', {
                          method: 'POST',
                          token,
                          body: JSON.stringify({ bon_vente_id: detailBon.id }),
                        });
                        setMessage(`Facture émise pour ${detailBon.numero}.`);
                        setDetailBon(null);
                        loadPage();
                      }}
                    >
                      {translate("🧾 Facturer")}</button>
                  )}
                  <button
                    type="button"
                    className="btn btn-muted"
                    onClick={() => setDetailBon(null)}
                  >
                    {translate("✕ Fermer")}</button>
                </div>
              </div>

              {/* 2 Colonnes : Informations Tiers & Références Document */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
                  gap: 12,
                  marginBottom: 14,
                }}
              >
                <div
                  style={{
                    background: 'var(--input)',
                    border: '1px solid var(--border)',
                    borderRadius: 6,
                    padding: '10px 14px',
                  }}
                >
                  <div style={{ fontSize: 10, textTransform: 'uppercase', color: 'var(--muted)', fontWeight: 700, marginBottom: 4 }}>
                    {isVente ? 'Client' : 'Fournisseur'}
                  </div>
                  <div style={{ fontSize: 14, fontWeight: 700 }}>
                    {tiersNom || '—'}{' '}
                    {tiersCode && (
                      <span style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 500 }}>
                        ({tiersCode})
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 4, lineHeight: 1.5 }}>
                    {(tiersAdresse || tiersVille) && (
                      <div>
                        {tiersAdresse}
                        {tiersVille ? ` · ${tiersVille}` : ''}
                      </div>
                    )}
                    {(tiersTel || tiersEmail) && (
                      <div>
                        {tiersTel ? `Tél : ${tiersTel}` : ''}
                        {tiersEmail ? ` · ${tiersEmail}` : ''}
                      </div>
                    )}
                    {tiersNif && <div>{translate("NIF :")}{" "}{tiersNif}</div>}
                    {tiersSolde !== undefined && tiersCode !== 'CLT-COMPTOIR' && (
                      <div style={{ marginTop: 3, color: 'var(--text)' }}>
                        {translate("Solde compte actuel :")}{' '}
                        <strong style={{ color: Number(tiersSolde) > 0 ? 'var(--orange)' : 'var(--green)' }}>
                          {fmtDA(tiersSolde)}
                        </strong>
                      </div>
                    )}
                  </div>
                </div>

                <div
                  style={{
                    background: 'var(--input)',
                    border: '1px solid var(--border)',
                    borderRadius: 6,
                    padding: '10px 14px',
                  }}
                >
                  <div style={{ fontSize: 10, textTransform: 'uppercase', color: 'var(--muted)', fontWeight: 700, marginBottom: 4 }}>
                    {translate("Détails Opération & Règlement")}</div>
                  <div style={{ fontSize: 12, color: 'var(--text)', lineHeight: 1.6 }}>
                    <div>
                      <span style={{ color: 'var(--muted)' }}>{translate("Émetteur :")}</span>{' '}
                      <strong>
                        {activeProfil?.nom || 'Entreprise'}
                      </strong>
                    </div>
                    {detailBon.depot_nom && (
                      <div>
                        <span style={{ color: 'var(--muted)' }}>{translate("Dépôt :")}</span>{' '}
                        <strong>{detailBon.depot_nom}</strong>
                      </div>
                    )}
                    {detailBon.caisse_nom && (
                      <div>
                        <span style={{ color: 'var(--muted)' }}>{translate("Caisse :")}</span>{' '}
                        <strong>{detailBon.caisse_nom}</strong>
                      </div>
                    )}
                    {detailBon.mode_reglement && (
                      <div>
                        <span style={{ color: 'var(--muted)' }}>{translate("Mode règlement :")}</span>{' '}
                        <strong>{detailBon.mode_reglement}</strong>
                      </div>
                    )}
                    {detailBon.caissier_nom && (
                      <div>
                        <span style={{ color: 'var(--muted)' }}>{translate("Opérateur :")}</span>{' '}
                        <strong>{detailBon.caissier_nom}</strong>
                      </div>
                    )}
                    <div>
                      <span style={{ color: 'var(--muted)' }}>{translate("Observations :")}</span>{' '}
                      {detailBon.observations ? (
                        <span>{detailBon.observations}</span>
                      ) : (
                        <span style={{ color: 'var(--muted)' }}>{translate("Aucune")}</span>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Bandeau KPI Synthèse */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
                  gap: 10,
                  marginBottom: 14,
                }}
              >
                <div className="card" style={{ padding: '10px 12px' }}>
                  <div style={{ fontSize: 11, color: 'var(--muted)' }}>{translate("Articles & Colisage")}</div>
                  <div style={{ fontSize: 15, fontWeight: 700, marginTop: 2, fontVariantNumeric: 'tabular-nums' }}>
                    {lignes.length} {" "}{translate("art. ·")}{" "}{sumPieces} {" "}{translate("u.")}</div>
                  <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                    {sumCartons.toFixed(2).replace(/\.00$/, '')} {" "}{translate("colis / cartons")}</div>
                </div>
                <div className="card" style={{ padding: '10px 12px' }}>
                  <div style={{ fontSize: 11, color: 'var(--muted)' }}>{translate("Total Net HT")}</div>
                  <div style={{ fontSize: 16, fontWeight: 700, marginTop: 2, fontVariantNumeric: 'tabular-nums' }}>
                    {fmtDA(netHT)}
                  </div>
                </div>
                <div className="card" style={{ padding: '10px 12px' }}>
                  <div style={{ fontSize: 11, color: 'var(--muted)' }}>{translate("Total TVA")}</div>
                  <div style={{ fontSize: 16, fontWeight: 700, marginTop: 2, fontVariantNumeric: 'tabular-nums' }}>
                    {fmtDA(totalTVA)}
                  </div>
                </div>
                <div className="card" style={{ padding: '10px 12px', borderColor: 'var(--accent)' }}>
                  <div style={{ fontSize: 11, color: 'var(--muted)' }}>{translate("Net à Payer TTC")}</div>
                  <div style={{ fontSize: 17, fontWeight: 800, color: 'var(--accent)', marginTop: 2, fontVariantNumeric: 'tabular-nums' }}>
                    {fmtDA(totalTTC)}
                  </div>
                  {isVente && (
                    <div style={{ fontSize: 11, color: restePayer > 0.01 ? 'var(--orange)' : 'var(--green)' }}>
                      {translate("Versé :")}{" "}{fmtDA(montantVerse)} {restePayer > 0.01 ? `· Reste : ${fmtDA(restePayer)}` : '· Soldé'}
                    </div>
                  )}
                </div>
              </div>

              {/* Tableau détaillé des lignes */}
              <div className="table-wrap" style={{ marginBottom: 14 }}>
                <table>
                  <thead>
                    <tr>
                      <th style={{ width: 32, textAlign: 'center' }}>#</th>
                      <th>{translate("Réf.")}</th>
                      <th>{translate("Désignation")}</th>
                      <th style={{ textAlign: 'right' }}>{translate("Qté (Pièces / Colis)")}</th>
                      <th style={{ textAlign: 'right' }}>{translate("P.U. HT")}</th>
                      {isVente && <th style={{ textAlign: 'right' }}>{translate("Remise")}</th>}
                      <th style={{ textAlign: 'right' }}>{translate("Total HT")}</th>
                      <th style={{ textAlign: 'center' }}>{translate("TVA %")}</th>
                      <th style={{ textAlign: 'right' }}>{translate("Montant TVA")}</th>
                      <th style={{ textAlign: 'right' }}>{translate("Total TTC")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lignes.map((l: any, i: number) => {
                      const fc = Math.max(1, Number(l.facteur_conversion || 1));
                      const qte = Number(l.quantite || 0);
                      const colis = Number(l.colis ?? qte / fc);
                      const ht = Number(
                        l.total_ht ??
                          Math.max(0, qte * Number(l.prix_unitaire || 0) - Number(l.remise || 0))
                      );
                      const taux = Number(l.tva_taux || 0);
                      const ttc = Number(l.total_ttc ?? l.total ?? ht * (1 + taux / 100));
                      const tva = Number(l.total_tva ?? Math.max(0, ttc - ht));
                      return (
                        <tr key={l.id || i}>
                          <td style={{ textAlign: 'center', color: 'var(--muted)' }}>{i + 1}</td>
                          <td style={{ fontFamily: 'monospace', fontSize: 11, color: 'var(--muted)' }}>
                            {l.code_produit || '—'}
                          </td>
                          <td>
                            <div style={{ fontWeight: 600 }}>{l.designation}</div>
                            {l.barcode && (
                              <div style={{ fontSize: 10, color: 'var(--muted)' }}>
                                {translate("CB :")}{" "}{l.barcode}
                              </div>
                            )}
                          </td>
                          <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                            <strong>{qte}</strong>
                            {fc > 1 && (
                              <div style={{ fontSize: 10, color: 'var(--muted)' }}>
                                {colis.toFixed(2).replace(/\.00$/, '')} {l.unite || 'col.'} (×{fc})
                              </div>
                            )}
                          </td>
                          <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                            {fmtDA(l.prix_unitaire)}
                          </td>
                          {isVente && (
                            <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums', color: 'var(--orange)' }}>
                              {Number(l.remise || 0) > 0 ? `-${fmtDA(l.remise)}` : '—'}
                            </td>
                          )}
                          <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                            {fmtDA(ht)}
                          </td>
                          <td style={{ textAlign: 'center', fontVariantNumeric: 'tabular-nums', color: 'var(--muted)' }}>
                            {taux}%
                          </td>
                          <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums', color: 'var(--muted)' }}>
                            {fmtDA(tva)}
                          </td>
                          <td style={{ textAlign: 'right', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                            {fmtDA(ttc)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Bas de page : Ventilation TVA + Arrêté en lettres + Récapitulatif Financier */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
                  gap: 14,
                  alignItems: 'start',
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {tvaBuckets.length > 0 && (
                    <div className="table-wrap">
                      <table>
                        <thead>
                          <tr>
                            <th>{translate("Ventilation TVA")}</th>
                            <th style={{ textAlign: 'right' }}>{translate("Base HT")}</th>
                            <th style={{ textAlign: 'right' }}>{translate("Montant TVA")}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {tvaBuckets.map((b) => (
                            <tr key={b.taux}>
                              <td>{translate("TVA")}{" "}{b.taux}%</td>
                              <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                                {fmtDA(b.baseHT)}
                              </td>
                              <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                                {fmtDA(b.montantTVA)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  <div
                    style={{
                      background: 'var(--input)',
                      border: '1px solid var(--border)',
                      borderRadius: 6,
                      padding: '10px 12px',
                      fontSize: 12,
                    }}
                  >
                    <div style={{ fontSize: 10, textTransform: 'uppercase', color: 'var(--muted)', fontWeight: 700 }}>
                      {translate("Montant TTC en lettres")}</div>
                    <div style={{ fontWeight: 600, marginTop: 3 }}>
                      {montantEnLettresDA(totalTTC)}
                    </div>
                  </div>
                </div>

                <div
                  style={{
                    background: 'var(--input)',
                    border: '1px solid var(--border)',
                    borderRadius: 6,
                    overflow: 'hidden',
                    fontSize: 12.5,
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '7px 12px', borderBottom: '1px solid var(--border)' }}>
                    <span style={{ color: 'var(--muted)' }}>{translate("Total Brut HT")}</span>
                    <strong>{fmtDA(sumBrutHT)}</strong>
                  </div>
                  {remiseGlobale > 0 && (
                    <>
                      <div style={{ display: 'flex', justifyContent: 'space-between', padding: '7px 12px', borderBottom: '1px solid var(--border)', color: 'var(--orange)' }}>
                        <span>{translate("Remise globale HT")}</span>
                        <strong>-{fmtDA(remiseGlobale)}</strong>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', padding: '7px 12px', borderBottom: '1px solid var(--border)' }}>
                        <span style={{ color: 'var(--muted)' }}>{translate("Total Net HT")}</span>
                        <strong>{fmtDA(netHT)}</strong>
                      </div>
                    </>
                  )}
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '7px 12px', borderBottom: '1px solid var(--border)' }}>
                    <span style={{ color: 'var(--muted)' }}>{translate("Total TVA")}</span>
                    <strong>+{fmtDA(totalTVA)}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', padding: '9px 12px', background: 'var(--sidebar)', fontWeight: 800, fontSize: 14 }}>
                    <span>{translate("TOTAL TTC")}</span>
                    <span style={{ color: 'var(--accent)' }}>{fmtDA(totalTTC)}</span>
                  </div>
                  {isVente && (
                    <>
                      <div style={{ display: 'flex', justifyContent: 'space-between', padding: '7px 12px', borderTop: '1px solid var(--border)', color: 'var(--green)' }}>
                        <span>{translate("Montant Versé")}</span>
                        <strong>{fmtDA(montantVerse)}</strong>
                      </div>
                      {renduMonnaie > 0 && (
                        <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 12px', borderTop: '1px solid var(--border)', color: 'var(--green)' }}>
                          <span>{translate("Rendu monnaie")}</span>
                          <strong>{fmtDA(renduMonnaie)}</strong>
                        </div>
                      )}
                      <div style={{ display: 'flex', justifyContent: 'space-between', padding: '7px 12px', borderTop: '1px solid var(--border)', color: restePayer > 0.01 ? 'var(--orange)' : 'var(--green)', fontWeight: 700 }}>
                        <span>{restePayer > 0.01 ? 'Reste à Payer' : 'Statut Règlement'}</span>
                        <span>{restePayer > 0.01 ? fmtDA(restePayer) : 'SOLDÉ'}</span>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ── MODAL DÉTAIL COMMANDE PORTAIL ── */}
      {detailCmd && (
        <div className="modal-backdrop">
          <div className="modal-panel">
            <h3 style={{ marginTop: 0 }}>{translate("👁 Commande")}{" "}{detailCmd.numero}</h3>
            <p style={{ color: 'var(--muted)' }}>
              {translate("Client :")}{" "}{detailCmd.client_nom} {" "}{translate("| Date :")}{" "}{detailCmd.date_commande} {" "}{translate("| Observations :")}{" "}{detailCmd.observations || '—'}
            </p>
            <div className="table-wrap" style={{ marginBottom: 12 }}>
              <table>
                <thead>
                  <tr>
                    <th>{translate("Produit")}</th>
                    <th>{translate("Qté (Colis)")}</th>
                    <th>{translate("Cond.")}</th>
                    <th>{translate("P.U.")}</th>
                    <th>{translate("Total")}</th>
                  </tr>
                </thead>
                <tbody>
                  {(detailCmd.lignes || []).map((l: any, i: number) => (
                    <tr key={i}>
                      <td>{l.designation}</td>
                      <td>{l.quantite}</td>
                      <td>{translate("x")}{l.facteur_conversion || 1}</td>
                      <td>{fmtDA(l.prix_unitaire)}</td>
                      <td style={{ fontWeight: 700 }}>{fmtDA(l.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong>{translate("Total Estimé :")}{" "}{fmtDA(detailCmd.montant_total)}</strong>
              <button className="btn" onClick={() => setDetailCmd(null)}>
                {translate("Fermer")}</button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL IMPRESSION PRO A4 / A5 BON VENTE & ACHAT ── */}
      {printBon && (
        <BonPrintModal
          bon={printBon.bon}
          kind={printBon.kind}
          profil={bonLivraisonProfil || activeProfil}
          onClose={() => setPrintBon(null)}
        />
      )}

      {/* ── MODAL TICKET DE CAISSE 80MM ── */}
      {ticketBon && (
        <Ticket80mmModal
          bon={ticketBon}
          profil={activeProfil}
          onClose={() => setTicketBon(null)}
        />
      )}

      {/* ── MODAL DÉTAIL / ÉDITION / CRÉATION FACTURE ── */}
      {detailFacture && (
        <div className="modal-backdrop">
          <div className="modal-panel">
            {activeProfil && (
              <div style={{ borderBottom: '1px solid var(--border)', paddingBottom: 8, marginBottom: 10 }}>
                <strong>{activeProfil.forme_juridique ? `${activeProfil.forme_juridique} ` : ''}{activeProfil.nom}</strong>
                <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                  {activeProfil.adresse} {activeProfil.ville} {" "}{translate("• Tél:")}{" "}{activeProfil.telephone}
                </div>
                <div style={{ fontSize: 10, color: 'var(--muted)' }}>
                  {translate("NIF:")}{" "}{activeProfil.nif || '—'} {" "}{translate("| NIS:")}{" "}{activeProfil.nis || '—'} {" "}{translate("| RC:")}{" "}{activeProfil.nrc || '—'} {" "}{translate("| AI:")}{" "}{activeProfil.art_imp || '—'}
                </div>
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ marginTop: 0 }}>
                {detailFacture.type_facture === 'AVOIR' ? '↩ Facture d\'Avoir' : '🧾 Facture'}{' '}
                {detailFacture.numero}
              </h3>
              <button className="btn btn-muted" onClick={() => window.print()}>
                {translate("🖨 Imprimer")}</button>
            </div>
            <div style={{ display: 'grid', gap: 6, fontSize: 13 }}>
              <div>{translate("Client :")}{" "}<strong>{detailFacture.client_nom}</strong></div>
                <div>
                  {['client_nif', 'client_nis', 'client_rc', 'client_ai']
                    .filter((key) => detailFacture[key])
                    .map((key) => `${key.replace('client_', '').toUpperCase()} : ${detailFacture[key]}`)
                    .join(' · ')}
                </div>
                <div>
                  {['emetteur_nif', 'emetteur_nis', 'emetteur_rc', 'emetteur_ai']
                    .filter((key) => detailFacture[key])
                    .map((key) => `${key.replace('emetteur_', '').toUpperCase()} émetteur : ${detailFacture[key]}`)
                    .join(' · ')}
                </div>
              <div>{translate("Date Facture :")}{" "}{detailFacture.date_facture} {" "}{translate("| Échéance :")}{" "}{detailFacture.date_echeance || 'Comptant'}</div>
              <div>{translate("Bon de Vente associé :")}{" "}<strong>{detailFacture.bon_numero}</strong></div>
              {detailFacture.type_facture === 'AVOIR' && (
                <div style={{ color: 'var(--red)' }}>
                  {translate("Annule la facture :")}{" "}<strong>{detailFacture.facture_origine_numero}</strong> {" "}{translate("— Motif :")}{" "}{detailFacture.motif_avoir || '—'}
                </div>
              )}
              <div>{translate("Total HT :")}{" "}<strong>{fmtDA(detailFacture.total_ht)}</strong></div>
              <div>{translate("TVA (")}{detailFacture.tva}%) : <strong>{fmtDA(detailFacture.total_ttc - detailFacture.total_ht - Number(detailFacture.droit_timbre || 0))}</strong></div>
              {Number(detailFacture.droit_timbre || 0) !== 0 && (
                <div>{translate("Droit de timbre (espèces) :")} <strong>{fmtDA(detailFacture.droit_timbre)}</strong></div>
              )}
              <div style={{ fontSize: 16 }}>
                {translate("Total TTC :")}{' '}
                <strong style={{ color: detailFacture.type_facture === 'AVOIR' ? 'var(--red)' : 'var(--green)' }}>
                  {fmtDA(detailFacture.total_ttc)}
                </strong>
              </div>
              <div>{translate("Observations :")}{" "}{detailFacture.observations || '—'}</div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 14 }}>
              <button className="btn" onClick={() => setDetailFacture(null)}>{translate("Fermer")}</button>
            </div>
          </div>
        </div>
      )}

      {editFacture && (
        <div className="modal-backdrop">
          <div className="modal-panel" style={{ maxWidth: 460 }}>
            <h3 style={{ marginTop: 0 }}>{translate("✏ Suivi Facture —")}{" "}{editFacture.numero}</h3>
            {editFacture.statut !== 'Brouillon' && (
              <div className="alert-box" style={{ marginBottom: 12, fontSize: 12 }}>
                {translate("Facture validée immuable : date, TVA et montants sont verrouillés. Pour annuler cette facture, utilisez le bouton")}{" "}<strong>{translate("↩ Avoir")}</strong>.
              </div>
            )}
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  const payload =
                    editFacture.statut === 'Brouillon'
                      ? { ...editFacForm, tva: Number(editFacForm.tva || 19) }
                      : {
                          date_echeance: editFacForm.date_echeance || null,
                          statut: editFacForm.statut,
                          observations: editFacForm.observations || null,
                        };
                  await apiFetch(`/api/bureau/factures/${editFacture.id}`, {
                    method: 'PUT',
                    token,
                    body: JSON.stringify(payload),
                  });
                  setEditFacture(null);
                  setMessage('Facture mise à jour.');
                  loadPage();
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Erreur modification facture');
                }
              }}
              className="form-grid"
            >
              <div className="form-field">
                <label>{translate("Date Facture")}</label>
                <input
                  type="date"
                  className="input"
                  disabled={editFacture.statut !== 'Brouillon'}
                  value={editFacForm.date_facture}
                  onChange={(e) => setEditFacForm({ ...editFacForm, date_facture: e.target.value })}
                />
              </div>
              <div className="form-field">
                <label>{translate("Échéance")}</label>
                <input
                  type="date"
                  className="input"
                  value={editFacForm.date_echeance}
                  onChange={(e) => setEditFacForm({ ...editFacForm, date_echeance: e.target.value })}
                />
              </div>
              <div className="form-field">
                <label>{translate("TVA (%)")}</label>
                <input
                  type="number"
                  className="input"
                  disabled={editFacture.statut !== 'Brouillon'}
                  value={editFacForm.tva}
                  onChange={(e) => setEditFacForm({ ...editFacForm, tva: e.target.value })}
                />
              </div>
              <div className="form-field">
                <label>{translate("Statut de règlement")}</label>
                <select
                  className="select"
                  value={editFacForm.statut}
                  onChange={(e) => setEditFacForm({ ...editFacForm, statut: e.target.value })}
                >
                  <option value="Émise">{translate("Émise")}</option>
                  <option value="Partielle">{translate("Partielle")}</option>
                  <option value="Payée">{translate("Payée")}</option>
                </select>
              </div>
              <div className="form-field" style={{ gridColumn: '1 / -1' }}>
                <label>{translate("Observations")}</label>
                <input
                  className="input"
                  value={editFacForm.observations}
                  onChange={(e) => setEditFacForm({ ...editFacForm, observations: e.target.value })}
                />
              </div>
              <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" className="btn btn-muted" onClick={() => setEditFacture(null)}>
                  {translate("Annuler")}</button>
                <button type="submit" className="btn btn-green">
                  {translate("Enregistrer")}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {avoirFacture && (
        <div className="modal-backdrop">
          <div className="modal-panel" style={{ maxWidth: 460 }}>
            <h3 style={{ marginTop: 0 }}>{translate("↩ Émettre une Facture d'Avoir")}</h3>
            <p style={{ fontSize: 13, color: 'var(--muted)', marginTop: 0 }}>
              {translate("Facture d'origine :")}{" "}<strong>{avoirFacture.numero}</strong> — {avoirFacture.client_nom} ({fmtDA(avoirFacture.total_ttc)})
            </p>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  const res = await apiFetch<any>(`/api/bureau/factures/${avoirFacture.id}/avoir`, {
                    method: 'POST',
                    token,
                    body: JSON.stringify(avoirForm),
                  });
                  setAvoirFacture(null);
                  setMessage(`Avoir ${res.avoir?.numero} émis (facture ${avoirFacture.numero} annulée par avoir).`);
                  loadPage();
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Erreur création avoir');
                }
              }}
              className="form-grid"
            >
              <div className="form-field">
                <label>{translate("Date de l'avoir")}</label>
                <input
                  type="date"
                  className="input"
                  required
                  value={avoirForm.date_facture}
                  onChange={(e) => setAvoirForm({ ...avoirForm, date_facture: e.target.value })}
                />
              </div>
              <div className="form-field" style={{ gridColumn: '1 / -1' }}>
                <label>{translate("Motif de l'avoir")}</label>
                <input
                  className="input"
                  required
                  value={avoirForm.motif}
                  onChange={(e) => setAvoirForm({ ...avoirForm, motif: e.target.value })}
                />
              </div>
              <label style={{ gridColumn: '1 / -1', display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={avoirForm.annuler_bon}
                  onChange={(e) => setAvoirForm({ ...avoirForm, annuler_bon: e.target.checked })}
                />
                {translate("Annuler également le bon de vente associé (réintégrer le stock et ajuster solde/caisse)")}</label>
              <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" className="btn btn-muted" onClick={() => setAvoirFacture(null)}>
                  {translate("Annuler")}</button>
                <button type="submit" className="btn btn-red">
                  {translate("Confirmer l'Avoir")}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showNewFacModal && (
        <div className="modal-backdrop">
          <div className="modal-panel" style={{ maxWidth: 480 }}>
            <h3 style={{ marginTop: 0 }}>{translate("🧾 Nouvelle Facture sur Bon de Vente")}</h3>
            {unbilledBons.length === 0 ? (
              <>
                <p style={{ color: 'var(--muted)' }}>
                  {translate("Tous les bons de vente valides sont déjà facturés.")}</p>
                <button className="btn" onClick={() => setShowNewFacModal(false)}>{translate("Fermer")}</button>
              </>
            ) : (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await apiFetch('/api/bureau/factures', {
                    method: 'POST',
                    token,
                    body: JSON.stringify({
                      ...newFacForm,
                      tva: Number(newFacForm.tva || 19),
                    }),
                  });
                  setShowNewFacModal(false);
                  setMessage('Facture créée avec succès.');
                  loadPage();
                }}
                className="form-grid"
              >
                <div className="form-field" style={{ gridColumn: '1 / -1' }}>
                  <label>{translate("Bon de Vente à Facturer")}</label>
                  <select
                    className="select"
                    value={newFacForm.bon_vente_id}
                    onChange={(e) =>
                      setNewFacForm({ ...newFacForm, bon_vente_id: Number(e.target.value) })
                    }
                  >
                    {unbilledBons.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.numero} — {b.client_nom} ({fmtDA(b.total)})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="form-field">
                  <label>{translate("Date Facture")}</label>
                  <input
                    type="date"
                    className="input"
                    value={newFacForm.date_facture}
                    onChange={(e) => setNewFacForm({ ...newFacForm, date_facture: e.target.value })}
                  />
                </div>
                <div className="form-field">
                  <label>{translate("Date d'Échéance")}</label>
                  <input
                    type="date"
                    className="input"
                    value={newFacForm.date_echeance}
                    onChange={(e) => setNewFacForm({ ...newFacForm, date_echeance: e.target.value })}
                  />
                </div>
                <div className="form-field">
                  <label>{translate("TVA (%)")}</label>
                  <input
                    type="number"
                    className="input"
                    value={newFacForm.tva}
                    onChange={(e) => setNewFacForm({ ...newFacForm, tva: e.target.value })}
                  />
                </div>
                <div className="form-field" style={{ gridColumn: '1 / -1' }}>
                  <label>{translate("Observations")}</label>
                  <input
                    className="input"
                    value={newFacForm.observations}
                    onChange={(e) => setNewFacForm({ ...newFacForm, observations: e.target.value })}
                  />
                </div>
                <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                  <button type="button" className="btn btn-muted" onClick={() => setShowNewFacModal(false)}>
                    {translate("Annuler")}</button>
                  <button type="submit" className="btn btn-green">
                    {translate("Émettre la Facture")}</button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* ── MODAL CRÉATION / MODIFICATION PROFIL ENTREPRISE ── */}
      {showProfilModal && (
        <div className="modal-backdrop">
          <div className="modal-panel" style={{ maxWidth: 740 }}>
            <h3 style={{ marginTop: 0 }}>
              {editingProfilId
                ? `✏ Modifier Profil Entreprise — ${profilForm.nom}`
                : '🏢 Nouveau Profil Entreprise'}
            </h3>

            <div className="tabs">
              <button
                type="button"
                className={`tab-btn ${profilModalTab === 'general' ? 'active' : ''}`}
                onClick={() => setProfilModalTab('general')}
              >
                {translate("🏢 Identité & Coordonnées")}</button>
              <button
                type="button"
                className={`tab-btn ${profilModalTab === 'fiscal' ? 'active' : ''}`}
                onClick={() => setProfilModalTab('fiscal')}
              >
                {translate("🏛 Fiscal & Bancaire")}</button>
              <button
                type="button"
                className={`tab-btn ${profilModalTab === 'docs' ? 'active' : ''}`}
                onClick={() => setProfilModalTab('docs')}
              >
                {translate("🧾 Paramètres & Logo")}</button>
            </div>

            <form
              onSubmit={submitProfil}
              style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
            >
              {profilModalTab === 'general' && (
                <div className="form-grid">
                  <div className="form-field">
                    <label>{translate("Code Profil (auto si vide)")}</label>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <input
                        className="input"
                        style={{ flex: 1 }}
                        placeholder={translate("Ex: SOCIETE_GH001")}
                        value={profilForm.code}
                        onChange={(e) =>
                          setProfilForm({ ...profilForm, code: e.target.value })
                        }
                      />
                      <button
                        type="button"
                        className="btn btn-muted"
                        title={translate("Régénérer le code")}
                        onClick={() =>
                          setProfilForm({
                            ...profilForm,
                            code: `SOCIETE_${Math.floor(100 + Math.random() * 900)}`,
                          })
                        }
                      >
                        🔄
                      </button>
                    </div>
                  </div>
                  <div className="form-field">
                    <label>{translate("Type de Profil *")}</label>
                    <select
                      className="select"
                      value={profilForm.type_profil}
                      onChange={(e) =>
                        setProfilForm({ ...profilForm, type_profil: e.target.value })
                      }
                    >
                      {TYPES_PROFIL.map((t) => (
                        <option key={t.value} value={t.value}>
                          {t.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="form-field">
                    <label>{translate("Nom / Raison Sociale *")}</label>
                    <input
                      className="input"
                      value={profilForm.nom}
                      onChange={(e) =>
                        setProfilForm({ ...profilForm, nom: e.target.value })
                      }
                      required
                    />
                  </div>
                  <div className="form-field">
                    <label>{translate("Forme Juridique")}</label>
                    <select
                      className="select"
                      value={profilForm.forme_juridique}
                      onChange={(e) =>
                        setProfilForm({
                          ...profilForm,
                          forme_juridique: e.target.value,
                        })
                      }
                    >
                      {FORMES_JURIDIQUES.map((fj) => (
                        <option key={fj} value={fj}>
                          {fj}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="form-field">
                    <label>{translate("Activité / Secteur")}</label>
                    <input
                      className="input"
                      placeholder={translate("Distribution Agroalimentaire...")}
                      value={profilForm.activite}
                      onChange={(e) =>
                        setProfilForm({ ...profilForm, activite: e.target.value })
                      }
                    />
                  </div>
                  <div className="form-field">
                    <label>{translate("Capital Social")}</label>
                    <input
                      className="input"
                      placeholder={translate("10 000 000 DA")}
                      value={profilForm.capital_social}
                      onChange={(e) =>
                        setProfilForm({
                          ...profilForm,
                          capital_social: e.target.value,
                        })
                      }
                    />
                  </div>
                  <div className="form-field" style={{ gridColumn: '1 / -1' }}>
                    <label>{translate("Adresse")}</label>
                    <input
                      className="input"
                      value={profilForm.adresse}
                      onChange={(e) =>
                        setProfilForm({ ...profilForm, adresse: e.target.value })
                      }
                    />
                  </div>
                  <div className="form-field">
                    <label>{translate("Ville / Wilaya")}</label>
                    <input
                      className="input"
                      value={profilForm.ville}
                      onChange={(e) =>
                        setProfilForm({ ...profilForm, ville: e.target.value })
                      }
                    />
                  </div>
                  <div className="form-field">
                    <label>{translate("Code Postal")}</label>
                    <input
                      className="input"
                      value={profilForm.code_postal}
                      onChange={(e) =>
                        setProfilForm({ ...profilForm, code_postal: e.target.value })
                      }
                    />
                  </div>
                  <div className="form-field">
                    <label>{translate("Téléphone Principal")}</label>
                    <input
                      className="input"
                      value={profilForm.telephone}
                      onChange={(e) =>
                        setProfilForm({ ...profilForm, telephone: e.target.value })
                      }
                    />
                  </div>
                  <div className="form-field">
                    <label>{translate("Téléphone 2 / Mobile / Fax")}</label>
                    <input
                      className="input"
                      value={profilForm.telephone2}
                      onChange={(e) =>
                        setProfilForm({ ...profilForm, telephone2: e.target.value })
                      }
                    />
                  </div>
                  <div className="form-field">
                    <label>{translate("Email")}</label>
                    <input
                      type="email"
                      className="input"
                      value={profilForm.email}
                      onChange={(e) =>
                        setProfilForm({ ...profilForm, email: e.target.value })
                      }
                    />
                  </div>
                  <div className="form-field">
                    <label>{translate("Site Web")}</label>
                    <input
                      className="input"
                      placeholder={translate("https://...")}
                      value={profilForm.site_web}
                      onChange={(e) =>
                        setProfilForm({ ...profilForm, site_web: e.target.value })
                      }
                    />
                  </div>
                </div>
              )}

              {profilModalTab === 'fiscal' && (
                <div className="form-grid">
                  <div className="form-field">
                    <label>{translate("NIF (Numéro d'Identification Fiscale)")}</label>
                    <input
                      className="input"
                      value={profilForm.nif}
                      onChange={(e) =>
                        setProfilForm({ ...profilForm, nif: e.target.value })
                      }
                    />
                  </div>
                  <div className="form-field">
                    <label>{translate("NIS (Numéro d'Identification Statistique)")}</label>
                    <input
                      className="input"
                      value={profilForm.nis}
                      onChange={(e) =>
                        setProfilForm({ ...profilForm, nis: e.target.value })
                      }
                    />
                  </div>
                  <div className="form-field">
                    <label>{translate("N° RC (Registre de Commerce)")}</label>
                    <input
                      className="input"
                      value={profilForm.nrc}
                      onChange={(e) =>
                        setProfilForm({ ...profilForm, nrc: e.target.value })
                      }
                    />
                  </div>
                  <div className="form-field">
                    <label>{translate("Article d'Imposition (AI)")}</label>
                    <input
                      className="input"
                      value={profilForm.art_imp}
                      onChange={(e) =>
                        setProfilForm({ ...profilForm, art_imp: e.target.value })
                      }
                    />
                  </div>
                  <div className="form-field">
                    <label>{translate("Banque")}</label>
                    <input
                      className="input"
                      placeholder={translate("Ex: BNA, BEA, CPA, AGB...")}
                      value={profilForm.banque}
                      onChange={(e) =>
                        setProfilForm({ ...profilForm, banque: e.target.value })
                      }
                    />
                  </div>
                  <div className="form-field">
                    <label>{translate("RIB / N° Compte Bancaire")}</label>
                    <input
                      className="input"
                      value={profilForm.rib}
                      onChange={(e) =>
                        setProfilForm({ ...profilForm, rib: e.target.value })
                      }
                    />
                  </div>
                </div>
              )}

              {profilModalTab === 'docs' && (
                <div className="form-grid">
                  <div className="form-field">
                    <label>{translate("Devise")}</label>
                    <select
                      className="select"
                      value={profilForm.devise}
                      onChange={(e) =>
                        setProfilForm({ ...profilForm, devise: e.target.value })
                      }
                    >
                      <option value="DA">{translate("DA (Dinar Algérien)")}</option>
                      <option value="DZD">{translate("DZD")}</option>
                      <option value="EUR">{translate("EUR (€)")}</option>
                      <option value="USD">{translate("USD ($)")}</option>
                    </select>
                  </div>
                  <div className="form-field">
                    <label>{translate("TVA par défaut (%)")}</label>
                    <select
                      className="select"
                      value={profilForm.tva_defaut}
                      onChange={(e) =>
                        setProfilForm({ ...profilForm, tva_defaut: e.target.value })
                      }
                    >
                      <option value="19">{translate("19% (Taux normal)")}</option>
                      <option value="9">{translate("9% (Taux réduit)")}</option>
                      <option value="0">{translate("0% (Exonéré)")}</option>
                    </select>
                  </div>
                  <div className="form-field">
                    <label>{translate("Préfixe Bons de Vente")}</label>
                    <input
                      className="input"
                      value={profilForm.prefixe_bv}
                      onChange={(e) =>
                        setProfilForm({ ...profilForm, prefixe_bv: e.target.value })
                      }
                    />
                  </div>
                  <div className="form-field">
                    <label>{translate("Préfixe Factures")}</label>
                    <input
                      className="input"
                      value={profilForm.prefixe_facture}
                      onChange={(e) =>
                        setProfilForm({
                          ...profilForm,
                          prefixe_facture: e.target.value,
                        })
                      }
                    />
                  </div>
                  <div className="form-field" style={{ gridColumn: '1 / -1' }}>
                    <label>{translate("Pied de page / Mentions légales des documents")}</label>
                    <textarea
                      className="input"
                      rows={3}
                      value={profilForm.pied_page}
                      onChange={(e) =>
                        setProfilForm({ ...profilForm, pied_page: e.target.value })
                      }
                    />
                  </div>
                  <div className="form-field" style={{ gridColumn: '1 / -1' }}>
                    <label>{translate("Logo Entreprise (PNG / JPG)")}</label>
                    <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleLogoUpload}
                      />
                      {profilForm.logo_data && (
                        <>
                          <img
                            src={profilForm.logo_data}
                            alt={translate("Aperçu logo")}
                            style={{
                              width: 56,
                              height: 56,
                              objectFit: 'contain',
                              background: '#fff',
                              borderRadius: 4,
                              border: '1px solid var(--border)',
                              padding: 3,
                            }}
                          />
                          <button
                            type="button"
                            className="btn btn-red"
                            style={{ padding: '4px 9px' }}
                            onClick={() =>
                              setProfilForm({ ...profilForm, logo_data: null })
                            }
                          >
                            {translate("Supprimer logo")}</button>
                        </>
                      )}
                    </div>
                  </div>
                  <div style={{ gridColumn: '1 / -1', display: 'flex', gap: 20, flexWrap: 'wrap' }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <input
                        type="checkbox"
                        checked={profilForm.est_defaut}
                        onChange={(e) =>
                          setProfilForm({
                            ...profilForm,
                            est_defaut: e.target.checked,
                          })
                        }
                      />
                      {translate("Définir comme profil actif par défaut")}</label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <input
                        type="checkbox"
                        checked={profilForm.actif}
                        onChange={(e) =>
                          setProfilForm({ ...profilForm, actif: e.target.checked })
                        }
                      />
                      {translate("Profil actif")}</label>
                  </div>
                </div>
              )}

              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 6 }}>
                <button
                  type="button"
                  className="btn btn-muted"
                  onClick={() => setShowProfilModal(false)}
                >
                  {translate("Annuler")}</button>
                <button type="submit" className="btn btn-green">
                  {editingProfilId ? 'Enregistrer les modifications' : 'Créer le profil'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
