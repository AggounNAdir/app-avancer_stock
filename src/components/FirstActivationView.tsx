import React, { useState, useEffect } from 'react';
import { KeyRound, AlertCircle, CheckCircle, Loader2, XCircle, Info, Globe, Building2, Users, Package } from 'lucide-react';
import { apiFetch } from '../api.ts';
import { useLanguage } from '../i18n.tsx';

interface LicenseStatus {
  hasLicense: boolean;
  status: string;
  expiresAt: number | null;
  daysRemaining: number | null;
  isReadOnly: boolean;
  gracePeriodEndsAt: number | null;
  features: string[];
}

interface ActivationResponse {
  success: boolean;
  licenseToken?: string;
  license?: LicenseStatus;
  detail?: string;
  error?: string;
  message?: string;
  code?: string;
  retryAfter?: number;
}

interface SyncResponse {
  success: boolean;
  license?: LicenseStatus;
  detail?: string;
  error?: string;
  message?: string;
}

// Inline styles for the activation screens
const styles: Record<string, React.CSSProperties> = {
  firstActivation: {
    minHeight: '100vh',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    background: `
      linear-gradient(135deg, rgba(30, 41, 59, 0.3) 0%, rgba(30, 39, 54, 0.4) 100%),
      url('/login-background.jpg'),
      url("data:image/svg+xml,%3Csvg width='60' height='60' viewBox='0 0 60 60' xmlns='http://www.w3.org/2000/svg'%3E%3Cg fill='none' fill-rule='evenodd'%3E%3Cg fill='%232563eb' fill-opacity='0.04'%3E%3Cpath d='M36 34v-4h-2v4h-4v2h4v4h2v-4h4v-2h-4zm0-30V0h-2v4h-4v2h4v4h2V6h4V4h-4zM6 34v-4H4v4H0v2h4v4h2v-4h4v-2H6zM6 4V0H4v4H0v2h4v4h2V6h4V4H6z'/%3E%3C/g%3E%3C/g%3E%3C/svg%3E")
    `,
    backgroundAttachment: 'fixed',
    backgroundSize: 'cover, cover, 60px 60px',
    backgroundPosition: 'center, center, center',
    padding: '20px',
    position: 'relative',
    isolation: 'isolate' as const,
  },
  firstActivationBefore: {
    content: '""',
    position: 'absolute',
    inset: 0,
    background: `
      linear-gradient(135deg,
        rgba(30, 41, 59, 0.25) 0%,
        rgba(26, 39, 54, 0.4) 100%),
      url("data:image/svg+xml,%3Csvg width='100' height='100' viewBox='0 0 100 100' xmlns='http://www.w3.org/2000/svg'%3E%3Cg fill='none' stroke='%232563eb' stroke-opacity='0.03' stroke-width='0.5'%3E%3Cpath d='M0 50h100M50 0v100'/%3E%3C/g%3E%3C/svg%3E")
    `,
    backgroundSize: 'cover, 100px 100px',
    zIndex: 0,
  },
  firstActivationAfter: {
    content: '""',
    position: 'absolute',
    inset: 0,
    background: `
      radial-gradient(ellipse 80% 50% at 50% 0%, rgba(37, 99, 235, 0.15) 0%, transparent 70%),
      radial-gradient(ellipse 60% 40% at 100% 100%, rgba(16, 185, 129, 0.1) 0%, transparent 60%),
      radial-gradient(ellipse 50% 30% at 0% 100%, rgba(245, 158, 11, 0.08) 0%, transparent 50%)
    `,
    zIndex: 0,
    pointerEvents: 'none' as const,
  },
  activationContainer: {
    position: 'relative',
    zIndex: 2,
    width: '100%',
    maxWidth: '480px',
    margin: '0 auto',
  },
  activationHeader: {
    textAlign: 'center',
    marginBottom: '24px',
  },
  brandIcon: {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: '80px',
    height: '80px',
    borderRadius: '16px',
    background: 'linear-gradient(135deg, rgba(37, 99, 235, 0.15) 0%, rgba(37, 99, 235, 0.08) 100%)',
    border: '1px solid rgba(37, 99, 235, 0.2)',
    marginBottom: '16px',
  },
  brandIconSuccess: {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: '80px',
    height: '80px',
    borderRadius: '16px',
    background: 'linear-gradient(135deg, rgba(16, 185, 129, 0.15) 0%, rgba(16, 185, 129, 0.08) 100%)',
    border: '1px solid rgba(16, 185, 129, 0.3)',
    marginBottom: '16px',
  },
  activationSubtitle: {
    color: '#94a3b8',
    fontSize: '15px',
    fontWeight: 400,
    margin: 0,
  },
  activationInfo: {
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
    marginBottom: '20px',
  },
  infoCard: {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    padding: '12px 16px',
    background: 'rgba(15, 23, 42, 0.6)',
    border: '1px solid rgba(148, 163, 184, 0.15)',
    borderRadius: '10px',
    fontSize: '13px',
    color: '#e2e8f0',
  },
  serviceStatus: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: '10px 14px',
    marginBottom: '20px',
    borderRadius: '8px',
    fontSize: '12px',
    background: 'rgba(15, 23, 42, 0.5)',
    border: '1px solid rgba(148, 163, 184, 0.15)',
  },
  statusIndicator: {
    width: '8px',
    height: '8px',
    borderRadius: '50%',
    flexShrink: 0,
  },
  statusIndicatorConfigured: {
    background: 'var(--emerald)',
    boxShadow: '0 0 8px var(--emerald)',
  },
  statusIndicatorNotConfigured: {
    background: 'var(--amber)',
    boxShadow: '0 0 8px var(--amber)',
  },
  activationForm: {
    background: 'linear-gradient(135deg, rgba(15, 23, 42, 0.92) 0%, rgba(30, 41, 59, 0.88) 50%, rgba(15, 23, 42, 0.92) 100%)',
    backdropFilter: 'blur(16px)',
    WebkitBackdropFilter: 'blur(16px)',
    border: '1px solid rgba(148, 163, 184, 0.15)',
    borderRadius: '16px',
    padding: '28px 24px 24px',
    boxShadow: '0 25px 50px rgba(0, 0, 0, 0.4), 0 8px 32px rgba(0, 0, 0, 0.3), inset 0 1px 0 rgba(148, 163, 184, 0.1)',
  },
  formField: {
    marginBottom: '16px',
  },
  formFieldLabel: {
    display: 'block',
    marginBottom: '8px',
    fontSize: '13px',
    fontWeight: 600,
    color: '#94a3b8',
    letterSpacing: '0.3px',
  },
  formFieldInput: {
    width: '100%',
    boxSizing: 'border-box',
  },
  activationHint: {
    marginTop: '16px',
    fontSize: '12px',
    color: '#64748b',
    textAlign: 'center',
  },
  activationFooter: {
    marginTop: '24px',
    textAlign: 'center',
  },
  activationFooterText: {
    fontSize: '11px',
    color: 'var(--text-tertiary)',
  },
  spin: {
    animation: 'spin 1s linear infinite',
  },
  alertError: {
    background: 'rgba(239, 68, 68, 0.2)',
    border: '1px solid rgba(239, 68, 68, 0.3)',
    color: '#fca5a5',
    padding: '12px 16px',
    borderRadius: '8px',
    marginBottom: '16px',
    fontSize: '13px',
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
  },
  alertSuccess: {
    background: 'rgba(16, 185, 129, 0.2)',
    border: '1px solid rgba(16, 185, 129, 0.3)',
    color: '#6ee7b7',
    padding: '12px 16px',
    borderRadius: '8px',
    marginBottom: '16px',
    fontSize: '13px',
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
  },
  statusCard: {
    padding: '16px',
    borderRadius: '10px',
    background: 'rgba(16, 185, 129, 0.15)',
    border: '1px solid rgba(16, 185, 129, 0.3)',
    color: 'var(--emerald)',
    fontSize: '13px',
    marginBottom: '16px',
  },
  statusRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    marginBottom: '8px',
  },
  checkCircle: {
    color: 'var(--emerald)',
  },
};

export function FirstActivationView({
  onActivated,
}: {
  onActivated?: () => void;
}) {
  const { t } = useLanguage();
  const [key, setKey] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [step, setStep] = useState<'enter' | 'activating' | 'success'>('enter');
  const [licenseServiceConfigured, setLicenseServiceConfigured] = useState(false);
  const [licenseStatus, setLicenseStatus] = useState<LicenseStatus | null>(null);

  useEffect(() => {
    checkLicenseService();
  }, []);

  const checkLicenseService = async () => {
    try {
      const res = await apiFetch<{ licenseServiceReachable: boolean; licenseConfigured: boolean }>('/api/license/health');
      setLicenseServiceConfigured(res.licenseConfigured);
    } catch {
      setLicenseServiceConfigured(false);
    }
  };

  const handleActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setLoading(true);
    setStep('activating');

    try {
      const res = await apiFetch<ActivationResponse>('/api/license/activate', {
        method: 'POST',
        body: JSON.stringify({ key: key.trim().toUpperCase() }),
      });

      if (res.success) {
        setSuccess(res.message || t('Licence activée avec succès.'));
        setKey('');
        setStep('success');
        if (res.license) setLicenseStatus(res.license);
        setTimeout(() => {
          onActivated?.();
        }, 2000);
      } else {
        setError(res.detail || res.error || t('Échec de l\'activation.'));
        setStep('enter');
        setLoading(false);
      }
    } catch (err: any) {
      setError(err.message || t('Erreur de connexion au service de licence.'));
      setStep('enter');
      setLoading(false);
    }
  };

  const formatDate = (timestamp: number | null) => {
    if (!timestamp) return '—';
    return new Date(timestamp * 1000).toLocaleDateString('fr-FR', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  };

  const getStatusLabel = (status: string) => {
    switch (status) {
      case 'active': return { label: t('Active'), color: 'var(--emerald)', icon: CheckCircle };
      case 'expired': return { label: t('Expirée'), color: 'var(--amber)', icon: AlertCircle };
      case 'revoked': return { label: t('Révoquée'), color: 'var(--red-alert)', icon: XCircle };
      case 'suspended': return { label: t('Suspendue'), color: 'var(--amber)', icon: AlertCircle };
      case 'pending': return { label: t('En attente'), color: 'var(--blue-vivid)', icon: Info };
      default: return { label: status, color: 'var(--text-secondary)', icon: Info };
    }
  };

  // Render background pseudo-elements using a wrapper div
  const renderBackground = () => (
    <div style={styles.firstActivation}>
      <div style={styles.firstActivationBefore} />
      <div style={styles.firstActivationAfter} />
    </div>
  );

  // Screen 1: Welcome / Enter Key
  if (step === 'enter') {
    return (
      <>
        {renderBackground()}
        <div style={styles.activationContainer}>
          {/* Logo & Brand */}
          <div style={styles.activationHeader}>
            <div style={styles.brandIcon}>
              <Package size={48} strokeWidth={2} style={{ color: 'var(--accent)' }} />
            </div>
            <h1 style={{ margin: '16px 0 8px', fontSize: 28, fontWeight: 700 }}>
              {t('GESTION STOCK')}
            </h1>
            <p style={styles.activationSubtitle}>
              {t('Bienvenue ! Activez votre licence pour commencer.')}
            </p>
          </div>

          {/* Info cards */}
          <div style={styles.activationInfo}>
            <div style={styles.infoCard}>
              <Globe size={20} style={{ color: 'var(--blue-vivid)' }} />
              <span>{t('Application de gestion de stock complète')}</span>
            </div>
            <div style={styles.infoCard}>
              <Building2 size={20} style={{ color: 'var(--emerald)' }} />
              <span>{t('Administration, Comptabilité & Caisse')}</span>
            </div>
            <div style={styles.infoCard}>
              <Users size={20} style={{ color: 'var(--amber)' }} />
              <span>{t('Portail Client & Vendeur inclus')}</span>
            </div>
          </div>

          {/* License Service Status */}
          <div style={styles.serviceStatus}>
            <span style={{
              ...styles.statusIndicator,
              ...(licenseServiceConfigured ? styles.statusIndicatorConfigured : styles.statusIndicatorNotConfigured)
            }} />
            <span>
              {licenseServiceConfigured
                ? t('Service de licences configuré')
                : t('Service de licences non configuré (mode développement)')}
            </span>
          </div>

          {/* Activation Form */}
          <div style={styles.activationForm}>
            {error && <div style={styles.alertError}>{error}</div>}
            {success && <div style={styles.alertSuccess}>{success}</div>}

            <form onSubmit={handleActivate}>
              <div style={styles.formField}>
                <label style={styles.formFieldLabel}>{t('Clé d\'Activation')}</label>
                <input
                  type="text"
                  className="input"
                  value={key}
                  onChange={(e) => setKey(e.target.value.toUpperCase())}
                  placeholder="GSKEY-XXXX-XXXX-XXXX"
                  style={{
                    ...styles.formFieldInput,
                    textTransform: 'uppercase',
                    letterSpacing: '0.5px',
                    fontFamily: 'monospace',
                    fontSize: 16,
                    padding: '14px 16px',
                  }}
                  autoComplete="off"
                  required
                  disabled={loading}
                  autoFocus
                />
              </div>

              <button
                type="submit"
                className="btn btn-primary"
                disabled={loading || !key.trim()}
                style={{ justifyContent: 'center', padding: '14px 16px', width: '100%', fontSize: 16, marginTop: 8 }}
              >
                {loading ? (
                  <>
                    <Loader2 size={20} style={styles.spin} />
                    <span>{t('Activation...')}</span>
                  </>
                ) : (
                  <>
                    <KeyRound size={20} />
                    <span>{t('Activer la Licence')}</span>
                  </>
                )}
              </button>
            </form>

            <p style={styles.activationHint}>
              {t('La clé doit être fournie par votre revendeur ou administrateur système.')}
            </p>
          </div>

          <div style={styles.activationFooter}>
            <p style={styles.activationFooterText}>
              {t('Version')} 1.0.0 · {t('© 2024 Gestion Stock Offic')}
            </p>
          </div>
        </div>
      </>
    );
  }

  // Screen 2: Activating...
  if (step === 'activating') {
    return (
      <>
        {renderBackground()}
        <div style={styles.activationContainer}>
          <div style={styles.activationHeader}>
            <div style={styles.brandIcon}>
              <Loader2 size={48} style={{ ...styles.spin, color: 'var(--accent)' }} />
            </div>
            <h1 style={{ margin: '16px 0 8px', fontSize: 28, fontWeight: 700 }}>
              {t('Activation en cours...')}
            </h1>
            <p style={styles.activationSubtitle}>
              {t('Vérification de votre clé auprès du service de licences')}
            </p>
          </div>
          <div style={{ ...styles.activationForm, textAlign: 'center', padding: '40px 24px' }}>
            <Loader2 size={48} style={{ ...styles.spin, color: 'var(--accent)', marginBottom: 16 }} />
            <p style={{ color: '#94a3b8', fontSize: 15 }}>{t('Cela peut prendre quelques secondes...')}</p>
          </div>
        </div>
      </>
    );
  }

  // Screen 3: Success
  if (step === 'success') {
    const statusInfo = licenseStatus ? getStatusLabel(licenseStatus.status) : { label: t('Active'), color: 'var(--emerald)', icon: CheckCircle };

    return (
      <>
        {renderBackground()}
        <div style={styles.activationContainer}>
          <div style={styles.activationHeader}>
            <div style={styles.brandIconSuccess}>
              <statusInfo.icon size={48} style={{ color: 'var(--emerald)' }} />
            </div>
            <h1 style={{ margin: '16px 0 8px', fontSize: 28, fontWeight: 700, color: 'var(--emerald)' }}>
              {t('Licence Activée !')}
            </h1>
            <p style={styles.activationSubtitle}>
              {t('Votre application est prête. Redirection vers la connexion...')}
            </p>
          </div>

          {licenseStatus && (
            <div style={styles.activationForm}>
              <div style={styles.statusCard}>
                <div style={styles.statusRow}>
                  <CheckCircle size={16} style={styles.checkCircle} />
                  <span style={{ fontWeight: 600 }}>{t('Licence : Active')}</span>
                </div>
                {licenseStatus.daysRemaining !== null && licenseStatus.daysRemaining > 0 && (
                  <div>{t('Expire dans')} {licenseStatus.daysRemaining} {t('jours')}</div>
                )}
              </div>
            </div>
          )}

          <div style={{ ...styles.activationForm, textAlign: 'center', padding: '24px' }}>
            <Loader2 size={32} style={{ ...styles.spin, color: 'var(--emerald)', marginBottom: 12 }} />
            <p style={{ color: '#94a3b8', fontSize: 14 }}>{t('Redirection vers la page de connexion...')}</p>
          </div>

          <div style={styles.activationFooter}>
            <p style={styles.activationFooterText}>
              {t('Version')} 1.0.0 · {t('© 2024 Gestion Stock Offic')}
            </p>
          </div>
        </div>
      </>
    );
  }

  return null;
}