import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Pool } from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const MIGRATIONS_DIR = path.resolve(__dirname, '../../../migrations');

/** Seules les migrations nommées NNNN_description.sql sont versionnées (ordre lexical). */
const PATTERN = /^(\d{4})_[a-z0-9_\-]+\.sql$/i;

export interface MigrationResult {
  appliquees: string[];
  dejaAppliquees: string[];
}

function checksum(sql: string): string {
  return crypto.createHash('sha256').update(sql).digest('hex');
}

export function listerMigrations(dir = MIGRATIONS_DIR): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => PATTERN.test(f))
    .sort();
}

/**
 * Applique les migrations en attente, chacune dans sa propre transaction,
 * sous verrou consultatif (deux démarrages simultanés ne se marchent pas dessus).
 * Lève une erreur au premier échec : l'application ne doit pas démarrer.
 */
export async function appliquerMigrations(
  pool: Pool,
  dir = MIGRATIONS_DIR
): Promise<MigrationResult> {
  const client = await pool.connect();
  const result: MigrationResult = { appliquees: [], dejaAppliquees: [] };
  try {
    await client.query('SELECT pg_advisory_lock(727001)');
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version     TEXT PRIMARY KEY,
        checksum    TEXT NOT NULL,
        appliquee_le TIMESTAMPTZ NOT NULL DEFAULT now()
      )`);
    const done = new Map<string, string>(
      (await client.query('SELECT version, checksum FROM schema_migrations')).rows.map(
        (r) => [r.version, r.checksum] as [string, string]
      )
    );
    for (const file of listerMigrations(dir)) {
      const sql = fs.readFileSync(path.join(dir, file), 'utf-8');
      const sum = checksum(sql);
      if (done.has(file)) {
        if (done.get(file) !== sum) {
          throw new Error(
            `Migration ${file} modifiée après application (checksum différent). Créez une nouvelle migration.`
          );
        }
        result.dejaAppliquees.push(file);
        continue;
      }
      try {
        await client.query('BEGIN');
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (version, checksum) VALUES ($1, $2)', [
          file,
          sum,
        ]);
        await client.query('COMMIT');
        result.appliquees.push(file);
        console.log(`[migrations] Appliquée : ${file}`);
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw new Error(`Échec de la migration ${file} : ${(err as Error).message}`);
      }
    }
    return result;
  } finally {
    await client.query('SELECT pg_advisory_unlock(727001)').catch(() => {});
    client.release();
  }
}
