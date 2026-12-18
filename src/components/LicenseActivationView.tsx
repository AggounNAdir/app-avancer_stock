import React, { useState, useEffect } from 'react';
import { KeyRound, AlertCircle, CheckCircle, Loader2, XCircle, Info } from 'lucide-react';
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
  message?: string;
  detail?: string;
  error?: string;
}

export function LicenseActivationView({
  onActivated,
}: {
  onActivated?: () => void;
}) {
  const { t } = useLanguage();
  const [key, setKey] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [status, setStatus] = useState<LicenseStatus | null>(null);

  useEffect(() => {
    checkStatus();
  }, []);

  const checkStatus = async () => {
    try {
      const res = await apiFetch<{ license: LicenseStatus }>('/api/license/status');
      setStatus(res.license);
    } catch {
      // Ignore errors on status check
    }
  };

  const handleActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setLoading(true);

    try {
      const res = await apiFetch<ActivationResponse>('/api/license/activate', {
        method: 'POST',
        body: JSON.stringify({ key: key.trim().toUpperCase() }),
      });

      if (res.success) {
        setSuccess(res.message || t('Licence activée avec succès.'));
        setKey('');
        setTimeout(() => {
          checkStatus();
          onActivated?.();
        }, 1500);
      } else {
        setError(res.detail || t('Échec de l\'activation.'));
      }
    } catch (err: any) {
      setError(err.message || t('Erreur de connexion au service de licence.'));
    } finally {
      setLoading(false);
    }
  };

  const handleDeactivate = async () => {
    if (!window.confirm(t('Êtes-vous sûr de vouloir désactiver cette installation ?'))) return;

    setLoading(true);
    try {
      const res = await apiFetch<{ success: boolean; detail?: string }>('/api/license/deactivate', {
        method: 'POST',
      });
      if (res.success) {
        setSuccess(t('Installation désactivée.'));
        setTimeout(() => {
          checkStatus();
        }, 1000);
      } else {
        setError(res.detail || t('Échec de la désactivation.'));
      }
    } catch (err: any) {
      setError(err.message || t('Erreur lors de la désactivation.'));
    } finally {
      setLoading(false);
    }
  };

  const handleSync = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<SyncResponse>('/api/license/sync', {
        method: 'POST',
      });
      if (res.success) {
        setStatus(res.license ?? null);
        setSuccess(res.message ?? '');
      } else {
        setError(res.detail || res.error || t('Échec de la synchronisation.'));
      }
    } catch (err: any) {
      setError(err.message || t('Erreur lors de la synchronisation.'));
    } finally {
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

  if (!status?.hasLicense && !loading) {
    return (
      <div className="license-activation">
        <div className="license-header">
          <div className="icon-inline" style={{ color: 'var(--blue-vivid)' }}>
            <KeyRound size={32} />
          </div>
          <h2 style={{ margin: '8px 0 4px', fontSize: 20 }}>{t('Activation de la Licence')}</h2>
          <p className="page-subtitle">{t('Entrez votre clé d\'activation pour débloquer toutes les fonctionnalités.')}</p>
        </div>

        <div className="license-form">
          {error && <div className="alert-box alert-error">{error}</div>}
          {success && <div className="alert-box alert-success">{success}</div>}

          <form onSubmit={handleActivate}>
            <div className="form-field">
              <label>{t('Clé d\'Activation')}</label>
              <input
                type="text"
                className="input"
                value={key}
                onChange={(e) => setKey(e.target.value.toUpperCase())}
                placeholder="GSKEY-XXXX-XXXX-XXXX"
                style={{ textTransform: 'uppercase', letterSpacing: '0.5px', fontFamily: 'monospace' }}
                autoComplete="off"
                required
                disabled={loading}
              />
            </div>

            <button
              type="submit"
              className="btn"
              disabled={loading || !key.trim()}
              style={{ justifyContent: 'center', padding: '12px 16px', width: '100%' }}
            >
              {loading ? (
                <>
                  <Loader2 size={18} className="spin" />
                  <span>{t('Activation...')}</span>
                </>
              ) : (
                t('Activer')
              )}
            </button>
          </form>

          <p className="license-hint">
            {t('La clé doit être fournie par votre revendeur ou administrateur système.')}
          </p>
        </div>
      </div>
    );
  }

  const statusInfo = getStatusLabel(status?.status || 'pending');

  if (!status) {
    return (
      <div className="license-activation">
        <div className="license-header">
          <div className="icon-inline" style={{ color: 'var(--blue-vivid)' }}>
            <KeyRound size={32} />
          </div>
          <h2 style={{ margin: '8px 0 4px', fontSize: 20 }}>{t('Activation de la Licence')}</h2>
          <p className="page-subtitle">{t('Entrez votre clé d\'activation pour débloquer toutes les fonctionnalités.')}</p>
        </div>
        <div className="license-form">
          {error && <div className="alert-box alert-error">{error}</div>}
          {success && <div className="alert-box alert-success">{success}</div>}
          <form onSubmit={handleActivate}>
            <div className="form-field">
              <label>{t('Clé d\'Activation')}</label>
              <input
                type="text"
                className="input"
                value={key}
                onChange={(e) => setKey(e.target.value.toUpperCase())}
                placeholder="GSKEY-XXXX-XXXX-XXXX"
                style={{ textTransform: 'uppercase', letterSpacing: '0.5px', fontFamily: 'monospace' }}
                autoComplete="off"
                required
                disabled={loading}
              />
            </div>
            <button type="submit" className="btn" disabled={loading || !key.trim()} style={{ justifyContent: 'center', padding: '12px 16px', width: '100%' }}>
              {loading ? <><Loader2 size={18} className="spin" /><span>{t('Activation...')}</span></> : t('Activer')}</button>
          </form>
          <p className="license-hint">{t('La clé doit être fournie par votre revendeur ou administrateur système.')}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="license-activation">
      <div className="license-header">
        <div className="icon-inline" style={{ color: statusInfo.color }}>
          <statusInfo.icon size={32} />
        </div>
        <h2 style={{ margin: '8px 0 4px', fontSize: 20 }}>
          {t('Statut de la Licence')}
        </h2>
        <p className="page-subtitle">{t('Gestion de l\'activation commerciale')}</p>
      </div>

      <div className="license-status-card">
        <div className="status-row">
          <span className="status-label">{t('Statut')}</span>
          <span className="status-value" style={{ color: statusInfo.color, fontWeight: 600 }}>
            <statusInfo.icon size={16} className="inline" />
            {statusInfo.label}
          </span>
        </div>

        {status.expiresAt && (
          <div className="status-row">
            <span className="status-label">{t('Expire le')}</span>
            <span className="status-value">
              {formatDate(status.expiresAt)}
              {status.daysRemaining !== null && status.daysRemaining > 0 && (
                <span className="days-remaining">({status.daysRemaining} {t('jours')})</span>
              )}
              {status.daysRemaining !== null && status.daysRemaining <= 0 && (
                <span className="days-remaining" style={{ color: 'var(--red-alert)' }}>
                  {t('Expirée')}
                </span>
              )}
            </span>
          </div>
        )}

        {status.gracePeriodEndsAt && (
          <div className="status-row">
            <span className="status-label">{t('Fin de la période de grâce')}</span>
            <span className="status-value" style={{ color: 'var(--amber)' }}>
              {formatDate(status.gracePeriodEndsAt)}
            </span>
          </div>
        )}

        <div className="status-row">
          <span className="status-label">{t('Mode')}</span>
          <span className="status-value" style={{ color: status.isReadOnly ? 'var(--amber)' : 'var(--emerald)' }}>
            {status.isReadOnly
              ? (
                <>
                  <AlertCircle size={16} className="inline" />
                  {t('Lecture seule')}
                </>
              )
              : (
                <>
                  <CheckCircle size={16} className="inline" />
                  {t('Accès complet')}
                </>
              )}
          </span>
        </div>

        {status.features.length > 0 && (
          <div className="status-row">
            <span className="status-label">{t('Fonctionnalités')}</span>
            <span className="status-value">
              {status.features.map(f => <span key={f} className="feature-tag">{f}</span>)}
            </span>
          </div>
        )}
      </div>

      <div className="license-actions">
        <button
          className="btn btn-muted"
          onClick={handleSync}
          disabled={loading}
          style={{ flex: 1 }}
        >
          {loading ? (
            <>
              <Loader2 size={18} className="spin" />
              <span>{t('Synchronisation...')}</span>
            </>
          ) : (
            <>
              <Loader2 size={18} />
              <span>{t('Synchroniser')}</span>
            </>
          )}
        </button>

        {status.hasLicense && !status.isReadOnly && (
          <button
            className="btn btn-alert"
            onClick={handleDeactivate}
            disabled={loading}
            style={{ flex: 1 }}
          >
            <XCircle size={18} />
            <span>{t('Désactiver')}</span>
          </button>
        )}
      </div>
    </div>
  );
}