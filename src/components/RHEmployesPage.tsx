import { translateStatic } from '../i18n.tsx';
import React, { useEffect, useState } from 'react';
import {
  Plus, Search, UserPlus, UserMinus, UserCheck, Mail, Phone, MapPin,
  Calendar, Briefcase, Shield, Edit, Trash2, Eye, MoreHorizontal,
  ChevronLeft, ChevronRight, Download, Upload, FileSpreadsheet,
  CreditCard, Calculator
} from 'lucide-react';
import { apiFetch, fmtDA } from '../api.ts';

const TYPE_CONTRAT_LABELS: Record<string, string> = {
  CDI: 'CDI', CDD: 'CDD', Stage: 'Stage', 'Intérim': 'Intérim',
  Apprentissage: 'Apprentissage', Freelance: 'Freelance'
};

const STATUT_LABELS: Record<string, string> = {
  Actif: 'Actif', 'En congé': 'En congé', Suspendu: 'Suspendu',
  'Démissionné': 'Démissionné', Licencié: 'Licencié', Retraité: 'Retraité'
};

const CIVILITE_LABELS: Record<string, string> = { 'M.': 'M.', Mme: 'Mme', Mlle: 'Mlle' };

const TYPE_AVANCE_LABELS: Record<string, string> = {
  Avance: 'Avance sur salaire', Acompte: 'Acompte', Pret: 'Prêt', Autre: 'Autre'
};

const STATUT_AVANCE_LABELS: Record<string, string> = {
  'En attente': 'En attente', Approuvee: 'Approuvée', Versee: 'Versée',
  Rembourse: 'Remboursée', Annulee: 'Annulée', Refusee: 'Refusée'
};

const STATUT_AVANCE_BADGE: Record<string, string> = {
  'En attente': 'badge-orange', Approuvee: 'badge-blue', Versee: 'badge-green',
  Rembourse: 'badge-gray', Annulee: 'badge-red', Refusee: 'badge-red'
};

export function RHEmployesPage({ token }: { token: string }) {
  const [employes, setEmployes] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statutFilter, setStatutFilter] = useState('');
  const [departementFilter, setDepartementFilter] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const limit = 50;

  const [showModal, setShowModal] = useState(false);
  const [editingEmploye, setEditingEmploye] = useState<any>(null);
  const [form, setForm] = useState({
    matricule: '', utilisateur_id: '', civilite: 'M.', nom: '', prenom: '',
    nom_jeune_fille: '', date_naissance: '', lieu_naissance: '', nationalite: 'Algérienne',
    sexe: 'M', situation_familiale: 'Célibataire', nombre_enfants: 0,
    adresse: '', code_postal: '', ville: '', pays: 'Algérie', telephone: '',
    telephone_urgence: '', email_personnel: '', email_professionnel: '',
    numero_securite_sociale: '', num_cnas: '', num_casnos: '', rib: '', banque: '',
    date_embauche: '', date_fin_essai: '', date_fin_contrat: '', type_contrat: 'CDI',
    statut: 'Actif', poste: '', departement: '', service: '', manager_id: '',
    coefficient: 100, categorie_professionnelle: '', convention_collective: '',
    salaire_base: 0, prime_anciennete: 0, prime_responsabilite: 0, prime_autre: 0,
    avantages_nature: '', mode_paiement: 'Virement', jour_paiement: 28
  });

  const [showDetail, setShowDetail] = useState<any>(null);
const [detailTab, setDetailTab] = useState<'avances' | 'echeances' | 'variables_paie'>('avances');

  const departements = [...new Set(employes.map(e => e.departement).filter(Boolean))];

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: String(limit),
        ...(search && { search }),
        ...(statutFilter && { statut: statutFilter }),
        ...(departementFilter && { departement: departementFilter })
      });
      const data = await apiFetch<{ data: any[]; total: number }>(`/api/bureau/rh/employes?${params}`, { token });
      setEmployes(data.data);
      setTotal(data.total);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur chargement employés');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [token, page, search, statutFilter, departementFilter]);

  const resetForm = () => setForm({
    matricule: '', utilisateur_id: '', civilite: 'M.', nom: '', prenom: '',
    nom_jeune_fille: '', date_naissance: '', lieu_naissance: '', nationalite: 'Algérienne',
    sexe: 'M', situation_familiale: 'Célibataire', nombre_enfants: 0,
    adresse: '', code_postal: '', ville: '', pays: 'Algérie', telephone: '',
    telephone_urgence: '', email_personnel: '', email_professionnel: '',
    numero_securite_sociale: '', num_cnas: '', num_casnos: '', rib: '', banque: '',
    date_embauche: new Date().toISOString().slice(0, 10), date_fin_essai: '', date_fin_contrat: '', type_contrat: 'CDI',
    statut: 'Actif', poste: '', departement: '', service: '', manager_id: '',
    coefficient: 100, categorie_professionnelle: '', convention_collective: '',
    salaire_base: 0, prime_anciennete: 0, prime_responsabilite: 0, prime_autre: 0,
    avantages_nature: '', mode_paiement: 'Virement', jour_paiement: 28
  });

  const openCreate = () => { resetForm(); setEditingEmploye(null); setShowModal(true); };

  const formatDateForInput = (dateStr: string | null | undefined): string => {
    if (!dateStr) return '';
    // Convert "2026-12-19T00:00:00.000Z" or "2026-12-19" to "2026-12-19"
    return dateStr.split('T')[0];
  };

  const openEdit = (e: any) => {
    setEditingEmploye(e);
    setForm({
      matricule: e.matricule, utilisateur_id: e.utilisateur_id || '', civilite: e.civilite || 'M.',
      nom: e.nom, prenom: e.prenom, nom_jeune_fille: e.nom_jeune_fille || '',
      date_naissance: formatDateForInput(e.date_naissance), lieu_naissance: e.lieu_naissance || '',
      nationalite: e.nationalite || 'Algérienne', sexe: e.sexe || 'M',
      situation_familiale: e.situation_familiale || 'Célibataire',
      nombre_enfants: e.nombre_enfants || 0, adresse: e.adresse || '',
      code_postal: e.code_postal || '', ville: e.ville || '', pays: e.pays || 'Algérie',
      telephone: e.telephone || '', telephone_urgence: e.telephone_urgence || '',
      email_personnel: e.email_personnel || '', email_professionnel: e.email_professionnel || '',
      numero_securite_sociale: e.numero_securite_sociale || '', num_cnas: e.num_cnas || '',
      num_casnos: e.num_casnos || '', rib: e.rib || '', banque: e.banque || '',
      date_embauche: formatDateForInput(e.date_embauche), date_fin_essai: formatDateForInput(e.date_fin_essai),
      date_fin_contrat: formatDateForInput(e.date_fin_contrat), type_contrat: e.type_contrat,
      statut: e.statut, poste: e.poste, departement: e.departement || '',
      service: e.service || '', manager_id: e.manager_id || '',
      coefficient: e.coefficient || 100, categorie_professionnelle: e.categorie_professionnelle || '',
      convention_collective: e.convention_collective || '', salaire_base: e.salaire_base || 0,
      prime_anciennete: e.prime_anciennete || 0, prime_responsabilite: e.prime_responsabilite || 0,
      prime_autre: e.prime_autre || 0, avantages_nature: e.avantages_nature || '',
      mode_paiement: e.mode_paiement || 'Virement', jour_paiement: e.jour_paiement || 28
    });
    setShowModal(true);
  };

  const openDetail = async (id: number) => {
    try {
      const data = await apiFetch(`/api/bureau/rh/employes/${id}`, { token });
      setShowDetail(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur chargement détail');
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const payload = { ...form } as Record<string, any>;
      // Convert empty strings to null/undefined for optional fields
      Object.keys(payload).forEach(k => {
        if (payload[k] === '') payload[k] = null;
      });
      // Remove null values for non-required fields
      const cleanPayload = Object.fromEntries(
        Object.entries(payload).filter(([, v]) => v !== null && v !== undefined)
      );

      if (editingEmploye) {
        await apiFetch(`/api/bureau/rh/employes/${editingEmploye.id}`, {
          method: 'PUT', token, body: JSON.stringify(cleanPayload)
        });
        setMessage('Employé mis à jour.');
      } else {
        await apiFetch('/api/bureau/rh/employes', {
          method: 'POST', token, body: JSON.stringify(cleanPayload)
        });
        setMessage('Employé créé.');
      }
      setShowModal(false);
      await load();
    } catch (err: any) {
      setError(err.message || 'Erreur sauvegarde');
    }
  };

  const deleteEmploye = async (id: number) => {
    if (!window.confirm(translateStatic('Supprimer cet employé ?'))) return;
    try {
      await apiFetch(`/api/bureau/rh/employes/${id}`, { method: 'DELETE', token });
      setMessage('Employé supprimé.');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur suppression');
    }
  };

  const formatDate = (d: string | null) => d ? new Date(d).toLocaleDateString('fr-FR') : '—';

  return (
    <>
      <div className="page-header">
        <div>
          <h2 className="page-title">
            <UserCheck size={20} strokeWidth={1.9} /> {" "}{translateStatic("Employés")}
          </h2>
          <p className="page-subtitle">
            {translateStatic("Gestion du personnel : fiches, contrats, rémunération, documents.")}
          </p>
        </div>
        <button className="btn btn-green" onClick={openCreate}>
          <Plus size={15} strokeWidth={1.8} /> {" "}{translateStatic("Nouvel Employé")}
        </button>
      </div>

      {error && <div className="alert-box alert-error">{error}</div>}
      {message && <div className="alert-box alert-success">{message}</div>}

      {/* Filtres */}
      <div className="card" style={{ marginBottom: 16, display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <div style={{ flex: 1, minWidth: 200 }}>
          <label className="form-label">{translateStatic("Recherche")}</label>
          <input
            className="input"
            placeholder={translateStatic("Matricule, nom, prénom, email...")}
            value={search}
            onChange={e => { setSearch(e.target.value); setPage(1); }}
          />
        </div>
        <div style={{ minWidth: 150 }}>
          <label className="form-label">{translateStatic("Statut")}</label>
          <select className="select" value={statutFilter} onChange={e => { setStatutFilter(e.target.value); setPage(1); }}>
            <option value="">{translateStatic("Tous")}</option>
            {Object.entries(STATUT_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
        <div style={{ minWidth: 150 }}>
          <label className="form-label">{translateStatic("Département")}</label>
          <select className="select" value={departementFilter} onChange={e => { setDepartementFilter(e.target.value); setPage(1); }}>
            <option value="">{translateStatic("Tous")}</option>
            {departements.map(d => <option key={d} value={d}>{d}</option>)}
          </select>
        </div>
      </div>

      {/* Tableau */}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>{translateStatic("Matricule")}</th>
              <th>{translateStatic("Nom / Prénom")}</th>
              <th>{translateStatic("Poste")}</th>
              <th>{translateStatic("Département")}</th>
              <th>{translateStatic("Contrat")}</th>
              <th>{translateStatic("Statut")}</th>
              <th>{translateStatic("Embauche")}</th>
              <th>{translateStatic("Salaire Base")}</th>
              <th>{translateStatic("Actions")}</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={9} style={{textAlign: 'center', padding: 40}}>{translateStatic("Chargement...")}</td></tr>
            ) : employes.length === 0 ? (
              <tr><td colSpan={9} style={{textAlign: 'center', padding: 40, color: 'var(--muted)'}}>{translateStatic("Aucun employé")}</td></tr>
            ) : (
              employes.map(e => (
                <tr key={e.id}>
                  <td><strong>{e.matricule}</strong></td>
                  <td>
                    <div style={{fontWeight: 600}}>{e.nom} {e.prenom}</div>
                    <div style={{fontSize: 11, color: 'var(--muted)'}}>{e.email_professionnel || e.email_personnel || '—'}</div>
                  </td>
                  <td>{e.poste}</td>
                  <td>{e.departement || '—'}</td>
                  <td>
                    <span className={`badge ${e.type_contrat === 'CDI' ? 'badge-green' : e.type_contrat === 'CDD' ? 'badge-orange' : 'badge-blue'}`}>
                      {TYPE_CONTRAT_LABELS[e.type_contrat] || e.type_contrat}
                    </span>
                    {e.date_fin_contrat && (
                      <div style={{fontSize: 10, color: 'var(--muted)', marginTop: 2}}>
                        Fin: {formatDate(e.date_fin_contrat)}
                      </div>
                    )}
                  </td>
                  <td>
                    <span className={`badge ${e.statut === 'Actif' ? 'badge-green' : e.statut === 'En congé' ? 'badge-blue' : 'badge-red'}`}>
                      {STATUT_LABELS[e.statut] || e.statut}
                    </span>
                  </td>
                  <td>{formatDate(e.date_embauche)}</td>
                  <td style={{fontWeight: 600}}>{fmtDA(e.salaire_base)}</td>
                  <td style={{display: 'flex', gap: 4, flexWrap: 'wrap'}}>
                    <button className="btn btn-muted" style={{padding: '4px 8px'}} onClick={() => openDetail(e.id)} title={translateStatic("Détail")}>
                      <Eye size={13} strokeWidth={2} />
                    </button>
                    <button className="btn btn-muted" style={{padding: '4px 8px'}} onClick={() => openEdit(e)} title={translateStatic("Modifier")}>
                      <Edit size={13} strokeWidth={2} />
                    </button>
                    <button className="btn btn-red" style={{padding: '4px 8px'}} onClick={() => deleteEmploye(e.id)} title={translateStatic("Supprimer")}>
                      <Trash2 size={13} strokeWidth={2} />
                    </button>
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
          <span>{translateStatic("Page")} {page} / {Math.ceil(total / limit)} ({total} {translateStatic("employés")})</span>
          <button className="btn btn-muted" onClick={() => setPage(p => Math.min(Math.ceil(total / limit), p + 1))} disabled={page >= Math.ceil(total / limit)}><ChevronRight size={16}/></button>
        </div>
      )}

      {/* Modal Création/Édition */}
      {showModal && (
        <div className="modal-overlay" onClick={() => setShowModal(false)}>
          <div className="modal-content" style={{width: '90%', maxWidth: '900px', maxHeight: '90vh', overflow: 'auto'}} onClick={e => e.stopPropagation()}>
            <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, paddingBottom: 12, borderBottom: '1px solid var(--border)'}}>
              <h3>{editingEmploye ? translateStatic("Modifier l'employé") : translateStatic("Nouvel Employé")}</h3>
              <button className="btn btn-ghost" onClick={() => setShowModal(false)}>✕</button>
            </div>
            <form onSubmit={submit}>
              <div style={{display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12}}>
                {/* Identité */}
                <div><label className="form-label">{translateStatic("Matricule")} *</label><input className="input" value={form.matricule} onChange={e => setForm({...form, matricule: e.target.value})} required /></div>
                <div><label className="form-label">{translateStatic("Civilité")}</label><select className="select" value={form.civilite} onChange={e => setForm({...form, civilite: e.target.value})}><option value="M.">M.</option><option value="Mme">Mme</option><option value="Mlle">Mlle</option></select></div>
                <div><label className="form-label">{translateStatic("Nom")} *</label><input className="input" value={form.nom} onChange={e => setForm({...form, nom: e.target.value})} required /></div>
                <div><label className="form-label">{translateStatic("Prénom")} *</label><input className="input" value={form.prenom} onChange={e => setForm({...form, prenom: e.target.value})} required /></div>
                <div><label className="form-label">{translateStatic("Nom jeune fille")}</label><input className="input" value={form.nom_jeune_fille} onChange={e => setForm({...form, nom_jeune_fille: e.target.value})} /></div>
                <div><label className="form-label">{translateStatic("Date naissance")}</label><input type="date" className="input" value={form.date_naissance} onChange={e => setForm({...form, date_naissance: e.target.value})} /></div>
                <div><label className="form-label">{translateStatic("Lieu naissance")}</label><input className="input" value={form.lieu_naissance} onChange={e => setForm({...form, lieu_naissance: e.target.value})} /></div>
                <div><label className="form-label">{translateStatic("Nationalité")}</label><input className="input" value={form.nationalite} onChange={e => setForm({...form, nationalite: e.target.value})} /></div>
                <div><label className="form-label">{translateStatic("Sexe")}</label><select className="select" value={form.sexe} onChange={e => setForm({...form, sexe: e.target.value})}><option value="M">M</option><option value="F">F</option></select></div>
                <div><label className="form-label">{translateStatic("Situation familiale")}</label><select className="select" value={form.situation_familiale} onChange={e => setForm({...form, situation_familiale: e.target.value})}><option value="Célibataire">Célibataire</option><option value="Marié(e)">Marié(e)</option><option value="Divorcé(e)">Divorcé(e)</option><option value="Veuf(ve)">Veuf(ve)</option></select></div>
                <div><label className="form-label">{translateStatic("Nombre enfants")}</label><input type="number" className="input" value={form.nombre_enfants} onChange={e => setForm({...form, nombre_enfants: Number(e.target.value)})} min={0} /></div>

                {/* Coordonnées */}
                <div><label className="form-label">{translateStatic("Adresse")}</label><input className="input" value={form.adresse} onChange={e => setForm({...form, adresse: e.target.value})} /></div>
                <div><label className="form-label">{translateStatic("Code postal")}</label><input className="input" value={form.code_postal} onChange={e => setForm({...form, code_postal: e.target.value})} /></div>
                <div><label className="form-label">{translateStatic("Ville")}</label><input className="input" value={form.ville} onChange={e => setForm({...form, ville: e.target.value})} /></div>
                <div><label className="form-label">{translateStatic("Pays")}</label><input className="input" value={form.pays} onChange={e => setForm({...form, pays: e.target.value})} /></div>
                <div><label className="form-label">{translateStatic("Téléphone")}</label><input className="input" value={form.telephone} onChange={e => setForm({...form, telephone: e.target.value})} /></div>
                <div><label className="form-label">{translateStatic("Tél. urgence")}</label><input className="input" value={form.telephone_urgence} onChange={e => setForm({...form, telephone_urgence: e.target.value})} /></div>
                <div><label className="form-label">{translateStatic("Email personnel")}</label><input type="email" className="input" value={form.email_personnel} onChange={e => setForm({...form, email_personnel: e.target.value})} /></div>
                <div><label className="form-label">{translateStatic("Email professionnel")}</label><input type="email" className="input" value={form.email_professionnel} onChange={e => setForm({...form, email_professionnel: e.target.value})} /></div>

                {/* Identifiants sociaux */}
                <div><label className="form-label">{translateStatic("N° Sécurité Sociale")}</label><input className="input" value={form.numero_securite_sociale} onChange={e => setForm({...form, numero_securite_sociale: e.target.value})} /></div>
                <div><label className="form-label">{translateStatic("N° CNAS")}</label><input className="input" value={form.num_cnas} onChange={e => setForm({...form, num_cnas: e.target.value})} /></div>
                <div><label className="form-label">{translateStatic("N° CASNOS")}</label><input className="input" value={form.num_casnos} onChange={e => setForm({...form, num_casnos: e.target.value})} /></div>
                <div><label className="form-label">{translateStatic("RIB / IBAN")}</label><input className="input" value={form.rib} onChange={e => setForm({...form, rib: e.target.value})} /></div>
                <div><label className="form-label">{translateStatic("Banque")}</label><input className="input" value={form.banque} onChange={e => setForm({...form, banque: e.target.value})} /></div>

                {/* Professionnel */}
                <div><label className="form-label">{translateStatic("Date embauche")} *</label><input type="date" className="input" value={form.date_embauche} onChange={e => setForm({...form, date_embauche: e.target.value})} required /></div>
                <div><label className="form-label">{translateStatic("Fin période essai")}</label><input type="date" className="input" value={form.date_fin_essai} onChange={e => setForm({...form, date_fin_essai: e.target.value})} /></div>
                <div><label className="form-label">{translateStatic("Fin contrat (CDD)")}</label><input type="date" className="input" value={form.date_fin_contrat} onChange={e => setForm({...form, date_fin_contrat: e.target.value})} /></div>
                <div><label className="form-label">{translateStatic("Type contrat")} *</label><select className="select" value={form.type_contrat} onChange={e => setForm({...form, type_contrat: e.target.value})} required><option value="CDI">CDI</option><option value="CDD">CDD</option><option value="Stage">Stage</option><option value="Intérim">Intérim</option><option value="Apprentissage">Apprentissage</option><option value="Freelance">Freelance</option></select></div>
                <div><label className="form-label">{translateStatic("Statut")} *</label><select className="select" value={form.statut} onChange={e => setForm({...form, statut: e.target.value})} required><option value="Actif">Actif</option><option value="En congé">En congé</option><option value="Suspendu">Suspendu</option><option value="Démissionné">Démissionné</option><option value="Licencié">Licencié</option><option value="Retraité">Retraité</option></select></div>
                <div><label className="form-label">{translateStatic("Poste")} *</label><input className="input" value={form.poste} onChange={e => setForm({...form, poste: e.target.value})} required /></div>
                <div><label className="form-label">{translateStatic("Département")}</label><input className="input" value={form.departement} onChange={e => setForm({...form, departement: e.target.value})} list="depts" /><datalist id="depts">{departements.map(d => <option key={d} value={d}/>)}</datalist></div>
                <div><label className="form-label">{translateStatic("Service")}</label><input className="input" value={form.service} onChange={e => setForm({...form, service: e.target.value})} /></div>
                <div><label className="form-label">{translateStatic("Manager (ID)")}</label><input type="number" className="input" value={form.manager_id} onChange={e => setForm({...form, manager_id: e.target.value})} placeholder="ID employé manager" /></div>
                <div><label className="form-label">{translateStatic("Coefficient")}</label><input type="number" className="input" value={form.coefficient} onChange={e => setForm({...form, coefficient: Number(e.target.value)})} min={1} /></div>
                <div><label className="form-label">{translateStatic("Catégorie pro.")}</label><input className="input" value={form.categorie_professionnelle} onChange={e => setForm({...form, categorie_professionnelle: e.target.value})} /></div>
                <div><label className="form-label">{translateStatic("Conv. collective")}</label><input className="input" value={form.convention_collective} onChange={e => setForm({...form, convention_collective: e.target.value})} /></div>

                {/* Rémunération */}
                <div><label className="form-label">{translateStatic("Salaire base")}</label><input type="number" step="0.01" className="input" value={form.salaire_base} onChange={e => setForm({...form, salaire_base: Number(e.target.value)})} min={0} /></div>
                <div><label className="form-label">{translateStatic("Prime ancienneté")}</label><input type="number" step="0.01" className="input" value={form.prime_anciennete} onChange={e => setForm({...form, prime_anciennete: Number(e.target.value)})} min={0} /></div>
                <div><label className="form-label">{translateStatic("Prime responsabilité")}</label><input type="number" step="0.01" className="input" value={form.prime_responsabilite} onChange={e => setForm({...form, prime_responsabilite: Number(e.target.value)})} min={0} /></div>
                <div><label className="form-label">{translateStatic("Prime autre")}</label><input type="number" step="0.01" className="input" value={form.prime_autre} onChange={e => setForm({...form, prime_autre: Number(e.target.value)})} min={0} /></div>
                <div><label className="form-label">{translateStatic("Avantages nature")}</label><input className="input" value={form.avantages_nature} onChange={e => setForm({...form, avantages_nature: e.target.value})} /></div>
                <div><label className="form-label">{translateStatic("Mode paiement")}</label><select className="select" value={form.mode_paiement} onChange={e => setForm({...form, mode_paiement: e.target.value})}><option value="Virement">Virement</option><option value="Espèces">Espèces</option><option value="Chèque">Chèque</option></select></div>
                <div><label className="form-label">{translateStatic("Jour paiement")}</label><input type="number" className="input" value={form.jour_paiement} onChange={e => setForm({...form, jour_paiement: Number(e.target.value)})} min={1} max={31} /></div>
              </div>
              <div style={{display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16, paddingTop: 12, borderTop: '1px solid var(--border)'}}>
                <button type="button" className="btn btn-muted" onClick={() => setShowModal(false)}>{translateStatic("Annuler")}</button>
                <button type="submit" className="btn btn-green">{editingEmploye ? translateStatic("Enregistrer") : translateStatic("Créer")}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Détail */}
      {showDetail && (
        <div className="modal-overlay" onClick={() => setShowDetail(null)}>
          <div className="modal-content" style={{width: '90%', maxWidth: '1000px', maxHeight: '90vh', overflow: 'auto'}} onClick={e => e.stopPropagation()}>
            <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, paddingBottom: 12, borderBottom: '1px solid var(--border)'}}>
              <h3>{translateStatic("Fiche Employé")} — {showDetail.nom} {showDetail.prenom} ({showDetail.matricule})</h3>
              <button className="btn btn-ghost" onClick={() => setShowDetail(null)}>✕</button>
            </div>
            <div style={{display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: 16}}>
              <div>
                <h4 style={{margin: '0 0 8px', color: 'var(--accent)'}}>{translateStatic("Identité")}</h4>
                <p><strong>{translateStatic("Matricule:")}</strong> {showDetail.matricule}</p>
                <p><strong>{translateStatic("Nom:")}</strong> {showDetail.civilite} {showDetail.nom} {showDetail.prenom}</p>
                <p><strong>{translateStatic("Né le:")}</strong> {formatDate(showDetail.date_naissance)} à {showDetail.lieu_naissance}</p>
                <p><strong>{translateStatic("Nationalité:")}</strong> {showDetail.nationalite}</p>
                <p><strong>{translateStatic("Sexe:")}</strong> {showDetail.sexe === 'M' ? 'Homme' : 'Femme'}</p>
                <p><strong>{translateStatic("Situation:")}</strong> {showDetail.situation_familiale} ({showDetail.nombre_enfants} enfants)</p>
                <p><strong>{translateStatic("Adresse:")}</strong> {showDetail.adresse}, {showDetail.code_postal} {showDetail.ville}, {showDetail.pays}</p>
                <p><strong>{translateStatic("Tél:")}</strong> {showDetail.telephone} <strong>{translateStatic("Urgence:")}</strong> {showDetail.telephone_urgence}</p>
                <p><strong>{translateStatic("Email pro:")}</strong> {showDetail.email_professionnel}</p>
                <p><strong>{translateStatic("Email perso:")}</strong> {showDetail.email_personnel}</p>
              </div>
              <div>
                <h4 style={{margin: '0 0 8px', color: 'var(--accent)'}}>{translateStatic("Identifiants Sociaux")}</h4>
                <p><strong>N° SS:</strong> {showDetail.numero_securite_sociale || '—'}</p>
                <p><strong>CNAS:</strong> {showDetail.num_cnas || '—'}</p>
                <p><strong>CASNOS:</strong> {showDetail.num_casnos || '—'}</p>
                <p><strong>RIB:</strong> {showDetail.rib || '—'}</p>
                <p><strong>Banque:</strong> {showDetail.banque || '—'}</p>
              </div>
              <div>
                <h4 style={{margin: '0 0 8px', color: 'var(--accent)'}}>{translateStatic("Contrat")}</h4>
                <p><strong>{translateStatic("Poste:")}</strong> {showDetail.poste}</p>
                <p><strong>{translateStatic("Département:")}</strong> {showDetail.departement || '—'}</p>
                <p><strong>{translateStatic("Service:")}</strong> {showDetail.service || '—'}</p>
                <p><strong>{translateStatic("Manager:")}</strong> {showDetail.manager_nom ? `${showDetail.manager_prenom} ${showDetail.manager_nom}` : '—'}</p>
                <p><strong>{translateStatic("Type:")}</strong> <span className={`badge ${showDetail.type_contrat === 'CDI' ? 'badge-green' : 'badge-orange'}`}>{TYPE_CONTRAT_LABELS[showDetail.type_contrat]}</span></p>
                <p><strong>{translateStatic("Statut:")}</strong> <span className={`badge ${showDetail.statut === 'Actif' ? 'badge-green' : 'badge-red'}`}>{STATUT_LABELS[showDetail.statut]}</span></p>
                <p><strong>{translateStatic("Embauche:")}</strong> {formatDate(showDetail.date_embauche)}</p>
                <p><strong>{translateStatic("Fin essai:")}</strong> {formatDate(showDetail.date_fin_essai)}</p>
                <p><strong>{translateStatic("Fin contrat:")}</strong> {formatDate(showDetail.date_fin_contrat)}</p>
                <p><strong>{translateStatic("Coefficient:")}</strong> {showDetail.coefficient}</p>
                <p><strong>{translateStatic("Catégorie:")}</strong> {showDetail.categorie_professionnelle || '—'}</p>
              </div>
              <div>
                <h4 style={{margin: '0 0 8px', color: 'var(--accent)'}}>{translateStatic("Rémunération")}</h4>
                <p><strong>{translateStatic("Salaire base:")}</strong> {fmtDA(showDetail.salaire_base)}</p>
                <p><strong>{translateStatic("Prime ancienneté:")}</strong> {fmtDA(showDetail.prime_anciennete)}</p>
                <p><strong>{translateStatic("Prime responsabilité:")}</strong> {fmtDA(showDetail.prime_responsabilite)}</p>
                <p><strong>{translateStatic("Prime autre:")}</strong> {fmtDA(showDetail.prime_autre)}</p>
                <p><strong>{translateStatic("Avantages nature:")}</strong> {showDetail.avantages_nature || '—'}</p>
                <p><strong>{translateStatic("Mode paiement:")}</strong> {showDetail.mode_paiement}</p>
                <p><strong>{translateStatic("Jour paiement:")}</strong> {showDetail.jour_paiement}</p>
              </div>
              <div>
                <h4 style={{margin: '0 0 8px', color: 'var(--accent)'}}>{translateStatic("Soldes Congés (Année Courante)")}</h4>
                {showDetail.soldes_conges?.length > 0 ? (
                  <div className="table-wrap" style={{maxHeight: 200}}>
                    <table style={{fontSize: 12}}>
                      <thead><tr><th>{translateStatic("Type")}</th><th>{translateStatic("Acquis")}</th><th>{translateStatic("Pris")}</th><th>{translateStatic("Report")}</th><th>{translateStatic("Solde")}</th></tr></thead>
                      <tbody>
                        {showDetail.soldes_conges.map((s: any) => (
                          <tr key={s.type_conge_id}>
                            <td><span style={{display: 'inline-block', width: 12, height: 12, borderRadius: 3, background: s.couleur, marginRight: 6, verticalAlign: 'middle'}}></span>{s.libelle}</td>
                            <td>{s.acquis}</td>
                            <td>{s.pris}</td>
                            <td>{s.reporte}</td>
                            <td style={{fontWeight: 700, color: Number(s.solde) < 0 ? 'var(--red)' : 'var(--green)'}}>{s.solde}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p style={{color: 'var(--muted)'}}>{translateStatic("Aucun solde défini")}</p>
                )}
              </div>
              <div>
                <h4 style={{margin: '0 0 8px', color: 'var(--accent)'}}>{translateStatic("Pointages Récents (30j)")}</h4>
                {showDetail.pointages?.length > 0 ? (
                  <div className="table-wrap" style={{maxHeight: 200}}>
                    <table style={{fontSize: 12}}>
                      <thead><tr><th>{translateStatic("Date")}</th><th>{translateStatic("Entrée M")}</th><th>{translateStatic("Sortie M")}</th><th>{translateStatic("Entrée A")}</th><th>{translateStatic("Sortie A")}</th><th>{translateStatic("Heures")}</th><th>{translateStatic("Statut")}</th></tr></thead>
                      <tbody>
                        {showDetail.pointages.map((p: any) => (
                          <tr key={p.id}>
                            <td>{formatDate(p.date_pointage)}</td>
                            <td>{p.heure_entree_matin || '—'}</td>
                            <td>{p.heure_sortie_matin || '—'}</td>
                            <td>{p.heure_entree_aprem || '—'}</td>
                            <td>{p.heure_sortie_aprem || '—'}</td>
                            <td>{p.duree_travail_heures || 0}h</td>
                            <td><span className={`badge ${p.statut === 'Normal' ? 'badge-green' : 'badge-orange'}`}>{p.statut}</span></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p style={{color: 'var(--muted)'}}>{translateStatic("Aucun pointage")}</p>
                )}
              </div>
              <div>
                <h4 style={{margin: '0 0 8px', color: 'var(--accent)'}}>{translateStatic("Congés en Cours / À Venir")}</h4>
                {showDetail.conges?.length > 0 ? (
                  <div className="table-wrap" style={{maxHeight: 200}}>
                    <table style={{fontSize: 12}}>
                      <thead><tr><th>{translateStatic("Type")}</th><th>{translateStatic("Du")}</th><th>{translateStatic("Au")}</th><th>{translateStatic("Jours")}</th><th>{translateStatic("Statut")}</th></tr></thead>
                      <tbody>
                        {showDetail.conges.map((c: any) => (
                          <tr key={c.id}>
                            <td><span style={{display: 'inline-block', width: 12, height: 12, borderRadius: 3, background: c.couleur, marginRight: 6, verticalAlign: 'middle'}}></span>{c.libelle}</td>
                            <td>{formatDate(c.date_debut)}</td>
                            <td>{formatDate(c.date_fin)}</td>
                            <td>{c.nombre_jours}</td>
                            <td><span className={`badge ${c.statut === 'Validé' ? 'badge-green' : c.statut === 'Refusé' ? 'badge-red' : 'badge-orange'}`}>{c.statut}</span></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p style={{color: 'var(--muted)'}}>{translateStatic("Aucun congé")}</p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Onglets supplémentaires pour Avances, Échéances, Variables Paie */}
      {showDetail && (
        <div className="modal-overlay" onClick={() => setShowDetail(null)}>
          <div className="modal-content" style={{width: '90%', maxWidth: '1200px', maxHeight: '90vh', overflow: 'auto'}} onClick={e => e.stopPropagation()}>
            <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, paddingBottom: 12, borderBottom: '1px solid var(--border)'}}>
              <h3>{translateStatic("Détail Complet Employé")} — {showDetail.nom} {showDetail.prenom} ({showDetail.matricule})</h3>
              <button className="btn btn-ghost" onClick={() => setShowDetail(null)}>✕</button>
            </div>

            <div className="tabs" style={{marginBottom: 16}}>
              <button type="button" className={`tab-btn ${detailTab === 'avances' ? 'active' : ''}`} onClick={() => setDetailTab('avances')}>
                <CreditCard size={15} strokeWidth={1.8} /> {" "}{translateStatic("Avances & Prêts")} {showDetail.avances && showDetail.avances.length > 0 && <span className="badge badge-blue">{showDetail.avances.length}</span>}
              </button>
              <button type="button" className={`tab-btn ${detailTab === 'echeances' ? 'active' : ''}`} onClick={() => setDetailTab('echeances')}>
                <FileSpreadsheet size={15} strokeWidth={1.8} /> {" "}{translateStatic("Échéances")} {showDetail.echeances && showDetail.echeances.length > 0 && <span className="badge badge-orange">{showDetail.echeances.length}</span>}
              </button>
              <button type="button" className={`tab-btn ${detailTab === 'variables_paie' ? 'active' : ''}`} onClick={() => setDetailTab('variables_paie')}>
                <Calculator size={15} strokeWidth={1.8} /> {" "}{translateStatic("Variables Paie")} {showDetail.variables_paie && showDetail.variables_paie.length > 0 && <span className="badge badge-green">{showDetail.variables_paie.length}</span>}
              </button>
            </div>

            {detailTab === 'avances' && (
              <div>
                <h4 style={{margin: '0 0 12px', color: 'var(--accent)'}}>{translateStatic("Avances / Prêts de l'employé")}</h4>
                {showDetail.avances?.length > 0 ? (
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>{translateStatic("N°")}</th>
                          <th>{translateStatic("Type")}</th>
                          <th>{translateStatic("Montant Dem.")}</th>
                          <th>{translateStatic("Montant Acc.")}</th>
                          <th>{translateStatic("Versé")}</th>
                          <th>{translateStatic("Remboursé")}</th>
                          <th>{translateStatic("Solde")}</th>
                          <th>{translateStatic("Statut")}</th>
                          <th>{translateStatic("Demandée le")}</th>
                          <th>{translateStatic("Éch. restantes")}</th>
                          <th>{translateStatic("À rembourser")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {showDetail.avances.map((a: any) => (
                          <tr key={a.id}>
                            <td><strong style={{fontSize: 11}}>{a.numero}</strong></td>
                            <td><span className="badge badge-blue">{TYPE_AVANCE_LABELS[a.type] || a.type}</span></td>
                            <td>{fmtDA(a.montant_demande)}</td>
                            <td>{fmtDA(a.montant_accorde || a.montant_demande)}</td>
                            <td>{fmtDA(a.montant_verse || 0)}</td>
                            <td>{fmtDA(a.montant_rembourse || 0)}</td>
                            <td style={{fontWeight: 700, color: Number(a.solde_restant || 0) > 0 ? 'var(--orange)' : 'var(--green)'}}>{fmtDA(a.solde_restant || 0)}</td>
                            <td><span className={`badge ${STATUT_AVANCE_BADGE[a.statut] || 'badge-gray'}`}>{STATUT_AVANCE_LABELS[a.statut] || a.statut}</span></td>
                            <td>{formatDate(a.date_demande)}</td>
                            <td style={{fontWeight: 600, color: a.echeances_restantes > 0 ? 'var(--orange)' : 'var(--green)'}}>{a.echeances_restantes || 0}</td>
                            <td style={{color: 'var(--red)', fontWeight: 600}}>{fmtDA(a.total_a_rembourser || 0)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p style={{color: 'var(--muted)', textAlign: 'center', padding: 20}}>{translateStatic("Aucune avance pour cet employé")}</p>
                )}
              </div>
            )}

            {detailTab === 'echeances' && (
              <div>
                <h4 style={{margin: '0 0 12px', color: 'var(--accent)'}}>{translateStatic("Toutes les échéances de remboursement")}</h4>
                {showDetail.echeances?.length > 0 ? (
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>{translateStatic("Avance N°")}</th>
                          <th>{translateStatic("Type")}</th>
                          <th>{translateStatic("Échéance")}</th>
                          <th>{translateStatic("Date")}</th>
                          <th>{translateStatic("Capital")}</th>
                          <th>{translateStatic("Intérêts")}</th>
                          <th>{translateStatic("Total")}</th>
                          <th>{translateStatic("Statut")}</th>
                          <th>{translateStatic("Payé le")}</th>
                          <th>{translateStatic("Mode")}</th>
                          <th>{translateStatic("Période paie")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {showDetail.echeances.map((ec: any) => {
                          const isRetard = ec.statut === 'En retard' || (ec.statut === 'A payer' && new Date(ec.date_echeance) < new Date());
                          return (
                            <tr key={ec.id} style={{background: isRetard ? 'rgba(239, 68, 68, 0.05)' : undefined}}>
                              <td><strong style={{fontSize: 11}}>{ec.avance_numero}</strong></td>
                              <td><span className="badge badge-blue">{TYPE_AVANCE_LABELS[ec.avance_type] || ec.avance_type}</span></td>
                              <td>{ec.numero_echeance}</td>
                              <td style={{fontWeight: isRetard ? 700 : 400}}>{formatDate(ec.date_echeance)}</td>
                              <td>{fmtDA(ec.montant_capital)}</td>
                              <td>{fmtDA(ec.montant_interets)}</td>
                              <td style={{fontWeight: 600}}>{fmtDA(ec.montant_total)}</td>
                              <td><span className={`badge ${ec.statut === 'Payee' ? 'badge-green' : ec.statut === 'Partielle' ? 'badge-blue' : ec.statut === 'En retard' ? 'badge-red' : 'badge-orange'}`}>{ec.statut}</span></td>
                              <td>{formatDate(ec.date_paiement)}</td>
                              <td>{ec.mode_paiement || '—'}</td>
                              <td>{ec.periode_paie || '—'}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot>
                        <tr style={{fontWeight: 700}}>
                          <td colSpan={4} style={{textAlign: 'right'}}>{translateStatic("TOTAL")}</td>
                          <td>{fmtDA(showDetail.echeances.reduce((s: number, e: any) => s + Number(e.montant_capital || 0), 0))}</td>
                          <td>{fmtDA(showDetail.echeances.reduce((s: number, e: any) => s + Number(e.montant_interets || 0), 0))}</td>
                          <td>{fmtDA(showDetail.echeances.reduce((s: number, e: any) => s + Number(e.montant_total || 0), 0))}</td>
                          <td colSpan={3}></td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                ) : (
                  <p style={{color: 'var(--muted)', textAlign: 'center', padding: 20}}>{translateStatic("Aucune échéance")}</p>
                )}
              </div>
            )}

            {detailTab === 'variables_paie' && (
              <div>
                <h4 style={{margin: '0 0 12px', color: 'var(--accent)'}}>{translateStatic("Variables de paie par période")}</h4>
                {showDetail.variables_paie?.length > 0 ? (
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>{translateStatic("Période")}</th>
                          <th>{translateStatic("Code")}</th>
                          <th>{translateStatic("Libellé")}</th>
                          <th>{translateStatic("Type")}</th>
                          <th>{translateStatic("Montant")}</th>
                          <th>{translateStatic("Base")}</th>
                          <th>{translateStatic("Taux %")}</th>
                          <th>{translateStatic("Validée")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {showDetail.variables_paie.map((v: any) => (
                          <tr key={v.id}>
                            <td>{v.periode}</td>
                            <td><strong>{v.code}</strong></td>
                            <td>{v.libelle}</td>
                            <td><span className={`badge ${v.type === 'Gain' ? 'badge-green' : v.type === 'Retenue' ? 'badge-red' : 'badge-orange'}`}>{v.type}</span></td>
                            <td style={{fontWeight: 600, color: v.type === 'Gain' ? 'var(--green)' : v.type === 'Retenue' ? 'var(--red)' : 'var(--orange)'}}>{fmtDA(v.montant)}</td>
                            <td>{v.base_calcul ? fmtDA(v.base_calcul) : '—'}</td>
                            <td>{v.taux ? v.taux + '%' : '—'}</td>
                            <td>{v.valide ? '✓' : '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p style={{color: 'var(--muted)', textAlign: 'center', padding: 20}}>{translateStatic("Aucune variable de paie")}</p>
                )}
              </div>
            )}

          </div>
        </div>
      )}
    </>
  );
}