import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { ACCESS_TOKEN_EXPIRE_MINUTES, CORS_ORIGINS } from '../config.ts';
import {
  createAccessToken,
  createVendeurToken,
  createAdminToken,
  decodeAccessToken,
  decodeVendeurToken,
  decodeAdminToken,
  effacerEchecs,
  empreinteMotDePasse,
  enregistrerEchec,
  hashPassword,
  nouveauSelSession,
  MAX_ESSAIS_IP,
  revoquerToken,
  verifierTentatives,
  verifyPassword,
  // 2FA
  create2FAPendingToken,
  verify2FAPendingToken,
  decryptTotpSecret,
  encryptTotpSecret,
  verifyTotpCode,
  verifyBackupCode,
  hashBackupCode,
  buildTotpUri,
  generateTotpSecret,
  generateBackupCodes,
  verifierTentatives2FA,
  enregistrerEchec2FA,
  effacerEchecs2FA,
} from '../security.ts';
import { ROLES } from '../rbac.ts';
import {
  ajouterAudit,
  controlerLignesCommande,
  enregistrerMouvementStock,
  prochainNumero,
  resoudrePrix,
  verifierPlafondCredit,
} from '../pricing.ts';
import {
  getDepotNom,
  getDepotPrincipalId,
  premiereRuptureStock,
  reservationCommandeExpiree,
  ruptureStockCamion,
  stockDisponible,
  decrementerStockCamion,
} from '../stock.ts';
import {
  determinerPrixLigne,
  refusDePrix,
  tracerControlesPrix,
} from '../prixLigne.ts';
import { calculerDroitTimbrePaiement } from '../droitTimbre.ts';
import type {
  BonChargement,
  BonVente,
  Client,
  LigneVente,
  ProspectClient,
  RetourVendeur,
  TourneePointage,
  Utilisateur,
  Vendeur,
  VersementClient,
  VersementVendeur,
} from '../store.ts';
import { store } from '../store.ts';

export const portalRouter = express.Router();

interface AuthedRequest extends Request {
  client?: Client;
  vendeur?: Vendeur;
  adminUser?: Utilisateur;
  authType?: 'client' | 'vendeur';
}

export const ADMIN_COOKIE_NAME = 'gs_admin_token';
export const CLIENT_COOKIE_NAME = 'gs_client_token';
export const VENDEUR_COOKIE_NAME = 'gs_vendeur_token';
const MUTATION_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function parseCookies(req: Request): Record<string, string> {
  const raw = req.headers.cookie;
  if (!raw) return {};
  const out: Record<string, string> = {};
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const xfProto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  return xfProto === 'https';
}

function buildSessionCookie(
  req: Request,
  name: string,
  value: string,
  maxAgeSec: number
): string {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    `Max-Age=${maxAgeSec}`,
    'HttpOnly',
  ];
  if (maxAgeSec <= 0) {
    parts.push('Expires=Thu, 01 Jan 1970 00:00:00 GMT');
  }
  if (isHttpsRequest(req)) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  return parts.join('; ');
}

function setSessionCookie(
  req: Request,
  res: Response,
  name: string,
  token: string
): void {
  const maxAgeSec = Math.max(60, ACCESS_TOKEN_EXPIRE_MINUTES * 60);
  res.append('Set-Cookie', buildSessionCookie(req, name, token, maxAgeSec));
}

function clearSessionCookie(req: Request, res: Response, name: string): void {
  res.append('Set-Cookie', buildSessionCookie(req, name, '', 0));
}

function getBearer(req: Request): string | null {
  const h = req.headers.authorization || '';
  if (h.toLowerCase().startsWith('bearer ')) return h.slice(7).trim();
  return null;
}

function extractAuthToken(
  req: Request,
  cookieName: string
): { token: string | null; viaCookie: boolean } {
  const bearer = getBearer(req);
  if (bearer) return { token: bearer, viaCookie: false };
  const cookies = parseCookies(req);
  const cVal = cookies[cookieName];
  if (cVal) return { token: cVal, viaCookie: true };
  return { token: null, viaCookie: false };
}

function hasValidCookieCsrf(req: Request): boolean {
  if (!MUTATION_METHODS.has(req.method.toUpperCase())) return true;
  const reqHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  const origin = String(req.headers.origin || '').trim();
  const referer = String(req.headers.referer || '').trim();
  let origineValide = false;
  const verifierOrigine = (o: string): boolean => {
    if (!o) return false;
    try {
      const parsed = new URL(o);
      if (reqHost && parsed.host.toLowerCase() === reqHost) return true;
      return CORS_ORIGINS.includes(o);
    } catch {
      return false;
    }
  };
  if (verifierOrigine(origin) || verifierOrigine(referer)) {
    origineValide = true;
  }
  return origineValide;
}

function getClientIp(req: Request): string {
  return req.ip || req.socket.remoteAddress || 'inconnue';
}

function requireClient(
  req: AuthedRequest,
  res: Response,
  next: NextFunction
): void {
  const { token, viaCookie } = extractAuthToken(req, CLIENT_COOKIE_NAME);
  if (viaCookie && !hasValidCookieCsrf(req)) {
    res.status(403).json({ detail: 'Requête CSRF non autorisée.' });
    return;
  }
  const payload = token ? decodeAccessToken(token) : null;
  if (!payload) {
    res
      .status(401)
      .json({ detail: 'Session invalide ou expirée, veuillez vous reconnecter.' });
    return;
  }
  const client = store.clients.find((c) => c.id === Number(payload.sub));
  if (!client || payload.pw !== empreinteMotDePasse(client.password_hash)) {
    res
      .status(401)
      .json({ detail: 'Session invalide ou expirée, veuillez vous reconnecter.' });
    return;
  }
  if (!client.portail_actif) {
    res.status(403).json({
      detail:
        'Accès au portail désactivé pour ce compte. Contactez votre fournisseur.',
    });
    return;
  }
  req.client = client;
  req.authType = 'client';
  next();
}

function requireVendeur(
  req: AuthedRequest,
  res: Response,
  next: NextFunction
): void {
  const { token, viaCookie } = extractAuthToken(req, VENDEUR_COOKIE_NAME);
  if (viaCookie && !hasValidCookieCsrf(req)) {
    res.status(403).json({ detail: 'Requête CSRF non autorisée.' });
    return;
  }
  const payload = token ? decodeVendeurToken(token) : null;
  if (!payload) {
    res.status(401).json({ detail: 'Session vendeur invalide ou expirée, veuillez vous reconnecter.' });
    return;
  }
  const vendeur = store.vendeurs.find((item) => item.id === Number(payload.sub));
  if (
    !vendeur ||
    vendeur.actif !== 1 ||
    !vendeur.session_salt ||
    payload.sv !== vendeur.session_salt
  ) {
    res.status(401).json({ detail: 'Session vendeur invalide ou expirée, veuillez vous reconnecter.' });
    return;
  }
  req.vendeur = vendeur;
  req.authType = 'vendeur';
  next();
}

function chargerAdmin(
  req: AuthedRequest,
  res: Response,
  next: NextFunction,
  autoriserMdpAChanger: boolean
): void {
  const { token, viaCookie } = extractAuthToken(req, ADMIN_COOKIE_NAME);
  if (viaCookie && !hasValidCookieCsrf(req)) {
    res.status(403).json({ detail: 'Requête CSRF non autorisée.' });
    return;
  }
  const payload = token ? decodeAdminToken(token) : null;
  if (!payload) {
    res.status(401).json({
      detail: 'Session administrateur invalide ou expirée, veuillez vous reconnecter.',
    });
    return;
  }
  const user = store.utilisateurs.find((u) => u.id === Number(payload.sub));
  if (
    !user ||
    !user.actif ||
    payload.pw !== empreinteMotDePasse(user.password_hash)
  ) {
    res.status(401).json({
      detail: 'Session administrateur invalide ou expirée, veuillez vous reconnecter.',
    });
    return;
  }
  if (user.doit_changer_mdp && !autoriserMdpAChanger) {
    res.status(403).json({
      detail: 'Changement de mot de passe obligatoire.',
      code: 'MDP_A_CHANGER',
    });
    return;
  }
  req.adminUser = user;
  next();
}

export function requireAdminUser(req: AuthedRequest, res: Response, next: NextFunction): void {
  chargerAdmin(req, res, next, false);
}

export function requireAdminUserMdpAChanger(req: AuthedRequest, res: Response, next: NextFunction): void {
  chargerAdmin(req, res, next, true);
}

// ── Health ──
portalRouter.get('/health', (_req, res) => {
  res.json({ status: 'ok' });
});

// ── Auth ──
portalRouter.post('/auth/login', (req, res) => {
  const { code_client, password } = req.body || {};
  const ip = getClientIp(req);
  const cleIp = `client-ip:${ip}`;
  const cleId = `client:${ip}:${code_client || ''}`;
  if (!verifierTentatives(cleIp, MAX_ESSAIS_IP) || !verifierTentatives(cleId)) {
    res.status(429).json({ detail: 'Trop de tentatives. Réessayez plus tard.' });
    return;
  }

  const client = store.clients.find(
    (c) => c.code.toUpperCase() === String(code_client || '').trim().toUpperCase()
  );
  if (!client || !verifyPassword(String(password || ''), client.password_hash)) {
    enregistrerEchec(cleId);
    enregistrerEchec(cleIp);
    res
      .status(401)
      .json({ detail: 'Code client ou mot de passe incorrect.' });
    return;
  }
  if (!client.portail_actif) {
    res.status(403).json({
      detail:
        'Accès au portail désactivé pour ce compte. Contactez votre fournisseur.',
    });
    return;
  }
  effacerEchecs(cleId);
  const token = createAccessToken(
    client.id,
    client.code,
    empreinteMotDePasse(client.password_hash)
  );
  setSessionCookie(req, res, CLIENT_COOKIE_NAME, token);
  res.json({ access_token: token, token_type: 'bearer', code_client: client.code });
});

portalRouter.post('/auth/login-vendeur', (req, res) => {
  const codeVendeur = String(req.body?.code_vendeur || '').trim().toUpperCase();
  const password = String(req.body?.password || '');
  const ip = getClientIp(req);
  const cleIp = `vendeur-ip:${ip}`;
  const cleId = `vendeur:${ip}:${codeVendeur}`;
  if (!verifierTentatives(cleIp, MAX_ESSAIS_IP) || !verifierTentatives(cleId)) {
    res.status(429).json({ detail: 'Trop de tentatives. Réessayez plus tard.' });
    return;
  }

  const vendeur = store.vendeurs.find(
    (item) => item.code.toUpperCase() === codeVendeur
  );
  if (
    vendeur?.password_hash &&
    verifyPassword('vendeur123', vendeur.password_hash)
  ) {
    res.status(403).json({
      detail: 'Le mot de passe initial doit être remplacé par le bureau avant la première connexion.',
    });
    return;
  }
  if (!vendeur || !verifyPassword(password, vendeur.password_hash)) {
    enregistrerEchec(cleId);
    enregistrerEchec(cleIp);
    res.status(401).json({ detail: 'Code vendeur ou mot de passe incorrect.' });
    return;
  }
  if (vendeur.actif !== 1) {
    res.status(403).json({ detail: 'Accès désactivé. Contactez le bureau.' });
    return;
  }
  if (!vendeur.session_salt) vendeur.session_salt = nouveauSelSession();
  effacerEchecs(cleId);
  const token = createVendeurToken(
    vendeur.id,
    vendeur.code,
    vendeur.session_salt
  );
  setSessionCookie(req, res, VENDEUR_COOKIE_NAME, token);
  res.json({
    access_token: token,
    token_type: 'bearer',
    code_vendeur: vendeur.code,
    nom: vendeur.nom,
  });
});

portalRouter.post('/auth/login-admin', (req, res) => {
  const username = String(req.body?.username || '').trim();
  const password = String(req.body?.password || '');
  const expectedRole = String(req.body?.expected_role || '').trim();
  const ip = getClientIp(req);
  const cleIp = `admin-ip:${ip}`;
  const cleId = `admin:${ip}:${username}`;
  if (!verifierTentatives(cleIp, MAX_ESSAIS_IP) || !verifierTentatives(cleId)) {
    res.status(429).json({ detail: 'Trop de tentatives. Réessayez plus tard.' });
    return;
  }

  const user = store.utilisateurs.find((u) => u.username === username);
  if (!user || !user.actif || !verifyPassword(password, user.password_hash)) {
    enregistrerEchec(cleId);
    enregistrerEchec(cleIp);
    ajouterAudit({
      action: 'CONNEXION_ECHEC',
      utilisateur: username || 'inconnu',
      details: 'Identifiant ou mot de passe incorrect',
      reussite: false,
    });
    res.status(401).json({ detail: 'Identifiant ou mot de passe incorrect.' });
    return;
  }
  if (expectedRole && user.role !== expectedRole) {
    ajouterAudit({
      action: 'CONNEXION_REFUSEE_ROLE',
      utilisateur: user.nom_complet,
      cible_type: 'utilisateur',
      cible_id: user.id,
      details: `Rôle sélectionné (${expectedRole}) différent du rôle du compte (${user.role})`,
      reussite: false,
    });
    res.status(403).json({
      detail: `Ce compte est enregistré avec le rôle « ${ROLES[user.role] || user.role} ». Sélectionnez le rôle correspondant.`,
    });
    return;
  }
  effacerEchecs(cleId);
  user.derniere_connexion = new Date()
    .toISOString()
    .replace('T', ' ')
    .slice(0, 19);
  ajouterAudit({
    action: 'CONNEXION',
    utilisateur: user.nom_complet,
    cible_type: 'utilisateur',
    cible_id: user.id,
    details: 'Connexion web/API (étape 1/2)',
  });

  // Si 2FA activée : ne pas délivrer le token complet, retourner un challenge 2fa_pending
  if (user.totp_enabled === 1) {
    const challenge = create2FAPendingToken(user.id, user.username);
    res.json({
      require_2fa: true,
      challenge,
      username: user.username,
      message: '2FA requise : fournissez un code TOTP ou un code de secours.',
    });
    return;
  }

  // Pas de 2FA : délivrer le token complet
  const token = createAdminToken(
    user.id,
    user.username,
    empreinteMotDePasse(user.password_hash)
  );
  setSessionCookie(req, res, ADMIN_COOKIE_NAME, token);
  res.json({
    access_token: token,
    token_type: 'bearer',
    username: user.username,
    nom_complet: user.nom_complet,
    role: user.role,
    doit_changer_mdp: !!user.doit_changer_mdp,
  });
});

portalRouter.post(
  '/auth/changer-mot-de-passe',
  requireAdminUserMdpAChanger,
  (req: AuthedRequest, res) => {
    const user = req.adminUser!;
    const cle = `chgmdp:${user.id}`;
    if (!verifierTentatives(cle)) {
      res.status(429).json({ detail: 'Trop de tentatives. Réessayez plus tard.' });
      return;
    }
    const ancien = String(req.body?.ancien_mot_de_passe || '');
    const nouveau = String(req.body?.nouveau_mot_de_passe || '');

    if (!verifyPassword(ancien, user.password_hash)) {
      enregistrerEchec(cle);
      res.status(401).json({ detail: 'Mot de passe actuel incorrect.' });
      return;
    }
    if (nouveau.length < 12) {
      res.status(400).json({ detail: 'Le nouveau mot de passe doit contenir au moins 12 caractères.' });
      return;
    }
    if (nouveau === ancien || nouveau.toLowerCase().includes(user.username.toLowerCase())) {
      res.status(400).json({ detail: 'Mot de passe trop prévisible : choisissez-en un différent.' });
      return;
    }

    user.password_hash = hashPassword(nouveau);
    user.doit_changer_mdp = 0;
    effacerEchecs(cle);
    ajouterAudit({
      action: 'CHANGEMENT_MDP',
      utilisateur: user.nom_complet,
      cible_type: 'utilisateur',
      cible_id: user.id,
      details: 'Changement de mot de passe par l\'utilisateur',
    });
    // Nouveau token : l'ancien est invalidé par le nouveau hash
    const token = createAdminToken(user.id, user.username, empreinteMotDePasse(user.password_hash));
    setSessionCookie(req, res, ADMIN_COOKIE_NAME, token);
    res.json({
      access_token: token,
      token_type: 'bearer',
      username: user.username,
      nom_complet: user.nom_complet,
      role: user.role,
    });
  }
);

// ========================================================================
// 2FA TOTP Routes
// ========================================================================

// Middleware pour valider le challenge 2fa_pending
function require2FAPending(
  req: AuthedRequest,
  res: Response,
  next: NextFunction
): void {
  const challenge = String(req.headers['x-2fa-challenge'] || req.body?.challenge || '');
  if (!challenge) {
    res.status(400).json({ detail: 'Challenge 2FA manquant (header X-2FA-Challenge ou body.challenge).' });
    return;
  }
  const payload = verify2FAPendingToken(challenge);
  if (!payload) {
    res.status(401).json({ detail: 'Challenge 2FA invalide ou expiré (5 min).' });
    return;
  }
  const user = store.utilisateurs.find((u) => u.id === Number(payload.sub));
  if (!user || !user.actif || user.username !== payload.username) {
    res.status(401).json({ detail: 'Utilisateur du challenge introuvable.' });
    return;
  }
  if (user.totp_enabled !== 1) {
    res.status(400).json({ detail: '2FA non activée pour cet utilisateur.' });
    return;
  }
  (req as any)._2faUser = user;
  (req as any)._2faChallenge = challenge;
  next();
}

// POST /auth/2fa/setup — Génère un nouveau secret TOTP + URI otpauth (protégé par auth admin)
portalRouter.post(
  '/auth/2fa/setup',
  requireAdminUser,
  (req: AuthedRequest, res) => {
    const user = req.adminUser!;
    if (user.totp_enabled === 1) {
      res.status(400).json({ detail: '2FA déjà activée. Désactivez-la d\'abord pour en générer une nouvelle.' });
      return;
    }
    const secret = generateTotpSecret();
    const uri = buildTotpUri(secret, user.username);
    // On ne stocke PAS encore le secret ; il sera stocké après vérification du premier code
    // On le renvoie au client (front) qui affiche le QR code
    res.json({
      secret,
      uri,
      message: 'Scannez ce QR code avec votre application d\'authentification (Google Authenticator, Authy, Bitwarden, etc.), puis appelez /auth/2fa/verify-setup avec le code à 6 chiffres.',
    });
  }
);

// POST /auth/2fa/verify-setup — Valide le premier code TOTP et active définitivement la 2FA
portalRouter.post(
  '/auth/2fa/verify-setup',
  requireAdminUser,
  async (req: AuthedRequest, res) => {
    const user = req.adminUser!;
    const code = String(req.body?.code || '').trim();
    if (!code) {
      res.status(400).json({ detail: 'Code TOTP à 6 chiffres requis.' });
      return;
    }
    // Le secret temporaire doit être fourni par le front (stocké côté client lors du setup)
    const tempSecret = String(req.body?.secret || '').trim();
    if (!tempSecret) {
      res.status(400).json({ detail: 'Secret temporaire manquant (retourné par /auth/2fa/setup).' });
      return;
    }
    const { valid, timeStep } = verifyTotpCode(tempSecret, code);
    if (!valid) {
      res.status(401).json({ detail: 'Code TOTP invalide ou expiré.' });
      return;
    }
    // Code valide : chiffrer le secret, générer codes de secours, activer 2FA
    const encryptedSecret = encryptTotpSecret(tempSecret);
    const backupCodesPlain = generateBackupCodes();
    const backupCodesHashed = await Promise.all(backupCodesPlain.map((c) => hashBackupCode(c)));
    user.totp_secret_enc = encryptedSecret;
    user.totp_enabled = 1;
    user.totp_backup_codes = JSON.stringify(backupCodesHashed);
    user.totp_last_used_step = timeStep ?? null;
    ajouterAudit({
      action: '2FA_ACTIVATION',
      utilisateur: user.nom_complet,
      cible_type: 'utilisateur',
      cible_id: user.id,
      details: 'Activation 2FA TOTP',
    });
    res.json({
      success: true,
      backup_codes: backupCodesPlain, // SEULE fois où les codes en clair sont retournés
      message: '2FA activée avec succès. Conservez vos codes de secours en lieu sûr (usage unique).',
    });
  }
);

// POST /auth/2fa/verify-login — Valide code TOTP ou code secours lors de la connexion (challenge 2fa_pending)
portalRouter.post(
  '/auth/2fa/verify-login',
  require2FAPending,
  async (req: AuthedRequest, res) => {
    const user = (req as any)._2faUser as Utilisateur;
    const challenge = (req as any)._2faChallenge as string;
    const code = String(req.body?.code || '').trim();
    const isBackup = Boolean(req.body?.backup_code);
    if (!code) {
      res.status(400).json({ detail: 'Code TOTP à 6 chiffres ou code de secours requis.' });
      return;
    }
    const cle = `2fa:user:${user.id}`;
    if (!verifierTentatives2FA(cle, 5)) {
      res.status(429).json({ detail: 'Trop de tentatives 2FA. Réessayez dans 15 minutes.' });
      return;
    }
    // 1. Essayer TOTP normal
    if (!isBackup && user.totp_secret_enc) {
      const secret = decryptTotpSecret(user.totp_secret_enc);
      if (secret) {
        const { valid, timeStep } = verifyTotpCode(secret, code);
        if (valid) {
          // Anti-replay : le time-step doit être strictement supérieur au dernier utilisé
          const lastStep = user.totp_last_used_step ?? null;
          if (lastStep !== null && timeStep !== undefined && timeStep <= lastStep) {
            res.status(401).json({ detail: 'Code déjà utilisé (anti-replay).' });
            return;
          }
          user.totp_last_used_step = timeStep ?? null;
          effacerEchecs2FA(cle);
          // Délivrer le token complet
          const token = createAdminToken(user.id, user.username, empreinteMotDePasse(user.password_hash));
          setSessionCookie(req, res, ADMIN_COOKIE_NAME, token);
          ajouterAudit({
            action: 'CONNEXION_2FA',
            utilisateur: user.nom_complet,
            cible_type: 'utilisateur',
            cible_id: user.id,
            details: 'Connexion 2FA TOTP validée',
          });
          res.json({
            access_token: token,
            token_type: 'bearer',
            username: user.username,
            nom_complet: user.nom_complet,
            role: user.role,
            doit_changer_mdp: !!user.doit_changer_mdp,
          });
          return;
        }
      }
    }
    // 2. Essayer code de secours
    if (user.totp_backup_codes) {
      try {
        const hashedCodes: string[] = JSON.parse(user.totp_backup_codes);
        const { valid, index } = await verifyBackupCode(code, hashedCodes);
        if (valid && index !== undefined) {
          // Marquer le code comme utilisé (retirer du tableau)
          hashedCodes.splice(index, 1);
          user.totp_backup_codes = JSON.stringify(hashedCodes);
          effacerEchecs2FA(cle);
          const token = createAdminToken(user.id, user.username, empreinteMotDePasse(user.password_hash));
          setSessionCookie(req, res, ADMIN_COOKIE_NAME, token);
          ajouterAudit({
            action: 'CONNEXION_2FA_BACKUP',
            utilisateur: user.nom_complet,
            cible_type: 'utilisateur',
            cible_id: user.id,
            details: 'Connexion 2FA via code de secours',
          });
          res.json({
            access_token: token,
            token_type: 'bearer',
            username: user.username,
            nom_complet: user.nom_complet,
            role: user.role,
            doit_changer_mdp: !!user.doit_changer_mdp,
            warning: 'Code de secours utilisé. Il ne peut plus être réutilisé. Pensez à régénérer vos codes si besoin.',
          });
          return;
        }
      } catch {
        // JSON invalide, ignorer
      }
    }
    // Échec
    enregistrerEchec2FA(cle);
    res.status(401).json({ detail: 'Code invalide ou expiré.' });
  }
);

// POST /auth/2fa/disable — Désactive la 2FA (exige mot de passe OU code TOTP valide)
portalRouter.post(
  '/auth/2fa/disable',
  requireAdminUser,
  async (req: AuthedRequest, res) => {
    const user = req.adminUser!;
    if (user.totp_enabled !== 1) {
      res.status(400).json({ detail: '2FA non activée.' });
      return;
    }
    const password = String(req.body?.password || '');
    const code = String(req.body?.code || '').trim();
    const isBackup = Boolean(req.body?.backup_code);
    let authorized = false;
    // Option 1 : mot de passe
    if (password && verifyPassword(password, user.password_hash)) {
      authorized = true;
    }
    // Option 2 : code TOTP (si pas de mot de passe fourni)
    if (!authorized && code && user.totp_secret_enc) {
      const secret = decryptTotpSecret(user.totp_secret_enc);
      if (secret) {
        const { valid } = verifyTotpCode(secret, code);
        if (valid) authorized = true;
      }
    }
    // Option 3 : code de secours
    if (!authorized && isBackup && code && user.totp_backup_codes) {
      try {
        const hashedCodes: string[] = JSON.parse(user.totp_backup_codes);
        const { valid, index } = await verifyBackupCode(code, hashedCodes);
        if (valid && index !== undefined) {
          hashedCodes.splice(index, 1);
          user.totp_backup_codes = JSON.stringify(hashedCodes);
          authorized = true;
        }
      } catch {
        // ignorer
      }
    }
    if (!authorized) {
      res.status(401).json({ detail: 'Mot de passe, code TOTP ou code de secours invalide.' });
      return;
    }
    // Désactiver
    user.totp_enabled = 0;
    user.totp_secret_enc = null;
    user.totp_backup_codes = null;
    user.totp_last_used_step = null;
    ajouterAudit({
      action: '2FA_DESACTIVATION',
      utilisateur: user.nom_complet,
      cible_type: 'utilisateur',
      cible_id: user.id,
      details: 'Désactivation 2FA TOTP',
    });
    // Nouveau token (hash password inchangé, mais 2FA désactivée)
    const token = createAdminToken(user.id, user.username, empreinteMotDePasse(user.password_hash));
    setSessionCookie(req, res, ADMIN_COOKIE_NAME, token);
    res.json({
      success: true,
      message: '2FA désactivée.',
    });
  }
);

portalRouter.get('/auth/session', (req, res) => {
  const mode = String(req.query.mode || 'client').toLowerCase();

  if (mode === 'bureau') {
    const { token } = extractAuthToken(req, ADMIN_COOKIE_NAME);
    const payload = token ? decodeAdminToken(token) : null;
    if (!payload) {
      res.json({ authenticated: false });
      return;
    }
    const user = store.utilisateurs.find((u) => u.id === Number(payload.sub));
    if (
      !user ||
      !user.actif ||
      payload.pw !== empreinteMotDePasse(user.password_hash)
    ) {
      clearSessionCookie(req, res, ADMIN_COOKIE_NAME);
      res.json({ authenticated: false });
      return;
    }
    res.json({
      authenticated: true,
      kind: 'admin',
      username: user.username,
      nom_complet: user.nom_complet,
      role: user.role,
      doit_changer_mdp: !!user.doit_changer_mdp,
    });
    return;
  }

  if (mode === 'vendeur') {
    const { token } = extractAuthToken(req, VENDEUR_COOKIE_NAME);
    const payload = token ? decodeVendeurToken(token) : null;
    if (!payload) {
      res.json({ authenticated: false });
      return;
    }
    const vendeur = store.vendeurs.find((item) => item.id === Number(payload.sub));
    if (
      !vendeur ||
      vendeur.actif !== 1 ||
      !vendeur.session_salt ||
      payload.sv !== vendeur.session_salt
    ) {
      clearSessionCookie(req, res, VENDEUR_COOKIE_NAME);
      res.json({ authenticated: false });
      return;
    }
    res.json({
      authenticated: true,
      kind: 'vendeur',
      id: vendeur.id,
      code_vendeur: vendeur.code,
      nom: vendeur.nom,
    });
    return;
  }

  const { token } = extractAuthToken(req, CLIENT_COOKIE_NAME);
  const payload = token ? decodeAccessToken(token) : null;
  if (!payload) {
    res.json({ authenticated: false });
    return;
  }
  const client = store.clients.find((c) => c.id === Number(payload.sub));
  if (
    !client ||
    !client.portail_actif ||
    payload.pw !== empreinteMotDePasse(client.password_hash)
  ) {
    clearSessionCookie(req, res, CLIENT_COOKIE_NAME);
    res.json({ authenticated: false });
    return;
  }
  res.json({
    authenticated: true,
    kind: 'client',
    code_client: client.code,
  });
});

portalRouter.post('/auth/logout', (req, res) => {
  const bearer = getBearer(req);
  const cookies = parseCookies(req);
  const mode = String(req.body?.mode || '').toLowerCase();
  const hasCookieAuth =
    !bearer &&
    Boolean(
      cookies[ADMIN_COOKIE_NAME] ||
        cookies[CLIENT_COOKIE_NAME] ||
        cookies[VENDEUR_COOKIE_NAME]
    );

  if (hasCookieAuth && !hasValidCookieCsrf(req)) {
    res.status(403).json({ detail: 'Requête CSRF non autorisée.' });
    return;
  }

  const tokensToRevoke: string[] = [];
  if (bearer) tokensToRevoke.push(bearer);
  if ((!mode || mode === 'bureau') && cookies[ADMIN_COOKIE_NAME]) {
    tokensToRevoke.push(cookies[ADMIN_COOKIE_NAME]);
  }
  if ((!mode || mode === 'client') && cookies[CLIENT_COOKIE_NAME]) {
    tokensToRevoke.push(cookies[CLIENT_COOKIE_NAME]);
  }
  if ((!mode || mode === 'vendeur') && cookies[VENDEUR_COOKIE_NAME]) {
    tokensToRevoke.push(cookies[VENDEUR_COOKIE_NAME]);
  }

  for (const tok of tokensToRevoke) {
    const adminPayload = decodeAdminToken(tok);
    revoquerToken(tok);
    if (adminPayload) {
      const user = store.utilisateurs.find(
        (u) => u.id === Number(adminPayload.sub)
      );
      if (user) {
        ajouterAudit({
          action: 'DECONNEXION',
          utilisateur: user.nom_complet,
          cible_type: 'utilisateur',
          cible_id: user.id,
          details: 'Déconnexion explicite (session et cookie révoqués)',
        });
      }
    }
  }

  if (!mode || mode === 'bureau') {
    clearSessionCookie(req, res, ADMIN_COOKIE_NAME);
  }
  if (!mode || mode === 'client') {
    clearSessionCookie(req, res, CLIENT_COOKIE_NAME);
  }
  if (!mode || mode === 'vendeur') {
    clearSessionCookie(req, res, VENDEUR_COOKIE_NAME);
  }
  res.json({ ok: true });
});

portalRouter.use('/vendeur', requireVendeur);

portalRouter.get('/vendeur/me', (req: AuthedRequest, res) => {
  const vendeur = req.vendeur!;
  const ventes = store.bons_vente.filter(
    (bon) => bon.vendeur_id === vendeur.id && bon.statut !== 'Annulé'
  );
  const recettes = ventes.reduce(
    (total, bon) => total + bon.montant_verse + (bon.droit_timbre || 0),
    0
  );
  const remises = store.versements_vendeurs
    .filter(
      (versement) =>
        versement.vendeur_id === vendeur.id &&
        versement.statut !== 'Rejeté' &&
        versement.statut !== 'Annulé'
    )
    .reduce((total, versement) => total + versement.montant, 0);
  res.json({
    vendeur: { id: vendeur.id, code: vendeur.code, nom: vendeur.nom },
    nombre_ventes: ventes.length,
    montant_ventes: ventes.reduce((total, bon) => total + bon.total_ttc, 0),
    recettes_a_remettre: Number(Math.max(0, recettes - remises).toFixed(2)),
    demandes_chargement: store.bons_chargement.filter(
      (item) => item.vendeur_id === vendeur.id && item.statut === 'En attente'
    ).length,
    demandes_retour: store.retours_vendeur.filter(
      (item) => item.vendeur_id === vendeur.id && item.statut === 'En attente'
    ).length,
  });
});

portalRouter.get('/vendeur/stock', (req: AuthedRequest, res) => {
  const vendeurId = req.vendeur!.id;
  const rows = store.stock_camion_vendeur
    .filter((item) => item.vendeur_id === vendeurId)
    .map((item) => {
      const produit = store.produits.find((p) => p.id === item.produit_id);
      if (!produit) return null;
      const lots = (item.lots || []).filter(
        (lot) => lot.date_expiration >= new Date().toISOString().slice(0, 10)
      );
      return {
        id: produit.id,
        produit_id: produit.id,
        code: produit.code,
        designation: produit.designation,
        unite: produit.unite,
        facteur_conversion: produit.facteur_conversion,
        quantite_colis: item.quantite_colis,
        quantite_pieces: item.quantite_pieces,
        suivi_lots: Boolean(produit.suivi_lots),
        lots,
      };
    })
    .filter((item) => item !== null);
  res.json(rows);
});

portalRouter.get('/vendeur/clients', (req: AuthedRequest, res) => {
  const vendeurId = req.vendeur!.id;
  res.json(
    store.clients
      .filter((client) => client.vendeur_id === vendeurId)
      .map(({ id, code, nom, adresse, tel, ville, solde, niveau_prix }) => ({
        id,
        code,
        nom,
        adresse,
        tel,
        ville,
        solde,
        niveau_prix,
      }))
  );
});

portalRouter.get('/vendeur/ventes', (req: AuthedRequest, res) => {
  const vendeurId = req.vendeur!.id;
  res.json(
    store.bons_vente
      .filter((bon) => bon.vendeur_id === vendeurId)
      .sort((a, b) => b.date_bon.localeCompare(a.date_bon) || b.id - a.id)
      .map((bon) => ({
        ...bon,
        client_nom: store.clients.find((client) => client.id === bon.client_id)?.nom || '',
      }))
  );
});

portalRouter.get('/vendeur/tournee', (req: AuthedRequest, res) => {
  const vendeurId = req.vendeur!.id;
  res.json({
    clients: store.clients
      .filter((client) => client.vendeur_id === vendeurId)
      .map(({ id, code, nom, tel, adresse, latitude, longitude }) => ({
        id,
        code,
        nom,
        tel,
        adresse,
        latitude,
        longitude,
      })),
    prospects: store.prospects_clients
      .filter((prospect) => prospect.vendeur_id === vendeurId)
      .map(({ id, code, nom, tel, adresse, latitude, longitude, statut }) => ({
        id,
        code,
        nom,
        tel,
        adresse,
        latitude,
        longitude,
        statut,
      })),
    pointages: store.tournee_pointages
      .filter((pointage) => pointage.vendeur_id === vendeurId)
      .sort((a, b) => b.date_pointage.localeCompare(a.date_pointage)),
  });
});

portalRouter.post('/vendeur/pointages', (req: AuthedRequest, res) => {
  const vendeur = req.vendeur!;
  const clientId = req.body?.client_id ? Number(req.body.client_id) : null;
  const prospectId = req.body?.prospect_id ? Number(req.body.prospect_id) : null;
  const client = clientId
    ? store.clients.find(
        (item) => item.id === clientId && item.vendeur_id === vendeur.id
      )
    : undefined;
  const prospect = prospectId
    ? store.prospects_clients.find(
        (item) => item.id === prospectId && item.vendeur_id === vendeur.id
      )
    : undefined;
  if ((clientId && !client) || (prospectId && !prospect) || (clientId && prospectId)) {
    res.status(404).json({ detail: 'Client ou prospect introuvable.' });
    return;
  }
  const nom = String(req.body?.nom_client || client?.nom || prospect?.nom || '').trim();
  if (!nom || nom.length > 120) {
    res.status(400).json({ detail: 'Le nom du client visité est requis.' });
    return;
  }
  const latitude =
    req.body?.latitude === undefined || req.body?.latitude === null
      ? null
      : Number(req.body.latitude);
  const longitude =
    req.body?.longitude === undefined || req.body?.longitude === null
      ? null
      : Number(req.body.longitude);
  if (
    (latitude !== null && (!Number.isFinite(latitude) || latitude < -90 || latitude > 90)) ||
    (longitude !== null && (!Number.isFinite(longitude) || longitude < -180 || longitude > 180))
  ) {
    res.status(400).json({ detail: 'Coordonnées GPS invalides.' });
    return;
  }
  const pointage: TourneePointage = {
    id: store.nextId('tournee_pointages'),
    client_id: client?.id ?? null,
    vendeur_id: vendeur.id,
    code_client: client?.code ?? prospect?.code ?? null,
    nom_client: nom,
    latitude,
    longitude,
    date_pointage: new Date().toISOString(),
    observations: String(req.body?.observations || '').trim().slice(0, 500) || null,
  };
  store.tournee_pointages.push(pointage);
  res.status(201).json(pointage);
});

portalRouter.get('/vendeur/catalogue', (req: AuthedRequest, res) => {
  const clientId = req.query.client_id ? Number(req.query.client_id) : null;
  const client = clientId
    ? store.clients.find(
        (item) => item.id === clientId && item.vendeur_id === req.vendeur!.id
      )
    : undefined;
  if (clientId && !client) {
    res.status(404).json({ detail: 'Client non affecté à ce vendeur.' });
    return;
  }
  res.json(
    store.produits
      .filter((produit) => produit.actif && !produit.supprime)
      .map((produit) => ({
        id: produit.id,
        code: produit.code,
        designation: produit.designation,
        unite: produit.unite,
        facteur_conversion: produit.facteur_conversion,
        prix_unitaire: client
          ? resoudrePrix(produit.id, {
              clientId: client.id,
              niveau: client.niveau_prix,
            }).prix
          : null,
      }))
  );
});

portalRouter.get('/vendeur/chargements', (req: AuthedRequest, res) => {
  res.json(
    store.bons_chargement
      .filter((item) => item.vendeur_id === req.vendeur!.id)
      .sort((a, b) => b.date_chargement.localeCompare(a.date_chargement))
  );
});

portalRouter.post('/vendeur/chargements', (req: AuthedRequest, res) => {
  const vendeur = req.vendeur!;
  const entrees = Array.isArray(req.body?.lignes) ? req.body.lignes : [];
  if (entrees.length === 0 || entrees.length > 100) {
    res.status(400).json({ detail: 'Ajoutez au moins un produit à charger.' });
    return;
  }
  const lignes: BonChargement['lignes'] = [];
  const parProduit = new Map<number, BonChargement['lignes'][number]>();
  for (const entree of entrees) {
    const produitId = Number(entree?.produit_id);
    const produit = store.produits.find(
      (item) => item.id === produitId && item.actif && !item.supprime
    );
    const colis = Number(entree?.quantite_colis || 0);
    const pieces = Number(entree?.quantite_pieces || 0);
    if (
      !produit ||
      !Number.isFinite(colis) ||
      !Number.isFinite(pieces) ||
      colis < 0 ||
      pieces < 0 ||
      (colis === 0 && pieces === 0)
    ) {
      res.status(400).json({ detail: 'Produit ou quantité de chargement invalide.' });
      return;
    }
    const existante = parProduit.get(produit.id);
    if (existante) {
      existante.quantite_colis += colis;
      existante.quantite_pieces += pieces;
    } else {
      const ligne = {
        produit_id: produit.id,
        designation: produit.designation,
        quantite_colis: colis,
        quantite_pieces: pieces,
      };
      parProduit.set(produit.id, ligne);
      lignes.push(ligne);
    }
  }
  const date = new Date().toISOString();
  const request: BonChargement = {
    id: store.nextId('bons_chargement'),
    numero: prochainNumero(`CHG-${date.slice(0, 10).replace(/-/g, '')}-`),
    date_chargement: date,
    vendeur_id: vendeur.id,
    statut: 'En attente',
    total_colis: lignes.reduce((total, ligne) => total + ligne.quantite_colis, 0),
    total_pieces: lignes.reduce((total, ligne) => total + ligne.quantite_pieces, 0),
    observations: String(req.body?.observations || '').trim().slice(0, 500) || null,
    depot_id: getDepotPrincipalId(),
    depot_nom: getDepotNom(getDepotPrincipalId()),
    lignes,
  };
  store.bons_chargement.push(request);
  res.status(201).json(request);
});

portalRouter.post('/vendeur/chargements/:id/annuler', (req: AuthedRequest, res) => {
  const request = store.bons_chargement.find(
    (item) =>
      item.id === Number(req.params.id) && item.vendeur_id === req.vendeur!.id
  );
  if (!request) {
    res.status(404).json({ detail: 'Demande de chargement introuvable.' });
    return;
  }
  if (request.statut !== 'En attente') {
    res.status(409).json({ detail: 'Seule une demande en attente peut être annulée.' });
    return;
  }
  request.statut = 'Annulé';
  res.json(request);
});

portalRouter.get('/vendeur/retours', (req: AuthedRequest, res) => {
  res.json(
    store.retours_vendeur
      .filter((item) => item.vendeur_id === req.vendeur!.id)
      .sort((a, b) => b.date_retour.localeCompare(a.date_retour))
  );
});

portalRouter.post('/vendeur/retours', (req: AuthedRequest, res) => {
  const vendeur = req.vendeur!;
  const entrees = Array.isArray(req.body?.lignes) ? req.body.lignes : [];
  const motif = String(req.body?.motif || '').trim().slice(0, 300);
  if (!motif || entrees.length === 0 || entrees.length > 100) {
    res.status(400).json({ detail: 'Motif et produits du retour requis.' });
    return;
  }
  const lignes: RetourVendeur['lignes'] = [];
  const piecesParProduit = new Map<number, number>();
  for (const entree of entrees) {
    const produitId = Number(entree?.produit_id);
    const produit = store.produits.find((item) => item.id === produitId);
    const colis = Number(entree?.quantite_colis || 0);
    const pieces = Number(entree?.quantite_pieces || 0);
    if (
      !produit ||
      !Number.isFinite(colis) ||
      !Number.isFinite(pieces) ||
      colis < 0 ||
      pieces < 0 ||
      (colis === 0 && pieces === 0)
    ) {
      res.status(400).json({ detail: 'Produit ou quantité de retour invalide.' });
      return;
    }
    const qtePieces = colis * Math.max(1, produit.facteur_conversion) + pieces;
    piecesParProduit.set(
      produitId,
      (piecesParProduit.get(produitId) || 0) + qtePieces
    );
    lignes.push({
      produit_id: produitId,
      designation: produit.designation,
      quantite_colis: colis,
      quantite_pieces: pieces,
      facteur_conversion: Math.max(1, produit.facteur_conversion),
      prix_unitaire: produit.prix_moyen_pondere || produit.prix_achat,
      motif,
      decision: 'VENDABLE',
    });
  }
  for (const [produitId, quantiteDemandee] of piecesParProduit) {
    const stock = store.stock_camion_vendeur.find(
      (item) => item.vendeur_id === vendeur.id && item.produit_id === produitId
    );
    const produit = store.produits.find((item) => item.id === produitId)!;
    const dejaDemande = store.retours_vendeur
      .filter(
        (retour) =>
          retour.vendeur_id === vendeur.id && retour.statut === 'En attente'
      )
      .flatMap((retour) => retour.lignes)
      .filter((ligne) => ligne.produit_id === produitId)
      .reduce(
        (total, ligne) =>
          total + ligne.quantite_colis * ligne.facteur_conversion + ligne.quantite_pieces,
        0
      );
    if (!stock || stock.quantite_pieces + 0.005 < dejaDemande + quantiteDemandee) {
      res.status(409).json({
        detail: `Stock camion insuffisant pour le retour de ${produit.designation}.`,
      });
      return;
    }
  }
  const date = new Date().toISOString();
  const retour: RetourVendeur = {
    id: store.nextId('retours_vendeur'),
    numero: prochainNumero(`RV-${date.slice(0, 10).replace(/-/g, '')}-`),
    date_retour: date,
    vendeur_id: vendeur.id,
    depot_id: getDepotPrincipalId(),
    depot_nom: getDepotNom(getDepotPrincipalId()),
    retourne_par: vendeur.nom,
    motif,
    decision: 'VENDABLE',
    imputation: 'ENTREPRISE',
    statut: 'En attente',
    valeur_totale: Number(
      lignes
        .reduce(
          (total, ligne) =>
            total +
            (ligne.quantite_colis * ligne.facteur_conversion +
              ligne.quantite_pieces) *
              ligne.prix_unitaire,
          0
        )
        .toFixed(2)
    ),
    observations: String(req.body?.observations || '').trim().slice(0, 500) || null,
    lignes,
  };
  store.retours_vendeur.push(retour);
  res.status(201).json(retour);
});

portalRouter.get('/vendeur/versements', (req: AuthedRequest, res) => {
  const vendeurId = req.vendeur!.id;
  res.json({
    disponibles: Number(
      Math.max(
        0,
        store.bons_vente
          .filter(
            (bon) =>
              bon.vendeur_id === vendeurId && bon.statut !== 'Annulé'
          )
          .reduce(
            (total, bon) => total + bon.montant_verse + (bon.droit_timbre || 0),
            0
          ) -
          store.versements_vendeurs
            .filter(
              (versement) =>
                versement.vendeur_id === vendeurId &&
                versement.statut !== 'Rejeté' &&
                versement.statut !== 'Annulé'
            )
            .reduce((total, versement) => total + versement.montant, 0)
      ).toFixed(2)
    ),
    versements: store.versements_vendeurs
      .filter((item) => item.vendeur_id === vendeurId)
      .sort((a, b) => b.date_creation.localeCompare(a.date_creation)),
  });
});

portalRouter.post('/vendeur/versements', (req: AuthedRequest, res) => {
  const vendeur = req.vendeur!;
  const montant = Number(req.body?.montant);
  const mode = String(req.body?.mode || '').trim();
  if (!Number.isFinite(montant) || montant <= 0 || montant > 1_000_000_000) {
    res.status(400).json({ detail: 'Montant de versement invalide.' });
    return;
  }
  if (!['Espèces', 'Chèque', 'Virement'].includes(mode)) {
    res.status(400).json({ detail: 'Mode de versement invalide.' });
    return;
  }
  const recettes = store.bons_vente
    .filter((bon) => bon.vendeur_id === vendeur.id && bon.statut !== 'Annulé')
    .reduce((total, bon) => total + bon.montant_verse + (bon.droit_timbre || 0), 0);
  const dejaRemis = store.versements_vendeurs
    .filter(
      (versement) =>
        versement.vendeur_id === vendeur.id &&
        versement.statut !== 'Rejeté' &&
        versement.statut !== 'Annulé'
    )
    .reduce((total, versement) => total + versement.montant, 0);
  const disponible = Number(Math.max(0, recettes - dejaRemis).toFixed(2));
  if (montant > disponible + 0.005) {
    res.status(409).json({
      detail: `Le montant dépasse les recettes disponibles (${disponible.toFixed(2)} DA).`,
      disponible,
    });
    return;
  }
  const date = new Date().toISOString();
  const versement: VersementVendeur = {
    id: store.nextId('versements_vendeurs'),
    numero: prochainNumero(`VV-${date.slice(0, 10).replace(/-/g, '')}-`),
    date_vers: date.slice(0, 10),
    vendeur_id: vendeur.id,
    montant: Number(montant.toFixed(2)),
    mode,
    reference: String(req.body?.reference || '').trim().slice(0, 100) || null,
    observations: String(req.body?.observations || '').trim().slice(0, 500) || null,
    statut: 'En attente',
    cree_par: vendeur.nom,
    date_creation: date,
    caisse_id: null,
    caisse_nom: null,
  };
  store.versements_vendeurs.push(versement);
  res.status(201).json(versement);
});

portalRouter.post('/vendeur/ventes', (req: AuthedRequest, res) => {
  const vendeur = req.vendeur!;
  const idempotencyKey = String(req.get('Idempotency-Key') || '').trim();
  if (!/^[A-Za-z0-9._:-]{1,128}$/.test(idempotencyKey)) {
    res.status(400).json({ detail: "Clé d'idempotence requise ou invalide." });
    return;
  }
  const venteExistante = store.bons_vente.find(
    (bon) =>
      bon.vendeur_id === vendeur.id &&
      bon.cle_idempotence === idempotencyKey
  );
  if (venteExistante) {
    res.status(200).json(venteExistante);
    return;
  }
  const clientId = Number(req.body?.client_id);
  const client = store.clients.find(
    (item) => item.id === clientId && item.vendeur_id === vendeur.id
  );
  if (!client) {
    res.status(404).json({ detail: 'Client non affecté à ce vendeur.' });
    return;
  }
  const entrees = Array.isArray(req.body?.lignes) ? req.body.lignes : [];
  if (entrees.length === 0 || entrees.length > 100) {
    res.status(400).json({ detail: 'Ajoutez au moins un produit à la vente.' });
    return;
  }
  const prepared: {
    produit: (typeof store.produits)[number];
    quantite: number;
    prix: number;
    total: number;
    ht: number;
    tva_taux: number;
    tva: number;
    controles: ReturnType<typeof determinerPrixLigne>;
  }[] = [];
  const controles: Parameters<typeof tracerControlesPrix>[0] = [];
  const quantites = new Map<number, number>();
  let totalHtBrut = 0;
  let totalTvaBrut = 0;
  for (const entree of entrees) {
    const produitId = Number(entree?.produit_id);
    const produit = store.produits.find(
      (item) => item.id === produitId && item.actif && !item.supprime
    );
    const quantite = Number(entree?.quantite);
    if (!produit || !Number.isFinite(quantite) || quantite <= 0) {
      res.status(400).json({ detail: 'Produit ou quantité de vente invalide.' });
      return;
    }
    const controle = determinerPrixLigne({
      produitId: produit.id,
      clientId: client.id,
      quantite,
      niveau: client.niveau_prix,
      prixEnvoye: entree?.prix_unitaire,
    });
    controles.push({ designation: produit.designation, r: controle });
    const ht = Number((quantite * controle.prix).toFixed(2));
    const tvaTaux = Number(produit.tva || 0);
    const tva = Number(((ht * tvaTaux) / 100).toFixed(2));
    const total = Number((ht + tva).toFixed(2));
    prepared.push({
      produit,
      quantite,
      prix: controle.prix,
      total,
      ht,
      tva_taux: tvaTaux,
      tva,
      controles: controle,
    });
    quantites.set(produit.id, (quantites.get(produit.id) || 0) + quantite);
    totalHtBrut += ht;
    totalTvaBrut += tva;
  }
  const refusPrix = refusDePrix(controles);
  if (refusPrix) {
    res.status(409).json({ detail: refusPrix, code: 'PRIX_SOUS_MARGE' });
    return;
  }
  const lignesStock = [...quantites.entries()].map(([produitId, pieces]) => {
    const sc = store.stock_camion_vendeur.find(
      (item) => item.vendeur_id === vendeur.id && item.produit_id === produitId
    );
    return { sc, colis: 0, pieces };
  });
  const rupture = ruptureStockCamion(lignesStock);
  if (rupture) {
    res.status(409).json({ detail: rupture.message, code: 'STOCK_CAMION_INSUFFISANT' });
    return;
  }
  if (lignesStock.some((ligne) => !ligne.sc)) {
    res.status(409).json({
      detail: 'Stock camion insuffisant pour un ou plusieurs produits.',
      code: 'STOCK_CAMION_INSUFFISANT',
    });
    return;
  }

  const date = new Date().toISOString();
  const today = date.slice(0, 10);
  const numero = prochainNumero(`BV-${today.replace(/-/g, '')}-`);
  const bonId = store.nextId('bons_vente');
  const totalHt = Number(totalHtBrut.toFixed(2));
  const tvaTotal = Number(totalTvaBrut.toFixed(2));
  const totalTtc = Number((totalHt + tvaTotal).toFixed(2));
  const hasMontantRecu =
    req.body?.montant_recu !== undefined &&
    req.body?.montant_recu !== null &&
    req.body?.montant_recu !== '';
  const montantRecuInput = hasMontantRecu ? Number(req.body.montant_recu) : undefined;
  const verseInput =
    req.body?.montant_verse !== undefined &&
    req.body?.montant_verse !== null &&
    req.body?.montant_verse !== ''
      ? Number(req.body.montant_verse)
      : montantRecuInput || 0;
  if (
    (montantRecuInput !== undefined &&
      (!Number.isFinite(montantRecuInput) || montantRecuInput < 0)) ||
    !Number.isFinite(verseInput) ||
    verseInput < 0
  ) {
    res.status(400).json({ detail: 'Montant reçu invalide.' });
    return;
  }
  const montantVerse = Number(Math.min(totalTtc, verseInput).toFixed(2));
  const reste = Number((totalTtc - montantVerse).toFixed(2));
  const modeReglement = String(req.body?.mode_reglement || 'Espèces');
  if (!['Espèces', 'Chèque', 'Virement', 'Carte', 'Carte / TPE'].includes(modeReglement)) {
    res.status(400).json({ detail: 'Mode de règlement invalide.' });
    return;
  }
  const droitTimbre = calculerDroitTimbrePaiement(
    montantVerse,
    modeReglement,
    today,
    store.baremes_droit_timbre
  );
  const montantEncaisseAttendu = Number((montantVerse + droitTimbre).toFixed(2));
  if (
    hasMontantRecu &&
    (montantRecuInput ?? 0) + 0.005 < montantEncaisseAttendu
  ) {
    res.status(400).json({
      detail: `Le montant reçu doit couvrir le règlement et le droit de timbre (${montantEncaisseAttendu.toFixed(2)} DA).`,
      droit_timbre: droitTimbre,
      montant_a_encaisser: montantEncaisseAttendu,
    });
    return;
  }
  const montantRecu = montantRecuInput ?? montantEncaisseAttendu;
  const renduMonnaie = hasMontantRecu
    ? Math.max(0, Number((montantRecu - montantEncaisseAttendu).toFixed(2)))
    : 0;
  const creditCheck = verifierPlafondCredit(client, reste);
  if (creditCheck.bloquant) {
    res.status(409).json({
      detail: creditCheck.avertissement,
      code: 'PLAFOND_CREDIT_DEPASSE',
      credit_info: creditCheck,
    });
    return;
  }

  const lignes: LigneVente[] = prepared.map((item) => {
    const stock = store.stock_camion_vendeur.find(
      (row) => row.vendeur_id === vendeur.id && row.produit_id === item.produit.id
    )!;
    const lots = decrementerStockCamion(
      stock,
      'quantite_pieces',
      item.quantite
    );
    stock.quantite_colis = Number(
      (stock.quantite_pieces / Math.max(1, item.produit.facteur_conversion)).toFixed(2)
    );
    stock.date_maj = date;
    return {
      id: store.nextId('lignes_vente'),
      bon_id: bonId,
      produit_id: item.produit.id,
      designation: item.produit.designation,
      quantite: item.quantite,
      prix_unitaire: item.prix,
      remise: 0,
      niveau_prix: client.niveau_prix,
      total: item.total,
      total_ht: item.ht,
      tva_taux: item.tva_taux,
      total_tva: item.tva,
      total_ttc: item.total,
      lots,
    };
  });

  if (client.code !== 'CLT-COMPTOIR') {
    client.solde = Number((client.solde + reste).toFixed(2));
  }
  if (montantVerse > 0) {
    const versementClient: VersementClient = {
      id: store.nextId('versements_clients'),
      numero: prochainNumero(`VC-${today.replace(/-/g, '')}-`),
      date_vers: today,
      client_id: client.id,
      vendeur_id: vendeur.id,
      montant: montantVerse,
      droit_timbre: droitTimbre,
      mode: modeReglement,
      reference: numero,
      observations: 'Encaissement par le vendeur',
      caisse_id: null,
      caisse_nom: `Recette vendeur ${vendeur.code}`,
    };
    store.versements_clients.push(versementClient);
  }
  const bon: BonVente = {
    id: bonId,
    numero,
    date_bon: today,
    client_id: client.id,
    vendeur_id: vendeur.id,
    total: totalTtc,
    total_ht: totalHt,
    tva_total: tvaTotal,
    total_ttc: totalTtc,
    montant_verse: montantVerse,
    droit_timbre: droitTimbre,
    montant_recu: montantRecu,
    rendu_monnaie: renduMonnaie,
    mode_reglement: modeReglement,
    caissier_nom: vendeur.nom,
    reste_payer: reste,
    statut: 'Validé',
    observations: String(req.body?.observations || '').trim().slice(0, 500) || null,
    depot_id: null,
    depot_nom: `Camion ${vendeur.nom}`,
    caisse_id: null,
    caisse_nom: `Recette vendeur ${vendeur.code}`,
    cle_idempotence: idempotencyKey,
    lignes,
  };
  store.bons_vente.push(bon);
  tracerControlesPrix(controles, {
    utilisateur: vendeur.nom,
    cibleType: 'bon_vente',
    cibleId: bon.id,
    reference: bon.numero,
    client: client.nom,
  });
  ajouterAudit({
    action: 'VENTE_VENDEUR',
    utilisateur: vendeur.nom,
    cible_type: 'bon_vente',
    cible_id: bon.id,
    details: `${bon.numero} · ${client.nom} · ${bon.total_ttc.toFixed(2)} DA · Recette vendeur ${montantVerse + droitTimbre} DA`,
  });
  res.status(201).json({ ...bon, credit_warning: creditCheck.avertissement });
});

// ── Produits Catalogue ──
portalRouter.get(
  '/produits',
  requireClient,
  (req: AuthedRequest, res) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const clientIdParam = req.query.client_id
      ? Number(req.query.client_id)
      : null;
    const limit = Math.min(200, Math.max(1, Number(req.query.limit || 50)));
    const offset = Math.max(0, Number(req.query.offset || 0));

    if (clientIdParam !== null && clientIdParam !== req.client!.id) {
      res
        .status(403)
        .json({ detail: "Accès refusé aux tarifs d'un autre client." });
      return;
    }
    const targetClientId = req.client!.id;

    const filtered = store.produits
      .filter((p) => p.supprime === 0 && p.actif === 1)
      .filter(
        (p) =>
          !q ||
          p.designation.toLowerCase().includes(q) ||
          p.code.toLowerCase().includes(q)
      )
      .sort((a, b) => a.designation.localeCompare(b.designation))
      .slice(offset, offset + limit);

    res.json(
      filtered.map((p) => {
        const prix = targetClientId
          ? resoudrePrix(p.id, { clientId: targetClientId }).prix
          : Number(p.prix_vente || p.prix_detail || 0);
        return {
          id: p.id,
          code: p.code,
          designation: p.designation,
          unite: p.unite || 'Pièce',
          facteur_conversion: p.facteur_conversion > 0 ? p.facteur_conversion : 1,
          prix_unitaire: prix,
          stock_actuel: stockDisponible(p.id, getDepotPrincipalId()),
          tva: p.tva,
        };
      })
    );
  }
);

// ── Clients & Prospects ──
portalRouter.get('/clients/me', requireClient, (req: AuthedRequest, res) => {
  const c = req.client!;
  res.json({
    id: c.id,
    code: c.code,
    nom: c.nom,
    adresse: c.adresse,
    tel: c.tel,
    email: c.email,
    solde: c.solde,
    plafond_credit: Math.max(0, Number(c.plafond_credit || 0)),
    bloquer_si_depasse: Number(c.bloquer_si_depasse ? 1 : 0),
    niveau_prix: c.niveau_prix || 'detail',
    latitude: c.latitude ?? null,
    longitude: c.longitude ?? null,
  });
});

portalRouter.get(
  '/clients/me/ventes',
  requireClient,
  (req: AuthedRequest, res) => {
    const c = req.client!;
    const rows = store.bons_vente
      .filter((b) => b.client_id === c.id && !b.prospect_id && b.statut !== 'Annulé')
      .sort((a, b) => b.id - a.id);
    res.json(rows);
  }
);

portalRouter.get(
  '/clients/me/factures',
  requireClient,
  (req: AuthedRequest, res) => {
    const c = req.client!;
    res.json(
      store.factures
        .filter((f) => f.client_id === c.id)
        .sort((a, b) => b.id - a.id)
    );
  }
);

portalRouter.get(
  '/clients/me/versements',
  requireClient,
  (req: AuthedRequest, res) => {
    const c = req.client!;
    res.json(
      store.versements_clients
        .filter((v) => v.client_id === c.id)
        .sort((a, b) => b.id - a.id)
    );
  }
);

portalRouter.get(
  '/clients/me/situation',
  requireClient,
  (req: AuthedRequest, res) => {
    const c = req.client!;
    const dateDebut = req.query.date_debut
      ? String(req.query.date_debut)
      : null;
    const dateFin = req.query.date_fin ? String(req.query.date_fin) : null;

    const mvts: {
      date: string;
      ordre: number;
      id: number;
      type: string;
      numero: string;
      libelle: string;
      debit: number;
      credit: number;
      solde: number;
    }[] = [];

    for (const b of store.bons_vente) {
      if (b.client_id === c.id && !b.prospect_id && b.statut !== 'Annulé') {
        mvts.push({
          date: b.date_bon,
          ordre: 0,
          id: b.id,
          type: 'bon',
          numero: b.numero,
          libelle: 'Bon de vente',
          debit: b.total,
          credit: 0,
          solde: 0,
        });
      }
    }
    for (const r of store.retours_vente) {
      if (r.client_id === c.id) {
        mvts.push({
          date: r.date_retour,
          ordre: 1,
          id: r.id,
          type: 'retour',
          numero: r.numero,
          libelle: 'Retour marchandise',
          debit: 0,
          credit: r.total,
          solde: 0,
        });
      }
    }
    for (const v of store.versements_clients) {
      if (v.client_id === c.id) {
        mvts.push({
          date: v.date_vers,
          ordre: 2,
          id: v.id,
          type: 'versement',
          numero: v.numero,
          libelle: `Règlement (${v.mode})`,
          debit: 0,
          credit: v.montant,
          solde: 0,
        });
      }
    }

    mvts.sort(
      (a, b) =>
        a.date.localeCompare(b.date) || a.ordre - b.ordre || a.id - b.id
    );
    const net = mvts.reduce((acc, m) => acc + m.debit - m.credit, 0);
    const soldeInitial = Number((c.solde - net).toFixed(2));
    let courant = soldeInitial;
    for (const m of mvts) {
      courant = Number((courant + m.debit - m.credit).toFixed(2));
      m.solde = courant;
    }
    let report = soldeInitial;
    const lignes = [];
    for (const m of mvts) {
      if (dateDebut && m.date < dateDebut) {
        report = m.solde;
        continue;
      }
      if (dateFin && m.date > dateFin) continue;
      lignes.push(m);
    }
    const soldeFinal =
      lignes.length > 0 ? lignes[lignes.length - 1].solde : report;
    res.json({
      client_code: c.code,
      client_nom: c.nom,
      date_edition: new Date().toISOString().slice(0, 10),
      solde_report: report,
      total_debit: Number(
        lignes.reduce((acc, l) => acc + l.debit, 0).toFixed(2)
      ),
      total_credit: Number(
        lignes.reduce((acc, l) => acc + l.credit, 0).toFixed(2)
      ),
      solde_final: soldeFinal,
      lignes,
    });
  }
);

// ── Commandes ──
portalRouter.post(
  '/commandes',
  requireClient,
  (req: AuthedRequest, res) => {
    const body = req.body || {};
    const lignesIn = Array.isArray(body.lignes) ? body.lignes : [];
    if (lignesIn.length === 0) {
      res
        .status(400)
        .json({ detail: 'La commande doit contenir au moins un produit.' });
      return;
    }

    const client = req.client!;
    const targetClientId = client.id;
    const vendeurId = client.vendeur_id ?? null;
    const idempotencyKey = String(req.get('Idempotency-Key') || '').trim();
    if (idempotencyKey && !/^[A-Za-z0-9._:-]{1,128}$/.test(idempotencyKey)) {
      res.status(400).json({ detail: "Clé d'idempotence invalide." });
      return;
    }
    if (idempotencyKey) {
      const commandeExistante = store.commandes_clients.find(
        (commande) =>
          commande.client_id === targetClientId &&
          commande.cle_idempotence === idempotencyKey
      );
      if (commandeExistante) {
        res.status(200).json(commandeExistante);
        return;
      }
    }

    const lignesControle: {
      produit_id: number;
      quantite: number;
      facteur_conversion: number;
      prix_unitaire: number;
    }[] = [];

    for (const item of lignesIn) {
      const pid = Number(item.produit_id);
      const qte = Number(item.quantite || 0);
      if (!Number.isFinite(qte) || qte <= 0) {
        res.status(400).json({
          detail: 'Chaque quantité commandée doit être supérieure à zéro.',
        });
        return;
      }
      const prod = store.produits.find(
        (p) => p.id === pid && p.supprime === 0
      );
      if (!prod) {
        res.status(404).json({ detail: `Produit #${pid} introuvable.` });
        return;
      }
      const facteur = prod.facteur_conversion > 0 ? prod.facteur_conversion : 1;
      const prixRecu = resoudrePrix(pid, {
        clientId: targetClientId,
        quantite: qte * facteur,
      }).prix;

      lignesControle.push({
        produit_id: pid,
        quantite: qte,
        facteur_conversion: facteur,
        prix_unitaire: prixRecu,
      });
    }

    const anomalies = controlerLignesCommande(
      targetClientId,
      lignesControle,
      false
    );
    const bloquantes = anomalies.filter((a) => a.bloquant);
    if (bloquantes.length > 0) {
      res.status(409).json({
        detail:
          'Prix non conforme au tarif : ' +
          bloquantes.map((b) => b.message).join(' ; '),
      });
      return;
    }

    const lignesData = lignesControle.map((lc) => {
      const prod = store.produits.find((p) => p.id === lc.produit_id)!;
      const pu =
        lc.prix_unitaire > 0
          ? lc.prix_unitaire
          : resoudrePrix(lc.produit_id, {
              clientId: targetClientId,
              quantite: lc.quantite * lc.facteur_conversion,
            }).prix;
      const total = Number(
        (lc.quantite * lc.facteur_conversion * pu).toFixed(2)
      );
      return {
        produit_id: lc.produit_id,
        designation: prod.designation,
        quantite: lc.quantite,
        prix_unitaire: pu,
        facteur_conversion: lc.facteur_conversion,
        total,
      };
    });

    const today = new Date().toISOString().slice(0, 10);
    const numDate = today.replace(/-/g, '');
    const montant_total = Number(
      lignesData.reduce((acc, l) => acc + l.total, 0).toFixed(2)
    );

    const creditCheck = verifierPlafondCredit(client, montant_total);
    if (creditCheck.bloquant) {
      res.status(409).json({
        detail: creditCheck.avertissement,
        code: 'PLAFOND_CREDIT_DEPASSE',
        credit_info: creditCheck,
      });
      return;
    }

    const depotReservationId = getDepotPrincipalId();
    const rupture = premiereRuptureStock(
      lignesData.map((ligne) => ({
        produitId: ligne.produit_id,
        quantite: ligne.quantite * ligne.facteur_conversion,
      })),
      [],
      depotReservationId
    );
    if (rupture) {
      res.status(409).json({
        ...rupture.toJSON(),
        detail: `Stock insuffisant pour réserver cette commande : ${rupture.message}`,
      });
      return;
    }

    const numero = prochainNumero(`CMD-${numDate}-`
    );
    const dateReservation = new Date();
    const cmd = {
      id: store.nextId('commandes_clients'),
      numero,
      client_id: targetClientId,
      vendeur_id: vendeurId,
      date_commande: today,
      statut: 'En attente',
      montant_total,
      observations: body.observations || '',
      bon_vente_id: null,
      reservation_depot_id: depotReservationId,
      reservation_expire_a: new Date(
        dateReservation.getTime() + store.delai_reservation_commandes_heures * 60 * 60 * 1000
      ).toISOString(),
      cle_idempotence: idempotencyKey || null,
      lignes: lignesData,
    };
    store.commandes_clients.push(cmd);
    res.status(201).json({
      ...cmd,
      credit_warning: creditCheck.avertissement,
      credit_info: creditCheck,
    });
  }
);

portalRouter.get('/commandes', requireClient, (req: AuthedRequest, res) => {
  res.json(
    store.commandes_clients
      .filter((c) => c.client_id === req.client!.id)
      .map((c) => ({
        ...c,
        statut: reservationCommandeExpiree(c) ? 'Expirée' : c.statut,
      }))
      .sort((a, b) => b.id - a.id)
  );
});

portalRouter.get(
  '/commandes/mes-commandes',
  requireClient,
  (req: AuthedRequest, res) => {
    res.json(
      store.commandes_clients
        .filter((c) => c.client_id === req.client!.id)
        .map((c) => ({
          ...c,
          statut: reservationCommandeExpiree(c) ? 'Expirée' : c.statut,
        }))
        .sort((a, b) => b.id - a.id)
    );
  }
);

// ── Ventes / Factures / Versements ──
portalRouter.get('/ventes', requireClient, (req: AuthedRequest, res) => {
  res.json(
    store.bons_vente
      .filter(
        (b) =>
          b.client_id === req.client!.id &&
          !b.prospect_id &&
          b.statut !== 'Annulé'
      )
      .sort((a, b) => b.id - a.id)
  );
});

portalRouter.get('/ventes/:id', requireClient, (req: AuthedRequest, res) => {
  const bon = store.bons_vente.find(
    (b) =>
      b.id === Number(req.params.id) &&
      b.client_id === req.client!.id &&
      !b.prospect_id &&
      b.statut !== 'Annulé'
  );
  if (!bon) {
    res.status(404).json({ detail: 'Bon de vente introuvable.' });
    return;
  }
  res.json(bon);
});

portalRouter.get('/factures', requireClient, (req: AuthedRequest, res) => {
  res.json(
    store.factures
      .filter((f) => f.client_id === req.client!.id)
      .sort((a, b) => b.id - a.id)
  );
});

portalRouter.get(
  '/factures/:id',
  requireClient,
  (req: AuthedRequest, res) => {
    const fac = store.factures.find(
      (f) => f.id === Number(req.params.id) && f.client_id === req.client!.id
    );
    if (!fac) {
      res.status(404).json({ detail: 'Facture introuvable.' });
      return;
    }
    res.json(fac);
  }
);

portalRouter.get(
  '/versements',
  requireClient,
  (req: AuthedRequest, res) => {
    res.json(
      store.versements_clients
        .filter((v) => v.client_id === req.client!.id)
        .sort((a, b) => b.id - a.id)
    );
  }
);
