import type { Caisse, MouvementCaisse, SessionCaisse } from './store.ts';
import { store } from './store.ts';

const r2 = (n: number) => Number(Number(n || 0).toFixed(2));

export function getCaisseDefautId(): number {
  const defaut =
    store.caisses.find((c) => c.est_defaut === 1 && c.actif === 1) ||
    store.caisses.find((c) => c.actif === 1) ||
    store.caisses[0];
  return defaut?.id ?? 1;
}

export function resolveCaisseId(caisseId?: number | null): number {
  if (caisseId != null && Number(caisseId) > 0) {
    const found = store.caisses.find((c) => c.id === Number(caisseId));
    if (found) return found.id;
  }
  return getCaisseDefautId();
}

export function getCaisseById(caisseId?: number | null): Caisse | undefined {
  const id = resolveCaisseId(caisseId);
  return store.caisses.find((c) => c.id === id);
}

export function getCaisseNom(caisseId?: number | null): string {
  return getCaisseById(caisseId)?.nom ?? 'Caisse Principale';
}

export function getSessionOuverte(caisseId: number): SessionCaisse | undefined {
  return store.sessions_caisse.find(
    (s) => s.caisse_id === caisseId && s.statut === 'Ouverte'
  );
}

export function enregistrerMouvementCaisse(params: {
  caisse_id?: number | null;
  sens: 'ENTREE' | 'SORTIE';
  type_operation: string;
  montant: number;
  droit_timbre?: number;
  mode?: string;
  document_type?: string | null;
  document_id?: number | null;
  document_numero?: string | null;
  tiers_nom?: string | null;
  motif?: string | null;
  utilisateur?: string;
  date_mouvement?: string;
}): MouvementCaisse | null {
  const montant = r2(Math.abs(Number(params.montant || 0)));
  if (montant <= 0) return null;

  const caisse = getCaisseById(params.caisse_id);
  if (!caisse) return null;

  const session = getSessionOuverte(caisse.id);
  const soldeAvant = r2(caisse.solde_actuel);
  const delta = params.sens === 'ENTREE' ? montant : -montant;
  const soldeApres = r2(soldeAvant + delta);

  caisse.solde_actuel = soldeApres;

  if (session) {
    if (params.sens === 'ENTREE') {
      session.total_entrees = r2(session.total_entrees + montant);
    } else {
      session.total_sorties = r2(session.total_sorties + montant);
    }
    session.solde_theorique = r2(
      session.fond_initial + session.total_entrees - session.total_sorties
    );
  }

  const nowTs =
    params.date_mouvement ||
    new Date().toISOString().replace('T', ' ').slice(0, 19);

  const mvt: MouvementCaisse = {
    id: store.nextId('mouvements_caisse'),
    date_mouvement: nowTs,
    caisse_id: caisse.id,
    session_caisse_id: session?.id ?? null,
    sens: params.sens,
    type_operation: params.type_operation,
    montant,
    droit_timbre: r2(Math.max(0, Number(params.droit_timbre || 0))),
    solde_avant: soldeAvant,
    solde_apres: soldeApres,
    mode: params.mode || 'Espèces',
    document_type: params.document_type ?? null,
    document_id: params.document_id ?? null,
    document_numero: params.document_numero ?? null,
    tiers_nom: params.tiers_nom ?? null,
    motif: params.motif ?? null,
    utilisateur: params.utilisateur || 'Système',
  };
  store.mouvements_caisse.push(mvt);
  return mvt;
}
