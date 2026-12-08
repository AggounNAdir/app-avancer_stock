import { translateStatic } from '../i18n.tsx';
import React, { useEffect, useState } from 'react';
import { Monitor, Smartphone, WifiOff } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone ===
        true;
    setIsInstalled(isStandalone);

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener(
        'beforeinstallprompt',
        handleBeforeInstallPrompt
      );
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const install = async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return {
    isInstallable: !!deferredPrompt,
    isInstalled,
    isIOS,
    install,
  };
}

export const PWAInstallButton: React.FC<{ compact?: boolean }> = ({
  compact = false,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
    } else {
      setShowGuide(true);
    }
  };

  const isBureauPath =
    typeof window !== 'undefined' &&
    (window.location.pathname.toLowerCase().startsWith('/bureau') ||
      window.location.pathname.toLowerCase().startsWith('/admin'));
  const appLabel = isBureauPath ? 'GestStock Bureau' : 'Portail Client';

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className="btn btn-primary"
        style={{
          width: compact ? '100%' : undefined,
          justifyContent: 'center',
          fontSize: 12,
        }}
        title={`Installer ${appLabel} en fenêtre autonome`}
      >
        {isBureauPath ? <Monitor size={14} /> : <Smartphone size={14} />}
        <span>{isBureauPath ? 'Installer App Bureau' : 'Installer Portail Client'}</span>
      </button>

      {showGuide && (
        <div
          className="modal-backdrop"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.65)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 9999,
            padding: 16,
          }}
        >
          <div
            className="card"
            style={{
              maxWidth: 440,
              width: '100%',
              padding: 20,
              background: 'var(--card)',
              border: '1px solid var(--border)',
              borderRadius: 10,
            }}
          >
            <h3 style={{ marginTop: 0, marginBottom: 10 }}>
              {isIOS
                ? 'Installer sur iPhone / iPad'
                : `Installer ${appLabel} sur le Bureau`}
            </h3>
            {isIOS ? (
              <p style={{ color: 'var(--muted)', lineHeight: 1.6 }}>
                {translateStatic("1. Touchez le bouton")}{" "}<strong>{translateStatic("Partager")}</strong> {" "}{translateStatic("dans Safari.")}<br />
                {translateStatic("2. Touchez")}{" "}<strong>{translateStatic("Sur l’écran d’accueil")}</strong>.
              </p>
            ) : (
              <div style={{ color: 'var(--text)', lineHeight: 1.6, fontSize: 12 }}>
                <p style={{ marginTop: 0 }}>
                  <strong>{translateStatic("Via Chrome / Edge :")}</strong>
                </p>
                <p>
                  {translateStatic("1. Ouvrez directement")}{" "}<strong>{typeof window !== 'undefined' ? window.location.origin : ''}{isBureauPath ? '/bureau' : '/client'}</strong> {" "}{translateStatic("dans un onglet Chrome ou Edge.")}<br />
                  {translateStatic("2. Cliquez sur l’icône d’installation dans la barre d’adresse (ou menu")}{" "}<strong>⋮</strong> →{' '}
                  <strong>{translateStatic("Applications / Caster, enregistrer et partager")}</strong> →{' '}
                  <strong>{translateStatic("Installer")}{" "}{appLabel}</strong>).
                </p>
                <p style={{ color: 'var(--muted)', marginBottom: 0 }}>
                  {translateStatic("Une icône")}{" "}<strong>{appLabel}</strong> {" "}{translateStatic("apparaîtra sur votre Bureau et ouvrira directement")}{' '}
                  <code>{isBureauPath ? '/bureau' : '/client'}</code> {" "}{translateStatic("sans barre d’adresse.")}</p>
              </div>
            )}
            <div style={{ marginTop: 16, textAlign: 'right' }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setShowGuide(false)}
              >
                {translateStatic("Fermer")}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return isOnline;
}

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      style={{
        position: 'fixed',
        bottom: 14,
        left: 14,
        zIndex: 9998,
        background: '#f59e0b',
        color: '#ffffff',
        padding: '6px 12px',
        borderRadius: 6,
        fontSize: 12,
        fontWeight: 600,
        boxShadow: '0 4px 12px rgba(0,0,0,0.35)',
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
      }}
    >
      <WifiOff size={14} />
      <span>{translateStatic("Hors ligne — reconnexion au serveur en attente")}</span>
    </div>
  );
};
