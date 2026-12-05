import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import {
  ACCESS_TOKEN_EXPIRE_MINUTES,
  SECRET_KEY,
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
