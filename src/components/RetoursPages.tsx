import { translateStatic } from '../i18n.tsx';
import React, { useEffect, useState } from 'react';
import {
  Factory,
  Printer,
  RefreshCw,
  RotateCcw,
  User,
} from 'lucide-react';
import { apiFetch, fmtDA } from '../api.ts';

export function RetoursPage({ token }: { token: string }) {
  const [retourType, setRetourType] = useState<'vente' | 'achat'>('vente');
  const [rows, setRows] = useState<any[]>([]);
  const [tiersList, setTiersList] = useState<any[]>([]);
  const [produits, setProduits] = useState<any[]>([]);
  const [depots, setDepots] = useState<any[]>([]);
  const [caisses, setCaisses] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const [showCreate, setShowCreate] = useState(false);
  const [editItem, setEditItem] = useState<any>(null);
  const [detailItem, setDetailItem] = useState<any>(null);
  const [confirmDelId, setConfirmDelId] = useState<number | null>(null);

  const [form, setForm] = useState({
    tiers_id: 0,
    depot_id: 0,
    date_retour: new Date().toISOString().slice(0, 10),
    motif: 'Produit endommagé',
    observations: '',
    rembourser_caisse: false,
    caisse_id: 0,
  });
  const [lignes, setLignes] = useState<
    { produit_id: number; quantite: number; prix_unitaire: number }[]
  >([]);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [retRows, tiers, prods, deps, caissesRes] = await Promise.all([
        apiFetch<any[]>(`/api/bureau/retours?type=${retourType}`, { token }),
        apiFetch<any[]>(
          retourType === 'vente' ? '/api/bureau/clients' : '/api/bureau/fournisseurs',
          { token }
        ),
        apiFetch<any[]>('/api/bureau/produits', { token }),
        apiFetch<any[]>('/api/bureau/depots', { token }).catch(() => []),
        apiFetch<any[]>('/api/bureau/caisses', { token }).catch(() => []),
      ]);
      setRows(retRows);
      setTiersList(tiers);
      setProduits(prods);
      setDepots((Array.isArray(deps) ? deps : []).filter((d) => d.actif === 1));
      setCaisses((Array.isArray(caissesRes) ? caissesRes : []).filter((c) => c.actif === 1));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur chargement');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setMessage(null);
    setConfirmDelId(null);
    load();
  }, [retourType, token]);

  const openCreate = () => {
    const firstTiers = tiersList[0]?.id || 0;
    const firstProd = produits[0];
    const defDep = depots.find((d) => d.est_principal === 1) || depots[0];
    const defCaisse = caisses.find((c) => c.est_defaut === 1) || caisses[0];
    setForm({
      tiers_id: firstTiers,
      depot_id: defDep?.id || 0,
      date_retour: new Date().toISOString().slice(0, 10),
      motif: 'Produit endommagé',
      observations: '',
      rembourser_caisse: false,
      caisse_id: defCaisse?.id || 0,
    });
    setLignes(
      firstProd
        ? [
            {
              produit_id: firstProd.id,
              quantite: 1,
              prix_unitaire:
                retourType === 'vente' ? firstProd.prix_vente : firstProd.prix_achat,
            },
          ]
        : []
    );
    setShowCreate(true);
  };

  const submitCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/bureau/retours', {
        method: 'POST',
        token,
        body: JSON.stringify({
          type: retourType,
          ...form,
          depot_id: form.depot_id || undefined,
          caisse_id: form.rembourser_caisse ? form.caisse_id || undefined : undefined,
          lignes,
        }),
      });
      setShowCreate(false);
      setMessage('Retour enregistré (stock, TVA et solde/caisse mis à jour).');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur enregistrement');
    }
  };

  const submitEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editItem) return;
    try {
      await apiFetch(`/api/bureau/retours/${retourType}/${editItem.id}`, {
        method: 'PUT',
        token,
        body: JSON.stringify({
          date_retour: editItem.date_retour,
          motif: editItem.motif,
          observations: editItem.observations,
        }),
      });
      setEditItem(null);
      setMessage('Retour modifié.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur modification');
    }
  };

  const supprimerRetour = async (id: number) => {
    try {
      await apiFetch(`/api/bureau/retours/${retourType}/${id}`, {
        method: 'DELETE',
        token,
      });
      setConfirmDelId(null);
      setMessage('Retour supprimé (stock et solde restaurés).');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur suppression');
    }
  };

  const filtered = rows.filter(
    (r) =>
      !search ||
      r.numero.toLowerCase().includes(search.toLowerCase()) ||
      (r.tiers_nom || '').toLowerCase().includes(search.toLowerCase()) ||
      (r.motif || '').toLowerCase().includes(search.toLowerCase())
  );

  return (
    <>
      <div className="page-header">
        <div>
          <h2 className="page-title">
            <RotateCcw size={20} strokeWidth={1.9} />{' '}
            {retourType === 'vente' ? 'Retours Clients' : 'Retours Fournisseurs'}
          </h2>
          <p className="page-subtitle">
            {translateStatic("Gestion des avoirs, réintégrations stock et déductions sur solde tiers.")}</p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn btn-green" onClick={openCreate}>
            {translateStatic("+ Nouveau Retour")}</button>
          <button className="btn btn-muted" onClick={() => window.print()}>
            <Printer size={15} strokeWidth={1.8} /> {" "}{translateStatic("Imprimer")}</button>
          <button className="btn btn-muted" onClick={load}>
            <RefreshCw size={15} strokeWidth={1.8} /> {" "}{translateStatic("Actualiser")}</button>
        </div>
      </div>

      <div className="tabs" style={{ maxWidth: 420 }}>
        <button
          type="button"
          className={`tab-btn ${retourType === 'vente' ? 'active' : ''}`}
          onClick={() => setRetourType('vente')}
        >
          <User size={15} strokeWidth={1.8} /> {" "}{translateStatic("Retour Client")}</button>
        <button
          type="button"
          className={`tab-btn ${retourType === 'achat' ? 'active' : ''}`}
          onClick={() => setRetourType('achat')}
        >
          <Factory size={15} strokeWidth={1.8} /> {" "}{translateStatic("Retour Fournisseur")}</button>
      </div>

      {error && <div className="alert-box alert-error">{error}</div>}
      {message && <div className="alert-box alert-success">{message}</div>}

      <div className="toolbar">
        <input
          className="input"
          style={{ minWidth: 260 }}
          placeholder={translateStatic("Rechercher numéro, tiers, motif...")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {loading && <span style={{ color: 'var(--muted)' }}>{translateStatic("Chargement...")}</span>}
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>{translateStatic("Numéro")}</th>
              <th>{translateStatic("Date")}</th>
              <th>{retourType === 'vente' ? 'Client' : 'Fournisseur'}</th>
              <th>{translateStatic("Motif")}</th>
              <th>{translateStatic("Total")}</th>
              <th>{translateStatic("Actions")}</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((r) => (
              <tr key={r.id}>
                <td>
                  <strong>{r.numero}</strong>
                  {r.depot_nom && (
                    <div style={{ fontSize: 10, color: 'var(--muted)' }}>
                      🏭 {r.depot_nom}
                    </div>
                  )}
                  {r.rembourse_caisse && (
                    <div style={{ fontSize: 10, color: 'var(--green)' }}>
                      {translateStatic("💵 Remb.")}{" "}{r.caisse_nom || 'Caisse'}
                    </div>
                  )}
                </td>
                <td>{r.date_retour}</td>
                <td>{r.tiers_nom}</td>
                <td>{r.motif || '—'}</td>
                <td style={{ fontWeight: 700 }}>
                  {fmtDA(r.total)}
                  {r.tva_total != null && Number(r.tva_total) > 0 && (
                    <div style={{ fontSize: 10, fontWeight: 400, color: 'var(--muted)' }}>
                      {translateStatic("HT")}{" "}{fmtDA(r.total_ht)} {" "}{translateStatic("· TVA")}{" "}{fmtDA(r.tva_total)}
                    </div>
                  )}
                </td>
                <td style={{ whiteSpace: 'nowrap', display: 'flex', gap: 6 }}>
                  <button
                    className="btn btn-muted"
                    style={{ padding: '4px 8px' }}
                    onClick={() => setDetailItem(r)}
                  >
                    {translateStatic("👁 Détail")}</button>
                  <button
                    className="btn btn-muted"
                    style={{ padding: '4px 8px' }}
                    onClick={() => setEditItem({ ...r })}
                  >
                    {translateStatic("✏ Modifier")}</button>
                  {confirmDelId === r.id ? (
                    <>
                      <button
                        className="btn btn-red"
                        style={{ padding: '4px 8px' }}
                        onClick={() => supprimerRetour(r.id)}
                      >
                        {translateStatic("Confirmer")}</button>
                      <button
                        className="btn btn-muted"
                        style={{ padding: '4px 8px' }}
                        onClick={() => setConfirmDelId(null)}
                      >
                        {translateStatic("Non")}</button>
                    </>
                  ) : (
                    <button
                      className="btn btn-red"
                      style={{ padding: '4px 8px' }}
                      onClick={() => setConfirmDelId(r.id)}
                    >
                      {translateStatic("🗑 Supprimer")}</button>
                  )}
                </td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={6} style={{ textAlign: 'center', color: 'var(--muted)' }}>
                  {translateStatic("Aucun retour enregistré.")}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {showCreate && (
        <div className="modal-backdrop">
          <div className="modal-panel" style={{ maxWidth: 680 }}>
            <h3 style={{ marginTop: 0 }}>
              {translateStatic("↩️ Nouveau Retour")}{" "}{retourType === 'vente' ? 'Client' : 'Fournisseur'}
            </h3>
            <form
              onSubmit={submitCreate}
              style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
            >
              <div className="form-grid">
                <div className="form-field">
                  <label>{retourType === 'vente' ? 'Client' : 'Fournisseur'}</label>
                  <select
                    className="select"
                    value={form.tiers_id}
                    onChange={(e) =>
                      setForm({ ...form, tiers_id: Number(e.target.value) })
                    }
                  >
                    {tiersList.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.nom} ({t.code})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="form-field">
                  <label>{translateStatic("Date du retour")}</label>
                  <input
                    type="date"
                    className="input"
                    value={form.date_retour}
                    onChange={(e) =>
                      setForm({ ...form, date_retour: e.target.value })
                    }
                  />
                </div>
                <div className="form-field">
                  <label>{translateStatic("Motif")}</label>
                  <input
                    className="input"
                    value={form.motif}
                    onChange={(e) => setForm({ ...form, motif: e.target.value })}
                  />
                </div>
                <div className="form-field">
                  <label>{translateStatic("Observations")}</label>
                  <input
                    className="input"
                    value={form.observations}
                    onChange={(e) =>
                      setForm({ ...form, observations: e.target.value })
                    }
                  />
                </div>
                {depots.length > 0 && (
                  <div className="form-field">
                    <label>{translateStatic("Dépôt concerné")}</label>
                    <select
                      className="select"
                      value={form.depot_id}
                      onChange={(e) =>
                        setForm({ ...form, depot_id: Number(e.target.value) })
                      }
                    >
                      {depots.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.nom} ({d.code}){d.est_principal === 1 ? ' ★' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {retourType === 'vente' && caisses.length > 0 && (
                <div
                  style={{
                    padding: '10px 12px',
                    background: 'var(--sidebar)',
                    border: '1px solid var(--border)',
                    borderRadius: 8,
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    gap: 12,
                    fontSize: 13,
                  }}
                >
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={form.rembourser_caisse}
                      onChange={(e) =>
                        setForm({ ...form, rembourser_caisse: e.target.checked })
                      }
                    />
                    {translateStatic("Rembourser immédiatement depuis une caisse")}</label>
                  {form.rembourser_caisse && (
                    <select
                      className="select"
                      style={{ minWidth: 200 }}
                      value={form.caisse_id}
                      onChange={(e) =>
                        setForm({ ...form, caisse_id: Number(e.target.value) })
                      }
                    >
                      {caisses.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.nom} ({fmtDA(c.solde_actuel)})
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}

              <div style={{ display: 'flex', gap: 8, fontSize: 11, color: 'var(--muted)', padding: '0 2px' }}>
                <span style={{ flex: 2 }}>{translateStatic("Produit")}</span>
                <span style={{ width: 80 }}>{translateStatic("Qté")}</span>
                <span style={{ width: 95 }}>{translateStatic("P.U. HT")}</span>
                <span style={{ width: 55, textAlign: 'right' }}>{translateStatic("TVA")}</span>
                <span style={{ width: 95, textAlign: 'right' }}>{translateStatic("Total TTC")}</span>
                <span style={{ width: 30 }} />
              </div>

              {lignes.map((l, idx) => {
                const prod = produits.find((p) => p.id === l.produit_id);
                const tvaTaux = Number(prod?.tva || 0);
                const ht = Number(l.quantite || 0) * Number(l.prix_unitaire || 0);
                const ttc = ht * (1 + tvaTaux / 100);
                return (
                  <div key={idx} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <select
                      className="select"
                      style={{ flex: 2 }}
                      value={l.produit_id}
                      onChange={(e) => {
                        const pid = Number(e.target.value);
                        const pr = produits.find((p) => p.id === pid);
                        const copy = [...lignes];
                        copy[idx] = {
                          ...copy[idx],
                          produit_id: pid,
                          prix_unitaire: pr
                            ? retourType === 'vente'
                              ? pr.prix_vente
                              : pr.prix_achat
                            : 0,
                        };
                        setLignes(copy);
                      }}
                    >
                      {produits.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.designation} {" "}{translateStatic("(Stock:")}{" "}{p.stock_actuel})
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      step="0.01"
                      className="input"
                      style={{ width: 80 }}
                      value={l.quantite}
                      onChange={(e) => {
                        const copy = [...lignes];
                        copy[idx].quantite = Number(e.target.value);
                        setLignes(copy);
                      }}
                    />
                    <input
                      type="number"
                      step="0.01"
                      className="input"
                      style={{ width: 95 }}
                      value={l.prix_unitaire}
                      onChange={(e) => {
                        const copy = [...lignes];
                        copy[idx].prix_unitaire = Number(e.target.value);
                        setLignes(copy);
                      }}
                    />
                    <span style={{ width: 55, textAlign: 'right', fontSize: 12, color: 'var(--muted)' }}>
                      {tvaTaux}%
                    </span>
                    <span style={{ width: 95, textAlign: 'right', fontWeight: 600, fontSize: 12 }}>
                      {fmtDA(ttc)}
                    </span>
                    {lignes.length > 1 ? (
                      <button
                        type="button"
                        className="btn btn-red"
                        style={{ padding: '4px 8px', width: 30 }}
                        onClick={() =>
                          setLignes(lignes.filter((_, i) => i !== idx))
                        }
                      >
                        ✕
                      </button>
                    ) : (
                      <span style={{ width: 30 }} />
                    )}
                  </div>
                );
              })}

              <button
                type="button"
                className="btn btn-muted"
                onClick={() =>
                  produits[0] &&
                  setLignes([
                    ...lignes,
                    {
                      produit_id: produits[0].id,
                      quantite: 1,
                      prix_unitaire:
                        retourType === 'vente'
                          ? produits[0].prix_vente
                          : produits[0].prix_achat,
                    },
                  ])
                }
              >
                {translateStatic("+ Ajouter Ligne")}</button>

              {(() => {
                let sumHt = 0;
                let sumTva = 0;
                for (const l of lignes) {
                  const pr = produits.find((p) => p.id === l.produit_id);
                  const ht = Number(l.quantite || 0) * Number(l.prix_unitaire || 0);
                  const tva = (ht * Number(pr?.tva || 0)) / 100;
                  sumHt += ht;
                  sumTva += tva;
                }
                return (
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      padding: '10px 12px',
                      background: 'var(--sidebar)',
                      border: '1px solid var(--border)',
                      borderRadius: 8,
                      fontSize: 13,
                    }}
                  >
                    <span>{translateStatic("Total HT :")}{" "}<strong>{fmtDA(sumHt)}</strong> {" "}{translateStatic("· TVA :")}{" "}<strong>{fmtDA(sumTva)}</strong></span>
                    <span style={{ fontSize: 15 }}>{translateStatic("Total Avoir TTC :")}{" "}<strong style={{ color: 'var(--green)' }}>{fmtDA(sumHt + sumTva)}</strong></span>
                  </div>
                );
              })()}

              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className="btn btn-muted"
                  onClick={() => setShowCreate(false)}
                >
                  {translateStatic("Annuler")}</button>
                <button type="submit" className="btn btn-green">
                  {translateStatic("Valider le Retour")}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {editItem && (
        <div className="modal-backdrop">
          <div className="modal-panel" style={{ maxWidth: 460 }}>
            <h3 style={{ marginTop: 0 }}>{translateStatic("✏ Modifier —")}{" "}{editItem.numero}</h3>
            <form
              onSubmit={submitEdit}
              style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
            >
              <div className="form-field">
                <label>{translateStatic("Date")}</label>
                <input
                  type="date"
                  className="input"
                  value={editItem.date_retour}
                  onChange={(e) =>
                    setEditItem({ ...editItem, date_retour: e.target.value })
                  }
                />
              </div>
              <div className="form-field">
                <label>{translateStatic("Motif")}</label>
                <input
                  className="input"
                  value={editItem.motif || ''}
                  onChange={(e) =>
                    setEditItem({ ...editItem, motif: e.target.value })
                  }
                />
              </div>
              <div className="form-field">
                <label>{translateStatic("Observations")}</label>
                <input
                  className="input"
                  value={editItem.observations || ''}
                  onChange={(e) =>
                    setEditItem({ ...editItem, observations: e.target.value })
                  }
                />
              </div>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className="btn btn-muted"
                  onClick={() => setEditItem(null)}
                >
                  {translateStatic("Annuler")}</button>
                <button type="submit" className="btn btn-green">
                  {translateStatic("Enregistrer")}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {detailItem && (
        <div className="modal-backdrop">
          <div className="modal-panel">
            <h3 style={{ marginTop: 0 }}>{translateStatic("👁 Détail Retour —")}{" "}{detailItem.numero}</h3>
            <p style={{ color: 'var(--muted)' }}>
              {translateStatic("Date :")}{" "}{detailItem.date_retour} {" "}{translateStatic("| Tiers :")}{" "}{detailItem.tiers_nom} {" "}{translateStatic("| Motif :")}{" "}{detailItem.motif || '—'}
            </p>
            <div className="table-wrap" style={{ marginBottom: 12 }}>
              <table>
                <thead>
                  <tr>
                    <th>{translateStatic("Produit")}</th>
                    <th>{translateStatic("Qté")}</th>
                    <th>{translateStatic("P.U. HT")}</th>
                    <th>{translateStatic("TVA")}</th>
                    <th>{translateStatic("Total TTC")}</th>
                  </tr>
                </thead>
                <tbody>
                  {(detailItem.lignes || []).map((l: any, i: number) => (
                    <tr key={i}>
                      <td>{l.designation}</td>
                      <td>{l.quantite}</td>
                      <td>{fmtDA(l.prix_unitaire)}</td>
                      <td>{l.tva_taux != null ? `${l.tva_taux}%` : '—'}</td>
                      <td style={{ fontWeight: 700 }}>{fmtDA(l.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              <div>
                <strong>{translateStatic("Total Avoir TTC :")}{" "}{fmtDA(detailItem.total)}</strong>
                {detailItem.total_ht != null && (
                  <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                    {translateStatic("HT :")}{" "}{fmtDA(detailItem.total_ht)} {" "}{translateStatic("· TVA :")}{" "}{fmtDA(detailItem.tva_total ?? 0)}
                    {detailItem.rembourse_caisse ? ` · Remboursé via ${detailItem.caisse_nom || 'Caisse'}` : ''}
                  </div>
                )}
              </div>
              <button className="btn" onClick={() => setDetailItem(null)}>
                {translateStatic("Fermer")}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

const MOTIFS_RETOUR_VENDEUR: Record<string, string> = {
  INVENDU: 'Invendu',
  CASSE: 'Cassé / abîmé',
  PERIME: 'Périmé / date courte',
  ERREUR_CHARGEMENT: 'Erreur de chargement',
  RETOUR_CLIENT: 'Repris chez un client',
  AUTRE: 'Autre',
};

export function RetoursVendeursPage({ token }: { token: string }) {
  const [data, setData] = useState<{ valeur_depot_achat: number; retours: any[] }>({
    valeur_depot_achat: 0,
    retours: [],
  });
  const [vendeurs, setVendeurs] = useState<any[]>([]);
  const [produits, setProduits] = useState<any[]>([]);
  const [depots, setDepots] = useState<any[]>([]);
  const [statutFilter, setStatutFilter] = useState('Tous');
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const [detailRv, setDetailRv] = useState<any>(null);
  const [confirmDecision, setConfirmDecision] = useState<'VENDABLE' | 'CASSE' | 'FOURNISSEUR'>('VENDABLE');
  const [confirmImputation, setConfirmImputation] = useState<'ENTREPRISE' | 'VENDEUR'>('ENTREPRISE');
  const [confirmDepotId, setConfirmDepotId] = useState<number>(0);
  const [showCreate, setShowCreate] = useState(false);
  const [newForm, setNewForm] = useState({
    vendeur_id: 1,
    produit_id: 1,
    depot_id: 0,
    quantite_colis: '2',
    motif: 'INVENDU',
    observations: '',
  });

  const load = async () => {
    setError(null);
    try {
      const [res, vends, prods, deps] = await Promise.all([
        apiFetch<{ valeur_depot_achat: number; retours: any[] }>(
          '/api/bureau/retours-vendeurs',
          { token }
        ),
        apiFetch<any[]>('/api/bureau/vendeurs', { token }),
        apiFetch<any[]>('/api/bureau/produits', { token }),
        apiFetch<any[]>('/api/bureau/depots', { token }).catch(() => []),
      ]);
      setData(res);
      setVendeurs(vends);
      setProduits(prods);
      const actifsDeps = (Array.isArray(deps) ? deps : []).filter((d) => d.actif === 1);
      setDepots(actifsDeps);
      const defDep = actifsDeps.find((d) => d.est_principal === 1) || actifsDeps[0];
      if (defDep) {
        setConfirmDepotId((prev) => prev || defDep.id);
        setNewForm((prev) => ({ ...prev, depot_id: prev.depot_id || defDep.id }));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur chargement');
    }
  };

  useEffect(() => {
    load();
  }, [token]);

  const confirmerRetour = async (id: number) => {
    try {
      await apiFetch(`/api/bureau/retours-vendeurs/${id}/confirmer`, {
        method: 'POST',
        token,
        body: JSON.stringify({
          decision: confirmDecision,
          imputation: confirmImputation,
          depot_id: confirmDepotId || undefined,
        }),
      });
      setDetailRv(null);
      setMessage('Retour vendeur confirmé (stock & camion mis à jour).');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur confirmation');
    }
  };

  const rejeterRetour = async (id: number) => {
    try {
      await apiFetch(`/api/bureau/retours-vendeurs/${id}/rejeter`, {
        method: 'POST',
        token,
      });
      setDetailRv(null);
      setMessage('Demande de retour rejetée.');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur rejet');
    }
  };

  const submitCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/bureau/retours-vendeurs', {
        method: 'POST',
        token,
        body: JSON.stringify({
          vendeur_id: newForm.vendeur_id,
          depot_id: newForm.depot_id || undefined,
          motif: newForm.motif,
          observations: newForm.observations,
          lignes: [
            {
              produit_id: newForm.produit_id,
              quantite_colis: Number(newForm.quantite_colis || 1),
            },
          ],
        }),
      });
      setShowCreate(false);
      setMessage('Demande de retour vendeur enregistrée.');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur création');
    }
  };

  const rows = data.retours.filter(
    (r) => statutFilter === 'Tous' || r.statut === statutFilter
  );

  return (
    <>
      <div className="page-header">
        <div>
          <h2 className="page-title">
            <RotateCcw size={20} strokeWidth={1.9} /> {" "}{translateStatic("Retours Vendeurs (Camion → Dépôt)")}</h2>
          <p className="page-subtitle">
            {translateStatic("Situation du dépôt (au prix d'achat) :")}{' '}
            <strong>{fmtDA(data.valeur_depot_achat)}</strong>
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            className="btn btn-green"
            onClick={() => {
              const defDep = depots.find((d) => d.est_principal === 1) || depots[0];
              setNewForm({
                vendeur_id: vendeurs[0]?.id || 1,
                produit_id: produits[0]?.id || 1,
                depot_id: defDep?.id || 0,
                quantite_colis: '2',
                motif: 'INVENDU',
                observations: '',
              });
              setShowCreate(true);
            }}
          >
            {translateStatic("+ Demande Retour Vendeur")}</button>
          <button className="btn btn-muted" onClick={load}>
            <RefreshCw size={15} strokeWidth={1.8} /> {" "}{translateStatic("Actualiser")}</button>
        </div>
      </div>

      {error && <div className="alert-box alert-error">{error}</div>}
      {message && <div className="alert-box alert-success">{message}</div>}

      <div className="toolbar">
        <select
          className="select"
          value={statutFilter}
          onChange={(e) => setStatutFilter(e.target.value)}
        >
          <option value="Tous">{translateStatic("Statut : Tous")}</option>
          <option value="En attente">{translateStatic("En attente")}</option>
          <option value="Confirmé">{translateStatic("Confirmé")}</option>
          <option value="Rejeté">{translateStatic("Rejeté")}</option>
        </select>
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>{translateStatic("Numéro")}</th>
              <th>{translateStatic("Date")}</th>
              <th>{translateStatic("Vendeur")}</th>
              <th>{translateStatic("Motif")}</th>
              <th>{translateStatic("Décision / Imputation")}</th>
              <th>{translateStatic("Valeur")}</th>
              <th>{translateStatic("Statut")}</th>
              <th>{translateStatic("Actions")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>
                  <strong>{r.numero}</strong>
                </td>
                <td>{r.date_retour}</td>
                <td>{r.vendeur_nom}</td>
                <td>{MOTIFS_RETOUR_VENDEUR[r.motif] || r.motif}</td>
                <td>
                  {r.decision} ({r.imputation})
                </td>
                <td>{fmtDA(r.valeur_totale)}</td>
                <td>
                  <span
                    className={`badge ${
                      r.statut === 'Confirmé'
                        ? 'badge-green'
                        : r.statut === 'Rejeté'
                        ? 'badge-red'
                        : 'badge-orange'
                    }`}
                  >
                    {r.statut}
                  </span>
                </td>
                <td style={{ display: 'flex', gap: 6 }}>
                  <button
                    className="btn btn-muted"
                    style={{ padding: '4px 8px' }}
                    onClick={() => {
                      setConfirmDecision(r.decision || 'VENDABLE');
                      setConfirmImputation(r.imputation || 'ENTREPRISE');
                      const defDep = depots.find((d) => d.est_principal === 1) || depots[0];
                      setConfirmDepotId(Number(r.depot_id || defDep?.id || 0));
                      setDetailRv(r);
                    }}
                  >
                    {translateStatic("👁 Détail")}</button>
                  {r.statut === 'En attente' && (
                    <>
                      <button
                        className="btn btn-green"
                        style={{ padding: '4px 8px' }}
                        onClick={() => {
                          setConfirmDecision(r.decision || 'VENDABLE');
                          setConfirmImputation(r.imputation || 'ENTREPRISE');
                          const defDep = depots.find((d) => d.est_principal === 1) || depots[0];
                          setConfirmDepotId(Number(r.depot_id || defDep?.id || 0));
                          setDetailRv(r);
                        }}
                      >
                        {translateStatic("✅ Traiter")}</button>
                      <button
                        className="btn btn-red"
                        style={{ padding: '4px 8px' }}
                        onClick={() => rejeterRetour(r.id)}
                      >
                        {translateStatic("❌ Rejeter")}</button>
                    </>
                  )}
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={8} style={{ textAlign: 'center', color: 'var(--muted)' }}>
                  {translateStatic("Aucune demande de retour vendeur.")}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {detailRv && (
        <div className="modal-backdrop">
          <div className="modal-panel">
            <h3 style={{ marginTop: 0 }}>
              {translateStatic("👁 Retour Vendeur —")}{" "}{detailRv.numero} ({detailRv.vendeur_nom})
            </h3>
            <p style={{ color: 'var(--muted)' }}>
              {translateStatic("Date :")}{" "}{detailRv.date_retour} {" "}{translateStatic("| Motif :")}{' '}
              {MOTIFS_RETOUR_VENDEUR[detailRv.motif] || detailRv.motif} {" "}{translateStatic("| Obs :")}{' '}
              {detailRv.observations || '—'}
            </p>
            <div className="table-wrap" style={{ marginBottom: 12 }}>
              <table>
                <thead>
                  <tr>
                    <th>{translateStatic("Produit")}</th>
                    <th>{translateStatic("Colis")}</th>
                    <th>{translateStatic("Pièces")}</th>
                    <th>{translateStatic("P.U. Achat")}</th>
                  </tr>
                </thead>
                <tbody>
                  {(detailRv.lignes || []).map((l: any, i: number) => (
                    <tr key={i}>
                      <td>{l.designation}</td>
                      <td>{l.quantite_colis}</td>
                      <td>{l.quantite_pieces}</td>
                      <td>{fmtDA(l.prix_unitaire)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {detailRv.statut === 'En attente' && (
              <div className="form-grid" style={{ marginBottom: 12 }}>
                <div className="form-field">
                  <label>{translateStatic("Décision de réception")}</label>
                  <select
                    className="select"
                    value={confirmDecision}
                    onChange={(e) =>
                      setConfirmDecision(e.target.value as any)
                    }
                  >
                    <option value="VENDABLE">{translateStatic("Remis en stock vendable")}</option>
                    <option value="CASSE">{translateStatic("Casse (stock retours)")}</option>
                    <option value="FOURNISSEUR">{translateStatic("À retourner au fournisseur")}</option>
                  </select>
                </div>
                <div className="form-field">
                  <label>{translateStatic("Imputation de la perte éventuelle")}</label>
                  <select
                    className="select"
                    value={confirmImputation}
                    onChange={(e) =>
                      setConfirmImputation(e.target.value as any)
                    }
                  >
                    <option value="ENTREPRISE">{translateStatic("Perte de l'entreprise")}</option>
                    <option value="VENDEUR">{translateStatic("Imputée au vendeur")}</option>
                  </select>
                </div>
                {depots.length > 0 && confirmDecision === 'VENDABLE' && (
                  <div className="form-field">
                    <label>{translateStatic("Dépôt de réintégration")}</label>
                    <select
                      className="select"
                      value={confirmDepotId}
                      onChange={(e) => setConfirmDepotId(Number(e.target.value))}
                    >
                      {depots.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.nom} ({d.code}){d.est_principal === 1 ? ' ★' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button className="btn btn-muted" onClick={() => setDetailRv(null)}>
                {translateStatic("Fermer")}</button>
              {detailRv.statut === 'En attente' && (
                <>
                  <button
                    className="btn btn-red"
                    onClick={() => rejeterRetour(detailRv.id)}
                  >
                    {translateStatic("❌ Rejeter")}</button>
                  <button
                    className="btn btn-green"
                    onClick={() => confirmerRetour(detailRv.id)}
                  >
                    {translateStatic("✅ Confirmer le retour")}</button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {showCreate && (
        <div className="modal-backdrop">
          <div className="modal-panel" style={{ maxWidth: 480 }}>
            <h3 style={{ marginTop: 0 }}>{translateStatic("+ Demande Retour Vendeur")}</h3>
            <form
              onSubmit={submitCreate}
              style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
            >
              <div className="form-field">
                <label>{translateStatic("Vendeur")}</label>
                <select
                  className="select"
                  value={newForm.vendeur_id}
                  onChange={(e) =>
                    setNewForm({ ...newForm, vendeur_id: Number(e.target.value) })
                  }
                >
                  {vendeurs.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.nom} ({v.code})
                    </option>
                  ))}
                </select>
              </div>
              <div className="form-field">
                <label>{translateStatic("Produit")}</label>
                <select
                  className="select"
                  value={newForm.produit_id}
                  onChange={(e) =>
                    setNewForm({ ...newForm, produit_id: Number(e.target.value) })
                  }
                >
                  {produits.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.designation}
                    </option>
                  ))}
                </select>
              </div>
              {depots.length > 0 && (
                <div className="form-field">
                  <label>{translateStatic("Dépôt de réception")}</label>
                  <select
                    className="select"
                    value={newForm.depot_id}
                    onChange={(e) =>
                      setNewForm({ ...newForm, depot_id: Number(e.target.value) })
                    }
                  >
                    {depots.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.nom} ({d.code}){d.est_principal === 1 ? ' ★' : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className="form-grid">
                <div className="form-field">
                  <label>{translateStatic("Qté (Colis)")}</label>
                  <input
                    type="number"
                    className="input"
                    value={newForm.quantite_colis}
                    onChange={(e) =>
                      setNewForm({ ...newForm, quantite_colis: e.target.value })
                    }
                  />
                </div>
                <div className="form-field">
                  <label>{translateStatic("Motif")}</label>
                  <select
                    className="select"
                    value={newForm.motif}
                    onChange={(e) =>
                      setNewForm({ ...newForm, motif: e.target.value })
                    }
                  >
                    {Object.entries(MOTIFS_RETOUR_VENDEUR).map(([k, lbl]) => (
                      <option key={k} value={k}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="form-field">
                <label>{translateStatic("Observations")}</label>
                <input
                  className="input"
                  value={newForm.observations}
                  onChange={(e) =>
                    setNewForm({ ...newForm, observations: e.target.value })
                  }
                />
              </div>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className="btn btn-muted"
                  onClick={() => setShowCreate(false)}
                >
                  {translateStatic("Annuler")}</button>
                <button type="submit" className="btn btn-green">
                  {translateStatic("Enregistrer")}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
