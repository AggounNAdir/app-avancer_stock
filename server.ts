import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { CORS_ORIGINS, PORT } from './src/server/config.ts';
import { initPostgresStore, syncStoreToPostgres } from './src/server/db/postgres.ts';
import { portalRouter } from './src/server/routes/portalApi.ts';
import { bureauRouter } from './src/server/routes/bureauApi.ts';
import { StockInsuffisantError } from './src/server/stock.ts';
import {
  NumerotationDepasseeError,
  suiviNumerosMiddleware,
} from './src/server/numerotation.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isProd = process.env.NODE_ENV === 'production';

async function startServer() {
  await initPostgresStore();

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=(self)'
    );
    next();
  });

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
  app.use(express.json({ limit: '25mb' }));

  app.use((req, res, next) => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
      res.on('finish', () => {
        if (res.statusCode < 400) {
          syncStoreToPostgres().catch((err) => {
            console.error('[postgres] Échec de synchronisation asynchrone:', err);
          });
        }
      });
    }
    next();
  });

  // Numérotation sans trou : les numéros alloués par une requête en échec sont rendus.
  app.use('/api', suiviNumerosMiddleware);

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

  app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `[Gestion de Stock] Serveur démarré sur http://0.0.0.0:${PORT}`
    );
  });
}

startServer().catch((err) => {
  console.error('Erreur démarrage serveur:', err);
  process.exit(1);
});
