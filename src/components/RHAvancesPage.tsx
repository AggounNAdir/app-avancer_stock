import { translateStatic } from '../i18n.tsx';
import React, { useEffect, useState } from 'react';
import {
  Plus, Search, DollarSign, CreditCard, CheckCircle, XCircle,
  Clock, User, ChevronLeft, ChevronRight, Edit, Eye, AlertTriangle,
  ArrowDownLeft, ArrowUpRight, FileText, Calculator
} from 'lucide-react';
import { apiFetch, fmtDA } from '../api.ts';

const TYPE_LABELS: Record<string, string> = {
  Avance: 'Avance sur salaire', Acompte: 'Acompte', Pret: 'Prêt', Autre: 'Autre'
};
const STATUT_LABELS: Record<string, string> = {
  'En attente': 'En attente', Approuvee: 'Approuvée', Versee: 'Versée',
  Rembourse: 'Remboursée', Annulee: 'Annulée', Refusee: 'Refusée'
};
const STATUT_BADGE: Record<string, string> = {
  'En attente': 'badge-orange', Approuvee: 'badge-blue', Versee: 'badge-green',
  Rembourse: 'badge-gray', Annulee: 'badge-red', Refusee: 'badge-red'
};

export function RHAvancesPage({ token }: { token: string }) {
  const [avances, setAvances] = useState<any[]>([]);
  const [employes, setEmployes] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [employeFilter, setEmployeFilter] = useState('');
  const [statutFilter, setStatutFilter] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const limit = 50;

  const [showModal, setShowModal] = useState(false);
  const [editingAvance, setEditingAvance] = useState<any>(null);
  const [form, setForm] = useState<Record<string, any>>({
    employe_id: '', type: 'Avance', montant_demande: '', montant_accorde: '',
    mode_remboursement: 'Mensuel', nombre_echeances: 1, date_premiere_echeance: '',
    taux_interet: 0, motif: '', notes: ''
  });

  const [showDetail, setShowDetail] = useState<any>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: String(page), limit: String(limit),
        ...(employeFilter && { employe_id: employeFilter }),
        ...(statutFilter && { statut: statutFilter })
      });
      const [data, emps] = await Promise.all([
        apiFetch<{ data: any[]; total: number }>(`/api/bureau/rh/avances?${params}`, { token }),
        apiFetch<{ data: any[] }>('/api/bureau/rh/employes?limit=1000&statut=Actif', { token })
      ]);
      setAvances(data.data);
      setTotal(data.total);
      setEmployes(emps.data || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur chargement avances');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [token, page, employeFilter, statutFilter]);

  const resetForm = () => setForm({
    employe_id: '', type: 'Avance', montant_demande: '', montant_accorde: '',
    mode_remboursement: 'Mensuel', nombre_echeances: 1, date_premiere_echeance: '',
    taux_interet: 0, motif: '', notes: ''
  });

  const openCreate = () => { resetForm(); setEditingAvance(null); setShowModal(true); };

  const openEdit = (a: any) => {
    setEditingAvance(a);
    setForm({
      employe_id: a.employe_id, type: a.type, montant_demande: a.montant_demande,
      montant_accorde: a.montant_accorde || a.montant_demande,
      mode_remboursement: a.mode_remboursement || 'Mensuel',
      nombre_echeances: a.nombre_echeances || 1,
      date_premiere_echeance: a.date_premiere_echeance || '',
      taux_interet: a.taux_interet || 0, motif: a.motif || '', notes: a.notes || ''
    });
    setShowModal(true);
  };

  const openDetail = async (id: number) => {
    try {
      const data = await apiFetch(`/api/bureau/rh/avances/${id}`, { token });
      setShowDetail(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur chargement détail');
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const payload = { ...form };
      Object.keys(payload).forEach(k => { if (payload[k] === '') payload[k] = null; });
      const cleanPayload = Object.fromEntries(Object.entries(payload).filter(([, v]) => v !== null && v !== undefined));

      if (editingAvance) {
        await apiFetch(`/api/bureau/rh/avances/${editingAvance.id}`, { method: 'PUT', token, body: JSON.stringify(cleanPayload) });
        setMessage('Avance modifiée.');
      } else {
        await apiFetch('/api/bureau/rh/avances', { method: 'POST', token, body: JSON.stringify(cleanPayload) });
        setMessage('Demande d\'avance créée.');
      }
      setShowModal(false);
      await load();
    } catch (err: any) {
      setError(err.message || 'Erreur sauvegarde');
    }
  };

  const approuverRefuser = async (id: number, action: 'approuver' | 'refuser', data?: any) => {
    try {
      await apiFetch(`/api/bureau/rh/avances/${id}/approuver`, {
        method: 'PUT', token,
        body: JSON.stringify({ action, ...data })
      });
      setMessage(action === 'approuver' ? 'Avance approuvée.' : 'Avance refusée.');
      await load();
    } catch (err: any) {
      setError(err.message || 'Erreur');
    }
  };

  const verser = async (id: number, montant: number, mode: string, reference: string) => {
    try {
      await apiFetch(`/api/bureau/rh/avances/${id}/verser`, {
        method: 'PUT', token,
        body: JSON.stringify({ montant_verse: montant, date_versement: new Date().toISOString().slice(0, 10), mode_paiement: mode, reference })
      });
      setMessage('Avance versée.');
      await load();
    } catch (err: any) {
      setError(err.message || 'Erreur versement');
    }
  };

  const formatDate = (d: string | null) => d ? new Date(d).toLocaleDateString('fr-FR') : '—';

  return (
    <>
      <div className="page-header">
        <div>
          <h2 className="page-title"><DollarSign size={20} strokeWidth={1.9} /> {" "}{translateStatic("Avances & Prêts Employés")}</h2>
          <p className="page-subtitle">{translateStatic("Gestion des avances sur salaire, acomptes, prêts et remboursements.")}</p>
        </div>
        <button className="btn btn-green" onClick={openCreate}><Plus size={15} strokeWidth={1.8} /> {" "}{translateStatic("Nouvelle Demande")}</button>
      </div>

      {error && <div className="alert-box alert-error">{error}</div>}
      {message && <div className="alert-box alert-success">{message}</div>}

      {/* Filtres */}
      <div className="card" style={{ marginBottom: 16, display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <div style={{ minWidth: 200 }}>
          <label className="form-label">{translateStatic("Employé")}</label>
          <select className="select" value={employeFilter} onChange={e => { setEmployeFilter(e.target.value); setPage(1); }}>
            <option value="">{translateStatic("Tous")}</option>
            {employes.map(emp => <option key={emp.id} value={emp.id}>{emp.nom} {emp.prenom} ({emp.matricule})</option>)}
          </select>
        </div>
        <div style={{ minWidth: 150 }}>
          <label className="form-label">{translateStatic("Statut")}</label>
          <select className="select" value={statutFilter} onChange={e => { setStatutFilter(e.target.value); setPage(1); }}>
            <option value="">{translateStatic("Tous")}</option>
            {Object.entries(STATUT_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
      </div>

      {/* Tableau */}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>{translateStatic("N°")}</th>
              <th>{translateStatic("Employé")}</th>
              <th>{translateStatic("Type")}</th>
              <th>{translateStatic("Montant Dem.")}</th>
              <th>{translateStatic("Montant Acc.")}</th>
              <th>{translateStatic("Versé")}</th>
              <th>{translateStatic("Remboursé")}</th>
              <th>{translateStatic("Solde")}</th>
              <th>{translateStatic("Statut")}</th>
              <th>{translateStatic("Demandée le")}</th>
              <th>{translateStatic("Éch. restantes")}</th>
              <th>{translateStatic("Actions")}</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={12} style={{textAlign: 'center', padding: 40}}>{translateStatic("Chargement...")}</td></tr>
            ) : avances.length === 0 ? (
              <tr><td colSpan={12} style={{textAlign: 'center', padding: 40, color: 'var(--muted)'}}>{translateStatic("Aucune avance")}</td></tr>
            ) : (
              avances.map(a => (
                <tr key={a.id} style={{background: a.statut === 'En attente' ? 'rgba(249, 115, 22, 0.05)' : undefined}}>
                  <td><strong style={{fontSize: 11}}>{a.numero}</strong></td>
                  <td>
                    <div style={{fontWeight: 600}}>{a.nom} {a.prenom}</div>
                    <div style={{fontSize: 11, color: 'var(--muted)'}}>{a.matricule} · {a.poste}</div>
                  </td>
                  <td><span className="badge badge-blue">{TYPE_LABELS[a.type] || a.type}</span></td>
                  <td>{fmtDA(a.montant_demande)}</td>
                  <td>{fmtDA(a.montant_accorde || a.montant_demande)}</td>
                  <td style={{color: a.montant_verse > 0 ? 'var(--green)' : 'var(--muted)'}}>{fmtDA(a.montant_verse || 0)}</td>
                  <td>{fmtDA(a.montant_rembourse || 0)}</td>
                  <td style={{fontWeight: 700, color: Number(a.solde_restant || 0) > 0 ? 'var(--orange)' : 'var(--green)'}}>{fmtDA(a.solde_restant || 0)}</td>
                  <td><span className={`badge ${STATUT_BADGE[a.statut] || 'badge-gray'}`}>{STATUT_LABELS[a.statut] || a.statut}</span></td>
                  <td>{formatDate(a.date_demande)}</td>
                  <td style={{fontWeight: 600, color: a.echeances_restantes > 0 ? 'var(--orange)' : 'var(--green)'}}>{a.echeances_restantes || 0}</td>
                  <td style={{display: 'flex', gap: 4, flexWrap: 'wrap'}}>
                    <button className="btn btn-muted" style={{padding: '4px 8px'}} onClick={() => openDetail(a.id)} title={translateStatic("Détail / Échéances")}><Eye size={13} strokeWidth={2} /></button>
                    {a.statut === 'En attente' && (
                      <>
                        <button className="btn btn-green" style={{padding: '4px 8px'}} onClick={() => {
                          const montant = prompt(translateStatic('Montant accordé:'), String(a.montant_demande));
                          const nbEch = prompt(translateStatic('Nombre échéances:'), String(a.nombre_echeances || 1));
                          const dateEch = prompt(translateStatic('1ère échéance (YYYY-MM-DD):'), new Date().toISOString().slice(0, 10));
                          if (montant !== null && nbEch !== null && dateEch !== null) {
                            approuverRefuser(a.id, 'approuver', { montant_accorde: Number(montant), nombre_echeances: Number(nbEch), date_premiere_echeance: dateEch });
                          }
                        }} title={translateStatic("Approuver")}><CheckCircle size={13} strokeWidth={2} /></button>
                        <button className="btn btn-red" style={{padding: '4px 8px'}} onClick={() => { const motif = prompt(translateStatic('Motif refus:')); if (motif !== null) approuverRefuser(a.id, 'refuser', { motif_refus: motif }); }} title={translateStatic("Refuser")}><XCircle size={13} strokeWidth={2} /></button>
                      </>
                    )}
                    {a.statut === 'Approuvee' && (
                      <button className="btn btn-blue" style={{padding: '4px 8px'}} onClick={() => {
                        const montant = prompt(translateStatic('Montant versé:'), String(a.montant_accorde || a.montant_demande));
                        const mode = prompt(translateStatic('Mode paiement:'), 'Virement');
                        const ref = prompt(translateStatic('Référence:'), '');
                        if (montant !== null && mode !== null) verser(a.id, Number(montant), mode, ref);
                      }} title={translateStatic("Verser")}><ArrowDownLeft size={13} strokeWidth={2} /></button>
                    )}
                    {a.statut === 'Versee' && a.solde_restant > 0 && (
                      <button className="btn btn-purple" style={{padding: '4px 8px'}} onClick={() => openDetail(a.id)} title={translateStatic("Voir échéances / Rembourser")}><Calculator size={13} strokeWidth={2} /></button>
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
          <span>{translateStatic("Page")} {page} / {Math.ceil(total / limit)} ({total} {translateStatic("avances")})</span>
          <button className="btn btn-muted" onClick={() => setPage(p => Math.min(Math.ceil(total / limit), p + 1))} disabled={page >= Math.ceil(total / limit)}><ChevronRight size={16}/></button>
        </div>
      )}

      {/* Modal Création/Édition */}
      {showModal && (
        <div className="modal-overlay" onClick={() => setShowModal(false)}>
          <div className="modal-content" style={{width: '90%', maxWidth: '700px'}} onClick={e => e.stopPropagation()}>
            <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, paddingBottom: 12, borderBottom: '1px solid var(--border)'}}>
              <h3>{editingAvance ? translateStatic("Modifier la demande") : translateStatic("Nouvelle Demande d'Avance")}</h3>
              <button className="btn btn-ghost" onClick={() => setShowModal(false)}>✕</button>
            </div>
            <form onSubmit={submit}>
              <div style={{display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12}}>
                <div><label className="form-label">{translateStatic("Employé")} *</label><select className="select" value={form.employe_id} onChange={e => setForm({...form, employe_id: e.target.value})} required><option value="">{translateStatic("Sélectionner")}</option>{employes.map(emp => <option key={emp.id} value={emp.id}>{emp.nom} {emp.prenom} ({emp.matricule})</option>)}</select></div>
                <div><label className="form-label">{translateStatic("Type")} *</label><select className="select" value={form.type} onChange={e => setForm({...form, type: e.target.value})} required><option value="Avance">Avance sur salaire</option><option value="Acompte">Acompte</option><option value="Pret">Prêt</option><option value="Autre">Autre</option></select></div>
                <div><label className="form-label">{translateStatic("Montant demandé")} *</label><input type="number" step="0.01" className="input" value={form.montant_demande} onChange={e => setForm({...form, montant_demande: e.target.value})} required min="0.01" /></div>
                <div><label className="form-label">{translateStatic("Montant accordé")}</label><input type="number" step="0.01" className="input" value={form.montant_accorde} onChange={e => setForm({...form, montant_accorde: e.target.value})} min="0" placeholder="Laissez vide = montant demandé" /></div>
                <div><label className="form-label">{translateStatic("Mode remboursement")}</label><select className="select" value={form.mode_remboursement} onChange={e => setForm({...form, mode_remboursement: e.target.value})}><option value="Mensuel">Mensuel</option><option value="Hebdomadaire">Hebdomadaire</option><option value="En une fois">En une fois</option><option value="Sur prime">Sur prime</option></select></div>
                <div><label className="form-label">{translateStatic("Nombre d'échéances")}</label><input type="number" className="input" value={form.nombre_echeances} onChange={e => setForm({...form, nombre_echeances: Number(e.target.value)})} min="1" /></div>
                <div><label className="form-label">{translateStatic("1ère échéance")}</label><input type="date" className="input" value={form.date_premiere_echeance} onChange={e => setForm({...form, date_premiere_echeance: e.target.value})} /></div>
                <div><label className="form-label">{translateStatic("Taux intérêt (%)")}</label><input type="number" step="0.01" className="input" value={form.taux_interet} onChange={e => setForm({...form, taux_interet: Number(e.target.value)})} min="0" placeholder="0 = sans intérêt" /></div>
                <div style={{gridColumn: '1 / -1'}}><label className="form-label">{translateStatic("Motif")}</label><textarea className="input" value={form.motif} onChange={e => setForm({...form, motif: e.target.value})} rows={2} placeholder="Urgence familiale, frais médicaux, projet personnel..." /></div>
                <div style={{gridColumn: '1 / -1'}}><label className="form-label">{translateStatic("Notes internes")}</label><textarea className="input" value={form.notes} onChange={e => setForm({...form, notes: e.target.value})} rows={2} /></div>
              </div>
              <div style={{display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16, paddingTop: 12, borderTop: '1px solid var(--border)'}}>
                <button type="button" className="btn btn-muted" onClick={() => setShowModal(false)}>{translateStatic("Annuler")}</button>
                <button type="submit" className="btn btn-green">{editingAvance ? translateStatic("Enregistrer") : translateStatic("Créer")}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Détail avec échéances */}
      {showDetail && (
        <div className="modal-overlay" onClick={() => setShowDetail(null)}>
          <div className="modal-content" style={{width: '90%', maxWidth: '1000px', maxHeight: '90vh', overflow: 'auto'}} onClick={e => e.stopPropagation()}>
            <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, paddingBottom: 12, borderBottom: '1px solid var(--border)'}}>
              <h3>{translateStatic("Détail Avance")} — {showDetail.numero} — {showDetail.nom} {showDetail.prenom}</h3>
              <button className="btn btn-ghost" onClick={() => setShowDetail(null)}>✕</button>
            </div>

            {/* Infos principales */}
            <div style={{display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: 16, marginBottom: 24, padding: 16, background: 'var(--bg-secondary)', borderRadius: 8}}>
              <div><strong>{translateStatic("Type:")}</strong> {TYPE_LABELS[showDetail.type] || showDetail.type}</div>
              <div><strong>{translateStatic("Statut:")}</strong> <span className={`badge ${STATUT_BADGE[showDetail.statut] || 'badge-gray'}`}>{STATUT_LABELS[showDetail.statut] || showDetail.statut}</span></div>
              <div><strong>{translateStatic("Montant demandé:")}</strong> {fmtDA(showDetail.montant_demande)}</div>
              <div><strong>{translateStatic("Montant accordé:")}</strong> {fmtDA(showDetail.montant_accorde || showDetail.montant_demande)}</div>
              <div><strong>{translateStatic("Montant versé:")}</strong> {fmtDA(showDetail.montant_verse || 0)}</div>
              <div><strong>{translateStatic("Montant remboursé:")}</strong> {fmtDA(showDetail.montant_rembourse || 0)}</div>
              <div><strong>{translateStatic("Solde restant:")}</strong> <span style={{color: Number(showDetail.solde_restant || 0) > 0 ? 'var(--orange)' : 'var(--green)', fontWeight: 700}}>{fmtDA(showDetail.solde_restant || 0)}</span></div>
              <div><strong>{translateStatic("Mode remb.:")}</strong> {showDetail.mode_remboursement}</div>
              <div><strong>{translateStatic("Nb échéances:")}</strong> {showDetail.nombre_echeances}</div>
              <div><strong>{translateStatic("1ère échéance:")}</strong> {formatDate(showDetail.date_premiere_echeance)}</div>
              <div><strong>{translateStatic("Taux intérêt:")}</strong> {showDetail.taux_interet}%</div>
              <div><strong>{translateStatic("Intérêts totaux:")}</strong> {fmtDA(showDetail.interets_total || 0)}</div>
              <div><strong>{translateStatic("Demandée le:")}</strong> {formatDate(showDetail.date_demande)}</div>
              <div><strong>{translateStatic("Approuvée le:")}</strong> {formatDate(showDetail.date_approbation)}</div>
              <div><strong>{translateStatic("Versée le:")}</strong> {formatDate(showDetail.date_versement)}</div>
              <div><strong>{translateStatic("Motif:")}</strong> {showDetail.motif || '—'}</div>
            </div>

            {/* Échéances */}
            <div>
              <h4 style={{margin: '0 0 12px', display: 'flex', alignItems: 'center', gap: 8}}>
                <FileText size={18} strokeWidth={1.8} style={{color: 'var(--accent)'}} />
                {translateStatic("Échéances de Remboursement")}
                {showDetail.echeances && showDetail.echeances.length > 0 && (
                  <span style={{fontSize: 12, color: 'var(--muted)', fontWeight: 400}}>
                    ({showDetail.echeances.filter((e: any) => e.statut !== 'Payee').length} {translateStatic("restantes")})
                  </span>
                )}
              </h4>
              {showDetail.echeances && showDetail.echeances.length > 0 ? (
                <div className="table-wrap" style={{maxHeight: 300}}>
                  <table>
                    <thead>
                      <tr>
                        <th>{translateStatic("N°")}</th>
                        <th>{translateStatic("Date")}</th>
                        <th>{translateStatic("Capital")}</th>
                        <th>{translateStatic("Intérêts")}</th>
                        <th>{translateStatic("Total")}</th>
                        <th>{translateStatic("Statut")}</th>
                        <th>{translateStatic("Payé le")}</th>
                        <th>{translateStatic("Mode")}</th>
                        <th>{translateStatic("Référence")}</th>
                        <th>{translateStatic("Période paie")}</th>
                        <th>{translateStatic("Actions")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {showDetail.echeances.map((ec: any) => {
                        const isRetard = ec.statut === 'En retard' || (ec.statut === 'A payer' && new Date(ec.date_echeance) < new Date());
                        return (
                          <tr key={ec.id} style={{background: isRetard ? 'rgba(239, 68, 68, 0.05)' : undefined}}>
                            <td>{ec.numero_echeance}</td>
                            <td style={{fontWeight: isRetard ? 700 : 400}}>{formatDate(ec.date_echeance)}</td>
                            <td>{fmtDA(ec.montant_capital)}</td>
                            <td>{fmtDA(ec.montant_interets)}</td>
                            <td style={{fontWeight: 600}}>{fmtDA(ec.montant_total)}</td>
                            <td>
                              <span className={`badge ${ec.statut === 'Payee' ? 'badge-green' : ec.statut === 'Partielle' ? 'badge-blue' : ec.statut === 'En retard' ? 'badge-red' : 'badge-orange'}`}>
                                {ec.statut}
                              </span>
                            </td>
                            <td>{formatDate(ec.date_paiement)}</td>
                            <td>{ec.mode_paiement || '—'}</td>
                            <td>{ec.reference_paiement || '—'}</td>
                            <td>{ec.periode_paie || '—'}</td>
                            <td style={{display: 'flex', gap: 4}}>
                              {ec.statut !== 'Payee' && (
                                <button className="btn btn-green" style={{padding: '4px 8px', fontSize: 11}} onClick={() => {
                                  const montant = prompt(translateStatic('Montant payé:'), String(ec.montant_total - (ec.montant_paye || 0)));
                                  const mode = prompt(translateStatic('Mode:'), 'Retenue salaire');
                                  const ref = prompt(translateStatic('Référence:'), '');
                                  const periode = prompt(translateStatic('Période paie (YYYY-MM):'), new Date().toISOString().slice(0, 7));
                                  if (montant !== null && mode !== null && periode !== null) {
                                    apiFetch(`/api/bureau/rh/avances/echeances/${ec.id}/payer`, {
                                      method: 'POST', token,
                                      body: JSON.stringify({ montant_paye: Number(montant), date_paiement: new Date().toISOString().slice(0, 10), mode_paiement: mode, reference: ref, periode_paie: periode })
                                    }).then(() => { setMessage('Échéance payée.'); openDetail(showDetail.id); });
                                  }
                                }} title={translateStatic("Marquer payée")}>
                                  <ArrowUpRight size={12} strokeWidth={2} />
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr style={{fontWeight: 700}}>
                        <td colSpan={2}>{translateStatic("TOTAL")}</td>
                        <td>{fmtDA(showDetail.echeances.reduce((s: number, e: any) => s + Number(e.montant_capital || 0), 0))}</td>
                        <td>{fmtDA(showDetail.echeances.reduce((s: number, e: any) => s + Number(e.montant_interets || 0), 0))}</td>
                        <td>{fmtDA(showDetail.echeances.reduce((s: number, e: any) => s + Number(e.montant_total || 0), 0))}</td>
                        <td colSpan={6}></td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              ) : (
                <p style={{color: 'var(--muted)', padding: 20, textAlign: 'center'}}>{translateStatic("Aucune échéance générée")}</p>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}