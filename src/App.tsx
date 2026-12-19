import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Briefcase,
  Building2,
  Calculator,
  CalendarClock,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Compass,
  CreditCard,
  Factory,
  FileText,
  History,
  Home,
  Inbox,
  LogOut,
  MapPin,
  Menu,
  Monitor,
  Package,
  Receipt,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  ShoppingCart,
  Tag,
  TrendingUp,
  Truck,
  User,
  Users,
  Wallet,
  Warehouse,
  X,
  Lock,
  AlertCircle,
  CheckCircle,
  UserCheck,
  UserCog,
  Calendar,
  Clock,
  FileSpreadsheet,
  Briefcase as BriefcaseIcon,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { applyTheme, apiFetch, THEMES, THEME_OPTIONS } from './api.ts';
import type { ThemeKey } from './api.ts';
import { LanguageSelector, useLanguage } from './i18n.tsx';
import { detectPortalEntryMode, LoginView } from './components/LoginView.tsx';
import { FirstActivationView } from './components/FirstActivationView.tsx';
import type {
  PendingPasswordChange,
  PortalEntryMode,
  SessionState,
} from './components/LoginView.tsx';
import type { LicenseStatus } from './api.ts';
const BureauPageContent = lazy(() =>
  import('./components/BureauPages.tsx').then((m) => ({ default: m.BureauPageContent }))
);
const PortalClientView = lazy(() =>
  import('./components/PortalClientView.tsx').then((m) => ({ default: m.PortalClientView }))
);
const PortalVendeurView = lazy(() =>
  import('./components/PortalVendeurView.tsx').then((m) => ({ default: m.PortalVendeurView }))
);

function ChargementModule() {
  return (
    <div role="status" aria-live="polite" style={{ padding: 24, opacity: 0.7 }}>
      Chargement…
    </div>
  );
}
import { OfflineIndicator, PWAInstallButton } from './components/PWAComponents.tsx';

interface NavItem {
  icon: LucideIcon;
  label: string;
  key: string;
  roles?: string[];
}

const NAV_GROUPS: {
  section: string;
  items: NavItem[];
}[] = [
  {
    section: 'Accueil',
    items: [{ icon: Home, label: 'Tableau de Bord', key: 'dashboard' }],
  },
  {
    section: 'Référentiels & Partenaires',
    items: [
      { icon: Package, label: 'Produits', key: 'produits', roles: ['admin', 'gestionnaire', 'vendeur', 'lecture_seule'] },
      { icon: Tag, label: 'Grille des Prix', key: 'grille_prix', roles: ['admin', 'gestionnaire', 'vendeur', 'lecture_seule'] },
      { icon: Users, label: 'Clients', key: 'clients', roles: ['admin', 'gestionnaire', 'vendeur', 'lecture_seule'] },
      { icon: Factory, label: 'Fournisseurs', key: 'fournisseurs', roles: ['admin', 'gestionnaire', 'vendeur', 'lecture_seule'] },
    ],
  },
  {
    section: 'Stock & Entrepôts',
    items: [
      { icon: Warehouse, label: 'Dépôts & Transferts', key: 'depots', roles: ['admin', 'gestionnaire', 'lecture_seule'] },
      { icon: ClipboardList, label: 'Mouvements Stock', key: 'mouvements_stock', roles: ['admin', 'gestionnaire', 'lecture_seule'] },
    ],
  },
  {
    section: 'Achats & Retours',
    items: [
      { icon: ShoppingCart, label: "Bons d'Achat", key: 'bons_achat', roles: ['admin', 'gestionnaire', 'lecture_seule'] },
      { icon: RotateCcw, label: 'Retours Clients / Achats', key: 'retours', roles: ['admin', 'gestionnaire', 'vendeur', 'lecture_seule'] },
    ],
  },
  {
    section: 'Ventes & Portail Client',
    items: [
      { icon: Monitor, label: 'Caisse Rapide (POS)', key: 'pos_caisse', roles: ['admin', 'gestionnaire', 'caissier', 'lecture_seule'] },
      { icon: FileText, label: 'Devis / Proforma', key: 'devis', roles: ['admin', 'gestionnaire', 'vendeur', 'caissier', 'lecture_seule'] },
      { icon: Tag, label: 'Bons de Vente', key: 'bons_vente', roles: ['admin', 'gestionnaire', 'vendeur', 'caissier', 'lecture_seule'] },
      { icon: Receipt, label: 'Factures', key: 'factures', roles: ['admin', 'gestionnaire', 'comptable', 'vendeur', 'caissier', 'lecture_seule'] },
      { icon: Inbox, label: 'Commandes Portail', key: 'cmd_portail', roles: ['admin', 'gestionnaire', 'vendeur', 'caissier', 'lecture_seule'] },
    ],
  },
  {
    section: 'Tournées & Vendeurs',
    items: [
      { icon: Briefcase, label: 'Vendeurs', key: 'vendeurs', roles: ['admin', 'gestionnaire', 'lecture_seule'] },
      { icon: Truck, label: 'Chargements Camion', key: 'chargements', roles: ['admin', 'gestionnaire', 'lecture_seule'] },
      { icon: RefreshCw, label: 'Retours Vendeurs', key: 'retours_vendeur', roles: ['admin', 'gestionnaire', 'lecture_seule'] },
      { icon: Compass, label: 'Prospects Vendeurs', key: 'prospects_vendeurs', roles: ['admin', 'gestionnaire', 'lecture_seule'] },
      { icon: MapPin, label: 'Suivi & Pointages', key: 'portail_suivi', roles: ['admin', 'gestionnaire', 'lecture_seule'] },
    ],
  },
  {
    section: 'Finances & Trésorerie',
    items: [
      { icon: Wallet, label: 'Caisses & Trésorerie', key: 'caisses', roles: ['admin', 'gestionnaire', 'comptable', 'caissier', 'lecture_seule'] },
      { icon: CreditCard, label: 'Versements', key: 'versements', roles: ['admin', 'gestionnaire', 'comptable', 'vendeur', 'caissier', 'lecture_seule'] },
      { icon: BarChart3, label: 'Situations', key: 'situations', roles: ['admin', 'gestionnaire', 'comptable', 'vendeur', 'caissier', 'lecture_seule'] },
      { icon: CalendarClock, label: 'Échéancier & Relances', key: 'echeancier', roles: ['admin', 'gestionnaire', 'comptable', 'vendeur', 'caissier', 'lecture_seule'] },
    ],
  },
  {
    section: 'Comptabilité & Analyse',
    items: [
      { icon: Calculator, label: 'Comptabilité & Bilan', key: 'comptabilite', roles: ['admin', 'gestionnaire', 'comptable', 'lecture_seule'] },
      { icon: Lock, label: 'Périodes verrouillées', key: 'periodes', roles: ['admin', 'gestionnaire', 'comptable', 'lecture_seule'] },
      { icon: TrendingUp, label: 'Statistiques', key: 'statistiques', roles: ['admin', 'gestionnaire', 'comptable', 'vendeur', 'lecture_seule'] },
    ],
  },
  {
    section: 'Administration',
    items: [
      { icon: Building2, label: 'Profils Entreprise', key: 'profils', roles: ['admin', 'gestionnaire', 'lecture_seule'] },
      { icon: ShieldCheck, label: 'Utilisateurs', key: 'utilisateurs', roles: ['admin'] },
      { icon: History, label: "Journal d'audit", key: 'journal_audit', roles: ['admin'] },
    ],
  },
  {
    section: 'Ressources Humaines',
    items: [
      { icon: Users, label: 'Employés', key: 'rh_employes', roles: ['admin', 'gestionnaire', 'comptable', 'lecture_seule'] },
      { icon: Calendar, label: 'Congés & Absences', key: 'rh_conges', roles: ['admin', 'gestionnaire', 'comptable', 'lecture_seule'] },
      { icon: Clock, label: 'Pointages & Heures', key: 'rh_pointages', roles: ['admin', 'gestionnaire', 'comptable', 'lecture_seule'] },
      { icon: FileSpreadsheet, label: 'Paie & Export', key: 'rh_paie', roles: ['admin', 'gestionnaire', 'comptable'] },
      { icon: CreditCard, label: 'Avances & Prêts', key: 'rh_avances', roles: ['admin', 'gestionnaire', 'comptable', 'lecture_seule'] },
      { icon: BriefcaseIcon, label: 'Tableau de Bord RH', key: 'rh_dashboard', roles: ['admin', 'gestionnaire', 'comptable', 'lecture_seule'] },
    ],
  },
];

const BUREAU_PAGE_KEY = 'gs_active_page_bureau';

function clearLegacyStoredSessions(): void {
  try {
    localStorage.removeItem('gs_session_client');
    localStorage.removeItem('gs_session_bureau');
    sessionStorage.removeItem('gs_session_client');
    sessionStorage.removeItem('gs_session_bureau');
  } catch {
    // ignore storage errors
  }
}

export default function App() {
  const { t } = useLanguage();
  const [portalMode, setPortalMode] = useState<PortalEntryMode>(() => detectPortalEntryMode());
  // Session authentifiée via cookie HttpOnly côté serveur (aucun jeton JWT en JS/localStorage)
  const [session, setSession] = useState<SessionState | null>(null);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [pendingPasswordUser, setPendingPasswordUser] =
    useState<PendingPasswordChange | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activePage, setActivePage] = useState(() => {
    try {
      return localStorage.getItem(BUREAU_PAGE_KEY) || 'dashboard';
    } catch {
      return 'dashboard';
    }
  });
  const [expanded, setExpanded] = useState<Record<string, boolean>>({
    Accueil: true,
    'Référentiels & Partenaires': true,
    'Stock & Entrepôts': true,
    'Achats & Retours': true,
    'Ventes & Portail Client': true,
    'Tournées & Vendeurs': true,
    'Finances & Trésorerie': true,
    'Comptabilité & Analyse': true,
    Administration: true,
  });
  const [themeKey, setThemeKey] = useState<ThemeKey>(() => {
    const saved = localStorage.getItem('gs_theme');
    return saved === 'clair' || saved === 'bleu_nuit' ? saved : 'clair';
  });
  const [licenseStatus, setLicenseStatus] = useState<LicenseStatus | null>(null);
  const [licenseLoading, setLicenseLoading] = useState(false);
  const [showFirstActivation, setShowFirstActivation] = useState(false);

  useEffect(() => {
    clearLegacyStoredSessions();
    const onPopState = () => {
      const nextMode = detectPortalEntryMode();
      setPortalMode(nextMode);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setSessionLoading(true);
    apiFetch<
      | { authenticated: false }
      | {
          authenticated: true;
          kind: 'admin';
          username: string;
          nom_complet: string;
          role: string;
          doit_changer_mdp?: boolean;
        }
      | {
          authenticated: true;
          kind: 'client';
          code_client: string;
        }
      | {
          authenticated: true;
          kind: 'vendeur';
          id: number;
          code_vendeur: string;
          nom: string;
        }
    >(`/api/portal/auth/session?mode=${portalMode}`)
      .then((res) => {
        if (cancelled) return;
        if (!res.authenticated) {
          setSession(null);
          setPendingPasswordUser(null);
          return;
        }
        if (res.kind === 'admin') {
          if (res.doit_changer_mdp) {
            setSession(null);
            setPendingPasswordUser({
              username: res.username,
              nom_complet: res.nom_complet,
              role: res.role,
            });
            return;
          }
          setPendingPasswordUser(null);
          setSession({
            kind: 'admin',
            token: '',
            username: res.username,
            nom_complet: res.nom_complet,
            role: res.role,
          });
          setActivePage((prev) => {
            if (res.role === 'comptable' && prev === 'dashboard') {
              return 'comptabilite';
            }
            return prev;
          });
        } else if (res.kind === 'vendeur') {
          setPendingPasswordUser(null);
          setSession({
            kind: 'vendeur',
            token: '',
            code_vendeur: res.code_vendeur,
            nom: res.nom,
          });
        } else {
          setPendingPasswordUser(null);
          setSession({
            kind: 'client',
            token: '',
            code_client: res.code_client,
          });
        }
      })
      .catch(() => {
        // Hors-ligne ou erreur réseau ponctuelle
      })
      .finally(() => {
        if (!cancelled) setSessionLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [portalMode]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen]);

  useEffect(() => {
    applyTheme(themeKey);
    localStorage.setItem('gs_theme', themeKey);
  }, [themeKey]);

  useEffect(() => {
    if (session?.kind === 'admin') {
      try {
        localStorage.setItem(BUREAU_PAGE_KEY, activePage);
      } catch {
        // ignore storage quota errors
      }
    }
  }, [activePage, session]);

  const activeItemLabel = useMemo(() => {
    for (const g of NAV_GROUPS) {
      const found = g.items.find((i) => i.key === activePage);
      if (found) return t(found.label);
    }
    return t('Gestion Stock');
  }, [activePage, t]);

  const handleLogin = (nextSession: SessionState) => {
    clearLegacyStoredSessions();
    setPendingPasswordUser(null);
    setMobileMenuOpen(false);
    setSession(nextSession);
    if (nextSession.kind === 'admin') {
      const defaultPage = nextSession.role === 'comptable' ? 'comptabilite' : 'dashboard';
      setActivePage(defaultPage);
    } else {
      setActivePage('dashboard');
    }
  };

  const handleLogout = () => {
    fetch('/api/portal/auth/logout', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'GestStock',
      },
      body: JSON.stringify({ mode: portalMode }),
      keepalive: true,
    }).catch(() => {
      // ignore network errors on logout
    });
    clearLegacyStoredSessions();
    try {
      if (portalMode === 'bureau') {
        localStorage.removeItem(BUREAU_PAGE_KEY);
      }
    } catch {
      // ignore
    }
    setPendingPasswordUser(null);
    setMobileMenuOpen(false);
    setSession(null);
  };

  // Vérifier périodiquement que le cookie de session reste valide côté serveur
  useEffect(() => {
    if (!session) return;
    let cancelled = false;
    const url =
      session.kind === 'client'
        ? '/api/portal/clients/me'
        : session.kind === 'vendeur'
        ? '/api/portal/vendeur/me'
        : '/api/bureau/me';
    fetch(url, {
      credentials: 'include',
      headers: { 'X-Requested-With': 'GestStock' },
    })
      .then((res) => {
        if (!cancelled && (res.status === 401 || res.status === 403)) {
          handleLogout();
        }
      })
      .catch(() => {
        // Offline / network error: preserve active session state
      });
    return () => {
      cancelled = true;
    };
  }, [session?.kind]);

  const checkLicenseStatus = async () => {
    if (licenseLoading) return;
    setLicenseLoading(true);
    try {
      const res = await apiFetch<{ license: LicenseStatus }>('/api/license/status');
      setLicenseStatus(res.license);
      setShowFirstActivation(!res.license.hasLicense);
    } catch {
      // Ignore errors
    } finally {
      setLicenseLoading(false);
    }
  };

  // License status is admin-only; check it after authentication.
  useEffect(() => {
    if (session?.kind === 'admin') {
      void checkLicenseStatus();
    }
  }, [session]);

  if (sessionLoading) {
    return (
      <div className="login-screen">
        <div className="login-card" style={{ textAlign: 'center', maxWidth: 360 }}>
          <p className="page-subtitle" style={{ margin: 0 }}>
            {t('Vérification de la session en cours...')}
          </p>
        </div>
      </div>
    );
  }

  // Show first activation screen if no license and in bureau mode
  if (showFirstActivation && session?.kind === 'admin' && portalMode === 'bureau') {
    return (
      <FirstActivationView
        onActivated={() => {
          setShowFirstActivation(false);
          void checkLicenseStatus();
        }}
      />
    );
  }

  if (!session) {
    return (
      <>
        <LoginView
          onLogin={handleLogin}
          portalMode={portalMode}
          initialPending={pendingPasswordUser}
        />
        <OfflineIndicator />
      </>
    );
  }

  if (session.kind === 'client') {
    return (
      <>
        <Suspense fallback={<ChargementModule />}>
          <PortalClientView
            token={session.token}
            onLogout={handleLogout}
          />
        </Suspense>
        <OfflineIndicator />
      </>
    );
  }

  if (session.kind === 'vendeur') {
    return (
      <>
        <Suspense fallback={<ChargementModule />}>
          <PortalVendeurView token={session.token} onLogout={handleLogout} />
        </Suspense>
        <OfflineIndicator />
      </>
    );
  }

  const toggleGroup = (section: string) => {
    setExpanded((prev) => ({ ...prev, [section]: !prev[section] }));
  };

  const handleSelectPage = (key: string) => {
    setActivePage(key);
    setMobileMenuOpen(false);
  };

  return (
    <div className="app-shell">
      <header className="mobile-topbar no-print">
        <div className="mobile-topbar-left">
          <button
            type="button"
            className="mobile-menu-btn"
            onClick={() => setMobileMenuOpen(true)}
            aria-label={t('Ouvrir le menu de navigation')}
          >
            <Menu size={20} />
          </button>
          <span className="mobile-topbar-title">{activeItemLabel}</span>
        </div>
        <div className="mobile-topbar-options">
          <LanguageSelector />
          <select
            className="select"
            style={{ padding: '4px 8px', fontSize: 11 }}
            value={themeKey}
            onChange={(e) => setThemeKey(e.target.value as ThemeKey)}
            aria-label={t("Thème d'affichage")}
          >
            {THEME_OPTIONS.map((k) => (
              <option key={k} value={k}>
                {THEMES[k].name}
              </option>
            ))}
          </select>
        </div>
      </header>

      {mobileMenuOpen && (
        <div
          className="sidebar-backdrop no-print"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside className={`sidebar ${mobileMenuOpen ? 'open' : ''}`}>
        <div className="sidebar-brand">
          <span className="brand-mark">
            <Package size={18} strokeWidth={2.2} style={{ color: 'var(--accent)', flexShrink: 0 }} />
            <span>GESTION STOCK</span>
          </span>
          <div className="sidebar-brand-controls">
            <select
              className="select"
              style={{ padding: '3px 6px', fontSize: 11 }}
              value={themeKey}
              onChange={(e) => setThemeKey(e.target.value as ThemeKey)}
              title={t('Changer le thème')}
            >
              {THEME_OPTIONS.map((k) => (
                <option key={k} value={k}>
                  {THEMES[k].name}
                </option>
              ))}
            </select>
            <LanguageSelector />
            <button
              type="button"
              className="sidebar-close-btn"
              onClick={() => setMobileMenuOpen(false)}
              aria-label={t('Fermer le menu')}
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <nav className="sidebar-nav">
          {NAV_GROUPS.map((group) => {
            const visibleItems = group.items.filter(
              (item) => !item.roles || item.roles.includes(session.role)
            );
            if (visibleItems.length === 0) return null;
            const isOpen = !!expanded[group.section];
            return (
              <div key={group.section} style={{ marginBottom: 4 }}>
                <button
                  type="button"
                  className="nav-section-btn"
                  onClick={() => toggleGroup(group.section)}
                >
                  {isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                  <span>{t(group.section)}</span>
                </button>
                {isOpen &&
                  visibleItems.map((item) => {
                    const IconComp = item.icon;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        className={`nav-item-btn ${
                          activePage === item.key ? 'active' : ''
                        }`}
                        onClick={() => handleSelectPage(item.key)}
                      >
                        <span className="nav-item-label">
                          <IconComp size={15} strokeWidth={2} style={{ flexShrink: 0 }} />
                          <span>{t(item.label)}</span>
                        </span>
                      </button>
                    );
                  })}
              </div>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          <div className="icon-inline" style={{ fontWeight: 700, marginBottom: 3 }}>
            <User size={14} />
            <span>{session.nom_complet}</span>
          </div>
          <div style={{ color: 'var(--muted)', marginBottom: 8 }}>
            {t('Rôle :')} {t(session.role)}
          </div>

          {/* License Status for Admin */}
          {session.kind === 'admin' && licenseStatus && (
            <div
              className="license-status-sidebar"
              style={{
                marginBottom: 12,
                padding: 10,
                borderRadius: 8,
                background: licenseStatus.isReadOnly
                  ? 'rgba(245, 158, 11, 0.15)'
                  : 'rgba(16, 185, 129, 0.15)',
                border: licenseStatus.isReadOnly
                  ? '1px solid rgba(245, 158, 11, 0.3)'
                  : '1px solid rgba(16, 185, 129, 0.3)',
                color: licenseStatus.isReadOnly ? 'var(--amber)' : 'var(--emerald)',
                fontSize: 11,
                fontWeight: 600,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                {licenseStatus.isReadOnly ? (
                  <AlertCircle size={14} />
                ) : (
                  <CheckCircle size={14} />
                )}
                <span>
                  {licenseStatus.isReadOnly ? t('Licence : Lecture seule') : t('Licence : Active')}
                </span>
              </div>
              {licenseStatus.daysRemaining !== null && licenseStatus.daysRemaining > 0 && (
                <div>{t('Expire dans')} {licenseStatus.daysRemaining} {t('jours')}</div>
              )}
              {licenseStatus.daysRemaining !== null && licenseStatus.daysRemaining <= 0 && licenseStatus.isReadOnly && (
                <div style={{ color: 'var(--red-alert)' }}>{t('Licence expirée')}</div>
              )}
            </div>
          )}

          <div style={{ marginBottom: 8 }}>
            <PWAInstallButton compact />
          </div>
          <button
            type="button"
            className="btn btn-red"
            style={{ width: '100%', justifyContent: 'center' }}
            onClick={handleLogout}
          >
            <LogOut size={14} />
            <span>{t('Déconnexion')}</span>
          </button>
        </div>
      </aside>

      <main className="main-area">
        <Suspense fallback={<ChargementModule />}>
          <BureauPageContent
            pageKey={activePage}
            token={session.token}
            userRole={session.role}
            onNavigate={handleSelectPage}
            themeKey={themeKey}
            onChangeTheme={setThemeKey}
          />
        </Suspense>
      </main>
      <OfflineIndicator />
    </div>
  );
}
