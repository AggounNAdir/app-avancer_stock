import express from 'express';
import type { Request, Response } from 'express';
import { getPool } from './db/postgres.ts';
import { store } from './store.ts';
import type { Utilisateur } from './store.ts';
import { verifierChaine } from './auditChain.ts';
import type { EntreeAudit } from './auditChain.ts';

export const auditIntegriteRouter = express.Router();

/** Vérifie la chaîne du journal d'audit (base de données = source de référence). */
auditIntegriteRouter.get('/', async (req: Request, res: Response) => {
  const u = (req as any).adminUser as Utilisateur | undefined;
  if (!u || !['admin', 'comptable'].includes(u.role)) {
    res.status(403).json({ detail: 'Réservé aux administrateurs et comptables.' });
    return;
  }
  try {
    const pool = getPool();
    const entrees: EntreeAudit[] = pool
      ? (await pool.query('SELECT * FROM journal_audit ORDER BY id')).rows
      : (store.journal_audit as EntreeAudit[]);
    res.json({ source: pool ? 'postgresql' : 'memoire', ...verifierChaine(entrees) });
  } catch (err) {
    res.status(500).json({ detail: `Vérification impossible : ${(err as Error).message}` });
  }
});
