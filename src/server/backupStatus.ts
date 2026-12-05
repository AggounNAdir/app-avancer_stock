import fs from 'node:fs';
import path from 'node:path';

export const BACKUP_DIR = path.resolve(process.env.BACKUP_DIR || 'backups');
export const BACKUP_STATUS_FILE = path.join(BACKUP_DIR, 'status.json');

export interface EtatSauvegardes {
  configuree: boolean;
  dernierSucces: string | null;
  dernierEchec: string | null;
  fichier: string | null;
  ageSecondes: number | null;
  alerte: boolean;
  raison?: string;
}

/** Lit l'état écrit par le job de sauvegarde (sans dépendance à pg_dump côté serveur web). */
export function etatSauvegardes(): EtatSauvegardes {
  const configuree = (process.env.BACKUP_ENABLED || '').trim().toLowerCase() === 'true';
  const maxHeures = Number(process.env.BACKUP_MAX_AGE_HOURS || 30);
  let st: any = null;
  try {
    st = JSON.parse(fs.readFileSync(BACKUP_STATUS_FILE, 'utf-8'));
  } catch {
    // aucun état
  }
  const succes: string | null = st?.dernier_succes ?? null;
  const echec: string | null = st?.dernier_echec ?? null;
  const age = succes ? (Date.now() - new Date(succes).getTime()) / 1000 : null;
  let alerte = false;
  let raison: string | undefined;
  if (configuree) {
    if (age === null) {
      alerte = true;
      raison = 'Aucune sauvegarde réussie enregistrée';
    } else if (age > maxHeures * 3600) {
      alerte = true;
      raison = `Dernière sauvegarde réussie il y a plus de ${maxHeures} h`;
    }
  }
  return {
    configuree,
    dernierSucces: succes,
    dernierEchec: echec,
    fichier: st?.fichier ?? null,
    ageSecondes: age,
    alerte,
    raison,
  };
}
