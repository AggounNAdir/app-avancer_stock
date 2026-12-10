import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import express from 'express';
import { store } from './store.ts';
import {
  createAccessToken,
  createAdminToken,
  decodeAccessToken,
  decodeAdminToken,
  empreinteMotDePasse,
  estTokenRevoque,
  hashPassword,
  revoquerToken,
  // 2FA
  generateTotpSecret,
  verifyTotpCode,
  buildTotpUri,
  encryptTotpSecret,
  decryptTotpSecret,
  generateBackupCodes,
  hashBackupCode,
  verifyBackupCode,
  create2FAPendingToken,
  verify2FAPendingToken,
} from './security.ts';
import { bureauRouter } from './routes/bureauApi.ts';
import { portalRouter } from './routes/portalApi.ts';

let server: Server;
let base = '';
let adminToken = '';
let readOnlyToken = '';
let readOnlyUserId = 0;

async function reqJson(
  method: string,
  path: string,
  token: string,
  body?: unknown
) {
  const res = await fetch(base + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, body: json as any };
}

before(async () => {
  const admin = store.utilisateurs.find((u) => u.role === 'admin')!;
  admin.doit_changer_mdp = 0;
  adminToken = createAdminToken(
    admin.id,
    admin.username,
    empreinteMotDePasse(admin.password_hash)
  );

  readOnlyUserId = store.nextId('utilisateurs');
  const roHash = hashPassword('LecteurTest#2026');
  store.utilisateurs.push({
    id: readOnlyUserId,
    username: 'lecteur_sec_test',
    nom_complet: 'Lecteur Test',
    password_hash: roHash,
    role: 'lecture_seule',
    actif: 1,
    doit_changer_mdp: 0,
    date_creation: '2026-01-01 00:00:00',
    cree_par: 'test',
  });
  readOnlyToken = createAdminToken(
    readOnlyUserId,
    'lecteur_sec_test',
    empreinteMotDePasse(roHash)
  );

  const app = express();
  app.use(express.json());
  app.use('/api/bureau', bureauRouter);
  app.use('/api/portal', portalRouter);
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => resolve());
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server?.close();
  store.utilisateurs = store.utilisateurs.filter((u) => u.id !== readOnlyUserId);
});

describe('Sécurité RBAC, Révocation JWT & Politique Mots de Passe', () => {
  it('bloque toutes les routes de mutation bureau pour le rôle lecture_seule', async () => {
    const prodId = store.produits[0].id;
    const clientId = store.clients[0].id;
    const fournId = store.fournisseurs[0].id;

    const checks = [
      await reqJson('POST', '/api/bureau/produits', readOnlyToken, {
        designation: 'Produit interdit',
      }),
      await reqJson('PUT', `/api/bureau/produits/${prodId}`, readOnlyToken, {
        prix_detail: 999,
      }),
      await reqJson('POST', '/api/bureau/prix-speciaux', readOnlyToken, {
        client_id: clientId,
        produit_id: prodId,
        prix_special: 50,
      }),
      await reqJson('POST', '/api/bureau/prix-paliers', readOnlyToken, {
        produit_id: prodId,
        niveau: 'detail',
        qte_min: 10,
        prix: 50,
      }),
      await reqJson('POST', '/api/bureau/fournisseurs', readOnlyToken, {
        nom: 'Fournisseur interdit',
      }),
      await reqJson('PUT', `/api/bureau/fournisseurs/${fournId}`, readOnlyToken, {
        nom: 'Modifié',
      }),
      await reqJson('POST', '/api/bureau/bons-achat', readOnlyToken, {
        fournisseur_id: fournId,
        lignes: [{ produit_id: prodId, quantite: 1, prix_unitaire: 10 }],
      }),
      await reqJson('POST', '/api/bureau/factures', readOnlyToken, {
        bon_vente_id: 1,
      }),
      await reqJson('POST', '/api/bureau/versements', readOnlyToken, {
        type: 'client',
        client_id: clientId,
        montant: 100,
      }),
    ];

    for (const r of checks) {
      assert.equal(r.status, 403);
    }

    // Lecture et requête d'analyse restent autorisées
    const getProds = await reqJson('GET', '/api/bureau/produits', readOnlyToken);
    assert.equal(getProds.status, 200);

    const postAnalyse = await reqJson(
      'POST',
      '/api/bureau/analyse-produits',
      readOnlyToken,
      {}
    );
    assert.equal(postAnalyse.status, 200);
  });

  it('révoque immédiatement les jetons côté serveur lors de la déconnexion', async () => {
    const admin = store.utilisateurs.find((u) => u.role === 'admin')!;
    const tempAdminToken = createAdminToken(
      admin.id,
      admin.username,
      empreinteMotDePasse(admin.password_hash)
    );
    assert.ok(decodeAdminToken(tempAdminToken));

    const beforeLogout = await reqJson('GET', '/api/bureau/me', tempAdminToken);
    assert.equal(beforeLogout.status, 200);

    const logoutRes = await reqJson(
      'POST',
      '/api/portal/auth/logout',
      tempAdminToken
    );
    assert.equal(logoutRes.status, 200);
    assert.equal(estTokenRevoque(tempAdminToken), true);
    assert.equal(decodeAdminToken(tempAdminToken), null);

    const afterLogout = await reqJson('GET', '/api/bureau/me', tempAdminToken);
    assert.equal(afterLogout.status, 401);

    // Vérifie aussi les jetons portail client
    const client = store.clients[0];
    const clientToken = createAccessToken(
      client.id,
      client.code,
      empreinteMotDePasse(client.password_hash)
    );
    assert.ok(decodeAccessToken(clientToken));
    revoquerToken(clientToken);
    assert.equal(decodeAccessToken(clientToken), null);
  });

  it('refuse les mots de passe trop courts sur clients et réinitialisation utilisateur', async () => {
    const badClientCreate = await reqJson('POST', '/api/bureau/clients', adminToken, {
      nom: 'Client Test Court',
      portail_actif: 1,
      password: '123',
    });
    assert.equal(badClientCreate.status, 400);

    const cid = store.clients[0].id;
    const badClientUpdate = await reqJson(
      'PUT',
      `/api/bureau/clients/${cid}`,
      adminToken,
      { password: 'short' }
    );
    assert.equal(badClientUpdate.status, 400);

    const badReset = await reqJson(
      'POST',
      `/api/bureau/utilisateurs/${readOnlyUserId}/reset-password`,
      adminToken,
      { password: '123456' }
    );
    assert.equal(badReset.status, 400);

    const okReset = await reqJson(
      'POST',
      `/api/bureau/utilisateurs/${readOnlyUserId}/reset-password`,
      adminToken,
      { password: 'ResetValid#2026' }
    );
    assert.equal(okReset.status, 200);
    const roUser = store.utilisateurs.find((u) => u.id === readOnlyUserId)!;
    assert.equal(roUser.doit_changer_mdp, 1);
  });

  it('émet des cookies HttpOnly persistants sur refresh, protège contre CSRF et révoque au logout', async () => {
    const cookieAdminId = store.nextId('utilisateurs');
    const cookieAdminPwd = 'CookieAdmin#2026';
    store.utilisateurs.push({
      id: cookieAdminId,
      username: 'cookie_admin_test',
      nom_complet: 'Admin Cookie Test',
      password_hash: hashPassword(cookieAdminPwd),
      role: 'admin',
      actif: 1,
      doit_changer_mdp: 0,
      date_creation: '2026-01-01 00:00:00',
      cree_par: 'test',
    });

    try {
      // 1. Login sous HTTPS proxy -> cookie HttpOnly; Secure; SameSite=None; Partitioned
      const loginRes = await fetch(base + '/api/portal/auth/login-admin', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-Proto': 'https',
        },
        body: JSON.stringify({
          username: 'cookie_admin_test',
          password: cookieAdminPwd,
        }),
      });
      assert.equal(loginRes.status, 200);
      const setCookie = loginRes.headers.get('set-cookie') || '';
      assert.ok(setCookie.includes('gs_admin_token='), 'Cookie gs_admin_token absent');
      assert.ok(setCookie.includes('HttpOnly'), 'Attribut HttpOnly manquant');
      assert.ok(setCookie.includes('Secure'), 'Attribut Secure manquant sous HTTPS');
      assert.ok(setCookie.includes('SameSite=None'), 'Attribut SameSite=None manquant sous HTTPS');
      assert.ok(setCookie.includes('Partitioned'), 'Attribut Partitioned manquant sous HTTPS');

      const cookiePair = setCookie.split(';')[0];

      // 2. Restauration de session après actualisation (sans Bearer)
      const sessionRes = await fetch(base + '/api/portal/auth/session?mode=bureau', {
        headers: { Cookie: cookiePair },
      });
      assert.equal(sessionRes.status, 200);
      const sessionJson = (await sessionRes.json()) as any;
      assert.equal(sessionJson.authenticated, true);
      assert.equal(sessionJson.kind, 'admin');
      assert.equal(sessionJson.username, 'cookie_admin_test');

      // 3. Accès route protégée via cookie seul
      const meRes = await fetch(base + '/api/bureau/me', {
        headers: { Cookie: cookiePair },
      });
      assert.equal(meRes.status, 200);

      // 4. Mutation via cookie sans Origin ni X-Requested-With -> bloquée (403 CSRF)
      const csrfFailRes = await fetch(base + '/api/bureau/clients', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookiePair,
        },
        body: JSON.stringify({ nom: 'Client CSRF Bloqué' }),
      });
      assert.equal(csrfFailRes.status, 403);

      // 5. Mutation via cookie avec X-Requested-With seul -> bloquée (403 CSRF) : X-Requested-With ne suffit plus
      const csrfXrwRes = await fetch(base + '/api/bureau/clients', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookiePair,
          'X-Requested-With': 'GestStock',
        },
        body: JSON.stringify({}),
      });
      assert.equal(csrfXrwRes.status, 403, 'X-Requested-With seul ne doit plus suffire');

      // 5b. Mutation via cookie avec Origin valide -> autorisée (erreur métier 400 si champ manquant, mais pas 401/403)
      const csrfOkRes = await fetch(base + '/api/bureau/clients', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookiePair,
          Origin: 'http://localhost:3000',
        },
        body: JSON.stringify({}),
      });
      assert.notEqual(csrfOkRes.status, 401);
      assert.notEqual(csrfOkRes.status, 403);

      // 6. Déconnexion via cookie -> révocation + effacement du cookie
      const logoutRes = await fetch(base + '/api/portal/auth/logout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookiePair,
          Origin: 'http://localhost:3000',
        },
        body: JSON.stringify({ mode: 'bureau' }),
      });
      assert.equal(logoutRes.status, 200);
      const clearCookie = logoutRes.headers.get('set-cookie') || '';
      assert.ok(clearCookie.includes('Max-Age=0'), 'Le cookie doit être expiré au logout');

      // 7. Ancien cookie rejeté après logout
      const afterLogoutSession = await fetch(
        base + '/api/portal/auth/session?mode=bureau',
        { headers: { Cookie: cookiePair } }
      );
      assert.equal(((await afterLogoutSession.json()) as any).authenticated, false);

      const afterLogoutMe = await fetch(base + '/api/bureau/me', {
        headers: { Cookie: cookiePair },
      });
      assert.equal(afterLogoutMe.status, 401);
    } finally {
      store.utilisateurs = store.utilisateurs.filter((u) => u.id !== cookieAdminId);
    }
  });
});

/* ========================================================================
   F) TESTS 2FA TOTP (RFC 6238)
   ======================================================================== */

describe('F. Authentification à deux facteurs (2FA TOTP)', () => {
  let base: string;
  let adminToken: string;
  let adminUserId: number;
  let totpServer: Server | null = null;

  before(async () => {
    const app = express();
    app.use(express.json());
    app.use('/api/bureau', bureauRouter);
    app.use('/api/portal', portalRouter);

    totpServer = await new Promise<Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    base = `http://127.0.0.1:${(totpServer.address() as AddressInfo).port}`;

    // Créer un utilisateur admin de test pour 2FA
    const admin = store.utilisateurs.find((u) => u.role === 'admin')!;
    admin.doit_changer_mdp = 0;
    adminToken = createAdminToken(admin.id, admin.username, empreinteMotDePasse(admin.password_hash));
    adminUserId = admin.id;
  });

  after(() => {
    if (totpServer) {
      totpServer.close();
    }
    // Nettoyer l'utilisateur de test 2FA si créé
  });

  it('F1. generateTotpSecret produit un secret base32 valide (32 chars)', () => {
    const secret = generateTotpSecret();
    assert.equal(typeof secret, 'string');
    assert.equal(secret.length, 32);
    assert.match(secret, /^[A-Z2-7]+$/);
  });

  it('F2. verifyTotpCode valide un code TOTP correct et rejette un code invalide', async () => {
    const secret = generateTotpSecret();
    const nowStep = Math.floor(Date.now() / 1000 / 30);
    const code = await computeTotpCodeForTest(secret, nowStep);
    const valid = verifyTotpCode(secret, code);
    assert.equal(valid.valid, true);
    assert.ok(valid.timeStep !== undefined);
    const invalid = verifyTotpCode(secret, '000000');
    assert.equal(invalid.valid, false);
  });

  it('F3. buildTotpUri génère une URI otpauth:// compatible', () => {
    const secret = 'JBSWY3DPEHPK3PXP';
    const uri = buildTotpUri(secret, 'testuser');
    assert.ok(uri.startsWith('otpauth://totp/'));
    assert.ok(uri.includes('secret=JBSWY3DPEHPK3PXP'));
    assert.ok(uri.includes('issuer='));
    assert.ok(uri.includes('algorithm=SHA1'));
    assert.ok(uri.includes('digits=6'));
    assert.ok(uri.includes('period=30'));
  });

  it('F4. encryptTotpSecret / decryptTotpSecret : round-trip correct', () => {
    const secret = generateTotpSecret();
    const encrypted = encryptTotpSecret(secret);
    assert.equal(typeof encrypted, 'string');
    assert.ok(encrypted.length > 0);
    const decrypted = decryptTotpSecret(encrypted);
    assert.equal(decrypted, secret);
  });

  it('F5. decryptTotpSecret retourne null sur donnée corrompue', () => {
    const decrypted = decryptTotpSecret('invalid-base64-data');
    assert.equal(decrypted, null);
  });

  it('F6. generateBackupCodes produit des codes uniques alphanumériques', () => {
    const codes = generateBackupCodes(8);
    assert.equal(codes.length, 8);
    for (const c of codes) {
      assert.equal(c.length, 8);
      assert.match(c, /^[A-Z0-9]+$/);
    }
    // Vérifier unicité
    const uniq = new Set(codes);
    assert.equal(uniq.size, 8);
  });

  it('F7. hashBackupCode / verifyBackupCode : hash bcrypt + vérification', async () => {
    const code = 'ABC123XY';
    const hash = await hashBackupCode(code);
    assert.ok(hash.startsWith('$2b$') || hash.startsWith('$2a$') || hash.startsWith('$2y$'));
    const valid = await verifyBackupCode(code, [hash]);
    assert.equal(valid.valid, true);
    assert.equal(valid.index, 0);
    const invalid = await verifyBackupCode('WRONG', [hash]);
    assert.equal(invalid.valid, false);
  });

  it('F8. verifyBackupCode marque le code comme utilisé (index retourné)', async () => {
    const codes = ['CODE1111', 'CODE2222', 'CODE3333'];
    const hashes = await Promise.all(codes.map((c) => hashBackupCode(c)));
    const r1 = await verifyBackupCode('CODE2222', hashes);
    assert.equal(r1.valid, true);
    assert.equal(r1.index, 1);
    // Après utilisation, le code ne doit plus valider
    const r2 = await verifyBackupCode('CODE2222', hashes.filter((_, i) => i !== 1));
    assert.equal(r2.valid, false);
  });

  it('F9. create2FAPendingToken / verify2FAPendingToken : token court avec purpose distinct', () => {
    const token = create2FAPendingToken(42, 'testuser');
    const payload = verify2FAPendingToken(token);
    assert.ok(payload !== null);
    assert.equal(payload!.sub, '42');
    assert.equal(payload!.username, 'testuser');
    assert.equal(payload!.purpose, '2fa_pending');
    // Token 2fa_pending ne doit pas passer pour un token admin normal
    const adminPayload = decodeAdminToken(token);
    assert.equal(adminPayload, null);
  });

  it('F10. verify2FAPendingToken rejette token expiré / purpose incorrect', async () => {
    // Token avec purpose incorrect
    const { default: jwt } = await import('jsonwebtoken');
    const { SECRET_KEY } = await import('./config.ts');
    const badToken = jwt.sign({ sub: '1', username: 'x', purpose: 'wrong' }, SECRET_KEY, { expiresIn: '5m' });
    assert.equal(verify2FAPendingToken(badToken), null);
  });
});

// Helper pour générer un code TOTP dans le test (copie de la logique interne)
async function computeTotpCodeForTest(secretBase32: string, timeStep: number): Promise<string> {
  const { createHmac } = await import('node:crypto');
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const lookup: Record<string, number> = {};
  for (let i = 0; i < alphabet.length; i++) lookup[alphabet[i]] = i;
  const clean = secretBase32.replace(/[^A-Z2-7]/gi, '').toUpperCase();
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
  const key = Buffer.from(out);
  const msg = Buffer.alloc(8);
  msg.writeUInt32BE(0, 0);
  msg.writeUInt32BE(timeStep, 4);
  const hmac = createHmac('sha1', key).update(msg).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code = ((hmac[offset] & 0x7f) << 24 |
    (hmac[offset + 1] & 0xff) << 16 |
    (hmac[offset + 2] & 0xff) << 8 |
    (hmac[offset + 3] & 0xff)) % 1000000;
  return String(code).padStart(6, '0');
}
