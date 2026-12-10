import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import {
  ACCESS_TOKEN_EXPIRE_MINUTES,
  SECRET_KEY,
  TOTP_ISSUER,
  TOTP_WINDOW,
  TOTP_BACKUP_CODES_COUNT,
  TOTP_SECRET_KEY,
} from './config.ts';

export function hashPassword(password: string): string {
  return bcrypt.hashSync(password, 10);
}

const DUMMY_HASH = bcrypt.hashSync('dummy-password', 10);

export function verifyPassword(
  password: string,
  passwordHash?: string | null
): boolean {
  if (!passwordHash) {
    try {
      bcrypt.compareSync(password, DUMMY_HASH);
    } catch {
      // ignore
    }
    return false;
  }
  try {
    return bcrypt.compareSync(password, passwordHash);
  } catch {
    return false;
  }
}

export function empreinteMotDePasse(passwordHash?: string | null): string {
  return crypto
    .createHash('sha256')
    .update(passwordHash || '')
    .digest('hex')
    .slice(0, 16);
}

export function nouveauSelSession(): string {
  return crypto.randomBytes(16).toString('hex');
}

export interface ClientTokenPayload {
  sub: string;
  code: string;
  type: 'client_portal';
  pw: string;
  jti?: string;
  exp?: number;
}

export interface VendeurTokenPayload {
  sub: string;
  code: string;
  type: 'vendeur_portal';
  sv: string;
  jti?: string;
  exp?: number;
}

export interface AdminTokenPayload {
  sub: string;
  username: string;
  type: 'admin_user';
  pw: string;
  jti?: string;
  exp?: number;
}

// Liste noire des jetons révoqués (déconnexion explicite).
// Les lectures restent synchrones (cache mémoire) ; chaque écriture est répliquée
// vers PostgreSQL (écriture différée) via les hooks ci-dessous, et rechargée au démarrage.
const revokedTokens = new Map<string, number>();

export interface SecurityPersistence {
  onRevoke(digest: string, expMs: number): void;
  onAttempt(cle: string, tsMs: number): void;
  onClear(cle: string): void;
}

let persistence: SecurityPersistence | null = null;

export function setSecurityPersistence(p: SecurityPersistence | null): void {
  persistence = p;
}

/** Recharge l'état persistant (jetons révoqués non expirés, tentatives dans la fenêtre). */
export function chargerEtatSecurite(
  revoques: Array<{ digest: string; expMs: number }>,
  tentatives: Array<{ cle: string; tsMs: number }>
): void {
  const now = Date.now();
  for (const r of revoques) {
    if (r.expMs > now) revokedTokens.set(r.digest, r.expMs);
  }
  const cutoff = now - FENETRE_MS;
  for (const t of tentatives) {
    if (t.tsMs <= cutoff) continue;
    const list = attempts.get(t.cle) || [];
    list.push(t.tsMs);
    attempts.set(t.cle, list);
  }
}

function tokenDigest(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function purgeRevokedTokens(): void {
  const now = Date.now();
  for (const [digest, expMs] of revokedTokens.entries()) {
    if (expMs <= now) revokedTokens.delete(digest);
  }
}

export function revoquerToken(token: string): void {
  if (!token) return;
  purgeRevokedTokens();
  let expMs = Date.now() + ACCESS_TOKEN_EXPIRE_MINUTES * 60 * 1000;
  try {
    const decoded = jwt.decode(token) as { exp?: number } | null;
    if (decoded && typeof decoded.exp === 'number') {
      expMs = decoded.exp * 1000;
    }
  } catch {
    // fallback expiry window
  }
  const digest = tokenDigest(token);
  revokedTokens.set(digest, expMs);
  persistence?.onRevoke(digest, expMs);
}

export function estTokenRevoque(token: string): boolean {
  if (!token) return true;
  const digest = tokenDigest(token);
  const expMs = revokedTokens.get(digest);
  if (expMs === undefined) return false;
  if (expMs <= Date.now()) {
    revokedTokens.delete(digest);
    return false;
  }
  return true;
}

export function createAccessToken(
  clientId: number,
  codeClient: string,
  empreinteMdp = ''
): string {
  return jwt.sign(
    {
      sub: String(clientId),
      code: codeClient,
      type: 'client_portal',
      pw: empreinteMdp,
      jti: crypto.randomUUID(),
    },
    SECRET_KEY,
    { expiresIn: ACCESS_TOKEN_EXPIRE_MINUTES * 60 }
  );
}

export function decodeAccessToken(token: string): ClientTokenPayload | null {
  try {
    if (estTokenRevoque(token)) return null;
    const payload = jwt.verify(token, SECRET_KEY) as ClientTokenPayload;
    return payload.type === 'client_portal' ? payload : null;
  } catch {
    return null;
  }
}

export function createVendeurToken(
  vendeurId: number,
  codeVendeur: string,
  sessionSalt: string
): string {
  return jwt.sign(
    {
      sub: String(vendeurId),
      code: codeVendeur,
      type: 'vendeur_portal',
      sv: sessionSalt,
      jti: crypto.randomUUID(),
    },
    SECRET_KEY,
    { expiresIn: ACCESS_TOKEN_EXPIRE_MINUTES * 60 }
  );
}

export function decodeVendeurToken(token: string): VendeurTokenPayload | null {
  try {
    if (estTokenRevoque(token)) return null;
    const payload = jwt.verify(token, SECRET_KEY) as VendeurTokenPayload;
    return payload.type === 'vendeur_portal' ? payload : null;
  } catch {
    return null;
  }
}

export function createAdminToken(
  userId: number,
  username: string,
  empreinteMdp: string
): string {
  return jwt.sign(
    {
      sub: String(userId),
      username,
      type: 'admin_user',
      pw: empreinteMdp,
      jti: crypto.randomUUID(),
    },
    SECRET_KEY,
    { expiresIn: ACCESS_TOKEN_EXPIRE_MINUTES * 60 }
  );
}

export function decodeAdminToken(token: string): AdminTokenPayload | null {
  try {
    if (estTokenRevoque(token)) return null;
    const payload = jwt.verify(token, SECRET_KEY) as AdminTokenPayload;
    return payload.type === 'admin_user' ? payload : null;
  } catch {
    return null;
  }
}

// Limiteur de tentatives : cache mémoire + réplication PostgreSQL (portage api/rate_limit.py)
const MAX_ESSAIS = 8;
export const MAX_ESSAIS_IP = 30;
const FENETRE_MS = 15 * 60 * 1000;
const attempts = new Map<string, number[]>();

function purge(cle: string): number[] {
  const cutoff = Date.now() - FENETRE_MS;
  const recent = (attempts.get(cle) || []).filter((t) => t > cutoff);
  if (recent.length > 0) attempts.set(cle, recent);
  else attempts.delete(cle);
  return recent;
}

export function verifierTentatives(cle: string, limite = MAX_ESSAIS): boolean {
  return purge(cle).length < limite;
}

export function enregistrerEchec(cle: string): void {
  const recent = purge(cle);
  const now = Date.now();
  recent.push(now);
  attempts.set(cle, recent);
  persistence?.onAttempt(cle, now);
}

export function effacerEchecs(cle: string): void {
  attempts.delete(cle);
  persistence?.onClear(cle);
}

// ========================================================================
// 2FA TOTP (RFC 6238) — Implémentation pure node:crypto (sans dépendance externe)
// ========================================================================

const TOTP_STEP_SECONDS = 30;
const TOTP_DIGITS = 6;
const TOTP_ALGO = 'sha1';

/**
 * Génère un secret TOTP aléatoire (base32, 20 octets = 160 bits, RFC 6238 §4).
 */
export function generateTotpSecret(): string {
  const bytes = crypto.randomBytes(20);
  return base32Encode(bytes);
}

/**
 * Encode en Base32 (RFC 4648, sans padding) — pour secrets TOTP et URIs otpauth.
 */
function base32Encode(buf: Buffer): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += alphabet[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += alphabet[(value << (5 - bits)) & 31];
  }
  return out;
}

/**
 * Décode Base32 (sans padding) vers Buffer.
 */
function base32Decode(str: string): Buffer {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const lookup: Record<string, number> = {};
  for (let i = 0; i < alphabet.length; i++) lookup[alphabet[i]] = i;

  const clean = str.replace(/[^A-Z2-7]/gi, '').toUpperCase();
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const v = lookup[ch];
    if (v === undefined) continue;
    value = (value << 5) | v;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/**
 * Calcule le code TOTP pour un secret (base32) et un time-step donné.
 */
function computeTotpCode(secretBase32: string, timeStep: number): string {
  const key = base32Decode(secretBase32);
  const msg = Buffer.alloc(8);
  msg.writeUInt32BE(0, 0);
  msg.writeUInt32BE(timeStep, 4);
  const hmac = crypto.createHmac(TOTP_ALGO, key).update(msg).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code = ((hmac[offset] & 0x7f) << 24 |
    (hmac[offset + 1] & 0xff) << 16 |
    (hmac[offset + 2] & 0xff) << 8 |
    (hmac[offset + 3] & 0xff)) % 10 ** TOTP_DIGITS;
  return String(code).padStart(TOTP_DIGITS, '0');
}

/**
 * Time-step courant (secondes depuis epoch / 30).
 */
function currentTimeStep(): number {
  return Math.floor(Date.now() / 1000 / TOTP_STEP_SECONDS);
}

/**
 * Vérifie un code TOTP avec fenêtre de tolérance ±window.
 * Retourne { valid: boolean, timeStep?: number } (timeStep pour anti-replay).
 */
export function verifyTotpCode(secretBase32: string, code: string, window = TOTP_WINDOW): { valid: boolean; timeStep?: number } {
  const nowStep = currentTimeStep();
  const normalizedCode = String(code).trim().replace(/\s+/g, '');
  if (!/^\d{6}$/.test(normalizedCode)) return { valid: false };
  for (let delta = -window; delta <= window; delta++) {
    const step = nowStep + delta;
    const expected = computeTotpCode(secretBase32, step);
    if (expected === normalizedCode) {
      return { valid: true, timeStep: step };
    }
  }
  return { valid: false };
}

/**
 * Génère l'URI otpauth:// pour QR code (compatible Google Authenticator, Authy, Bitwarden, etc.).
 */
export function buildTotpUri(secretBase32: string, accountName: string, issuer = TOTP_ISSUER): string {
  const encodedIssuer = encodeURIComponent(issuer);
  const encodedAccount = encodeURIComponent(`${issuer}:${accountName}`);
  return `otpauth://totp/${encodedAccount}?secret=${secretBase32}&issuer=${encodedIssuer}&algorithm=SHA1&digits=6&period=30`;
}

/**
 * Génère des codes de secours alphanumériques (8 chars, usage unique).
 */
export function generateBackupCodes(count = TOTP_BACKUP_CODES_COUNT): string[] {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sans I, O, 0, 1 pour éviter confusion
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    // 8 caractères * log2(32) ≈ 40 bits, mais pour avoir 8 chars uniques, 10 octets = 80 bits
    const bytes = crypto.randomBytes(10);
    let code = '';
    for (const b of bytes) {
      if (code.length >= 8) break;
      code += alphabet[b % alphabet.length];
    }
    codes.push(code);
  }
  return codes;
}

/**
 * Hash un code de secours avec bcrypt (usage unique, stocké hashé).
 */
export async function hashBackupCode(code: string): Promise<string> {
  return bcrypt.hash(code, 10);
}

/**
 * Vérifie un code de secours contre une liste de hashs bcrypt.
 * Retourne { valid: boolean, index?: number } (index pour marquer comme utilisé).
 */
export async function verifyBackupCode(code: string, hashedCodes: string[]): Promise<{ valid: boolean; index?: number }> {
  const normalized = String(code).trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!normalized) return { valid: false };
  for (let i = 0; i < hashedCodes.length; i++) {
    try {
      if (await bcrypt.compare(normalized, hashedCodes[i])) {
        return { valid: true, index: i };
      }
    } catch {
      // hash invalide, ignorer
    }
  }
  return { valid: false };
}

/**
 * Chiffre un secret TOTP (base32) avec AES-256-GCM.
 * Clé dérivée de TOTP_SECRET_KEY via PBKDF2 (100k itérations).
 * Retourne base64: salt(16) + iv(12) + ciphertext + tag(16).
 */
export function encryptTotpSecret(secretBase32: string): string {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = crypto.pbkdf2Sync(TOTP_SECRET_KEY, salt, 100_000, 32, 'sha256');
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(secretBase32, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([salt, iv, ciphertext, tag]).toString('base64');
}

/**
 * Déchiffre un secret TOTP chiffré par encryptTotpSecret.
 * Retourne le secret base32 ou null si échec.
 */
export function decryptTotpSecret(encryptedBase64: string): string | null {
  try {
    const buf = Buffer.from(encryptedBase64, 'base64');
    if (buf.length < 16 + 12 + 16 + 1) return null; // salt + iv + min ciphertext + tag
    const salt = buf.subarray(0, 16);
    const iv = buf.subarray(16, 28);
    const tag = buf.subarray(buf.length - 16);
    const ciphertext = buf.subarray(28, buf.length - 16);
    const key = crypto.pbkdf2Sync(TOTP_SECRET_KEY, salt, 100_000, 32, 'sha256');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return plaintext.toString('utf8');
  } catch {
    return null;
  }
}

/**
 * Payload pour token "2fa_pending" (challenge court après login réussi, avant 2FA).
 * Ne doit JAMAIS être accepté comme token d'accès normal (purpose distinct).
 */
export interface TwoFAPendingPayload {
  sub: string;           // user ID
  username: string;      // username
  purpose: '2fa_pending';// discriminateur critique
  jti: string;           // unique ID pour révocation
  exp: number;           // expiration courte (5 min)
}

/**
 * Crée un token 2FA pending (5 min TTL).
 */
export function create2FAPendingToken(userId: number, username: string): string {
  return jwt.sign(
    {
      sub: String(userId),
      username,
      purpose: '2fa_pending',
      jti: crypto.randomUUID(),
    },
    SECRET_KEY,
    { expiresIn: '5m' }
  );
}

/**
 * Vérifie et décode un token 2FA pending.
 * Retourne le payload ou null si invalide/expiré/purpose incorrect.
 */
export function verify2FAPendingToken(token: string): TwoFAPendingPayload | null {
  try {
    const payload = jwt.verify(token, SECRET_KEY) as TwoFAPendingPayload;
    if (payload.purpose !== '2fa_pending') return null;
    return payload;
  } catch {
    return null;
  }
}

/**
 * Rate limiting spécifique 2FA : plus strict que login normal.
 * Clé: `2fa:user:{userId}` ou `2fa:ip:{ip}`.
 */
const MAX_2FA_ATTEMPTS_USER = 5;
const MAX_2FA_ATTEMPTS_IP = 20;
const WINDOW_2FA_MS = 15 * 60 * 1000; // 15 min

export function verifierTentatives2FA(cle: string, limite = MAX_2FA_ATTEMPTS_USER): boolean {
  return verifierTentatives(cle, limite);
}

export function enregistrerEchec2FA(cle: string): void {
  enregistrerEchec(cle);
}

export function effacerEchecs2FA(cle: string): void {
  effacerEchecs(cle);
}
