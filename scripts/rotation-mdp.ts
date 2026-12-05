import 'dotenv/config';
import crypto from 'node:crypto';
import { hashPassword, nouveauSelSession } from '../src/server/security.ts';
import {
  initPostgresStore,
  forceSyncPostgres,
  isPostgresActive,
} from '../src/server/db/postgres.ts';
import { store } from '../src/server/store.ts';

await initPostgresStore();
if (!isPostgresActive()) {
  console.error('PostgreSQL inactif : abandon (la rotation en mémoire seule serait perdue).');
  process.exit(1);
}

const gen = () => crypto.randomBytes(12).toString('base64url');
const sortie: Record<string, string> = {};

for (const u of store.utilisateurs) {
  const temp = gen();
  u.password_hash = hashPassword(temp);
  u.doit_changer_mdp = 1;
  sortie[`bureau:${u.username}`] = temp;
}
for (const c of store.clients) {
  if (c.password_hash) {
    const temp = gen();
    c.password_hash = hashPassword(temp);
    sortie[`client:${c.code}`] = temp;
  }
}
for (const v of store.vendeurs) {
  if (v.password_hash) {
    const temp = gen();
    v.password_hash = hashPassword(temp);
    v.session_salt = nouveauSelSession(); // invalide les anciens tokens vendeur
    sortie[`vendeur:${v.code}`] = temp;
  }
}

await forceSyncPostgres();
console.table(sortie); // à transmettre par canal sûr, ne pas copier dans un fichier
process.exit(0);