
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import { pipeline } from 'node:stream/promises';
import { BACKUP_DIR, BACKUP_STATUS_FILE } from './backupStatus.ts';

const MAGIC = Buffer.from('GSBK1');
const SALT_LEN = 16;
const IV_LEN = 12;
const TAG_LEN = 16;

export interface PgConn {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
}

export function connDepuisEnv(): PgConn {
  return {
    host: process.env.PGHOST || 'localhost',
    port: Number(process.env.PGPORT || 5432),
    user: process.env.PGUSER || 'postgres',
    password: process.env.PGPASSWORD ?? '',
    database: process.env.PGDATABASE || 'gestion_stock',
  };
}

function envPg(c: PgConn): NodeJS.ProcessEnv {
  return { ...process.env, PGHOST: c.host, PGPORT: String(c.port), PGUSER: c.user, PGPASSWORD: c.password };
}

function run(cmd: string, args: string[], env: NodeJS.ProcessEnv): Promise<void> {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { env, stdio: ['ignore', 'inherit', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d) => (err += d.toString()));
    p.on('error', (e) => reject(new Error(`${cmd} introuvable ou non exécutable : ${e.message}`)));
    p.on('close', (code) =>
      code === 0 ? resolve() : reject(new Error(`${cmd} a échoué (code ${code}) : ${err.trim().slice(-800)}`))
    );
  });
}

// ---------- Chiffrement AES-256-GCM (clé dérivée par scrypt) ----------

function deriveKey(passphrase: string, salt: Buffer): Buffer {
  return crypto.scryptSync(passphrase, salt, 32);
}

export async function chiffrerFichier(src: string, dest: string, passphrase: string): Promise<void> {
  const salt = crypto.randomBytes(SALT_LEN);
  const iv = crypto.randomBytes(IV_LEN);
  const cipher = crypto.createCipheriv('aes-256-gcm', deriveKey(passphrase, salt), iv);
  const out = fs.createWriteStream(dest, { mode: 0o600 });
  out.write(Buffer.concat([MAGIC, salt, iv]));
  await pipeline(fs.createReadStream(src), cipher, out, { end: false } as any).catch(async (e) => {
    out.destroy();
    throw e;
  });
  await new Promise<void>((res, rej) => out.end(cipher.getAuthTag(), (e?: Error | null) => (e ? rej(e) : res())));
}

export async function dechiffrerFichier(src: string, dest: string, passphrase: string): Promise<void> {
  const fd = fs.openSync(src, 'r');
  const size = fs.fstatSync(fd).size;
  const head = Buffer.alloc(MAGIC.length + SALT_LEN + IV_LEN);
  fs.readSync(fd, head, 0, head.length, 0);
  const tag = Buffer.alloc(TAG_LEN);
  fs.readSync(fd, tag, 0, TAG_LEN, size - TAG_LEN);
  fs.closeSync(fd);
  if (!head.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error('Format de sauvegarde chiffrée inconnu');
  const salt = head.subarray(MAGIC.length, MAGIC.length + SALT_LEN);
  const iv = head.subarray(MAGIC.length + SALT_LEN);
  const decipher = crypto.createDecipheriv('aes-256-gcm', deriveKey(passphrase, salt), iv);
  decipher.setAuthTag(tag);
  await pipeline(
    fs.createReadStream(src, { start: head.length, end: size - TAG_LEN - 1 }),
    decipher,
    fs.createWriteStream(dest, { mode: 0o600 })
  );
}

export async function sha256Fichier(file: string): Promise<string> {
  const h = crypto.createHash('sha256');
  await pipeline(fs.createReadStream(file), h);
  return h.digest('hex');
}

// ---------- Sauvegarde ----------

export interface ResultatSauvegarde {
  fichier: string;
  tailleOctets: number;
  sha256: string;
  chiffre: boolean;
  supprimees: string[];
  horsServeur: boolean;
}

function horodatage(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function ecrireStatut(patch: Record<string, unknown>): void {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  let cur: Record<string, unknown> = {};
  try {
    cur = JSON.parse(fs.readFileSync(BACKUP_STATUS_FILE, 'utf-8'));
  } catch {
    // premier état
  }
  fs.writeFileSync(BACKUP_STATUS_FILE, JSON.stringify({ ...cur, ...patch }, null, 2));
}

/**
 * Rotation : conserve tous les fichiers des `jours` derniers jours + le plus ancien de chacun
 * des `mois` derniers mois. Ne supprime jamais la sauvegarde la plus récente.
 */
export function appliquerRotation(dir: string, jours: number, mois: number, now = new Date()): string[] {
  const fichiers = fs
    .readdirSync(dir)
    .filter((f) => /^gestion_stock_\d{8}_\d{6}\.dump(\.enc)?$/.test(f))
    .sort();
  if (fichiers.length <= 1) return [];
  const limiteJours = now.getTime() - jours * 86_400_000;
  const gardes = new Set<string>([fichiers[fichiers.length - 1]]);
  const parMois = new Map<string, string>();
  for (const f of fichiers) {
    const m = f.match(/_(\d{4})(\d{2})(\d{2})_/)!;
    const t = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime();
    if (t >= limiteJours) gardes.add(f);
    const cleMois = `${m[1]}-${m[2]}`;
    if (!parMois.has(cleMois)) parMois.set(cleMois, f);
  }
  [...parMois.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .slice(0, mois)
    .forEach(([, f]) => gardes.add(f));
  const supprimees: string[] = [];
  for (const f of fichiers) {
    if (gardes.has(f)) continue;
    fs.rmSync(path.join(dir, f), { force: true });
    fs.rmSync(path.join(dir, `${f}.sha256`), { force: true });
    supprimees.push(f);
  }
  return supprimees;
}

function envMinimal(): NodeJS.ProcessEnv {
  // Sous-ensemble d’environnement sans les secrets : la commande externe
  // hors-serveur ne doit pas recevoir API_SECRET_KEY ni PGPASSWORD.
  return {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
  };
}

function validerCheminSauvegarde(fichier: string): void {
  const absolu = path.resolve(fichier);
  if (
    absolu !== BACKUP_DIR &&
    !absolu.startsWith(BACKUP_DIR + path.sep)
  ) {
    throw new Error('Chemin de sauvegarde hors du dossier autorisé.');
  }
}

function validerCommandeHorsServeur(cmd: string): void {
  if (!/^[A-Za-z0-9._-]+$/.test(cmd)) {
    throw new Error(`Commande hors-serveur non autorisée : ${cmd}`);
  }
}

async function copieHorsServeur(fichier: string): Promise<boolean> {
  const tpl = (process.env.BACKUP_OFFSITE_CMD || '').trim();
  if (!tpl) return false;
  validerCheminSauvegarde(fichier);
  const checksum = `${fichier}.sha256`;
  validerCheminSauvegarde(checksum);
  // Remplacement des placeholders puis découpe en arguments (pas de shell).
  const instancie = tpl
    .replaceAll('{file}', fichier)
    .replaceAll('{checksum}', checksum);
  const parties = instancie.split(/\s+/).filter(Boolean);
  if (parties.length === 0) return false;
  const [cmd, ...args] = parties;
  validerCommandeHorsServeur(cmd);
  await new Promise<void>((resolve, reject) => {
    // execFile(file: string, args: readonly string[], options: ExecFileOptions)
    const opts = {
      env: envMinimal(),
      stdio: ['ignore', 'inherit', 'pipe'] as const,
    };
    
    const p = execFile(cmd, args as readonly string[], opts);
    let err = '';
    if (p.stderr) p.stderr.on('data', (d) => (err += d.toString()));
    p.on('error', (e) =>
      reject(new Error(`${cmd} introuvable ou non exécutable : ${e.message}`))
    );
    p.on('close', (code) =>
      code === 0
        ? resolve()
        : reject(new Error(`${cmd} a échoué (code ${code}) : ${err.trim().slice(-800)}`))
    );
  });
  return true;
}

export async function notifier(evenement: 'succes' | 'echec', details: Record<string, unknown>): Promise<void> {
  const url = (process.env.BACKUP_WEBHOOK_URL || '').trim();
  if (!url) return;
  try {
    const texte =
      evenement === 'succes'
        ? `✅ Sauvegarde GestStock réussie : ${details.fichier} (${details.tailleOctets} octets)`
        : `❌ Sauvegarde GestStock ÉCHEC : ${details.erreur}`;
    await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ evenement, text: texte, content: texte, ...details }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (e) {
    console.error('[sauvegarde] Notification impossible :', (e as Error).message);
  }
}

export async function creerSauvegarde(conn = connDepuisEnv()): Promise<ResultatSauvegarde> {
  const passphrase = (process.env.BACKUP_ENCRYPTION_KEY || '').trim();
  const jours = Number(process.env.BACKUP_RETENTION_DAYS || 14);
  const mois = Number(process.env.BACKUP_RETENTION_MONTHS || 6);
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const base = `gestion_stock_${horodatage()}.dump`;
  const brut = path.join(BACKUP_DIR, `${base}.tmp`);
  const final = path.join(BACKUP_DIR, passphrase ? `${base}.enc` : base);
  try {
    await run('pg_dump', ['--format=custom', '--no-owner', '--compress=6', '-f', brut, conn.database], envPg(conn));
    if (passphrase) {
      await chiffrerFichier(brut, final, passphrase);
      fs.rmSync(brut, { force: true });
    } else {
      fs.renameSync(brut, final);
      console.warn('[sauvegarde] BACKUP_ENCRYPTION_KEY absente : sauvegarde NON chiffrée.');
    }
    const sha = await sha256Fichier(final);
    fs.writeFileSync(`${final}.sha256`, `${sha}  ${path.basename(final)}\n`);
    const taille = fs.statSync(final).size;
    const horsServeur = await copieHorsServeur(final);
    const supprimees = appliquerRotation(BACKUP_DIR, jours, mois);
    ecrireStatut({
      dernier_succes: new Date().toISOString(),
      fichier: path.basename(final),
      taille_octets: taille,
      sha256: sha,
      chiffre: !!passphrase,
      hors_serveur: horsServeur,
    });
    const res = { fichier: final, tailleOctets: taille, sha256: sha, chiffre: !!passphrase, supprimees, horsServeur };
    await notifier('succes', { ...res, fichier: path.basename(final) });
    return res;
  } catch (err) {
    fs.rmSync(brut, { force: true });
    ecrireStatut({ dernier_echec: new Date().toISOString(), erreur: (err as Error).message });
    await notifier('echec', { erreur: (err as Error).message });
    throw err;
  }
}

// ---------- Restauration ----------

/** Prépare un fichier .dump exploitable par pg_restore (vérifie le checksum, déchiffre si besoin). */
export async function preparerDump(fichier: string): Promise<{ dump: string; nettoyer: () => void }> {
  const sumFile = `${fichier}.sha256`;
  if (fs.existsSync(sumFile)) {
    const attendu = fs.readFileSync(sumFile, 'utf-8').split(/\s+/)[0];
    const reel = await sha256Fichier(fichier);
    if (attendu !== reel) throw new Error('Checksum SHA-256 invalide : sauvegarde corrompue');
  }
  if (!fichier.endsWith('.enc')) return { dump: fichier, nettoyer: () => {} };
  const passphrase = (process.env.BACKUP_ENCRYPTION_KEY || '').trim();
  if (!passphrase) throw new Error('BACKUP_ENCRYPTION_KEY requise pour déchiffrer cette sauvegarde');
  const tmp = path.join(BACKUP_DIR, `.restore_${process.pid}_${Date.now()}.dump`);
  await dechiffrerFichier(fichier, tmp, passphrase);
  return { dump: tmp, nettoyer: () => fs.rmSync(tmp, { force: true }) };
}

export async function restaurerSauvegarde(fichier: string, cible: PgConn): Promise<void> {
  const { dump, nettoyer } = await preparerDump(fichier);
  try {
    await run(
      'pg_restore',
      ['--clean', '--if-exists', '--no-owner', '--exit-on-error', '-d', cible.database, dump],
      envPg(cible)
    );
  } finally {
    nettoyer();
  }
}

/**
 * Test de restauration : restaure dans une base jetable, compte les lignes des tables clés,
 * puis supprime la base. Prouve que la sauvegarde est réellement exploitable.
 */
export async function verifierRestauration(
  fichier: string,
  admin = connDepuisEnv()
): Promise<Record<string, number>> {
  const { Client } = await import('pg');
  const nom = `restore_check_${Date.now()}`;
  if (!/^[a-z0-9_]+$/.test(nom)) {
    throw new Error(`Nom de base de données non valide : ${nom}`);
  }
  const root = new Client({ ...admin, database: 'postgres' });
  await root.connect();
  try {
    await root.query(`CREATE DATABASE ${nom}`);
    const cible = { ...admin, database: nom };
    await restaurerSauvegarde(fichier, cible);
    const c = new Client(cible);
    await c.connect();
    try {
      const resultat: Record<string, number> = {};
      for (const t of ['utilisateurs', 'produits', 'clients', 'bons_vente', 'bons_achat', 'factures', 'compteurs']) {
        const ex = await c.query(`SELECT to_regclass($1) AS r`, [t]);
        if (!ex.rows[0].r) continue;
        resultat[t] = Number((await c.query(`SELECT COUNT(*)::int AS n FROM ${t}`)).rows[0].n);
      }
      if (Object.keys(resultat).length === 0) throw new Error('Aucune table métier trouvée après restauration');
      return resultat;
    } finally {
      await c.end();
    }
  } finally {
    await root.query(`DROP DATABASE IF EXISTS ${nom}`).catch(() => {});
    await root.end();
  }
}
