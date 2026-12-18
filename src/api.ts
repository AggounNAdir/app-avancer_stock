export type ThemeKey = 'sombre' | 'clair' | 'bleu_nuit' | 'emeraude';

export const THEME_OPTIONS: ThemeKey[] = ['clair', 'bleu_nuit'];

export const THEMES: Record<
  ThemeKey,
  {
    name: string;
    emoji: string;
    BG: string;
    CARD: string;
    TEXT: string;
    MUTED: string;
    ACCENT: string;
    GREEN: string;
    RED: string;
    ORANGE: string;
    BORDER: string;
    SIDEBAR: string;
    INPUT: string;
  }
> = {
  sombre: {
    name: 'Sombre',
    emoji: '🌙',
    BG: '#0f172a',
    CARD: '#161b2e',
    TEXT: '#f1f5f9',
    MUTED: '#94a3b8',
    ACCENT: '#3b82f6',
    GREEN: '#22c55e',
    RED: '#ef4444',
    ORANGE: '#f97316',
    BORDER: '#334155',
    SIDEBAR: '#0b1120',
    INPUT: '#1e293b',
  },
  clair: {
    name: 'Clair',
    emoji: '☀️',
    BG: '#f4f7fb',
    CARD: '#ffffff',
    TEXT: '#1e293b',
    MUTED: '#64748b',
    ACCENT: '#2563eb',
    GREEN: '#10b981',
    RED: '#ef4444',
    ORANGE: '#f59e0b',
    BORDER: '#e2e8f0',
    SIDEBAR: '#161b2e',
    INPUT: '#ffffff',
  },
  bleu_nuit: {
    name: 'Bleu Nuit',
    emoji: '🌃',
    BG: '#0c1930',
    CARD: '#132240',
    TEXT: '#e2e8f0',
    MUTED: '#b0bdd1',
    ACCENT: '#60a5fa',
    GREEN: '#4ade80',
    RED: '#fb7185',
    ORANGE: '#fbbf24',
    BORDER: '#2a3f6e',
    SIDEBAR: '#081428',
    INPUT: '#1a2b4a',
  },
  emeraude: {
    name: 'Émeraude',
    emoji: '🌿',
    BG: '#062e1f',
    CARD: '#0b3d2a',
    TEXT: '#d1fae5',
    MUTED: '#6ee7b7',
    ACCENT: '#34d399',
    GREEN: '#10b981',
    RED: '#fb7185',
    ORANGE: '#fbbf24',
    BORDER: '#145a3d',
    SIDEBAR: '#032015',
    INPUT: '#0f4a30',
  },
};

export function applyTheme(key: ThemeKey): void {
  const t = THEMES[key] || THEMES.clair;
  const r = document.documentElement.style;
  document.documentElement.dataset.theme = key;
  // Main theme variables
  r.setProperty('--bg', t.BG);
  r.setProperty('--card', t.CARD);
  r.setProperty('--text', t.TEXT);
  r.setProperty('--muted', t.MUTED);
  r.setProperty('--accent', t.ACCENT);
  r.setProperty('--green', t.GREEN);
  r.setProperty('--red', t.RED);
  r.setProperty('--orange', t.ORANGE);
  r.setProperty('--border', t.BORDER);
  r.setProperty('--sidebar', t.SIDEBAR);
  r.setProperty('--input', t.INPUT);
  const isNightTheme = key === 'bleu_nuit';
  r.setProperty('--button-primary-bg', isNightTheme ? '#2dd4bf' : t.ACCENT);
  r.setProperty('--button-primary-hover', isNightTheme ? '#14b8a6' : '#1d4ed8');
  r.setProperty('--button-primary-text', isNightTheme ? '#0c1930' : '#ffffff');
  r.setProperty(
    '--button-primary-shadow',
    isNightTheme ? 'rgba(45, 212, 191, 0.22)' : 'rgba(37, 99, 235, 0.35)'
  );
  r.setProperty(
    '--button-primary-shadow-hover',
    isNightTheme ? 'rgba(45, 212, 191, 0.32)' : 'rgba(37, 99, 235, 0.45)'
  );
  r.setProperty(
    '--button-primary-outline-hover',
    isNightTheme ? 'rgba(45, 212, 191, 0.12)' : 'rgba(37, 99, 235, 0.08)'
  );

  // Legacy/sidebar compatibility variables
  // For dark themes: lighten sidebar for alt; for light themes: darken slightly
  const isDarkTheme = key === 'sombre' || key === 'bleu_nuit' || key === 'emeraude';
  const isClarityTheme = key === 'clair';
  r.setProperty('--sidebar-bg', t.SIDEBAR);
  r.setProperty(
    '--sidebar-bg-alt',
    isClarityTheme ? '#1e243b' : colorLuminance(t.SIDEBAR, isDarkTheme ? 0.12 : -0.06)
  );
  r.setProperty('--card-bg', isClarityTheme ? 'rgba(255, 255, 255, 0.86)' : t.CARD);
  r.setProperty('--card-bg-alt', isClarityTheme ? 'rgba(255, 255, 255, 0.92)' : t.CARD);
  r.setProperty('--bg-alt', isClarityTheme ? '#eef3f9' : colorLuminance(t.BG, isDarkTheme ? 0.05 : 0.02));

  localStorage.setItem('gs_theme', key);
}

// Helper to lighten/darken a hex color (lum: positive = lighten, negative = darken)
function colorLuminance(hex: string, lum: number): string {
  hex = hex.replace('#', '');
  const num = parseInt(hex, 16);
  const amount = Math.round(255 * Math.abs(lum));
  const r = Math.max(0, Math.min(255, (num >> 16) + (lum >= 0 ? amount : -amount)));
  const g = Math.max(0, Math.min(255, ((num >> 8) & 0x00FF) + (lum >= 0 ? amount : -amount)));
  const b = Math.max(0, Math.min(255, (num & 0x0000FF) + (lum >= 0 ? amount : -amount)));
  return '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
}

export async function apiFetch<T = unknown>(
  path: string,
  options: RequestInit & { token?: string | null } = {}
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'GestStock',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (options.token) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }
  const res = await fetch(path, {
    credentials: 'include',
    ...options,
    headers,
  });
  const text = await res.text();
  let data: unknown = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { detail: text };
  }
  if (!res.ok) {
    const errObj = data as { detail?: string; error?: string };
    throw new Error(errObj.detail || errObj.error || `Erreur HTTP ${res.status}`);
  }
  return data as T;
}

export function fmtDA(val: number | undefined | null): string {
  return `${Number(val || 0).toLocaleString('fr-FR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })} DA`;
}

// License status types for client
export interface LicenseStatus {
  hasLicense: boolean;
  status: string;
  expiresAt: number | null;
  daysRemaining: number | null;
  isReadOnly: boolean;
  gracePeriodEndsAt: number | null;
  features: string[];
}

export type LicenseStatusValue = 'active' | 'expired' | 'revoked' | 'suspended' | 'pending';

export interface LicenseFeatures {
  sales: boolean;
  purchases: boolean;
  inventory: boolean;
  accounting: boolean;
  pos: boolean;
  multiDepot: boolean;
  multiCurrency: boolean;
  advancedReporting: boolean;
  apiAccess: boolean;
  [key: string]: boolean;
}

export interface LicensePayload {
  iss: 'license-service';
  sub: string;
  inst: string;
  iat: number;
  exp: number;
  features: string[];
  maxInstallations: number;
  status: LicenseStatusValue;
}

export interface LicenseState {
  licenseId: string;
  installationId: string;
  payload: LicensePayload;
  signedToken: string;
  lastVerifiedAt: number;
  lastSyncAt: number | null;
  gracePeriodEndsAt: number | null;
  isValid: boolean;
  isReadOnly: boolean;
  status: LicenseStatusValue;
}

export interface ActivationRequest {
  key: string;
  installationId: string;
  appVersion: string;
  hostname?: string;
}

export interface ActivationResponse {
  success: boolean;
  licenseToken?: string;
  license?: LicensePayload;
  detail?: string;
  error?: string;
  message?: string;
  code?: string;
  retryAfter?: number;
}

export interface LicenseActivationResult {
  success: boolean;
  license?: LicenseStatus;
  detail?: string;
  error?: string;
  message?: string;
  code?: string;
}

export interface LicenseStatusResponse {
  licenseId: string;
  status: LicenseStatusValue;
  expiresAt: number;
  features: string[];
  maxInstallations: number;
  currentInstallations: number;
  gracePeriodDays: number;
}

export interface DeactivationRequest {
  installationId: string;
  licenseId: string;
}

export interface DeactivationResponse {
  success: boolean;
  error?: string;
  code?: string;
}

export interface SyncResponse {
  success: boolean;
  license?: LicenseStatus;
  detail?: string;
  error?: string;
  message?: string;
}

// ============================================================================
// API RH
// ============================================================================

export const rhApi = {
  // Employés
  list: (params: { search?: string; statut?: string; departement?: string; page?: number; limit?: number } = {}, token: string) =>
    apiFetch<EmployesListResponse>('/api/bureau/rh/employes', {
      token,
      method: 'POST',
      body: JSON.stringify(params),
    }),

  get: (id: number, token: string) =>
    apiFetch<Employe>(`/api/bureau/rh/employes/${id}`, { token }),

  create: (data: Partial<Employe>, token: string) =>
    apiFetch<Employe>('/api/bureau/rh/employes', {
      token,
      method: 'POST',
      body: JSON.stringify(data),
    }),

  update: (id: number, data: Partial<Employe>, token: string) =>
    apiFetch<Employe>(`/api/bureau/rh/employes/${id}`, {
      token,
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  delete: (id: number, token: string) =>
    apiFetch<{ success: boolean }>(`/api/bureau/rh/employes/${id}`, {
      token,
      method: 'DELETE',
    }),

  // Types de congés
  getTypesConge: (token: string) =>
    apiFetch<TypeConge[]>('/api/bureau/rh/types-conges', { token }),

  // Congés
  listConges: (params: { employe_id?: number; statut?: string; date_debut?: string; date_fin?: string } = {}, token: string) =>
    apiFetch<Conge[]>('/api/bureau/rh/conges', {
      token,
      method: 'POST',
      body: JSON.stringify(params),
    }),

  createConge: (data: { employe_id: number; type_conge_id: number; date_debut: string; date_fin: string; nombre_jours: number; motif?: string; justificatif_url?: string; remplacant_id?: number }, token: string) =>
    apiFetch<Conge>('/api/bureau/rh/conges', {
      token,
      method: 'POST',
      body: JSON.stringify(data),
    }),

  validerConge: (id: number, action: 'valider' | 'refuser', token: string, motif_refus?: string) =>
    apiFetch<{ success: boolean }>(`/api/bureau/rh/conges/${id}/valider`, {
      token,
      method: 'PUT',
      body: JSON.stringify({ action, motif_refus }),
    }),

  // Pointages
  listPointages: (params: { employe_id?: number; date_debut?: string; date_fin?: string } = {}, token: string) =>
    apiFetch<Pointage[]>('/api/bureau/rh/pointages', {
      token,
      method: 'POST',
      body: JSON.stringify(params),
    }),

  upsertPointage: (data: { employe_id: number; date_pointage: string; heure_entree_matin?: string; heure_sortie_matin?: string; heure_entree_aprem?: string; heure_sortie_aprem?: string; heure_entree_nuit?: string; heure_sortie_nuit?: string; justificatif?: string }, token: string) =>
    apiFetch<Pointage>('/api/bureau/rh/pointages', {
      token,
      method: 'POST',
      body: JSON.stringify(data),
    }),

  // Export paie
  exportPaie: (periode: string, format: 'json' | 'csv' = 'json', token: string) =>
    apiFetch<RHExportPaieResponse>(`/api/bureau/rh/export-paie/${periode}?format=${format}`, { token }),

  // Dashboard RH
  getDashboard: (token: string) =>
    apiFetch<RHDashboardResponse>('/api/bureau/rh/dashboard', { token }),
};

// ============================================================================
// TYPES RH
// ============================================================================

export interface Employe {
  id: number;
  matricule: string;
  utilisateur_id: number | null;
  civilite: string;
  nom: string;
  prenom: string;
  nom_jeune_fille: string | null;
  date_naissance: string | null;
  lieu_naissance: string | null;
  nationalite: string;
  sexe: 'M' | 'F';
  situation_familiale: string;
  nombre_enfants: number;
  adresse: string | null;
  code_postal: string | null;
  ville: string | null;
  pays: string;
  telephone: string | null;
  telephone_urgence: string | null;
  email_personnel: string | null;
  email_professionnel: string | null;
  numero_securite_sociale: string | null;
  num_cnas: string | null;
  num_casnos: string | null;
  rib: string | null;
  banque: string | null;
  photo_url: string | null;
  date_embauche: string;
  date_fin_essai: string | null;
  date_fin_contrat: string | null;
  type_contrat: 'CDI' | 'CDD' | 'Stage' | 'Intérim' | 'Apprentissage' | 'Freelance';
  statut: 'Actif' | 'En congé' | 'Suspendu' | 'Démissionné' | 'Licencié' | 'Retraité';
  poste: string;
  departement: string | null;
  service: string | null;
  manager_id: number | null;
  coefficient: number;
  categorie_professionnelle: string | null;
  convention_collective: string | null;
  salaire_base: number;
  prime_anciennete: number;
  prime_responsabilite: number;
  prime_autre: number;
  avantages_nature: string | null;
  mode_paiement: string;
  jour_paiement: number;
  contrat_url: string | null;
  cv_url: string | null;
  piece_identite_url: string | null;
  justificatif_domicile_url: string | null;
  diplome_url: string | null;
  certificat_medical_url: string | null;
  cree_par: number | null;
  cree_le: string;
  modifie_par: number | null;
  modifie_le: string | null;
  supprime_le: string | null;
  notes: string | null;
  manager_nom?: string;
  manager_prenom?: string;
  utilisateur_username?: string;
  utilisateur_role?: string;
  soldes_conges?: SoldeConge[];
  pointages?: Pointage[];
  conges?: Conge[];
}

export interface TypeConge {
  id: number;
  code: string;
  libelle: string;
  description: string | null;
  duree_max_jours: number | null;
  necessite_justificatif: boolean;
  deductible_annuel: boolean;
  couleur: string;
  actif: boolean;
  ordre: number;
}

export interface SoldeConge {
  id: number;
  employe_id: number;
  annee: number;
  type_conge_id: number;
  acquis: number;
  pris: number;
  reporte: number;
  solde: number;
  mis_a_jour_le: string;
  code?: string;
  libelle?: string;
  couleur?: string;
}

export interface Conge {
  id: number;
  employe_id: number;
  type_conge_id: number;
  date_debut: string;
  date_fin: string;
  nombre_jours: number;
  motif: string | null;
  justificatif_url: string | null;
  statut: 'En attente' | 'Validé' | 'Refusé' | 'Annulé';
  valide_par: number | null;
  valide_le: string | null;
  motif_refus: string | null;
  remplacant_id: number | null;
  cree_par: number | null;
  cree_le: string;
  modifie_par: number | null;
  modifie_le: string | null;
  code?: string;
  libelle?: string;
  couleur?: string;
}

export interface Pointage {
  id: number;
  employe_id: number;
  date_pointage: string;
  heure_entree_matin: string | null;
  heure_sortie_matin: string | null;
  heure_entree_aprem: string | null;
  heure_sortie_aprem: string | null;
  heure_entree_nuit: string | null;
  heure_sortie_nuit: string | null;
  duree_travail_heures: number;
  heures_supplementaires: number;
  heures_nuit: number;
  statut: string;
  justificatif: string | null;
  valide_par: number | null;
  valide_le: string | null;
  cree_par: number | null;
  cree_le: string;
  modifie_par: number | null;
  modifie_le: string | null;
}

export interface EmployesListResponse {
  data: Employe[];
  total: number;
  page: number;
  limit: number;
}

export interface RHExportPaieResponse {
  periode: string;
  lignes: Array<{
    employe_id: number;
    matricule: string;
    nom: string;
    prenom: string;
    poste: string;
    departement: string | null;
    salaire_base: number;
    prime_anciennete: number;
    prime_responsabilite: number;
    prime_autre: number;
    coefficient: number;
    mode_paiement: string;
    rib: string | null;
    banque: string | null;
    total_gains: number;
    total_retenues: number;
    total_cotisations: number;
    net_a_payer: number;
  }>;
}

export interface RHDashboardResponse {
  total_employes: number;
  employes_actifs: number;
  employes_en_conge: number;
  conges_en_attente: number;
  conges_valides_mois: number;
  pointages_aujourdhui: number;
  retards_mois: number;
  absences_mois: number;
  employes_par_departement: Array<{ departement: string | null; count: number }>;
  employes_par_statut: Array<{ statut: string; count: number }>;
  conges_par_type: Array<{ code: string; libelle: string; count: number }>;
  top_retards: Array<{ employe_id: number; matricule: string; nom: string; prenom: string; count: number }>;
}
