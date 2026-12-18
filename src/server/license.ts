import crypto from 'node:crypto';
import { store } from './store.ts';
import type {
  LicenseState as ApiLicenseState,
  LicensePayload as ApiLicensePayload,
  LicenseFeatures as ApiLicenseFeatures,
  LicenseStatusValue as ApiLicenseStatusValue,
} from '../api.ts';

// Runtime values (functions, constants) - exported as values
export const DEFAULT_FULL_FEATURES = {
  sales: true,
  purchases: true,
  inventory: true,
  accounting: true,
  pos: true,
  multiDepot: true,
  multiCurrency: true,
  advancedReporting: true,
  apiAccess: true,
} as const;

// Type aliases for server-side use (using types from api.ts)
export type LicenseStatus = ApiLicenseStatusValue;
export type LicenseFeatures = ApiLicenseFeatures;
export type LicensePayload = ApiLicensePayload;
export type LicenseState = ApiLicenseState;
export type LicenseStatusValue = ApiLicenseStatusValue;

// In-memory cache for license verification (5 min TTL)
let licenseCache: { state: LicenseState | null; expiresAt: number } = { state: null, expiresAt: 0 };
const CACHE_TTL_MS = 5 * 60 * 1000;

/**
 * Generate a random installation ID (UUID v4)
 */
export function generateInstallationId(): string {
  return crypto.randomUUID();
}

/**
 * Get or create installation ID from app_config
 */
export async function getOrCreateInstallationId(): Promise<string> {
  const pool = (await import('./db/postgres.ts')).getPool();
  if (!pool) {
    // In-memory mode: use stored value or generate new
    if (!store.installation_id) {
      store.installation_id = generateInstallationId();
      await persistInstallationId(store.installation_id);
    }
    return store.installation_id;
  }

  const result = await pool.query(
    `SELECT value FROM app_config WHERE key = 'installation_id'`
  );
  if (result.rows.length > 0 && result.rows[0].value) {
    const id = result.rows[0].value as string;
    store.installation_id = id;
    return id;
  }

  const newId = generateInstallationId();
  await pool.query(
    `INSERT INTO app_config (key, value) VALUES ('installation_id', $1::jsonb)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
    [JSON.stringify(newId)]
  );
  store.installation_id = newId;
  return newId;
}

async function persistInstallationId(id: string): Promise<void> {
  const pool = (await import('./db/postgres.ts')).getPool();
  if (pool) {
    await pool.query(
      `INSERT INTO app_config (key, value) VALUES ('installation_id', $1::jsonb)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [JSON.stringify(id)]
    );
  }
}

/**
 * Verify Ed25519 signature on license JWT
 */
export function verifyLicenseSignature(token: string, publicKeyPem: string): LicensePayload | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;

    const [headerB64, payloadB64, signatureB64] = parts;
    const signingInput = `${headerB64}.${payloadB64}`;
    const signature = Buffer.from(signatureB64.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
    const publicKey = crypto.createPublicKey(publicKeyPem);

    if (!crypto.verify(null, Buffer.from(signingInput), publicKey, signature)) {
      return null;
    }

    const payloadJson = Buffer.from(payloadB64.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString();
    const payload = JSON.parse(payloadJson) as LicensePayload;

    // Validate required fields
    if (!payload.iss || payload.iss !== 'license-service') return null;
    if (!payload.sub || !payload.inst || !payload.exp || !payload.iat) return null;

    return payload;
  } catch {
    return null;
  }
}

/**
 * Check if license is currently valid (considering grace period)
 */
export function evaluateLicenseValidity(
  payload: LicensePayload,
  gracePeriodDays: number
): { isValid: boolean; isReadOnly: boolean; status: LicenseStatus; gracePeriodEndsAt: number | null } {
  const now = Math.floor(Date.now() / 1000);
  const expiresAt = payload.exp;
  const status = payload.status;

  // License explicitly revoked or suspended
  if (status === 'revoked' || status === 'suspended') {
    return {
      isValid: false,
      isReadOnly: true,
      status,
      gracePeriodEndsAt: expiresAt + gracePeriodDays * 24 * 60 * 60
    };
  }

  // License expired
  if (now > expiresAt) {
    const graceEndsAt = expiresAt + gracePeriodDays * 24 * 60 * 60;
    if (now <= graceEndsAt) {
      // In grace period - still valid but warn
      return {
        isValid: true,
        isReadOnly: false,
        status: 'expired',
        gracePeriodEndsAt: graceEndsAt
      };
    }
    // Past grace period - read only
    return {
      isValid: false,
      isReadOnly: true,
      status: 'expired',
      gracePeriodEndsAt: graceEndsAt
    };
  }

  // Valid and not expired
  return {
    isValid: true,
    isReadOnly: false,
    status: 'active',
    gracePeriodEndsAt: null
  };
}

/**
 * Get current license state from cache or store
 */
export function getLicenseState(): LicenseState | null {
  // Check cache first
  const now = Date.now();
  if (licenseCache.state && licenseCache.expiresAt > now) {
    return licenseCache.state;
  }

  // Fall back to store
  if (store.license) {
    licenseCache = { state: store.license, expiresAt: now + CACHE_TTL_MS };
    return store.license;
  }

  return null;
}

/**
 * Update license state in store and cache
 */
export function setLicenseState(state: LicenseState | null): void {
  store.license = state;
  const now = Date.now();
  licenseCache = { state, expiresAt: now + CACHE_TTL_MS };
}

/**
 * Clear license state (deactivation)
 */
export function clearLicenseState(): void {
  store.license = null;
  licenseCache = { state: null, expiresAt: 0 };
}

/**
 * Check if a write operation should be allowed based on license state
 */
export function canWrite(licenseState: LicenseState | null): boolean {
  if (!licenseState) return false; // No license = no write
  return licenseState.isValid && !licenseState.isReadOnly;
}

/**
 * Check if a read operation should be allowed (always true if license exists, even expired)
 */
export function canRead(licenseState: LicenseState | null): boolean {
  // Allow read access even with expired/revoked license for data export
  return true;
}

/**
 * Get license status for UI display
 */
export function getLicenseStatusInfo(licenseState: LicenseState | null): {
  hasLicense: boolean;
  status: LicenseStatus | 'none';
  expiresAt: number | null;
  daysRemaining: number | null;
  isReadOnly: boolean;
  gracePeriodEndsAt: number | null;
  features: string[];
} {
  if (!licenseState) {
    return {
      hasLicense: false,
      status: 'none',
      expiresAt: null,
      daysRemaining: null,
      isReadOnly: true,
      gracePeriodEndsAt: null,
      features: []
    };
  }

  const now = Math.floor(Date.now() / 1000);
  const daysRemaining = licenseState.payload.exp > now
    ? Math.ceil((licenseState.payload.exp - now) / (24 * 60 * 60))
    : 0;

  return {
    hasLicense: true,
    status: licenseState.status,
    expiresAt: licenseState.payload.exp,
    daysRemaining,
    isReadOnly: licenseState.isReadOnly,
    gracePeriodEndsAt: licenseState.gracePeriodEndsAt,
    features: licenseState.payload.features
  };
}

/**
 * Check if a specific feature is enabled
 */
export function hasFeature(licenseState: LicenseState | null, feature: string): boolean {
  if (!licenseState || !licenseState.isValid) return false;
  return licenseState.payload.features.includes(feature);
}