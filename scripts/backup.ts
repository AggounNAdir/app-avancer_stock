/**
 * Sauvegarde PostgreSQL.
 *   node --import tsx scripts/backup.ts            → une sauvegarde puis sortie (code ≠ 0 si échec)
 *   node --import tsx scripts/backup.ts --daemon   → boucle quotidienne (BACKUP_HOUR, défaut 02)
 *   node --import tsx scripts/backup.ts --verify   → sauvegarde puis test de restauration
 */
import 'dotenv/config';
import { creerSauvegarde, verifierRestauration } from '../src/server/backup.ts';

const args = new Set(process.argv.slice(2));

async function une(): Promise<void> {
  const r = await creerSauvegarde();
  console.log(
    `[sauvegarde] OK ${r.fichier} (${r.tailleOctets} o, ${r.chiffre ? 'chiffrée' : 'NON chiffrée'}, ` +
      `hors serveur : ${r.horsServeur ? 'oui' : 'NON'}, supprimées : ${r.supprimees.length})`
  );
  if (args.has('--verify')) {
    const n = await verifierRestauration(r.fichier);
    console.log('[sauvegarde] Test de restauration OK :', n);
  }
}

function msJusquA(heure: number): number {
  const n = new Date();
  const c = new Date(n);
  c.setHours(heure, 0, 0, 0);
  if (c <= n) c.setDate(c.getDate() + 1);
  return c.getTime() - n.getTime();
}

if (args.has('--daemon')) {
  const heure = Number(process.env.BACKUP_HOUR || 2);
  const boucle = async () => {
    const attente = msJusquA(heure);
    console.log(`[sauvegarde] Prochaine sauvegarde dans ${Math.round(attente / 60000)} min.`);
    await new Promise((r) => setTimeout(r, attente));
    try {
      await une();
      // Test de restauration hebdomadaire (dimanche)
      if (new Date().getDay() === 0) {
        const { etatSauvegardes } = await import('../src/server/backupStatus.ts');
        const f = etatSauvegardes().fichier;
        if (f) {
          const path = await import('node:path');
          const { BACKUP_DIR } = await import('../src/server/backupStatus.ts');
          const n = await verifierRestauration(path.join(BACKUP_DIR, f));
          console.log('[sauvegarde] Test de restauration hebdomadaire OK :', n);
        }
      }
    } catch (e) {
      console.error('[sauvegarde] ÉCHEC :', (e as Error).message);
    }
    void boucle();
  };
  if (process.env.BACKUP_ON_START === 'true') {
    une().catch((e) => console.error('[sauvegarde] ÉCHEC :', e.message)).finally(() => void boucle());
  } else {
    void boucle();
  }
} else {
  une().catch((e) => {
    console.error('[sauvegarde] ÉCHEC :', e.message);
    process.exit(1);
  });
}
