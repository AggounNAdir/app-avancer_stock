import { translateStatic } from '../i18n.tsx';
import React, { useEffect, useState } from 'react';
import {
  Plus, Search, Calendar, CheckCircle, XCircle, Clock, User,
  ChevronLeft, ChevronRight, Download, FileSpreadsheet, Filter, Edit
} from 'lucide-react';
import { apiFetch, fmtDA } from '../api.ts';

const STATUT_LABELS: Record<string, string> = {
  'En attente': 'En attente', Validé: 'Validé', Refusé: 'Refusé', Annulé: 'Annulé'
};

export function RHCongesPage({ token }: { token: string }) {
  const [conges, setConges] = useState<any[]>([]);
  const [typesConges, setTypesConges] = useState<any[]>([]);
  const [employes, setEmployes] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statutFilter, setStatutFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [employeFilter, setEmployeFilter] = useState('');
  const [dateDebutFilter, setDateDebutFilter] = useState('');
  const [dateFinFilter, setDateFinFilter] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const limit = 50;

  const [showModal, setShowModal] = useState(false);
  const [editingConge, setEditingConge] = useState<any>(null);
  const [form, setForm] = useState<Record<string, any>>({
    employe_id: '', type_conge_id: '', date_debut: '', date_fin: '',
    nombre_jours: 1, motif: '', justificatif_url: '', remplacant_id: ''
  });

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: String(page), limit: String(limit),
        ...(employeFilter && { employe_id: employeFilter }),
        ...(statutFilter && { statut: statutFilter }),
        ...(dateDebutFilter && { date_debut: dateDebutFilter }),
        ...(dateFinFilter && { date_fin: dateFinFilter })
      });
      const [data, types, emps] = await Promise.all([
        apiFetch<{ data: any[]; total: number }>(`/api/bureau/rh/conges?${params}`, { token }),
        apiFetch<any[]>('/api/bureau/rh/types-conges', { token }),
        apiFetch<{ data: any[] }>('/api/bureau/rh/employes?limit=1000', { token })
      ]);
      setConges(data.data);
      setTotal(data.total);
      setTypesConges(types);
      setEmployes(emps.data || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur chargement congés');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [token, page, employeFilter, statutFilter, dateDebutFilter, dateFinFilter]);

  const resetForm = () => setForm({
    employe_id: '', type_conge_id: '', date_debut: '', date_fin: '',
    nombre_jours: 1, motif: '', justificatif_url: '', remplacant_id: ''
  });

  const openCreate = () => { resetForm(); setEditingConge(null); setShowModal(true); };

  const openEdit = (c: any) => {
    setEditingConge(c);
    setForm({
      employe_id: c.employe_id, type_conge_id: c.type_conge_id,
      date_debut: c.date_debut, date_fin: c.date_fin,
      nombre_jours: c.nombre_jours, motif: c.motif || '',
      justificatif_url: c.justificatif_url || '', remplacant_id: c.remplacant_id || ''
    });
    setShowModal(true);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const payload = { ...form };
      Object.keys(payload).forEach(k => { if (payload[k] === '') payload[k] = null; });
      const cleanPayload = Object.fromEntries(Object.entries(payload).filter(([, v]) => v !== null && v !== undefined));

      if (editingConge) {
        await apiFetch(`/api/bureau/rh/conges/${editingConge.id}`, { method: 'PUT', token, body: JSON.stringify(cleanPayload) });
        setMessage('Congé modifié.');
      } else {
        await apiFetch('/api/bureau/rh/conges', { method: 'POST', token, body: JSON.stringify(cleanPayload) });
        setMessage('Demande de congé créée.');
      }
      setShowModal(false);
      await load();
    } catch (err: any) {
      setError(err.message || 'Erreur sauvegarde');
    }
  };

  const validerRefuser = async (id: number, action: 'valider' | 'refuser', motif_refus?: string) => {
    try {
      await apiFetch(`/api/bureau/rh/conges/${id}/valider`, {
        method: 'PUT', token,
        body: JSON.stringify({ action, motif_refus })
      });
      setMessage(action === 'valider' ? 'Congé validé.' : 'Congé refusé.');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur validation');
    }
  };

  const formatDate = (d: string | null) => d ? new Date(d).toLocaleDateString('fr-FR') : '—';

  return (
    <>
      <div className="page-header">
        <div>
          <h2 className="page-title"><Calendar size={20} strokeWidth={1.9} /> {" "}{translateStatic("Congés & Absences")}</h2>
          <p className="page-subtitle">{translateStatic("Gestion des demandes de congés, validation, soldes et remplaçants.")}</p>
        </div>
        <button className="btn btn-green" onClick={openCreate}><Plus size={15} strokeWidth={1.8} /> {" "}{translateStatic("Nouvelle Demande")}</button>
      </div>

      {error && <div className="alert-box alert-error">{error}</div>}
      {message && <div className="alert-box alert-success">{message}</div>}

      {/* Filtres */}
      <div className="card" style={{ marginBottom: 16, display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <div style={{ minWidth: 150 }}>
          <label className="form-label">{translateStatic("Employé")}</label>
          <select className="select" value={employeFilter} onChange={e => { setEmployeFilter(e.target.value); setPage(1); }}>
            <option value="">{translateStatic("Tous")}</option>
            {employes.map(emp => <option key={emp.id} value={emp.id}>{emp.nom} {emp.prenom} ({emp.matricule})</option>)}
          </select>
        </div>
        <div style={{ minWidth: 130 }}>
          <label className="form-label">{translateStatic("Statut")}</label>
          <select className="select" value={statutFilter} onChange={e => { setStatutFilter(e.target.value); setPage(1); }}>
            <option value="">{translateStatic("Tous")}</option>
            {Object.entries(STATUT_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
        <div style={{ minWidth: 130 }}>
          <label className="form-label">{translateStatic("Type")}</label>
          <select className="select" value={typeFilter} onChange={e => { setTypeFilter(e.target.value); setPage(1); }}>
            <option value="">{translateStatic("Tous")}</option>
            {typesConges.map(t => <option key={t.id} value={t.id}>{t.libelle}</option>)}
          </select>
        </div>
        <div style={{ minWidth: 150 }}>
          <label className="form-label">{translateStatic("Du")}</label>
          <input type="date" className="input" value={dateDebutFilter} onChange={e => { setDateDebutFilter(e.target.value); setPage(1); }} />
        </div>
        <div style={{ minWidth: 150 }}>
          <label className="form-label">{translateStatic("Au")}</label>
          <input type="date" className="input" value={dateFinFilter} onChange={e => { setDateFinFilter(e.target.value); setPage(1); }} />
        </div>
      </div>

      {/* Tableau */}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>{translateStatic("Employé")}</th>
              <th>{translateStatic("Type")}</th>
              <th>{translateStatic("Du")}</th>
              <th>{translateStatic("Au")}</th>
              <th>{translateStatic("Jours")}</th>
              <th>{translateStatic("Statut")}</th>
              <th>{translateStatic("Validé par")}</th>
              <th>{translateStatic("Remplaçant")}</th>
              <th>{translateStatic("Actions")}</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={9} style={{textAlign: 'center', padding: 40}}>{translateStatic("Chargement...")}</td></tr>
            ) : conges.length === 0 ? (
              <tr><td colSpan={9} style={{textAlign: 'center', padding: 40, color: 'var(--muted)'}}>{translateStatic("Aucun congé")}</td></tr>
            ) : (
              conges.map(c => (
                <tr key={c.id}>
                  <td>
                    <div style={{fontWeight: 600}}>{c.nom} {c.prenom}</div>
                    <div style={{fontSize: 11, color: 'var(--muted)'}}>{c.matricule}</div>
                  </td>
                  <td>
                    <span style={{display: 'inline-flex', alignItems: 'center', gap: 6}}>
                      <span style={{display: 'inline-block', width: 12, height: 12, borderRadius: 3, background: c.couleur}}></span>
                      {c.type_libelle}
                    </span>
                  </td>
                  <td>{formatDate(c.date_debut)}</td>
                  <td>{formatDate(c.date_fin)}</td>
                  <td>{c.nombre_jours}</td>
                  <td>
                    <span className={`badge ${c.statut === 'Validé' ? 'badge-green' : c.statut === 'Refusé' ? 'badge-red' : c.statut === 'Annulé' ? 'badge-gray' : 'badge-orange'}`}>
                      {STATUT_LABELS[c.statut] || c.statut}
                    </span>
                  </td>
                  <td>{c.valide_nom_complet || '—'}</td>
                  <td>{c.remplacant_id ? `ID: ${c.remplacant_id}` : '—'}</td>
                  <td style={{display: 'flex', gap: 4, flexWrap: 'wrap'}}>
                    <button className="btn btn-muted" style={{padding: '4px 8px'}} onClick={() => openEdit(c)} title={translateStatic("Modifier")} disabled={c.statut !== 'En attente'}><Edit size={13} strokeWidth={2} /></button>
                    {c.statut === 'En attente' && (
                      <>
                        <button className="btn btn-green" style={{padding: '4px 8px'}} onClick={() => validerRefuser(c.id, 'valider')} title={translateStatic("Valider")}><CheckCircle size={13} strokeWidth={2} /></button>
                        <button className="btn btn-red" style={{padding: '4px 8px'}} onClick={() => { const motif = prompt(translateStatic('Motif du refus:')); if (motif !== null) validerRefuser(c.id, 'refuser', motif); }} title={translateStatic("Refuser")}><XCircle size={13} strokeWidth={2} /></button>
                      </>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {total > limit && (
        <div style={{display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 12, marginTop: 16}}>
          <button className="btn btn-muted" onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1}><ChevronLeft size={16}/></button>
          <span>{translateStatic("Page")} {page} / {Math.ceil(total / limit)} ({total} {translateStatic("congés")})</span>
          <button className="btn btn-muted" onClick={() => setPage(p => Math.min(Math.ceil(total / limit), p + 1))} disabled={page >= Math.ceil(total / limit)}><ChevronRight size={16}/></button>
        </div>
      )}

      {/* Modal */}
      {showModal && (
        <div className="modal-overlay" onClick={() => setShowModal(false)}>
          <div className="modal-content" style={{width: '90%', maxWidth: '700px'}} onClick={e => e.stopPropagation()}>
            <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, paddingBottom: 12, borderBottom: '1px solid var(--border)'}}>
              <h3>{editingConge ? translateStatic("Modifier le congé") : translateStatic("Nouvelle Demande de Congé")}</h3>
              <button className="btn btn-ghost" onClick={() => setShowModal(false)}>✕</button>
            </div>
            <form onSubmit={submit}>
              <div style={{display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12}}>
                <div><label className="form-label">{translateStatic("Employé")} *</label><select className="select" value={form.employe_id} onChange={e => setForm({...form, employe_id: e.target.value})} required><option value="">{translateStatic("Sélectionner")}</option>{employes.map(emp => <option key={emp.id} value={emp.id}>{emp.nom} {emp.prenom} ({emp.matricule})</option>)}</select></div>
                <div><label className="form-label">{translateStatic("Type de congé")} *</label><select className="select" value={form.type_conge_id} onChange={e => setForm({...form, type_conge_id: e.target.value})} required><option value="">{translateStatic("Sélectionner")}</option>{typesConges.map(t => <option key={t.id} value={t.id}><span style={{display: 'inline-block', width: 10, height: 10, borderRadius: 2, background: t.couleur, marginRight: 6, verticalAlign: 'middle'}}></span>{t.libelle}</option>)}</select></div>
                <div><label className="form-label">{translateStatic("Date début")} *</label><input type="date" className="input" value={form.date_debut} onChange={e => setForm({...form, date_debut: e.target.value})} required /></div>
                <div><label className="form-label">{translateStatic("Date fin")} *</label><input type="date" className="input" value={form.date_fin} onChange={e => setForm({...form, date_fin: e.target.value})} required /></div>
                <div><label className="form-label">{translateStatic("Nombre de jours")} *</label><input type="number" step="0.5" className="input" value={form.nombre_jours} onChange={e => setForm({...form, nombre_jours: Number(e.target.value)})} min={0.5} required /></div>
                <div><label className="form-label">{translateStatic("Remplaçant (ID)")}</label><input type="number" className="input" value={form.remplacant_id} onChange={e => setForm({...form, remplacant_id: e.target.value})} placeholder="ID employé remplaçant" /></div>
                <div style={{gridColumn: '1 / -1'}}><label className="form-label">{translateStatic("Motif")}</label><textarea className="input" value={form.motif} onChange={e => setForm({...form, motif: e.target.value})} rows={2} /></div>
                <div style={{gridColumn: '1 / -1'}}><label className="form-label">{translateStatic("Justificatif (URL)")}</label><input className="input" value={form.justificatif_url} onChange={e => setForm({...form, justificatif_url: e.target.value})} placeholder="https://..." /></div>
              </div>
              <div style={{display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16, paddingTop: 12, borderTop: '1px solid var(--border)'}}>
                <button type="button" className="btn btn-muted" onClick={() => setShowModal(false)}>{translateStatic("Annuler")}</button>
                <button type="submit" className="btn btn-green">{editingConge ? translateStatic("Enregistrer") : translateStatic("Créer")}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}