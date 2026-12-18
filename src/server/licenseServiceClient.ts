import { store } from './store.ts';
import type { ActivationRequest, ActivationResponse, LicenseStatusResponse, DeactivationRequest, DeactivationResponse, LicensePayload } from '../api.ts';
import { getPool, isPostgresActive } from './db/postgres.ts';
import { hashActivationKey, signLicense, getPrivateKey, hasMatchingSigningKeys } from './routes/licenseServiceApi.ts';
import crypto from 'node:crypto';

const DEFAULT_FEATURES = [
  'sales',
  'purchases',
  'inventory',
  'accounting',
  'pos',
  'multiDepot',
  'multiCurrency',
  'advancedReporting',
  'apiAccess',
];

/**
 * HTTP client for communicating with the centralized license service
 * All requests are made server-to-server, never from the browser
 * If baseUrl is empty, operations are performed locally (same process)
 */

interface LicenseServiceConfig {
  baseUrl: string;
  timeoutMs: number;
  maxRetries: number;
  retryDelayMs: number;
}

const DEFAULT_CONFIG: LicenseServiceConfig = {
  baseUrl: '',
  timeoutMs: 10000,
  maxRetries: 3,
  retryDelayMs: 1000
};

let config: LicenseServiceConfig = { ...DEFAULT_CONFIG };

/**
 * Configure the license service client
 */
export function configureLicenseService(cfg: Partial<LicenseServiceConfig>): void {
  config = { ...DEFAULT_CONFIG, ...cfg };
}

/**
 * Get current configuration
 */
export function getLicenseServiceConfig(): LicenseServiceConfig {
  return { ...config };
}

/**
 * Make an HTTP request with retry logic and timeout
 */
async function request<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const url = `${config.baseUrl.replace(/\/$/, '')}${path}`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), config.timeoutMs);

  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= config.maxRetries; attempt++) {
    try {
      const response = await fetch(url, {
        ...options,
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': `GestStock/${store.appVersion || 'unknown'} LicenseClient`,
          'X-Installation-ID': store.installation_id || 'unknown',
          ...options.headers
        }
      });

      clearTimeout(timeoutId);

      const text = await response.text();
      let data: T;
      try {
        data = text ? JSON.parse(text) : {} as T;
      } catch {
        data = { detail: text } as T;
      }

      if (!response.ok) {
        const err = new Error(
          (data as any)?.detail || (data as any)?.error || `HTTP ${response.status}`
        ) as Error & { status: number; code?: string; retryAfter?: number };
        err.status = response.status;
        if (data && typeof data === 'object' && 'code' in data) {
          err.code = (data as any).code;
        }
        if (data && typeof data === 'object' && 'retryAfter' in data) {
          err.retryAfter = (data as any).retryAfter;
        }
        throw err;
      }

      return data;
    } catch (err: any) {
      clearTimeout(timeoutId);
      lastError = err;

      // Don't retry on client errors (4xx) except 429
      if (err.status && err.status >= 400 && err.status < 500 && err.status !== 429) {
        throw err;
      }

      // Don't retry on final attempt
      if (attempt === config.maxRetries) break;

      // Wait before retry (exponential backoff with jitter)
      const delay = config.retryDelayMs * Math.pow(2, attempt) + Math.random() * 500;
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }

  throw lastError || new Error('License service request failed');
}

/**
 * Activate a license key for this installation
 * POST /api/licenses/activate
 */
export async function activateLicense(key: string): Promise<ActivationResponse> {
  const installationId = store.installation_id;
  if (!installationId) {
    return { success: false, error: 'Installation ID not available', code: 'NO_INSTALLATION_ID' };
  }

  // If no baseUrl, perform LOCAL activation (same process)
  if (!config.baseUrl) {
    return await activateLicenseLocal(key.trim(), installationId);
  }

  // Otherwise, call remote license service
  const payload: ActivationRequest = {
    key: key.trim(),
    installationId,
    appVersion: store.appVersion || 'unknown',
    hostname: process.env.HOSTNAME
  };

  try {
    return await request<ActivationResponse>('/api/licenses/activate', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  } catch (error) {
    const serviceError = error as Error & { status?: number; code?: string };
    if (serviceError.status && serviceError.status >= 400 && serviceError.status < 500) {
      return {
        success: false,
        error: serviceError.message,
        code: serviceError.code || 'ACTIVATION_FAILED',
      };
    }
    throw error;
  }
}

/**
 * Local license activation (when license service runs in same process)
 */
async function activateLicenseLocal(rawKey: string, installationId: string): Promise<ActivationResponse> {
  // Verify signing keys are configured
  if (!hasMatchingSigningKeys()) {
    return { success: false, error: 'Clés de signature absentes ou incompatibles.', code: 'SIGNING_KEY_NOT_CONFIGURED' };
  }

  const privateKey = getPrivateKey();
  if (!privateKey) {
    return { success: false, error: 'Service de licences non configuré.', code: 'NOT_CONFIGURED' };
  }

  const pool = getPool();
  if (!pool) {
    return { success: false, error: 'Le service de licences nécessite PostgreSQL.', code: 'DATABASE_UNAVAILABLE' };
  }

  let client: any = null;
  try {
    client = await pool.connect();
    await client.query('BEGIN');

    // Find the license key
    const keyHash = hashActivationKey(rawKey);
    const result = await client.query(
      `SELECT license_id, customer_name, expires_at, features, max_installations
         FROM license_issued_keys
        WHERE key_hash = $1 AND revoked_at IS NULL
        FOR UPDATE`,
      [keyHash]
    );
    const license = result.rows[0];
    if (!license) {
      await client.query('ROLLBACK');
      return { success: false, error: 'Clé d\'activation invalide ou révoquée.', code: 'INVALID_KEY' };
    }

    const now = Math.floor(Date.now() / 1000);
    if (Number(license.expires_at) <= now) {
      await client.query('ROLLBACK');
      return { success: false, error: 'Cette licence a expiré.', code: 'LICENSE_EXPIRED' };
    }

    // Check installation conflicts
    const otherLicense = await client.query(
      `SELECT license_id FROM license_service_installations
        WHERE installation_id = $1 AND deactivated_at IS NULL
        FOR UPDATE`,
      [installationId]
    );
    if (otherLicense.rows[0] && otherLicense.rows[0].license_id !== license.license_id) {
      await client.query('ROLLBACK');
      return { success: false, error: 'Cette installation est déjà associée à une autre licence.', code: 'INSTALLATION_ALREADY_LICENSED' };
    }

    const existing = await client.query(
      `SELECT 1 FROM license_service_installations
        WHERE license_id = $1 AND installation_id = $2 AND deactivated_at IS NULL`,
      [license.license_id, installationId]
    );
    const countResult = await client.query(
      `SELECT COUNT(*)::int AS count FROM license_service_installations
        WHERE license_id = $1 AND deactivated_at IS NULL`,
      [license.license_id]
    );
    if (!existing.rowCount && Number(countResult.rows[0].count) >= Number(license.max_installations)) {
      await client.query('ROLLBACK');
      return { success: false, error: 'Nombre maximal d\'installations atteint.', code: 'MAX_INSTALLATIONS' };
    }

    // Register installation
    await client.query(
      `INSERT INTO license_service_installations
        (license_id, installation_id, app_version, hostname, activated_at, deactivated_at)
       VALUES ($1, $2, $3, $4, now(), NULL)
       ON CONFLICT (license_id, installation_id)
       DO UPDATE SET app_version = EXCLUDED.app_version, hostname = EXCLUDED.hostname,
                     activated_at = now(), deactivated_at = NULL`,
      [license.license_id, installationId, store.appVersion || 'unknown', process.env.HOSTNAME || 'localhost']
    );

    // Create signed license token
    const payload: LicensePayload = {
      iss: 'license-service',
      sub: license.license_id,
      inst: installationId,
      iat: now,
      exp: Number(license.expires_at),
      features: license.features,
      maxInstallations: Number(license.max_installations),
      status: 'active',
    };
    const licenseToken = signLicense(payload, privateKey);

    await client.query('COMMIT');

    return { success: true, licenseToken, license: payload };
  } catch (error: any) {
    await client?.query('ROLLBACK').catch(() => undefined);
    if (error.code === '23505') {
      return { success: false, error: 'Cette installation est déjà associée à une autre licence.', code: 'INSTALLATION_ALREADY_LICENSED' };
    }
    console.error('[License service] Local activation failed:', error);
    return { success: false, error: 'Erreur lors de l\'activation.', code: 'ACTIVATION_FAILED' };
  } finally {
    client?.release();
  }
}

/**
 * Check license status with the license service (for periodic verification)
 * GET /api/licenses/:licenseId/status
 */
export async function checkLicenseStatus(licenseId: string): Promise<LicenseStatusResponse | null> {
  // If no baseUrl, check locally
  if (!config.baseUrl) {
    return await checkLicenseStatusLocal(licenseId);
  }

  try {
    return await request<LicenseStatusResponse>(`/api/licenses/${encodeURIComponent(licenseId)}/status`);
  } catch (err: any) {
    if (err.status === 404) return null; // License not found
    if (err.status === 410) return null; // License revoked
    throw err;
  }
}

/**
 * Local license status check
 */
async function checkLicenseStatusLocal(licenseId: string): Promise<LicenseStatusResponse | null> {
  const pool = getPool();
  if (!pool) return null;

  try {
    const result = await pool.query(
      `SELECT l.expires_at, l.features, l.max_installations, l.revoked_at,
              COUNT(i.installation_id)::int AS current_installations
         FROM license_issued_keys l
         LEFT JOIN license_service_installations i
           ON i.license_id = l.license_id AND i.deactivated_at IS NULL
        WHERE l.license_id = $1
        GROUP BY l.license_id`,
      [licenseId]
    );
    const license = result.rows[0];
    if (!license) return null;
    if (license.revoked_at) return null;

    const expiresAt = Number(license.expires_at);
    return {
      licenseId,
      status: expiresAt <= Math.floor(Date.now() / 1000) ? 'expired' : 'active',
      expiresAt,
      features: license.features,
      maxInstallations: Number(license.max_installations),
      currentInstallations: Number(license.current_installations),
      gracePeriodDays: Math.max(0, Math.min(365, Number(process.env.LICENSE_GRACE_DAYS || 14))),
    };
  } catch (error) {
    console.error('[License service] Local status check failed:', error);
    return null;
  }
}

/**
 * Deactivate this installation from the license
 * POST /api/licenses/deactivate
 */
export async function deactivateLicense(
  licenseId: string,
  licenseToken: string
): Promise<DeactivationResponse> {
  const installationId = store.installation_id;
  if (!installationId) {
    return { success: false, error: 'Installation ID not available', code: 'NO_INSTALLATION_ID' };
  }

  // If no baseUrl, perform LOCAL deactivation
  if (!config.baseUrl) {
    return await deactivateLicenseLocal(licenseId, installationId);
  }

  const payload: DeactivationRequest = {
    installationId,
    licenseId
  };

  return request<DeactivationResponse>('/api/licenses/deactivate', {
    method: 'POST',
    body: JSON.stringify(payload),
    headers: { Authorization: `Bearer ${licenseToken}` }
  });
}

/**
 * Local license deactivation
 */
async function deactivateLicenseLocal(licenseId: string, installationId: string): Promise<DeactivationResponse> {
  const pool = getPool();
  if (!pool) {
    return { success: false, error: 'Service de licences indisponible.', code: 'DATABASE_UNAVAILABLE' };
  }

  try {
    const result = await pool.query(
      `UPDATE license_service_installations SET deactivated_at = now()
        WHERE license_id = $1 AND installation_id = $2 AND deactivated_at IS NULL`,
      [licenseId, installationId]
    );
    if (!result.rowCount) {
      return { success: false, error: 'Installation introuvable.', code: 'INSTALLATION_NOT_FOUND' };
    }
    return { success: true };
  } catch (error) {
    console.error('[License service] Local deactivation failed:', error);
    return { success: false, error: 'Impossible de désactiver cette installation.', code: 'DEACTIVATION_FAILED' };
  }
}

/**
 * Check if license service is reachable
 */
export async function pingLicenseService(): Promise<boolean> {
  if (!config.baseUrl) {
    // Local check - just verify DB is available
    const pool = getPool();
    if (!pool) return false;
    try {
      await pool.query('SELECT 1');
      return true;
    } catch {
      return false;
    }
  }

  try {
    await request<{ status: string }>('/health/live', { method: 'GET' });
    return true;
  } catch {
    return false;
  }
}