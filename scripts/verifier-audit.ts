/**
 * Vérifie l'intégrité du journal d'audit directement en base.
 *   npm run audit:verify
 * Code de sortie 1 si la chaîne est rompue. Notez « derniere_empreinte » hors du serveur
 * (papier, coffre) : c'est ce qui permet de détecter une troncature de la fin du journal.
 */
import 'dotenv/config';
import pg from 'pg';
import { verifierChaine } from '../src/server/auditChain.ts';

const client = new pg.Client({
  host: process.env.PGHOST || 'localhost',
  port: Number(process.env.PGPORT || 5432),
  user: process.env.PGUSER || 'postgres',
  password: process.env.PGPASSWORD ?? '',
  database: process.env.PGDATABASE || 'gestion_stock',
});
try {
  await client.connect();
  const { rows } = await client.query('SELECT * FROM journal_audit ORDER BY id');
  const r = verifierChaine(rows);
  console.log(JSON.stringify(r, null, 2));
  await client.end();
  if (!r.ok) {
    console.error(`\nCHAÎNE ROMPUE à l'entrée ${r.rupture?.id} : ${r.rupture?.raison}`);
    process.exit(1);
  }
  console.log(`\nChaîne intacte : ${r.scelles} entrée(s) scellée(s), ${r.non_scelles} non scellée(s).`);
} catch (e) {
  console.error('ÉCHEC :', (e as Error).message);
  process.exit(2);
}
