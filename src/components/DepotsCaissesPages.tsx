import { translateStatic } from '../i18n.tsx';
import React, { useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  BookOpen,
  Gem,
  Landmark,
  LockOpen,
  Package,
  RefreshCw,
  Store,
  Wallet,
  Warehouse,
} from 'lucide-react';
import { apiFetch, fmtDA } from '../api.ts';

function getProduitStockDansDepot(prod: any, depotId: number): number {
  if (!prod) return 0;
  if (Array.isArray(prod.stocks_par_depot)) {
    const found = prod.stocks_par_depot.find((s: any) => s.depot_id === depotId);
    if (found) return Number(found.quantite || 0);
  }
  return Number(prod.stock_actuel || 0);
}

const TYPE_CAISSE_LABELS: Record<string, { label: string; icon: string; badge: string }> = {
  comptoir: { label: 'Caisse Comptoir', icon: '🖥️', badge: 'badge-blue' },
  especes: { label: 'Caisse Espèces', icon: '💵', badge: 'badge-green' },
  coffre: { label: 'Coffre Fort', icon: '🔐', badge: 'badge-orange' },
  banque: { label: 'Compte Bancaire', icon: '🏦', badge: 'badge-blue' },
};

// ══════════════════════════════════════════════════════════════
// MULTI-DÉPÔTS & TRANSFERTS INTER-DÉPÔTS
// ══════════════════════════════════════════════════════════════
export function DepotsPage({
  token,
  userRole,
}: {
  token: string;
  userRole?: string;
}) {
  const canManage = userRole === 'admin' || userRole === 'gestionnaire';
  const canTransfer = userRole === 'admin' || userRole === 'gestionnaire';

  const [depots, setDepots] = useState<any[]>([]);
  const [transferts, setTransferts] = useState<any[]>([]);
  const [produits, setProduits] = useState<any[]>([]);
  const [tab, setTab] = useState<'depots' | 'transferts'>('depots');
  const [selectedDepotId, setSelectedDepotId] = useState<number | null>(null);
  const [stockSearch, setStockSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [confirmKey, setConfirmKey] = useState<string | null>(null);

  // Modal Créer / Modifier Dépôt
  const [showDepotModal, setShowDepotModal] = useState(false);
  const [editingDepotId, setEditingDepotId] = useState<number | null>(null);
  const [depotForm, setDepotForm] = useState({
    code: '',
    nom: '',
    adresse: '',
    responsable: '',
    tel: '',
    est_principal: false,
    actif: true,
  });

  // Modal Transfert Inter-Dépôts
  const [showTransfertModal, setShowTransfertModal] = useState(false);
  const [trSourceId, setTrSourceId] = useState<number>(0);
  const [trDestId, setTrDestId] = useState<number>(0);
  const [trDate, setTrDate] = useState(new Date().toISOString().slice(0, 10));
  const [trObs, setTrObs] = useState('');
  const [trLignes, setTrLignes] = useState<{ produit_id: number; quantite: number }[]>([]);
  const [detailTr, setDetailTr] = useState<any>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [deps, trs, prods] = await Promise.all([
        apiFetch<any[]>('/api/bureau/depots', { token }),
        apiFetch<any[]>('/api/bureau/transferts-depots', { token }).catch(() => []),
        apiFetch<any[]>('/api/bureau/produits', { token }).catch(() => []),
      ]);
      const depsArr = Array.isArray(deps) ? deps : [];
      setDepots(depsArr);
      setTransferts(Array.isArray(trs) ? trs : []);
      setProduits(Array.isArray(prods) ? prods : []);
      setSelectedDepotId((prev) => {
        if (prev && depsArr.some((d) => d.id === prev)) return prev;
        return depsArr.find((d) => d.est_principal === 1)?.id || depsArr[0]?.id || null;
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur chargement des dépôts');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [token]);

  const activeDepots = depots.filter((d) => d.actif === 1);
  const selectedDepot = depots.find((d) => d.id === selectedDepotId) || depots[0] || null;
  const totalUnites = depots.reduce((s, d) => s + Number(d.total_unites || 0), 0);
  const totalValeur = depots.reduce((s, d) => s + Number(d.valeur_stock || 0), 0);
  const transfertsValides = transferts.filter((t) => t.statut !== 'Annulé').length;

  const openNewDepot = () => {
    setEditingDepotId(null);
    setDepotForm({
      code: '',
      nom: '',
      adresse: '',
      responsable: '',
      tel: '',
      est_principal: false,
      actif: true,
    });
    setShowDepotModal(true);
  };

  const openEditDepot = (d: any) => {
    setEditingDepotId(d.id);
    setDepotForm({
      code: d.code || '',
      nom: d.nom || '',
      adresse: d.adresse || '',
      responsable: d.responsable || '',
      tel: d.tel || '',
      est_principal: d.est_principal === 1,
      actif: d.actif !== 0,
    });
    setShowDepotModal(true);
  };

  const submitDepot = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    try {
      const payload = {
        ...depotForm,
        est_principal: depotForm.est_principal ? 1 : 0,
        actif: depotForm.actif ? 1 : 0,
      };
      if (editingDepotId) {
        await apiFetch(`/api/bureau/depots/${editingDepotId}`, {
          method: 'PUT',
          token,
          body: JSON.stringify(payload),
        });
        setMessage('Dépôt mis à jour.');
      } else {
        await apiFetch('/api/bureau/depots', {
          method: 'POST',
          token,
          body: JSON.stringify(payload),
        });
        setMessage('Nouveau dépôt créé.');
      }
      setShowDepotModal(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur enregistrement dépôt');
    }
  };

  const definirPrincipal = async (d: any) => {
    setError(null);
    try {
      await apiFetch(`/api/bureau/depots/${d.id}/principal`, {
        method: 'POST',
        token,
      });
      setMessage(`"${d.nom}" défini comme dépôt principal.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur');
    }
  };

  const supprimerDepot = async (d: any) => {
    setError(null);
    try {
      await apiFetch(`/api/bureau/depots/${d.id}`, {
        method: 'DELETE',
        token,
      });
      setConfirmKey(null);
      setMessage(`Dépôt "${d.nom}" supprimé.`);
      await load();
    } catch (err) {
      setConfirmKey(null);
      setError(err instanceof Error ? err.message : 'Suppression impossible');
    }
  };

  const openNewTransfert = () => {
    const src = activeDepots.find((d) => d.est_principal === 1) || activeDepots[0];
    const dst = activeDepots.find((d) => d.id !== src?.id) || activeDepots[1] || src;
    setTrSourceId(src?.id || 0);
    setTrDestId(dst?.id || 0);
    setTrDate(new Date().toISOString().slice(0, 10));
    setTrObs('');
    const firstProd =
      produits.find((p) => getProduitStockDansDepot(p, src?.id || 0) > 0) || produits[0];
    setTrLignes(firstProd ? [{ produit_id: firstProd.id, quantite: 1 }] : []);
    setShowTransfertModal(true);
  };

  const submitTransfert = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    try {
      const lignesValides = trLignes.filter((l) => Number(l.quantite) > 0);
      if (
        trSourceId === trDestId ||
        !activeDepots.some((d) => d.id === trSourceId) ||
        !activeDepots.some((d) => d.id === trDestId)
      ) {
        setError('Sélectionnez un dépôt source et un dépôt destinataire différents.');
        return;
      }
      if (lignesValides.length === 0) {
        setError('Ajoutez au moins un article avec une quantité > 0.');
        return;
      }
      const res = await apiFetch<any>('/api/bureau/transferts-depots', {
        method: 'POST',
        token,
        body: JSON.stringify({
          depot_source_id: trSourceId,
          depot_dest_id: trDestId,
          date_transfert: trDate,
          observations: trObs,
          lignes: lignesValides,
        }),
      });
      setShowTransfertModal(false);
      setMessage(`Transfert ${res.numero} validé (${res.depot_source_nom} → ${res.depot_dest_nom}).`);
      setTab('transferts');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur transfert inter-dépôts');
    }
  };

  const annulerTransfert = async (t: any) => {
    setError(null);
    try {
      await apiFetch(`/api/bureau/transferts-depots/${t.id}/annuler`, {
        method: 'POST',
        token,
      });
      setConfirmKey(null);
      setMessage(`Transfert ${t.numero} annulé et stocks rétablis.`);
      await load();
    } catch (err) {
      setConfirmKey(null);
      setError(err instanceof Error ? err.message : 'Erreur annulation transfert');
    }
  };

  const stocksDepotFiltres = (selectedDepot?.stocks || []).filter(
    (s: any) =>
      !stockSearch ||
      (s.designation || '').toLowerCase().includes(stockSearch.toLowerCase()) ||
      (s.code || '').toLowerCase().includes(stockSearch.toLowerCase())
  );

  return (
    <>
      <div className="page-header">
        <div>
          <h2 className="page-title">
            <Warehouse size={20} strokeWidth={1.9} /> {" "}{translateStatic("Dépôts & Transferts Inter-Dépôts")}</h2>
          <p className="page-subtitle">
            {translateStatic("Gestion multi-entrepôts, stocks ventilés par dépôt et bons de transfert")}</p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn btn-muted" onClick={load}>
            <RefreshCw size={15} strokeWidth={1.8} /> {" "}{translateStatic("Actualiser")}</button>
          {canTransfer && activeDepots.length >= 2 && (
            <button className="btn btn-orange" onClick={openNewTransfert}>
              <ArrowLeftRight size={15} strokeWidth={1.8} /> {" "}{translateStatic("Nouveau Transfert")}</button>
          )}
          {canManage && (
            <button className="btn btn-green" onClick={openNewDepot}>
              {translateStatic("+ Nouveau Dépôt")}</button>
          )}
        </div>
      </div>

      {error && <div className="alert-box alert-error">{error}</div>}
      {message && <div className="alert-box alert-success">{message}</div>}

      <div className="kpi-grid">
        <div className="card">
          <div className="kpi-label">
            <Warehouse size={14} strokeWidth={1.8} /> {" "}{translateStatic("Dépôts Actifs")}</div>
          <div className="kpi-value" style={{ color: 'var(--accent)' }}>
            {activeDepots.length}{' '}
            <span style={{ fontSize: 13, color: 'var(--muted)' }}>/ {depots.length}</span>
          </div>
        </div>
        <div className="card">
          <div className="kpi-label">
            <Package size={14} strokeWidth={1.8} /> {" "}{translateStatic("Stock Global Cumulé")}</div>
          <div className="kpi-value" style={{ color: 'var(--green)' }}>
            {totalUnites.toLocaleString('fr-FR')} <span style={{ fontSize: 13 }}>{translateStatic("pcs")}</span>
          </div>
        </div>
        <div className="card">
          <div className="kpi-label">
            <Gem size={14} strokeWidth={1.8} /> {" "}{translateStatic("Valeur Totale Stock")}</div>
          <div className="kpi-value" style={{ color: 'var(--orange)' }}>
            {fmtDA(totalValeur)}
          </div>
        </div>
        <div className="card">
          <div className="kpi-label">
            <ArrowLeftRight size={14} strokeWidth={1.8} /> {" "}{translateStatic("Transferts Validés")}</div>
          <div className="kpi-value" style={{ color: 'var(--accent)' }}>
            {transfertsValides}
          </div>
        </div>
      </div>

      <div className="tabs">
        <button
          type="button"
          className={`tab-btn ${tab === 'depots' ? 'active' : ''}`}
          onClick={() => setTab('depots')}
        >
          <Warehouse size={15} strokeWidth={1.8} /> {" "}{translateStatic("Dépôts & Stocks (")}{depots.length})
        </button>
        <button
          type="button"
          className={`tab-btn ${tab === 'transferts' ? 'active' : ''}`}
          onClick={() => setTab('transferts')}
        >
          <ArrowLeftRight size={15} strokeWidth={1.8} /> {" "}{translateStatic("Transferts Inter-Dépôts (")}{transferts.length})
        </button>
      </div>

      {loading && <div className="page-subtitle">{translateStatic("Chargement...")}</div>}

      {tab === 'depots' && (
        <>
          <div className="table-wrap" style={{ marginBottom: 16 }}>
            <table>
              <thead>
                <tr>
                  <th>{translateStatic("Code")}</th>
                  <th>{translateStatic("Dépôt")}</th>
                  <th>{translateStatic("Responsable / Tél")}</th>
                  <th>{translateStatic("Rôle")}</th>
                  <th>{translateStatic("Statut")}</th>
                  <th>{translateStatic("Articles")}</th>
                  <th>{translateStatic("Stock Total")}</th>
                  <th>{translateStatic("Valeur (PMP)")}</th>
                  <th>{translateStatic("Actions")}</th>
                </tr>
              </thead>
              <tbody>
                {depots.map((d) => {
                  const isSel = selectedDepot?.id === d.id;
                  return (
                    <tr
                      key={d.id}
                      style={{
                        background: isSel ? 'rgba(59, 130, 246, 0.10)' : undefined,
                        opacity: d.actif === 0 ? 0.6 : 1,
                      }}
                    >
                      <td style={{ fontFamily: 'monospace', fontWeight: 700 }}>{d.code}</td>
                      <td>
                        <div style={{ fontWeight: 700 }}>{d.nom}</div>
                        {d.adresse && (
                          <div style={{ fontSize: 11, color: 'var(--muted)' }}>{d.adresse}</div>
                        )}
                      </td>
                      <td>
                        <div>{d.responsable || '—'}</div>
                        {d.tel && (
                          <div style={{ fontSize: 11, color: 'var(--muted)' }}>{d.tel}</div>
                        )}
                      </td>
                      <td>
                        {d.est_principal === 1 ? (
                          <span className="badge badge-blue">{translateStatic("⭐ Principal")}</span>
                        ) : (
                          <span className="badge badge-muted">{translateStatic("Secondaire")}</span>
                        )}
                      </td>
                      <td>
                        <span className={`badge ${d.actif === 1 ? 'badge-green' : 'badge-red'}`}>
                          {d.actif === 1 ? 'Actif' : 'Inactif'}
                        </span>
                      </td>
                      <td>{d.nb_produits} {" "}{translateStatic("réf.")}</td>
                      <td style={{ fontWeight: 700 }}>{d.total_unites} {" "}{translateStatic("pcs")}</td>
                      <td style={{ fontWeight: 700, color: 'var(--accent)' }}>
                        {fmtDA(d.valeur_stock)}
                      </td>
                      <td style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                        <button
                          className={`btn ${isSel ? '' : 'btn-muted'}`}
                          style={{ padding: '4px 8px', fontSize: 11 }}
                          onClick={() => setSelectedDepotId(d.id)}
                        >
                          {translateStatic("📦 Stocks")}</button>
                        {canManage && (
                          <>
                            <button
                              className="btn btn-muted"
                              style={{ padding: '4px 8px', fontSize: 11 }}
                              onClick={() => openEditDepot(d)}
                              title={translateStatic("Modifier")}
                            >
                              ✏
                            </button>
                            {d.est_principal !== 1 && (
                              <button
                                className="btn btn-muted"
                                style={{ padding: '4px 8px', fontSize: 11 }}
                                onClick={() => definirPrincipal(d)}
                                title={translateStatic("Définir comme dépôt principal")}
                              >
                                ⭐
                              </button>
                            )}
                            {d.est_principal !== 1 &&
                              (confirmKey === `dep-${d.id}` ? (
                                <>
                                  <button
                                    className="btn btn-red"
                                    style={{ padding: '4px 8px', fontSize: 11 }}
                                    onClick={() => supprimerDepot(d)}
                                  >
                                    {translateStatic("Confirmer")}</button>
                                  <button
                                    className="btn btn-muted"
                                    style={{ padding: '4px 8px', fontSize: 11 }}
                                    onClick={() => setConfirmKey(null)}
                                  >
                                    {translateStatic("Non")}</button>
                                </>
                              ) : (
                                <button
                                  className="btn btn-red"
                                  style={{ padding: '4px 8px', fontSize: 11 }}
                                  onClick={() => setConfirmKey(`dep-${d.id}`)}
                                  title={translateStatic("Supprimer")}
                                >
                                  🗑
                                </button>
                              ))}
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {selectedDepot && (
            <div className="card">
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 10,
                  marginBottom: 12,
                }}
              >
                <div>
                  <h3 style={{ margin: 0 }}>
                    {translateStatic("📦 Inventaire du Dépôt —")}{" "}{selectedDepot.nom} ({selectedDepot.code})
                  </h3>
                  <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>
                    {selectedDepot.nb_produits} {" "}{translateStatic("référence(s) ·")}{" "}{selectedDepot.total_unites} {" "}{translateStatic("pièces · Valeur")}{" "}{fmtDA(selectedDepot.valeur_stock)}
                  </div>
                </div>
                <input
                  className="input"
                  style={{ width: 250 }}
                  placeholder={translateStatic("Filtrer article par code ou nom...")}
                  value={stockSearch}
                  onChange={(e) => setStockSearch(e.target.value)}
                />
              </div>

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>{translateStatic("Code")}</th>
                      <th>{translateStatic("Désignation")}</th>
                      <th>{translateStatic("Unité")}</th>
                      <th>{translateStatic("Quantité en stock (pcs)")}</th>
                      <th>{translateStatic("Coût unitaire (PMP)")}</th>
                      <th>{translateStatic("Valeur")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stocksDepotFiltres.map((s: any) => (
                      <tr key={s.produit_id}>
                        <td style={{ fontFamily: 'monospace' }}>{s.code}</td>
                        <td style={{ fontWeight: 600 }}>{s.designation}</td>
                        <td>{s.unite}</td>
                        <td style={{ fontWeight: 700, color: 'var(--green)' }}>
                          {s.quantite} {" "}{translateStatic("pcs")}</td>
                        <td>{fmtDA(s.cout_unitaire)}</td>
                        <td style={{ fontWeight: 700 }}>{fmtDA(s.valeur)}</td>
                      </tr>
                    ))}
                    {stocksDepotFiltres.length === 0 && (
                      <tr>
                        <td colSpan={6} style={{ textAlign: 'center', color: 'var(--muted)' }}>
                          {translateStatic("Aucun article en stock dans ce dépôt.")}</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {tab === 'transferts' && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{translateStatic("Numéro")}</th>
                <th>{translateStatic("Date")}</th>
                <th>{translateStatic("Source → Destination")}</th>
                <th>{translateStatic("Articles")}</th>
                <th>{translateStatic("Quantité Totale")}</th>
                <th>{translateStatic("Valeur")}</th>
                <th>{translateStatic("Opérateur")}</th>
                <th>{translateStatic("Statut")}</th>
                <th>{translateStatic("Actions")}</th>
              </tr>
            </thead>
            <tbody>
              {transferts.map((t) => (
                <tr key={t.id} style={{ opacity: t.statut === 'Annulé' ? 0.6 : 1 }}>
                  <td style={{ fontWeight: 700 }}>{t.numero}</td>
                  <td>{t.date_transfert}</td>
                  <td>
                    <span className="badge badge-orange">{t.depot_source_nom}</span>
                    <span style={{ margin: '0 6px' }}>→</span>
                    <span className="badge badge-green">{t.depot_dest_nom}</span>
                  </td>
                  <td>{(t.lignes || []).length} {" "}{translateStatic("réf.")}</td>
                  <td style={{ fontWeight: 700 }}>{t.total_quantite} {" "}{translateStatic("pcs")}</td>
                  <td>{fmtDA(t.valeur_totale)}</td>
                  <td>{t.cree_par}</td>
                  <td>
                    <span
                      className={`badge ${
                        t.statut === 'Annulé' ? 'badge-red' : 'badge-green'
                      }`}
                    >
                      {t.statut}
                    </span>
                  </td>
                  <td style={{ display: 'flex', gap: 5, flexWrap: 'nowrap' }}>
                    <button
                      className="btn btn-muted"
                      style={{ padding: '4px 8px', fontSize: 11 }}
                      onClick={() => setDetailTr(t)}
                    >
                      {translateStatic("👁 Détail")}</button>
                    {canTransfer &&
                      t.statut !== 'Annulé' &&
                      (confirmKey === `tr-${t.id}` ? (
                        <>
                          <button
                            className="btn btn-red"
                            style={{ padding: '4px 8px', fontSize: 11 }}
                            onClick={() => annulerTransfert(t)}
                          >
                            {translateStatic("Confirmer")}</button>
                          <button
                            className="btn btn-muted"
                            style={{ padding: '4px 8px', fontSize: 11 }}
                            onClick={() => setConfirmKey(null)}
                          >
                            {translateStatic("Non")}</button>
                        </>
                      ) : (
                        <button
                          className="btn btn-orange"
                          style={{ padding: '4px 8px', fontSize: 11 }}
                          onClick={() => setConfirmKey(`tr-${t.id}`)}
                        >
                          {translateStatic("⛔ Annuler")}</button>
                      ))}
                  </td>
                </tr>
              ))}
              {transferts.length === 0 && (
                <tr>
                  <td colSpan={9} style={{ textAlign: 'center', color: 'var(--muted)' }}>
                    {translateStatic("Aucun transfert inter-dépôts enregistré.")}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Modal Créer / Modifier Dépôt */}
      {showDepotModal && (
        <div className="modal-backdrop">
          <div className="modal-panel" style={{ maxWidth: 500 }}>
            <h3 style={{ marginTop: 0 }}>
              {editingDepotId ? '✏ Modifier le Dépôt' : '🏭 Nouveau Dépôt / Magasin'}
            </h3>
            <form onSubmit={submitDepot} className="form-grid">
              <div className="form-field">
                <label>{translateStatic("Code (auto si vide)")}</label>
                <input
                  className="input"
                  value={depotForm.code}
                  onChange={(e) => setDepotForm({ ...depotForm, code: e.target.value })}
                  placeholder={translateStatic("DEP-002")}
                />
              </div>
              <div className="form-field">
                <label>{translateStatic("Nom du dépôt *")}</label>
                <input
                  className="input"
                  value={depotForm.nom}
                  onChange={(e) => setDepotForm({ ...depotForm, nom: e.target.value })}
                  placeholder={translateStatic("Magasin Comptoir / Annexe Nord")}
                  required
                />
              </div>
              <div className="form-field" style={{ gridColumn: '1 / -1' }}>
                <label>{translateStatic("Adresse")}</label>
                <input
                  className="input"
                  value={depotForm.adresse}
                  onChange={(e) => setDepotForm({ ...depotForm, adresse: e.target.value })}
                />
              </div>
              <div className="form-field">
                <label>{translateStatic("Responsable")}</label>
                <input
                  className="input"
                  value={depotForm.responsable}
                  onChange={(e) => setDepotForm({ ...depotForm, responsable: e.target.value })}
                />
              </div>
              <div className="form-field">
                <label>{translateStatic("Téléphone")}</label>
                <input
                  className="input"
                  value={depotForm.tel}
                  onChange={(e) => setDepotForm({ ...depotForm, tel: e.target.value })}
                />
              </div>
              <div className="form-field" style={{ gridColumn: '1 / -1', gap: 6 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={depotForm.est_principal}
                    onChange={(e) =>
                      setDepotForm({ ...depotForm, est_principal: e.target.checked })
                    }
                  />
                  {translateStatic("Définir comme dépôt principal par défaut")}</label>
                {editingDepotId && !depotForm.est_principal && (
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={depotForm.actif}
                      onChange={(e) => setDepotForm({ ...depotForm, actif: e.target.checked })}
                    />
                    {translateStatic("Dépôt actif")}</label>
                )}
              </div>
              <div
                style={{
                  gridColumn: '1 / -1',
                  display: 'flex',
                  justifyContent: 'flex-end',
                  gap: 8,
                }}
              >
                <button
                  type="button"
                  className="btn btn-muted"
                  onClick={() => setShowDepotModal(false)}
                >
                  {translateStatic("Annuler")}</button>
                <button type="submit" className="btn btn-green">
                  {translateStatic("💾 Enregistrer")}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Nouveau Transfert Inter-Dépôts */}
      {showTransfertModal && (
        <div className="modal-backdrop">
          <div className="modal-panel" style={{ maxWidth: 740 }}>
            <h3 style={{ marginTop: 0 }}>{translateStatic("🔄 Nouveau Transfert Inter-Dépôts")}</h3>
            <form
              onSubmit={submitTransfert}
              style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
            >
              <div className="form-grid">
                <div className="form-field">
                  <label>{translateStatic("Dépôt Source *")}</label>
                  <select
                    className="select"
                    value={trSourceId}
                    onChange={(e) => {
                      const sourceId = Number(e.target.value);
                      setTrSourceId(sourceId);
                      if (
                        trDestId === sourceId ||
                        !activeDepots.some((d) => d.id === trDestId && d.id !== sourceId)
                      ) {
                        setTrDestId(activeDepots.find((d) => d.id !== sourceId)?.id || 0);
                      }
                    }}
                  >
                    {activeDepots.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.nom} ({d.code}) — {d.total_unites} {" "}{translateStatic("pcs")}</option>
                    ))}
                  </select>
                </div>
                <div className="form-field">
                  <label>{translateStatic("Dépôt Destinataire *")}</label>
                  <select
                    className="select"
                    value={trDestId}
                    onChange={(e) => setTrDestId(Number(e.target.value))}
                  >
                    {activeDepots
                      .filter((d) => d.id !== trSourceId)
                      .map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.nom} ({d.code})
                        </option>
                      ))}
                  </select>
                </div>
                <div className="form-field">
                  <label>{translateStatic("Date")}</label>
                  <input
                    type="date"
                    className="input"
                    value={trDate}
                    onChange={(e) => setTrDate(e.target.value)}
                    required
                  />
                </div>
                <div className="form-field">
                  <label>{translateStatic("Observations")}</label>
                  <input
                    className="input"
                    value={trObs}
                    onChange={(e) => setTrObs(e.target.value)}
                    placeholder={translateStatic("Réapprovisionnement magasin...")}
                  />
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                  }}
                >
                  <strong style={{ fontSize: 13 }}>{translateStatic("Articles à transférer (en pièces)")}</strong>
                  <button
                    type="button"
                    className="btn btn-muted"
                    style={{ padding: '4px 10px', fontSize: 11 }}
                    onClick={() =>
                      produits[0] &&
                      setTrLignes([...trLignes, { produit_id: produits[0].id, quantite: 1 }])
                    }
                  >
                    {translateStatic("+ Ajouter ligne")}</button>
                </div>
                {trLignes.map((l, idx) => {
                  const pr = produits.find((p) => p.id === l.produit_id);
                  const dispoSrc = getProduitStockDansDepot(pr, trSourceId);
                  const insuffisant = l.quantite > dispoSrc;
                  return (
                    <div
                      key={idx}
                      style={{
                        display: 'grid',
                        gridTemplateColumns: '1fr 120px auto auto',
                        gap: 8,
                        alignItems: 'center',
                      }}
                    >
                      <select
                        className="select"
                        value={l.produit_id}
                        onChange={(e) => {
                          const copy = [...trLignes];
                          copy[idx].produit_id = Number(e.target.value);
                          setTrLignes(copy);
                        }}
                      >
                        {produits.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.designation} {" "}{translateStatic("(Source:")}{" "}{getProduitStockDansDepot(p, trSourceId)} {" "}{translateStatic("pcs)")}</option>
                        ))}
                      </select>
                      <input
                        type="number"
                        step="any"
                        min="0.01"
                        className="input"
                        value={l.quantite}
                        onChange={(e) => {
                          const copy = [...trLignes];
                          copy[idx].quantite = Number(e.target.value);
                          setTrLignes(copy);
                        }}
                        required
                      />
                      <span
                        style={{
                          fontSize: 11,
                          color: insuffisant ? 'var(--red)' : 'var(--muted)',
                          fontWeight: insuffisant ? 700 : 400,
                        }}
                      >
                        {translateStatic("Dispo:")}{" "}{dispoSrc} {" "}{translateStatic("pcs")}</span>
                      {trLignes.length > 1 && (
                        <button
                          type="button"
                          className="btn btn-red"
                          style={{ padding: '4px 8px' }}
                          onClick={() => setTrLignes(trLignes.filter((_, i) => i !== idx))}
                        >
                          ✕
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
                <button
                  type="button"
                  className="btn btn-muted"
                  onClick={() => setShowTransfertModal(false)}
                >
                  {translateStatic("Annuler")}</button>
                <button type="submit" className="btn btn-green">
                  {translateStatic("✅ Valider le Transfert")}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Détail Transfert */}
      {detailTr && (
        <div className="modal-backdrop">
          <div className="modal-panel" style={{ maxWidth: 620 }}>
            <h3 style={{ marginTop: 0 }}>{translateStatic("👁 Transfert —")}{" "}{detailTr.numero}</h3>
            <p style={{ color: 'var(--muted)', fontSize: 13 }}>
              {translateStatic("Date :")}{" "}<strong>{detailTr.date_transfert}</strong> ·{' '}
              <strong>{detailTr.depot_source_nom}</strong> →{' '}
              <strong>{detailTr.depot_dest_nom}</strong> {" "}{translateStatic("· Statut :")}{' '}
              <strong>{detailTr.statut}</strong>
            </p>
            <div className="table-wrap" style={{ marginBottom: 12 }}>
              <table>
                <thead>
                  <tr>
                    <th>{translateStatic("Produit")}</th>
                    <th>{translateStatic("Quantité")}</th>
                    <th>{translateStatic("Coût unitaire")}</th>
                    <th>{translateStatic("Valeur")}</th>
                  </tr>
                </thead>
                <tbody>
                  {(detailTr.lignes || []).map((l: any, i: number) => (
                    <tr key={i}>
                      <td>{l.designation}</td>
                      <td style={{ fontWeight: 700 }}>{l.quantite} {" "}{translateStatic("pcs")}</td>
                      <td>{fmtDA(l.cout_unitaire)}</td>
                      <td>{fmtDA(Number(l.quantite) * Number(l.cout_unitaire))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {detailTr.observations && (
              <p style={{ fontSize: 12, color: 'var(--muted)' }}>
                {translateStatic("Observations :")}{" "}{detailTr.observations}
              </p>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button className="btn" onClick={() => setDetailTr(null)}>
                {translateStatic("Fermer")}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

// ══════════════════════════════════════════════════════════════
// MULTI-CAISSES, SESSIONS & TRÉSORERIE
// ══════════════════════════════════════════════════════════════
export function CaissesPage({
  token,
  userRole,
}: {
  token: string;
  userRole?: string;
}) {
  const canManage =
    userRole === 'admin' || userRole === 'gestionnaire' || userRole === 'comptable';
  const canSession =
    userRole === 'admin' ||
    userRole === 'gestionnaire' ||
    userRole === 'comptable' ||
    userRole === 'caissier';

  const [caisses, setCaisses] = useState<any[]>([]);
  const [depots, setDepots] = useState<any[]>([]);
  const [sessions, setSessions] = useState<any[]>([]);
  const [mouvements, setMouvements] = useState<any[]>([]);
  const [transferts, setTransferts] = useState<any[]>([]);
  const [tab, setTab] = useState<'caisses' | 'journal' | 'transferts' | 'sessions'>('caisses');

  const [mvtCaisseFilter, setMvtCaisseFilter] = useState<string>('0');
  const [mvtSensFilter, setMvtSensFilter] = useState<string>('');
  const [mvtSearch, setMvtSearch] = useState<string>('');
  const [sessCaisseFilter, setSessCaisseFilter] = useState<string>('0');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [confirmDelId, setConfirmDelId] = useState<number | null>(null);

  // Modal Caisse
  const [showCaisseModal, setShowCaisseModal] = useState(false);
  const [editingCaisseId, setEditingCaisseId] = useState<number | null>(null);
  const [caisseForm, setCaisseForm] = useState({
    code: '',
    nom: '',
    type_caisse: 'comptoir',
    depot_id: '',
    solde_initial: '0',
    est_defaut: false,
    actif: true,
  });

  // Modal Ouverture Session
  const [ouvrirTarget, setOuvrirTarget] = useState<any>(null);
  const [fondInitialStr, setFondInitialStr] = useState('0');
  const [notesOuv, setNotesOuv] = useState('');

  // Modal Clôture Session
  const [cloturerTarget, setCloturerTarget] = useState<any>(null);
  const [comptageStr, setComptageStr] = useState('0');
  const [ajusterSolde, setAjusterSolde] = useState(true);
  const [notesFerm, setNotesFerm] = useState('');

  // Modal Opération Manuelle (Apport / Dépense)
  const [opTarget, setOpTarget] = useState<any>(null);
  const [opForm, setOpForm] = useState({
    sens: 'ENTREE' as 'ENTREE' | 'SORTIE',
    montant: '',
    mode: 'Espèces',
    tiers_nom: '',
    motif: '',
  });

  // Modal Transfert Inter-Caisses
  const [showTransfertModal, setShowTransfertModal] = useState(false);
  const [trForm, setTrForm] = useState({
    caisse_source_id: 0,
    caisse_dest_id: 0,
    date_transfert: new Date().toISOString().slice(0, 10),
    montant: '',
    mode: 'Espèces',
    reference: '',
    observations: '',
  });

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [cs, deps, sess, mvts, trs] = await Promise.all([
        apiFetch<any[]>('/api/bureau/caisses', { token }),
        apiFetch<any[]>('/api/bureau/depots', { token }).catch(() => []),
        apiFetch<any[]>('/api/bureau/caisses/sessions', { token }).catch(() => []),
        apiFetch<any[]>('/api/bureau/caisses/mouvements', { token }).catch(() => []),
        apiFetch<any[]>('/api/bureau/caisses/transferts', { token }).catch(() => []),
      ]);
      setCaisses(Array.isArray(cs) ? cs : []);
      setDepots(Array.isArray(deps) ? deps : []);
      setSessions(Array.isArray(sess) ? sess : []);
      setMouvements(Array.isArray(mvts) ? mvts : []);
      setTransferts(Array.isArray(trs) ? trs : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur chargement des caisses');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [token]);

  const activeCaisses = caisses.filter((c) => c.actif === 1);
  const totalTresorerie = activeCaisses.reduce((s, c) => s + Number(c.solde_actuel || 0), 0);
  const openSessionsCount = caisses.filter((c) => Boolean(c.session_ouverte)).length;

  const openNewCaisse = () => {
    setEditingCaisseId(null);
    setCaisseForm({
      code: '',
      nom: '',
      type_caisse: 'comptoir',
      depot_id: '',
      solde_initial: '0',
      est_defaut: false,
      actif: true,
    });
    setShowCaisseModal(true);
  };

  const openEditCaisse = (c: any) => {
    setEditingCaisseId(c.id);
    setCaisseForm({
      code: c.code || '',
      nom: c.nom || '',
      type_caisse: c.type_caisse || 'comptoir',
      depot_id: c.depot_id ? String(c.depot_id) : '',
      solde_initial: String(c.solde_initial ?? 0),
      est_defaut: c.est_defaut === 1,
      actif: c.actif !== 0,
    });
    setShowCaisseModal(true);
  };

  const submitCaisse = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    try {
      const payload = {
        code: caisseForm.code,
        nom: caisseForm.nom,
        type_caisse: caisseForm.type_caisse,
        depot_id: caisseForm.depot_id ? Number(caisseForm.depot_id) : null,
        solde_initial: Number(caisseForm.solde_initial || 0),
        est_defaut: caisseForm.est_defaut ? 1 : 0,
        actif: caisseForm.actif ? 1 : 0,
      };
      if (editingCaisseId) {
        await apiFetch(`/api/bureau/caisses/${editingCaisseId}`, {
          method: 'PUT',
          token,
          body: JSON.stringify(payload),
        });
        setMessage('Caisse mise à jour.');
      } else {
        await apiFetch('/api/bureau/caisses', {
          method: 'POST',
          token,
          body: JSON.stringify(payload),
        });
        setMessage('Nouvelle caisse créée.');
      }
      setShowCaisseModal(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur enregistrement caisse');
    }
  };

  const definirDefaut = async (c: any) => {
    setError(null);
    try {
      await apiFetch(`/api/bureau/caisses/${c.id}/defaut`, {
        method: 'POST',
        token,
      });
      setMessage(`"${c.nom}" définie comme caisse par défaut.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur');
    }
  };

  const supprimerCaisse = async (c: any) => {
    setError(null);
    try {
      await apiFetch(`/api/bureau/caisses/${c.id}`, {
        method: 'DELETE',
        token,
      });
      setConfirmDelId(null);
      setMessage(`Caisse "${c.nom}" supprimée.`);
      await load();
    } catch (err) {
      setConfirmDelId(null);
      setError(err instanceof Error ? err.message : 'Suppression impossible');
    }
  };

  const submitOuvrirSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ouvrirTarget) return;
    setError(null);
    try {
      const sess = await apiFetch<any>(`/api/bureau/caisses/${ouvrirTarget.id}/ouvrir`, {
        method: 'POST',
        token,
        body: JSON.stringify({
          fond_initial: Number(fondInitialStr || 0),
          notes_ouverture: notesOuv,
        }),
      });
      setOuvrirTarget(null);
      setMessage(`Session ${sess.numero} ouverte sur ${ouvrirTarget.nom}.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur ouverture session');
    }
  };

  const submitCloturerSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cloturerTarget?.session_ouverte) return;
    setError(null);
    try {
      const sess = await apiFetch<any>(
        `/api/bureau/caisses/sessions/${cloturerTarget.session_ouverte.id}/cloturer`,
        {
          method: 'POST',
          token,
          body: JSON.stringify({
            montant_comptage: Number(comptageStr || 0),
            ajuster_solde: ajusterSolde,
            notes_fermeture: notesFerm,
          }),
        }
      );
      setCloturerTarget(null);
      setMessage(
        `Session ${sess.numero} clôturée (Écart : ${Number(sess.ecart || 0) >= 0 ? '+' : ''}${fmtDA(sess.ecart || 0)}).`
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur clôture session');
    }
  };

  const submitOperation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!opTarget) return;
    setError(null);
    try {
      await apiFetch(`/api/bureau/caisses/${opTarget.id}/operation`, {
        method: 'POST',
        token,
        body: JSON.stringify({
          sens: opForm.sens,
          montant: Number(opForm.montant),
          mode: opForm.mode,
          tiers_nom: opForm.tiers_nom,
          motif: opForm.motif,
        }),
      });
      setOpTarget(null);
      setMessage(
        `${opForm.sens === 'ENTREE' ? 'Entrée' : 'Sortie'} de caisse enregistrée sur ${opTarget.nom}.`
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur opération caisse');
    }
  };

  const openTransfertModal = () => {
    const src = activeCaisses.find((c) => c.est_defaut === 1) || activeCaisses[0];
    const dst = activeCaisses.find((c) => c.id !== src?.id) || activeCaisses[1] || src;
    setTrForm({
      caisse_source_id: src?.id || 0,
      caisse_dest_id: dst?.id || 0,
      date_transfert: new Date().toISOString().slice(0, 10),
      montant: '',
      mode: 'Espèces',
      reference: '',
      observations: '',
    });
    setShowTransfertModal(true);
  };

  const submitTransfertCaisse = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await apiFetch<any>('/api/bureau/caisses/transferts', {
        method: 'POST',
        token,
        body: JSON.stringify({
          ...trForm,
          montant: Number(trForm.montant),
        }),
      });
      setShowTransfertModal(false);
      setMessage(
        `Transfert ${res.numero} validé (${res.caisse_source_nom} → ${res.caisse_dest_nom} · ${fmtDA(res.montant)}).`
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur transfert de fonds');
    }
  };

  const filteredMouvements = mouvements
    .filter((m) => mvtCaisseFilter === '0' || m.caisse_id === Number(mvtCaisseFilter))
    .filter((m) => !mvtSensFilter || m.sens === mvtSensFilter)
    .filter((m) => {
      const q = mvtSearch.trim().toLowerCase();
      if (!q) return true;
      return (
        (m.document_numero || '').toLowerCase().includes(q) ||
        (m.tiers_nom || '').toLowerCase().includes(q) ||
        (m.motif || '').toLowerCase().includes(q) ||
        (m.type_operation || '').toLowerCase().includes(q)
      );
    });

  const filteredSessions = sessions.filter(
    (s) => sessCaisseFilter === '0' || s.caisse_id === Number(sessCaisseFilter)
  );

  return (
    <>
      <div className="page-header">
        <div>
          <h2 className="page-title">
            <Landmark size={20} strokeWidth={1.9} /> {" "}{translateStatic("Multi-Caisses, Sessions & Trésorerie")}</h2>
          <p className="page-subtitle">
            {translateStatic("Caisses comptoir, coffre, banques, ouverture/clôture de caisse et journal de trésorerie")}</p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn btn-muted" onClick={load}>
            <RefreshCw size={15} strokeWidth={1.8} /> {" "}{translateStatic("Actualiser")}</button>
          {canManage && activeCaisses.length >= 2 && (
            <button className="btn btn-orange" onClick={openTransfertModal}>
              <ArrowLeftRight size={15} strokeWidth={1.8} /> {" "}{translateStatic("Transfert Inter-Caisses")}</button>
          )}
          {canManage && (
            <button className="btn btn-green" onClick={openNewCaisse}>
              {translateStatic("+ Nouvelle Caisse")}</button>
          )}
        </div>
      </div>

      {error && <div className="alert-box alert-error">{error}</div>}
      {message && <div className="alert-box alert-success">{message}</div>}

      <div className="kpi-grid">
        <div className="card">
          <div className="kpi-label">
            <Wallet size={14} strokeWidth={1.8} /> {" "}{translateStatic("Trésorerie Totale Active")}</div>
          <div className="kpi-value" style={{ color: 'var(--green)' }}>
            {fmtDA(totalTresorerie)}
          </div>
        </div>
        <div className="card">
          <div className="kpi-label">
            <Store size={14} strokeWidth={1.8} /> {" "}{translateStatic("Caisses Actives")}</div>
          <div className="kpi-value" style={{ color: 'var(--accent)' }}>
            {activeCaisses.length}{' '}
            <span style={{ fontSize: 13, color: 'var(--muted)' }}>/ {caisses.length}</span>
          </div>
        </div>
        <div className="card">
          <div className="kpi-label">
            <LockOpen size={14} strokeWidth={1.8} /> {" "}{translateStatic("Sessions Ouvertes")}</div>
          <div className="kpi-value" style={{ color: 'var(--orange)' }}>
            {openSessionsCount}
          </div>
        </div>
        <div className="card">
          <div className="kpi-label">
            <ArrowLeftRight size={14} strokeWidth={1.8} /> {" "}{translateStatic("Transferts de Fonds")}</div>
          <div className="kpi-value" style={{ color: 'var(--accent)' }}>
            {transferts.length}
          </div>
        </div>
      </div>

      <div className="tabs">
        <button
          type="button"
          className={`tab-btn ${tab === 'caisses' ? 'active' : ''}`}
          onClick={() => setTab('caisses')}
        >
          <Landmark size={15} strokeWidth={1.8} /> {" "}{translateStatic("Caisses & Sessions (")}{caisses.length})
        </button>
        <button
          type="button"
          className={`tab-btn ${tab === 'journal' ? 'active' : ''}`}
          onClick={() => setTab('journal')}
        >
          <BookOpen size={15} strokeWidth={1.8} /> {" "}{translateStatic("Journal de Trésorerie (")}{mouvements.length})
        </button>
        <button
          type="button"
          className={`tab-btn ${tab === 'transferts' ? 'active' : ''}`}
          onClick={() => setTab('transferts')}
        >
          {translateStatic("🔁 Transferts Inter-Caisses (")}{transferts.length})
        </button>
        <button
          type="button"
          className={`tab-btn ${tab === 'sessions' ? 'active' : ''}`}
          onClick={() => setTab('sessions')}
        >
          {translateStatic("🕒 Historique des Sessions (")}{sessions.length})
        </button>
      </div>

      {loading && <div className="page-subtitle">{translateStatic("Chargement...")}</div>}

      {tab === 'caisses' && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(330px, 1fr))',
            gap: 14,
          }}
        >
          {caisses.map((c) => {
            const typeMeta = TYPE_CAISSE_LABELS[c.type_caisse] || TYPE_CAISSE_LABELS.comptoir;
            const sess = c.session_ouverte;
            return (
              <div
                key={c.id}
                className="card"
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                  opacity: c.actif === 0 ? 0.65 : 1,
                  borderColor: sess ? 'var(--green)' : undefined,
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'flex-start',
                    gap: 8,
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
                      {c.code}
                      {c.depot_nom ? ` · 🏭 ${c.depot_nom}` : ''}
                    </div>
                    <h3 style={{ margin: '2px 0 0', fontSize: 16 }}>
                      {typeMeta.icon} {c.nom}
                    </h3>
                  </div>
                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    {c.est_defaut === 1 && <span className="badge badge-blue">{translateStatic("⭐ Défaut")}</span>}
                    <span className={`badge ${typeMeta.badge}`}>{typeMeta.label}</span>
                    {c.actif === 0 && <span className="badge badge-red">{translateStatic("Inactif")}</span>}
                  </div>
                </div>

                <div
                  style={{
                    background: 'var(--sidebar)',
                    border: '1px solid var(--border)',
                    borderRadius: 6,
                    padding: '10px 12px',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                  }}
                >
                  <div>
                    <div style={{ fontSize: 11, color: 'var(--muted)' }}>{translateStatic("Solde actuel")}</div>
                    <div
                      style={{
                        fontSize: 20,
                        fontWeight: 800,
                        color: c.solde_actuel > 0 ? 'var(--green)' : 'var(--text)',
                      }}
                    >
                      {fmtDA(c.solde_actuel)}
                    </div>
                  </div>
                  <div style={{ textAlign: 'right', fontSize: 11, color: 'var(--muted)' }}>
                    <div>{c.nb_mouvements || 0} {" "}{translateStatic("mouvement(s)")}</div>
                    <div>{translateStatic("Initial :")}{" "}{fmtDA(c.solde_initial)}</div>
                  </div>
                </div>

                {sess ? (
                  <div
                    className="alert-box alert-success"
                    style={{ marginBottom: 0, padding: '8px 10px', fontSize: 12 }}
                  >
                    <div style={{ fontWeight: 700 }}>
                      {translateStatic("🔓 Session ouverte —")}{" "}{sess.numero}
                    </div>
                    <div>
                      {translateStatic("Par")}{" "}{sess.utilisateur} {" "}{translateStatic("· Fond :")}{" "}{fmtDA(sess.fond_initial)}
                    </div>
                    <div>
                      {translateStatic("Entrées :")}{" "}<strong>+{fmtDA(sess.total_entrees)}</strong> {" "}{translateStatic("· Sorties :")}{' '}
                      <strong>-{fmtDA(sess.total_sorties)}</strong> {" "}{translateStatic("· Théorique :")}{' '}
                      <strong>{fmtDA(sess.solde_theorique)}</strong>
                    </div>
                  </div>
                ) : (
                  <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                    {translateStatic("🔒 Aucune session active (les encaissements restent possibles sur la caisse).")}</div>
                )}

                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 'auto' }}>
                  {canSession && c.actif === 1 && (
                    <>
                      {!sess ? (
                        <button
                          className="btn btn-green"
                          style={{ padding: '5px 9px', fontSize: 11 }}
                          onClick={() => {
                            setOuvrirTarget(c);
                            setFondInitialStr(String(c.solde_actuel || 0));
                            setNotesOuv('');
                          }}
                        >
                          {translateStatic("🔓 Ouvrir Session")}</button>
                      ) : (
                        <button
                          className="btn btn-orange"
                          style={{ padding: '5px 9px', fontSize: 11 }}
                          onClick={() => {
                            setCloturerTarget(c);
                            setComptageStr(String(sess.solde_theorique ?? c.solde_actuel ?? 0));
                            setAjusterSolde(true);
                            setNotesFerm('');
                          }}
                        >
                          {translateStatic("🔒 Clôturer Session")}</button>
                      )}
                      <button
                        className="btn btn-muted"
                        style={{ padding: '5px 9px', fontSize: 11 }}
                        onClick={() => {
                          setOpTarget(c);
                          setOpForm({
                            sens: 'ENTREE',
                            montant: '',
                            mode: 'Espèces',
                            tiers_nom: '',
                            motif: '',
                          });
                        }}
                      >
                        {translateStatic("➕➖ Opération")}</button>
                    </>
                  )}
                  <button
                    className="btn btn-muted"
                    style={{ padding: '5px 9px', fontSize: 11 }}
                    onClick={() => {
                      setMvtCaisseFilter(String(c.id));
                      setTab('journal');
                    }}
                  >
                    {translateStatic("📒 Journal")}</button>
                  {canManage && (
                    <>
                      <button
                        className="btn btn-muted"
                        style={{ padding: '5px 9px', fontSize: 11 }}
                        onClick={() => openEditCaisse(c)}
                        title={translateStatic("Modifier")}
                      >
                        ✏
                      </button>
                      {c.est_defaut !== 1 && (
                        <button
                          className="btn btn-muted"
                          style={{ padding: '5px 9px', fontSize: 11 }}
                          onClick={() => definirDefaut(c)}
                          title={translateStatic("Définir par défaut")}
                        >
                          ⭐
                        </button>
                      )}
                      {c.est_defaut !== 1 &&
                        !sess &&
                        (confirmDelId === c.id ? (
                          <>
                            <button
                              className="btn btn-red"
                              style={{ padding: '5px 9px', fontSize: 11 }}
                              onClick={() => supprimerCaisse(c)}
                            >
                              {translateStatic("Confirmer")}</button>
                            <button
                              className="btn btn-muted"
                              style={{ padding: '5px 9px', fontSize: 11 }}
                              onClick={() => setConfirmDelId(null)}
                            >
                              {translateStatic("Non")}</button>
                          </>
                        ) : (
                          <button
                            className="btn btn-red"
                            style={{ padding: '5px 9px', fontSize: 11 }}
                            onClick={() => setConfirmDelId(c.id)}
                            title={translateStatic("Supprimer")}
                          >
                            🗑
                          </button>
                        ))}
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {tab === 'journal' && (
        <>
          <div className="toolbar">
            <select
              className="select"
              value={mvtCaisseFilter}
              onChange={(e) => setMvtCaisseFilter(e.target.value)}
            >
              <option value="0">{translateStatic("Toutes les caisses")}</option>
              {caisses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nom} ({c.code})
                </option>
              ))}
            </select>
            <select
              className="select"
              value={mvtSensFilter}
              onChange={(e) => setMvtSensFilter(e.target.value)}
            >
              <option value="">{translateStatic("Entrées & Sorties")}</option>
              <option value="ENTREE">{translateStatic("Entrées uniquement")}</option>
              <option value="SORTIE">{translateStatic("Sorties uniquement")}</option>
            </select>
            <input
              className="input"
              style={{ width: 250 }}
              placeholder={translateStatic("Rechercher N°, tiers, motif, opération...")}
              value={mvtSearch}
              onChange={(e) => setMvtSearch(e.target.value)}
            />
            <span style={{ color: 'var(--muted)' }}>
              {filteredMouvements.length} {" "}{translateStatic("mouvement(s)")}</span>
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{translateStatic("Horodatage")}</th>
                  <th>{translateStatic("Caisse")}</th>
                  <th>{translateStatic("Sens")}</th>
                  <th>{translateStatic("Opération")}</th>
                  <th>{translateStatic("Document")}</th>
                  <th>{translateStatic("Tiers / Motif")}</th>
                  <th>{translateStatic("Mode")}</th>
                  <th>{translateStatic("Montant")}</th>
                  <th>{translateStatic("Solde Après")}</th>
                  <th>{translateStatic("Opérateur")}</th>
                </tr>
              </thead>
              <tbody>
                {filteredMouvements.map((m) => (
                  <tr key={m.id}>
                    <td>{m.date_mouvement}</td>
                    <td style={{ fontWeight: 600 }}>{m.caisse_nom}</td>
                    <td>
                      <span
                        className={`badge ${
                          m.sens === 'ENTREE' ? 'badge-green' : 'badge-red'
                        }`}
                      >
                        {m.sens === 'ENTREE' ? '▲ Entrée' : '▼ Sortie'}
                      </span>
                    </td>
                    <td>
                      <span className="badge badge-blue">{m.type_operation}</span>
                    </td>
                    <td>{m.document_numero || '—'}</td>
                    <td>
                      <div>{m.tiers_nom || '—'}</div>
                      {m.motif && (
                        <div style={{ fontSize: 11, color: 'var(--muted)' }}>{m.motif}</div>
                      )}
                    </td>
                    <td>{m.mode}</td>
                    <td
                      style={{
                        fontWeight: 700,
                        color: m.sens === 'ENTREE' ? 'var(--green)' : 'var(--red)',
                      }}
                    >
                      {m.sens === 'ENTREE' ? '+' : '-'}
                      {fmtDA(m.montant)}
                    </td>
                    <td style={{ fontWeight: 700 }}>{fmtDA(m.solde_apres)}</td>
                    <td>{m.utilisateur}</td>
                  </tr>
                ))}
                {filteredMouvements.length === 0 && (
                  <tr>
                    <td colSpan={10} style={{ textAlign: 'center', color: 'var(--muted)' }}>
                      {translateStatic("Aucun mouvement de caisse enregistré.")}</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {tab === 'transferts' && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{translateStatic("Numéro")}</th>
                <th>{translateStatic("Date")}</th>
                <th>{translateStatic("Caisse Source → Destination")}</th>
                <th>{translateStatic("Mode")}</th>
                <th>{translateStatic("Référence")}</th>
                <th>{translateStatic("Montant")}</th>
                <th>{translateStatic("Observations")}</th>
                <th>{translateStatic("Opérateur")}</th>
              </tr>
            </thead>
            <tbody>
              {transferts.map((t) => (
                <tr key={t.id}>
                  <td style={{ fontWeight: 700 }}>{t.numero}</td>
                  <td>{t.date_transfert}</td>
                  <td>
                    <span className="badge badge-orange">{t.caisse_source_nom}</span>
                    <span style={{ margin: '0 6px' }}>→</span>
                    <span className="badge badge-green">{t.caisse_dest_nom}</span>
                  </td>
                  <td>{t.mode}</td>
                  <td>{t.reference || '—'}</td>
                  <td style={{ fontWeight: 700, color: 'var(--accent)' }}>{fmtDA(t.montant)}</td>
                  <td>{t.observations || '—'}</td>
                  <td>{t.utilisateur}</td>
                </tr>
              ))}
              {transferts.length === 0 && (
                <tr>
                  <td colSpan={8} style={{ textAlign: 'center', color: 'var(--muted)' }}>
                    {translateStatic("Aucun transfert inter-caisses enregistré.")}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'sessions' && (
        <>
          <div className="toolbar">
            <select
              className="select"
              value={sessCaisseFilter}
              onChange={(e) => setSessCaisseFilter(e.target.value)}
            >
              <option value="0">{translateStatic("Toutes les caisses")}</option>
              {caisses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nom} ({c.code})
                </option>
              ))}
            </select>
            <span style={{ color: 'var(--muted)' }}>{filteredSessions.length} {" "}{translateStatic("session(s)")}</span>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>{translateStatic("N° Session")}</th>
                  <th>{translateStatic("Caisse")}</th>
                  <th>{translateStatic("Ouverture")}</th>
                  <th>{translateStatic("Fermeture")}</th>
                  <th>{translateStatic("Fond Initial")}</th>
                  <th>{translateStatic("Entrées / Sorties")}</th>
                  <th>{translateStatic("Théorique")}</th>
                  <th>{translateStatic("Compté")}</th>
                  <th>{translateStatic("Écart")}</th>
                  <th>{translateStatic("Statut")}</th>
                </tr>
              </thead>
              <tbody>
                {filteredSessions.map((s) => {
                  const ecart = Number(s.ecart || 0);
                  return (
                    <tr key={s.id}>
                      <td style={{ fontWeight: 700 }}>{s.numero}</td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{s.caisse_nom}</div>
                        <div style={{ fontSize: 11, color: 'var(--muted)' }}>{s.utilisateur}</div>
                      </td>
                      <td>{s.date_ouverture}</td>
                      <td>{s.date_fermeture || '—'}</td>
                      <td>{fmtDA(s.fond_initial)}</td>
                      <td style={{ fontSize: 12 }}>
                        <span style={{ color: 'var(--green)' }}>+{fmtDA(s.total_entrees)}</span> /{' '}
                        <span style={{ color: 'var(--red)' }}>-{fmtDA(s.total_sorties)}</span>
                      </td>
                      <td style={{ fontWeight: 700 }}>{fmtDA(s.solde_theorique)}</td>
                      <td>
                        {s.montant_comptage !== null && s.montant_comptage !== undefined
                          ? fmtDA(s.montant_comptage)
                          : '—'}
                      </td>
                      <td
                        style={{
                          fontWeight: 700,
                          color:
                            s.ecart === null || s.ecart === undefined
                              ? 'var(--muted)'
                              : Math.abs(ecart) < 0.01
                                ? 'var(--green)'
                                : ecart < 0
                                  ? 'var(--red)'
                                  : 'var(--orange)',
                        }}
                      >
                        {s.ecart !== null && s.ecart !== undefined
                          ? `${ecart > 0 ? '+' : ''}${fmtDA(ecart)}`
                          : '—'}
                      </td>
                      <td>
                        <span
                          className={`badge ${
                            s.statut === 'Ouverte' ? 'badge-green' : 'badge-blue'
                          }`}
                        >
                          {s.statut}
                        </span>
                      </td>
                    </tr>
                  );
                })}
                {filteredSessions.length === 0 && (
                  <tr>
                    <td colSpan={10} style={{ textAlign: 'center', color: 'var(--muted)' }}>
                      {translateStatic("Aucune session enregistrée.")}</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* Modal Créer / Modifier Caisse */}
      {showCaisseModal && (
        <div className="modal-backdrop">
          <div className="modal-panel" style={{ maxWidth: 500 }}>
            <h3 style={{ marginTop: 0 }}>
              {editingCaisseId ? '✏ Modifier la Caisse' : '💰 Nouvelle Caisse / Compte'}
            </h3>
            <form onSubmit={submitCaisse} className="form-grid">
              <div className="form-field">
                <label>{translateStatic("Code (auto si vide)")}</label>
                <input
                  className="input"
                  value={caisseForm.code}
                  onChange={(e) => setCaisseForm({ ...caisseForm, code: e.target.value })}
                  placeholder={translateStatic("CAI-002 / BNQ-002")}
                />
              </div>
              <div className="form-field">
                <label>{translateStatic("Nom de la caisse *")}</label>
                <input
                  className="input"
                  value={caisseForm.nom}
                  onChange={(e) => setCaisseForm({ ...caisseForm, nom: e.target.value })}
                  placeholder={translateStatic("Caisse Comptoir 2 / Banque BNA")}
                  required
                />
              </div>
              <div className="form-field">
                <label>{translateStatic("Type de caisse")}</label>
                <select
                  className="select"
                  value={caisseForm.type_caisse}
                  onChange={(e) => setCaisseForm({ ...caisseForm, type_caisse: e.target.value })}
                >
                  <option value="comptoir">{translateStatic("🖥️ Caisse Comptoir (POS)")}</option>
                  <option value="especes">{translateStatic("💵 Caisse Espèces")}</option>
                  <option value="coffre">{translateStatic("🔐 Coffre Fort")}</option>
                  <option value="banque">{translateStatic("🏦 Compte Bancaire")}</option>
                </select>
              </div>
              <div className="form-field">
                <label>{translateStatic("Dépôt associé (optionnel)")}</label>
                <select
                  className="select"
                  value={caisseForm.depot_id}
                  onChange={(e) => setCaisseForm({ ...caisseForm, depot_id: e.target.value })}
                >
                  <option value="">{translateStatic("— Aucun (Transverse) —")}</option>
                  {depots.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.nom} ({d.code})
                    </option>
                  ))}
                </select>
              </div>
              {!editingCaisseId && (
                <div className="form-field" style={{ gridColumn: '1 / -1' }}>
                  <label>{translateStatic("Solde initial d'ouverture (DA)")}</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    className="input"
                    value={caisseForm.solde_initial}
                    onChange={(e) =>
                      setCaisseForm({ ...caisseForm, solde_initial: e.target.value })
                    }
                  />
                </div>
              )}
              <div className="form-field" style={{ gridColumn: '1 / -1', gap: 6 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={caisseForm.est_defaut}
                    onChange={(e) =>
                      setCaisseForm({ ...caisseForm, est_defaut: e.target.checked })
                    }
                  />
                  {translateStatic("Définir comme caisse par défaut")}</label>
                {editingCaisseId && !caisseForm.est_defaut && (
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={caisseForm.actif}
                      onChange={(e) => setCaisseForm({ ...caisseForm, actif: e.target.checked })}
                    />
                    {translateStatic("Caisse active")}</label>
                )}
              </div>
              <div
                style={{
                  gridColumn: '1 / -1',
                  display: 'flex',
                  justifyContent: 'flex-end',
                  gap: 8,
                }}
              >
                <button
                  type="button"
                  className="btn btn-muted"
                  onClick={() => setShowCaisseModal(false)}
                >
                  {translateStatic("Annuler")}</button>
                <button type="submit" className="btn btn-green">
                  {translateStatic("💾 Enregistrer")}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Ouvrir Session */}
      {ouvrirTarget && (
        <div className="modal-backdrop">
          <div className="modal-panel" style={{ maxWidth: 440 }}>
            <h3 style={{ marginTop: 0 }}>{translateStatic("🔓 Ouvrir Session —")}{" "}{ouvrirTarget.nom}</h3>
            <p style={{ fontSize: 12, color: 'var(--muted)' }}>
              {translateStatic("Solde actuel enregistré :")}{" "}<strong>{fmtDA(ouvrirTarget.solde_actuel)}</strong>
            </p>
            <form
              onSubmit={submitOuvrirSession}
              style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
            >
              <div className="form-field">
                <label>{translateStatic("Fond de caisse initial compté (DA)")}</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  className="input"
                  value={fondInitialStr}
                  onChange={(e) => setFondInitialStr(e.target.value)}
                  required
                />
              </div>
              <div className="form-field">
                <label>{translateStatic("Notes d'ouverture (optionnel)")}</label>
                <input
                  className="input"
                  value={notesOuv}
                  onChange={(e) => setNotesOuv(e.target.value)}
                  placeholder={translateStatic("Prise de poste matin...")}
                />
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-muted"
                  onClick={() => setOuvrirTarget(null)}
                >
                  {translateStatic("Annuler")}</button>
                <button type="submit" className="btn btn-green">
                  {translateStatic("🔓 Ouvrir la Session")}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Clôturer Session */}
      {cloturerTarget?.session_ouverte && (() => {
        const s = cloturerTarget.session_ouverte;
        const theorique = Number(s.solde_theorique || 0);
        const compte = Number(comptageStr || 0);
        const ecart = Number((compte - theorique).toFixed(2));
        return (
          <div className="modal-backdrop">
            <div className="modal-panel" style={{ maxWidth: 480 }}>
              <h3 style={{ marginTop: 0 }}>
                {translateStatic("🔒 Clôturer Session")}{" "}{s.numero} — {cloturerTarget.nom}
              </h3>
              <div
                className="card"
                style={{
                  background: 'var(--sidebar)',
                  marginBottom: 12,
                  fontSize: 13,
                  display: 'grid',
                  gap: 6,
                }}
              >
                <div>{translateStatic("Fond initial :")}{" "}<strong>{fmtDA(s.fond_initial)}</strong></div>
                <div style={{ color: 'var(--green)' }}>
                  {translateStatic("Total Entrées :")}{" "}<strong>+{fmtDA(s.total_entrees)}</strong>
                </div>
                <div style={{ color: 'var(--red)' }}>
                  {translateStatic("Total Sorties :")}{" "}<strong>-{fmtDA(s.total_sorties)}</strong>
                </div>
                <div style={{ borderTop: '1px solid var(--border)', paddingTop: 6, fontSize: 15 }}>
                  {translateStatic("Solde Théorique Attendu :")}{' '}
                  <strong style={{ color: 'var(--accent)' }}>{fmtDA(theorique)}</strong>
                </div>
              </div>
              <form
                onSubmit={submitCloturerSession}
                style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
              >
                <div className="form-field">
                  <label>{translateStatic("Montant réel compté en caisse (DA) *")}</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    className="input"
                    value={comptageStr}
                    onChange={(e) => setComptageStr(e.target.value)}
                    required
                  />
                </div>
                <div
                  className={`alert-box ${
                    Math.abs(ecart) < 0.01
                      ? 'alert-success'
                      : ecart < 0
                        ? 'alert-error'
                        : 'alert-warn'
                  }`}
                  style={{ marginBottom: 0, fontSize: 13 }}
                >
                  {translateStatic("Écart calculé :")}{' '}
                  <strong>
                    {ecart > 0 ? '+' : ''}
                    {fmtDA(ecart)}
                  </strong>{' '}
                  {Math.abs(ecart) < 0.01
                    ? '(Caisse juste)'
                    : ecart < 0
                      ? '(Manquant en caisse)'
                      : '(Excédent en caisse)'}
                </div>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12 }}>
                  <input
                    type="checkbox"
                    checked={ajusterSolde}
                    onChange={(e) => setAjusterSolde(e.target.checked)}
                  />
                  {translateStatic("Régulariser le solde de la caisse sur le montant compté")}</label>
                <div className="form-field">
                  <label>{translateStatic("Notes de clôture")}</label>
                  <input
                    className="input"
                    value={notesFerm}
                    onChange={(e) => setNotesFerm(e.target.value)}
                    placeholder={translateStatic("Billets contrôlés, fin de service...")}
                  />
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-muted"
                    onClick={() => setCloturerTarget(null)}
                  >
                    {translateStatic("Annuler")}</button>
                  <button type="submit" className="btn btn-orange">
                    {translateStatic("🔒 Clôturer définitivement")}</button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* Modal Opération Manuelle (Apport / Dépense) */}
      {opTarget && (
        <div className="modal-backdrop">
          <div className="modal-panel" style={{ maxWidth: 460 }}>
            <h3 style={{ marginTop: 0 }}>
              {translateStatic("➕➖ Opération de Caisse —")}{" "}{opTarget.nom}
            </h3>
            <p style={{ fontSize: 12, color: 'var(--muted)' }}>
              {translateStatic("Solde disponible :")}{" "}<strong>{fmtDA(opTarget.solde_actuel)}</strong>
            </p>
            <form
              onSubmit={submitOperation}
              style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
            >
              <div className="form-grid">
                <div className="form-field">
                  <label>{translateStatic("Type d'opération")}</label>
                  <select
                    className="select"
                    value={opForm.sens}
                    onChange={(e) =>
                      setOpForm({ ...opForm, sens: e.target.value as 'ENTREE' | 'SORTIE' })
                    }
                  >
                    <option value="ENTREE">{translateStatic("▲ Entrée / Apport de fonds")}</option>
                    <option value="SORTIE">{translateStatic("▼ Sortie / Dépense / Retrait")}</option>
                  </select>
                </div>
                <div className="form-field">
                  <label>{translateStatic("Montant (DA) *")}</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    className="input"
                    value={opForm.montant}
                    onChange={(e) => setOpForm({ ...opForm, montant: e.target.value })}
                    required
                  />
                </div>
                <div className="form-field">
                  <label>{translateStatic("Mode")}</label>
                  <select
                    className="select"
                    value={opForm.mode}
                    onChange={(e) => setOpForm({ ...opForm, mode: e.target.value })}
                  >
                    <option value="Espèces">{translateStatic("Espèces")}</option>
                    <option value="Chèque">{translateStatic("Chèque")}</option>
                    <option value="Virement">{translateStatic("Virement")}</option>
                    <option value="Carte">{translateStatic("Carte / TPE")}</option>
                  </select>
                </div>
                <div className="form-field">
                  <label>{translateStatic("Tiers / Bénéficiaire")}</label>
                  <input
                    className="input"
                    value={opForm.tiers_nom}
                    onChange={(e) => setOpForm({ ...opForm, tiers_nom: e.target.value })}
                    placeholder={translateStatic("Optionnel")}
                  />
                </div>
              </div>
              <div className="form-field">
                <label>{translateStatic("Motif *")}</label>
                <input
                  className="input"
                  value={opForm.motif}
                  onChange={(e) => setOpForm({ ...opForm, motif: e.target.value })}
                  placeholder={
                    opForm.sens === 'ENTREE'
                      ? 'Apport fond de monnaie...'
                      : 'Frais transport, fournitures...'
                  }
                  required
                />
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" className="btn btn-muted" onClick={() => setOpTarget(null)}>
                  {translateStatic("Annuler")}</button>
                <button
                  type="submit"
                  className={`btn ${opForm.sens === 'ENTREE' ? 'btn-green' : 'btn-orange'}`}
                >
                  {translateStatic("Valider l'opération")}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Transfert Inter-Caisses */}
      {showTransfertModal && (
        <div className="modal-backdrop">
          <div className="modal-panel" style={{ maxWidth: 500 }}>
            <h3 style={{ marginTop: 0 }}>{translateStatic("🔁 Transfert Inter-Caisses (Virement de fonds)")}</h3>
            <form onSubmit={submitTransfertCaisse} className="form-grid">
              <div className="form-field">
                <label>{translateStatic("Caisse Source *")}</label>
                <select
                  className="select"
                  value={trForm.caisse_source_id}
                  onChange={(e) =>
                    setTrForm({ ...trForm, caisse_source_id: Number(e.target.value) })
                  }
                >
                  {activeCaisses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nom} {" "}{translateStatic("— Solde :")}{" "}{fmtDA(c.solde_actuel)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="form-field">
                <label>{translateStatic("Caisse Destinataire *")}</label>
                <select
                  className="select"
                  value={trForm.caisse_dest_id}
                  onChange={(e) =>
                    setTrForm({ ...trForm, caisse_dest_id: Number(e.target.value) })
                  }
                >
                  {activeCaisses
                    .filter((c) => c.id !== trForm.caisse_source_id)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nom} {" "}{translateStatic("— Solde :")}{" "}{fmtDA(c.solde_actuel)}
                      </option>
                    ))}
                </select>
              </div>
              <div className="form-field">
                <label>{translateStatic("Date")}</label>
                <input
                  type="date"
                  className="input"
                  value={trForm.date_transfert}
                  onChange={(e) => setTrForm({ ...trForm, date_transfert: e.target.value })}
                  required
                />
              </div>
              <div className="form-field">
                <label>{translateStatic("Montant (DA) *")}</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  className="input"
                  value={trForm.montant}
                  onChange={(e) => setTrForm({ ...trForm, montant: e.target.value })}
                  required
                />
              </div>
              <div className="form-field">
                <label>{translateStatic("Mode")}</label>
                <select
                  className="select"
                  value={trForm.mode}
                  onChange={(e) => setTrForm({ ...trForm, mode: e.target.value })}
                >
                  <option value="Espèces">{translateStatic("Espèces")}</option>
                  <option value="Virement">{translateStatic("Virement")}</option>
                  <option value="Chèque">{translateStatic("Chèque")}</option>
                  <option value="Remise en banque">{translateStatic("Remise en banque")}</option>
                </select>
              </div>
              <div className="form-field">
                <label>{translateStatic("Référence")}</label>
                <input
                  className="input"
                  value={trForm.reference}
                  onChange={(e) => setTrForm({ ...trForm, reference: e.target.value })}
                  placeholder={translateStatic("Bordereau...")}
                />
              </div>
              <div className="form-field" style={{ gridColumn: '1 / -1' }}>
                <label>{translateStatic("Observations")}</label>
                <input
                  className="input"
                  value={trForm.observations}
                  onChange={(e) => setTrForm({ ...trForm, observations: e.target.value })}
                  placeholder={translateStatic("Versement recette comptoir vers coffre...")}
                />
              </div>
              <div
                style={{
                  gridColumn: '1 / -1',
                  display: 'flex',
                  justifyContent: 'flex-end',
                  gap: 8,
                }}
              >
                <button
                  type="button"
                  className="btn btn-muted"
                  onClick={() => setShowTransfertModal(false)}
                >
                  {translateStatic("Annuler")}</button>
                <button type="submit" className="btn btn-green">
                  {translateStatic("✅ Transférer les fonds")}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
