import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { CORS_ORIGINS, PORT } from './src/server/config.ts';
import {
  getPool,
  initPostgresStore,
  isPostgresActive,
  libererPostgres,
  syncStoreToPostgres,
} from './src/server/db/postgres.ts';
import { activerPersistanceSecurite, viderFileSecurite } from './src/server/securityPersistence.ts';
import {
  limiteGlobale,
  metriquesExtra,
  rendreMetriques,
  requestObservability,
} from './src/server/observability.ts';
import { etatSauvegardes } from './src/server/backupStatus.ts';
import { chargerPeriodes } from './src/server/periodes.ts';
import { attendreRechargement, mutationsTransactionnelles, nbEcrituresEnAttente } from './src/server/mutations.ts';
import { portalRouter } from './src/server/routes/portalApi.ts';
import { bureauRouter } from './src/server/routes/bureauApi.ts';
import { licenseRouter, licenseGuard, loadLicenseFromDatabase, startLicensePeriodicCheck } from './src/server/routes/licenseApi.ts';
import { licenseServiceRouter } from './src/server/routes/licenseServiceApi.ts';
import { StockInsuffisantError } from './src/server/stock.ts';
import {
  NumerotationDepasseeError,
  suiviNumerosMiddleware,
} from './src/server/numerotation.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isProd = process.env.NODE_ENV === 'production';

async function startServer() {
  await initPostgresStore();
  await activerPersistanceSecurite();
  await chargerPeriodes();
  await loadLicenseFromDatabase();

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(requestObservability);

  // CSP stricte en production uniquement (le serveur de dev Vite injecte des scripts inline / HMR).
  const CSP = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://*.tile.openstreetmap.org https://*.basemaps.cartocdn.com",
    "font-src 'self' data:",
    "connect-src 'self'",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=(self)'
    );
    if (isProd) res.setHeader('Content-Security-Policy', CSP);
    // HSTS uniquement derrière HTTPS (proxy inverse : X-Forwarded-Proto) pour ne pas verrouiller un accès HTTP local.
    const https = req.secure || req.headers['x-forwarded-proto'] === 'https';
    if (isProd && https) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  // --- Supervision : sonde de vivacité, de disponibilité et métriques Prometheus ---
  app.get('/health/live', (_req, res) => {
    res.json({ status: 'ok' });
  });
  app.get('/health/ready', async (_req, res) => {
    const checks: Record<string, unknown> = {};
    let ok = true;
    const pool = getPool();
    if (pool) {
      const t0 = Date.now();
      try {
        await pool.query('SELECT 1');
        checks.postgres = { ok: true, ms: Date.now() - t0 };
      } catch (err) {
        ok = false;
        checks.postgres = { ok: false, erreur: (err as Error).message };
      }
    } else {
      checks.postgres = { ok: !isProd, mode: 'memoire' };
      if (isProd) ok = false;
    }
    const sauv = etatSauvegardes();
    checks.sauvegarde = sauv;
    if (sauv.alerte) ok = false;
    res.status(ok ? 200 : 503).json({ status: ok ? 'ok' : 'degraded', checks });
  });
  app.get('/metrics', (req, res) => {
    const token = (process.env.METRICS_TOKEN || '').trim();
    if (isProd && !token) {
      res.status(404).end();
      return;
    }
    const fourni = Buffer.from(String(req.headers.authorization || ''));
    const attendu = Buffer.from(`Bearer ${token}`);
    if (
      token &&
      (fourni.length !== attendu.length ||
        !crypto.timingSafeEqual(fourni, attendu))
    ) {
      res.status(401).end();
      return;
    }
    res.type('text/plain; version=0.0.4').send(rendreMetriques());
  });
  metriquesExtra.set('app_backup_age_seconds', () => etatSauvegardes().ageSecondes ?? -1);
  metriquesExtra.set('app_ecritures_en_attente', () => nbEcrituresEnAttente());
  metriquesExtra.set('app_postgres_active', () => (isPostgresActive() ? 1 : 0));

  // Protection globale contre les abus (par IP) ; configurable.
  app.use(
    '/api',
    limiteGlobale(
      Number(process.env.RATE_LIMIT_MAX || 600),
      Number(process.env.RATE_LIMIT_WINDOW_MS || 60_000)
    )
  );

  app.use(
    cors((req, cb) => {
      const origin = req.headers.origin;
      const hostHeader = String(
        req.headers['x-forwarded-host'] || req.headers.host || ''
      )
        .split(',')[0]
        .trim()
        .toLowerCase();
      let sameOrigin = false;
      if (origin && hostHeader) {
        try {
          sameOrigin = new URL(origin).host.toLowerCase() === hostHeader;
        } catch {
          sameOrigin = false;
        }
      }
      if (!origin || sameOrigin || CORS_ORIGINS.includes(origin)) {
        cb(null, { origin: true, credentials: true });
      } else {
        cb(new Error('Origine non autorisée par CORS'));
      }
    })
  );
  const jsonPetit = express.json({ limit: '2mb' });
  // Corps plus volumineux pour les routes d’import/sauvegarde (logos, Excel, snapshots JSON).
  const jsonGros = express.json({ limit: '25mb' });
  const estRouteGrosse = (p: string) =>
    p.startsWith('/api/bureau/produits/importer') ||
    p.startsWith('/api/bureau/systeme/sauvegardes') ||
    p.startsWith('/api/bureau/systeme/restaurer');
  app.use((req, res, next) => {
    if (estRouteGrosse(req.originalUrl || req.url)) {
      jsonGros(req, res, next);
    } else {
      jsonPetit(req, res, next);
    }
  });

  // Écritures atomiques : sérialisées, validées en base AVANT la réponse, annulées en cas d'échec.
  app.use(attendreRechargement);
  app.use(mutationsTransactionnelles);

  // Numérotation sans trou : les numéros alloués par une requête en échec sont rendus.
  app.use('/api', suiviNumerosMiddleware);

  // License routes (no license check required for activation)
  app.use('/api/licenses', licenseServiceRouter);
  app.use('/api/license', licenseRouter);

  // License guard for protected routes
  app.use('/api/bureau', licenseGuard);
  app.use('/api/portal', licenseGuard);

  // Bureau desktop-migrated API
  app.use('/api/bureau', bureauRouter);

  // Portal & Mobile API (available under /api/portal and at root for FastAPI compatibility)
  app.use('/api/portal', portalRouter);
  app.use((req, res, next) => {
    const spaPaths = ['/bureau', '/admin', '/client', '/portail', '/portail-client'];
    const isSpaPath = req.method === 'GET' && spaPaths.some((p) => req.path === p || req.path.startsWith(`${p}/`));
    const wantsHtml =
      req.method === 'GET' &&
      !req.path.startsWith('/health') &&
      !req.headers.authorization &&
      (isSpaPath || (req.headers.accept || '').includes('text/html'));
    if (wantsHtml) {
      next();
      return;
    }
    portalRouter(req, res, next);
  });

  const isBureauPath = (reqPath: string) =>
    reqPath === '/bureau' ||
    reqPath.startsWith('/bureau/') ||
    reqPath === '/admin' ||
    reqPath.startsWith('/admin/');

  const applyBureauManifest = (html: string, reqPath: string) => {
    if (!isBureauPath(reqPath)) return html;
    let out = html
      .replace(/href="\/manifest\.webmanifest"/g, 'href="/bureau-manifest.webmanifest"')
      .replace(/<title>.*?<\/title>/, '<title>GestStock Bureau — Administration &amp; Gestion</title>')
      .replace(
        /<meta name="apple-mobile-web-app-title" content="[^"]*"\s*\/?>/,
        '<meta name="apple-mobile-web-app-title" content="GestStock Bureau" />'
      );
    if (!out.includes('bureau-manifest.webmanifest')) {
      out = out.replace(
        '</head>',
        '  <link rel="manifest" href="/bureau-manifest.webmanifest" />\n  </head>'
      );
    }
    return out;
  };

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.get(['/bureau', '/bureau/*', '/admin', '/admin/*'], async (req, res, next) => {
      try {
        const rawHtml = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf-8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
        const finalHtml = applyBureauManifest(transformed, req.path);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(finalHtml);
      } catch (err) {
        next(err);
      }
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res) => {
      const idx = path.join(distDir, 'index.html');
      if (fs.existsSync(idx)) {
        if (isBureauPath(req.path)) {
          const rawHtml = fs.readFileSync(idx, 'utf-8');
          res.status(200).set({ 'Content-Type': 'text/html' }).send(applyBureauManifest(rawHtml, req.path));
          return;
        }
        res.sendFile(idx);
      } else {
        res.status(404).send('Build introuvable. Exécutez npm run build.');
      }
    });
  }

  // Filet de sécurité : une rupture de stock détectée tardivement devient un 409 structuré.
  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (err instanceof StockInsuffisantError || err instanceof NumerotationDepasseeError) {
        res.status(409).json(err.toJSON());
        return;
      }
      next(err);
    }
  );

  // Journal des erreurs inattendues avec identifiant de corrélation.
  app.use(
    (
      err: any,
      req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      console.error(
        JSON.stringify({
          niveau: 'error',
          requestId: (req as any).requestId,
          route: req.originalUrl,
          message: err?.message || String(err),
        })
      );
      if (res.headersSent) return;
      res.status(err?.status || 500).json({
        detail: 'Erreur interne du serveur',
        requestId: (req as any).requestId,
      });
    }
  );

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `[Gestion de Stock] Serveur démarré sur http://0.0.0.0:${PORT}`
    );
  });

  // Start periodic license check
  startLicensePeriodicCheck();

  // Arrêt propre : on termine les requêtes, on vide les files d'écriture, on rend le verrou PostgreSQL.
  let arret = false;
  const arreter = async (signal: string) => {
    if (arret) return;
    arret = true;
    console.log(`[arrêt] ${signal} reçu — arrêt propre.`);
    const force = setTimeout(() => process.exit(1), 15_000);
    force.unref?.();
    server.close();
    try {
      await syncStoreToPostgres();
      await viderFileSecurite();
      await libererPostgres();
    } finally {
      process.exit(0);
    }
  };
  process.on('SIGTERM', () => void arreter('SIGTERM'));
  process.on('SIGINT', () => void arreter('SIGINT'));
}

startServer().catch((err) => {
  console.error('Erreur démarrage serveur:', err);
  process.exit(1);
});
