import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

/** Métriques au format texte Prometheus, sans dépendance externe. */
const BUCKETS_S = [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];

interface Hist {
  buckets: number[];
  sum: number;
  count: number;
}

const requetes = new Map<string, number>(); // "METHOD|route|status" -> n
const latences = new Map<string, Hist>(); // "METHOD|route" -> histogramme
const demarrage = Date.now();
let enCours = 0;

export const metriquesExtra = new Map<string, () => number>();

/** Réduit les identifiants pour limiter la cardinalité (/ventes/123 -> /ventes/:id). */
export function normaliserRoute(url: string): string {
  const p = url.split('?')[0];
  return p
    .replace(/\/\d+(?=\/|$)/g, '/:id')
    .replace(/\/[0-9a-f]{8}-[0-9a-f-]{27,}(?=\/|$)/gi, '/:uuid')
    .slice(0, 120);
}

export function enregistrerRequete(method: string, route: string, status: number, secondes: number): void {
  const k = `${method}|${route}|${status}`;
  requetes.set(k, (requetes.get(k) || 0) + 1);
  const hk = `${method}|${route}`;
  let h = latences.get(hk);
  if (!h) {
    h = { buckets: BUCKETS_S.map(() => 0), sum: 0, count: 0 };
    latences.set(hk, h);
  }
  BUCKETS_S.forEach((b, i) => {
    if (secondes <= b) h!.buckets[i]++;
  });
  h.sum += secondes;
  h.count++;
}

export function rendreMetriques(): string {
  const out: string[] = [];
  out.push('# TYPE app_http_requests_total counter');
  for (const [k, n] of requetes) {
    const [m, r, s] = k.split('|');
    out.push(`app_http_requests_total{method="${m}",route="${r}",status="${s}"} ${n}`);
  }
  out.push('# TYPE app_http_request_duration_seconds histogram');
  for (const [k, h] of latences) {
    const [m, r] = k.split('|');
    BUCKETS_S.forEach((b, i) =>
      out.push(`app_http_request_duration_seconds_bucket{method="${m}",route="${r}",le="${b}"} ${h.buckets[i]}`)
    );
    out.push(`app_http_request_duration_seconds_bucket{method="${m}",route="${r}",le="+Inf"} ${h.count}`);
    out.push(`app_http_request_duration_seconds_sum{method="${m}",route="${r}"} ${h.sum}`);
    out.push(`app_http_request_duration_seconds_count{method="${m}",route="${r}"} ${h.count}`);
  }
  out.push('# TYPE app_http_requests_in_flight gauge', `app_http_requests_in_flight ${enCours}`);
  out.push('# TYPE app_uptime_seconds gauge', `app_uptime_seconds ${(Date.now() - demarrage) / 1000}`);
  const mem = process.memoryUsage();
  out.push('# TYPE app_process_resident_memory_bytes gauge', `app_process_resident_memory_bytes ${mem.rss}`);
  out.push('# TYPE app_nodejs_heap_used_bytes gauge', `app_nodejs_heap_used_bytes ${mem.heapUsed}`);
  for (const [name, fn] of metriquesExtra) {
    try {
      out.push(`# TYPE ${name} gauge`, `${name} ${fn()}`);
    } catch {
      // métrique indisponible
    }
  }
  return out.join('\n') + '\n';
}

/** Identifiant de corrélation + journal JSON structuré (une ligne par requête). */
export function requestObservability(req: Request, res: Response, next: NextFunction): void {
  const id = String(req.headers['x-request-id'] || '').slice(0, 64) || crypto.randomUUID();
  res.setHeader('X-Request-Id', id);
  (req as any).requestId = id;
  const t0 = process.hrtime.bigint();
  enCours++;
  res.on('finish', () => {
    enCours--;
    const sec = Number(process.hrtime.bigint() - t0) / 1e9;
    const route = normaliserRoute(req.originalUrl || req.url);
    if (route === '/metrics' || route.startsWith('/health')) return;
    enregistrerRequete(req.method, route, res.statusCode, sec);
    if (res.statusCode >= 500 || sec > 2 || process.env.LOG_REQUESTS === 'true') {
      console.log(
        JSON.stringify({
          niveau: res.statusCode >= 500 ? 'error' : 'info',
          requestId: id,
          method: req.method,
          route,
          status: res.statusCode,
          ms: Math.round(sec * 1000),
          ip: req.ip,
        })
      );
    }
  });
  res.on('close', () => {
    if (!res.writableEnded) enCours = Math.max(0, enCours - 1);
  });
  next();
}

/** Limiteur global par IP (fenêtre glissante) contre les abus ; indépendant du limiteur de connexion. */
const hits = new Map<string, number[]>();
export function limiteGlobale(max: number, fenetreMs: number) {
  const timer = setInterval(() => {
    const cutoff = Date.now() - fenetreMs;
    for (const [k, v] of hits) {
      const r = v.filter((t) => t > cutoff);
      if (r.length) hits.set(k, r);
      else hits.delete(k);
    }
  }, fenetreMs);
  timer.unref?.();
  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const k = req.ip || 'inconnu';
    const arr = (hits.get(k) || []).filter((t) => t > now - fenetreMs);
    if (arr.length >= max) {
      res.setHeader('Retry-After', String(Math.ceil(fenetreMs / 1000)));
      res.status(429).json({ detail: 'Trop de requêtes, réessayez plus tard.' });
      return;
    }
    arr.push(now);
    hits.set(k, arr);
    next();
  };
}
