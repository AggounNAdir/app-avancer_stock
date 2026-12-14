import { translateStatic } from '../i18n.tsx';
import React, { useEffect, useState } from 'react';
import {
  CreditCard,
  Package,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Truck,
  UserCheck,
} from 'lucide-react';
import { apiFetch, fmtDA } from '../api.ts';

export function VendeursPage({ token }: { token: string }) {
  const [vendeurs, setVendeurs] = useState<any[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [fiche, setFiche] = useState<any>(null);
  const [ficheTab, setFicheTab] = useState<
    'camion' | 'chargements' | 'dechargements' | 'versements'
  >('camion');
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const [showVendeurModal, setShowVendeurModal] = useState(false);
  const [editingVendeur, setEditingVendeur] = useState<any>(null);
  const [vForm, setVForm] = useState({ code: '', nom: '', tel: '', password: '' });

  const [showVersModal, setShowVersModal] = useState(false);
  const [caisses, setCaisses] = useState<any[]>([]);
  const [depots, setDepots] = useState<any[]>([]);
  const [versForm, setVersForm] = useState({
    montant: '',
    mode: 'Espèces',
    caisse_id: 0,
    reference: '',
    observations: '',
  });

  const [showDechargeModal, setShowDechargeModal] = useState(false);
  const [dechargeDepotId, setDechargeDepotId] = useState<number>(0);
  const [dechargeLignes, setDechargeLignes] = useState<
    { produit_id: number; designation: string; theorique_pieces: number; reel_pieces: number }[]
  >([]);
  const [dechargeObs, setDechargeObs] = useState('');

  const load = async () => {
    setError(null);
    try {
      const [list, caiss, deps] = await Promise.all([
        apiFetch<any[]>('/api/bureau/vendeurs', { token }),
        apiFetch<any[]>('/api/bureau/caisses', { token }).catch(() => []),
        apiFetch<any[]>('/api/bureau/depots', { token }).catch(() => []),
      ]);
      setVendeurs(list);
      const actifsCaiss = (Array.isArray(caiss) ? caiss : []).filter((c) => c.actif === 1);
      const actifsDeps = (Array.isArray(deps) ? deps : []).filter((d) => d.actif === 1);
      setCaisses(actifsCaiss);
      setDepots(actifsDeps);
      const defC = actifsCaiss.find((c) => c.est_defaut === 1) || actifsCaiss[0];
      const defD = actifsDeps.find((d) => d.est_principal === 1) || actifsDeps[0];
      if (defC) setVersForm((prev) => ({ ...prev, caisse_id: prev.caisse_id || defC.id }));
      if (defD) setDechargeDepotId((prev) => prev || defD.id);
      const target = selectedId || list[0]?.id || null;
      if (target) {
        setSelectedId(target);
        setFiche(await apiFetch(`/api/bureau/vendeurs/${target}/fiche`, { token }));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur chargement');
    }
  };

  useEffect(() => {
    load();
  }, [token]);

  const selectVendeur = async (id: number) => {
    setSelectedId(id);
    try {
      setFiche(await apiFetch(`/api/bureau/vendeurs/${id}/fiche`, { token }));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur fiche vendeur');
    }
  };

  const submitVendeur = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingVendeur) {
        await apiFetch(`/api/bureau/vendeurs/${editingVendeur.id}`, {
          method: 'PUT',
          token,
          body: JSON.stringify(vForm),
        });
        setMessage('Vendeur mis à jour.');
      } else {
        await apiFetch('/api/bureau/vendeurs', {
          method: 'POST',
          token,
          body: JSON.stringify(vForm),
        });
        setMessage('Vendeur créé.');
      }
      setShowVendeurModal(false);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur vendeur');
    }
  };

  const toggleActif = async (v: any) => {
    try {
      await apiFetch(`/api/bureau/vendeurs/${v.id}`, {
        method: 'PUT',
        token,
        body: JSON.stringify({ actif: v.actif ? 0 : 1 }),
      });
      setMessage(v.actif ? 'Vendeur désactivé.' : 'Vendeur réactivé.');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur');
    }
  };

  const submitVersementVendeur = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId) return;
    try {
      await apiFetch('/api/bureau/versements-unifies', {
        method: 'POST',
        token,
        body: JSON.stringify({
          type: 'vendeur',
          tiers_id: selectedId,
          montant: Number(versForm.montant),
          mode: versForm.mode,
          caisse_id: versForm.caisse_id || undefined,
          reference: versForm.reference,
          observations: versForm.observations,
        }),
      });
      setShowVersModal(false);
      setMessage('Versement vendeur enregistré.');
      await selectVendeur(selectedId);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur versement');
    }
  };

  const annulerVersementVendeur = async (id: number) => {
    try {
      await apiFetch(`/api/bureau/versements-vendeurs/${id}/annuler`, {
        method: 'POST',
        token,
      });
      setMessage('Versement vendeur annulé.');
      if (selectedId) await selectVendeur(selectedId);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur');
    }
  };

  const openDecharge = () => {
    const items = (fiche?.stock_camion || []).filter((s: any) => s.quantite_pieces > 0);
    setDechargeLignes(
      items.map((s: any) => ({
        produit_id: s.produit_id,
        designation: s.designation,
        theorique_pieces: s.quantite_pieces,
        reel_pieces: s.quantite_pieces,
      }))
    );
    setDechargeObs('');
    setShowDechargeModal(true);
  };

  const submitDecharge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId) return;
    try {
      await apiFetch('/api/bureau/dechargements', {
        method: 'POST',
        token,
        body: JSON.stringify({
          vendeur_id: selectedId,
          depot_id: dechargeDepotId || undefined,
          observations: dechargeObs,
          lignes: dechargeLignes,
        }),
      });
      setShowDechargeModal(false);
      setMessage('Demande de déchargement créée (en attente de validation).');
      await selectVendeur(selectedId);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur déchargement');
    }
  };

  return (
    <>
      <div className="page-header">
        <div>
          <h2 className="page-title">
            <UserCheck size={20} strokeWidth={1.9} /> {" "}{translateStatic("Vendeurs & Fiche Tournée")}</h2>
          <p className="page-subtitle">
            {translateStatic("Gestion des vendeurs, accès portail, stock camion, déchargements et versements recette.")}</p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            className="btn btn-green"
            onClick={() => {
              setEditingVendeur(null);
              setVForm({ code: '', nom: '', tel: '', password: '' });
              setShowVendeurModal(true);
            }}
          >
            <Plus size={15} strokeWidth={1.8} /> {" "}{translateStatic("Nouveau Vendeur")}</button>
          <button className="btn btn-muted" onClick={() => window.print()}>
            <Printer size={15} strokeWidth={1.8} /> {" "}{translateStatic("Imprimer la situation")}</button>
        </div>
      </div>

      {error && <div className="alert-box alert-error">{error}</div>}
      {message && <div className="alert-box alert-success">{message}</div>}

      <div className="table-wrap" style={{ marginBottom: 16 }}>
        <table>
          <thead>
            <tr>
              <th>{translateStatic("Code")}</th>
              <th>{translateStatic("Nom")}</th>
              <th>{translateStatic("Téléphone")}</th>
              <th>{translateStatic("CA Réalisé")}</th>
              <th>{translateStatic("Nb Ventes")}</th>
              <th>{translateStatic("Statut")}</th>
              <th>{translateStatic("Actions")}</th>
            </tr>
          </thead>
          <tbody>
            {vendeurs.map((v) => (
              <tr
                key={v.id}
                style={{
                  background:
                    selectedId === v.id ? 'rgba(59, 130, 246, 0.14)' : undefined,
                }}
              >
                <td>
                  <strong>{v.code}</strong>
                </td>
                <td>{v.nom}</td>
                <td>{v.tel || '—'}</td>
                <td style={{ fontWeight: 700 }}>{fmtDA(v.ca_total)}</td>
                <td>{v.nb_ventes}</td>
                <td>
                  <span
                    className={`badge ${v.actif ? 'badge-green' : 'badge-red'}`}
                  >
                    {v.actif ? 'Actif' : 'Désactivé'}
                  </span>
                </td>
                <td style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button
                    className="btn"
                    style={{ padding: '4px 9px' }}
                    onClick={() => selectVendeur(v.id)}
                  >
                    {translateStatic("📊 Fiche")}</button>
                  <button
                    className="btn btn-muted"
                    style={{ padding: '4px 9px' }}
                    onClick={() => {
                      setEditingVendeur(v);
                      setVForm({
                        code: v.code,
                        nom: v.nom,
                        tel: v.tel || '',
                        password: '',
                      });
                      setShowVendeurModal(true);
                    }}
                  >
                    {translateStatic("✏ Modifier / 🔑 MDP")}</button>
                  <button
                    className="btn btn-orange"
                    style={{ padding: '4px 9px' }}
                    onClick={() => toggleActif(v)}
                  >
                    {v.actif ? '🔒 Désactiver' : '▶ Activer'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {fiche && (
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
            <h3 style={{ margin: 0 }}>
              {translateStatic("📋 Dossier Vendeur —")}{" "}{fiche.vendeur.nom} ({fiche.vendeur.code})
            </h3>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="btn btn-orange" onClick={openDecharge}>
                {translateStatic("↩️ Décharger le camion")}</button>
              <button
                className="btn btn-green"
                onClick={() => {
                  const defC = caisses.find((c) => c.est_defaut === 1) || caisses[0];
                  setVersForm({
                    montant: '',
                    mode: 'Espèces',
                    caisse_id: defC?.id || 0,
                    reference: '',
                    observations: '',
                  });
                  setShowVersModal(true);
                }}
              >
                {translateStatic("➕ Nouveau versement vendeur")}</button>
            </div>
          </div>

          <div className="kpi-grid" style={{ marginBottom: 14 }}>
            <div className="card">
              <div className="kpi-label">{translateStatic("CA Tournée")}</div>
              <div className="kpi-value" style={{ color: 'var(--accent)' }}>
                {fmtDA(fiche.kpis.ca_total)}
              </div>
            </div>
            <div className="card">
              <div className="kpi-label">{translateStatic("Recette Versée")}</div>
              <div className="kpi-value" style={{ color: 'var(--green)' }}>
                {fmtDA(fiche.kpis.total_verse_vendeur)}
              </div>
            </div>
            <div className="card">
              <div className="kpi-label">{translateStatic("Stock Camion Valorisé")}</div>
              <div className="kpi-value" style={{ color: 'var(--orange)' }}>
                {fmtDA(fiche.kpis.valeur_camion)}
              </div>
            </div>
          </div>

          <div className="tabs">
            <button
              type="button"
              className={`tab-btn ${ficheTab === 'camion' ? 'active' : ''}`}
              onClick={() => setFicheTab('camion')}
            >
              <Truck size={15} strokeWidth={1.8} /> {" "}{translateStatic("Stock Camion (")}{fiche.stock_camion.length})
            </button>
            <button
              type="button"
              className={`tab-btn ${ficheTab === 'chargements' ? 'active' : ''}`}
              onClick={() => setFicheTab('chargements')}
            >
              <Package size={15} strokeWidth={1.8} /> {" "}{translateStatic("Chargements (")}{fiche.chargements.length})
            </button>
            <button
              type="button"
              className={`tab-btn ${ficheTab === 'dechargements' ? 'active' : ''}`}
              onClick={() => setFicheTab('dechargements')}
            >
              <RotateCcw size={15} strokeWidth={1.8} /> {" "}{translateStatic("Déchargements (")}{fiche.dechargements.length})
            </button>
            <button
              type="button"
              className={`tab-btn ${ficheTab === 'versements' ? 'active' : ''}`}
              onClick={() => setFicheTab('versements')}
            >
              <CreditCard size={15} strokeWidth={1.8} /> {" "}{translateStatic("Versements (")}{fiche.versements.length})
            </button>
          </div>

          {ficheTab === 'camion' && (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{translateStatic("Code")}</th>
                    <th>{translateStatic("Produit")}</th>
                    <th>{translateStatic("Colis")}</th>
                    <th>{translateStatic("Pièces")}</th>
                    <th>{translateStatic("Valeur")}</th>
                  </tr>
                </thead>
                <tbody>
                  {fiche.stock_camion.map((s: any) => (
                    <tr key={s.id}>
                      <td>{s.code}</td>
                      <td>{s.designation}</td>
                      <td>{s.quantite_colis}</td>
                      <td style={{ fontWeight: 700 }}>{s.quantite_pieces}</td>
                      <td>{fmtDA(s.valeur)}</td>
                    </tr>
                  ))}
                  {fiche.stock_camion.length === 0 && (
                    <tr>
                      <td colSpan={5} style={{ textAlign: 'center', color: 'var(--muted)' }}>
                        {translateStatic("Camion vide.")}</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {ficheTab === 'chargements' && (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{translateStatic("Numéro")}</th>
                    <th>{translateStatic("Date")}</th>
                    <th>{translateStatic("Colis")}</th>
                    <th>{translateStatic("Pièces")}</th>
                    <th>{translateStatic("Statut")}</th>
                  </tr>
                </thead>
                <tbody>
                  {fiche.chargements.map((c: any) => (
                    <tr key={c.id}>
                      <td>
                        <strong>{c.numero}</strong>
                      </td>
                      <td>{c.date_chargement}</td>
                      <td>{c.total_colis}</td>
                      <td>{c.total_pieces}</td>
                      <td>
                        <span
                          className={`badge ${
                            c.statut === 'Annulé' ? 'badge-red' : 'badge-green'
                          }`}
                        >
                          {c.statut}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {ficheTab === 'dechargements' && (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{translateStatic("Numéro")}</th>
                    <th>{translateStatic("Date")}</th>
                    <th>{translateStatic("Articles")}</th>
                    <th>{translateStatic("Statut")}</th>
                    <th>{translateStatic("Observations")}</th>
                  </tr>
                </thead>
                <tbody>
                  {fiche.dechargements.map((d: any) => (
                    <tr key={d.id}>
                      <td>
                        <strong>{d.numero}</strong>
                      </td>
                      <td>{d.date_dechargement}</td>
                      <td>{d.lignes.length} {" "}{translateStatic("ligne(s)")}</td>
                      <td>
                        <span
                          className={`badge ${
                            d.statut === 'Validé'
                              ? 'badge-green'
                              : d.statut === 'Rejeté'
                              ? 'badge-red'
                              : 'badge-orange'
                          }`}
                        >
                          {d.statut}
                        </span>
                      </td>
                      <td>{d.observations || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {ficheTab === 'versements' && (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{translateStatic("Numéro")}</th>
                    <th>{translateStatic("Date")}</th>
                    <th>{translateStatic("Mode")}</th>
                    <th>{translateStatic("Montant")}</th>
                    <th>{translateStatic("Référence")}</th>
                    <th>{translateStatic("Statut")}</th>
                    <th>{translateStatic("Action")}</th>
                  </tr>
                </thead>
                <tbody>
                  {fiche.versements.map((vv: any) => (
                    <tr key={vv.id}>
                      <td>
                        <strong>{vv.numero}</strong>
                      </td>
                      <td>{vv.date_vers}</td>
                      <td>{vv.mode}</td>
                      <td style={{ fontWeight: 700, color: 'var(--green)' }}>
                        {fmtDA(vv.montant)}
                      </td>
                      <td>{vv.reference || '—'}</td>
                      <td>
                        <span
                          className={`badge ${
                            vv.statut === 'Annulé' ? 'badge-red' : 'badge-green'
                          }`}
                        >
                          {vv.statut}
                        </span>
                      </td>
                      <td>
                        {vv.statut !== 'Annulé' && (
                          <button
                            className="btn btn-red"
                            style={{ padding: '4px 8px' }}
                            onClick={() => annulerVersementVendeur(vv.id)}
                          >
                            {translateStatic("⛔ Annuler")}</button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {showVendeurModal && (
        <div className="modal-backdrop">
          <div className="modal-panel" style={{ maxWidth: 460 }}>
            <h3 style={{ marginTop: 0 }}>
              {editingVendeur
                ? `✏ Modifier Vendeur — ${editingVendeur.code}`
                : '🆕 Nouveau Vendeur'}
            </h3>
            <form
              onSubmit={submitVendeur}
              style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
            >
              {!editingVendeur && (
                <div className="form-field">
                  <label>{translateStatic("Code (auto si vide)")}</label>
                  <input
                    className="input"
                    value={vForm.code}
                    onChange={(e) => setVForm({ ...vForm, code: e.target.value })}
                  />
                </div>
              )}
              <div className="form-field">
                <label>{translateStatic("Nom complet *")}</label>
                <input
                  className="input"
                  value={vForm.nom}
                  onChange={(e) => setVForm({ ...vForm, nom: e.target.value })}
                  required
                />
              </div>
              <div className="form-field">
                <label>{translateStatic("Téléphone")}</label>
                <input
                  className="input"
                  value={vForm.tel}
                  onChange={(e) => setVForm({ ...vForm, tel: e.target.value })}
                />
              </div>
              <div className="form-field">
                <label>
                  {editingVendeur
                    ? '🔑 Nouveau mot de passe portail (8 caractères minimum, laisser vide pour conserver)'
                    : '🔑 Mot de passe portail (8 caractères minimum)'}
                </label>
                <input
                  type="password"
                  className="input"
                  value={vForm.password}
                  minLength={8}
                  required={!editingVendeur}
                  onChange={(e) =>
                    setVForm({ ...vForm, password: e.target.value })
                  }
                />
              </div>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className="btn btn-muted"
                  onClick={() => setShowVendeurModal(false)}
                >
                  {translateStatic("Annuler")}</button>
                <button type="submit" className="btn btn-green">
                  {translateStatic("💾 Enregistrer")}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showVersModal && (
        <div className="modal-backdrop">
          <div className="modal-panel" style={{ maxWidth: 440 }}>
            <h3 style={{ marginTop: 0 }}>{translateStatic("➕ Nouveau Versement Vendeur")}</h3>
            <form
              onSubmit={submitVersementVendeur}
              style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
            >
              <div className="form-field">
                <label>{translateStatic("Montant (DA) *")}</label>
                <input
                  type="number"
                  className="input"
                  value={versForm.montant}
                  onChange={(e) =>
                    setVersForm({ ...versForm, montant: e.target.value })
                  }
                  required
                />
              </div>
              <div className="form-field">
                <label>{translateStatic("Mode de règlement")}</label>
                <select
                  className="select"
                  value={versForm.mode}
                  onChange={(e) =>
                    setVersForm({ ...versForm, mode: e.target.value })
                  }
                >
                  <option value="Espèces">{translateStatic("Espèces")}</option>
                  <option value="Chèque">{translateStatic("Chèque")}</option>
                  <option value="Virement">{translateStatic("Virement")}</option>
                </select>
              </div>
              {caisses.length > 0 && (
                <div className="form-field">
                  <label>{translateStatic("Caisse d'encaissement")}</label>
                  <select
                    className="select"
                    value={versForm.caisse_id}
                    onChange={(e) =>
                      setVersForm({ ...versForm, caisse_id: Number(e.target.value) })
                    }
                  >
                    {caisses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nom} ({c.code}) — {fmtDA(c.solde_actuel)}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className="form-field">
                <label>{translateStatic("Référence")}</label>
                <input
                  className="input"
                  value={versForm.reference}
                  onChange={(e) =>
                    setVersForm({ ...versForm, reference: e.target.value })
                  }
                />
              </div>
              <div className="form-field">
                <label>{translateStatic("Observations")}</label>
                <input
                  className="input"
                  value={versForm.observations}
                  onChange={(e) =>
                    setVersForm({ ...versForm, observations: e.target.value })
                  }
                />
              </div>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className="btn btn-muted"
                  onClick={() => setShowVersModal(false)}
                >
                  {translateStatic("Annuler")}</button>
                <button type="submit" className="btn btn-green">
                  {translateStatic("✅ Enregistrer")}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showDechargeModal && (
        <div className="modal-backdrop">
          <div className="modal-panel">
            <h3 style={{ marginTop: 0 }}>
              {translateStatic("↩️ Décharger le camion —")}{" "}{fiche?.vendeur?.nom}
            </h3>
            <form
              onSubmit={submitDecharge}
              style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
            >
              {dechargeLignes.length === 0 ? (
                <div style={{ color: 'var(--muted)' }}>
                  {translateStatic("Aucun stock restant dans le camion.")}</div>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>{translateStatic("Produit")}</th>
                        <th>{translateStatic("Théorique (pcs)")}</th>
                        <th>{translateStatic("Réel compté (pcs)")}</th>
                        <th>{translateStatic("Écart")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dechargeLignes.map((l, idx) => (
                        <tr key={l.produit_id}>
                          <td>{l.designation}</td>
                          <td>{l.theorique_pieces}</td>
                          <td>
                            <input
                              type="number"
                              className="input"
                              style={{ width: 90 }}
                              value={l.reel_pieces}
                              onChange={(e) => {
                                const copy = [...dechargeLignes];
                                copy[idx].reel_pieces = Number(e.target.value);
                                setDechargeLignes(copy);
                              }}
                            />
                          </td>
                          <td
                            style={{
                              fontWeight: 700,
                              color:
                                l.reel_pieces - l.theorique_pieces < 0
                                  ? 'var(--red)'
                                  : 'var(--green)',
                            }}
                          >
                            {l.reel_pieces - l.theorique_pieces}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {depots.length > 0 && (
                <div className="form-field">
                  <label>{translateStatic("Dépôt de réintégration")}</label>
                  <select
                    className="select"
                    value={dechargeDepotId}
                    onChange={(e) => setDechargeDepotId(Number(e.target.value))}
                  >
                    {depots.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.nom} ({d.code}){d.est_principal === 1 ? ' ★' : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className="form-field">
                <label>{translateStatic("Observations fin de tournée")}</label>
                <input
                  className="input"
                  value={dechargeObs}
                  onChange={(e) => setDechargeObs(e.target.value)}
                />
              </div>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className="btn btn-muted"
                  onClick={() => setShowDechargeModal(false)}
                >
                  {translateStatic("Annuler")}</button>
                {dechargeLignes.length > 0 && (
                  <button type="submit" className="btn btn-green">
                    {translateStatic("✅ Créer Bon de Déchargement")}</button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}

export function ChargementsPage({ token }: { token: string }) {
  const [chgs, setChgs] = useState<any[]>([]);
  const [decharges, setDecharges] = useState<any[]>([]);
  const [vends, setVends] = useState<any[]>([]);
  const [prods, setProds] = useState<any[]>([]);
  const [depots, setDepots] = useState<any[]>([]);
  const [depotId, setDepotId] = useState<number>(0);
  const [vendeurId, setVendeurId] = useState(1);
  const [obs, setObs] = useState('');
  const [lignes, setLignes] = useState<{ produit_id: number; quantite_colis: number }[]>([
    { produit_id: 1, quantite_colis: 5 },
  ]);
  const [detailChg, setDetailChg] = useState<any>(null);
  const [detailDec, setDetailDec] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const getStockDepot = (p: any): number => {
    if (!p) return 0;
    if (depotId && Array.isArray(p.stocks_par_depot) && p.stocks_par_depot.length > 0) {
      const entry = p.stocks_par_depot.find((s: any) => Number(s.depot_id) === Number(depotId));
      return entry ? Number(entry.quantite || 0) : 0;
    }
    return Number(p.stock_actuel || 0);
  };

  const load = async () => {
    setError(null);
    try {
      const [c, d, v, p, deps] = await Promise.all([
        apiFetch<any[]>('/api/bureau/chargements', { token }),
        apiFetch<any[]>('/api/bureau/dechargements', { token }),
        apiFetch<any[]>('/api/bureau/vendeurs', { token }),
        apiFetch<any[]>('/api/bureau/produits', { token }),
        apiFetch<any[]>('/api/bureau/depots', { token }).catch(() => []),
      ]);
      setChgs(c);
      setDecharges(d);
      setVends(v);
      setProds(p);
      const actifsDeps = (Array.isArray(deps) ? deps : []).filter((dp) => dp.actif === 1);
      setDepots(actifsDeps);
      const defDep = actifsDeps.find((dp) => dp.est_principal === 1) || actifsDeps[0];
      if (defDep && !depotId) setDepotId(defDep.id);
      if (v[0] && !vendeurId) setVendeurId(v[0].id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur chargement');
    }
  };

  useEffect(() => {
    load();
  }, [token]);

  const submitChargement = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/bureau/chargements', {
        method: 'POST',
        token,
        body: JSON.stringify({
          vendeur_id: vendeurId,
          depot_id: depotId || undefined,
          observations: obs,
          lignes,
        }),
      });
      setMessage('Bon de chargement validé et camion chargé.');
      setObs('');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur chargement');
    }
  };

  const annulerChg = async (id: number) => {
    try {
      await apiFetch(`/api/bureau/chargements/${id}/annuler`, {
        method: 'POST',
        token,
      });
      setMessage('Chargement annulé (stock dépôt et camion rétablis).');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur');
    }
  };

  const traiterDemandeChargement = async (id: number, action: 'valider' | 'rejeter') => {
    try {
      await apiFetch(`/api/bureau/chargements/${id}/${action}`, {
        method: 'POST',
        token,
        ...(action === 'valider' ? { body: JSON.stringify({ depot_id: depotId || undefined }) } : {}),
      });
      setMessage(action === 'valider' ? 'Demande validée et stock transféré au camion.' : 'Demande de chargement rejetée.');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur de traitement');
    }
  };

  const supprimerChg = async (id: number) => {
    try {
      await apiFetch(`/api/bureau/chargements/${id}`, {
        method: 'DELETE',
        token,
      });
      setMessage('Bon de chargement supprimé.');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur');
    }
  };

  const traiterDecharge = async (id: number, action: 'valider' | 'rejeter') => {
    try {
      await apiFetch(`/api/bureau/dechargements/${id}/${action}`, {
        method: 'POST',
        token,
      });
      setDetailDec(null);
      setMessage(
        action === 'valider'
          ? 'Déchargement validé (marchandise réintégrée au dépôt).'
          : 'Déchargement rejeté.'
      );
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur traitement');
    }
  };

  return (
    <>
      <div className="page-header">
        <div>
          <h2 className="page-title">
            <Truck size={20} strokeWidth={1.9} /> {" "}{translateStatic("Bons de Chargement & Déchargements")}</h2>
          <p className="page-subtitle">
            {translateStatic("Transferts dépôt vers camion vendeur et contrôle des écarts de fin de tournée.")}</p>
        </div>
        <button className="btn btn-muted" onClick={load}>
          <RefreshCw size={15} strokeWidth={1.8} /> {" "}{translateStatic("Actualiser")}</button>
      </div>

      {error && <div className="alert-box alert-error">{error}</div>}
      {message && <div className="alert-box alert-success">{message}</div>}

      <div className="card" style={{ marginBottom: 16 }}>
        <h4 style={{ margin: '0 0 10px' }}>
          {translateStatic("Nouveau chargement — Dépôt vers camion")}</h4>
        <form
          onSubmit={submitChargement}
          style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
        >
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <select
              className="select"
              value={vendeurId}
              onChange={(e) => setVendeurId(Number(e.target.value))}
            >
              {vends.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.nom} ({v.code})
                </option>
              ))}
            </select>
            {depots.length > 0 && (
              <select
                className="select"
                value={depotId}
                onChange={(e) => setDepotId(Number(e.target.value))}
              >
                {depots.map((d) => (
                  <option key={d.id} value={d.id}>
                    🏭 {d.nom} ({d.code})
                  </option>
                ))}
              </select>
            )}
            <input
              className="input"
              style={{ flex: 1, minWidth: 220 }}
              placeholder={translateStatic("Observations tournée...")}
              value={obs}
              onChange={(e) => setObs(e.target.value)}
            />
          </div>

          {lignes.map((l, idx) => (
            <div key={idx} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <select
                className="select"
                style={{ flex: 2 }}
                value={l.produit_id}
                onChange={(e) => {
                  const copy = [...lignes];
                  copy[idx].produit_id = Number(e.target.value);
                  setLignes(copy);
                }}
              >
                {prods.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.designation} {" "}{translateStatic("(Dépôt:")}{" "}{getStockDepot(p)} {" "}{translateStatic("pcs | x")}{p.facteur_conversion})
                  </option>
                ))}
              </select>
              <input
                type="number"
                className="input"
                style={{ width: 95 }}
                placeholder={translateStatic("Colis")}
                value={l.quantite_colis}
                onChange={(e) => {
                  const copy = [...lignes];
                  copy[idx].quantite_colis = Number(e.target.value);
                  setLignes(copy);
                }}
              />
              {lignes.length > 1 && (
                <button
                  type="button"
                  className="btn btn-red"
                  style={{ padding: '4px 8px' }}
                  onClick={() => setLignes(lignes.filter((_, i) => i !== idx))}
                >
                  {translateStatic("Retirer")}</button>
              )}
            </div>
          ))}

          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="btn btn-muted"
              onClick={() =>
                prods[0] &&
                setLignes([
                  ...lignes,
                  { produit_id: prods[0].id, quantite_colis: 1 },
                ])
              }
            >
              {translateStatic("+ Ajouter une ligne")}</button>
            <button type="submit" className="btn btn-green">
              {translateStatic("✅ Valider le bon et charger le camion")}</button>
          </div>
        </form>
      </div>

      <h3 style={{ margin: '12px 0 8px' }}>{translateStatic("Suivi des bons de chargement")}</h3>
      <div className="table-wrap" style={{ marginBottom: 20 }}>
        <table>
          <thead>
            <tr>
              <th>{translateStatic("Numéro")}</th>
              <th>{translateStatic("Date")}</th>
              <th>{translateStatic("Vendeur")}</th>
              <th>{translateStatic("Colis")}</th>
              <th>{translateStatic("Pièces")}</th>
              <th>{translateStatic("Statut")}</th>
              <th>{translateStatic("Actions")}</th>
            </tr>
          </thead>
          <tbody>
            {chgs.map((c) => (
              <tr key={c.id}>
                <td>
                  <strong>{c.numero}</strong>
                  {c.depot_nom && (
                    <div style={{ fontSize: 10, color: 'var(--muted)' }}>
                      🏭 {c.depot_nom}
                    </div>
                  )}
                </td>
                <td>{c.date_chargement}</td>
                <td>{c.vendeur_nom}</td>
                <td>{c.total_colis}</td>
                <td>{c.total_pieces}</td>
                <td>
                  <span
                    className={`badge ${
                      c.statut === 'Annulé' || c.statut === 'Rejeté'
                        ? 'badge-red'
                        : c.statut === 'En attente'
                        ? 'badge-orange'
                        : 'badge-green'
                    }`}
                  >
                    {c.statut}
                  </span>
                </td>
                <td style={{ display: 'flex', gap: 6 }}>
                  <button
                    className="btn btn-muted"
                    style={{ padding: '4px 8px' }}
                    onClick={() => setDetailChg(c)}
                  >
                    {translateStatic("👁 Détail / Imprimer")}</button>
                  {c.statut === 'En attente' ? (
                    <>
                      <button
                        className="btn btn-green"
                        style={{ padding: '4px 8px' }}
                        onClick={() => traiterDemandeChargement(c.id, 'valider')}
                      >
                        Valider la demande
                      </button>
                      <button
                        className="btn btn-red"
                        style={{ padding: '4px 8px' }}
                        onClick={() => traiterDemandeChargement(c.id, 'rejeter')}
                      >
                        Rejeter
                      </button>
                    </>
                  ) : c.statut !== 'Annulé' && (
                    <button
                      className="btn btn-orange"
                      style={{ padding: '4px 8px' }}
                      onClick={() => annulerChg(c.id)}
                    >
                      {translateStatic("⛔ Annuler")}</button>
                  )}
                  <button
                    className="btn btn-red"
                    style={{ padding: '4px 8px' }}
                    onClick={() => supprimerChg(c.id)}
                  >
                    {translateStatic("🗑 Supprimer")}</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3 style={{ margin: '12px 0 8px' }}>
        {translateStatic("Déchargements de fin de tournée — contrôle des écarts")}</h3>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>{translateStatic("Numéro")}</th>
              <th>{translateStatic("Date")}</th>
              <th>{translateStatic("Vendeur")}</th>
              <th>{translateStatic("Écart Global (pcs)")}</th>
              <th>{translateStatic("Statut")}</th>
              <th>{translateStatic("Actions")}</th>
            </tr>
          </thead>
          <tbody>
            {decharges.map((d) => {
              const ecartTotal = (d.lignes || []).reduce(
                (a: number, l: any) => a + Number(l.ecart_pieces || 0),
                0
              );
              return (
                <tr key={d.id}>
                  <td>
                    <strong>{d.numero}</strong>
                    {d.depot_nom && (
                      <div style={{ fontSize: 10, color: 'var(--muted)' }}>
                        🏭 {d.depot_nom}
                      </div>
                    )}
                  </td>
                  <td>{d.date_dechargement}</td>
                  <td>{d.vendeur_nom}</td>
                  <td
                    style={{
                      fontWeight: 700,
                      color: ecartTotal < 0 ? 'var(--red)' : 'var(--green)',
                    }}
                  >
                    {ecartTotal}
                  </td>
                  <td>
                    <span
                      className={`badge ${
                        d.statut === 'Validé'
                          ? 'badge-green'
                          : d.statut === 'Rejeté'
                          ? 'badge-red'
                          : 'badge-orange'
                      }`}
                    >
                      {d.statut}
                    </span>
                  </td>
                  <td style={{ display: 'flex', gap: 6 }}>
                    <button
                      className="btn btn-muted"
                      style={{ padding: '4px 8px' }}
                      onClick={() => setDetailDec(d)}
                    >
                      {translateStatic("👁 Détail")}</button>
                    {d.statut === 'En attente' && (
                      <>
                        <button
                          className="btn btn-green"
                          style={{ padding: '4px 8px' }}
                          onClick={() => traiterDecharge(d.id, 'valider')}
                        >
                          {translateStatic("✅ Valider")}</button>
                        <button
                          className="btn btn-red"
                          style={{ padding: '4px 8px' }}
                          onClick={() => traiterDecharge(d.id, 'rejeter')}
                        >
                          {translateStatic("❌ Rejeter")}</button>
                      </>
                    )}
                  </td>
                </tr>
              );
            })}
            {decharges.length === 0 && (
              <tr>
                <td colSpan={6} style={{ textAlign: 'center', color: 'var(--muted)' }}>
                  {translateStatic("Aucun déchargement enregistré.")}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {detailChg && (
        <div className="modal-backdrop">
          <div className="modal-panel">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ marginTop: 0 }}>{translateStatic("👁 Chargement —")}{" "}{detailChg.numero}</h3>
              <button className="btn btn-muted" onClick={() => window.print()}>
                {translateStatic("🖨 Imprimer")}</button>
            </div>
            <p style={{ color: 'var(--muted)' }}>
              {translateStatic("Vendeur :")}{" "}{detailChg.vendeur_nom} {" "}{translateStatic("| Date :")}{" "}{detailChg.date_chargement}
            </p>
            <div className="table-wrap" style={{ marginBottom: 12 }}>
              <table>
                <thead>
                  <tr>
                    <th>{translateStatic("Produit")}</th>
                    <th>{translateStatic("Colis")}</th>
                    <th>{translateStatic("Pièces")}</th>
                  </tr>
                </thead>
                <tbody>
                  {(detailChg.lignes || []).map((l: any, i: number) => (
                    <tr key={i}>
                      <td>{l.designation}</td>
                      <td>{l.quantite_colis}</td>
                      <td>{l.quantite_pieces}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button className="btn" onClick={() => setDetailChg(null)}>
                {translateStatic("Fermer")}</button>
            </div>
          </div>
        </div>
      )}

      {detailDec && (
        <div className="modal-backdrop">
          <div className="modal-panel">
            <h3 style={{ marginTop: 0 }}>
              {translateStatic("👁 Déchargement —")}{" "}{detailDec.numero} ({detailDec.vendeur_nom})
            </h3>
            <div className="table-wrap" style={{ marginBottom: 12 }}>
              <table>
                <thead>
                  <tr>
                    <th>{translateStatic("Produit")}</th>
                    <th>{translateStatic("Théorique")}</th>
                    <th>{translateStatic("Réel")}</th>
                    <th>{translateStatic("Écart")}</th>
                  </tr>
                </thead>
                <tbody>
                  {(detailDec.lignes || []).map((l: any, i: number) => (
                    <tr key={i}>
                      <td>{l.designation}</td>
                      <td>{l.theorique_pieces}</td>
                      <td>{l.reel_pieces}</td>
                      <td
                        style={{
                          fontWeight: 700,
                          color: l.ecart_pieces < 0 ? 'var(--red)' : 'var(--green)',
                        }}
                      >
                        {l.ecart_pieces}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button className="btn btn-muted" onClick={() => setDetailDec(null)}>
                {translateStatic("Fermer")}</button>
              {detailDec.statut === 'En attente' && (
                <>
                  <button
                    className="btn btn-red"
                    onClick={() => traiterDecharge(detailDec.id, 'rejeter')}
                  >
                    {translateStatic("❌ Rejeter")}</button>
                  <button
                    className="btn btn-green"
                    onClick={() => traiterDecharge(detailDec.id, 'valider')}
                  >
                    {translateStatic("✅ Valider le déchargement")}</button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
