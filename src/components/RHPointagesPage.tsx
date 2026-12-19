import { translateStatic } from '../i18n.tsx';
import React, { useEffect, useState } from 'react';
import {
  Plus, Search, Calendar, Clock, User, ChevronLeft, ChevronRight,
  Edit, Trash2, Download, FileSpreadsheet, Sun, Moon, AlertTriangle
} from 'lucide-react';
import { apiFetch, fmtDA } from '../api.ts';

const STATUT_LABELS: Record<string, string> = {
  Normal: 'Normal', Retard: 'Retard', Absence: 'Absence',
  'Demi-journée': 'Demi-journée', 'Heures sup': 'Heures sup'
};

export function RHPointagesPage({ token }: { token: string }) {
  const [pointages, setPointages] = useState<any[]>([]);
  const [employes, setEmployes] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [employeFilter, setEmployeFilter] = useState('');
  const [dateDebutFilter, setDateDebutFilter] = useState('');
  const [dateFinFilter, setDateFinFilter] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const limit = 100;

  const [showModal, setShowModal] = useState(false);
  const [editingPointage, setEditingPointage] = useState<any>(null);
  const [form, setForm] = useState<Record<string, any>>({
    employe_id: '', date_pointage: '', heure_entree_matin: '', heure_sortie_matin: '',
    heure_entree_aprem: '', heure_sortie_aprem: '', heure_entree_nuit: '', heure_sortie_nuit: '',
    justificatif: ''
  });

  const today = new Date().toISOString().slice(0, 10);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: String(page), limit: String(limit),
        ...(employeFilter && { employe_id: employeFilter }),
        ...(dateDebutFilter && { date_debut: dateDebutFilter }),
        ...(dateFinFilter && { date_fin: dateFinFilter })
      });
      const [data, emps] = await Promise.all([
        apiFetch<{ data: any[]; total: number }>(`/api/bureau/rh/pointages?${params}`, { token }),
        apiFetch<{ data: any[] }>('/api/bureau/rh/employes?limit=1000&statut=Actif', { token })
      ]);
      setPointages(data.data);
      setTotal(data.total);
      setEmployes(emps.data || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur chargement pointages');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [token, page, employeFilter, dateDebutFilter, dateFinFilter]);

  const resetForm = (date?: string) => setForm({
    employe_id: '', date_pointage: date || today, heure_entree_matin: '', heure_sortie_matin: '',
    heure_entree_aprem: '', heure_sortie_aprem: '', heure_entree_nuit: '', heure_sortie_nuit: '',
    justificatif: ''
  });

  const openCreate = (date?: string) => { resetForm(date); setEditingPointage(null); setShowModal(true); };

  const openEdit = (p: any) => {
    setEditingPointage(p);
    setForm({
      employe_id: p.employe_id, date_pointage: p.date_pointage,
      heure_entree_matin: p.heure_entree_matin || '', heure_sortie_matin: p.heure_sortie_matin || '',
      heure_entree_aprem: p.heure_entree_aprem || '', heure_sortie_aprem: p.heure_sortie_aprem || '',
      heure_entree_nuit: p.heure_entree_nuit || '', heure_sortie_nuit: p.heure_sortie_nuit || '',
      justificatif: p.justificatif || ''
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

      await apiFetch('/api/bureau/rh/pointages', { method: 'POST', token, body: JSON.stringify(cleanPayload) });
      setMessage(editingPointage ? 'Pointage mis à jour.' : 'Pointage enregistré.');
      setShowModal(false);
      await load();
    } catch (err: any) {
      setError(err.message || 'Erreur sauvegarde');
    }
  };

  const deletePointage = async (id: number) => {
    if (!window.confirm(translateStatic('Supprimer ce pointage ?'))) return;
    try {
      // L'API n'a pas de DELETE, on met des valeurs nulles pour "effacer"
      await apiFetch('/api/bureau/rh/pointages', {
        method: 'POST', token,
        body: JSON.stringify({ employe_id: editingPointage?.employe_id, date_pointage: editingPointage?.date_pointage, justificatif: 'SUPPRIME' })
      });
      setMessage('Pointage supprimé.');
      setShowModal(false);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur suppression');
    }
  };

  const formatDate = (d: string | null) => d ? new Date(d).toLocaleDateString('fr-FR') : '—';
  const formatTime = (t: string | null) => t ? t.slice(0, 5) : '—';

  // Calculer les heures totales pour affichage
  const calcHeures = (p: any) => {
    let total = 0;
    if (p.heure_entree_matin && p.heure_sortie_matin) {
      const [h1, m1] = p.heure_entree_matin.split(':').map(Number);
      const [h2, m2] = p.heure_sortie_matin.split(':').map(Number);
      total += (h2 * 60 + m2 - h1 * 60 - m1) / 60;
    }
    if (p.heure_entree_aprem && p.heure_sortie_aprem) {
      const [h1, m1] = p.heure_entree_aprem.split(':').map(Number);
      const [h2, m2] = p.heure_sortie_aprem.split(':').map(Number);
      total += (h2 * 60 + m2 - h1 * 60 - m1) / 60;
    }
    if (p.heure_entree_nuit && p.heure_sortie_nuit) {
      const [h1, m1] = p.heure_entree_nuit.split(':').map(Number);
      const [h2, m2] = p.heure_sortie_nuit.split(':').map(Number);
      total += (h2 * 60 + m2 - h1 * 60 - m1) / 60;
    }
    return Number(total.toFixed(2));
  };

  return (
    <>
      <div className="page-header">
        <div>
          <h2 className="page-title"><Clock size={20} strokeWidth={1.9} /> {" "}{translateStatic("Pointages & Heures")}</h2>
          <p className="page-subtitle">{translateStatic("Gestion des présences, retards, heures supplémentaires et travail de nuit.")}</p>
        </div>
        <div style={{display: 'flex', gap: 8}}>
          <button className="btn btn-green" onClick={() => openCreate(today)}><Plus size={15} strokeWidth={1.8} /> {" "}{translateStatic("Pointage Aujourd'hui")}</button>
          <button className="btn" onClick={() => openCreate()}><Plus size={15} strokeWidth={1.8} /> {" "}{translateStatic("Nouveau Pointage")}</button>
        </div>
      </div>

      {error && <div className="alert-box alert-error">{error}</div>}
      {message && <div className="alert-box alert-success">{message}</div>}

      {/* Filtres */}
      <div className="card" style={{ marginBottom: 16, display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <div style={{ minWidth: 200 }}>
          <label className="form-label">{translateStatic("Employé")}</label>
          <select className="select" value={employeFilter} onChange={e => { setEmployeFilter(e.target.value); setPage(1); }}>
            <option value="">{translateStatic("Tous les employés")}</option>
            {employes.map(emp => <option key={emp.id} value={emp.id}>{emp.nom} {emp.prenom} ({emp.matricule})</option>)}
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
        <div style={{ minWidth: 200 }}>
          <label className="form-label">{translateStatic("Actions rapides")}</label>
          <div style={{display: 'flex', gap: 8}}>
            <button className="btn btn-muted" onClick={() => { setDateDebutFilter(today); setDateFinFilter(today); setPage(1); load(); }}>{translateStatic("Aujourd'hui")}</button>
            <button className="btn btn-muted" onClick={() => { const d = new Date(); d.setDate(d.getDate() - 7); setDateDebutFilter(d.toISOString().slice(0, 10)); setDateFinFilter(today); setPage(1); load(); }}>{translateStatic("7 jours")}</button>
            <button className="btn btn-muted" onClick={() => { const d = new Date(); d.setMonth(d.getMonth() - 1); setDateDebutFilter(d.toISOString().slice(0, 10)); setDateFinFilter(today); setPage(1); load(); }}>{translateStatic("30 jours")}</button>
          </div>
        </div>
      </div>

      {/* Tableau */}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>{translateStatic("Date")}</th>
              <th>{translateStatic("Employé")}</th>
              <th>{translateStatic("Entrée Matin")}</th>
              <th>{translateStatic("Sortie Matin")}</th>
              <th>{translateStatic("Entrée Aprèm")}</th>
              <th>{translateStatic("Sortie Aprèm")}</th>
              <th>{translateStatic("Entrée Nuit")}</th>
              <th>{translateStatic("Sortie Nuit")}</th>
              <th>{translateStatic("Heures Tot.")}</th>
              <th>{translateStatic("Heures Sup")}</th>
              <th>{translateStatic("Heures Nuit")}</th>
              <th>{translateStatic("Statut")}</th>
              <th>{translateStatic("Justificatif")}</th>
              <th>{translateStatic("Actions")}</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={14} style={{textAlign: 'center', padding: 40}}>{translateStatic("Chargement...")}</td></tr>
            ) : pointages.length === 0 ? (
              <tr><td colSpan={14} style={{textAlign: 'center', padding: 40, color: 'var(--muted)'}}>{translateStatic("Aucun pointage")}</td></tr>
            ) : (
              pointages.map(p => {
                const heuresCalc = calcHeures(p);
                const hasNuit = p.heure_entree_nuit || p.heure_sortie_nuit;
                const isRetard = p.statut === 'Retard';
                return (
                  <tr key={p.id} style={{background: isRetard ? 'rgba(239, 68, 68, 0.05)' : undefined}}>
                    <td style={{fontWeight: 600}}>{formatDate(p.date_pointage)}</td>
                    <td>
                      <div style={{fontWeight: 600}}>{p.nom} {p.prenom}</div>
                      <div style={{fontSize: 11, color: 'var(--muted)'}}>{p.matricule} · {p.poste}</div>
                    </td>
                    <td>{formatTime(p.heure_entree_matin)}</td>
                    <td>{formatTime(p.heure_sortie_matin)}</td>
                    <td>{formatTime(p.heure_entree_aprem)}</td>
                    <td>{formatTime(p.heure_sortie_aprem)}</td>
                    <td style={{color: hasNuit ? 'var(--purple)' : 'var(--muted)'}}>{formatTime(p.heure_entree_nuit)}</td>
                    <td style={{color: hasNuit ? 'var(--purple)' : 'var(--muted)'}}>{formatTime(p.heure_sortie_nuit)}</td>
                    <td style={{fontWeight: 700, fontSize: 13}}>{heuresCalc}h</td>
                    <td style={{fontWeight: 600, color: p.heures_supplementaires > 0 ? 'var(--orange)' : 'var(--muted)'}}>{p.heures_supplementaires || 0}h</td>
                    <td style={{fontWeight: 600, color: hasNuit ? 'var(--purple)' : 'var(--muted)'}}>{p.heures_nuit || 0}h</td>
                    <td>
                      <span className={`badge ${p.statut === 'Normal' ? 'badge-green' : p.statut === 'Retard' ? 'badge-red' : p.statut === 'Absence' ? 'badge-gray' : 'badge-orange'}`}>
                        {STATUT_LABELS[p.statut] || p.statut}
                      </span>
                    </td>
                    <td style={{maxWidth: 150, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 11, color: 'var(--muted)'}}>{p.justificatif || '—'}</td>
                    <td style={{display: 'flex', gap: 4}}>
                      <button className="btn btn-muted" style={{padding: '4px 8px'}} onClick={() => openEdit(p)} title={translateStatic("Modifier")}><Edit size={13} strokeWidth={2} /></button>
                      <button className="btn btn-red" style={{padding: '4px 8px'}} onClick={() => { setEditingPointage(p); deletePointage(p.id); }} title={translateStatic("Supprimer")}><Trash2 size={13} strokeWidth={2} /></button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {total > limit && (
        <div style={{display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 12, marginTop: 16}}>
          <button className="btn btn-muted" onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1}><ChevronLeft size={16}/></button>
          <span>{translateStatic("Page")} {page} / {Math.ceil(total / limit)} ({total} {translateStatic("pointages")})</span>
          <button className="btn btn-muted" onClick={() => setPage(p => Math.min(Math.ceil(total / limit), p + 1))} disabled={page >= Math.ceil(total / limit)}><ChevronRight size={16}/></button>
        </div>
      )}

      {/* Modal */}
      {showModal && (
        <div className="modal-overlay" onClick={() => setShowModal(false)}>
          <div className="modal-content" style={{width: '90%', maxWidth: '900px'}} onClick={e => e.stopPropagation()}>
            <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, paddingBottom: 12, borderBottom: '1px solid var(--border)'}}>
              <h3>{editingPointage ? translateStatic("Modifier le pointage") : translateStatic("Nouveau Pointage")}</h3>
              <button className="btn btn-ghost" onClick={() => setShowModal(false)}>✕</button>
            </div>
            <form onSubmit={submit}>
              <div style={{display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12}}>
                <div><label className="form-label">{translateStatic("Employé")} *</label><select className="select" value={form.employe_id} onChange={e => setForm({...form, employe_id: e.target.value})} required><option value="">{translateStatic("Sélectionner")}</option>{employes.map(emp => <option key={emp.id} value={emp.id}>{emp.nom} {emp.prenom} ({emp.matricule})</option>)}</select></div>
                <div><label className="form-label">{translateStatic("Date")} *</label><input type="date" className="input" value={form.date_pointage} onChange={e => setForm({...form, date_pointage: e.target.value})} required /></div>
                <div style={{gridColumn: '1 / -1', display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', padding: 8, background: 'var(--bg-secondary)', borderRadius: 8}}>
                  <span style={{fontWeight: 600, color: 'var(--accent)'}}>{translateStatic("Matin:")}</span>
                  <div><label className="form-label" style={{fontSize: 11}}>{translateStatic("Entrée")}</label><input type="time" className="input" style={{width: 100}} value={form.heure_entree_matin} onChange={e => setForm({...form, heure_entree_matin: e.target.value})} /></div>
                  <div><label className="form-label" style={{fontSize: 11}}>{translateStatic("Sortie")}</label><input type="time" className="input" style={{width: 100}} value={form.heure_sortie_matin} onChange={e => setForm({...form, heure_sortie_matin: e.target.value})} /></div>
                  <span style={{fontWeight: 600, color: 'var(--orange)', marginLeft: 'auto'}}>{translateStatic("Aprèm:")}</span>
                  <div><label className="form-label" style={{fontSize: 11}}>{translateStatic("Entrée")}</label><input type="time" className="input" style={{width: 100}} value={form.heure_entree_aprem} onChange={e => setForm({...form, heure_entree_aprem: e.target.value})} /></div>
                  <div><label className="form-label" style={{fontSize: 11}}>{translateStatic("Sortie")}</label><input type="time" className="input" style={{width: 100}} value={form.heure_sortie_aprem} onChange={e => setForm({...form, heure_sortie_aprem: e.target.value})} /></div>
                </div>
                <div style={{gridColumn: '1 / -1', display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', padding: 8, background: 'rgba(168, 85, 247, 0.1)', borderRadius: 8, border: '1px solid rgba(168, 85, 247, 0.2)'}}>
                  <span style={{fontWeight: 600, color: 'var(--purple)'}}>🌙 {translateStatic("Nuit (optionnel):")}</span>
                  <div><label className="form-label" style={{fontSize: 11}}>{translateStatic("Entrée")}</label><input type="time" className="input" style={{width: 100}} value={form.heure_entree_nuit} onChange={e => setForm({...form, heure_entree_nuit: e.target.value})} /></div>
                  <div><label className="form-label" style={{fontSize: 11}}>{translateStatic("Sortie")}</label><input type="time" className="input" style={{width: 100}} value={form.heure_sortie_nuit} onChange={e => setForm({...form, heure_sortie_nuit: e.target.value})} /></div>
                </div>
                <div style={{gridColumn: '1 / -1'}}><label className="form-label">{translateStatic("Justificatif (retard, absence, etc.)")}</label><textarea className="input" value={form.justificatif} onChange={e => setForm({...form, justificatif: e.target.value})} rows={2} placeholder="Motif du retard, certificat médical, etc." /></div>
              </div>
              <div style={{display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16, paddingTop: 12, borderTop: '1px solid var(--border)'}}>
                <button type="button" className="btn btn-muted" onClick={() => setShowModal(false)}>{translateStatic("Annuler")}</button>
                <button type="submit" className="btn btn-green">{editingPointage ? translateStatic("Enregistrer") : translateStatic("Créer")}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}