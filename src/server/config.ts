import crypto from 'node:crypto';
import dotenv from 'dotenv';

dotenv.config();

export const PORT = Number(process.env.PORT || 3000);
export const ALGORITHM = 'HS256' as const;
export const ACCESS_TOKEN_EXPIRE_MINUTES = Number(
  process.env.API_TOKEN_EXPIRE_MINUTES || 60
);

function resolveSecretKey(): string {
  const envKey = (process.env.API_SECRET_KEY || '').trim();
  const envMode = (process.env.API_ENV || 'development').trim().toLowerCase();
  const isProduction = envMode === 'production' || process.env.NODE_ENV === 'production';
  const isDevelopment = envMode === 'development';

  if (envKey) {
    if (envKey.length < 32) {
      throw new Error(
        'API_SECRET_KEY trop courte (32 caractères minimum). Démarrage refusé.'
      );
    }
    return envKey;
  }
  if (isProduction) {
    // Une clé aléatoire invaliderait toutes les sessions à chaque redémarrage.
    throw new Error(
      'API_SECRET_KEY obligatoire en production (32 caractères minimum). Démarrage refusé.'
    );
  }
  if (!isDevelopment) {
    throw new Error(
      'API_SECRET_KEY obligatoire pour l’environnement ' +
        envMode +
        ' (32 caractères minimum). Démarrage refusé.'
    );
  }
  return crypto.randomBytes(32).toString('hex');
}

export const SECRET_KEY = resolveSecretKey();

const DEFAULT_CORS_ORIGINS = [
  'http://localhost:3000',
  'http://127.0.0.1:3000',
];

export const CORS_ORIGINS: string[] = (() => {
  const raw = (process.env.API_CORS_ORIGINS || '').trim();
  if (!raw) return DEFAULT_CORS_ORIGINS;
  return Array.from(
    new Set(
      raw
        .split(',')
        .map((o) => o.trim())
        .filter(Boolean)
    )
  );
})();

export const PRIX_MARGE_MIN_PCT = Number(process.env.PRIX_MARGE_MIN_PCT || 0);
export const PRIX_CONTROLE_COMMANDES: 'off' | 'warn' | 'enforce' = (() => {
  const m = (process.env.PRIX_CONTROLE_COMMANDES || 'enforce')
    .trim()
    .toLowerCase();
  if (m === 'off' || m === 'warn' || m === 'enforce') return m;
  return 'enforce';
})();

/**
 * Configuration 2FA TOTP (RFC 6238).
 * - TOTP_SECRET_KEY : clé maître pour chiffrer les secrets TOTP au repos (32+ chars).
 *   Si absente, dérivée de API_SECRET_KEY (non recommandé en production).
 * - TOTP_ISSUER : nom affiché dans l'application d'authentification (ex. Google Authenticator).
 * - TOTP_WINDOW : fenêtre de tolérance en pas de 30s (±N). Défaut 1 = ±30s.
 * - TOTP_BACKUP_CODES_COUNT : nombre de codes de secours générés à l'activation.
 */
export const TOTP_ISSUER = (process.env.TOTP_ISSUER || 'GestStock').trim();
export const TOTP_WINDOW = Number(process.env.TOTP_WINDOW || 1);
export const TOTP_BACKUP_CODES_COUNT = Number(process.env.TOTP_BACKUP_CODES_COUNT || 8);

function resolveTotpSecretKey(): string {
  const envKey = (process.env.TOTP_SECRET_KEY || '').trim();
  if (envKey) {
    if (envKey.length < 32) {
      throw new Error(
        'TOTP_SECRET_KEY trop courte (32 caractères minimum). Démarrage refusé.'
      );
    }
    return envKey;
  }
  // Fallback : dériver de API_SECRET_KEY (déconseillé en prod, OK en dev)
  return crypto.createHash('sha256').update(SECRET_KEY).digest('hex').slice(0, 32);
}

export const TOTP_SECRET_KEY = resolveTotpSecretKey();
