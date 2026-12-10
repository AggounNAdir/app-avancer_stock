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
