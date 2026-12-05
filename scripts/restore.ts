/**
 * Restauration : node --import tsx scripts/restore.ts <fichier.dump[.enc]> [--target <base>] [--verify-only]
 * Par défaut restaure dans PGDATABASE (ARRÊTEZ l'application avant !). --verify-only teste dans une base jetable.
 */
import 'dotenv/config';
import { connDepuisEnv, restaurerSauvegarde, verifierRestauration } from '../src/server/backup.ts';

const argv = process.argv.slice(2);
const fichier = argv.find((a) => !a.startsWith('--') && argv[argv.indexOf(a) - 1] !== '--target');
if (!fichier) {
  console.error('Usage : restore.ts <fichier> [--target <base>] [--verify-only]');
  process.exit(2);
}
try {
  if (argv.includes('--verify-only')) {
    console.log('Restauration de contrôle OK :', await verifierRestauration(fichier));
  } else {
    const conn = connDepuisEnv();
    const i = argv.indexOf('--target');
    if (i >= 0) conn.database = argv[i + 1];
    console.log(`Restauration dans "${conn.database}"…`);
    await restaurerSauvegarde(fichier, conn);
    console.log('Restauration terminée. Redémarrez l\'application.');
  }
} catch (e) {
  console.error('ÉCHEC :', (e as Error).message);
  process.exit(1);
}
