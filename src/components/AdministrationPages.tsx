import { translateStatic } from '../i18n.tsx';
import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Building2,
  FileSpreadsheet,
  FileText,
  Globe,
  KeyRound,
  Link2,
  Printer,
  Receipt,
  RotateCcw,
  ScrollText,
  ShieldCheck,
  Tag,
  Trash2,
  AlertCircle,
  CheckCircle,
  Loader2,
} from 'lucide-react';
import { apiFetch, THEMES, THEME_OPTIONS } from '../api.ts';
import type { ThemeKey, LicenseStatus, LicenseActivationResult, SyncResponse } from '../api.ts';

function downloadCsv(content: string, filename: string) {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

// ══════════════════════════════════════════════════════════════
// UTILISATEURS & RBAC (Création, Édition, Activer/Désactiver, Reset MDP)
// ══════════════════════════════════════════════════════════════
export function UtilisateursPage({ token }: { token: string }) {
  const [users, setUsers] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [userForm, setUserForm] = useState({
    username: '',
    nom_complet: '',
    password: '',
    role: 'vendeur',
  });

  const [editUser, setEditUser] = useState<any>(null);
  const [editForm, setEditForm] = useState({
    nom_complet: '',
    role: 'vendeur',
    actif: 1,
  });

  const [resetUser, setResetUser] = useState<any>(null);
  const [resetPwd, setResetPwd] = useState('');

  const load = async () => {
    setError(null);
    try {
      setUsers(await apiFetch('/api/bureau/utilisateurs', { token }));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur chargement utilisateurs');
    }
  };

  useEffect(() => {
    load();
  }, [token]);

  const submitCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/api/bureau/utilisateurs', {
        method: 'POST',
        token,
        body: JSON.stringify(userForm),
      });
      setUserForm({ username: '', nom_complet: '', password: '', role: 'vendeur' });
      setMessage('Compte utilisateur créé.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur création compte');
    }
  };

  const submitEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editUser) return;
    setError(null);
    try {
      await apiFetch(`/api/bureau/utilisateurs/${editUser.id}`, {
        method: 'PUT',
        token,
        body: JSON.stringify(editForm),
      });
      setEditUser(null);
      setMessage('Utilisateur modifié.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur modification');
    }
  };

  const toggleActif = async (u: any) => {
    setError(null);
    try {
      await apiFetch(`/api/bureau/utilisateurs/${u.id}`, {
        method: 'PUT',
        token,
        body: JSON.stringify({ actif: u.actif ? 0 : 1 }),
      });
      setMessage(u.actif ? `Compte ${u.username} désactivé.` : `Compte ${u.username} réactivé.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur changement statut');
    }
  };

  const submitResetPwd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetUser) return;
    setError(null);
    try {
      await apiFetch(`/api/bureau/utilisateurs/${resetUser.id}/reset-password`, {
        method: 'POST',
        token,
        body: JSON.stringify({ password: resetPwd }),
      });
      setResetUser(null);
      setResetPwd('');
      setMessage(`Mot de passe réinitialisé pour ${resetUser.username}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur réinitialisation mot de passe');
    }
  };

  return (
    <>
      <div className="page-header">
        <div>
          <h2 className="page-title">
            <ShieldCheck size={20} strokeWidth={1.9} /> {" "}{translateStatic("Utilisateurs & Droits RBAC")}</h2>
          <p className="page-subtitle">{translateStatic("Gestion des accès, rôles, activation et mots de passe")}</p>
        </div>
      </div>

      {error && <div className="alert-box alert-error">{error}</div>}
      {message && <div className="alert-box alert-success">{message}</div>}

      <div className="card" style={{ marginBottom: 16 }}>
        <h4 className="icon-inline" style={{ margin: '0 0 8px' }}>
          <Link2 size={15} strokeWidth={1.9} /> {" "}{translateStatic("Accès Séparés des Portails (Sécurité)")}</h4>
        <p style={{ margin: '0 0 10px', fontSize: 12, color: 'var(--muted)' }}>
          {translateStatic("La connexion Bureau / Administration est masquée de l'écran client. Partagez uniquement le lien client ci-dessous :")}</p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, fontSize: 12 }}>
          <div className="icon-inline" style={{ padding: '6px 10px', borderRadius: 8, background: 'var(--bg)', border: '1px solid var(--border)' }}>
            <Building2 size={14} strokeWidth={1.8} /> <strong>{translateStatic("Bureau / Admin / Comptable :")}</strong> <code>{window.location.origin}{translateStatic("/bureau")}</code>
          </div>
          <div className="icon-inline" style={{ padding: '6px 10px', borderRadius: 8, background: 'var(--bg)', border: '1px solid var(--border)' }}>
            <Globe size={14} strokeWidth={1.8} /> <strong>{translateStatic("Portail Client :")}</strong> <code>{window.location.origin}{translateStatic("/client")}</code>
          </div>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h4 style={{ margin: '0 0 10px' }}>{translateStatic("+ Créer un Compte Utilisateur")}</h4>
        <form onSubmit={submitCreate} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input
            className="input"
            placeholder={translateStatic("Identifiant")}
            value={userForm.username}
            onChange={(e) => setUserForm({ ...userForm, username: e.target.value })}
            required
          />
          <input
            className="input"
            placeholder={translateStatic("Nom complet")}
            value={userForm.nom_complet}
            onChange={(e) => setUserForm({ ...userForm, nom_complet: e.target.value })}
            required
          />
          <input
            type="password"
            className="input"
            placeholder={translateStatic("Mot de passe (min 6)")}
            value={userForm.password}
            onChange={(e) => setUserForm({ ...userForm, password: e.target.value })}
            required
          />
          <select
            className="select"
            value={userForm.role}
            onChange={(e) => setUserForm({ ...userForm, role: e.target.value })}
          >
            <option value="admin">{translateStatic("Administrateur")}</option>
            <option value="gestionnaire">{translateStatic("Gestionnaire")}</option>
            <option value="comptable">{translateStatic("Comptable")}</option>
            <option value="vendeur">{translateStatic("Vendeur")}</option>
            <option value="caissier">{translateStatic("Caissier")}</option>
            <option value="lecture_seule">{translateStatic("Lecture seule")}</option>
          </select>
          <button className="btn btn-green" type="submit">
            {translateStatic("+ Créer")}</button>
        </form>
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>{translateStatic("Identifiant")}</th>
              <th>{translateStatic("Nom complet")}</th>
              <th>{translateStatic("Rôle")}</th>
              <th>{translateStatic("Statut")}</th>
              <th>{translateStatic("Dernière connexion")}</th>
              <th>{translateStatic("Actions")}</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} style={{ opacity: u.actif ? 1 : 0.6 }}>
                <td style={{ fontWeight: 600 }}>{u.username}</td>
                <td>{u.nom_complet}</td>
                <td>
                  <span className="badge badge-blue">{u.role_libelle}</span>
                </td>
                <td>
                  <span className={`badge ${u.actif ? 'badge-green' : 'badge-red'}`}>
                    {u.actif ? 'Actif' : 'Désactivé'}
                  </span>
                </td>
                <td>{u.derniere_connexion || '—'}</td>
                <td style={{ display: 'flex', gap: 6, flexWrap: 'nowrap' }}>
                  <button
                    className="btn btn-muted"
                    style={{ padding: '4px 8px', fontSize: 11 }}
                    onClick={() => {
                      setEditUser(u);
                      setEditForm({
                        nom_complet: u.nom_complet,
                        role: u.role,
                        actif: u.actif,
                      });
                    }}
                  >
                    {translateStatic("✏ Modifier")}</button>
                  <button
                    className="btn btn-orange"
                    style={{ padding: '4px 8px', fontSize: 11 }}
                    onClick={() => {
                      setResetUser(u);
                      setResetPwd('');
                    }}
                  >
                    {translateStatic("🔑 Reset MDP")}</button>
                  {u.username !== 'admin' && (
                    <button
                      className={`btn ${u.actif ? 'btn-red' : 'btn-green'}`}
                      style={{ padding: '4px 8px', fontSize: 11 }}
                      onClick={() => toggleActif(u)}
                    >
                      {u.actif ? '⏻ Désactiver' : '▶ Activer'}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {editUser && (
        <div className="modal-backdrop">
          <div className="modal-panel" style={{ maxWidth: 420 }}>
            <h3 style={{ marginTop: 0 }}>{translateStatic("✏ Modifier —")}{" "}{editUser.username}</h3>
            <form onSubmit={submitEdit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="form-field">
                <label>{translateStatic("Nom complet")}</label>
                <input
                  className="input"
                  value={editForm.nom_complet}
                  onChange={(e) => setEditForm({ ...editForm, nom_complet: e.target.value })}
                  required
                />
              </div>
              <div className="form-field">
                <label>{translateStatic("Rôle RBAC")}</label>
                <select
                  className="select"
                  value={editForm.role}
                  onChange={(e) => setEditForm({ ...editForm, role: e.target.value })}
                >
                  <option value="admin">{translateStatic("Administrateur")}</option>
                  <option value="gestionnaire">{translateStatic("Gestionnaire")}</option>
                  <option value="comptable">{translateStatic("Comptable")}</option>
                  <option value="vendeur">{translateStatic("Vendeur")}</option>
                  <option value="caissier">{translateStatic("Caissier")}</option>
                  <option value="lecture_seule">{translateStatic("Lecture seule")}</option>
                </select>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" className="btn btn-muted" onClick={() => setEditUser(null)}>
                  {translateStatic("Annuler")}</button>
                <button type="submit" className="btn btn-green">
                  {translateStatic("Enregistrer")}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {resetUser && (
        <div className="modal-backdrop">
          <div className="modal-panel" style={{ maxWidth: 400 }}>
            <h3 style={{ marginTop: 0 }}>{translateStatic("🔑 Réinitialiser Mot de Passe —")}{" "}{resetUser.username}</h3>
            <form onSubmit={submitResetPwd} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="form-field">
                <label>{translateStatic("Nouveau mot de passe (min 6 caractères)")}</label>
                <input
                  type="password"
                  className="input"
                  minLength={6}
                  value={resetPwd}
                  onChange={(e) => setResetPwd(e.target.value)}
                  required
                />
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" className="btn btn-muted" onClick={() => setResetUser(null)}>
                  {translateStatic("Annuler")}</button>
                <button type="submit" className="btn btn-orange">
                  {translateStatic("Réinitialiser")}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}

// ══════════════════════════════════════════════════════════════
// JOURNAL D'AUDIT (Filtres, Pagination, Export CSV)
// ══════════════════════════════════════════════════════════════
export function JournalAuditPage({ token }: { token: string }) {
  const [rows, setRows] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('Toutes');
  const [page, setPage] = useState(1);
  const pageSize = 25;
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<any[]>('/api/bureau/journal-audit', { token })
      .then(setRows)
      .catch((e) => setError(e instanceof Error ? e.message : 'Erreur journal audit'));
  }, [token]);

  const actions = Array.from(new Set(rows.map((r) => r.action)));
  const filtered = rows
    .filter((a) => actionFilter === 'Toutes' || a.action === actionFilter)
    .filter(
      (a) =>
        !search ||
        (a.utilisateur || '').toLowerCase().includes(search.toLowerCase()) ||
        (a.action || '').toLowerCase().includes(search.toLowerCase()) ||
        (a.details || '').toLowerCase().includes(search.toLowerCase())
    );

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const paginated = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const exportCsv = () => {
    const header = ['Horodatage', 'Utilisateur', 'Action', 'Cible', 'Détails', 'Résultat'].join(';');
    const lines = filtered.map((a) =>
      [
        a.date_action,
        a.utilisateur,
        a.action,
        a.cible_type ? `${a.cible_type}#${a.cible_id || ''}` : '',
        `"${(a.details || '').replace(/"/g, '""')}"`,
        a.reussite ? 'Succès' : 'Échec',
      ].join(';')
    );
    downloadCsv([header, ...lines].join('\n'), `journal_audit_${new Date().toISOString().slice(0, 10)}.csv`);
  };

  return (
    <>
      <div className="page-header">
        <div>
          <h2 className="page-title">
            <ScrollText size={20} strokeWidth={1.9} /> {" "}{translateStatic("Journal d'Audit (Lecture seule)")}</h2>
          <p className="page-subtitle">{translateStatic("Traçabilité complète des actions critiques et connexions")}</p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn btn-muted" onClick={exportCsv}>
            <FileSpreadsheet size={15} strokeWidth={1.8} /> {" "}{translateStatic("Export CSV")}</button>
          <button className="btn btn-muted" onClick={() => window.print()}>
            <Printer size={15} strokeWidth={1.8} /> {" "}{translateStatic("Imprimer")}</button>
        </div>
      </div>

      {error && <div className="alert-box alert-error">{error}</div>}

      <div className="toolbar">
        <input
          className="input"
          style={{ width: 250 }}
          placeholder={translateStatic("Rechercher utilisateur, action, détails...")}
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
        <select
          className="select"
          value={actionFilter}
          onChange={(e) => {
            setActionFilter(e.target.value);
            setPage(1);
          }}
        >
          <option value="Toutes">{translateStatic("Toutes les actions")}</option>
          {actions.map((act) => (
            <option key={act} value={act}>
              {act}
            </option>
          ))}
        </select>
        <span style={{ color: 'var(--muted)' }}>
          {filtered.length} {" "}{translateStatic("entrée(s) — Page")}{" "}{currentPage}/{totalPages}
        </span>
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>{translateStatic("Horodatage")}</th>
              <th>{translateStatic("Utilisateur")}</th>
              <th>{translateStatic("Action")}</th>
              <th>{translateStatic("Détails")}</th>
              <th>{translateStatic("Résultat")}</th>
            </tr>
          </thead>
          <tbody>
            {paginated.map((a) => (
              <tr key={a.id}>
                <td>{a.date_action}</td>
                <td style={{ fontWeight: 600 }}>{a.utilisateur}</td>
                <td>
                  <span className="badge badge-blue">{a.action}</span>
                </td>
                <td>{a.details || '—'}</td>
                <td>
                  <span className={`badge ${a.reussite ? 'badge-green' : 'badge-red'}`}>
                    {a.reussite ? 'Succès' : 'Échec'}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {totalPages > 1 && (
        <div style={{ display: 'flex', justifyContent: 'center', gap: 10, marginTop: 12, alignItems: 'center' }}>
          <button
            className="btn btn-muted"
            disabled={currentPage <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            {translateStatic("◀ Précédent")}</button>
          <span style={{ fontSize: 12, color: 'var(--muted)' }}>
            {translateStatic("Page")}{" "}{currentPage} {" "}{translateStatic("sur")}{" "}{totalPages}
          </span>
          <button
            className="btn btn-muted"
            disabled={currentPage >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
          >
            {translateStatic("Suivant ▶")}</button>
        </div>
      )}
    </>
  );
}

// ══════════════════════════════════════════════════════════════
// SECTION PROFILS : ASSOCIATION DOCUMENTS + THÈMES + MAINTENANCE RESET
// ══════════════════════════════════════════════════════════════
interface BackupFileItem {
  filename: string;
  size_bytes: number;
  created_at: string;
  created_by: string;
  stats?: {
    produits: number;
    clients: number;
    fournisseurs: number;
    bons_vente: number;
    bons_achat: number;
    factures: number;
    utilisateurs: number;
  } | null;
}

export function ProfilDocsAndSystemSection({
  token,
  profils,
  themeKey,
  onChangeTheme,
  onMessage,
  onError,
  onReload,
}: {
  token: string;
  profils: any[];
  themeKey?: ThemeKey;
  onChangeTheme?: (k: ThemeKey) => void;
  onMessage: (m: string) => void;
  onError: (e: string) => void;
  onReload: () => void;
}) {
  const [docConfig, setDocConfig] = useState({
    facture: 1,
    bon_livraison: 1,
    devis: 1,
    situation: 1,
  });
  const [reservationDelay, setReservationDelay] = useState(24);
  const [showResetModal, setShowResetModal] = useState(false);
  const [adminPwd, setAdminPwd] = useState('');
  const [resetConfirmationText, setResetConfirmationText] = useState('');
  const [resetError, setResetError] = useState<string | null>(null);
  const [showWipeModal, setShowWipeModal] = useState(false);
  const [wipePwd, setWipePwd] = useState('');
  const [wipeConfirmationText, setWipeConfirmationText] = useState('');
  const [wipeBusy, setWipeBusy] = useState(false);
  const [wipeError, setWipeError] = useState<string | null>(null);
  const [wipeOpts, setWipeOpts] = useState({
    clear_produits: true,
    clear_clients: true,
    keep_comptoir: true,
    clear_fournisseurs: true,
    clear_transactions: true,
  });

  // License activation state
  const [licenseModal, setLicenseModal] = useState(false);
  const [licenseKey, setLicenseKey] = useState('');
  const [licenseLoading, setLicenseLoading] = useState(false);
  const [licenseError, setLicenseError] = useState<string | null>(null);
  const [licenseSuccess, setLicenseSuccess] = useState<string | null>(null);
  const [licenseStatus, setLicenseStatus] = useState<LicenseStatus | null>(null);

  // Key Management State
  const [showKeyManagementModal, setShowKeyManagementModal] = useState(false);
  const [clients, setClients] = useState<any[]>([]);
  const [selectedClient, setSelectedClient] = useState<string | null>(null);
  const [selectedClientName, setSelectedClientName] = useState<string>('');
  const [isLoadingClients, setIsLoadingClients] = useState(false);
  const [errorClients, setErrorClients] = useState<string | null>(null);
  const [expiryDate, setExpiryDate] = useState('');
  const [selectedFeatures, setSelectedFeatures] = useState<string[]>([]);
  const DEFAULT_FEATURES = ['sales', 'purchases', 'inventory', 'accounting', 'pos', 'multiDepot', 'multiCurrency', 'advancedReporting', 'apiAccess'];
  const [isGenerating, setIsGenerating] = useState(false);
  const [generatedKey, setGeneratedKey] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  // État Sauvegarde & Restauration
  const [backups, setBackups] = useState<BackupFileItem[]>([]);
  const [pgActive, setPgActive] = useState<boolean | null>(null);
  const [backupForbidden, setBackupForbidden] = useState(false);
  const [backupLabel, setBackupLabel] = useState('');
  const [backupBusy, setBackupBusy] = useState(false);
  const [confirmDeleteFile, setConfirmDeleteFile] = useState<string | null>(null);

  const [restoreTarget, setRestoreTarget] = useState<{
    sourceLabel: string;
    filename?: string;
    backup?: any;
    stats?: BackupFileItem['stats'];
    created_at?: string;
  } | null>(null);
  const [restorePwd, setRestorePwd] = useState('');
  const [restoring, setRestoring] = useState(false);

  const loadBackups = async () => {
    try {
      const res = await apiFetch<{
        postgres_actif: boolean;
        sauvegardes: BackupFileItem[];
      }>('/api/bureau/systeme/sauvegardes', { token });
      setPgActive(Boolean(res.postgres_actif));
      setBackups(Array.isArray(res.sauvegardes) ? res.sauvegardes : []);
      setBackupForbidden(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.toLowerCase().includes('administrateur') || msg.toLowerCase().includes('refusé')) {
        setBackupForbidden(true);
      }
    }
  };

  useEffect(() => {
    apiFetch<any>('/api/bureau/profils-documents', { token })
      .then((res) => {
        if (res) setDocConfig(res);
      })
      .catch(() => {});
    apiFetch<{ delai_heures: number }>('/api/bureau/reservation-commandes', { token })
      .then((res) => setReservationDelay(res.delai_heures))
      .catch((err) => onError(err instanceof Error ? err.message : 'Erreur de chargement du délai de réservation'));

    // Load clients for key management
    setIsLoadingClients(true);
    apiFetch<any[]>('/api/bureau/utilisateurs', { token })
      .then((res) => {
        setClients(Array.isArray(res) ? res : []);
        setIsLoadingClients(false);
      })
      .catch((err) => {
        const msg = err instanceof Error ? err.message : '';
        if (msg.toLowerCase().includes('administrateur') || msg.toLowerCase().includes('refusé')) {
          setErrorClients(translateStatic("Accès refusé - droits administrateur requis"));
        }
        setIsLoadingClients(false);
      });
    loadBackups();
  }, [token]);

  const saveDocConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/bureau/profils-documents', {
        method: 'PUT',
        token,
        body: JSON.stringify(docConfig),
      });
      onMessage('Association Profil → Document enregistrée.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Erreur sauvegarde profils-documents');
    }
  };

  const saveReservationDelay = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ delai_heures: number }>('/api/bureau/reservation-commandes', {
        method: 'PUT',
        token,
        body: JSON.stringify({ delai_heures: reservationDelay }),
      });
      setReservationDelay(res.delai_heures);
      onMessage('Délai de réservation des commandes enregistré.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Erreur de sauvegarde du délai de réservation');
    }
  };

  const confirmResetBase = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetError(null);
    try {
      await apiFetch('/api/bureau/systeme/reinitialiser', {
        method: 'POST',
        token,
        body: JSON.stringify({
          password: adminPwd,
          confirm_production_action: true,
          confirmation_text: resetConfirmationText,
        }),
      });
      setShowResetModal(false);
      setAdminPwd('');
      setResetConfirmationText('');
      onMessage('Base opérationnelle réinitialisée à zéro (référentiels et comptes conservés).');
      onReload();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur réinitialisation système';
      setResetError(msg);
      onError(msg);
    }
  };

  const confirmWipeTestData = async (e: React.FormEvent) => {
    e.preventDefault();
    setWipeError(null);
    setWipeBusy(true);
    try {
      const res = await apiFetch<{
        produits_supprimes: number;
        clients_supprimes: number;
        fournisseurs_supprimes: number;
        documents_supprimes: number;
      }>('/api/bureau/systeme/vider-donnees-test', {
        method: 'POST',
        token,
        body: JSON.stringify({
          password: wipePwd,
          confirm_production_action: true,
          confirmation_text: wipeConfirmationText,
          ...wipeOpts,
        }),
      });
      setShowWipeModal(false);
      setWipePwd('');
      setWipeConfirmationText('');
      onMessage(
        `Nettoyage terminé : ${res.produits_supprimes} produit(s), ${res.clients_supprimes} client(s), ${res.fournisseurs_supprimes} fournisseur(s) et ${res.documents_supprimes} document(s) supprimé(s).`
      );
      await loadBackups();
      onReload();
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Erreur lors de la suppression des données de test';
      setWipeError(msg);
      onError(msg);
    } finally {
      setWipeBusy(false);
    }
  };

  // License activation handlers
  const handleLicenseActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    setLicenseError(null);
    setLicenseSuccess(null);
    setLicenseLoading(true);
    try {
      const res = await apiFetch<LicenseActivationResult>('/api/license/activate', {
        method: 'POST',
        token,
        body: JSON.stringify({ key: licenseKey.trim().toUpperCase() }),
      });
      if (res.success) {
        setLicenseSuccess(res.message || 'Licence activée avec succès.');
        setLicenseKey('');
        if (res.license) {
          setLicenseStatus(res.license);
        }
      } else {
        setLicenseError(res.detail || res.error || 'Échec de l\'activation.');
      }
    } catch (err: any) {
      setLicenseError(err.message || 'Erreur de connexion au service de licence.');
    } finally {
      setLicenseLoading(false);
    }
  };

  const handleLicenseDeactivate = async () => {
    if (!licenseStatus) return;
    if (!window.confirm(translateStatic('Êtes-vous sûr de vouloir désactiver cette installation ?'))) return;
    setLicenseLoading(true);
    try {
      const res = await apiFetch<{ success: boolean; detail?: string }>('/api/license/deactivate', {
        method: 'POST',
        token,
      });
      if (res.success) {
        setLicenseSuccess(translateStatic('Installation désactivée.'));
        setLicenseStatus(null);
      } else {
        setLicenseError(res.detail || translateStatic('Échec de la désactivation.'));
      }
    } catch (err: any) {
      setLicenseError(err.message || translateStatic('Erreur lors de la désactivation.'));
    } finally {
      setLicenseLoading(false);
    }
  };

  // Handle Generate Key
  const handleGenerateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorClients(null);
    setIsGenerating(true);
    setMessage(null);

    // Collect selected features
    const featuresList = Array.from(
      (document.getElementById('key-features-select') as HTMLSelectElement).selectedOptions
    ).map((opt) => opt.value);

    // Get customer name from selected client
    const selectedClientData = clients.find(c => c.id === selectedClient);
    const customerName = selectedClientData?.nom_complet || selectedClientData?.username || selectedClientName || 'Client';

    try {
      const res = await apiFetch<{ key: string; licenseId: string }>('/api/licenses/admin/issue', {
        method: 'POST',
        token,
        body: JSON.stringify({
          customerName,
          expiresAt: expiryDate,
          maxInstallations: 1,
          features: featuresList.length > 0 ? featuresList : DEFAULT_FEATURES,
        }),
      });

      if (res.key && res.licenseId) {
        setGeneratedKey(res.key);
        setMessage(translateStatic("Clé générée et attribuée au client"));
      } else {
        setErrorClients(translateStatic("Échec de la génération de clé"));
      }
    } catch (err: any) {
      setErrorClients(err.message || translateStatic("Erreur de connexion au service de licence"));
    } finally {
      setIsGenerating(false);
    }
  };

  const handleLicenseSync = async () => {
    if (!licenseStatus) return;
    setLicenseLoading(true);
    try {
      const res = await apiFetch<SyncResponse>('/api/license/sync', {
        method: 'POST',
        token,
      });
      if (res.success) {
        setLicenseStatus(res.license ?? null);
        setLicenseSuccess(res.message ?? '');
      } else {
        setLicenseError(res.detail || res.error || translateStatic('Échec de la synchronisation.'));
      }
    } catch (err: any) {
      setLicenseError(err.message || translateStatic('Erreur lors de la synchronisation.'));
    } finally {
      setLicenseLoading(false);
    }
  };

  const openLicenseModal = async () => {
    // Fetch current status when opening modal
    try {
      const res = await apiFetch<{ license: LicenseStatus }>('/api/license/status');
      setLicenseStatus(res.license);
    } catch {
      // Ignore
    }
    setLicenseModal(true);
    setLicenseKey('');
    setLicenseError(null);
    setLicenseSuccess(null);
  };

  const openKeyManagementModal = async () => {
    // Set default expiry to tomorrow
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 365);
    setExpiryDate(tomorrow.toISOString().split('T')[0]);

    // Set default features
    setSelectedFeatures(DEFAULT_FEATURES);

    setShowKeyManagementModal(true);
  };

  const handleCreateServerBackup = async () => {
    setBackupBusy(true);
    try {
      const res = await apiFetch<{ filename: string; size_bytes: number }>(
        '/api/bureau/systeme/sauvegardes/creer',
        {
          method: 'POST',
          token,
          body: JSON.stringify({ label: backupLabel }),
        }
      );
      setBackupLabel('');
      onMessage(`Sauvegarde créée sur le serveur : ${res.filename} (${Math.max(1, Math.round(res.size_bytes / 1024))} Ko).`);
      await loadBackups();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Erreur création sauvegarde');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleDownloadBackup = async (filename?: string) => {
    setBackupBusy(true);
    try {
      const url = filename
        ? `/api/bureau/systeme/sauvegardes/telecharger?file=${encodeURIComponent(filename)}`
        : '/api/bureau/systeme/sauvegardes/telecharger';
      const res = await fetch(url, {
        credentials: 'include',
        headers: {
          'X-Requested-With': 'GestStock',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      if (!res.ok) {
        const txt = await res.text();
        let detail = 'Erreur téléchargement sauvegarde';
        try {
          detail = JSON.parse(txt).detail || detail;
        } catch {
          // ignore
        }
        throw new Error(detail);
      }
      const blob = await res.blob();
      const dlName =
        filename || `sauvegarde_gestion_stock_${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`;
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = dlName;
      a.click();
      URL.revokeObjectURL(objectUrl);
      onMessage(`Copie téléchargée : ${dlName}`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Erreur téléchargement sauvegarde');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleDeleteBackup = async (filename: string) => {
    setBackupBusy(true);
    try {
      await apiFetch(`/api/bureau/systeme/sauvegardes/${encodeURIComponent(filename)}`, {
        method: 'DELETE',
        token,
      });
      setConfirmDeleteFile(null);
      onMessage(`Sauvegarde supprimée : ${filename}`);
      await loadBackups();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Erreur suppression sauvegarde');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleFileSelectForRestore = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!parsed || parsed.format !== 'gestion-stock-backup' || !parsed.data) {
        onError('Fichier invalide : ce fichier ne provient pas d’une sauvegarde Gestion de Stock.');
        return;
      }
      setRestorePwd('');
      setRestoreTarget({
        sourceLabel: file.name,
        backup: parsed,
        stats: parsed.stats || null,
        created_at: parsed.created_at,
      });
    } catch {
      onError('Impossible de lire ce fichier JSON de sauvegarde.');
    }
  };

  const confirmRestore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restoreTarget) return;
    setRestoring(true);
    try {
      const body = restoreTarget.filename
        ? { password: restorePwd, filename: restoreTarget.filename }
        : { password: restorePwd, backup: restoreTarget.backup };
      const res = await apiFetch<{ ok: boolean; safety_backup: string }>(
        '/api/bureau/systeme/restaurer',
        {
          method: 'POST',
          token,
          body: JSON.stringify(body),
        }
      );
      setRestoreTarget(null);
      setRestorePwd('');
      onMessage(
        `Base restaurée avec succès ! Une copie de sécurité préalable a été enregistrée (${res.safety_backup}).`
      );
      await loadBackups();
      onReload();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Erreur lors de la restauration');
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div style={{ display: 'grid', gap: 16, marginTop: 20 }}>
      {/* Association Profil -> Document */}
      <div className="card">
        <h3 className="icon-inline" style={{ marginTop: 0 }}>
          <FileText size={17} strokeWidth={1.9} /> {" "}{translateStatic("Association Profil Entreprise → Type de Document")}</h3>
        <p style={{ color: 'var(--muted)', fontSize: 12, marginTop: -6 }}>
          {translateStatic("Choisissez quel profil société est imprimé par défaut selon la nature du document.")}</p>
        <form onSubmit={saveDocConfig} className="form-grid">
          {(
            [
              ['facture', 'Factures', <Receipt key="i" size={13} strokeWidth={1.8} />],
              ['bon_livraison', 'Bons de Livraison / Vente', <Tag key="i" size={13} strokeWidth={1.8} />],
              ['devis', 'Devis / Proforma', <FileText key="i" size={13} strokeWidth={1.8} />],
              ['situation', 'Relevés de Situation', <BarChart3 key="i" size={13} strokeWidth={1.8} />],
            ] as const
          ).map(([field, label, icon]) => (
            <div key={field} className="form-field">
              <label className="icon-inline">{icon} {label}</label>
              <select
                className="select"
                value={docConfig[field]}
                onChange={(e) => setDocConfig({ ...docConfig, [field]: Number(e.target.value) })}
              >
                {profils.map((pr) => (
                  <option key={pr.id} value={pr.id}>
                    {pr.nom} ({pr.code})
                  </option>
                ))}
              </select>
            </div>
          ))}
          <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'flex-end' }}>
            <button type="submit" className="btn btn-green">
              {translateStatic("✓ Enregistrer les associations")}</button>
          </div>
        </form>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>{translateStatic("Réservation du stock des commandes portail")}</h3>
        <p style={{ color: 'var(--muted)', fontSize: 12, marginTop: -6 }}>
          {translateStatic("Les quantités sont réservées dans le dépôt principal et libérées si la commande n'est pas traitée avant l'expiration.")}
        </p>
        <form onSubmit={saveReservationDelay} className="form-grid">
          <div className="form-field">
            <label>{translateStatic("Expiration de la réservation (heures)")}</label>
            <input
              className="input"
              type="number"
              min={1}
              max={720}
              step={1}
              required
              value={reservationDelay}
              onChange={(e) => setReservationDelay(Number(e.target.value))}
            />
          </div>
          <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'flex-end' }}>
            <button type="submit" className="btn btn-green">{translateStatic("✓ Enregistrer le délai")}</button>
          </div>
        </form>
      </div>

      {/* Apparence & Thèmes */}
      {onChangeTheme && (
        <div className="card">
          <h3 style={{ marginTop: 0 }}>{translateStatic("🎨 Apparence — Thème de l'Application")}</h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
            {THEME_OPTIONS.map((k) => {
              const t = THEMES[k];
              const isAct = themeKey === k;
              return (
                <button
                  key={k}
                  type="button"
                  onClick={() => onChangeTheme(k)}
                  className="card"
                  style={{
                    textAlign: 'left',
                    cursor: 'pointer',
                    borderColor: isAct ? 'var(--accent)' : 'var(--border)',
                    borderWidth: isAct ? 2 : 1,
                    background: t.CARD,
                    color: t.TEXT,
                    padding: 12,
                  }}
                >
                  <div style={{ fontWeight: 700, marginBottom: 6 }}>
                    {t.emoji} {t.name} {isAct ? '✓' : ''}
                  </div>
                  <div style={{ display: 'flex', gap: 5 }}>
                    <span style={{ width: 16, height: 16, borderRadius: 4, background: t.BG, border: '1px solid #888' }} />
                    <span style={{ width: 16, height: 16, borderRadius: 4, background: t.ACCENT }} />
                    <span style={{ width: 16, height: 16, borderRadius: 4, background: t.GREEN }} />
                    <span style={{ width: 16, height: 16, borderRadius: 4, background: t.ORANGE }} />
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Sauvegarde & Restauration de la Base */}
      <div className="card" style={{ borderColor: 'var(--accent)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <div>
            <h3 style={{ margin: 0 }}>{translateStatic("💾 Sauvegarde & Restauration des Données")}</h3>
            <p style={{ color: 'var(--muted)', fontSize: 12, margin: '4px 0 0' }}>
              {translateStatic("Exportez une copie complète (produits, clients, factures, bons, stock, utilisateurs, profils) sur votre PC ou dans le dossier serveur")}{" "}<code>{translateStatic("backups/")}</code>.
              {pgActive !== null && (
                <span style={{ marginLeft: 8 }}>
                  {translateStatic("Base active :")}{" "}<strong>{pgActive ? 'PostgreSQL' : 'Mémoire locale'}</strong>
                </span>
              )}
            </p>
          </div>
        </div>

        {backupForbidden ? (
          <p style={{ color: 'var(--muted)', fontSize: 12, marginTop: 12, marginBottom: 0 }}>
            {translateStatic("Section réservée aux comptes Administrateur.")}</p>
        ) : (
          <>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 14, alignItems: 'center' }}>
              <button
                type="button"
                className="btn btn-accent"
                disabled={backupBusy}
                onClick={() => handleDownloadBackup()}
              >
                {translateStatic("⬇️ Télécharger une copie (.json)")}</button>

              <label className="btn btn-muted" style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                {translateStatic("♻️ Restaurer depuis un fichier (.json)")}<input
                  type="file"
                  accept=".json,application/json"
                  style={{ display: 'none' }}
                  onChange={handleFileSelectForRestore}
                />
              </label>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12, alignItems: 'center' }}>
              <input
                type="text"
                className="input"
                style={{ maxWidth: 260 }}
                placeholder={translateStatic("Libellé optionnel (ex: fin_mois)")}
                value={backupLabel}
                onChange={(e) => setBackupLabel(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-green"
                disabled={backupBusy}
                onClick={handleCreateServerBackup}
              >
                {translateStatic("💾 Enregistrer copie sur serveur (backups/)")}</button>
            </div>

            {backups.length > 0 ? (
              <div className="table-wrap" style={{ marginTop: 14 }}>
                <table>
                  <thead>
                    <tr>
                      <th>{translateStatic("Fichier")}</th>
                      <th>{translateStatic("Date")}</th>
                      <th>{translateStatic("Auteur")}</th>
                      <th>{translateStatic("Contenu")}</th>
                      <th>{translateStatic("Taille")}</th>
                      <th style={{ textAlign: 'right' }}>{translateStatic("Actions")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {backups.map((b) => (
                      <tr key={b.filename}>
                        <td style={{ fontFamily: 'monospace', fontSize: 12 }}>{b.filename}</td>
                        <td>{new Date(b.created_at).toLocaleString('fr-FR')}</td>
                        <td>{b.created_by}</td>
                        <td style={{ fontSize: 12, color: 'var(--muted)' }}>
                          {b.stats
                            ? `${b.stats.produits} prod · ${b.stats.clients} clt · ${b.stats.bons_vente} BV · ${b.stats.factures} fac`
                            : '—'}
                        </td>
                        <td>{Math.max(1, Math.round(b.size_bytes / 1024))} {" "}{translateStatic("Ko")}</td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          <div style={{ display: 'inline-flex', gap: 6 }}>
                            <button
                              type="button"
                              className="btn btn-muted"
                              style={{ padding: '4px 8px', fontSize: 12 }}
                              onClick={() => handleDownloadBackup(b.filename)}
                            >
                              ⬇️
                            </button>
                            <button
                              type="button"
                              className="btn btn-accent"
                              style={{ padding: '4px 8px', fontSize: 12 }}
                              onClick={() => {
                                setRestorePwd('');
                                setRestoreTarget({
                                  sourceLabel: b.filename,
                                  filename: b.filename,
                                  stats: b.stats,
                                  created_at: b.created_at,
                                });
                              }}
                            >
                              {translateStatic("♻️ Restaurer")}</button>
                            {confirmDeleteFile === b.filename ? (
                              <>
                                <button
                                  type="button"
                                  className="btn btn-red"
                                  style={{ padding: '4px 8px', fontSize: 12 }}
                                  disabled={backupBusy}
                                  onClick={() => handleDeleteBackup(b.filename)}
                                >
                                  {translateStatic("Confirmer")}</button>
                                <button
                                  type="button"
                                  className="btn btn-muted"
                                  style={{ padding: '4px 8px', fontSize: 12 }}
                                  onClick={() => setConfirmDeleteFile(null)}
                                >
                                  ✕
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                className="btn btn-muted"
                                style={{ padding: '4px 8px', fontSize: 12 }}
                                onClick={() => setConfirmDeleteFile(b.filename)}
                              >
                                🗑
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p style={{ color: 'var(--muted)', fontSize: 12, marginTop: 12, marginBottom: 0 }}>
                {translateStatic("Aucune sauvegarde enregistrée dans le dossier")}{" "}<code>{translateStatic("backups/")}</code> {" "}{translateStatic("pour le moment.")}</p>
            )}
          </>
        )}
      </div>

      {/* Maintenance Système */}
      <div className="card" style={{ borderColor: 'var(--red)' }}>
        <h3 className="icon-inline" style={{ marginTop: 0, color: 'var(--red)' }}>
          <AlertTriangle size={17} strokeWidth={1.9} /> {" "}{translateStatic("Maintenance Système")}</h3>
          <div style={{ marginTop: 8, display: 'flex', gap: 8, alignItems: 'center' }}>
            <button
              type="button"
              className="btn btn-accent"
              style={{ marginBottom: 4 }}
              onClick={openKeyManagementModal}
            >
              <KeyRound size={14} strokeWidth={1.5} /> {" "}{translateStatic("Gérer les Clés d'Activation")}
            </button>
          </div>
        <p style={{ color: 'var(--muted)', fontSize: 12 }}>
          {translateStatic("Remettez à zéro uniquement les opérations, ou supprimez l'ensemble des données de test (produits, clients, fournisseurs, commandes et bons de vente) tout en conservant votre profil entreprise et vos comptes utilisateurs.")}</p>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-orange"
            onClick={() => {
              setResetError(null);
              setShowResetModal(true);
            }}
          >
            <RotateCcw size={15} strokeWidth={1.8} /> {" "}{translateStatic("Réinitialiser les Documents à Zéro")}</button>
          <button
            type="button"
            className="btn btn-red"
            onClick={() => {
              setWipeError(null);
              setShowWipeModal(true);
            }}
          >
            <Trash2 size={15} strokeWidth={1.8} /> {" "}{translateStatic("Supprimer Produits, Clients, Fournisseurs & Bons de Test")}</button>
        </div>
      </div>

      {restoreTarget && (
        <div className="modal-backdrop">
          <div className="modal-panel" style={{ maxWidth: 460 }}>
            <h3 style={{ marginTop: 0 }}>{translateStatic("♻️ Confirmer la Restauration")}</h3>
            <p style={{ fontSize: 13 }}>
              {translateStatic("Source :")}{" "}<strong>{restoreTarget.sourceLabel}</strong>
              {restoreTarget.created_at && (
                <>
                  <br />
                  {translateStatic("Date de création :")}{" "}{new Date(restoreTarget.created_at).toLocaleString('fr-FR')}
                </>
              )}
              {restoreTarget.stats && (
                <>
                  <br />
                  {translateStatic("Contenu :")}{" "}{restoreTarget.stats.produits} {" "}{translateStatic("produits,")}{" "}{restoreTarget.stats.clients} {" "}{translateStatic("clients,")}{' '}
                  {restoreTarget.stats.bons_vente} {" "}{translateStatic("bons de vente,")}{" "}{restoreTarget.stats.factures} {" "}{translateStatic("factures")}</>
              )}
            </p>
            <p style={{ fontSize: 12, color: 'var(--muted)' }}>
              {translateStatic("Les données actuelles seront remplacées par cette copie. Une sauvegarde automatique de sécurité sera créée avant la restauration.")}</p>
            <form onSubmit={confirmRestore} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <input
                type="password"
                className="input"
                placeholder={translateStatic("Mot de passe administrateur")}
                value={restorePwd}
                onChange={(e) => setRestorePwd(e.target.value)}
                required
              />
              <input
                type="text"
                className="input"
                placeholder="JE CONFIRME LA SUPPRESSION DEFINITIVE"
                value={resetConfirmationText}
                onChange={(e) => setResetConfirmationText(e.target.value)}
                required
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-muted"
                  disabled={restoring}
                  onClick={() => setRestoreTarget(null)}
                >
                  {translateStatic("Annuler")}</button>
                <button type="submit" className="btn btn-accent" disabled={restoring}>
                  {restoring ? 'Restauration...' : 'Confirmer la Restauration'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* License Activation Modal */}
       {/* Add License Management Trigger Button in Admin Dashboard */}
      {showKeyManagementModal && (
        <div className="modal-backdrop">
          <div className="modal-panel" style={{ maxWidth: 480 }}>
            <h3 style={{ marginTop: 0 }}>
              <KeyRound size={18} strokeWidth={1.8} style={{ color: 'var(--accent)' }} /> {" "}
              {translateStatic("Activation de la Licence")}
            </h3>
            <p style={{ fontSize: 13, color: 'var(--muted)' }}>
              {translateStatic("Entrez votre clé d'activation pour débloquer toutes les fonctionnalités de l'application.")}
            </p>
            {licenseError && (
              <div className="alert-box alert-error" style={{ marginBottom: 12 }}>
                {licenseError}
              </div>
            )}
            {licenseSuccess && (
              <div className="alert-box alert-success" style={{ marginBottom: 12 }}>
                {licenseSuccess}
              </div>
            )}
            <form onSubmit={handleLicenseActivate} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="form-field">
                <label>{translateStatic("Clé d'Activation")}</label>
                <input
                  type="text"
                  className="input"
                  placeholder="GSKEY-XXXX-XXXX-XXXX"
                  value={licenseKey}
                  onChange={(e) => setLicenseKey(e.target.value.toUpperCase())}
                  style={{ textTransform: 'uppercase', letterSpacing: '0.5px', fontFamily: 'monospace' }}
                  autoComplete="off"
                  required
                  disabled={licenseLoading}
                />
              </div>
              {licenseStatus && (
                <div
                  style={{
                    padding: 12,
                    borderRadius: 8,
                    background: licenseStatus.isReadOnly
                      ? 'rgba(245, 158, 11, 0.15)'
                      : 'rgba(16, 185, 129, 0.15)',
                    border: licenseStatus.isReadOnly
                      ? '1px solid rgba(245, 158, 11, 0.3)'
                      : '1px solid rgba(16, 185, 129, 0.3)',
                    color: licenseStatus.isReadOnly ? 'var(--amber)' : 'var(--emerald)',
                    fontSize: 12,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                    {licenseStatus.isReadOnly ? (
                      <AlertCircle size={14} />
                    ) : (
                      <CheckCircle size={14} />
                    )}
                    <span style={{ fontWeight: 600 }}>
                      {licenseStatus.isReadOnly
                        ? translateStatic('Licence : Lecture seule')
                        : translateStatic('Licence : Active')}
                    </span>
                  </div>
                  {licenseStatus.daysRemaining !== null && licenseStatus.daysRemaining > 0 && (
                    <div>{translateStatic('Expire dans')} {licenseStatus.daysRemaining} {translateStatic('jours')}</div>
                  )}
                  {licenseStatus.gracePeriodEndsAt && (
                    <div style={{ fontSize: 11, color: 'var(--amber)' }}>
                      {translateStatic('Fin de période de grâce :')} {new Date(licenseStatus.gracePeriodEndsAt * 1000).toLocaleDateString('fr-FR')}
                    </div>
                  )}
                </div>
              )}
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="submit"
                  className="btn"
                  disabled={licenseLoading || !licenseKey.trim()}
                  style={{ flex: 1 }}
                >
                  {licenseLoading ? (
                    <>
                      <Loader2 size={16} className="spin" />
                      <span>{translateStatic('Activation...')}</span>
                    </>
                  ) : (
                    translateStatic('Activer')
                  )}
                </button>
                {licenseStatus && licenseStatus.hasLicense && !licenseStatus.isReadOnly && (
                  <button
                    type="button"
                    className="btn btn-red"
                    onClick={handleLicenseDeactivate}
                    disabled={licenseLoading}
                    style={{ flex: 1 }}
                  >
                    <Trash2 size={16} strokeWidth={1.8} />
                    <span>{translateStatic('Désactiver')}</span>
                  </button>
                )}
                {licenseStatus && licenseStatus.hasLicense && (
                  <button
                    type="button"
                    className="btn btn-muted"
                    onClick={handleLicenseSync}
                    disabled={licenseLoading}
                    style={{ flex: 1 }}
                  >
                    <Loader2 size={16} />
                    <span>{translateStatic('Synchroniser')}</span>
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════
         KEY MANAGEMENT PAGE - Génération et gestion des clés d'activation
         ══════════════════════════════════════════════════════════════ */}
      {showKeyManagementModal && (
        <div className="modal-backdrop">
          <div className="modal-panel" style={{ maxWidth: 600 }}>
            <h3 style={{ marginTop: 0, color: 'var(--accent)' }}>
              <KeyRound size={20} strokeWidth={1.8} /> {" "}{translateStatic("Gestion des Clés d'Activation")}
            </h3>
            <p style={{ fontSize: 13, color: 'var(--muted)' }}>
              {translateStatic("Générez de nouvelles clés d'activation et assignez-les à vos clients (acheteurs).")}
            </p>

            <div style={{ marginBottom: 20 }}>
              <div className="form-field">
                <label>{translateStatic("Client / Acheteur")}</label>
                <select
                  className="select"
                  id="key-client-select"
                  onChange={(e) => setSelectedClient(e.target.value)}
                  disabled={isLoadingClients}
                >
                  <option value="">{translateStatic("Sélectionner un client")}</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nom_complet || c.username || `Client #${c.id}`}
                    </option>
                  ))}
                </select>
                {errorClients && (
                  <div className="alert-box alert-error" style={{ marginTop: 4, fontSize: 12 }}>
                    {errorClients}
                  </div>
                )}
              </div>

              <div className="form-field" style={{ marginTop: 12 }}>
                <label>{translateStatic("Date d'Expiration")}</label>
                <input
                  type="date"
                  className="input"
                  style={{ width: '100%' }}
                  min={new Date().toISOString().slice(0, 10)}
                  value={expiryDate}
                  onChange={(e) => setExpiryDate(e.target.value)}
                  required
                />
              </div>

              <div className="form-field" style={{ marginTop: 12, gridColumn: '1 / -1' }}>
                <label>{translateStatic("Fonctionnalités")}</label>
                <select
                  className="select"
                  multiple
                  style={{ width: '100%', minHeight: 120 }}
                  id="key-features-select"
                  disabled={isLoadingClients}
                  onChange={(e) => {
                    const options = Array.from(e.target.selectedOptions);
                    setSelectedFeatures(options.map(opt => opt.value));
                  }}
                >
                  {DEFAULT_FEATURES.map((feat) => (
                    <option
                      key={feat}
                      value={feat}
                    >
                      {translateStatic(feat)}
                    </option>
                  ))}
                </select>
                <p style={{ fontSize: 12, color: 'var(--muted)', marginTop: 4 }}>
                  {translateStatic("Sélectionnez les fonctionnalités activées pour cette clé")}
                </p>
              </div>

              <div style={{ display: 'flex', gap: 8, marginTop: 20, justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className="btn btn-muted"
                  onClick={() => setShowKeyManagementModal(false)}
                >
                  {translateStatic("Annuler")}
                </button>
                <button
                  type="submit"
                  className="btn btn-green"
                  onClick={handleGenerateKey}
                  disabled={isGenerating || !selectedClient || expiryDate.trim() === ''}
                >
                  {isGenerating ? (
                    <>
                      <Loader2 size={16} className="spin" />
                      <span>{translateStatic('Génération...')}</span>
                    </>
                  ) : (
                    translateStatic('Générer la Clé')
                  )}
                </button>
              </div>

                {generatedKey && (
                  <div className="alert-box alert-success" style={{ marginTop: 20, padding: 16 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                      <CheckCircle size={20} />{" "}
                      <span>
                        <strong>{translateStatic("Clé générée avec succès !")}</strong>
                      </span>
                    </div>
                    <div style={{ fontFamily: 'monospace', background: 'var(--bg)', padding: 12, borderRadius: 6, marginBottom: 12 }}>
                      <strong>{generatedKey}</strong>
                    </div>
                    <p style={{ fontSize: 12, color: 'var(--muted)' }}>
                      {translateStatic("Cette clé a été attribuée à")} {selectedClientName}{translateStatic(" et expire le")} {new Date(expiryDate).toLocaleDateString('fr-FR')}
                    </p>
                    <div style={{ display: 'flex', gap: 12, marginTop: 12 }}>
                      <button
                        type="button"
                        className="btn btn-muted"
                        style={{ padding: '6px 12px', fontSize: 12 }}
                        onClick={() => navigator.clipboard.writeText(generatedKey)}
                      >
                        {translateStatic("Copier la clé")}
                      </button>
                      <button
                        type="button"
                        className="btn btn-accent"
                        style={{ padding: '6px 12px', fontSize: 12 }}
                        onClick={() => {
                          setShowKeyManagementModal(false);
                          setMessage(translateStatic("Clé copiée dans le presse-papiers"));
                        }}
                      >
                        {translateStatic("Fermer")}
                      </button>
                    </div>
                  </div>
                )}
            </div>
          </div>
        </div>
      )}

      {showResetModal && (
        <div className="modal-backdrop">
          <div className="modal-panel" style={{ maxWidth: 420 }}>
            <h3 style={{ marginTop: 0, color: 'var(--red)' }}>{translateStatic("💣 Confirmation Réinitialisation")}</h3>
            <p style={{ fontSize: 13 }}>
              {translateStatic("Cette opération supprime irréversiblement toutes les transactions de l'exercice courant. Saisissez votre mot de passe administrateur pour confirmer.")}</p>
            <form onSubmit={confirmResetBase} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {resetError && (
                <div className="alert-box alert-error" style={{ marginBottom: 0 }}>
                  {resetError}
                </div>
              )}
              <input
                type="password"
                className="input"
                placeholder={translateStatic("Mot de passe administrateur")}
                value={adminPwd}
                onChange={(e) => setAdminPwd(e.target.value)}
                required
              />
              <input
                type="text"
                className="input"
                placeholder="JE CONFIRME LA SUPPRESSION DEFINITIVE"
                value={wipeConfirmationText}
                onChange={(e) => setWipeConfirmationText(e.target.value)}
                required
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" className="btn btn-muted" onClick={() => setShowResetModal(false)}>
                  {translateStatic("Annuler")}</button>
                <button type="submit" className="btn btn-red">
                  {translateStatic("Confirmer Réinitialisation")}</button>
              </div>
            </form>
          </div>
        </div>
      )}
      {showWipeModal && (
        <div className="modal-backdrop">
          <div className="modal-panel" style={{ maxWidth: 480 }}>
            <h3 style={{ marginTop: 0, color: 'var(--red)' }}>
              {translateStatic("🧹 Supprimer les données de test")}</h3>
            <p style={{ fontSize: 12, color: 'var(--muted)' }}>
              {translateStatic("Une sauvegarde automatique sera créée avant la suppression. Vos profils entreprise et utilisateurs sont conservés.")}</p>
            {wipeError && (
              <div className="alert-box alert-error">{wipeError}</div>
            )}
            <form
              onSubmit={confirmWipeTestData}
              style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
            >
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={wipeOpts.clear_produits}
                  onChange={(e) =>
                    setWipeOpts((p) => ({ ...p, clear_produits: e.target.checked }))
                  }
                />
                {translateStatic("Supprimer tous les Produits (paliers et prix spéciaux inclus)")}</label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={wipeOpts.clear_clients}
                  onChange={(e) =>
                    setWipeOpts((p) => ({ ...p, clear_clients: e.target.checked }))
                  }
                />
                {translateStatic("Supprimer tous les Clients")}</label>
              {wipeOpts.clear_clients && (
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    fontSize: 12,
                    marginLeft: 22,
                    color: 'var(--muted)',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={wipeOpts.keep_comptoir}
                    onChange={(e) =>
                      setWipeOpts((p) => ({ ...p, keep_comptoir: e.target.checked }))
                    }
                  />
                  {translateStatic("Conserver le client anonyme « COMPTOIR » (recommandé pour la caisse POS)")}</label>
              )}
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={wipeOpts.clear_fournisseurs}
                  onChange={(e) =>
                    setWipeOpts((p) => ({ ...p, clear_fournisseurs: e.target.checked }))
                  }
                />
                {translateStatic("Supprimer tous les Fournisseurs")}</label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={wipeOpts.clear_transactions}
                  onChange={(e) =>
                    setWipeOpts((p) => ({ ...p, clear_transactions: e.target.checked }))
                  }
                />
                {translateStatic("Supprimer Commandes, Bons de Vente, Bons d'Achat, Factures, Devis & Versements")}</label>

              <input
                type="password"
                className="input"
                placeholder={translateStatic("Mot de passe administrateur")}
                value={wipePwd}
                onChange={(e) => setWipePwd(e.target.value)}
                required
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
                <button
                  type="button"
                  className="btn btn-muted"
                  disabled={wipeBusy}
                  onClick={() => setShowWipeModal(false)}
                >
                  {translateStatic("Annuler")}</button>
                <button type="submit" className="btn btn-red" disabled={wipeBusy}>
                  {wipeBusy ? 'Suppression...' : 'Confirmer la suppression'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
