import { AsyncLocalStorage } from 'node:async_hooks';
import type { Request } from 'express';

/** Contexte de la requête d'écriture en cours : permet d'attribuer un auteur aux audits automatiques. */
export const contexteRequete = new AsyncLocalStorage<{ req: Request }>();

export function utilisateurCourant(): string {
  const r = contexteRequete.getStore()?.req as any;
  if (r?.adminUser?.username) return String(r.adminUser.username);
  if (r?.client) return `Client ${r.client.code ?? r.client.id}`;
  return 'Système';
}
