import type { NextFunction, Request, Response } from 'express';
import { contexteRequete, utilisateurCourant } from './contexteRequete.ts';
import { store } from './store.ts';
import {
  annulerModificationsNonValidees,
  commitStore,
  etatModifie,
  isPostgresActive,
} from './db/postgres.ts';

/**
 * Chaque requête d'écriture est une unité atomique :
 *   1. les écritures sont sérialisées (une seule requête modifie l'état à la fois) ;
 *   2. la réponse n'est envoyée qu'APRÈS la validation (COMMIT) en base ;
 *   3. si la validation échoue, ou si la requête se termine en erreur après avoir modifié l'état,
 *      la mémoire est rechargée depuis la base : tout ou rien.
 */

const METHODES_ECRITURE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const DELAI_MAX_MS = Number(process.env.MUTATION_TIMEOUT_MS || 60_000);

class Verrou {
  private queue: Array<() => void> = [];
  private pris = false;
  acquerir(): Promise<void> {
    if (!this.pris) {
      this.pris = true;
      return Promise.resolve();
    }
    return new Promise((resolve) => this.queue.push(resolve));
  }
  liberer(): void {
    const next = this.queue.shift();
    if (next) next();
    else this.pris = false;
  }
  get enAttente(): number {
    return this.queue.length;
  }
}

const verrou = new Verrou();

/** Barrière : pendant un rechargement, toutes les requêtes attendent (pas de lecture d'un état à moitié rechargé). */
let barriere: Promise<void> | null = null;

async function recharger(): Promise<void> {
  if (barriere) return barriere;
  barriere = annulerModificationsNonValidees().finally(() => {
    barriere = null;
  });
  return barriere;
}

export function attendreRechargement(_req: Request, _res: Response, next: NextFunction): void {
  if (barriere) barriere.then(() => next(), () => next());
  else next();
}

export function nbEcrituresEnAttente(): number {
  return verrou.enAttente;
}

export function mutationsTransactionnelles(req: Request, res: Response, next: NextFunction): void {
  if (!METHODES_ECRITURE.has(req.method) || !isPostgresActive()) {
    next();
    return;
  }
  void verrou.acquerir().then(() => {
    const nbAudit0 = store.journal_audit.length;
    let termine = false;
    let expire = false;
    const origEnd = res.end.bind(res) as (...a: unknown[]) => Response;

    const liberer = () => {
      if (termine) return;
      termine = true;
      clearTimeout(garde);
      verrou.liberer();
    };

    // Garde-fou : une requête qui ne répond jamais ne doit pas bloquer toutes les écritures.
    const garde = setTimeout(() => {
      if (termine) return;
      expire = true;
      console.error(JSON.stringify({ niveau: 'error', requestId: (req as any).requestId, message: 'Écriture expirée : état rechargé' }));
      recharger().finally(liberer);
    }, DELAI_MAX_MS);
    garde.unref?.();

    let fini = false;
    (res as any).end = (...args: unknown[]): Response => {
      if (fini) return origEnd(...args);
      fini = true;
      void (async () => {
        try {
          if (expire) {
            res.status(503);
            origEnd(JSON.stringify({ detail: 'Requête expirée, modification annulée.' }));
            return;
          }
          if (res.statusCode >= 400) {
            // Une erreur ne laisse aucune modification de données (annulation complète)…
            // …mais l'audit de l'échec (refus, tentative) est conservé : il doit rester traçable.
            const entrees = store.journal_audit.slice(nbAudit0).map((e) => ({ ...e, hash: null, hash_precedent: null }));
            if (etatModifie(['journal_audit'])) {
              await recharger();
              for (const e of entrees) store.journal_audit.push({ ...e, id: store.nextId('journal_audit') });
            }
            if (entrees.length > 0) {
              try {
                await commitStore();
              } catch (e) {
                console.error('[mutations] Audit de refus non enregistré :', (e as Error).message);
                await recharger();
              }
            }
          } else {
            await commitStore();
          }
          origEnd(...args);
        } catch (err) {
          if ((err as Error).name === 'PeriodeVerrouilleeError') {
            // Refus métier (pas une panne) : modification annulée, message explicite pour l'utilisateur.
            const e = err as Error & { periode?: unknown; table?: string; piece?: string; operation?: string };
            try {
              await recharger();
              // Le refus est tracé dans le journal d'audit (qui a tenté quoi, quand).
              store.journal_audit.push({
                id: store.nextId('journal_audit'),
                date_action: new Date().toISOString(),
                utilisateur: utilisateurCourant(),
                action: 'ECRITURE_REFUSEE_PERIODE',
                cible_type: e.table ?? null,
                cible_id: null,
                details: e.message,
                reussite: 0,
              });
              await commitStore();
            } catch (e2) {
              console.error('[mutations] Rechargement/audit impossible :', (e2 as Error).message);
            }
            if (!res.headersSent) {
              res.status(423);
              res.removeHeader('Content-Length');
              res.removeHeader('Content-Encoding');
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              origEnd(
                JSON.stringify({
                  detail: e.message,
                  periode: e.periode,
                  piece: e.piece,
                  operation: e.operation,
                  requestId: (req as any).requestId,
                })
              );
            } else {
              origEnd();
            }
            return;
          }
          console.error(
            JSON.stringify({
              niveau: 'error',
              requestId: (req as any).requestId,
              route: req.originalUrl,
              message: `Validation en base impossible : ${(err as Error).message}`,
            })
          );
          try {
            await recharger();
          } catch (e2) {
            console.error('[mutations] Rechargement impossible :', (e2 as Error).message);
          }
          if (!res.headersSent) {
            res.status(500);
            res.removeHeader('Content-Length');
            res.removeHeader('Content-Encoding');
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            origEnd(
              JSON.stringify({
                detail: 'Enregistrement impossible : la modification a été annulée. Réessayez.',
                requestId: (req as any).requestId,
              })
            );
          } else {
            origEnd();
          }
        } finally {
          liberer();
        }
      })();
      return res;
    };

    contexteRequete.run({ req }, () => next());
  });
}
