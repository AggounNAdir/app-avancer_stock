import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { getPool } from './db/postgres.ts';
import { store } from './store.ts';
import type { Utilisateur } from './store.ts';

export interface PeriodeVerrouillee {
  id: number;
  date_debut: string; // YYYY-MM-DD
  date_fin: string;
  verrouille_par: string;
  verrouille_le: string;
  motif: string | null;
}

let periodes: PeriodeVerrouillee[] = [];
let seq = 1;

const RE_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function dateValide(s: unknown): s is string {
  if (typeof s !== 'string' || !RE_DATE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** Extrait YYYY-MM-DD d'une date ISO ou « YYYY-MM-DD HH:mm:ss » ; null si non reconnue. */
export function jour(v: unknown): string | null {
  if (typeof v !== 'string' || v.length < 10) return null;
  const j = v.slice(0, 10);
  return dateValide(j) ? j : null;
}

export function periodeVerrouilleePour(date: unknown): PeriodeVerrouillee | null {
  const j = jour(date);
  if (!j) return null;
  return periodes.find((p) => j >= p.date_debut && j <= p.date_fin) ?? null;
}

export function listerPeriodes(): PeriodeVerrouillee[] {
  return [...periodes].sort((a, b) => a.date_debut.localeCompare(b.date_debut));
}

export function reinitialiserPeriodes(): void {
  periodes = [];
  seq = 1;
}

export async function chargerPeriodes(): Promise<void> {
  const pool = getPool();
  if (!pool) return;
  const r = await pool.query(
    `SELECT id, to_char(date_debut,'YYYY-MM-DD') AS date_debut, to_char(date_fin,'YYYY-MM-DD') AS date_fin,
            verrouille_par, verrouille_le, motif FROM periodes_verrouillees ORDER BY id`
  );
  periodes = r.rows.map((x) => ({
    id: Number(x.id),
    date_debut: x.date_debut,
    date_fin: x.date_fin,
    verrouille_par: x.verrouille_par,
    verrouille_le: new Date(x.verrouille_le).toISOString(),
    motif: x.motif,
  }));
  seq = periodes.reduce((m, p) => Math.max(m, p.id), 0) + 1;
}

/** Champs de date de pièce portés par les corps de requête d'écriture. */
const CHAMPS_DATE = [
  'date_bon', 'date_document', 'date_vers', 'date_versement',
  'date_facture', 'date_mouvement', 'date_transfert', 'date',
];

/**
 * Refuse (423) toute écriture portant une date de pièce dans une période verrouillée.
 * Limite connue : la modification/annulation d'une pièce existante est contrôlée seulement si
 * la requête rappelle sa date ; le contrôle par identifiant de pièce reste à brancher route par route.
 */
export function verrouilleurPeriodes(req: Request, res: Response, next: NextFunction): void {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
  if (req.path.startsWith('/periodes-verrouillees')) return next();
  const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
  for (const champ of CHAMPS_DATE) {
    const p = periodeVerrouilleePour(body[champ]);
    if (p) {
      res.status(423).json({
        detail: `Période comptable verrouillée du ${p.date_debut} au ${p.date_fin} : écriture refusée.`,
        champ,
        periode: p,
      });
      return;
    }
  }
  next();
}

function auditer(user: string, action: string, id: number | null, details: string): void {
  store.journal_audit.push({
    id: store.nextId('journal_audit'),
    date_action: new Date().toISOString(),
    utilisateur: user,
    action,
    cible_type: 'periode_comptable',
    cible_id: id,
    details,
    reussite: 1,
  } as any);
}

export const periodesRouter = express.Router();

periodesRouter.get('/', (req: Request, res: Response) => {
  const u = (req as any).adminUser as Utilisateur | undefined;
  if (!u || u.role === 'vendeur' || u.role === 'caissier') {
    res.status(403).json({ detail: 'Accès refusé.' });
    return;
  }
  res.json(listerPeriodes());
});

periodesRouter.post('/', async (req: Request, res: Response) => {
  const u = (req as any).adminUser as Utilisateur | undefined;
  if (!u || !['admin', 'comptable'].includes(u.role)) {
    res.status(403).json({ detail: 'Seuls administrateur et comptable peuvent verrouiller une période.' });
    return;
  }
  const { date_debut, date_fin, motif } = req.body || {};
  if (!dateValide(date_debut) || !dateValide(date_fin) || date_fin < date_debut) {
    res.status(422).json({ detail: 'date_debut / date_fin invalides (format AAAA-MM-JJ, fin ≥ début).' });
    return;
  }
  const p: PeriodeVerrouillee = {
    id: seq++,
    date_debut,
    date_fin,
    verrouille_par: u.username,
    verrouille_le: new Date().toISOString(),
    motif: typeof motif === 'string' ? motif.slice(0, 300) : null,
  };
  const pool = getPool();
  try {
    if (pool) {
      const r = await pool.query(
        `INSERT INTO periodes_verrouillees (date_debut, date_fin, verrouille_par, motif)
         VALUES ($1,$2,$3,$4) RETURNING id`,
        [p.date_debut, p.date_fin, p.verrouille_par, p.motif]
      );
      p.id = Number(r.rows[0].id);
      seq = Math.max(seq, p.id + 1);
    }
  } catch (err) {
    res.status(500).json({ detail: `Persistance impossible : ${(err as Error).message}` });
    return;
  }
  periodes.push(p);
  auditer(u.username, 'PERIODE_VERROUILLEE', p.id, `${p.date_debut} → ${p.date_fin}${p.motif ? ` (${p.motif})` : ''}`);
  res.status(201).json(p);
});

periodesRouter.delete('/:id', async (req: Request, res: Response) => {
  const u = (req as any).adminUser as Utilisateur | undefined;
  if (!u || u.role !== 'admin') {
    res.status(403).json({ detail: 'Seul un administrateur peut déverrouiller une période.' });
    return;
  }
  const id = Number(req.params.id);
  const p = periodes.find((x) => x.id === id);
  if (!p) {
    res.status(404).json({ detail: 'Période introuvable.' });
    return;
  }
  const pool = getPool();
  try {
    if (pool) await pool.query('DELETE FROM periodes_verrouillees WHERE id = $1', [id]);
  } catch (err) {
    res.status(500).json({ detail: `Persistance impossible : ${(err as Error).message}` });
    return;
  }
  periodes = periodes.filter((x) => x.id !== id);
  auditer(u.username, 'PERIODE_DEVERROUILLEE', id, `${p.date_debut} → ${p.date_fin}`);
  res.json({ ok: true });
});
