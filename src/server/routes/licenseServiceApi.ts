import crypto from 'node:crypto';
import express from 'express';
import type { Request, Response } from 'express';
import type { PoolClient } from 'pg';
import type { LicensePayload, LicenseStatusResponse } from '../../api.ts';
import { getPool } from '../db/postgres.ts';
import { verifyLicenseSignature } from '../license.ts';

const router = express.Router();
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
const FEATURE_SET = new Set(DEFAULT_FEATURES);
const ACTIVATION_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function getPublicKey(): string {
  const encoded = (process.env.LICENSE_PUBLIC_KEY_B64 || '').trim();
  if (encoded) return Buffer.from(encoded, 'base64').toString('utf8').trim();
  return (process.env.LICENSE_PUBLIC_KEY || '').trim();
}

function getPrivateKey(): crypto.KeyObject | null {
  const encoded = (process.env.LICENSE_PRIVATE_KEY_B64 || '').trim();
  if (!encoded) return null;
  const key = crypto.createPrivateKey(Buffer.from(encoded, 'base64').toString('utf8'));
  if (key.asymmetricKeyType !== 'ed25519') {
    throw new Error('The configured license signing key must be Ed25519.');
  }
  return key;
}

function hasMatchingSigningKeys(): boolean {
  try {
    const privateKey = getPrivateKey();
    const publicKeyPem = getPublicKey();
    if (!privateKey || !publicKeyPem) return false;
    const derivedPublicKey = crypto.createPublicKey(privateKey).export({ format: 'der', type: 'spki' });
    const configuredPublicKey = crypto.createPublicKey(publicKeyPem).export({ format: 'der', type: 'spki' });
    return derivedPublicKey.equals(configuredPublicKey);
  } catch {
    return false;
  }
}

function signLicense(payload: LicensePayload, privateKey: crypto.KeyObject): string {
  const header = Buffer.from(JSON.stringify({ alg: 'EdDSA', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const input = `${header}.${body}`;
  const signature = crypto.sign(null, Buffer.from(input), privateKey).toString('base64url');
  return `${input}.${signature}`;
}

function generateActivationKey(): string {
  const bytes = crypto.randomBytes(20);
  let value = '';
  for (const byte of bytes) value += ACTIVATION_ALPHABET[byte & 31];
  return `GSKEY-${value.match(/.{1,5}/g)!.join('-')}`;
}

function hashActivationKey(key: string): string {
  return crypto.createHash('sha256').update(key.trim().toUpperCase()).digest('hex');
}

function verifyIssuerToken(req: Request): boolean {
  const expected = (process.env.LICENSE_ADMIN_TOKEN || '').trim();
  const authorization = req.header('authorization') || '';
  const supplied = authorization.match(/^Bearer\s+(.+)$/i)?.[1] || '';
  if (!expected || !supplied) return false;
  const expectedBytes = Buffer.from(expected);
  const suppliedBytes = Buffer.from(supplied);
  return (
    expectedBytes.length === suppliedBytes.length &&
    crypto.timingSafeEqual(expectedBytes, suppliedBytes)
  );
}

function sendDatabaseUnavailable(res: Response): void {
  res.status(503).json({ detail: 'Le service de licences nécessite PostgreSQL.', code: 'DATABASE_UNAVAILABLE' });
}

function parseExpiry(value: unknown): number | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const text = value.trim();
  let date: Date;
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (dateOnly) {
    const [, yearText, monthText, dayText] = dateOnly;
    date = new Date(Date.UTC(Number(yearText), Number(monthText) - 1, Number(dayText), 23, 59, 59));
    if (
      date.getUTCFullYear() !== Number(yearText) ||
      date.getUTCMonth() !== Number(monthText) - 1 ||
      date.getUTCDate() !== Number(dayText)
    ) {
      return null;
    }
  } else {
    date = new Date(text);
  }
  const timestamp = Math.floor(date.getTime() / 1000);
  if (!Number.isFinite(timestamp) || timestamp <= Math.floor(Date.now() / 1000)) return null;
  return timestamp;
}

router.get('/health/live', (_req, res) => {
  res.json({ status: 'ok' });
});

router.post('/admin/issue', async (req: Request, res: Response) => {
  if (!verifyIssuerToken(req)) {
    res.status(401).json({ detail: 'Jeton administrateur invalide.', code: 'UNAUTHORIZED' });
    return;
  }
  if (!hasMatchingSigningKeys()) {
    res.status(503).json({ detail: 'Clés de signature absentes ou incompatibles.', code: 'SIGNING_KEY_NOT_CONFIGURED' });
    return;
  }

  const customerName = typeof req.body?.customerName === 'string' ? req.body.customerName.trim() : '';
  const expiresAt = parseExpiry(req.body?.expiresAt);
  const maxInstallations = req.body?.maxInstallations ?? 1;
  const features = req.body?.features ?? DEFAULT_FEATURES;
  if (!customerName || customerName.length > 160) {
    res.status(400).json({ detail: 'Le nom du client est requis (160 caractères maximum).', code: 'INVALID_CUSTOMER' });
    return;
  }
  if (!expiresAt) {
    res.status(400).json({ detail: 'La date d’expiration doit être future.', code: 'INVALID_EXPIRY' });
    return;
  }
  if (!Number.isSafeInteger(maxInstallations) || maxInstallations < 1 || maxInstallations > 1000) {
    res.status(400).json({ detail: 'Le nombre d’installations doit être compris entre 1 et 1000.', code: 'INVALID_INSTALLATION_LIMIT' });
    return;
  }
  if (
    !Array.isArray(features) ||
    features.length === 0 ||
    features.some((feature) => typeof feature !== 'string' || !FEATURE_SET.has(feature)) ||
    new Set(features).size !== features.length
  ) {
    res.status(400).json({ detail: 'La liste de fonctionnalités est invalide.', code: 'INVALID_FEATURES' });
    return;
  }

  const pool = getPool();
  if (!pool) {
    sendDatabaseUnavailable(res);
    return;
  }

  const key = generateActivationKey();
  const licenseId = crypto.randomUUID();
  try {
    await pool.query(
      `INSERT INTO license_issued_keys
        (license_id, key_hash, customer_name, expires_at, features, max_installations)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
      [licenseId, hashActivationKey(key), customerName, expiresAt, JSON.stringify(features), maxInstallations]
    );
    res.status(201).json({ licenseId, key, customerName, expiresAt, features, maxInstallations });
  } catch (error) {
    console.error('[License service] Failed to issue activation key:', error);
    res.status(500).json({ detail: 'Impossible de créer la licence.', code: 'ISSUE_FAILED' });
  }
});

router.post('/activate', async (req: Request, res: Response) => {
  const rawKey = typeof req.body?.key === 'string' ? req.body.key.trim().toUpperCase() : '';
  const installationId = typeof req.body?.installationId === 'string' ? req.body.installationId.trim() : '';
  if (!rawKey || !installationId || installationId.length > 128) {
    res.status(400).json({ success: false, error: 'Clé ou identifiant d’installation invalide.', code: 'INVALID_REQUEST' });
    return;
  }

  let privateKey: crypto.KeyObject | null;
  try {
    privateKey = getPrivateKey();
  } catch (error) {
    console.error('[License service] Invalid signing key configuration:', error);
    res.status(503).json({ success: false, error: 'Configuration de signature invalide.', code: 'SIGNING_KEY_INVALID' });
    return;
  }
  if (!privateKey) {
    res.status(503).json({ success: false, error: 'Service de licences non configuré.', code: 'NOT_CONFIGURED' });
    return;
  }
  if (!hasMatchingSigningKeys()) {
    res.status(503).json({ success: false, error: 'Clés de signature absentes ou incompatibles.', code: 'SIGNING_KEY_NOT_CONFIGURED' });
    return;
  }

  const pool = getPool();
  if (!pool) {
    res.status(503).json({ success: false, error: 'Service de licences indisponible.', code: 'DATABASE_UNAVAILABLE' });
    return;
  }

  let client: PoolClient | null = null;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    const result = await client.query(
      `SELECT license_id, customer_name, expires_at, features, max_installations
         FROM license_issued_keys
        WHERE key_hash = $1 AND revoked_at IS NULL
        FOR UPDATE`,
      [hashActivationKey(rawKey)]
    );
    const license = result.rows[0];
    if (!license) {
      await client.query('ROLLBACK');
      res.status(401).json({ success: false, error: 'Clé d’activation invalide ou révoquée.', code: 'INVALID_KEY' });
      return;
    }

    const now = Math.floor(Date.now() / 1000);
    if (Number(license.expires_at) <= now) {
      await client.query('ROLLBACK');
      res.status(410).json({ success: false, error: 'Cette licence a expiré.', code: 'LICENSE_EXPIRED' });
      return;
    }

    const otherLicense = await client.query(
      `SELECT license_id FROM license_service_installations
        WHERE installation_id = $1 AND deactivated_at IS NULL
        FOR UPDATE`,
      [installationId]
    );
    if (otherLicense.rows[0] && otherLicense.rows[0].license_id !== license.license_id) {
      await client.query('ROLLBACK');
      res.status(409).json({ success: false, error: 'Cette installation est déjà associée à une autre licence.', code: 'INSTALLATION_ALREADY_LICENSED' });
      return;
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
      res.status(409).json({ success: false, error: 'Nombre maximal d’installations atteint.', code: 'MAX_INSTALLATIONS' });
      return;
    }

    await client.query(
      `INSERT INTO license_service_installations
        (license_id, installation_id, app_version, hostname, activated_at, deactivated_at)
       VALUES ($1, $2, $3, $4, now(), NULL)
       ON CONFLICT (license_id, installation_id)
       DO UPDATE SET app_version = EXCLUDED.app_version, hostname = EXCLUDED.hostname,
                     activated_at = now(), deactivated_at = NULL`,
      [license.license_id, installationId, String(req.body?.appVersion || '').slice(0, 80), String(req.body?.hostname || '').slice(0, 255)]
    );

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
    res.json({ success: true, licenseToken, license: payload });
  } catch (error) {
    await client?.query('ROLLBACK').catch(() => undefined);
    if ((error as { code?: string }).code === '23505') {
      res.status(409).json({ success: false, error: 'Cette installation est déjà associée à une autre licence.', code: 'INSTALLATION_ALREADY_LICENSED' });
      return;
    }
    console.error('[License service] Activation failed:', error);
    res.status(500).json({ success: false, error: 'Erreur lors de l’activation.', code: 'ACTIVATION_FAILED' });
  } finally {
    client?.release();
  }
});

router.get('/admin/keys', async (req: Request, res: Response) => {
  if (!verifyIssuerToken(req)) {
    res.status(401).json({ detail: 'Jeton administrateur invalide.', code: 'UNAUTHORIZED' });
    return;
  }

  const pool = getPool();
  if (!pool) {
    sendDatabaseUnavailable(res);
    return;
  }

  try {
    const result = await pool.query(
      `SELECT l.license_id, l.key_hash, l.customer_name, l.expires_at, l.features, l.max_installations, l.created_at, l.revoked_at,
              COUNT(i.installation_id)::int AS current_installations
         FROM license_issued_keys l
         LEFT JOIN license_service_installations i
           ON i.license_id = l.license_id AND i.deactivated_at IS NULL
        GROUP BY l.license_id
        ORDER BY l.created_at DESC
        LIMIT 100`,
      []
    );
    res.json(result.rows);
  } catch (error) {
    console.error('[License service] Failed to list keys:', error);
    res.status(500).json({ detail: 'Impossible de lister les clés.', code: 'LIST_FAILED' });
  }
});

router.get('/:licenseId/status', async (req: Request, res: Response) => {
  const licenseId = Array.isArray(req.params.licenseId)
    ? req.params.licenseId[0]
    : req.params.licenseId;
  if (!licenseId) {
    res.status(400).json({ detail: 'Identifiant de licence invalide.', code: 'INVALID_LICENSE_ID' });
    return;
  }
  const pool = getPool();
  if (!pool) {
    res.status(503).json({ detail: 'Service de licences indisponible.', code: 'DATABASE_UNAVAILABLE' });
    return;
  }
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
    if (!license) {
      res.status(404).json({ detail: 'Licence introuvable.', code: 'NOT_FOUND' });
      return;
    }
    if (license.revoked_at) {
      res.status(410).json({ detail: 'Licence révoquée.', code: 'REVOKED' });
      return;
    }
    const expiresAt = Number(license.expires_at);
    const body: LicenseStatusResponse = {
      licenseId,
      status: expiresAt <= Math.floor(Date.now() / 1000) ? 'expired' : 'active',
      expiresAt,
      features: license.features,
      maxInstallations: Number(license.max_installations),
      currentInstallations: Number(license.current_installations),
      gracePeriodDays: Math.max(0, Math.min(365, Number(process.env.LICENSE_GRACE_DAYS || 14))),
    };
    res.json(body);
  } catch (error) {
    console.error('[License service] Status check failed:', error);
    res.status(500).json({ detail: 'Impossible de lire le statut de la licence.', code: 'STATUS_FAILED' });
  }
});

router.post('/deactivate', async (req: Request, res: Response) => {
  const token = (req.header('authorization') || '').match(/^Bearer\s+(.+)$/i)?.[1] || '';
  const publicKey = getPublicKey();
  const payload = token && publicKey ? verifyLicenseSignature(token, publicKey) : null;
  const { licenseId, installationId } = req.body || {};
  if (
    !payload ||
    payload.sub !== licenseId ||
    payload.inst !== installationId ||
    typeof licenseId !== 'string' ||
    typeof installationId !== 'string'
  ) {
    res.status(401).json({ success: false, error: 'Jeton de licence invalide.', code: 'INVALID_TOKEN' });
    return;
  }

  const pool = getPool();
  if (!pool) {
    res.status(503).json({ success: false, error: 'Service de licences indisponible.', code: 'DATABASE_UNAVAILABLE' });
    return;
  }
  try {
    const result = await pool.query(
      `UPDATE license_service_installations SET deactivated_at = now()
        WHERE license_id = $1 AND installation_id = $2 AND deactivated_at IS NULL`,
      [licenseId, installationId]
    );
    if (!result.rowCount) {
      res.status(404).json({ success: false, error: 'Installation introuvable.', code: 'INSTALLATION_NOT_FOUND' });
      return;
    }
    res.json({ success: true });
  } catch (error) {
    console.error('[License service] Deactivation failed:', error);
    res.status(500).json({ success: false, error: 'Impossible de désactiver cette installation.', code: 'DEACTIVATION_FAILED' });
  }
});

// Export functions for local activation (used by licenseServiceClient.ts)
export { hashActivationKey, signLicense, getPrivateKey, hasMatchingSigningKeys, DEFAULT_FEATURES };

export const licenseServiceRouter = router;
