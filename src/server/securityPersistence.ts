import { getPool } from './db/postgres.ts';
import { chargerEtatSecurite, setSecurityPersistence } from './security.ts';

type Op =
  | { t: 'revoke'; digest: string; expMs: number }
  | { t: 'attempt'; cle: string; tsMs: number }
  | { t: 'clear'; cle: string };

let queue: Op[] = [];
let flushing = false;
let timer: NodeJS.Timeout | null = null;

async function flush(): Promise<void> {
  if (flushing || queue.length === 0) return;
  const pool = getPool();
  if (!pool) {
    queue = [];
    return;
  }
  flushing = true;
  const batch = queue;
  queue = [];
  try {
    for (const op of batch) {
      if (op.t === 'revoke') {
        await pool.query(
          `INSERT INTO jwt_revoques (digest, expire_le) VALUES ($1, to_timestamp($2 / 1000.0))
           ON CONFLICT (digest) DO NOTHING`,
          [op.digest, op.expMs]
        );
      } else if (op.t === 'attempt') {
        await pool.query(
          `INSERT INTO tentatives_connexion (cle, ts) VALUES ($1, to_timestamp($2 / 1000.0))`,
          [op.cle, op.tsMs]
        );
      } else {
        await pool.query(`DELETE FROM tentatives_connexion WHERE cle = $1`, [op.cle]);
      }
    }
  } catch (err) {
    console.error('[sécurité] Échec de persistance (remise en file):', (err as Error).message);
    queue = batch.concat(queue).slice(-5000);
  } finally {
    flushing = false;
  }
}

function planifier(): void {
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    void flush();
  }, 100);
  timer.unref?.();
}

/** À appeler une fois PostgreSQL prêt et les migrations appliquées. */
export async function activerPersistanceSecurite(): Promise<void> {
  const pool = getPool();
  if (!pool) return;
  await pool.query(`DELETE FROM jwt_revoques WHERE expire_le < now()`);
  await pool.query(`DELETE FROM tentatives_connexion WHERE ts < now() - interval '15 minutes'`);
  const rev = await pool.query(
    `SELECT digest, (extract(epoch FROM expire_le) * 1000)::float8 AS exp_ms FROM jwt_revoques`
  );
  const tent = await pool.query(
    `SELECT cle, (extract(epoch FROM ts) * 1000)::float8 AS ts_ms FROM tentatives_connexion`
  );
  chargerEtatSecurite(
    rev.rows.map((r) => ({ digest: r.digest, expMs: Number(r.exp_ms) })),
    tent.rows.map((r) => ({ cle: r.cle, tsMs: Number(r.ts_ms) }))
  );
  setSecurityPersistence({
    onRevoke: (digest, expMs) => {
      queue.push({ t: 'revoke', digest, expMs });
      planifier();
    },
    onAttempt: (cle, tsMs) => {
      queue.push({ t: 'attempt', cle, tsMs });
      planifier();
    },
    onClear: (cle) => {
      queue.push({ t: 'clear', cle });
      planifier();
    },
  });
  console.log(
    `[sécurité] Persistance active : ${rev.rowCount} jeton(s) révoqué(s), ${tent.rowCount} tentative(s) rechargés.`
  );
}

export async function viderFileSecurite(): Promise<void> {
  await flush();
}
