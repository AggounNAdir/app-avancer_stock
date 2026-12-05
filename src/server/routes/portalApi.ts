import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { ACCESS_TOKEN_EXPIRE_MINUTES, CORS_ORIGINS } from '../config.ts';
import {
  createAccessToken,
  createAdminToken,
  decodeAccessToken,
  decodeAdminToken,
  effacerEchecs,
  empreinteMotDePasse,
  enregistrerEchec,
  hashPassword,
  MAX_ESSAIS_IP,
  revoquerToken,
  verifierTentatives,
  verifyPassword,
} from '../security.ts';
import { ROLES } from '../rbac.ts';
import {
  ajouterAudit,
  controlerLignesCommande,
  prochainNumero,
  resoudrePrix,
  verifierPlafondCredit,
} from '../pricing.ts';
import type { Client, Utilisateur } from '../store.ts';
import { store } from '../store.ts';

export const portalRouter = express.Router();

interface AuthedRequest extends Request {
  client?: Client;
  adminUser?: Utilisateur;
  authType?: 'client';
}

export const ADMIN_COOKIE_NAME = 'gs_admin_token';
export const CLIENT_COOKIE_NAME = 'gs_client_token';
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
  let originMatched = false;
  if (origin) {
    try {
      const parsed = new URL(origin);
      if (reqHost && parsed.host.toLowerCase() === reqHost) {
        originMatched = true;
      } else if (CORS_ORIGINS.includes(origin)) {
        originMatched = true;
      } else {
        return false;
      }
    } catch {
      return false;
    }
  }
  const hasCustomHeader = Boolean(
    String(req.headers['x-requested-with'] || '').trim()
  );
  return hasCustomHeader || originMatched;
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
    details: 'Connexion web/API',
  });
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

portalRouter.get('/auth/session', (req, res) => {
  const mode =
    String(req.query.mode || 'client').toLowerCase() === 'bureau'
      ? 'bureau'
      : 'client';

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
    !bearer && Boolean(cookies[ADMIN_COOKIE_NAME] || cookies[CLIENT_COOKIE_NAME]);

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
  res.json({ ok: true });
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
          stock_actuel: p.stock_actuel,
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

    const lignesControle: {
      produit_id: number;
      quantite: number;
      facteur_conversion: number;
      prix_unitaire: number;
    }[] = [];

    for (const item of lignesIn) {
      const pid = Number(item.produit_id);
      const qte = Number(item.quantite || 0);
      if (qte <= 0) {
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

    const numero = prochainNumero(`CMD-${numDate}-`
    );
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
