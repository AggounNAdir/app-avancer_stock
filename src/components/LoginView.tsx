import React, { useEffect, useState } from 'react';
import {
  Building2,
  Briefcase,
  Calculator,
  ClipboardList,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  ShoppingCart,
  Unlock,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { apiFetch } from '../api.ts';
import { LanguageSelector, useLanguage } from '../i18n.tsx';
import { PWAInstallButton } from './PWAComponents.tsx';

export type SessionState =
  | {
      kind: 'admin';
      token: string;
      username: string;
      nom_complet: string;
      role: string;
    }
  | {
      kind: 'client';
      token: string;
      code_client: string;
    }
  | {
      kind: 'vendeur';
      token: string;
      code_vendeur: string;
      nom: string;
    };

export type PortalEntryMode = 'client' | 'bureau' | 'vendeur';

export function detectPortalEntryMode(pathname?: string): PortalEntryMode {
  const path = (
    pathname ??
    (typeof window !== 'undefined' ? window.location.pathname : '/')
  )
    .toLowerCase()
    .replace(/\/+$/, '') || '/';

  if (path === '/bureau' || path.startsWith('/bureau/') || path === '/admin' || path.startsWith('/admin/')) {
    return 'bureau';
  }
  if (path === '/vendeur' || path.startsWith('/vendeur/')) return 'vendeur';
  return 'client';
}

type BureauRoleFilter =
  | ''
  | 'admin'
  | 'comptable'
  | 'gestionnaire'
  | 'caissier'
  | 'lecture_seule';

const BUREAU_ROLE_OPTIONS: { value: BureauRoleFilter; label: string; icon: LucideIcon }[] = [
  { value: 'admin', label: 'Administrateur', icon: Building2 },
  { value: 'comptable', label: 'Comptable', icon: Calculator },
  { value: 'gestionnaire', label: 'Gestionnaire', icon: ClipboardList },
  { value: 'caissier', label: 'Caissier(ère)', icon: ShoppingCart },
  { value: 'lecture_seule', label: 'Lecture seule', icon: Eye },
  { value: '', label: 'Tous / Auto', icon: Unlock },
];

export interface PendingPasswordChange {
  username: string;
  nom_complet: string;
  role: string;
}

export function LoginView({
  onLogin,
  portalMode = detectPortalEntryMode(),
  initialPending = null,
}: {
  onLogin: (session: SessionState) => void;
  portalMode?: PortalEntryMode;
  initialPending?: PendingPasswordChange | null;
}) {
  const { t } = useLanguage();
  const isBureauOnly = portalMode === 'bureau';
  const isVendeurOnly = portalMode === 'vendeur';
  const [ident, setIdent] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [selectedAdminRole, setSelectedAdminRole] = useState<BureauRoleFilter>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingPasswordChange | null>(initialPending);
  const [ancienMdp, setAncienMdp] = useState('');
  const [nouveauMdp, setNouveauMdp] = useState('');
  const [confirmation, setConfirmation] = useState('');

  useEffect(() => {
    setPending(initialPending);
  }, [initialPending]);

  useEffect(() => {
    setError(null);
    setIdent('');
    setPassword('');
    setShowPassword(false);
    setSelectedAdminRole('');
  }, [portalMode]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (isBureauOnly) {
        const res = await apiFetch<{
          username: string;
          nom_complet: string;
          role: string;
          doit_changer_mdp?: boolean;
        }>('/api/portal/auth/login-admin', {
          method: 'POST',
          body: JSON.stringify({
            username: ident,
            password,
            ...(selectedAdminRole ? { expected_role: selectedAdminRole } : {}),
          }),
        });
        if (res.doit_changer_mdp) {
          setPending({
            username: res.username,
            nom_complet: res.nom_complet,
            role: res.role,
          });
          setAncienMdp(password);
          setNouveauMdp('');
          setConfirmation('');
          return;
        }
        onLogin({
          kind: 'admin',
          token: '',
          username: res.username,
          nom_complet: res.nom_complet,
          role: res.role,
        });
      } else if (isVendeurOnly) {
        const res = await apiFetch<{ code_vendeur: string; nom: string }>(
          '/api/portal/auth/login-vendeur',
          {
            method: 'POST',
            body: JSON.stringify({ code_vendeur: ident, password }),
          }
        );
        onLogin({
          kind: 'vendeur',
          token: '',
          code_vendeur: res.code_vendeur,
          nom: res.nom,
        });
      } else {
        const res = await apiFetch<{ code_client?: string }>(
          '/api/portal/auth/login',
          {
            method: 'POST',
            body: JSON.stringify({ code_client: ident, password }),
          }
        );
        onLogin({
          kind: 'client',
          token: '',
          code_client: res.code_client || ident,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur de connexion');
    } finally {
      setLoading(false);
    }
  };
  const handleChangerMdp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pending) return;
    setError(null);
    if (nouveauMdp !== confirmation) {
      setError('La confirmation ne correspond pas.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<{
        username: string; nom_complet: string; role: string;
      }>('/api/portal/auth/changer-mot-de-passe', {
        method: 'POST',
        body: JSON.stringify({
          ancien_mot_de_passe: ancienMdp,
          nouveau_mot_de_passe: nouveauMdp,
        }),
      });
      setPending(null);
      onLogin({
        kind: 'admin',
        token: '',
        username: res.username,
        nom_complet: res.nom_complet,
        role: res.role,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur');
    } finally {
      setLoading(false);
    }
  };
  const HeaderIcon = isBureauOnly
    ? Building2
    : isVendeurOnly
    ? Briefcase
    : Globe;
  const headerTitle = isBureauOnly
    ? t('Espace Bureau & Gestion')
    : isVendeurOnly
    ? t('Portail Vendeur')
    : t('Portail Client');

  const headerSubtitle = isBureauOnly
    ? t('Connexion sécurisée — Administration, Comptabilité & Caisse')
    : isVendeurOnly
    ? t('Ventes, stock camion, tournées et remises')
    : t('Suivi de vos commandes, factures et situation client');

  if (pending) {
    return (
      <div className="login-screen">
        <div className="login-card">
          <div className="login-language-select">
            <LanguageSelector />
          </div>
          <h3 className="icon-inline" style={{ marginTop: 0 }}>
            <KeyRound size={18} />
            <span>{t('Changement de mot de passe obligatoire')}</span>
          </h3>
          <p className="page-subtitle" style={{ marginBottom: 14 }}>
            {t('Bonjour')} {pending.nom_complet}, {t('choisissez un nouveau mot de passe (12 caractères minimum).')}
          </p>
          <form onSubmit={handleChangerMdp} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {!ancienMdp && (
              <input
                type="password"
                className="input"
                placeholder={t('Mot de passe actuel')}
                value={ancienMdp}
                onChange={(e) => setAncienMdp(e.target.value)}
                autoComplete="current-password"
                required
              />
            )}
            <input
              type="password"
              className="input"
              placeholder={t('Nouveau mot de passe')}
              value={nouveauMdp}
              onChange={(e) => setNouveauMdp(e.target.value)}
              autoComplete="new-password"
              required
            />
            <input
              type="password"
              className="input"
              placeholder={t('Confirmer')}
              value={confirmation}
              onChange={(e) => setConfirmation(e.target.value)}
              autoComplete="new-password"
              required
            />
            {error && <div className="alert-box alert-error">{error}</div>}
            <button type="submit" className="btn" style={{ justifyContent: 'center' }} disabled={loading}>
              {t('Valider')}
            </button>
            <button
              type="button"
              className="btn btn-muted"
              style={{ justifyContent: 'center' }}
              disabled={loading}
              onClick={() => {
                apiFetch('/api/portal/auth/logout', {
                  method: 'POST',
                  body: JSON.stringify({ mode: portalMode }),
                }).catch(() => {});
                setPending(null);
                setAncienMdp('');
                setNouveauMdp('');
                setConfirmation('');
                setError(null);
              }}
            >
              {t('Annuler et revenir à la connexion')}
            </button>
          </form>
        </div>
      </div>
    );
  }
  return (
    <div className="login-screen">
      <div className="login-card">
        <div
          style={{
            marginBottom: 16,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            gap: 10,
            flexWrap: 'wrap',
          }}
        >
          <div>
            <h1 className="icon-inline" style={{ margin: 0, fontSize: 20, color: '#ffffff' }}>
              <HeaderIcon size={20} style={{ color: 'var(--accent)' }} />
              <span>{headerTitle}</span>
            </h1>
            <p className="page-subtitle">{headerSubtitle}</p>
          </div>
          <div className="login-header-actions">
            <LanguageSelector />
            <PWAInstallButton />
          </div>
        </div>

        {error && <div className="alert-box alert-error">{error}</div>}

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {isBureauOnly && (
            <div className="form-field">
              <label>{t('Sélection du Rôle / Profil Bureau')}</label>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 6 }}>
                {BUREAU_ROLE_OPTIONS.map((opt) => {
                  const OptIcon = opt.icon;
                  return (
                    <button
                      key={opt.value || 'auto'}
                      type="button"
                      className={`btn ${selectedAdminRole === opt.value ? 'btn-primary' : 'btn-muted'}`}
                      style={{ fontSize: 12, padding: '6px 10px', justifyContent: 'center' }}
                      onClick={() => setSelectedAdminRole(opt.value)}
                    >
                      <OptIcon size={14} />
                      <span>{t(opt.label)}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="form-field">
            <label>
              {isBureauOnly
                ? t("Nom d'utilisateur")
                : isVendeurOnly
                ? t('Code vendeur')
                : t('Code Client')}
            </label>
            <input
              className="input"
              value={ident}
              onChange={(e) => setIdent(e.target.value)}
              placeholder={
                isBureauOnly
                  ? t('Ex: admin, comptable, gestionnaire...')
                  : isVendeurOnly
                  ? 'Ex: VND-0001'
                  : 'Ex: CLT-0001'
              }
              autoComplete="username"
              required
            />
          </div>

          <div className="form-field">
            <label>{t('Mot de passe')}</label>
            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
              <input
                type={showPassword ? 'text' : 'password'}
                className="input"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={t('Saisissez votre mot de passe')}
                autoComplete="current-password"
                required
                style={{ width: '100%', paddingRight: 40 }}
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                style={{
                  position: 'absolute',
                  right: 10,
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  color: 'var(--muted)',
                  display: 'flex',
                  alignItems: 'center',
                  padding: 4,
                }}
                aria-label={t(showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe')}
                title={t(showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe')}
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            className="btn"
            disabled={loading}
            style={{ justifyContent: 'center', padding: '10px 14px' }}
          >
            {loading ? t('Connexion...') : t('Se connecter')}
          </button>
        </form>
      </div>
    </div>
  );
}

