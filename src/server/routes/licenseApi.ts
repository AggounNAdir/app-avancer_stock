import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { requireAdminUser } from './portalApi.ts';
import {
  activateLicense,
  checkLicenseStatus,
  deactivateLicense,
  pingLicenseService,
  configureLicenseService,
  getLicenseServiceConfig
} from '../licenseServiceClient.ts';
import {
  getOrCreateInstallationId,
  verifyLicenseSignature,
  evaluateLicenseValidity,
  setLicenseState,
  clearLicenseState,
  getLicenseState,
  getLicenseStatusInfo,
  DEFAULT_FULL_FEATURES,
} from '../license.ts';
import type { ActivationResponse, LicenseStatusResponse, DeactivationResponse, LicenseStatus, LicenseFeatures, LicenseState, LicensePayload } from '../../api.ts';
import { store } from '../store.ts';
import { getPool, isPostgresActive } from '../db/postgres.ts';

export const licenseRouter = express.Router();

// ============================================================================
// Configuration
// ============================================================================

// Initialize license service config from environment
function initLicenseServiceConfig(): void {
  const baseUrl = (process.env.LICENSE_SERVICE_URL || '').trim();
  const encodedPublicKey = (process.env.LICENSE_PUBLIC_KEY_B64 || '').trim();
  const publicKey = encodedPublicKey
    ? Buffer.from(encodedPublicKey, 'base64').toString('utf8').trim()
    : (process.env.LICENSE_PUBLIC_KEY || '').trim();
  const graceDays = Math.max(0, Math.min(365, Number(process.env.LICENSE_GRACE_DAYS || 14)));
  const checkIntervalHours = Math.max(1, Math.min(168, Number(process.env.LICENSE_CHECK_INTERVAL_HOURS || 24)));

  store.licensePublicKey = publicKey;
  store.licenseGraceDays = graceDays;
  store.licenseCheckIntervalHours = checkIntervalHours;
  if (baseUrl) {
    configureLicenseService({
      baseUrl,
      timeoutMs: 15000,
      maxRetries: 3,
      retryDelayMs: 2000
    });
  }
}

// Initialize on module load
initLicenseServiceConfig();

// ============================================================================
// License Middleware
// ============================================================================

/**
 * License guard middleware - checks license state for protected routes
 * Allows health checks, license routes, and static assets to pass through
 */
export function licenseGuard(req: Request, res: Response, next: NextFunction): void {
  // Paths that don't require a valid license
  const publicPaths = [
    '/health',
    '/metrics',
    '/api/license',
    '/api/portal/auth',
    '/auth'
  ];

  const isPublicPath = publicPaths.some(p => req.path.startsWith(p));
  if (isPublicPath) {
    next();
    return;
  }

  const licenseState = getLicenseState();

  // Attach license info to request for controllers to use
  (req as any).licenseState = licenseState;
  (req as any).licenseStatus = getLicenseStatusInfo(licenseState);

  // If no license configured (development mode), allow all
  if (!store.licensePublicKey) {
    next();
    return;
  }

  // If license exists but is read-only, allow GET/HEAD/OPTIONS only
  if (licenseState && licenseState.isReadOnly && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    res.status(403).json({
      detail: 'Licence expirée ou révoquée : opérations de modification bloquées. Mode lecture seule activé.',
      code: 'LICENSE_READ_ONLY',
      licenseStatus: getLicenseStatusInfo(licenseState)
    });
    return;
  }

  // No license at all - block write operations
  if (!licenseState && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    res.status(403).json({
      detail: 'Aucune licence active. Veuillez activer votre licence pour accéder aux fonctionnalités d\'écriture.',
      code: 'LICENSE_REQUIRED',
      licenseStatus: getLicenseStatusInfo(null)
    });
    return;
  }

  next();
}

/**
 * Stricter license check for admin-only operations
 */
export function licenseGuardAdmin(req: Request, res: Response, next: NextFunction): void {
  licenseGuard(req, res, (err?: any) => {
    if (err) return next(err);

    const licenseState = getLicenseState();
    if (!licenseState || !licenseState.isValid) {
      res.status(403).json({
        detail: 'Opération administrative requise : licence valide nécessaire.',
        code: 'LICENSE_ADMIN_REQUIRED',
        licenseStatus: getLicenseStatusInfo(licenseState)
      });
      return;
    }
    next();
  });
}

// ============================================================================
// Activation / Deactivation Routes (Admin only)
// ============================================================================

/**
 * POST /api/license/activate
 * Activate a license key for this installation
 */
licenseRouter.post('/activate', requireAdminUser, async (req: Request, res: Response) => {
  try {
    const { key } = req.body || {};
    if (!key || typeof key !== 'string') {
      res.status(400).json({ detail: 'Clé d\'activation requise.', code: 'MISSING_KEY' });
      return;
    }

    // Trim and validate key format (basic check)
    const trimmedKey = key.trim().toUpperCase();
    if (trimmedKey.length < 16) {
      res.status(400).json({ detail: 'Format de clé invalide.', code: 'INVALID_KEY_FORMAT' });
      return;
    }

    // Ensure installation ID exists
    const installationId = await getOrCreateInstallationId();

    // Call license service
    const response: ActivationResponse = await activateLicense(trimmedKey);

    if (!response.success) {
      // Don't expose internal error details, but include code for UI handling
      const status = response.code === 'NOT_CONFIGURED' ? 503 :
                     response.code === 'MAX_INSTALLATIONS' ? 409 :
                     response.code === 'INSTALLATION_ALREADY_LICENSED' ? 409 :
                     response.code === 'LICENSE_EXPIRED' ? 410 :
                     response.code === 'INVALID_KEY' ? 401 : 400;

      res.status(status).json({
        detail: response.error || 'Échec de l\'activation.',
        code: response.code || 'ACTIVATION_FAILED',
        retryAfter: response.retryAfter
      });
      return;
    }

    // Verify the returned token with our public key
    if (!response.licenseToken) {
      res.status(500).json({ detail: 'Réponse du service de licence invalide (token manquant).', code: 'INVALID_RESPONSE' });
      return;
    }

    const publicKey = store.licensePublicKey;
    if (!publicKey) {
      res.status(500).json({ detail: 'Clé publique de vérification non configurée.', code: 'NO_PUBLIC_KEY' });
      return;
    }

    const payload = verifyLicenseSignature(response.licenseToken, publicKey);
    if (!payload) {
      res.status(500).json({ detail: 'Signature de licence invalide.', code: 'INVALID_SIGNATURE' });
      return;
    }

    // Verify installation ID matches
    if (payload.inst !== installationId) {
      res.status(400).json({ detail: 'Identifiant d\'installation ne correspond pas.', code: 'INSTALLATION_MISMATCH' });
      return;
    }

    // Evaluate validity with grace period
    const graceDays = store.licenseGraceDays || 14;
    const validity = evaluateLicenseValidity(payload, graceDays);

    // Store license state
    const licenseState: LicenseState = {
      licenseId: payload.sub,
      installationId,
      payload,
      signedToken: response.licenseToken,
      lastVerifiedAt: Math.floor(Date.now() / 1000),
      lastSyncAt: Math.floor(Date.now() / 1000),
      gracePeriodEndsAt: validity.gracePeriodEndsAt,
      isValid: validity.isValid,
      isReadOnly: validity.isReadOnly,
      status: validity.status
    };

    setLicenseState(licenseState);

    // Persist to database
    if (isPostgresActive()) {
      const pool = getPool();
      if (pool) {
        await pool.query(
          `INSERT INTO app_config (key, value) VALUES ('license_token', $1::jsonb)
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
          [JSON.stringify(response.licenseToken)]
        );
        await pool.query(
          `INSERT INTO app_config (key, value) VALUES ('license_id', $1::jsonb)
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
          [JSON.stringify(payload.sub)]
        );
      }
    }

    res.json({
      success: true,
      license: getLicenseStatusInfo(licenseState),
      message: validity.isReadOnly
        ? 'Licence activée mais en période de grâce (expirée). Mode lecture seule.'
        : 'Licence activée avec succès.'
    });
  } catch (err: any) {
    console.error('[License] Activation error:', err);
    res.status(500).json({
      detail: 'Erreur lors de l\'activation. Vérifiez la connectivité au service de licence.',
      code: 'ACTIVATION_ERROR'
    });
  }
});

/**
 * POST /api/license/deactivate
 * Deactivate the current installation
 */
licenseRouter.post('/deactivate', requireAdminUser, async (req: Request, res: Response) => {
  try {
    const licenseState = getLicenseState();
    if (!licenseState) {
      res.status(400).json({ detail: 'Aucune licence active à désactiver.', code: 'NO_LICENSE' });
      return;
    }

    const response = await deactivateLicense(licenseState.licenseId, licenseState.signedToken);

    if (!response.success) {
      res.status(500).json({
        detail: response.error || 'Échec de la désactivation.',
        code: response.code || 'DEACTIVATION_FAILED'
      });
      return;
    }

    // Clear local state
    clearLicenseState();

    // Clear from database
    if (isPostgresActive()) {
      const pool = getPool();
      if (pool) {
        await pool.query(`DELETE FROM app_config WHERE key IN ('license_token', 'license_id')`);
      }
    }

    res.json({
      success: true,
      message: 'Installation désactivée. Vous pouvez maintenant activer une autre licence.'
    });
  } catch (err: any) {
    console.error('[License] Deactivation error:', err);
    res.status(500).json({
      detail: 'Erreur lors de la désactivation.',
      code: 'DEACTIVATION_ERROR'
    });
  }
});

/**
 * GET /api/license/status
 * Get current license status
 */
licenseRouter.get('/status', requireAdminUser, (_req: Request, res: Response) => {
  const licenseState = getLicenseState();
  res.json({
    license: getLicenseStatusInfo(licenseState),
    serviceConfigured: !!store.licensePublicKey,
    serviceUrl: getLicenseServiceConfig().baseUrl ? 'configured' : 'not_configured'
  });
});

/**
 * POST /api/license/sync
 * Manually trigger license status sync with license service
 */
licenseRouter.post('/sync', requireAdminUser, async (req: Request, res: Response) => {
  try {
    const licenseState = getLicenseState();
    if (!licenseState) {
      res.status(400).json({ detail: 'Aucune licence à synchroniser.', code: 'NO_LICENSE' });
      return;
    }

    const status = await checkLicenseStatus(licenseState.licenseId);
    if (!status) {
      res.status(404).json({ detail: 'Licence non trouvée sur le service central.', code: 'NOT_FOUND' });
      return;
    }

    // Verify the status matches our local state
    if (status.licenseId !== licenseState.licenseId) {
      res.status(409).json({ detail: 'Conflit d\'identifiant de licence.', code: 'LICENSE_ID_MISMATCH' });
      return;
    }

    // Update local state with fresh data from service
    const graceDays = store.licenseGraceDays || 14;
    const validity = evaluateLicenseValidity(
      { ...licenseState.payload, ...status, exp: status.expiresAt, features: status.features },
      graceDays
    );

    const updatedState: LicenseState = {
      ...licenseState,
      payload: { ...licenseState.payload, ...status, exp: status.expiresAt, features: status.features },
      lastVerifiedAt: Math.floor(Date.now() / 1000),
      lastSyncAt: Math.floor(Date.now() / 1000),
      gracePeriodEndsAt: validity.gracePeriodEndsAt,
      isValid: validity.isValid,
      isReadOnly: validity.isReadOnly,
      status: validity.status
    };

    setLicenseState(updatedState);

    res.json({
      success: true,
      license: getLicenseStatusInfo(updatedState),
      message: 'Synchronisation effectuée.'
    });
  } catch (err: any) {
    console.error('[License] Sync error:', err);
    res.status(500).json({
      detail: 'Erreur lors de la synchronisation avec le service de licence.',
      code: 'SYNC_ERROR'
    });
  }
});

/**
 * GET /api/license/health
 * Health check for license service connectivity (no auth required)
 */
licenseRouter.get('/health', async (_req: Request, res: Response) => {
  const reachable = await pingLicenseService();
  res.json({
    licenseServiceReachable: reachable,
    licenseConfigured: !!store.licensePublicKey,
    localLicensePresent: !!getLicenseState()
  });
});

// ============================================================================
// Background Periodic License Check
// ============================================================================

let licenseCheckInterval: ReturnType<typeof setInterval> | null = null;
let isChecking = false;

/**
 * Start periodic license verification background job
 */
export function startLicensePeriodicCheck(): void {
  if (licenseCheckInterval) return; // Already running

  const intervalHours = store.licenseCheckIntervalHours || 24;
  const intervalMs = intervalHours * 60 * 60 * 1000;

  async function performCheck(): Promise<void> {
    if (isChecking) return;
    isChecking = true;

    try {
      const licenseState = getLicenseState();
      if (!licenseState) {
        // No license to check
        isChecking = false;
        return;
      }

      const status = await checkLicenseStatus(licenseState.licenseId);
      if (!status) {
        // License not found or revoked on server
        console.warn('[License] Periodic check: license not found on server');
        // Keep local state but mark as unverified
        isChecking = false;
        return;
      }

      // Verify signature if token provided (optional - server may not return full token)
      // For now, just update status from server response
      const graceDays = store.licenseGraceDays || 14;
      const validity = evaluateLicenseValidity(
        { ...licenseState.payload, ...status, exp: status.expiresAt, features: status.features },
        graceDays
      );

      const updatedState: LicenseState = {
        ...licenseState,
        payload: { ...licenseState.payload, ...status, exp: status.expiresAt, features: status.features },
        lastVerifiedAt: Math.floor(Date.now() / 1000),
        lastSyncAt: Math.floor(Date.now() / 1000),
        gracePeriodEndsAt: validity.gracePeriodEndsAt,
        isValid: validity.isValid,
        isReadOnly: validity.isReadOnly,
        status: validity.status
      };

      setLicenseState(updatedState);
      console.log(`[License] Periodic check: status=${updatedState.status}, valid=${updatedState.isValid}`);
    } catch (err) {
      console.warn('[License] Periodic check failed:', (err as Error).message);
      // Don't change state on transient failures - grace period handles this
    } finally {
      isChecking = false;
    }
  }

  // Run initial check after 30 seconds
  setTimeout(performCheck, 30000);

  // Then run periodically
  licenseCheckInterval = setInterval(performCheck, intervalMs);
  licenseCheckInterval.unref?.();
}

/**
 * Stop periodic license check
 */
export function stopLicensePeriodicCheck(): void {
  if (licenseCheckInterval) {
    clearInterval(licenseCheckInterval);
    licenseCheckInterval = null;
  }
}

/**
 * Load license from database on startup
 */
export async function loadLicenseFromDatabase(): Promise<void> {
  if (!isPostgresActive()) return;

  const pool = getPool();
  if (!pool) return;

  try {
    const result = await pool.query(`SELECT value FROM app_config WHERE key = 'license_token'`);
    if (result.rows.length > 0 && result.rows[0].value) {
      const token = result.rows[0].value as string;
      const publicKey = store.licensePublicKey;

      if (publicKey && token) {
        const payload = verifyLicenseSignature(token, publicKey);
        if (payload) {
          const graceDays = store.licenseGraceDays || 14;
          const validity = evaluateLicenseValidity(payload, graceDays);

          const licenseState: LicenseState = {
            licenseId: payload.sub,
            installationId: payload.inst,
            payload,
            signedToken: token,
            lastVerifiedAt: Math.floor(Date.now() / 1000),
            lastSyncAt: null,
            gracePeriodEndsAt: validity.gracePeriodEndsAt,
            isValid: validity.isValid,
            isReadOnly: validity.isReadOnly,
            status: validity.status
          };

          setLicenseState(licenseState);
          console.log(`[License] Loaded from database: ${licenseState.status}`);
        }
      }
    }
  } catch (err) {
    console.warn('[License] Failed to load from database:', (err as Error).message);
  }
}