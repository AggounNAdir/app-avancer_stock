import { translateStatic } from '../i18n.tsx';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckCircle2,
  Landmark,
  LayoutGrid,
  List,
  Lock,
  LockOpen,
  Maximize2,
  Minimize2,
  Monitor,
  Package,
  Printer,
  Receipt,
  RefreshCw,
  ShoppingCart,
  SlidersHorizontal,
  Tag,
  Trash2,
  Warehouse,
} from 'lucide-react';
import { apiFetch, fmtDA } from '../api.ts';
import {
  calculerDroitTimbrePaiement,
  type BaremeDroitTimbre,
} from '../server/droitTimbre.ts';

export interface Ticket80Props {
  bon: any;
  profil?: any;
  onClose: () => void;
}

export function Ticket80mmModal({ bon, profil, onClose }: Ticket80Props) {
  useEffect(() => {
    document.body.classList.add('ticket80-active');
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.classList.remove('ticket80-active');
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  if (!bon) return null;

  const totalTTC = Number(bon.total_ttc ?? bon.total ?? 0);
  const montantVerse = Number(bon.montant_verse ?? 0);
  const montantRecu =
    bon.montant_recu !== undefined && bon.montant_recu !== null
      ? Number(bon.montant_recu)
      : montantVerse;
  const renduMonnaie =
    bon.rendu_monnaie !== undefined && bon.rendu_monnaie !== null
      ? Number(bon.rendu_monnaie)
      : Math.max(0, Number((montantRecu - totalTTC).toFixed(2)));
  const restePayer = Number(
    bon.reste_payer ?? Math.max(0, totalTTC - montantVerse)
  );
  const remiseMontant = Number(bon.remise_montant || 0);
  const lignes = Array.isArray(bon.lignes) ? bon.lignes : [];
  const totalUnites = lignes.reduce(
    (acc: number, l: any) => acc + Number(l.quantite || 0),
    0
  );
  const rc = profil?.registre_commerce || profil?.nrc || '';

  return createPortal(
    <div className="modal-backdrop ticket80-backdrop">
      <div className="modal-panel ticket80-modal">
        <div className="ticket80-sheet">
          {/* Entête Entreprise */}
          <div className="ticket80-header">
            {profil?.logo_data && (
              <img
                src={profil.logo_data}
                alt={translateStatic("Logo")}
                style={{
                  maxHeight: 42,
                  maxWidth: 140,
                  objectFit: 'contain',
                  margin: '0 auto 4px',
                  display: 'block',
                }}
              />
            )}
            <div className="ticket80-company">
              {profil?.forme_juridique ? `${profil.forme_juridique} ` : ''}
              {profil?.nom || 'GESTION STOCK'}
            </div>
            {profil?.activite && (
              <div className="ticket80-small">{profil.activite}</div>
            )}
            {(profil?.adresse || profil?.ville) && (
              <div className="ticket80-small">
                {[profil?.adresse, profil?.ville].filter(Boolean).join(' — ')}
              </div>
            )}
            {profil?.telephone && (
              <div className="ticket80-small">{translateStatic("Tél :")}{" "}{profil.telephone}</div>
            )}
            {(profil?.nif || rc || profil?.art_imp) && (
              <div className="ticket80-small">
                {[
                  profil?.nif ? `NIF:${profil.nif}` : '',
                  rc ? `RC:${rc}` : '',
                  profil?.art_imp ? `AI:${profil.art_imp}` : '',
                ]
                  .filter(Boolean)
                  .join(' | ')}
              </div>
            )}
          </div>

          <div className="ticket80-divider" />

          {/* Infos Ticket */}
          <div className="ticket80-meta">
            <div className="ticket80-title">{translateStatic("TICKET N°")}{" "}{bon.numero}</div>
            <div>{translateStatic("Date :")}{" "}{bon.date_bon}</div>
            <div>{translateStatic("Client :")}{" "}{bon.client_nom || 'Client Comptoir'}</div>
            {bon.depot_nom && <div>{translateStatic("Dépôt :")}{" "}{bon.depot_nom}</div>}
            {bon.caisse_nom && <div>{translateStatic("Caisse :")}{" "}{bon.caisse_nom}</div>}
            {bon.caissier_nom && <div>{translateStatic("Caissier :")}{" "}{bon.caissier_nom}</div>}
            {bon.mode_reglement && (
              <div>{translateStatic("Règlement :")}{" "}{bon.mode_reglement}</div>
            )}
          </div>

          <div className="ticket80-divider" />

          {/* En-tête Colonnes Articles */}
          <div className="ticket80-cols-head">
            <span>{translateStatic("Désignation / Qté x PU")}</span>
            <span>{translateStatic("Montant")}</span>
          </div>

          {/* Articles */}
          <div className="ticket80-items">
            {lignes.map((l: any, idx: number) => (
              <div key={l.id || idx} className="ticket80-item">
                <div className="ticket80-item-name">{l.designation}</div>
                <div className="ticket80-item-row">
                  <span>
                    {Number(l.quantite)} {" "}{translateStatic("x")}{" "}{fmtDA(l.prix_unitaire)}
                    {Number(l.remise || 0) > 0
                      ? ` (-${fmtDA(l.remise)})`
                      : ''}
                  </span>
                  <strong>{fmtDA(l.total)}</strong>
                </div>
              </div>
            ))}
          </div>

          <div className="ticket80-divider" />

          {/* Totaux & Règlement */}
          <div className="ticket80-totals">
            <div className="ticket80-row ticket80-small">
              <span>
                {translateStatic("Articles :")}{" "}{lignes.length} {" "}{translateStatic("· Unités :")}{" "}{totalUnites}
              </span>
              <span>{bon.statut || 'Validé'}</span>
            </div>

            {Number(bon.total_ht || 0) > 0 && Number(bon.tva_total || 0) > 0 && (
              <>
                <div className="ticket80-row">
                  <span>{translateStatic("Total HT")}</span>
                  <span>{fmtDA(bon.total_ht)}</span>
                </div>
                <div className="ticket80-row">
                  <span>{translateStatic("TVA")}</span>
                  <span>+{fmtDA(bon.tva_total)}</span>
                </div>
              </>
            )}

            {remiseMontant > 0 && (
              <div className="ticket80-row">
                <span>{translateStatic("Remise globale HT")}</span>
                <span>-{fmtDA(remiseMontant)}</span>
              </div>
            )}

            <div className="ticket80-row ticket80-grand-total">
              <span>{translateStatic("TOTAL TTC")}</span>
              <span>{fmtDA(totalTTC)}</span>
            </div>
            {Number(bon.droit_timbre || 0) > 0 && (
              <div className="ticket80-row">
                <span>{translateStatic("Droit de timbre (espèces)")}</span>
                <span>{fmtDA(bon.droit_timbre)}</span>
              </div>
            )}

            <div className="ticket80-row">
              <span>{translateStatic("Montant reçu")}</span>
              <span>{fmtDA(montantRecu)}</span>
            </div>

            {renduMonnaie > 0 && (
              <div className="ticket80-row ticket80-change">
                <span>{translateStatic("RENDU MONNAIE")}</span>
                <span>{fmtDA(renduMonnaie)}</span>
              </div>
            )}

            {montantRecu !== montantVerse && (
              <div className="ticket80-row ticket80-small">
                <span>{translateStatic("Encaissé net")}</span>
                <span>{fmtDA(montantVerse)}</span>
              </div>
            )}

            {restePayer > 0 && (
              <div className="ticket80-row" style={{ fontWeight: 700 }}>
                <span>{translateStatic("Reste à payer")}</span>
                <span>{fmtDA(restePayer)}</span>
              </div>
            )}
          </div>

          <div className="ticket80-divider" />

          <div className="ticket80-footer">
            <div>{profil?.pied_page || 'Merci pour votre visite !'}</div>
            <div style={{ marginTop: 3 }}>{translateStatic("À très bientôt")}</div>
          </div>
        </div>

        <div
          className="no-print"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            gap: 8,
            marginTop: 12,
          }}
        >
          <button
            type="button"
            className="btn btn-green"
            style={{ flex: 1, justifyContent: 'center' }}
            onClick={() => window.print()}
          >
            <Printer size={14} strokeWidth={1.8} /> {" "}{translateStatic("Imprimer Ticket 80 mm")}</button>
          <button type="button" className="btn btn-muted" onClick={onClose}>
            {translateStatic("Fermer")}</button>
        </div>
      </div>
    </div>,
    document.body
  );
}

interface CartLine {
  produit_id: number;
  code: string;
  barcode?: string | null;
  marque?: string | null;
  fournisseur?: string | null;
  designation: string;
  unite: string;
  facteur_conversion: number;
  mode_unite: 'piece' | 'colis';
  stock_actuel: number;
  stock_min: number;
  quantite: number;
  prix_unitaire: number;
  remise: number;
  niveau_prix: string;
  source_prix?: string;
  tva: number;
}

const getLinePieces = (line: {
  quantite: number;
  facteur_conversion: number;
  mode_unite?: 'piece' | 'colis';
}): number => {
  const fc = Math.max(1, Number(line.facteur_conversion || 1));
  return line.mode_unite === 'colis' && fc > 1
    ? Number((Number(line.quantite || 0) * fc).toFixed(4))
    : Number(line.quantite || 0);
};

type StockFilterMode = 'tous' | 'dispo' | 'confort' | 'alerte' | 'rupture';
type SortMode =
  | 'pertinence'
  | 'nom_desc'
  | 'prix_asc'
  | 'prix_desc'
  | 'stock_desc'
  | 'stock_asc';

const NIVEAU_LABELS: Record<string, string> = {
  detail: 'Détail',
  gros: 'Gros',
  super_gros: 'Super Gros',
  special: 'Spécial',
};

export function PosCaissePage({
  token,
  userRole,
  onNavigate,
}: {
  token: string;
  userRole?: string;
  onNavigate: (key: string) => void;
}) {
  const isReadOnly = userRole === 'lecture_seule';
  const showCostMetrics = userRole !== 'caissier';
  const scannerRef = useRef<HTMLInputElement | null>(null);
  const recuRef = useRef<HTMLInputElement | null>(null);

  const [produits, setProduits] = useState<any[]>([]);
  const [clients, setClients] = useState<any[]>([]);
  const [prixSpeciaux, setPrixSpeciaux] = useState<any[]>([]);
  const [activeProfil, setActiveProfil] = useState<any>(null);
  const [recentBons, setRecentBons] = useState<any[]>([]);
  const [depots, setDepots] = useState<any[]>([]);
  const [caisses, setCaisses] = useState<any[]>([]);
  const [baremesDroitTimbre, setBaremesDroitTimbre] = useState<BaremeDroitTimbre[]>([]);
  const [depotId, setDepotId] = useState<number>(0);
  const [caisseId, setCaisseId] = useState<number>(0);

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [flashMsg, setFlashMsg] = useState<string | null>(null);

  // Full-screen window & view state
  const [isFullWindow, setIsFullWindow] = useState<boolean>(true);
  const [isBrowserFullscreen, setIsBrowserFullscreen] = useState<boolean>(false);
  const [showAdvancedFilters, setShowAdvancedFilters] = useState<boolean>(true);
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards');
  const [showRecentBons, setShowRecentBons] = useState<boolean>(false);
  const [detailProd, setDetailProd] = useState<any | null>(null);
  const [detailQtyStr, setDetailQtyStr] = useState<string>('1');
  const [detailModeUnite, setDetailModeUnite] = useState<'piece' | 'colis'>('piece');
  const [scanUnitMode, setScanUnitMode] = useState<'piece' | 'colis'>('piece');

  // Catalog filters & scanner
  const [scanQuery, setScanQuery] = useState('');
  const [stockFilter, setStockFilter] = useState<StockFilterMode>('tous');
  const [marqueFilter, setMarqueFilter] = useState('Toutes');
  const [fournisseurFilter, setFournisseurFilter] = useState('Tous');
  const [uniteFilter, setUniteFilter] = useState('Toutes');
  const [tvaFilter, setTvaFilter] = useState('Toutes');
  const [prixMinStr, setPrixMinStr] = useState('');
  const [prixMaxStr, setPrixMaxStr] = useState('');
  const [onlyWithPaliers, setOnlyWithPaliers] = useState(false);
  const [onlyInCart, setOnlyInCart] = useState(false);
  const [sortBy, setSortBy] = useState<SortMode>('pertinence');

  // Cart & Payment state
  const [clientId, setClientId] = useState<number>(1);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [remiseType, setRemiseType] = useState<
    'aucune' | 'montant' | 'pourcentage'
  >('aucune');
  const [remiseVal, setRemiseVal] = useState<string>('0');
  const [modeReglement, setModeReglement] = useState<string>('Espèces');
  const [montantRecuStr, setMontantRecuStr] = useState<string>('0');
  const [montantRecuTouched, setMontantRecuTouched] = useState<boolean>(false);
  const [autoPrintTicket, setAutoPrintTicket] = useState<boolean>(true);
  const [forcerPlafond, setForcerPlafond] = useState<boolean>(false);
  const [observations, setObservations] = useState<string>('Vente comptoir POS');
  const [ticketBon, setTicketBon] = useState<any>(null);

  const getStockDepot = (p: any): number => {
    if (!p) return 0;
    if (depotId && Array.isArray(p.stocks_par_depot) && p.stocks_par_depot.length > 0) {
      const entry = p.stocks_par_depot.find((s: any) => Number(s.depot_id) === Number(depotId));
      return entry ? Number(entry.quantite || 0) : 0;
    }
    return Number(p.stock_actuel || 0);
  };

  const loadPosData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [prods, cls, profil, bons, ps, deps, caiss, baremes] = await Promise.all([
        apiFetch<any[]>('/api/bureau/produits', { token }),
        apiFetch<any[]>('/api/bureau/clients', { token }),
        apiFetch<any>('/api/bureau/profil-actif', { token }).catch(() => null),
        apiFetch<any[]>('/api/bureau/bons-vente', { token }).catch(() => []),
        apiFetch<any[]>('/api/bureau/prix-speciaux', { token }).catch(() => []),
        apiFetch<any[]>('/api/bureau/depots', { token }).catch(() => []),
        apiFetch<any[]>('/api/bureau/caisses', { token }).catch(() => []),
        apiFetch<BaremeDroitTimbre[]>('/api/bureau/parametres/baremes-droit-timbre', { token }).catch(() => []),
      ]);
      const activeProds = (Array.isArray(prods) ? prods : []).filter(
        (p) => p.actif !== 0 && p.supprime !== 1
      );
      setProduits(activeProds);
      const clsArr = Array.isArray(cls) ? cls : [];
      setClients(clsArr);
      setActiveProfil(profil);
      setRecentBons((Array.isArray(bons) ? bons : []).slice(0, 8));
      setPrixSpeciaux(Array.isArray(ps) ? ps : []);

      const activeDeps = (Array.isArray(deps) ? deps : []).filter((d) => d.actif === 1);
      const activeCaiss = (Array.isArray(caiss) ? caiss : []).filter((c) => c.actif === 1);
      setDepots(activeDeps);
      setCaisses(activeCaiss);
      setBaremesDroitTimbre(Array.isArray(baremes) ? baremes : []);
      const defDep = activeDeps.find((d) => d.est_principal === 1) || activeDeps[0];
      const defCaiss = activeCaiss.find((c) => c.est_defaut === 1) || activeCaiss[0];
      setDepotId((prev) => {
        if (activeDeps.some((d) => d.id === prev)) return prev;
        return defCaiss?.depot_id || defDep?.id || 0;
      });
      setCaisseId((prev) => {
        if (activeCaiss.some((c) => c.id === prev)) return prev;
        return defCaiss?.id || 0;
      });

      setClientId((prev) => {
        if (clsArr.some((c) => c.id === prev)) return prev;
        const comptoir = clsArr.find((c) => c.code === 'CLT-COMPTOIR');
        return comptoir?.id || clsArr[0]?.id || 1;
      });
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'Erreur chargement caisse POS'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPosData();
  }, [token]);

  useEffect(() => {
    if (!loading) {
      scannerRef.current?.focus();
    }
  }, [loading]);

  useEffect(() => {
    const syncFs = () => {
      setIsBrowserFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', syncFs);
    return () => {
      document.removeEventListener('fullscreenchange', syncFs);
    };
  }, []);

  const toggleBrowserFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
        setIsFullWindow(true);
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Fallback: full-window mode stays active inside viewport even if iframe blocks OS fullscreen
      setIsFullWindow(true);
    }
  };

  const exitPosToBureau = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch {
      // ignore
    }
    onNavigate('dashboard');
  };

  const selectedClient = useMemo(
    () => clients.find((c) => c.id === clientId) || null,
    [clients, clientId]
  );

  const resolvePriceDetails = (
    prod: any,
    targetClientId: number,
    qty = 1
  ): { prix: number; niveau: string; source: string } => {
    const today = new Date().toISOString().slice(0, 10);
    const sp = prixSpeciaux.find(
      (x) =>
        x.client_id === targetClientId &&
        x.produit_id === prod.id &&
        x.actif !== 0 &&
        (!x.date_debut || x.date_debut <= today) &&
        (!x.date_fin || x.date_fin >= today)
    );
    if (sp && Number(sp.prix_special) > 0) {
      return {
        prix: Number(sp.prix_special),
        niveau: 'special',
        source: 'Prix spécial client ★',
      };
    }

    const cl = clients.find((c) => c.id === targetClientId);
    const niv = cl?.niveau_prix || 'detail';

    if (Array.isArray(prod.paliers) && prod.paliers.length > 0 && qty > 0) {
      const matching = prod.paliers
        .filter(
          (pal: any) =>
            pal.actif !== 0 &&
            pal.niveau === niv &&
            Number(pal.prix) > 0 &&
            Number(pal.qte_min) <= qty
        )
        .sort((a: any, b: any) => Number(b.qte_min) - Number(a.qte_min));
      if (matching.length > 0) {
        return {
          prix: Number(matching[0].prix),
          niveau: niv,
          source: `Palier ≥ ${matching[0].qte_min}`,
        };
      }
    }

    if (niv === 'super_gros' && Number(prod.prix_super_gros) > 0) {
      return {
        prix: Number(prod.prix_super_gros),
        niveau: 'super_gros',
        source: 'Tarif Super Gros',
      };
    }
    if (niv === 'gros' && Number(prod.prix_gros) > 0) {
      return {
        prix: Number(prod.prix_gros),
        niveau: 'gros',
        source: 'Tarif Gros',
      };
    }
    if (niv === 'special' && Number(prod.prix_special) > 0) {
      return {
        prix: Number(prod.prix_special),
        niveau: 'special',
        source: 'Tarif Spécial',
      };
    }
    return {
      prix: Number(prod.prix_detail || prod.prix_vente || 0),
      niveau: 'detail',
      source: 'Tarif Détail',
    };
  };

  const resolvePriceForClient = (
    prod: any,
    targetClientId: number,
    qty = 1
  ): number => resolvePriceDetails(prod, targetClientId, qty).prix;

  const handleClientChange = (newId: number) => {
    setClientId(newId);
    setForcerPlafond(false);
    setCart((prev) =>
      prev.map((line) => {
        const prod = produits.find((p) => p.id === line.produit_id);
        if (!prod) return line;
        const resolved = resolvePriceDetails(prod, newId, getLinePieces(line));
        return {
          ...line,
          prix_unitaire: resolved.prix,
          niveau_prix: resolved.niveau,
          source_prix: resolved.source,
        };
      })
    );
  };

  const showQuickFlash = (msg: string) => {
    setFlashMsg(msg);
  };

  const addProductToCart = (
    prod: any,
    qtyToAdd = 1,
    requestedMode: 'piece' | 'colis' = scanUnitMode
  ) => {
    if (!prod || qtyToAdd <= 0) return;
    const fc = Math.max(1, Number(prod.facteur_conversion || 1));
    const effMode: 'piece' | 'colis' =
      requestedMode === 'colis' && fc > 1 ? 'colis' : 'piece';

    setCart((prev) => {
      const existing = prev.find(
        (l) => l.produit_id === prod.id && l.mode_unite === effMode
      );
      const nextQty = existing
        ? Number((existing.quantite + qtyToAdd).toFixed(4))
        : qtyToAdd;
      const nextPieces =
        effMode === 'colis' ? Number((nextQty * fc).toFixed(4)) : nextQty;
      const resolved = resolvePriceDetails(prod, clientId, nextPieces);
      if (existing) {
        return prev.map((l) =>
          l.produit_id === prod.id && l.mode_unite === effMode
            ? {
                ...l,
                quantite: nextQty,
                prix_unitaire: resolved.prix,
                niveau_prix: resolved.niveau,
                source_prix: resolved.source,
              }
            : l
        );
      }
      return [
        ...prev,
        {
          produit_id: prod.id,
          code: prod.code,
          barcode: prod.barcode,
          marque: prod.marque,
          fournisseur: prod.fournisseur,
          designation: prod.designation,
          unite: prod.unite || 'Pcs',
          facteur_conversion: fc,
          mode_unite: effMode,
          stock_actuel: getStockDepot(prod),
          stock_min: Number(prod.stock_min || 0),
          quantite: qtyToAdd,
          prix_unitaire: resolved.prix,
          remise: 0,
          niveau_prix: resolved.niveau,
          source_prix: resolved.source,
          tva: Number(prod.tva || 0),
        },
      ];
    });
    showQuickFlash(
      `+ ${qtyToAdd} ${effMode === 'colis' ? prod.unite || 'Carton' : 'pc(s)'} × ${prod.designation}`
    );
    scannerRef.current?.focus();
  };

  const updateCartQty = (
    produitId: number,
    modeUnite: 'piece' | 'colis',
    nextQty: number
  ) => {
    if (nextQty <= 0) {
      setCart((prev) =>
        prev.filter(
          (l) => !(l.produit_id === produitId && l.mode_unite === modeUnite)
        )
      );
      return;
    }
    const cleanQty = Number(nextQty.toFixed(4));
    const prod = produits.find((p) => p.id === produitId);
    setCart((prev) =>
      prev.map((l) => {
        if (!(l.produit_id === produitId && l.mode_unite === modeUnite)) {
          return l;
        }
        if (!prod) return { ...l, quantite: cleanQty };
        const qtePieces = getLinePieces({
          quantite: cleanQty,
          facteur_conversion: l.facteur_conversion,
          mode_unite: modeUnite,
        });
        const resolved = resolvePriceDetails(prod, clientId, qtePieces);
        return {
          ...l,
          quantite: cleanQty,
          prix_unitaire: resolved.prix,
          niveau_prix: resolved.niveau,
          source_prix: resolved.source,
        };
      })
    );
  };

  const updateCartMode = (
    produitId: number,
    currentMode: 'piece' | 'colis',
    nextMode: 'piece' | 'colis'
  ) => {
    if (currentMode === nextMode) return;
    const prod = produits.find((p) => p.id === produitId);
    setCart((prev) => {
      const target = prev.find(
        (l) => l.produit_id === produitId && l.mode_unite === currentMode
      );
      if (!target) return prev;
      const fc = Math.max(1, Number(target.facteur_conversion || 1));
      const effNextMode: 'piece' | 'colis' =
        nextMode === 'colis' && fc > 1 ? 'colis' : 'piece';
      if (effNextMode === currentMode) return prev;

      const collision = prev.find(
        (l) => l.produit_id === produitId && l.mode_unite === effNextMode
      );
      if (collision) {
        const mergedQty = Number((collision.quantite + target.quantite).toFixed(4));
        const qtePieces = getLinePieces({
          quantite: mergedQty,
          facteur_conversion: fc,
          mode_unite: effNextMode,
        });
        const resolved = prod
          ? resolvePriceDetails(prod, clientId, qtePieces)
          : null;
        return prev
          .filter(
            (l) => !(l.produit_id === produitId && l.mode_unite === currentMode)
          )
          .map((l) =>
            l.produit_id === produitId && l.mode_unite === effNextMode
              ? {
                  ...l,
                  quantite: mergedQty,
                  prix_unitaire: resolved ? resolved.prix : l.prix_unitaire,
                  niveau_prix: resolved ? resolved.niveau : l.niveau_prix,
                  source_prix: resolved ? resolved.source : l.source_prix,
                }
              : l
          );
      }

      const qtePieces = getLinePieces({
        quantite: target.quantite,
        facteur_conversion: fc,
        mode_unite: effNextMode,
      });
      const resolved = prod
        ? resolvePriceDetails(prod, clientId, qtePieces)
        : null;
      return prev.map((l) =>
        l.produit_id === produitId && l.mode_unite === currentMode
          ? {
              ...l,
              mode_unite: effNextMode,
              prix_unitaire: resolved ? resolved.prix : l.prix_unitaire,
              niveau_prix: resolved ? resolved.niveau : l.niveau_prix,
              source_prix: resolved ? resolved.source : l.source_prix,
            }
          : l
      );
    });
  };

  const updateCartPrice = (
    produitId: number,
    modeUnite: 'piece' | 'colis',
    nextPu: number
  ) => {
    setCart((prev) =>
      prev.map((l) =>
        l.produit_id === produitId && l.mode_unite === modeUnite
          ? { ...l, prix_unitaire: Math.max(0, nextPu), source_prix: 'Prix manuel' }
          : l
      )
    );
  };

  const brutHT = useMemo(
    () =>
      cart.reduce((acc, l) => {
        const qtePieces = getLinePieces(l);
        return (
          acc +
          Math.max(
            0,
            Number((qtePieces * l.prix_unitaire - l.remise).toFixed(2))
          )
        );
      }, 0),
    [cart]
  );

  const brutTVA = useMemo(
    () =>
      cart.reduce((acc, l) => {
        const qtePieces = getLinePieces(l);
        const ht = Math.max(
          0,
          Number((qtePieces * l.prix_unitaire - l.remise).toFixed(2))
        );
        return acc + Number(((ht * Number(l.tva || 0)) / 100).toFixed(2));
      }, 0),
    [cart]
  );

  const remiseNum = Math.max(0, Number(remiseVal || 0));
  const remiseMontant = useMemo(() => {
    if (remiseType === 'pourcentage') {
      return Number(((brutHT * Math.min(100, remiseNum)) / 100).toFixed(2));
    }
    if (remiseType === 'montant') {
      return Number(Math.min(brutHT, remiseNum).toFixed(2));
    }
    return 0;
  }, [brutHT, remiseType, remiseNum]);

  const netHT = useMemo(
    () => Math.max(0, Number((brutHT - remiseMontant).toFixed(2))),
    [brutHT, remiseMontant]
  );
  const totalTVA = useMemo(() => {
    const ratio = brutHT > 0 ? netHT / brutHT : 1;
    return Number((brutTVA * ratio).toFixed(2));
  }, [brutHT, netHT, brutTVA]);

  const totalTTC = useMemo(
    () => Math.max(0, Number((netHT + totalTVA).toFixed(2))),
    [netHT, totalTVA]
  );

  useEffect(() => {
    if (!montantRecuTouched) {
      const today = new Date().toISOString().slice(0, 10);
      const baremeDisponible = baremesDroitTimbre.some(
        (bareme) => bareme.actif !== 0 && bareme.date_effet <= today
      );
      const timbre = modeReglement === 'Espèces' && baremeDisponible
        ? calculerDroitTimbrePaiement(totalTTC, modeReglement, today, baremesDroitTimbre)
        : 0;
      setMontantRecuStr(totalTTC > 0 ? String(totalTTC + timbre) : '0');
    }
  }, [totalTTC, montantRecuTouched, modeReglement, baremesDroitTimbre]);

  const montantRecu = Math.max(0, Number(montantRecuStr || 0));
  const datePaiement = new Date().toISOString().slice(0, 10);
  const baremeDroitTimbreDisponible = baremesDroitTimbre.some(
    (bareme) => bareme.actif !== 0 && bareme.date_effet <= datePaiement
  );
  let montantVerseCalcule = Math.min(totalTTC, montantRecu);
  let droitTimbreCalcule = 0;
  if (modeReglement === 'Espèces' && baremeDroitTimbreDisponible) {
    for (let iteration = 0; iteration < 4; iteration += 1) {
      droitTimbreCalcule = calculerDroitTimbrePaiement(
        montantVerseCalcule,
        modeReglement,
        datePaiement,
        baremesDroitTimbre
      );
      const ajustement = Number(Math.min(totalTTC, Math.max(0, montantRecu - droitTimbreCalcule)).toFixed(2));
      if (Math.abs(ajustement - montantVerseCalcule) < 0.005) break;
      montantVerseCalcule = ajustement;
    }
  }
  const montantVerse = Number(montantVerseCalcule.toFixed(2));
  const droitTimbre = modeReglement === 'Espèces' && baremeDroitTimbreDisponible
    ? calculerDroitTimbrePaiement(montantVerse, modeReglement, datePaiement, baremesDroitTimbre)
    : 0;
  const renduMonnaie = Math.max(0, Number((montantRecu - montantVerse - droitTimbre).toFixed(2)));
  const restePayer = Math.max(0, Number((totalTTC - montantVerse).toFixed(2)));

  const creditAlert = useMemo(() => {
    if (!selectedClient || selectedClient.code === 'CLT-COMPTOIR') return null;
    const plafond = Math.max(0, Number(selectedClient.plafond_credit || 0));
    if (plafond <= 0 || restePayer <= 0) return null;
    const soldeActuel = Number(selectedClient.solde || 0);
    const soldeProjete = Number((soldeActuel + restePayer).toFixed(2));
    if (soldeProjete <= plafond) return null;
    return {
      plafond,
      soldeActuel,
      soldeProjete,
      depassement: Number((soldeProjete - plafond).toFixed(2)),
      bloquant: Number(selectedClient.bloquer_si_depasse || 0) === 1,
    };
  }, [selectedClient, restePayer]);

  // Distinct filter options derived from catalog
  const marques = useMemo(
    () =>
      Array.from(
        new Set(produits.map((p) => String(p.marque || '').trim()).filter(Boolean))
      ).sort((a, b) => a.localeCompare(b, 'fr')),
    [produits]
  );

  const fournisseurs = useMemo(
    () =>
      Array.from(
        new Set(
          produits.map((p) => String(p.fournisseur || '').trim()).filter(Boolean)
        )
      ).sort((a, b) => a.localeCompare(b, 'fr')),
    [produits]
  );

  const unites = useMemo(
    () =>
      Array.from(
        new Set(produits.map((p) => String(p.unite || '').trim()).filter(Boolean))
      ).sort((a, b) => a.localeCompare(b, 'fr')),
    [produits]
  );

  const tvaRates = useMemo(
    () =>
      Array.from(new Set(produits.map((p) => Number(p.tva ?? 0)))).sort(
        (a, b) => a - b
      ),
    [produits]
  );

  const specialProdIds = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    return new Set(
      prixSpeciaux
        .filter(
          (x) =>
            x.client_id === clientId &&
            x.actif !== 0 &&
            (!x.date_debut || x.date_debut <= today) &&
            (!x.date_fin || x.date_fin >= today)
        )
        .map((x) => x.produit_id)
    );
  }, [prixSpeciaux, clientId]);

  const cartIds = useMemo(() => new Set(cart.map((l) => l.produit_id)), [cart]);

  const activeFilterCount = useMemo(() => {
    let n = 0;
    if (stockFilter !== 'tous') n++;
    if (marqueFilter !== 'Toutes') n++;
    if (fournisseurFilter !== 'Tous') n++;
    if (uniteFilter !== 'Toutes') n++;
    if (tvaFilter !== 'Toutes') n++;
    if (prixMinStr.trim() !== '') n++;
    if (prixMaxStr.trim() !== '') n++;
    if (onlyWithPaliers) n++;
    if (onlyInCart) n++;
    if (sortBy !== 'pertinence') n++;
    return n;
  }, [
    stockFilter,
    marqueFilter,
    fournisseurFilter,
    uniteFilter,
    tvaFilter,
    prixMinStr,
    prixMaxStr,
    onlyWithPaliers,
    onlyInCart,
    sortBy,
  ]);

  const resetFilters = () => {
    setScanQuery('');
    setStockFilter('tous');
    setMarqueFilter('Toutes');
    setFournisseurFilter('Tous');
    setUniteFilter('Toutes');
    setTvaFilter('Toutes');
    setPrixMinStr('');
    setPrixMaxStr('');
    setOnlyWithPaliers(false);
    setOnlyInCart(false);
    setSortBy('pertinence');
    scannerRef.current?.focus();
  };

  const filteredProducts = useMemo(() => {
    const q = scanQuery.trim().toLowerCase();
    const minP = prixMinStr.trim() !== '' ? Number(prixMinStr) : null;
    const maxP = prixMaxStr.trim() !== '' ? Number(prixMaxStr) : null;

    return produits
      .filter((p) => {
        const stockVal = getStockDepot(p);
        const stockMin = Number(p.stock_min || 0);

        if (stockFilter === 'dispo' && stockVal <= 0) return false;
        if (stockFilter === 'confort' && stockVal <= stockMin) return false;
        if (stockFilter === 'alerte' && (stockVal <= 0 || stockVal > stockMin)) {
          return false;
        }
        if (stockFilter === 'rupture' && stockVal > 0) return false;

        if (marqueFilter === '__none__' && String(p.marque || '').trim() !== '') {
          return false;
        }
        if (
          marqueFilter !== 'Toutes' &&
          marqueFilter !== '__none__' &&
          String(p.marque || '').trim() !== marqueFilter
        ) {
          return false;
        }

        if (
          fournisseurFilter === '__none__' &&
          String(p.fournisseur || '').trim() !== ''
        ) {
          return false;
        }
        if (
          fournisseurFilter !== 'Tous' &&
          fournisseurFilter !== '__none__' &&
          String(p.fournisseur || '').trim() !== fournisseurFilter
        ) {
          return false;
        }

        if (
          uniteFilter !== 'Toutes' &&
          String(p.unite || '').trim() !== uniteFilter
        ) {
          return false;
        }

        if (
          tvaFilter !== 'Toutes' &&
          Number(p.tva ?? 0) !== Number(tvaFilter)
        ) {
          return false;
        }

        if (onlyInCart && !cartIds.has(p.id)) return false;

        if (onlyWithPaliers) {
          const hasPaliers = Array.isArray(p.paliers) && p.paliers.length > 0;
          const hasSpecial = specialProdIds.has(p.id);
          if (!hasPaliers && !hasSpecial) return false;
        }

        const pu = resolvePriceForClient(p, clientId);
        if (minP !== null && !Number.isNaN(minP) && pu < minP) return false;
        if (maxP !== null && !Number.isNaN(maxP) && pu > maxP) return false;

        if (!q) return true;
        return (
          (p.barcode && String(p.barcode).toLowerCase().includes(q)) ||
          (p.code && String(p.code).toLowerCase().includes(q)) ||
          (p.designation && String(p.designation).toLowerCase().includes(q)) ||
          (p.marque && String(p.marque).toLowerCase().includes(q)) ||
          (p.fournisseur && String(p.fournisseur).toLowerCase().includes(q)) ||
          (p.unite && String(p.unite).toLowerCase().includes(q))
        );
      })
      .sort((a, b) => {
        if (sortBy === 'pertinence' && q) {
          const aExact =
            String(a.barcode || '').toLowerCase() === q ||
            String(a.code || '').toLowerCase() === q;
          const bExact =
            String(b.barcode || '').toLowerCase() === q ||
            String(b.code || '').toLowerCase() === q;
          if (aExact && !bExact) return -1;
          if (!aExact && bExact) return 1;
        }
        if (sortBy === 'nom_desc') {
          return String(b.designation || '').localeCompare(
            String(a.designation || ''),
            'fr'
          );
        }
        if (sortBy === 'prix_asc') {
          return (
            resolvePriceForClient(a, clientId) -
            resolvePriceForClient(b, clientId)
          );
        }
        if (sortBy === 'prix_desc') {
          return (
            resolvePriceForClient(b, clientId) -
            resolvePriceForClient(a, clientId)
          );
        }
        if (sortBy === 'stock_desc') {
          return getStockDepot(b) - getStockDepot(a);
        }
        if (sortBy === 'stock_asc') {
          return getStockDepot(a) - getStockDepot(b);
        }
        return String(a.designation || '').localeCompare(
          String(b.designation || ''),
          'fr'
        );
      });
  }, [
    produits,
    depotId,
    scanQuery,
    stockFilter,
    marqueFilter,
    fournisseurFilter,
    uniteFilter,
    tvaFilter,
    prixMinStr,
    prixMaxStr,
    onlyWithPaliers,
    onlyInCart,
    sortBy,
    clientId,
    cartIds,
    specialProdIds,
  ]);

  const handleScannerKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const q = scanQuery.trim().toLowerCase();
    if (!q) return;

    const exact = produits.find(
      (p) =>
        (p.barcode && String(p.barcode).trim().toLowerCase() === q) ||
        (p.code && String(p.code).trim().toLowerCase() === q)
    );
    const match = exact || filteredProducts[0];
    if (!match) {
      setError(`Aucun produit trouvé pour « ${scanQuery.trim()} ».`);
      return;
    }
    setError(null);
    addProductToCart(match, 1);
    setScanQuery('');
  };

  const resetCart = () => {
    setCart([]);
    setRemiseType('aucune');
    setRemiseVal('0');
    setMontantRecuTouched(false);
    setMontantRecuStr('0');
    setForcerPlafond(false);
    setError(null);
    scannerRef.current?.focus();
  };

  const handleCheckout = async () => {
    if (isReadOnly) {
      setError('Mode lecture seule : encaissement interdit.');
      return;
    }
    if (cart.length === 0) {
      setError('Ajoutez au moins un article au panier avant de valider.');
      return;
    }
    if (creditAlert?.bloquant && !(userRole === 'admin' && forcerPlafond)) {
      setError(
        `Plafond de crédit dépassé (${fmtDA(creditAlert.soldeProjete)} > ${fmtDA(
          creditAlert.plafond
        )}). Encaissez davantage ou utilisez un client autorisé.`
      );
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await apiFetch<any>('/api/bureau/bons-vente', {
        method: 'POST',
        token,
        body: JSON.stringify({
          client_id: clientId,
          date_bon: new Date().toISOString().slice(0, 10),
          montant_verse: montantVerse,
          montant_recu: montantRecu,
          mode_reglement: modeReglement,
          remise_type: remiseType,
          remise_valeur: remiseNum,
          observations: observations || 'Vente comptoir POS',
          forcer_plafond: forcerPlafond,
          pos_comptoir: true,
          depot_id: depotId || undefined,
          caisse_id: caisseId || undefined,
          lignes: cart.map((l) => ({
            produit_id: l.produit_id,
            quantite: getLinePieces(l),
            prix_unitaire: l.prix_unitaire,
            remise: l.remise,
            niveau_prix: l.niveau_prix,
          })),
        }),
      });

      const enrichedBon = {
        ...res,
        client_nom: selectedClient?.nom || 'Client Comptoir',
      };
      setFlashMsg(
        `Vente ${res.numero} validée (${fmtDA(res.total_ttc)}${
          renduMonnaie > 0 ? ` · Rendu ${fmtDA(renduMonnaie)}` : ''
        }).${res.credit_warning ? ` ⚠️ ${res.credit_warning}` : ''}`
      );
      if (autoPrintTicket) {
        setTicketBon(enrichedBon);
      }
      resetCart();
      await loadPosData();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'Erreur lors de la validation POS'
      );
    } finally {
      setSubmitting(false);
    }
  };

  useEffect(() => {
    const onGlobalKey = (e: KeyboardEvent) => {
      if (detailProd) {
        if (e.key === 'Escape') {
          setDetailProd(null);
        }
        return;
      }
      if (ticketBon) return;
      if (e.key === 'F2') {
        e.preventDefault();
        scannerRef.current?.focus();
        scannerRef.current?.select();
      } else if (e.key === 'F4') {
        e.preventDefault();
        recuRef.current?.focus();
        recuRef.current?.select();
      } else if (e.key === 'F9' || (e.ctrlKey && e.key === 'Enter')) {
        e.preventDefault();
        handleCheckout();
      } else if (e.key === 'F11') {
        e.preventDefault();
        toggleBrowserFullscreen();
      }
    };
    window.addEventListener('keydown', onGlobalKey);
    return () => window.removeEventListener('keydown', onGlobalKey);
  });

  const orderedClients = useMemo(() => {
    return [...clients].sort((a, b) => {
      if (a.code === 'CLT-COMPTOIR') return -1;
      if (b.code === 'CLT-COMPTOIR') return 1;
      return String(a.nom || '').localeCompare(String(b.nom || ''), 'fr');
    });
  }, [clients]);

  const totalUnitesCart = Number(
    cart.reduce((acc, l) => acc + getLinePieces(l), 0).toFixed(2)
  );
  const activeClientTier =
    NIVEAU_LABELS[selectedClient?.niveau_prix || 'detail'] || 'Détail';

  const openProductDetail = (prod: any, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setDetailProd(prod);
    setDetailQtyStr('1');
    const fc = Math.max(1, Number(prod?.facteur_conversion || 1));
    setDetailModeUnite(scanUnitMode === 'colis' && fc > 1 ? 'colis' : 'piece');
  };

  const content = (
    <>
        {/* TOPBAR PLEIN ÉCRAN */}
        <div className={isFullWindow ? 'pos-topbar' : 'page-header'}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div>
            <h2
              className="page-title"
              style={{ fontSize: isFullWindow ? 17 : 20, margin: 0 }}
            >
              <Monitor size={20} strokeWidth={1.9} /> {" "}{translateStatic("Vente au Comptoir (Caisse POS Plein Écran)")}</h2>
            <p className="page-subtitle" style={{ marginTop: 2 }}>
              <strong>{translateStatic("F2")}</strong> {" "}{translateStatic("Recherche ·")}{" "}<strong>{translateStatic("Entrée")}</strong> {" "}{translateStatic("Ajouter 1er résultat ·")}{" "}<strong>{translateStatic("F4")}</strong> {" "}{translateStatic("Montant reçu ·")}{" "}<strong>{translateStatic("F9")}</strong>{' '}
              {translateStatic("Valider ·")}{" "}<strong>{translateStatic("F11")}</strong> {" "}{translateStatic("Plein écran")}</p>
          </div>
          <span className="badge badge-blue">
            {translateStatic("Tarif client :")}{" "}{activeClientTier}
          </span>
          <span className="badge badge-green">
            {filteredProducts.length} / {produits.length} {" "}{translateStatic("produits")}</span>
          {(() => {
            const activeCaisse = caisses.find((c) => c.id === caisseId);
            if (!activeCaisse) return null;
            return (
              <button
                type="button"
                className={`badge ${activeCaisse.session_ouverte ? 'badge-green' : 'badge-orange'}`}
                style={{ border: 'none', cursor: 'pointer' }}
                onClick={() => onNavigate('caisses')}
                title={translateStatic("Gérer les sessions et la trésorerie des caisses")}
              >
                {activeCaisse.session_ouverte ? (
                  <span className="icon-inline">
                    <LockOpen size={12} strokeWidth={1.9} /> {activeCaisse.nom} {" "}{translateStatic("(Session ouverte)")}</span>
                ) : (
                  <span className="icon-inline">
                    <Lock size={12} strokeWidth={1.9} /> {activeCaisse.nom} {" "}{translateStatic("(Hors session)")}</span>
                )}
              </button>
            );
          })()}
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <button
            type="button"
            className="btn btn-muted"
            onClick={() => setShowRecentBons((v) => !v)}
          >
            <Receipt size={15} strokeWidth={1.8} /> {" "}{translateStatic("Tickets récents (")}{recentBons.length})
          </button>
          <button
            type="button"
            className="btn btn-muted"
            onClick={() => onNavigate('bons_vente')}
          >
            <Tag size={15} strokeWidth={1.8} /> {" "}{translateStatic("Historique Bons")}</button>
          <button
            type="button"
            className="btn btn-muted"
            onClick={loadPosData}
          >
            <RefreshCw size={15} strokeWidth={1.8} /> {" "}{translateStatic("Actualiser")}</button>
          <button
            type="button"
            className="btn btn-muted"
            onClick={() => setIsFullWindow((v) => !v)}
            title={translateStatic("Basculer entre fenêtre plein écran et vue intégrée avec menu")}
          >
            {isFullWindow ? (
              <>
                <Minimize2 size={15} strokeWidth={1.8} /> {" "}{translateStatic("Vue avec menu")}</>
            ) : (
              <>
                <Maximize2 size={15} strokeWidth={1.8} /> {" "}{translateStatic("Pleine fenêtre")}</>
            )}
          </button>
          <button
            type="button"
            className="btn"
            onClick={toggleBrowserFullscreen}
            title={translateStatic("Plein écran navigateur (F11)")}
          >
            {isBrowserFullscreen ? '🗗 Quitter plein écran' : '⛶ Plein écran'}
          </button>
          <button
            type="button"
            className="btn btn-red"
            onClick={exitPosToBureau}
          >
            {translateStatic("← Quitter Caisse")}</button>
        </div>
      </div>

      {(error || flashMsg) && (
        <div style={{ padding: isFullWindow ? '8px 16px 0' : '0' }}>
          {error && (
            <div className="alert-box alert-error" style={{ marginBottom: 6 }}>
              {error}
            </div>
          )}
          {flashMsg && (
            <div
              className="alert-box alert-success"
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 6,
              }}
            >
              <span>{flashMsg}</span>
              <button
                type="button"
                className="btn btn-muted"
                style={{ padding: '2px 8px', fontSize: 11 }}
                onClick={() => setFlashMsg(null)}
              >
                ✕
              </button>
            </div>
          )}
        </div>
      )}

      {showRecentBons && recentBons.length > 0 && (
        <div
          style={{
            padding: isFullWindow ? '8px 16px 0' : '0 0 10px',
          }}
        >
          <div className="card" style={{ padding: '10px 14px' }}>
            <div
              style={{
                fontWeight: 700,
                fontSize: 12,
                marginBottom: 6,
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <span>{translateStatic("🧾 Derniers tickets / ventes comptoir")}</span>
              <button
                type="button"
                className="btn btn-muted"
                style={{ padding: '2px 8px', fontSize: 11 }}
                onClick={() => setShowRecentBons(false)}
              >
                {translateStatic("Fermer")}</button>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {recentBons.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  className="btn btn-muted"
                  style={{ fontSize: 11, padding: '5px 9px' }}
                  onClick={() => setTicketBon(b)}
                  title={translateStatic("Réimprimer le ticket 80 mm")}
                >
                  🧾 {b.numero} · {b.client_nom} · <strong>{fmtDA(b.total)}</strong>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {loading ? (
        <div className="card" style={{ color: 'var(--muted)', margin: 16 }}>
          {translateStatic("Chargement du catalogue caisse...")}</div>
      ) : (
        <div className="pos-layout">
          {/* COLONNE GAUCHE : SCANNER, FILTRES AVANCÉS & CATALOGUE DÉTAILLÉ */}
          <div className="pos-left-col">
            <div className="card" style={{ padding: '12px 14px', flexShrink: 0 }}>
              {/* Barre principale de recherche + actions vue/filtres */}
              <div
                style={{
                  display: 'flex',
                  gap: 8,
                  flexWrap: 'wrap',
                  alignItems: 'center',
                }}
              >
                <div style={{ flex: 2, minWidth: 250, display: 'flex', gap: 6 }}>
                  <input
                    ref={scannerRef}
                    className="input"
                    style={{
                      width: '100%',
                      fontSize: 14,
                      padding: '9px 12px',
                      borderColor: 'var(--accent)',
                    }}
                    placeholder={translateStatic("🔫 Scanner code-barres ou rechercher (désignation, code, marque, fournisseur, unité)...")}
                    value={scanQuery}
                    onChange={(e) => setScanQuery(e.target.value)}
                    onKeyDown={handleScannerKeyDown}
                  />
                  {scanQuery && (
                    <button
                      type="button"
                      className="btn btn-muted"
                      onClick={() => {
                        setScanQuery('');
                        scannerRef.current?.focus();
                      }}
                      title={translateStatic("Effacer la recherche")}
                    >
                      ✕
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  className={`btn ${showAdvancedFilters ? '' : 'btn-muted'}`}
                  onClick={() => setShowAdvancedFilters((v) => !v)}
                >
                  <SlidersHorizontal size={14} strokeWidth={1.8} /> {" "}{translateStatic("Filtres")}{' '}
                  {activeFilterCount > 0 ? `(${activeFilterCount})` : ''}
                </button>

                <div style={{ display: 'flex', gap: 4 }}>
                  <button
                    type="button"
                    className={`btn ${scanUnitMode === 'piece' ? '' : 'btn-muted'}`}
                    onClick={() => setScanUnitMode('piece')}
                    title={translateStatic("Ajout au clic / scan en Pièces (pcs)")}
                  >
                    {translateStatic("Pièce")}</button>
                  <button
                    type="button"
                    className={`btn ${scanUnitMode === 'colis' ? '' : 'btn-muted'}`}
                    onClick={() => setScanUnitMode('colis')}
                    title={translateStatic("Ajout au clic / scan en Carton / Colis (si colisage > 1)")}
                  >
                    <Package size={14} strokeWidth={1.8} /> {" "}{translateStatic("Carton")}</button>
                </div>

                <div style={{ display: 'flex', gap: 4 }}>
                  <button
                    type="button"
                    className={`btn ${viewMode === 'cards' ? '' : 'btn-muted'}`}
                    onClick={() => setViewMode('cards')}
                    title={translateStatic("Vue cartes détaillées")}
                  >
                    <LayoutGrid size={14} strokeWidth={1.8} /> {" "}{translateStatic("Cartes")}</button>
                  <button
                    type="button"
                    className={`btn ${viewMode === 'table' ? '' : 'btn-muted'}`}
                    onClick={() => setViewMode('table')}
                    title={translateStatic("Vue tableau détaillé")}
                  >
                    <List size={14} strokeWidth={1.8} /> {" "}{translateStatic("Liste")}</button>
                </div>

                {(activeFilterCount > 0 || scanQuery) && (
                  <button
                    type="button"
                    className="btn btn-orange"
                    onClick={resetFilters}
                  >
                    {translateStatic("↺ Réinitialiser")}</button>
                )}
              </div>

              {/* Panneau des filtres avancés */}
              {showAdvancedFilters && (
                <div className="pos-filter-grid">
                  <div className="form-field">
                    <label>{translateStatic("État du stock")}</label>
                    <select
                      className="select"
                      value={stockFilter}
                      onChange={(e) =>
                        setStockFilter(e.target.value as StockFilterMode)
                      }
                    >
                      <option value="tous">{translateStatic("Tous (")}{produits.length})</option>
                      <option value="dispo">{translateStatic("Disponibles (> 0)")}</option>
                      <option value="confort">{translateStatic("Stock confortable (> min)")}</option>
                      <option value="alerte">{translateStatic("Stock faible (≤ min)")}</option>
                      <option value="rupture">{translateStatic("En rupture (= 0)")}</option>
                    </select>
                  </div>

                  <div className="form-field">
                    <label>{translateStatic("Marque")}</label>
                    <select
                      className="select"
                      value={marqueFilter}
                      onChange={(e) => setMarqueFilter(e.target.value)}
                    >
                      <option value="Toutes">{translateStatic("Toutes marques")}</option>
                      <option value="__none__">{translateStatic("(Sans marque)")}</option>
                      {marques.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="form-field">
                    <label>{translateStatic("Fournisseur")}</label>
                    <select
                      className="select"
                      value={fournisseurFilter}
                      onChange={(e) => setFournisseurFilter(e.target.value)}
                    >
                      <option value="Tous">{translateStatic("Tous fournisseurs")}</option>
                      <option value="__none__">{translateStatic("(Non renseigné)")}</option>
                      {fournisseurs.map((f) => (
                        <option key={f} value={f}>
                          {f}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="form-field">
                    <label>{translateStatic("Unité / Conditionnement")}</label>
                    <select
                      className="select"
                      value={uniteFilter}
                      onChange={(e) => setUniteFilter(e.target.value)}
                    >
                      <option value="Toutes">{translateStatic("Toutes unités")}</option>
                      {unites.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="form-field">
                    <label>{translateStatic("TVA")}</label>
                    <select
                      className="select"
                      value={tvaFilter}
                      onChange={(e) => setTvaFilter(e.target.value)}
                    >
                      <option value="Toutes">{translateStatic("Toutes TVA")}</option>
                      {tvaRates.map((r) => (
                        <option key={r} value={String(r)}>
                          {translateStatic("TVA")}{" "}{r}%
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="form-field">
                    <label>{translateStatic("Prix client min (DA)")}</label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      className="input"
                      placeholder={translateStatic("Ex: 100")}
                      value={prixMinStr}
                      onChange={(e) => setPrixMinStr(e.target.value)}
                    />
                  </div>

                  <div className="form-field">
                    <label>{translateStatic("Prix client max (DA)")}</label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      className="input"
                      placeholder={translateStatic("Ex: 5000")}
                      value={prixMaxStr}
                      onChange={(e) => setPrixMaxStr(e.target.value)}
                    />
                  </div>

                  <div className="form-field">
                    <label>{translateStatic("Trier par")}</label>
                    <select
                      className="select"
                      value={sortBy}
                      onChange={(e) => setSortBy(e.target.value as SortMode)}
                    >
                      <option value="pertinence">{translateStatic("Pertinence / A → Z")}</option>
                      <option value="nom_desc">{translateStatic("Désignation Z → A")}</option>
                      <option value="prix_asc">{translateStatic("Prix croissant ↑")}</option>
                      <option value="prix_desc">{translateStatic("Prix décroissant ↓")}</option>
                      <option value="stock_desc">{translateStatic("Stock décroissant ↓")}</option>
                      <option value="stock_asc">{translateStatic("Stock croissant ↑")}</option>
                    </select>
                  </div>

                  <div
                    style={{
                      gridColumn: '1 / -1',
                      display: 'flex',
                      gap: 16,
                      flexWrap: 'wrap',
                      alignItems: 'center',
                      paddingTop: 2,
                    }}
                  >
                    <label
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        fontSize: 12,
                        cursor: 'pointer',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={onlyWithPaliers}
                        onChange={(e) => setOnlyWithPaliers(e.target.checked)}
                      />
                      {translateStatic("Avec paliers quantité / prix spécial client")}</label>
                    <label
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        fontSize: 12,
                        cursor: 'pointer',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={onlyInCart}
                        onChange={(e) => setOnlyInCart(e.target.checked)}
                      />
                      {translateStatic("Déjà dans le panier (")}{cart.length})
                    </label>
                  </div>
                </div>
              )}

              {scanQuery.trim() && filteredProducts.length > 0 && (
                <div
                  style={{
                    marginTop: 8,
                    fontSize: 12,
                    color: 'var(--muted)',
                  }}
                >
                  {translateStatic("Appuyez sur")}{" "}<strong>{translateStatic("Entrée")}</strong> {" "}{translateStatic("pour ajouter :")}{' '}
                  <strong style={{ color: 'var(--text)' }}>
                    {filteredProducts[0].designation}
                  </strong>{' '}
                  ({fmtDA(resolvePriceForClient(filteredProducts[0], clientId))})
                </div>
              )}
            </div>

            {/* ZONE CATALOGUE SCROLLABLE */}
            <div className="pos-catalog-scroll">
              {filteredProducts.length === 0 ? (
                <div className="card" style={{ color: 'var(--muted)' }}>
                  {translateStatic("Aucun produit ne correspond aux filtres actifs.")}{' '}
                  <button
                    type="button"
                    className="btn btn-muted"
                    style={{ marginLeft: 8 }}
                    onClick={resetFilters}
                  >
                    {translateStatic("Réinitialiser les filtres")}</button>
                </div>
              ) : viewMode === 'cards' ? (
                <div className="pos-catalog-grid">
                  {filteredProducts.map((p) => {
                    const priceInfo = resolvePriceDetails(p, clientId, 1);
                    const stockVal = getStockDepot(p);
                    const stockMin = Number(p.stock_min || 0);
                    const conv = Math.max(1, Number(p.facteur_conversion || 1));
                    const inCart = cart.find((l) => l.produit_id === p.id);
                    const paliersCount = Array.isArray(p.paliers)
                      ? p.paliers.length
                      : 0;
                    const isSpecial = specialProdIds.has(p.id);

                    return (
                      <div
                        key={p.id}
                        role="button"
                        tabIndex={0}
                        className={`pos-prod-card ${inCart ? 'in-cart' : ''} ${
                          stockVal <= 0 ? 'out-of-stock' : ''
                        }`}
                        onClick={() => addProductToCart(p, 1)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            addProductToCart(p, 1);
                          }
                        }}
                      >
                        {/* Ligne 1 : Code + Code-barres + Stock */}
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'flex-start',
                            gap: 6,
                            width: '100%',
                          }}
                        >
                          <div style={{ minWidth: 0 }}>
                            <div
                              style={{
                                fontSize: 10,
                                color: 'var(--accent)',
                                fontFamily: 'monospace',
                                fontWeight: 700,
                              }}
                            >
                              {p.code}
                            </div>
                            {p.barcode && p.barcode !== p.code && (
                              <div
                                style={{
                                  fontSize: 10,
                                  color: 'var(--muted)',
                                  fontFamily: 'monospace',
                                }}
                              >
                                {translateStatic("CB:")}{" "}{p.barcode}
                              </div>
                            )}
                          </div>
                          <div style={{ textAlign: 'right', flexShrink: 0 }}>
                            <span
                              className={`badge ${
                                stockVal <= 0
                                  ? 'badge-red'
                                  : stockVal <= stockMin
                                  ? 'badge-orange'
                                  : 'badge-green'
                              }`}
                              style={{ fontSize: 10, padding: '2px 6px' }}
                            >
                              {stockVal} {" "}{translateStatic("pcs")}</span>
                            <div
                              style={{
                                fontSize: 9,
                                color: 'var(--muted)',
                                marginTop: 2,
                              }}
                            >
                              {translateStatic("Min:")}{" "}{stockMin}
                              {conv > 1
                                ? ` · ${(stockVal / conv).toFixed(1)} col.`
                                : ''}
                            </div>
                          </div>
                        </div>

                        {/* Désignation */}
                        <div className="pos-prod-title">{p.designation}</div>

                        {/* Détails : Marque, Fournisseur, Conversion, TVA, Paliers */}
                        <div className="pos-prod-meta">
                          {p.marque && (
                            <span className="pos-prod-chip">🏷️ {p.marque}</span>
                          )}
                          {p.fournisseur && (
                            <span className="pos-prod-chip">
                              🏭 {p.fournisseur}
                            </span>
                          )}
                          <span className="pos-prod-chip">
                            {translateStatic("TVA")}{" "}{Number(p.tva ?? 0)}%
                          </span>
                          {conv > 1 && (
                            <span className="pos-prod-chip">
                              📦 1 {p.unite} = {conv} {" "}{translateStatic("pcs")}</span>
                          )}
                          {paliersCount > 0 && (
                            <span className="badge badge-blue" style={{ fontSize: 9 }}>
                              📊 {paliersCount} {" "}{translateStatic("palier")}{paliersCount > 1 ? 's' : ''}
                            </span>
                          )}
                          {isSpecial && (
                            <span className="badge badge-orange" style={{ fontSize: 9 }}>
                              {translateStatic("★ Prix spécial")}</span>
                          )}
                        </div>

                        {/* Grille des 3 tarifs */}
                        <div className="pos-prod-tiers">
                          <div>
                            <div style={{ color: 'var(--muted)', fontSize: 9 }}>
                              {translateStatic("Détail")}</div>
                            <div
                              style={{
                                fontWeight:
                                  priceInfo.niveau === 'detail' ? 800 : 600,
                                color:
                                  priceInfo.niveau === 'detail'
                                    ? 'var(--accent)'
                                    : 'var(--text)',
                              }}
                            >
                              {fmtDA(p.prix_detail || p.prix_vente)}
                            </div>
                          </div>
                          <div>
                            <div style={{ color: 'var(--muted)', fontSize: 9 }}>
                              {translateStatic("Gros")}</div>
                            <div
                              style={{
                                fontWeight:
                                  priceInfo.niveau === 'gros' ? 800 : 600,
                                color:
                                  priceInfo.niveau === 'gros'
                                    ? 'var(--accent)'
                                    : 'var(--text)',
                              }}
                            >
                              {fmtDA(p.prix_gros)}
                            </div>
                          </div>
                          <div>
                            <div style={{ color: 'var(--muted)', fontSize: 9 }}>
                              {translateStatic("S.Gros")}</div>
                            <div
                              style={{
                                fontWeight:
                                  priceInfo.niveau === 'super_gros' ? 800 : 600,
                                color:
                                  priceInfo.niveau === 'super_gros'
                                    ? 'var(--accent)'
                                    : 'var(--text)',
                              }}
                            >
                              {fmtDA(p.prix_super_gros)}
                            </div>
                          </div>
                        </div>

                        {/* Pied de carte : Prix appliqué + actions rapides */}
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: 6,
                            width: '100%',
                            marginTop: 'auto',
                            paddingTop: 2,
                          }}
                        >
                          <div>
                            <div>
                              <strong
                                style={{ color: 'var(--accent)', fontSize: 15 }}
                              >
                                {fmtDA(priceInfo.prix)}
                              </strong>
                              <span style={{ fontSize: 10, color: 'var(--muted)' }}>
                                {translateStatic("/pc")}</span>
                              {(() => {
                                const totalPcsProd = cart
                                  .filter((l) => l.produit_id === p.id)
                                  .reduce((acc, l) => acc + getLinePieces(l), 0);
                                return totalPcsProd > 0 ? (
                                  <span
                                    className="badge badge-blue"
                                    style={{ marginLeft: 6 }}
                                  >
                                    ×{totalPcsProd} {" "}{translateStatic("pcs")}</span>
                                ) : null;
                              })()}
                            </div>
                            {conv > 1 && (
                              <div style={{ fontSize: 10, color: 'var(--muted)' }}>
                                {p.unite} : {fmtDA(priceInfo.prix * conv)}
                              </div>
                            )}
                          </div>

                          <div
                            style={{ display: 'flex', gap: 4 }}
                            onClick={(e) => e.stopPropagation()}
                          >
                            {conv > 1 && (
                              <button
                                type="button"
                                className="btn btn-muted"
                                style={{ padding: '3px 7px', fontSize: 11 }}
                                onClick={() => addProductToCart(p, 1, 'colis')}
                                title={`Ajouter 1 ${p.unite} (${conv} pcs)`}
                              >
                                +1 📦
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn btn-muted"
                              style={{ padding: '3px 7px', fontSize: 11 }}
                              onClick={() => addProductToCart(p, 5, 'piece')}
                              title={translateStatic("Ajouter 5 pièces")}
                            >
                              +5
                            </button>
                            <button
                              type="button"
                              className="btn btn-muted"
                              style={{ padding: '3px 7px', fontSize: 11 }}
                              onClick={(e) => openProductDetail(p, e)}
                              title={translateStatic("Voir fiche détaillée du produit")}
                            >
                              ℹ
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>{translateStatic("Code / Code-barres")}</th>
                        <th>{translateStatic("Désignation & Détails")}</th>
                        <th>{translateStatic("Cond. / TVA")}</th>
                        <th>{translateStatic("Stock (Actuel / Min)")}</th>
                        <th>{translateStatic("Détail")}</th>
                        <th>{translateStatic("Gros / S.Gros")}</th>
                        <th>{translateStatic("Prix Client")}</th>
                        <th>{translateStatic("Actions")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredProducts.map((p) => {
                        const priceInfo = resolvePriceDetails(p, clientId, 1);
                        const stockVal = getStockDepot(p);
                        const stockMin = Number(p.stock_min || 0);
                        const conv = Math.max(
                          1,
                          Number(p.facteur_conversion || 1)
                        );
                        const inCart = cart.find((l) => l.produit_id === p.id);
                        return (
                          <tr
                            key={p.id}
                            style={{ cursor: 'pointer' }}
                            onClick={() => addProductToCart(p, 1)}
                          >
                            <td style={{ fontFamily: 'monospace', fontSize: 11 }}>
                              <div style={{ fontWeight: 700, color: 'var(--accent)' }}>
                                {p.code}
                              </div>
                              {p.barcode && (
                                <div style={{ color: 'var(--muted)' }}>
                                  {p.barcode}
                                </div>
                              )}
                            </td>
                            <td>
                              <div style={{ fontWeight: 700 }}>{p.designation}</div>
                              <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                                {[p.marque, p.fournisseur]
                                  .filter(Boolean)
                                  .join(' · ') || '—'}
                              </div>
                            </td>
                            <td style={{ fontSize: 11 }}>
                              <div>
                                {p.unite}
                                {conv > 1 ? ` (×${conv})` : ''}
                              </div>
                              <div style={{ color: 'var(--muted)' }}>
                                {translateStatic("TVA")}{" "}{Number(p.tva ?? 0)}%
                              </div>
                            </td>
                            <td>
                              <span
                                className={`badge ${
                                  stockVal <= 0
                                    ? 'badge-red'
                                    : stockVal <= stockMin
                                    ? 'badge-orange'
                                    : 'badge-green'
                                }`}
                              >
                                {stockVal} {" "}{translateStatic("pcs")}</span>
                              <div
                                style={{
                                  fontSize: 10,
                                  color: 'var(--muted)',
                                  marginTop: 2,
                                }}
                              >
                                {translateStatic("Min :")}{" "}{stockMin}
                                {conv > 1
                                  ? ` · ${(stockVal / conv).toFixed(1)} col.`
                                  : ''}
                              </div>
                            </td>
                            <td>{fmtDA(p.prix_detail || p.prix_vente)}</td>
                            <td style={{ fontSize: 11 }}>
                              <div>{translateStatic("G:")}{" "}{fmtDA(p.prix_gros)}</div>
                              <div style={{ color: 'var(--muted)' }}>
                                {translateStatic("SG:")}{" "}{fmtDA(p.prix_super_gros)}
                              </div>
                            </td>
                            <td>
                              <strong style={{ color: 'var(--accent)' }}>
                                {fmtDA(priceInfo.prix)}
                              </strong>
                              <span style={{ fontSize: 10, color: 'var(--muted)' }}>
                                {translateStatic("/pc")}</span>
                              {conv > 1 && (
                                <div style={{ fontSize: 10, color: 'var(--muted)' }}>
                                  {translateStatic("Colis :")}{" "}{fmtDA(priceInfo.prix * conv)}
                                </div>
                              )}
                              {(() => {
                                const totalPcsProd = cart
                                  .filter((l) => l.produit_id === p.id)
                                  .reduce((acc, l) => acc + getLinePieces(l), 0);
                                return totalPcsProd > 0 ? (
                                  <div style={{ marginTop: 2 }}>
                                    <span className="badge badge-blue">
                                      {translateStatic("Panier ×")}{totalPcsProd} {" "}{translateStatic("pcs")}</span>
                                  </div>
                                ) : null;
                              })()}
                            </td>
                            <td onClick={(e) => e.stopPropagation()}>
                              <div style={{ display: 'flex', gap: 4 }}>
                                <button
                                  type="button"
                                  className="btn"
                                  style={{ padding: '4px 8px', fontSize: 11 }}
                                  onClick={() => addProductToCart(p, 1, 'piece')}
                                  title={translateStatic("Ajouter 1 pièce")}
                                >
                                  +1
                                </button>
                                {conv > 1 && (
                                  <button
                                    type="button"
                                    className="btn btn-muted"
                                    style={{ padding: '4px 8px', fontSize: 11 }}
                                    onClick={() => addProductToCart(p, 1, 'colis')}
                                    title={`Ajouter 1 ${p.unite} (${conv} pcs)`}
                                  >
                                    +1 📦
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="btn btn-muted"
                                  style={{ padding: '4px 8px', fontSize: 11 }}
                                  onClick={() => addProductToCart(p, 5, 'piece')}
                                  title={translateStatic("Ajouter 5 pièces")}
                                >
                                  +5
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-muted"
                                  style={{ padding: '4px 8px', fontSize: 11 }}
                                  onClick={(e) => openProductDetail(p, e)}
                                  title={translateStatic("Détails produit")}
                                >
                                  ℹ
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          {/* COLONNE DROITE : PANIER & ENCAISSEMENT */}
          <div className="card pos-cart-panel">
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 10,
              }}
            >
              <strong className="icon-inline" style={{ fontSize: 15 }}>
                <ShoppingCart size={16} strokeWidth={1.9} /> {" "}{translateStatic("Ticket en cours (")}{cart.length} {" "}{translateStatic("lig. ·")}{" "}{totalUnitesCart} {" "}{translateStatic("pcs)")}</strong>
              {cart.length > 0 && (
                <button
                  type="button"
                  className="btn btn-red"
                  style={{ padding: '4px 8px', fontSize: 11 }}
                  onClick={resetCart}
                >
                  <Trash2 size={13} strokeWidth={1.8} /> {" "}{translateStatic("Vider")}</button>
              )}
            </div>

            {/* Dépôt & Caisse */}
            {(depots.length > 0 || caisses.length > 0) && (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns:
                    depots.length > 0 && caisses.length > 0 ? '1fr 1fr' : '1fr',
                  gap: 8,
                  marginBottom: 10,
                }}
              >
                {depots.length > 0 && (
                  <div className="form-field">
                    <label className="icon-inline">
                      <Warehouse size={12} strokeWidth={1.8} /> {" "}{translateStatic("Dépôt")}</label>
                    <select
                      className="select"
                      value={depotId}
                      onChange={(e) => setDepotId(Number(e.target.value))}
                    >
                      {depots.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.nom} ({d.code})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                {caisses.length > 0 && (
                  <div className="form-field">
                    <label className="icon-inline">
                      <Landmark size={12} strokeWidth={1.8} /> {" "}{translateStatic("Caisse")}</label>
                    <select
                      className="select"
                      value={caisseId}
                      onChange={(e) => {
                        const nextCid = Number(e.target.value);
                        setCaisseId(nextCid);
                        const selected = caisses.find((c) => c.id === nextCid);
                        if (selected?.depot_id && depots.some((d) => d.id === Number(selected.depot_id))) {
                          setDepotId(Number(selected.depot_id));
                        }
                      }}
                    >
                      {caisses.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.nom} ({c.code}){c.session_ouverte ? ' 🔓' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            )}

            {/* Client */}
            <div className="form-field" style={{ marginBottom: 10 }}>
              <label>{translateStatic("Client (Tarif :")}{" "}{activeClientTier})</label>
              <select
                className="select"
                value={clientId}
                onChange={(e) => handleClientChange(Number(e.target.value))}
              >
                {orderedClients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code === 'CLT-COMPTOIR'
                      ? `🛒 ${c.nom} (Comptoir)`
                      : `${c.nom} (${c.code}) — Solde: ${fmtDA(c.solde)}`}
                  </option>
                ))}
              </select>
            </div>

            {selectedClient &&
              selectedClient.code === 'CLT-COMPTOIR' &&
              restePayer > 0 && (
                <div
                  className="alert-box alert-warn"
                  style={{ marginBottom: 10, fontSize: 11 }}
                >
                  {translateStatic("Client COMPTOIR : le montant reçu est inférieur au Total TTC (")}{fmtDA(restePayer)} {" "}{translateStatic("manquant). Saisissez le montant complet ou sélectionnez un client nominatif.")}</div>
              )}

            {creditAlert && (
              <div
                className={`alert-box ${
                  creditAlert.bloquant ? 'alert-error' : 'alert-warn'
                }`}
                style={{ marginBottom: 10, fontSize: 11 }}
              >
                <div style={{ fontWeight: 700 }}>
                  {creditAlert.bloquant
                    ? '⛔ Plafond de crédit bloquant dépassé'
                    : '⚠️ Plafond de crédit dépassé'}
                </div>
                <div>
                  {translateStatic("Solde projeté :")}{' '}
                  <strong>{fmtDA(creditAlert.soldeProjete)}</strong> {" "}{translateStatic("/ Plafond :")}{' '}
                  <strong>{fmtDA(creditAlert.plafond)}</strong>
                </div>
                {creditAlert.bloquant && userRole === 'admin' && (
                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      marginTop: 6,
                      fontWeight: 600,
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={forcerPlafond}
                      onChange={(e) => setForcerPlafond(e.target.checked)}
                    />
                    {translateStatic("Forcer le dépassement (Admin)")}</label>
                )}
              </div>
            )}

            {/* Lignes panier */}
            <div className="pos-cart-lines">
              {cart.length === 0 ? (
                <div
                  style={{
                    textAlign: 'center',
                    padding: '28px 12px',
                    color: 'var(--muted)',
                    border: '1px dashed var(--border)',
                    borderRadius: 6,
                  }}
                >
                  {translateStatic("Scannez un code-barres ou cliquez sur un produit à gauche.")}</div>
              ) : (
                cart.map((line) => {
                  const fc = Math.max(1, Number(line.facteur_conversion || 1));
                  const qtePieces = getLinePieces(line);
                  const lineTotal = Math.max(
                    0,
                    Number(
                      (qtePieces * line.prix_unitaire - line.remise).toFixed(2)
                    )
                  );
                  const prodObj = produits.find((p) => p.id === line.produit_id);
                  const liveStock = prodObj
                    ? getStockDepot(prodObj)
                    : line.stock_actuel;
                  const stockInsuff = qtePieces > liveStock;
                  const prixColis = Number((line.prix_unitaire * fc).toFixed(2));
                  return (
                    <div
                      key={`${line.produit_id}-${line.mode_unite}`}
                      className="pos-cart-item"
                      style={
                        stockInsuff
                          ? { borderColor: 'var(--orange)' }
                          : undefined
                      }
                    >
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'flex-start',
                          gap: 6,
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 700, fontSize: 12 }}>
                            {line.designation}
                          </div>
                          <div style={{ fontSize: 10, color: 'var(--muted)' }}>
                            {line.code}
                            {line.marque ? ` · ${line.marque}` : ''} {" "}{translateStatic("· Stock :")}{' '}
                            {liveStock} {" "}{translateStatic("pcs · TVA")}{" "}{line.tva}%
                          </div>
                          {line.source_prix && (
                            <div style={{ fontSize: 10, color: 'var(--accent)' }}>
                              {line.source_prix}
                              {line.mode_unite === 'colis' && fc > 1
                                ? ` · ${qtePieces} pcs (${fmtDA(prixColis)}/${line.unite})`
                                : ''}
                            </div>
                          )}
                          {stockInsuff && (
                            <div style={{ fontSize: 10, color: 'var(--orange)', fontWeight: 600 }}>
                              {translateStatic("⚠️ Stock dépôt insuffisant (")}{qtePieces} &gt; {liveStock} {" "}{translateStatic("pcs)")}</div>
                          )}
                        </div>
                        <div style={{ display: 'flex', gap: 4 }}>
                          {prodObj && (
                            <button
                              type="button"
                              className="btn btn-muted"
                              style={{ padding: '2px 6px', fontSize: 11 }}
                              onClick={(e) => openProductDetail(prodObj, e)}
                              title={translateStatic("Détails produit")}
                            >
                              ℹ
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn btn-muted"
                            style={{ padding: '2px 6px', fontSize: 11 }}
                            onClick={() =>
                              updateCartQty(line.produit_id, line.mode_unite, 0)
                            }
                            title={translateStatic("Retirer du panier")}
                          >
                            ✕
                          </button>
                        </div>
                      </div>

                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 6,
                          marginTop: 6,
                          flexWrap: 'wrap',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                          <button
                            type="button"
                            className="btn btn-muted"
                            style={{ padding: '3px 9px', fontWeight: 700 }}
                            onClick={() =>
                              updateCartQty(
                                line.produit_id,
                                line.mode_unite,
                                line.quantite - 1
                              )
                            }
                          >
                            −
                          </button>
                          <input
                            type="number"
                            step="any"
                            min="0.01"
                            className="input"
                            style={{
                              width: 54,
                              textAlign: 'center',
                              padding: '4px 6px',
                            }}
                            value={line.quantite}
                            onChange={(e) =>
                              updateCartQty(
                                line.produit_id,
                                line.mode_unite,
                                Number(e.target.value || 0)
                              )
                            }
                          />
                          <button
                            type="button"
                            className="btn btn-muted"
                            style={{ padding: '3px 9px', fontWeight: 700 }}
                            onClick={() =>
                              updateCartQty(
                                line.produit_id,
                                line.mode_unite,
                                line.quantite + 1
                              )
                            }
                          >
                            +
                          </button>
                          {fc > 1 && (
                            <select
                              className="select"
                              style={{
                                padding: '4px 6px',
                                fontSize: 11,
                                maxWidth: 118,
                              }}
                              value={line.mode_unite}
                              onChange={(e) =>
                                updateCartMode(
                                  line.produit_id,
                                  line.mode_unite,
                                  e.target.value as 'piece' | 'colis'
                                )
                              }
                              title={translateStatic("Unité de vente")}
                            >
                              <option value="piece">{translateStatic("Pièces (pcs)")}</option>
                              <option value="colis">
                                {line.unite} (×{fc})
                              </option>
                            </select>
                          )}
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <input
                            type="number"
                            step="any"
                            min="0"
                            className="input"
                            style={{
                              width: 74,
                              textAlign: 'right',
                              padding: '4px 6px',
                              fontSize: 12,
                            }}
                            value={line.prix_unitaire}
                            onChange={(e) =>
                              updateCartPrice(
                                line.produit_id,
                                line.mode_unite,
                                Number(e.target.value || 0)
                              )
                            }
                            title={translateStatic("Prix unitaire HT par pièce (DA)")}
                          />
                          <strong
                            style={{
                              minWidth: 72,
                              textAlign: 'right',
                              fontSize: 12,
                            }}
                          >
                            {fmtDA(lineTotal)}
                          </strong>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Remise globale */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 110px',
                gap: 8,
                marginTop: 10,
                paddingTop: 10,
                borderTop: '1px solid var(--border)',
              }}
            >
              <div className="form-field">
                <label>{translateStatic("Remise globale")}</label>
                <select
                  className="select"
                  value={remiseType}
                  onChange={(e) =>
                    setRemiseType(
                      e.target.value as 'aucune' | 'montant' | 'pourcentage'
                    )
                  }
                >
                  <option value="aucune">{translateStatic("Aucune remise")}</option>
                  <option value="montant">{translateStatic("Montant fixe (DA)")}</option>
                  <option value="pourcentage">{translateStatic("Pourcentage (%)")}</option>
                </select>
              </div>
              <div className="form-field">
                <label>{translateStatic("Valeur")}</label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  className="input"
                  disabled={remiseType === 'aucune'}
                  value={remiseVal}
                  onChange={(e) => setRemiseVal(e.target.value)}
                />
              </div>
            </div>

            {/* Récapitulatif Total */}
            <div className="pos-total-box">
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  fontSize: 12,
                  color: 'var(--muted)',
                  marginBottom: 4,
                  flexWrap: 'wrap',
                  gap: 6,
                }}
              >
                <span>{translateStatic("Brut HT :")}{" "}{fmtDA(brutHT)}</span>
                {remiseMontant > 0 && <span>{translateStatic("Remise HT : −")}{fmtDA(remiseMontant)}</span>}
                <span>{translateStatic("TVA : +")}{fmtDA(totalTVA)}</span>
              </div>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <span style={{ fontWeight: 700, fontSize: 13 }}>
                  {translateStatic("TOTAL À PAYER")}</span>
                <strong style={{ fontSize: 22, color: 'var(--accent)' }}>
                  {fmtDA(totalTTC)}
                </strong>
              </div>
            </div>

            {/* Encaissement & Rendu monnaie */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: 8,
                marginTop: 10,
              }}
            >
              <div className="form-field">
                <label>{translateStatic("Mode de règlement")}</label>
                <select
                  className="select"
                  value={modeReglement}
                  onChange={(e) => setModeReglement(e.target.value)}
                >
                  <option value="Espèces">{translateStatic("💵 Espèces")}</option>
                  <option value="Carte / TPE">{translateStatic("💳 Carte / TPE")}</option>
                  <option value="Chèque">{translateStatic("📄 Chèque")}</option>
                  <option value="Virement">{translateStatic("🏦 Virement")}</option>
                </select>
              </div>
              <div className="form-field">
                <label>{translateStatic("Montant reçu (DA) [F4]")}</label>
                <input
                  ref={recuRef}
                  type="number"
                  step="any"
                  min="0"
                  className="input"
                  style={{ fontWeight: 700, fontSize: 14 }}
                  value={montantRecuStr}
                  onChange={(e) => {
                    setMontantRecuTouched(true);
                    setMontantRecuStr(e.target.value);
                  }}
                />
              </div>
            </div>
            {droitTimbre > 0 && (
              <div className="alert-box" style={{ marginTop: 8, fontSize: 12 }}>
                {translateStatic("Droit de timbre calculé :")} <strong>{fmtDA(droitTimbre)}</strong>
                {' · '}{translateStatic("montant à encaisser :")} <strong>{fmtDA(montantVerse + droitTimbre)}</strong>
              </div>
            )}

            {/* Coupures rapides */}
            <div
              style={{
                display: 'flex',
                gap: 5,
                flexWrap: 'wrap',
                marginTop: 8,
              }}
            >
              <button
                type="button"
                className="btn btn-muted"
                style={{ padding: '4px 8px', fontSize: 11 }}
                onClick={() => {
                  setMontantRecuTouched(false);
                  setMontantRecuStr(String(totalTTC + droitTimbre));
                }}
              >
                {translateStatic("Exact")}</button>
              {[500, 1000, 2000, 5000, 10000].map((billet) => (
                <button
                  key={billet}
                  type="button"
                  className="btn btn-muted"
                  style={{ padding: '4px 8px', fontSize: 11 }}
                  onClick={() => {
                    setMontantRecuTouched(true);
                    setMontantRecuStr(String(billet));
                  }}
                >
                  {billet.toLocaleString('fr-FR')}
                </button>
              ))}
              {selectedClient?.code !== 'CLT-COMPTOIR' && (
                <button
                  type="button"
                  className="btn btn-muted"
                  style={{ padding: '4px 8px', fontSize: 11 }}
                  onClick={() => {
                    setMontantRecuTouched(true);
                    setMontantRecuStr('0');
                  }}
                >
                  {translateStatic("0 (Crédit)")}</button>
              )}
            </div>

            {/* Affichage Rendu Monnaie / Reste */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: 8,
                marginTop: 10,
              }}
            >
              <div
                style={{
                  background:
                    renduMonnaie > 0
                      ? 'rgba(34, 197, 94, 0.14)'
                      : 'var(--input)',
                  border: `1px solid ${
                    renduMonnaie > 0 ? 'var(--green)' : 'var(--border)'
                  }`,
                  borderRadius: 6,
                  padding: '8px 10px',
                }}
              >
                <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                  {translateStatic("Rendu monnaie")}</div>
                <div
                  style={{
                    fontSize: 16,
                    fontWeight: 800,
                    color: renduMonnaie > 0 ? 'var(--green)' : 'var(--text)',
                  }}
                >
                  {fmtDA(renduMonnaie)}
                </div>
              </div>
              <div
                style={{
                  background:
                    restePayer > 0
                      ? 'rgba(249, 115, 22, 0.14)'
                      : 'var(--input)',
                  border: `1px solid ${
                    restePayer > 0 ? 'var(--orange)' : 'var(--border)'
                  }`,
                  borderRadius: 6,
                  padding: '8px 10px',
                }}
              >
                <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                  {translateStatic("Reste à payer")}</div>
                <div
                  style={{
                    fontSize: 16,
                    fontWeight: 800,
                    color: restePayer > 0 ? 'var(--orange)' : 'var(--text)',
                  }}
                >
                  {fmtDA(restePayer)}
                </div>
              </div>
            </div>

            <div className="form-field" style={{ marginTop: 8 }}>
              <label>{translateStatic("Note ticket (optionnel)")}</label>
              <input
                className="input"
                value={observations}
                onChange={(e) => setObservations(e.target.value)}
                placeholder={translateStatic("Ex: Vente comptoir")}
              />
            </div>

            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                fontSize: 12,
                marginTop: 10,
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={autoPrintTicket}
                onChange={(e) => setAutoPrintTicket(e.target.checked)}
              />
              {translateStatic("Ouvrir le ticket 80 mm automatiquement après validation")}</label>

            <button
              type="button"
              className="btn btn-green"
              style={{
                width: '100%',
                justifyContent: 'center',
                padding: '12px 16px',
                fontSize: 14,
                fontWeight: 800,
                marginTop: 12,
              }}
              disabled={isReadOnly || submitting || cart.length === 0}
              onClick={handleCheckout}
            >
              {submitting ? (
                'Validation en cours...'
              ) : (
                <>
                  <CheckCircle2 size={16} strokeWidth={1.9} /> {" "}{translateStatic("Valider & Encaisser (")}{fmtDA(totalTTC)})
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* MODAL DÉTAIL COMPLET PRODUIT */}
      {detailProd &&
        createPortal(
          <div
            className="modal-backdrop"
            onClick={() => setDetailProd(null)}
          >
            <div
              className="modal-panel"
              onClick={(e) => e.stopPropagation()}
            >
              {(() => {
                const stockVal = getStockDepot(detailProd);
                const stockMin = Number(detailProd.stock_min || 0);
                const conv = Math.max(
                  1,
                  Number(detailProd.facteur_conversion || 1)
                );
                const qtyPreview = Math.max(1, Number(detailQtyStr || 1));
                const qtyPiecesPreview =
                  detailModeUnite === 'colis' && conv > 1
                    ? Number((qtyPreview * conv).toFixed(4))
                    : qtyPreview;
                const priceInfo = resolvePriceDetails(
                  detailProd,
                  clientId,
                  qtyPiecesPreview
                );
                const margeDetail =
                  Number(detailProd.prix_achat || 0) > 0
                    ? (
                        ((Number(detailProd.prix_detail || detailProd.prix_vente || 0) -
                          Number(detailProd.prix_achat || 0)) /
                          Number(detailProd.prix_achat || 1)) *
                        100
                      ).toFixed(1)
                    : null;

                return (
                  <>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'flex-start',
                        gap: 12,
                        marginBottom: 12,
                      }}
                    >
                      <div>
                        <div
                          style={{
                            fontSize: 11,
                            fontFamily: 'monospace',
                            color: 'var(--accent)',
                            fontWeight: 700,
                          }}
                        >
                          {detailProd.code}
                          {detailProd.barcode
                            ? ` · Code-barres : ${detailProd.barcode}`
                            : ''}
                        </div>
                        <h3 style={{ margin: '4px 0 0', fontSize: 18 }}>
                          {detailProd.designation}
                        </h3>
                      </div>
                      <button
                        type="button"
                        className="btn btn-muted"
                        onClick={() => setDetailProd(null)}
                      >
                        {translateStatic("✕ Fermer")}</button>
                    </div>

                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                        gap: 10,
                        marginBottom: 12,
                      }}
                    >
                      <div className="pos-total-box" style={{ marginTop: 0 }}>
                        <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                          {translateStatic("Stock disponible")}</div>
                        <div
                          style={{
                            fontSize: 17,
                            fontWeight: 800,
                            color:
                              stockVal <= 0
                                ? 'var(--red)'
                                : stockVal <= stockMin
                                ? 'var(--orange)'
                                : 'var(--green)',
                          }}
                        >
                          {stockVal} {" "}{translateStatic("pcs")}</div>
                        <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                          {translateStatic("Seuil min :")}{" "}{stockMin} {" "}{translateStatic("pcs")}{conv > 1
                            ? ` · ${(stockVal / conv).toFixed(1)} ${detailProd.unite}`
                            : ''}
                        </div>
                      </div>

                      <div className="pos-total-box" style={{ marginTop: 0 }}>
                        <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                          {translateStatic("Conditionnement & TVA")}</div>
                        <div style={{ fontSize: 15, fontWeight: 700 }}>
                          1 {detailProd.unite} = {conv} {" "}{translateStatic("pcs")}</div>
                        <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                          {translateStatic("TVA :")}{" "}{Number(detailProd.tva ?? 0)}{translateStatic("% · Retours :")}{' '}
                          {Number(detailProd.stock_retours_pieces || 0)} {" "}{translateStatic("pcs")}</div>
                      </div>

                      <div className="pos-total-box" style={{ marginTop: 0 }}>
                        <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                          {translateStatic("Prix client (")}{selectedClient?.nom || 'Comptoir'})
                        </div>
                        <div
                          style={{
                            fontSize: 17,
                            fontWeight: 800,
                            color: 'var(--accent)',
                          }}
                        >
                          {fmtDA(priceInfo.prix)}
                        </div>
                        <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                          {priceInfo.source}
                        </div>
                      </div>
                    </div>

                    <div
                      className="card"
                      style={{
                        background: 'var(--sidebar)',
                        marginBottom: 12,
                        padding: '10px 12px',
                      }}
                    >
                      <div
                        style={{
                          display: 'grid',
                          gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                          gap: 8,
                          fontSize: 12,
                        }}
                      >
                        <div>
                          <span style={{ color: 'var(--muted)' }}>{translateStatic("Marque :")}{" "}</span>
                          <strong>{detailProd.marque || '—'}</strong>
                        </div>
                        <div>
                          <span style={{ color: 'var(--muted)' }}>
                            {translateStatic("Fournisseur :")}{' '}
                          </span>
                          <strong>{detailProd.fournisseur || '—'}</strong>
                        </div>
                        {showCostMetrics && (
                          <>
                            <div>
                              <span style={{ color: 'var(--muted)' }}>
                                {translateStatic("Prix d'achat / PMP :")}{' '}
                              </span>
                              <strong>
                                {fmtDA(detailProd.prix_achat)} /{' '}
                                {fmtDA(detailProd.prix_moyen_pondere)}
                              </strong>
                            </div>
                            <div>
                              <span style={{ color: 'var(--muted)' }}>
                                {translateStatic("Marge détail :")}{' '}
                              </span>
                              <strong>
                                {margeDetail !== null ? `+${margeDetail}%` : '—'}
                              </strong>
                            </div>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="table-wrap" style={{ marginBottom: 12 }}>
                      <table>
                        <thead>
                          <tr>
                            <th>{translateStatic("Tarif Détail")}</th>
                            <th>{translateStatic("Tarif Gros")}</th>
                            <th>{translateStatic("Tarif Super Gros")}</th>
                            <th>{translateStatic("Tarif Spécial")}</th>
                          </tr>
                        </thead>
                        <tbody>
                          <tr>
                            <td>
                              <strong>
                                {fmtDA(detailProd.prix_detail || detailProd.prix_vente)}
                              </strong>
                            </td>
                            <td>
                              <strong>{fmtDA(detailProd.prix_gros)}</strong>
                            </td>
                            <td>
                              <strong>{fmtDA(detailProd.prix_super_gros)}</strong>
                            </td>
                            <td>
                              <strong>{fmtDA(detailProd.prix_special)}</strong>
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </div>

                    {Array.isArray(detailProd.paliers) &&
                      detailProd.paliers.length > 0 && (
                        <div className="table-wrap" style={{ marginBottom: 12 }}>
                          <table>
                            <thead>
                              <tr>
                                <th>{translateStatic("Niveau palier")}</th>
                                <th>{translateStatic("Qté minimum")}</th>
                                <th>{translateStatic("Prix palier")}</th>
                              </tr>
                            </thead>
                            <tbody>
                              {detailProd.paliers.map((pal: any) => (
                                <tr key={pal.id}>
                                  <td>
                                    {NIVEAU_LABELS[pal.niveau] || pal.niveau}
                                  </td>
                                  <td>≥ {pal.qte_min}</td>
                                  <td>
                                    <strong>{fmtDA(pal.prix)}</strong>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}

                    <div
                      style={{
                        display: 'flex',
                        gap: 8,
                        alignItems: 'center',
                        justifyContent: 'flex-end',
                        borderTop: '1px solid var(--border)',
                        paddingTop: 12,
                        flexWrap: 'wrap',
                      }}
                    >
                      <label style={{ fontSize: 12, color: 'var(--muted)' }}>
                        {translateStatic("Quantité :")}</label>
                      {conv > 1 && (
                        <select
                          className="select"
                          style={{ width: 'auto' }}
                          value={detailModeUnite}
                          onChange={(e) =>
                            setDetailModeUnite(
                              e.target.value as 'piece' | 'colis'
                            )
                          }
                        >
                          <option value="piece">{translateStatic("Pièces (pcs)")}</option>
                          <option value="colis">
                            {detailProd.unite} (×{conv})
                          </option>
                        </select>
                      )}
                      <input
                        type="number"
                        step="any"
                        min="0.01"
                        className="input"
                        style={{ width: 90, textAlign: 'center' }}
                        value={detailQtyStr}
                        onChange={(e) => setDetailQtyStr(e.target.value)}
                      />
                      <button
                        type="button"
                        className="btn btn-green"
                        onClick={() => {
                          const q = Math.max(0.01, Number(detailQtyStr || 1));
                          addProductToCart(detailProd, q, detailModeUnite);
                          setDetailProd(null);
                        }}
                      >
                        {translateStatic("+ Ajouter au panier (")}{fmtDA(priceInfo.prix * qtyPiecesPreview)})
                      </button>
                    </div>
                  </>
                );
              })()}
            </div>
          </div>,
          document.body
        )}

      {ticketBon && (
        <Ticket80mmModal
          bon={ticketBon}
          profil={activeProfil}
          onClose={() => {
            setTicketBon(null);
            scannerRef.current?.focus();
          }}
        />
      )}
    </>
  );

  return isFullWindow ? (
    createPortal(
      <div className="pos-fullscreen-shell no-print">{content}</div>,
      document.body
    )
  ) : (
    <div className="no-print">{content}</div>
  );
}
