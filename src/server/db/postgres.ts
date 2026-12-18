import crypto from 'node:crypto';
import { Pool } from 'pg';
import type { PoolClient } from 'pg';
import { appliquerMigrations } from './migrate.ts';
import { diffEstVide, diffTable } from './diff.ts';
import { sceller } from '../auditChain.ts';
import { genererAuditAutomatique, SURVEILLANCE } from './auditAuto.ts';
import { utilisateurCourant } from '../contexteRequete.ts';
import { controlerPeriodes, tablesControlees } from '../periodesCore.ts';
import type { DiffTable } from './diff.ts';
import { store, normaliserMarque } from '../store.ts';
import type { BaremeDroitTimbre } from '../droitTimbre.ts';
import type {
  Marque,
  BonAchat,
  BonChargement,
  BonVente,
  Client,
  CommandeClient,
  CommandeProspect,
  DechargementCamion,
  Devis,
  Facture,
  Fournisseur,
  JournalAudit,
  LigneAchat,
  LigneVente,
  MouvementStock,
  PrixPalier,
  PrixSpecialClient,
  Produit,
  ProfilEntreprise,
  ProspectClient,
  RetourAchat,
  RetourVendeur,
  RetourVente,
  StockCamionItem,
  TourneePointage,
  Utilisateur,
  Vendeur,
  VersementClient,
  VersementFournisseur,
  VersementProspect,
  VersementVendeur,
  Depot,
  StockDepot,
  StockLot,
  TransfertDepot,
  Caisse,
  SessionCaisse,
  MouvementCaisse,
  TransfertCaisse,
} from '../store.ts';
import type { LicenseState } from '../license.ts';

let pool: Pool | null = null;
/** Connexion dédiée qui détient le verrou « instance unique d'écriture ». */
let verrouEcrivain: PoolClient | null = null;
const ID_VERROU_ECRIVAIN = 727002;

/**
 * Whitelist stricte des tables et colonnes autorisées à l’interpolation SQL.
 * Tous les noms de tables/colonnes interpolés dans des requêtes dynamiques
 * (${table}, ${colList}, ${pk}, …) doivent y figurer, sinon l’application
 * échoue au démarrage plutôt que de risquer une injection SQL.
 */
const TABLES_AUTORISEES = new Set<string>([
  'produits', 'clients', 'compteurs', 'marques', 'fournisseurs',
  'prix_speciaux_clients', 'prix_paliers', 'baremes_droit_timbre',
  'bons_vente', 'lignes_vente',
  'bons_achat', 'lignes_achat', 'factures', 'devis',
  'lignes_devis',
  'versements_clients', 'versements_fournisseurs', 'versements_prospects',
  'versements_vendeurs', 'commandes_clients', 'commandes_prospects',
  'vendeurs', 'stock_camion_vendeur', 'bons_chargement',
  'dechargements_camion', 'retours_vente', 'retours_achat', 'retours_vendeur',
  'prospects_clients', 'tournee_pointages', 'mouvements_stock', 'depots',
  'stock_depots', 'transferts_depots', 'caisses', 'sessions_caisse',
  'lots_stock',
  'mouvements_caisse', 'transferts_caisse', 'utilisateurs', 'journal_audit',
  'profils_entreprise',
  'license_state', 'license_activation_attempts',
]);

/**
 * Colonnes autorisées par table (établies à partir de buildTableData).
 * Construites paresseusement à partir des colonnes déclarées dans buildTableData.
 */
let COLONNES_PAR_TABLE: Map<string, Set<string>> | null = null;

function colonnesParTable(): Map<string, Set<string>> {
  if (COLONNES_PAR_TABLE) return COLONNES_PAR_TABLE;
  const map = new Map<string, Set<string>>();
  // On construit la whitelist en inspectant buildTableData (constantes internes).
  const tables = buildTableData();
  for (const [nom, data] of Object.entries(tables)) {
    map.set(nom, new Set(data.columns.map(String)));
  }
  COLONNES_PAR_TABLE = map;
  return map;
}

/**
 * Valide un nom de table contre la whitelist avant toute interpolation SQL.
 * Lève une erreur si le nom n’est pas autorisé.
 */
function validerTable(table: string): void {
  if (!TABLES_AUTORISEES.has(table)) {
    throw new Error(`Table SQL non autorisée : ${table}`);
  }
}

/**
 * Valide une liste de noms de colonnes pour une table donnée.
 * Lève une erreur si une colonne n’est pas autorisée pour cette table.
 */
function validerColonnes(table: string, colonnes: string[]): void {
  validerTable(table);
  const autorisees = colonnesParTable().get(table);
  if (!autorisees) {
    throw new Error(`Aucune whitelist de colonnes pour la table : ${table}`);
  }
  for (const col of colonnes) {
    if (!autorisees.has(col)) {
      throw new Error(`Colonne SQL non autorisée pour ${table} : ${col}`);
    }
  }
}

/**
 * Le magasin est chargé en mémoire puis recopié dans PostgreSQL : deux instances écrivant
 * en parallèle s'écraseraient. Un verrou consultatif garantit une seule instance active.
 */
async function acquerirVerrouEcrivain(): Promise<boolean> {
  const c = await pool!.connect();
  const r = await c.query('SELECT pg_try_advisory_lock($1) AS ok', [ID_VERROU_ECRIVAIN]);
  if (r.rows[0]?.ok) {
    verrouEcrivain = c;
    return true;
  }
  c.release();
  return false;
}

export async function libererPostgres(): Promise<void> {
  try {
    if (verrouEcrivain) {
      await verrouEcrivain.query('SELECT pg_advisory_unlock($1)', [ID_VERROU_ECRIVAIN]).catch(() => {});
      verrouEcrivain.release();
      verrouEcrivain = null;
    }
    await pool?.end();
  } catch {
    // arrêt best-effort
  }
}

/** En production, PostgreSQL configuré mais inaccessible = arrêt (jamais de repli silencieux en mémoire). */
const PG_OBLIGATOIRE =
  (process.env.PG_REQUIRED ?? (process.env.NODE_ENV === 'production' ? 'true' : 'false'))
    .trim()
    .toLowerCase() === 'true';
let pgActive = false;
let syncChain: Promise<void> = Promise.resolve();
const lastHashes: Record<string, string> = {}; // configuration (app_config)
/** Empreintes par ligne de l'état validé en base : permet des écritures incrémentales (pas de DELETE global). */
const lastRowHashes: Record<string, Map<string, string>> = {};
/** Dernières lignes validées des tables surveillées (audit automatique avant/après). */
const lastRows: Record<string, Map<string, unknown[]>> = {};

function sha(val: unknown): string {
  return crypto.createHash('sha1').update(JSON.stringify(val)).digest('hex');
}

// Tables dont le numéro est généré par le serveur (compteurs) : unicité garantie par la base.
const TABLES_NUMEROTEES = [
  'bons_vente', 'bons_achat', 'factures', 'devis',
  'versements_clients', 'versements_fournisseurs', 'versements_prospects', 'versements_vendeurs',
  'commandes_clients', 'commandes_prospects', 'bons_chargement', 'dechargements_camion',
  'retours_vente', 'retours_achat', 'retours_vendeur',
  'transferts_depots', 'sessions_caisse', 'transferts_caisse',
] as const;

async function creerIndexUniquesNumeros(): Promise<void> {
  for (const table of TABLES_NUMEROTEES) {
    validerTable(table);
    try {
      await pool!.query(
        `CREATE UNIQUE INDEX IF NOT EXISTS ux_${table}_numero ON ${table} (numero)`
      );
    } catch (err: any) {
      console.warn(
        `[PostgreSQL] Index unique ${table}.numero NON créé (${
          err?.code === '23505' ? 'doublons existants' : err?.message
        }). Doublons : SELECT numero, COUNT(*) FROM ${table} GROUP BY numero HAVING COUNT(*) > 1;`
      );
    }
  }
}

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS app_config (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS license_state (
  id INTEGER PRIMARY KEY DEFAULT 1,
  license_id TEXT NOT NULL,
  installation_id TEXT NOT NULL,
  license_token TEXT NOT NULL,
  license_payload JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  last_verified_at BIGINT NOT NULL,
  last_sync_at BIGINT,
  grace_period_ends_at BIGINT,
  is_valid BOOLEAN NOT NULL DEFAULT false,
  is_read_only BOOLEAN NOT NULL DEFAULT true,
  created_at TEXT NOT NULL DEFAULT (now()::text),
  updated_at TEXT NOT NULL DEFAULT (now()::text)
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_license_state_singleton ON license_state (id);
CREATE INDEX IF NOT EXISTS idx_license_state_status ON license_state (status);
CREATE INDEX IF NOT EXISTS idx_license_state_installation ON license_state (installation_id);

CREATE TABLE IF NOT EXISTS license_activation_attempts (
  id SERIAL PRIMARY KEY,
  installation_id TEXT NOT NULL,
  license_key_hash TEXT NOT NULL,
  ip_address TEXT,
  success BOOLEAN NOT NULL,
  error_code TEXT,
  created_at TEXT NOT NULL DEFAULT (now()::text)
);

CREATE INDEX IF NOT EXISTS idx_license_activation_attempts_installation ON license_activation_attempts (installation_id);
CREATE INDEX IF NOT EXISTS idx_license_activation_attempts_created ON license_activation_attempts (created_at);

CREATE TABLE IF NOT EXISTS compteurs (
  prefixe TEXT PRIMARY KEY,
  derniere_valeur BIGINT NOT NULL CHECK (derniere_valeur >= 0)
);

CREATE TABLE IF NOT EXISTS marques (
  id INTEGER PRIMARY KEY,
  nom TEXT NOT NULL,
  nom_normalise TEXT NOT NULL UNIQUE,
  date_creation TEXT
);

CREATE TABLE IF NOT EXISTS produits (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL,
  barcode TEXT,
  designation TEXT NOT NULL,
  marque TEXT,
  fournisseur TEXT,
  unite TEXT NOT NULL,
  facteur_conversion DOUBLE PRECISION NOT NULL DEFAULT 1,
  prix_achat DOUBLE PRECISION NOT NULL DEFAULT 0,
  prix_moyen_pondere DOUBLE PRECISION NOT NULL DEFAULT 0,
  cout_total_stock DOUBLE PRECISION NOT NULL DEFAULT 0,
  prix_super_gros DOUBLE PRECISION NOT NULL DEFAULT 0,
  prix_gros DOUBLE PRECISION NOT NULL DEFAULT 0,
  prix_detail DOUBLE PRECISION NOT NULL DEFAULT 0,
  prix_special DOUBLE PRECISION NOT NULL DEFAULT 0,
  prix_vente DOUBLE PRECISION NOT NULL DEFAULT 0,
  tva DOUBLE PRECISION NOT NULL DEFAULT 0,
  stock_actuel DOUBLE PRECISION NOT NULL DEFAULT 0,
  stock_min DOUBLE PRECISION NOT NULL DEFAULT 0,
  suivi_lots INTEGER NOT NULL DEFAULT 0,
  stock_retours_pieces DOUBLE PRECISION NOT NULL DEFAULT 0,
  actif INTEGER NOT NULL DEFAULT 1,
  supprime INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS clients (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL,
  nom TEXT NOT NULL,
  adresse TEXT NOT NULL DEFAULT '',
  tel TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  ville TEXT,
  nif TEXT,
  nis TEXT,
  rc TEXT,
  nrc TEXT,
  ai TEXT,
  solde DOUBLE PRECISION NOT NULL DEFAULT 0,
  solde_initial DOUBLE PRECISION DEFAULT 0,
  niveau_prix TEXT NOT NULL DEFAULT 'detail',
  portail_actif INTEGER NOT NULL DEFAULT 1,
  password_hash TEXT,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  vendeur_id INTEGER,
  plafond_credit DOUBLE PRECISION NOT NULL DEFAULT 0,
  bloquer_si_depasse INTEGER NOT NULL DEFAULT 0
);

ALTER TABLE clients ADD COLUMN IF NOT EXISTS plafond_credit DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE clients ADD COLUMN IF NOT EXISTS bloquer_si_depasse INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS baremes_droit_timbre (
  id INTEGER PRIMARY KEY,
  date_effet TEXT NOT NULL UNIQUE,
  seuil_minimum DOUBLE PRECISION NOT NULL DEFAULT 0,
  minimum_perception DOUBLE PRECISION NOT NULL DEFAULT 0,
  plafond DOUBLE PRECISION,
  tranches JSONB NOT NULL DEFAULT '[]'::jsonb,
  source TEXT NOT NULL,
  actif INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS fournisseurs (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL,
  nom TEXT NOT NULL,
  adresse TEXT NOT NULL DEFAULT '',
  tel TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  ville TEXT,
  nif TEXT,
  delai_approvisionnement_jours INTEGER NOT NULL DEFAULT 7,
  solde DOUBLE PRECISION NOT NULL DEFAULT 0,
  solde_initial DOUBLE PRECISION DEFAULT 0
);

CREATE TABLE IF NOT EXISTS prix_speciaux_clients (
  id INTEGER PRIMARY KEY,
  client_id INTEGER NOT NULL,
  produit_id INTEGER NOT NULL,
  prix_special DOUBLE PRECISION NOT NULL,
  date_debut TEXT,
  date_fin TEXT,
  actif INTEGER NOT NULL DEFAULT 1,
  date_modification TEXT
);

CREATE TABLE IF NOT EXISTS prix_paliers (
  id INTEGER PRIMARY KEY,
  produit_id INTEGER NOT NULL,
  niveau TEXT NOT NULL,
  qte_min DOUBLE PRECISION NOT NULL,
  prix DOUBLE PRECISION NOT NULL,
  actif INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS bons_vente (
  id INTEGER PRIMARY KEY,
  numero TEXT NOT NULL,
  date_bon TEXT NOT NULL,
  client_id INTEGER NOT NULL,
  prospect_id INTEGER,
  vendeur_id INTEGER,
  total DOUBLE PRECISION NOT NULL DEFAULT 0,
  total_ht DOUBLE PRECISION NOT NULL DEFAULT 0,
  tva_total DOUBLE PRECISION NOT NULL DEFAULT 0,
  total_ttc DOUBLE PRECISION NOT NULL DEFAULT 0,
  remise_type TEXT,
  remise_valeur DOUBLE PRECISION DEFAULT 0,
  remise_montant DOUBLE PRECISION DEFAULT 0,
  remise_motif TEXT,
  montant_verse DOUBLE PRECISION NOT NULL DEFAULT 0,
  droit_timbre DOUBLE PRECISION NOT NULL DEFAULT 0,
  montant_recu DOUBLE PRECISION DEFAULT 0,
  rendu_monnaie DOUBLE PRECISION DEFAULT 0,
  mode_reglement TEXT,
  caissier_nom TEXT,
  reste_payer DOUBLE PRECISION NOT NULL DEFAULT 0,
  statut TEXT NOT NULL,
  date_echeance TEXT,
  observations TEXT,
  signature_bl TEXT,
  signataire_nom TEXT,
  date_signature TEXT,
  cle_idempotence TEXT
);

CREATE TABLE IF NOT EXISTS lignes_vente (
  id INTEGER PRIMARY KEY,
  bon_id INTEGER NOT NULL,
  produit_id INTEGER NOT NULL,
  designation TEXT NOT NULL,
  quantite DOUBLE PRECISION NOT NULL,
  prix_unitaire DOUBLE PRECISION NOT NULL,
  remise DOUBLE PRECISION DEFAULT 0,
  niveau_prix TEXT,
  total DOUBLE PRECISION NOT NULL,
  total_ht DOUBLE PRECISION NOT NULL,
  tva_taux DOUBLE PRECISION NOT NULL,
  total_tva DOUBLE PRECISION NOT NULL,
  total_ttc DOUBLE PRECISION NOT NULL,
  lots JSONB NOT NULL DEFAULT '[]'::jsonb
);

CREATE TABLE IF NOT EXISTS bons_achat (
  id INTEGER PRIMARY KEY,
  numero TEXT NOT NULL,
  date_bon TEXT NOT NULL,
  fournisseur_id INTEGER NOT NULL,
  total DOUBLE PRECISION NOT NULL DEFAULT 0,
  statut TEXT NOT NULL,
  observations TEXT
);

CREATE TABLE IF NOT EXISTS lignes_achat (
  id INTEGER PRIMARY KEY,
  bon_id INTEGER NOT NULL,
  produit_id INTEGER NOT NULL,
  designation TEXT NOT NULL,
  quantite DOUBLE PRECISION NOT NULL,
  prix_unitaire DOUBLE PRECISION NOT NULL,
  total DOUBLE PRECISION NOT NULL,
  tva_taux DOUBLE PRECISION NOT NULL,
  total_ht DOUBLE PRECISION NOT NULL,
  total_ttc DOUBLE PRECISION NOT NULL,
  numero_lot TEXT,
  date_expiration TEXT
);

CREATE TABLE IF NOT EXISTS factures (
  id INTEGER PRIMARY KEY,
  numero TEXT NOT NULL,
  date_facture TEXT NOT NULL,
  bon_vente_id INTEGER NOT NULL,
  client_id INTEGER NOT NULL,
  total_ht DOUBLE PRECISION NOT NULL,
  tva DOUBLE PRECISION NOT NULL,
  total_ttc DOUBLE PRECISION NOT NULL,
  statut TEXT NOT NULL,
  date_echeance TEXT,
  observations TEXT,
  type_facture TEXT DEFAULT 'FACTURE',
  facture_origine_id INTEGER,
  facture_origine_numero TEXT,
  motif_avoir TEXT,
  droit_timbre DOUBLE PRECISION NOT NULL DEFAULT 0,
  client_nif TEXT,
  client_nis TEXT,
  client_rc TEXT,
  client_ai TEXT,
  emetteur_nif TEXT,
  emetteur_nis TEXT,
  emetteur_rc TEXT,
  emetteur_ai TEXT
);

CREATE TABLE IF NOT EXISTS devis (
  id INTEGER PRIMARY KEY,
  numero TEXT NOT NULL,
  date_devis TEXT NOT NULL,
  date_validite TEXT,
  client_id INTEGER NOT NULL,
  vendeur_id INTEGER,
  total_ht DOUBLE PRECISION NOT NULL DEFAULT 0,
  tva_total DOUBLE PRECISION NOT NULL DEFAULT 0,
  total_ttc DOUBLE PRECISION NOT NULL DEFAULT 0,
  remise_type TEXT,
  remise_valeur DOUBLE PRECISION DEFAULT 0,
  remise_montant DOUBLE PRECISION DEFAULT 0,
  remise_motif TEXT,
  remise DOUBLE PRECISION NOT NULL DEFAULT 0,
  statut TEXT NOT NULL,
  observations TEXT,
  bon_vente_id INTEGER,
  lignes JSONB NOT NULL DEFAULT '[]'::jsonb
);

CREATE TABLE IF NOT EXISTS lignes_devis (
  id INTEGER PRIMARY KEY,
  devis_id INTEGER NOT NULL,
  produit_id INTEGER NOT NULL,
  designation TEXT NOT NULL,
  quantite DOUBLE PRECISION NOT NULL,
  prix_unitaire DOUBLE PRECISION NOT NULL,
  remise DOUBLE PRECISION DEFAULT 0,
  niveau_prix TEXT,
  total DOUBLE PRECISION NOT NULL,
  total_ht DOUBLE PRECISION NOT NULL,
  tva_taux DOUBLE PRECISION NOT NULL,
  total_tva DOUBLE PRECISION NOT NULL,
  total_ttc DOUBLE PRECISION NOT NULL
);

CREATE TABLE IF NOT EXISTS versements_clients (
  id INTEGER PRIMARY KEY,
  numero TEXT NOT NULL,
  date_vers TEXT NOT NULL,
  client_id INTEGER NOT NULL,
  vendeur_id INTEGER,
  montant DOUBLE PRECISION NOT NULL,
  droit_timbre DOUBLE PRECISION NOT NULL DEFAULT 0,
  mode TEXT NOT NULL,
  reference TEXT,
  observations TEXT
);

CREATE TABLE IF NOT EXISTS versements_fournisseurs (
  id INTEGER PRIMARY KEY,
  numero TEXT NOT NULL,
  date_vers TEXT NOT NULL,
  fournisseur_id INTEGER NOT NULL,
  montant DOUBLE PRECISION NOT NULL,
  mode TEXT NOT NULL,
  reference TEXT,
  observations TEXT
);

CREATE TABLE IF NOT EXISTS versements_prospects (
  id INTEGER PRIMARY KEY,
  numero TEXT NOT NULL,
  date_vers TEXT NOT NULL,
  prospect_id INTEGER NOT NULL,
  vendeur_id INTEGER,
  montant DOUBLE PRECISION NOT NULL,
  droit_timbre DOUBLE PRECISION NOT NULL DEFAULT 0,
  mode TEXT NOT NULL,
  reference TEXT
);

CREATE TABLE IF NOT EXISTS versements_vendeurs (
  id INTEGER PRIMARY KEY,
  numero TEXT NOT NULL,
  date_vers TEXT NOT NULL,
  vendeur_id INTEGER NOT NULL,
  montant DOUBLE PRECISION NOT NULL,
  mode TEXT NOT NULL,
  reference TEXT,
  observations TEXT,
  statut TEXT NOT NULL,
  cree_par TEXT,
  date_creation TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS commandes_clients (
  id INTEGER PRIMARY KEY,
  numero TEXT NOT NULL,
  client_id INTEGER NOT NULL,
  vendeur_id INTEGER,
  date_commande TEXT NOT NULL,
  statut TEXT NOT NULL,
  montant_total DOUBLE PRECISION NOT NULL,
  observations TEXT,
  bon_vente_id INTEGER,
  cle_idempotence TEXT,
  lignes JSONB NOT NULL DEFAULT '[]'::jsonb
);

CREATE TABLE IF NOT EXISTS commandes_prospects (
  id INTEGER PRIMARY KEY,
  numero TEXT NOT NULL,
  prospect_id INTEGER NOT NULL,
  vendeur_id INTEGER,
  date_commande TEXT NOT NULL,
  statut TEXT NOT NULL,
  montant_total DOUBLE PRECISION NOT NULL,
  observations TEXT,
  lignes JSONB NOT NULL DEFAULT '[]'::jsonb
);

CREATE TABLE IF NOT EXISTS vendeurs (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL,
  nom TEXT NOT NULL,
  tel TEXT NOT NULL DEFAULT '',
  actif INTEGER NOT NULL DEFAULT 1,
  password_hash TEXT,
  session_salt TEXT
);

CREATE TABLE IF NOT EXISTS stock_camion_vendeur (
  id INTEGER PRIMARY KEY,
  vendeur_id INTEGER NOT NULL,
  produit_id INTEGER NOT NULL,
  quantite_colis DOUBLE PRECISION NOT NULL DEFAULT 0,
  quantite_pieces DOUBLE PRECISION NOT NULL DEFAULT 0,
  lots JSONB NOT NULL DEFAULT '[]'::jsonb,
  date_maj TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS bons_chargement (
  id INTEGER PRIMARY KEY,
  numero TEXT NOT NULL,
  date_chargement TEXT NOT NULL,
  vendeur_id INTEGER NOT NULL,
  statut TEXT NOT NULL,
  total_colis DOUBLE PRECISION NOT NULL DEFAULT 0,
  total_pieces DOUBLE PRECISION NOT NULL DEFAULT 0,
  observations TEXT,
  lignes JSONB NOT NULL DEFAULT '[]'::jsonb
);

CREATE TABLE IF NOT EXISTS dechargements_camion (
  id INTEGER PRIMARY KEY,
  numero TEXT NOT NULL,
  date_dechargement TEXT NOT NULL,
  vendeur_id INTEGER NOT NULL,
  statut TEXT NOT NULL,
  observations TEXT,
  motif_rejet TEXT,
  traite_par TEXT,
  lignes JSONB NOT NULL DEFAULT '[]'::jsonb
);

CREATE TABLE IF NOT EXISTS retours_vente (
  id INTEGER PRIMARY KEY,
  numero TEXT NOT NULL,
  date_retour TEXT NOT NULL,
  bon_vente_id INTEGER,
  client_id INTEGER NOT NULL,
  total DOUBLE PRECISION NOT NULL DEFAULT 0,
  motif TEXT,
  observations TEXT,
  statut TEXT NOT NULL,
  lignes JSONB NOT NULL DEFAULT '[]'::jsonb
);

CREATE TABLE IF NOT EXISTS retours_achat (
  id INTEGER PRIMARY KEY,
  numero TEXT NOT NULL,
  date_retour TEXT NOT NULL,
  bon_achat_id INTEGER,
  fournisseur_id INTEGER NOT NULL,
  total DOUBLE PRECISION NOT NULL DEFAULT 0,
  motif TEXT,
  observations TEXT,
  statut TEXT NOT NULL,
  lignes JSONB NOT NULL DEFAULT '[]'::jsonb
);

CREATE TABLE IF NOT EXISTS retours_vendeur (
  id INTEGER PRIMARY KEY,
  numero TEXT NOT NULL,
  date_retour TEXT NOT NULL,
  vendeur_id INTEGER NOT NULL,
  retourne_par TEXT,
  motif TEXT NOT NULL,
  decision TEXT NOT NULL,
  imputation TEXT NOT NULL,
  statut TEXT NOT NULL,
  valeur_totale DOUBLE PRECISION NOT NULL DEFAULT 0,
  observations TEXT,
  motif_rejet TEXT,
  traite_par TEXT,
  date_traitement TEXT,
  lignes JSONB NOT NULL DEFAULT '[]'::jsonb
);

CREATE TABLE IF NOT EXISTS prospects_clients (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL,
  nom TEXT NOT NULL,
  tel TEXT,
  adresse TEXT,
  wilaya TEXT,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  vendeur_id INTEGER,
  date_creation TEXT NOT NULL,
  statut TEXT NOT NULL,
  client_id INTEGER,
  solde DOUBLE PRECISION NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS tournee_pointages (
  id INTEGER PRIMARY KEY,
  client_id INTEGER,
  vendeur_id INTEGER NOT NULL,
  code_client TEXT,
  nom_client TEXT,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  date_pointage TEXT NOT NULL,
  observations TEXT
);

CREATE TABLE IF NOT EXISTS mouvements_stock (
  id INTEGER PRIMARY KEY,
  date_mouvement TEXT NOT NULL,
  date_document TEXT,
  produit_id INTEGER NOT NULL,
  type_mouvement TEXT NOT NULL,
  quantite DOUBLE PRECISION NOT NULL,
  stock_avant DOUBLE PRECISION NOT NULL,
  stock_apres DOUBLE PRECISION NOT NULL,
  cout_unitaire DOUBLE PRECISION NOT NULL,
  valeur DOUBLE PRECISION NOT NULL,
  pmp_apres DOUBLE PRECISION,
  document_type TEXT,
  document_id INTEGER,
  document_numero TEXT,
  tiers_nom TEXT,
  motif TEXT,
  lots JSONB NOT NULL DEFAULT '[]'::jsonb,
  utilisateur TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS utilisateurs (
  id INTEGER PRIMARY KEY,
  username TEXT NOT NULL,
  nom_complet TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL,
  actif INTEGER NOT NULL DEFAULT 1,
  doit_changer_mdp INTEGER NOT NULL DEFAULT 0,
  date_creation TEXT NOT NULL,
  derniere_connexion TEXT,
  cree_par TEXT,
  -- 2FA TOTP
  totp_secret_enc TEXT,
  totp_enabled INTEGER NOT NULL DEFAULT 0,
  totp_backup_codes TEXT,
  totp_last_used_step BIGINT
);

CREATE TABLE IF NOT EXISTS journal_audit (
  id INTEGER PRIMARY KEY,
  date_action TEXT NOT NULL,
  utilisateur TEXT NOT NULL,
  action TEXT NOT NULL,
  cible_type TEXT,
  cible_id INTEGER,
  details TEXT,
  reussite INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS profils_entreprise (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL,
  nom TEXT NOT NULL,
  type_profil TEXT NOT NULL,
  forme_juridique TEXT,
  activite TEXT,
  capital_social TEXT,
  adresse TEXT NOT NULL DEFAULT '',
  telephone TEXT NOT NULL DEFAULT '',
  telephone2 TEXT,
  email TEXT NOT NULL DEFAULT '',
  site_web TEXT,
  ville TEXT NOT NULL DEFAULT '',
  code_postal TEXT,
  nif TEXT NOT NULL DEFAULT '',
  nis TEXT NOT NULL DEFAULT '',
  nrc TEXT NOT NULL DEFAULT '',
  registre_commerce TEXT,
  art_imp TEXT NOT NULL DEFAULT '',
  banque TEXT,
  rib TEXT,
  devise TEXT,
  tva_defaut DOUBLE PRECISION,
  prefixe_bv TEXT,
  prefixe_facture TEXT,
  pied_page TEXT,
  logo_data TEXT,
  est_defaut INTEGER NOT NULL DEFAULT 0,
  actif INTEGER NOT NULL DEFAULT 1,
  date_creation TEXT
);

ALTER TABLE bons_vente ADD COLUMN IF NOT EXISTS date_echeance TEXT;
ALTER TABLE bons_vente ADD COLUMN IF NOT EXISTS montant_recu DOUBLE PRECISION DEFAULT 0;
ALTER TABLE bons_vente ADD COLUMN IF NOT EXISTS rendu_monnaie DOUBLE PRECISION DEFAULT 0;
ALTER TABLE bons_vente ADD COLUMN IF NOT EXISTS mode_reglement TEXT;
ALTER TABLE bons_vente ADD COLUMN IF NOT EXISTS caissier_nom TEXT;
ALTER TABLE bons_vente ADD COLUMN IF NOT EXISTS depot_id INTEGER;
ALTER TABLE bons_vente ADD COLUMN IF NOT EXISTS depot_nom TEXT;
ALTER TABLE bons_vente ADD COLUMN IF NOT EXISTS caisse_id INTEGER;
ALTER TABLE bons_vente ADD COLUMN IF NOT EXISTS caisse_nom TEXT;
ALTER TABLE bons_vente ADD COLUMN IF NOT EXISTS session_caisse_id INTEGER;

ALTER TABLE bons_achat ADD COLUMN IF NOT EXISTS depot_id INTEGER;
ALTER TABLE bons_achat ADD COLUMN IF NOT EXISTS depot_nom TEXT;
ALTER TABLE bons_chargement ADD COLUMN IF NOT EXISTS depot_id INTEGER;
ALTER TABLE bons_chargement ADD COLUMN IF NOT EXISTS depot_nom TEXT;
ALTER TABLE dechargements_camion ADD COLUMN IF NOT EXISTS depot_id INTEGER;
ALTER TABLE dechargements_camion ADD COLUMN IF NOT EXISTS depot_nom TEXT;
ALTER TABLE retours_vente ADD COLUMN IF NOT EXISTS depot_id INTEGER;
ALTER TABLE retours_vente ADD COLUMN IF NOT EXISTS depot_nom TEXT;
ALTER TABLE retours_vente ADD COLUMN IF NOT EXISTS total_ht DOUBLE PRECISION DEFAULT 0;
ALTER TABLE retours_vente ADD COLUMN IF NOT EXISTS tva_total DOUBLE PRECISION DEFAULT 0;
ALTER TABLE retours_vente ADD COLUMN IF NOT EXISTS caisse_id INTEGER;
ALTER TABLE retours_vente ADD COLUMN IF NOT EXISTS caisse_nom TEXT;
ALTER TABLE retours_vente ADD COLUMN IF NOT EXISTS rembourse_caisse BOOLEAN DEFAULT FALSE;
ALTER TABLE retours_achat ADD COLUMN IF NOT EXISTS depot_id INTEGER;
ALTER TABLE retours_achat ADD COLUMN IF NOT EXISTS depot_nom TEXT;
ALTER TABLE retours_achat ADD COLUMN IF NOT EXISTS total_ht DOUBLE PRECISION DEFAULT 0;
ALTER TABLE retours_achat ADD COLUMN IF NOT EXISTS tva_total DOUBLE PRECISION DEFAULT 0;
ALTER TABLE factures ADD COLUMN IF NOT EXISTS type_facture TEXT DEFAULT 'FACTURE';
ALTER TABLE factures ADD COLUMN IF NOT EXISTS facture_origine_id INTEGER;
ALTER TABLE factures ADD COLUMN IF NOT EXISTS facture_origine_numero TEXT;
ALTER TABLE factures ADD COLUMN IF NOT EXISTS motif_avoir TEXT;
ALTER TABLE retours_vendeur ADD COLUMN IF NOT EXISTS depot_id INTEGER;
ALTER TABLE retours_vendeur ADD COLUMN IF NOT EXISTS depot_nom TEXT;
ALTER TABLE mouvements_stock ADD COLUMN IF NOT EXISTS depot_id INTEGER;
ALTER TABLE mouvements_stock ADD COLUMN IF NOT EXISTS depot_nom TEXT;

ALTER TABLE versements_clients ADD COLUMN IF NOT EXISTS caisse_id INTEGER;
ALTER TABLE versements_clients ADD COLUMN IF NOT EXISTS caisse_nom TEXT;
ALTER TABLE versements_fournisseurs ADD COLUMN IF NOT EXISTS caisse_id INTEGER;
ALTER TABLE versements_fournisseurs ADD COLUMN IF NOT EXISTS caisse_nom TEXT;
ALTER TABLE versements_prospects ADD COLUMN IF NOT EXISTS caisse_id INTEGER;
ALTER TABLE versements_prospects ADD COLUMN IF NOT EXISTS caisse_nom TEXT;
ALTER TABLE versements_vendeurs ADD COLUMN IF NOT EXISTS caisse_id INTEGER;
ALTER TABLE versements_vendeurs ADD COLUMN IF NOT EXISTS caisse_nom TEXT;

CREATE TABLE IF NOT EXISTS depots (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL,
  nom TEXT NOT NULL,
  adresse TEXT,
  responsable TEXT,
  tel TEXT,
  est_principal INTEGER NOT NULL DEFAULT 0,
  actif INTEGER NOT NULL DEFAULT 1,
  date_creation TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS stock_depots (
  id INTEGER PRIMARY KEY,
  produit_id INTEGER NOT NULL,
  depot_id INTEGER NOT NULL,
  quantite DOUBLE PRECISION NOT NULL DEFAULT 0,
  stock_min DOUBLE PRECISION DEFAULT 0,
  date_maj TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS lots_stock (
  id INTEGER PRIMARY KEY,
  produit_id INTEGER NOT NULL,
  depot_id INTEGER NOT NULL,
  numero_lot TEXT NOT NULL,
  date_expiration TEXT,
  quantite DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (quantite >= 0),
  date_reception TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_lots_stock_produit_depot_expiration
  ON lots_stock(produit_id, depot_id, date_expiration, id);

CREATE TABLE IF NOT EXISTS transferts_depots (
  id INTEGER PRIMARY KEY,
  numero TEXT NOT NULL,
  date_transfert TEXT NOT NULL,
  depot_source_id INTEGER NOT NULL,
  depot_dest_id INTEGER NOT NULL,
  statut TEXT NOT NULL,
  observations TEXT,
  cree_par TEXT NOT NULL,
  date_creation TEXT NOT NULL,
  lignes JSONB NOT NULL DEFAULT '[]'::jsonb
);

CREATE TABLE IF NOT EXISTS caisses (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL,
  nom TEXT NOT NULL,
  type_caisse TEXT NOT NULL,
  depot_id INTEGER,
  solde_initial DOUBLE PRECISION NOT NULL DEFAULT 0,
  solde_actuel DOUBLE PRECISION NOT NULL DEFAULT 0,
  est_defaut INTEGER NOT NULL DEFAULT 0,
  actif INTEGER NOT NULL DEFAULT 1,
  date_creation TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions_caisse (
  id INTEGER PRIMARY KEY,
  numero TEXT NOT NULL,
  caisse_id INTEGER NOT NULL,
  utilisateur TEXT NOT NULL,
  date_ouverture TEXT NOT NULL,
  date_fermeture TEXT,
  fond_initial DOUBLE PRECISION NOT NULL DEFAULT 0,
  total_entrees DOUBLE PRECISION NOT NULL DEFAULT 0,
  total_sorties DOUBLE PRECISION NOT NULL DEFAULT 0,
  solde_theorique DOUBLE PRECISION NOT NULL DEFAULT 0,
  montant_comptage DOUBLE PRECISION,
  ecart DOUBLE PRECISION,
  statut TEXT NOT NULL,
  notes_ouverture TEXT,
  notes_fermeture TEXT,
  cloture_par TEXT
);

CREATE TABLE IF NOT EXISTS mouvements_caisse (
  id INTEGER PRIMARY KEY,
  date_mouvement TEXT NOT NULL,
  caisse_id INTEGER NOT NULL,
  session_caisse_id INTEGER,
  sens TEXT NOT NULL,
  type_operation TEXT NOT NULL,
  montant DOUBLE PRECISION NOT NULL,
  droit_timbre DOUBLE PRECISION NOT NULL DEFAULT 0,
  solde_avant DOUBLE PRECISION NOT NULL,
  solde_apres DOUBLE PRECISION NOT NULL,
  mode TEXT NOT NULL,
  document_type TEXT,
  document_id INTEGER,
  document_numero TEXT,
  tiers_nom TEXT,
  motif TEXT,
  utilisateur TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS transferts_caisse (
  id INTEGER PRIMARY KEY,
  numero TEXT NOT NULL,
  date_transfert TEXT NOT NULL,
  caisse_source_id INTEGER NOT NULL,
  caisse_dest_id INTEGER NOT NULL,
  montant DOUBLE PRECISION NOT NULL,
  mode TEXT NOT NULL,
  reference TEXT,
  observations TEXT,
  utilisateur TEXT NOT NULL,
  date_creation TEXT NOT NULL
);
`;

async function replaceTableRows(
  client: PoolClient,
  table: string,
  columns: string[],
  rows: unknown[][]
): Promise<void> {
  validerColonnes(table, columns);
  await client.query(`DELETE FROM ${table}`);
  if (rows.length === 0) return;

  const colCount = columns.length;
  const colList = columns.join(', ');
  const batchSize = 200;

  for (let i = 0; i < rows.length; i += batchSize) {
    const batch = rows.slice(i, i + batchSize);
    const values: unknown[] = [];
    const placeholders = batch
      .map((row, rowIdx) => {
        const base = rowIdx * colCount;
        for (let c = 0; c < colCount; c++) {
          values.push(row[c] === undefined ? null : row[c]);
        }
        return `(${columns.map((_, c) => `$${base + c + 1}`).join(', ')})`;
      })
      .join(', ');
    await client.query(
      `INSERT INTO ${table} (${colList}) VALUES ${placeholders}`,
      values
    );
  }
}


/** Écrit uniquement les lignes modifiées (INSERT … ON CONFLICT DO UPDATE) et supprime celles qui ont disparu. */
async function appliquerDiff(
  client: PoolClient,
  table: string,
  columns: string[],
  d: DiffTable
): Promise<void> {
  validerColonnes(table, columns);
  const pk = columns[0];
  if (table === 'journal_audit') {
    await appliquerAuditAjoutSeul(client, columns, d);
    return;
  }
  if (d.deletes.length > 0) {
    for (let i = 0; i < d.deletes.length; i += 1000) {
      await client.query(`DELETE FROM ${table} WHERE ${pk} = ANY($1)`, [d.deletes.slice(i, i + 1000)]);
    }
  }
  if (d.upserts.length === 0) return;
  const colCount = columns.length;
  const colList = columns.join(', ');
  const maj = columns
    .slice(1)
    .map((c) => `${c} = EXCLUDED.${c}`)
    .join(', ');
  const conflit = maj ? `ON CONFLICT (${pk}) DO UPDATE SET ${maj}` : `ON CONFLICT (${pk}) DO NOTHING`;
  const batchSize = 200;
  for (let i = 0; i < d.upserts.length; i += batchSize) {
    const batch = d.upserts.slice(i, i + batchSize);
    const values: unknown[] = [];
    const placeholders = batch
      .map((row, rowIdx) => {
        const base = rowIdx * colCount;
        for (let c = 0; c < colCount; c++) values.push(row[c] === undefined ? null : row[c]);
        return `(${columns.map((_, c) => `$${base + c + 1}`).join(', ')})`;
      })
      .join(', ');
    await client.query(`INSERT INTO ${table} (${colList}) VALUES ${placeholders} ${conflit}`, values);
  }
}


/**
 * Journal d'audit : ajout seul. Nouvelles entrées insérées (jamais écrasées), anciennes entrées
 * seulement « scellées » (hash NULL -> renseigné). Aucune suppression, jamais.
 */
async function appliquerAuditAjoutSeul(client: PoolClient, columns: string[], d: DiffTable): Promise<void> {
  const colCount = columns.length;
  const colList = columns.join(', ');
  const batchSize = 200;
  for (let i = 0; i < d.upserts.length; i += batchSize) {
    const batch = d.upserts.slice(i, i + batchSize);
    const values: unknown[] = [];
    const placeholders = batch
      .map((row, rowIdx) => {
        const base = rowIdx * colCount;
        for (let c = 0; c < colCount; c++) values.push(row[c] === undefined ? null : row[c]);
        return `(${columns.map((_, c) => `$${base + c + 1}`).join(', ')})`;
      })
      .join(', ');
    await client.query(`INSERT INTO journal_audit (${colList}) VALUES ${placeholders} ON CONFLICT (id) DO NOTHING`, values);
  }
  const iHash = columns.indexOf('hash');
  const iPrec = columns.indexOf('hash_precedent');
  const aSceller = d.upserts.filter((r) => r[iHash] != null);
  for (let i = 0; i < aSceller.length; i += 500) {
    const b = aSceller.slice(i, i + 500);
    await client.query(
      `UPDATE journal_audit j SET hash_precedent = v.hp, hash = v.h
         FROM (SELECT unnest($1::int[]) AS id, unnest($2::text[]) AS hp, unnest($3::text[]) AS h) v
        WHERE j.id = v.id AND j.hash IS NULL`,
      [b.map((r) => r[0]), b.map((r) => r[iPrec]), b.map((r) => r[iHash])]
    );
  }
}

function memoriserLignes(
  tables: Record<string, { columns: string[]; rows: unknown[][] }>,
  seulement?: string[]
): void {
  // Tables surveillées (audit avant/après) + pièces comptables (contrôle des périodes verrouillées).
  for (const name of new Set([...Object.keys(SURVEILLANCE), ...tablesControlees()])) {
    if (seulement && !seulement.includes(name)) continue; // seules les tables modifiées sont à rafraîchir
    const t = tables[name];
    if (!t) continue;
    lastRows[name] = new Map(t.rows.map((r) => [String(r[0]), r]));
  }
}

function tableJournalAudit(): { columns: string[]; rows: unknown[][] } {
  return {
    columns: [
      'id', 'date_action', 'utilisateur', 'action', 'cible_type',
      'cible_id', 'details', 'reussite', 'hash_precedent', 'hash',
    ],
    rows: store.journal_audit.map((j) => [
      j.id, j.date_action, j.utilisateur, j.action, j.cible_type ?? null,
      j.cible_id ?? null, j.details ?? null, j.reussite, j.hash_precedent ?? null, j.hash ?? null,
    ]),
  };
}

/** Ajoute au journal l'audit automatique avant/après des tables surveillées ; retourne le nombre d'entrées. */
function produireAuditAutomatique(
  tables: Record<string, { columns: string[]; rows: unknown[][] }>,
  diffs: Record<string, DiffTable>
): number {
  const auteur = utilisateurCourant();
  const maintenant = new Date().toISOString();
  let n = 0;
  for (const name of Object.keys(SURVEILLANCE)) {
    const d = diffs[name];
    if (!d || diffEstVide(d)) continue;
    const entrees = genererAuditAutomatique(
      name, tables[name].columns, d.upserts, d.deletes, lastRows[name] ?? new Map()
    );
    for (const e of entrees) {
      store.journal_audit.push({
        id: store.nextId('journal_audit'),
        date_action: maintenant,
        utilisateur: auteur,
        action: e.action,
        cible_type: e.cible_type,
        cible_id: e.cible_id,
        details: e.details,
        reussite: 1,
      });
      n++;
    }
  }
  return n;
}

function memoriserEmpreintes(tables: Record<string, { columns: string[]; rows: unknown[][] }>): void {
  for (const [name, data] of Object.entries(tables)) {
    lastRowHashes[name] = diffTable(data, undefined).hashes;
  }
}

function calculerDiffs(
  tables: Record<string, { columns: string[]; rows: unknown[][] }>
): Record<string, DiffTable> {
  const out: Record<string, DiffTable> = {};
  for (const [name, data] of Object.entries(tables)) {
    out[name] = diffTable(data, lastRowHashes[name]);
    if (out[name].doublons > 0) {
      console.warn(`[PostgreSQL] ${name} : ${out[name].doublons} doublon(s) de clé primaire en mémoire (dernier conservé).`);
    }
  }
  return out;
}

function buildTableData(): Record<
  string,
  { columns: string[]; rows: unknown[][] }
> {
  const lignesVente: LigneVente[] = [];
  for (const b of store.bons_vente) {
    for (const l of b.lignes || []) {
      lignesVente.push({ ...l, bon_id: b.id });
    }
  }
  const lignesAchat: LigneAchat[] = [];
  for (const b of store.bons_achat) {
    for (const l of b.lignes || []) {
      lignesAchat.push({ ...l, bon_id: b.id });
    }
  }

  return {
    produits: {
      columns: [
        'id', 'code', 'barcode', 'designation', 'marque', 'fournisseur', 'unite',
        'facteur_conversion', 'prix_achat', 'prix_moyen_pondere', 'cout_total_stock',
        'prix_super_gros', 'prix_gros', 'prix_detail', 'prix_special', 'prix_vente',
        'tva', 'stock_actuel', 'stock_min', 'suivi_lots', 'stock_retours_pieces', 'actif', 'supprime',
      ],
      rows: store.produits.map((p) => [
        p.id, p.code, p.barcode ?? null, p.designation, p.marque ?? null,
        p.fournisseur ?? null, p.unite, p.facteur_conversion, p.prix_achat,
        p.prix_moyen_pondere, p.cout_total_stock, p.prix_super_gros, p.prix_gros,
        p.prix_detail, p.prix_special, p.prix_vente, p.tva, p.stock_actuel,
        p.stock_min, p.suivi_lots ?? 0, p.stock_retours_pieces, p.actif, p.supprime,
      ]),
    },
    clients: {
      columns: [
        'id', 'code', 'nom', 'adresse', 'tel', 'email', 'ville', 'nif', 'nis',
        'rc', 'nrc', 'ai', 'solde', 'solde_initial', 'niveau_prix', 'portail_actif',
        'password_hash', 'latitude', 'longitude', 'vendeur_id',
        'plafond_credit', 'bloquer_si_depasse',
      ],
      rows: store.clients.map((c) => [
        c.id, c.code, c.nom, c.adresse, c.tel, c.email, c.ville ?? null,
        c.nif ?? null, c.nis ?? null, c.rc ?? c.nrc ?? null, c.nrc ?? c.rc ?? null,
        c.ai ?? null, c.solde,
        c.solde_initial ?? 0, c.niveau_prix, c.portail_actif,
        c.password_hash ?? null, c.latitude ?? null, c.longitude ?? null,
        c.vendeur_id ?? null,
        Math.max(0, Number(c.plafond_credit || 0)),
        Number(c.bloquer_si_depasse ? 1 : 0),
      ]),
    },
    compteurs: {
      columns: ['prefixe', 'derniere_valeur'],
      rows: Object.entries(store.compteurs)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([prefixe, valeur]) => [prefixe, valeur]),
    },
    marques: {
      columns: ['id', 'nom', 'nom_normalise', 'date_creation'],
      rows: store.marques.map((m) => [
        m.id, m.nom, normaliserMarque(m.nom), m.date_creation ?? null,
      ]),
    },
    fournisseurs: {
      columns: [
        'id', 'code', 'nom', 'adresse', 'tel', 'email', 'ville', 'nif',
        'delai_approvisionnement_jours', 'solde', 'solde_initial',
      ],
      rows: store.fournisseurs.map((f) => [
        f.id, f.code, f.nom, f.adresse, f.tel, f.email, f.ville ?? null,
        f.nif ?? null, f.delai_approvisionnement_jours ?? 7, f.solde, f.solde_initial ?? 0,
      ]),
    },
    prix_speciaux_clients: {
      columns: [
        'id', 'client_id', 'produit_id', 'prix_special', 'date_debut',
        'date_fin', 'actif', 'date_modification',
      ],
      rows: store.prix_speciaux_clients.map((x) => [
        x.id, x.client_id, x.produit_id, x.prix_special, x.date_debut ?? null,
        x.date_fin ?? null, x.actif, x.date_modification ?? null,
      ]),
    },
    prix_paliers: {
      columns: ['id', 'produit_id', 'niveau', 'qte_min', 'prix', 'actif'],
      rows: store.prix_paliers.map((x) => [
        x.id, x.produit_id, x.niveau, x.qte_min, x.prix, x.actif,
      ]),
    },
    baremes_droit_timbre: {
      columns: [
        'id', 'date_effet', 'seuil_minimum', 'minimum_perception', 'plafond',
        'tranches', 'source', 'actif',
      ],
      rows: store.baremes_droit_timbre.map((b) => [
        b.id, b.date_effet, b.seuil_minimum, b.minimum_perception, b.plafond,
        JSON.stringify(b.tranches), b.source, b.actif,
      ]),
    },
    bons_vente: {
      columns: [
        'id', 'numero', 'date_bon', 'client_id', 'prospect_id', 'vendeur_id',
        'total', 'total_ht', 'tva_total', 'total_ttc', 'remise_type',
        'remise_valeur', 'remise_montant', 'remise_motif', 'montant_verse',
        'montant_recu', 'rendu_monnaie', 'mode_reglement', 'caissier_nom',
        'reste_payer', 'statut', 'date_echeance', 'observations', 'signature_bl',
        'signataire_nom', 'date_signature',
        'depot_id', 'depot_nom', 'caisse_id', 'caisse_nom', 'session_caisse_id',
        'droit_timbre', 'cle_idempotence',
      ],
      rows: store.bons_vente.map((b) => [
        b.id, b.numero, b.date_bon, b.client_id, b.prospect_id ?? null,
        b.vendeur_id ?? null, b.total, b.total_ht, b.tva_total, b.total_ttc,
        b.remise_type ?? null, b.remise_valeur ?? 0, b.remise_montant ?? 0,
        b.remise_motif ?? null, b.montant_verse, b.montant_recu ?? null,
        b.rendu_monnaie ?? null, b.mode_reglement ?? null, b.caissier_nom ?? null,
        b.reste_payer, b.statut, b.date_echeance ?? null, b.observations ?? null,
        b.signature_bl ?? null, b.signataire_nom ?? null, b.date_signature ?? null,
        b.depot_id ?? null, b.depot_nom ?? null, b.caisse_id ?? null,
        b.caisse_nom ?? null, b.session_caisse_id ?? null, b.droit_timbre ?? 0,
        b.cle_idempotence ?? null,
      ]),
    },
    lignes_vente: {
      columns: [
        'id', 'bon_id', 'produit_id', 'designation', 'quantite',
        'prix_unitaire', 'remise', 'niveau_prix', 'total', 'total_ht',
        'tva_taux', 'total_tva', 'total_ttc', 'lots',
      ],
      rows: lignesVente.map((l) => [
        l.id, l.bon_id, l.produit_id, l.designation, l.quantite,
        l.prix_unitaire, l.remise ?? 0, l.niveau_prix ?? null, l.total,
        l.total_ht, l.tva_taux, l.total_tva, l.total_ttc,
        JSON.stringify(l.lots || []),
      ]),
    },
    bons_achat: {
      columns: [
        'id', 'numero', 'date_bon', 'fournisseur_id', 'total', 'statut',
        'observations', 'depot_id', 'depot_nom',
      ],
      rows: store.bons_achat.map((b) => [
        b.id, b.numero, b.date_bon, b.fournisseur_id, b.total, b.statut,
        b.observations ?? null, b.depot_id ?? null, b.depot_nom ?? null,
      ]),
    },
    lignes_achat: {
      columns: [
        'id', 'bon_id', 'produit_id', 'designation', 'quantite',
        'prix_unitaire', 'total', 'tva_taux', 'total_ht', 'total_ttc',
        'numero_lot', 'date_expiration',
      ],
      rows: lignesAchat.map((l) => [
        l.id, l.bon_id, l.produit_id, l.designation, l.quantite,
        l.prix_unitaire, l.total, l.tva_taux, l.total_ht, l.total_ttc,
        l.numero_lot ?? null, l.date_expiration ?? null,
      ]),
    },
    factures: {
      columns: [
        'id', 'numero', 'date_facture', 'bon_vente_id', 'client_id',
        'total_ht', 'tva', 'total_ttc', 'statut', 'date_echeance',
        'observations', 'type_facture', 'facture_origine_id',
        'facture_origine_numero', 'motif_avoir', 'droit_timbre', 'client_nif',
        'client_nis', 'client_rc', 'client_ai', 'emetteur_nif', 'emetteur_nis',
        'emetteur_rc', 'emetteur_ai',
      ],
      rows: store.factures.map((f) => [
        f.id, f.numero, f.date_facture, f.bon_vente_id, f.client_id,
        f.total_ht, f.tva, f.total_ttc, f.statut, f.date_echeance ?? null,
        f.observations ?? null, f.type_facture ?? 'FACTURE',
        f.facture_origine_id ?? null, f.facture_origine_numero ?? null,
        f.motif_avoir ?? null, f.droit_timbre ?? 0, f.client_nif ?? null,
        f.client_nis ?? null, f.client_rc ?? null, f.client_ai ?? null,
        f.emetteur_nif ?? null, f.emetteur_nis ?? null, f.emetteur_rc ?? null,
        f.emetteur_ai ?? null,
      ]),
    },
    devis: {
      columns: [
        'id', 'numero', 'date_devis', 'date_validite', 'client_id', 'vendeur_id',
        'total_ht', 'tva_total', 'total_ttc', 'remise_type', 'remise_valeur',
        'remise_montant', 'remise_motif', 'remise', 'statut', 'observations',
        'bon_vente_id', 'lignes',
      ],
      rows: store.devis.map((dv) => [
        dv.id, dv.numero, dv.date_devis, dv.date_validite ?? null, dv.client_id,
        dv.vendeur_id ?? null, dv.total_ht, dv.tva_total, dv.total_ttc,
        dv.remise_type ?? 'aucune', dv.remise_valeur ?? 0,
        dv.remise_montant ?? 0, dv.remise_motif ?? null, dv.remise ?? 0,
        dv.statut, dv.observations ?? null, dv.bon_vente_id ?? null,
        JSON.stringify(dv.lignes || []),
      ]),
    },
    versements_clients: {
      columns: [
        'id', 'numero', 'date_vers', 'client_id', 'vendeur_id', 'montant',
        'droit_timbre', 'mode', 'reference', 'observations', 'caisse_id', 'caisse_nom',
      ],
      rows: store.versements_clients.map((v) => [
        v.id, v.numero, v.date_vers, v.client_id, v.vendeur_id ?? null,
        v.montant, v.droit_timbre ?? 0, v.mode, v.reference ?? null, v.observations ?? null,
        v.caisse_id ?? null, v.caisse_nom ?? null,
      ]),
    },
    versements_fournisseurs: {
      columns: [
        'id', 'numero', 'date_vers', 'fournisseur_id', 'montant', 'mode',
        'reference', 'observations', 'caisse_id', 'caisse_nom',
      ],
      rows: store.versements_fournisseurs.map((v) => [
        v.id, v.numero, v.date_vers, v.fournisseur_id, v.montant, v.mode,
        v.reference ?? null, v.observations ?? null,
        v.caisse_id ?? null, v.caisse_nom ?? null,
      ]),
    },
    versements_prospects: {
      columns: [
        'id', 'numero', 'date_vers', 'prospect_id', 'vendeur_id', 'montant',
        'droit_timbre', 'mode', 'reference', 'caisse_id', 'caisse_nom',
      ],
      rows: store.versements_prospects.map((v) => [
        v.id, v.numero, v.date_vers, v.prospect_id, v.vendeur_id ?? null,
        v.montant, v.droit_timbre ?? 0, v.mode, v.reference ?? null,
        v.caisse_id ?? null, v.caisse_nom ?? null,
      ]),
    },
    versements_vendeurs: {
      columns: [
        'id', 'numero', 'date_vers', 'vendeur_id', 'montant', 'mode',
        'reference', 'observations', 'statut', 'cree_par', 'date_creation',
        'caisse_id', 'caisse_nom',
      ],
      rows: store.versements_vendeurs.map((v) => [
        v.id, v.numero, v.date_vers, v.vendeur_id, v.montant, v.mode,
        v.reference ?? null, v.observations ?? null, v.statut,
        v.cree_par ?? null, v.date_creation,
        v.caisse_id ?? null, v.caisse_nom ?? null,
      ]),
    },
    commandes_clients: {
      columns: [
        'id', 'numero', 'client_id', 'vendeur_id', 'date_commande', 'statut',
        'montant_total', 'observations', 'bon_vente_id', 'lignes',
        'reservation_depot_id', 'reservation_expire_a', 'cle_idempotence',
      ],
      rows: store.commandes_clients.map((c) => [
        c.id, c.numero, c.client_id, c.vendeur_id ?? null, c.date_commande,
        c.statut, c.montant_total, c.observations ?? null,
        c.bon_vente_id ?? null, JSON.stringify(c.lignes || []),
        c.reservation_depot_id ?? null, c.reservation_expire_a ?? null,
        c.cle_idempotence ?? null,
      ]),
    },
    commandes_prospects: {
      columns: [
        'id', 'numero', 'prospect_id', 'vendeur_id', 'date_commande', 'statut',
        'montant_total', 'observations', 'lignes',
      ],
      rows: store.commandes_prospects.map((c) => [
        c.id, c.numero, c.prospect_id, c.vendeur_id ?? null, c.date_commande,
        c.statut, c.montant_total, c.observations ?? null,
        JSON.stringify(c.lignes || []),
      ]),
    },
    vendeurs: {
      columns: [
        'id', 'code', 'nom', 'tel', 'actif', 'password_hash', 'session_salt',
      ],
      rows: store.vendeurs.map((v) => [
        v.id, v.code, v.nom, v.tel, v.actif, v.password_hash ?? null,
        v.session_salt ?? null,
      ]),
    },
    stock_camion_vendeur: {
      columns: [
        'id', 'vendeur_id', 'produit_id', 'quantite_colis', 'quantite_pieces',
        'lots', 'date_maj',
      ],
      rows: store.stock_camion_vendeur.map((s) => [
        s.id, s.vendeur_id, s.produit_id, s.quantite_colis, s.quantite_pieces,
        JSON.stringify(s.lots || []), s.date_maj,
      ]),
    },
    bons_chargement: {
      columns: [
        'id', 'numero', 'date_chargement', 'vendeur_id', 'statut',
        'total_colis', 'total_pieces', 'observations', 'depot_id', 'depot_nom', 'lignes',
      ],
      rows: store.bons_chargement.map((b) => [
        b.id, b.numero, b.date_chargement, b.vendeur_id, b.statut,
        b.total_colis, b.total_pieces, b.observations ?? null,
        b.depot_id ?? null, b.depot_nom ?? null,
        JSON.stringify(b.lignes || []),
      ]),
    },
    dechargements_camion: {
      columns: [
        'id', 'numero', 'date_dechargement', 'vendeur_id', 'statut',
        'observations', 'motif_rejet', 'traite_par', 'depot_id', 'depot_nom', 'lignes',
      ],
      rows: store.dechargements_camion.map((d) => [
        d.id, d.numero, d.date_dechargement, d.vendeur_id, d.statut,
        d.observations ?? null, d.motif_rejet ?? null, d.traite_par ?? null,
        d.depot_id ?? null, d.depot_nom ?? null,
        JSON.stringify(d.lignes || []),
      ]),
    },
    retours_vente: {
      columns: [
        'id', 'numero', 'date_retour', 'bon_vente_id', 'client_id',
        'total_ht', 'tva_total', 'total', 'caisse_id', 'caisse_nom', 'rembourse_caisse',
        'motif', 'observations', 'statut', 'depot_id', 'depot_nom', 'lignes',
      ],
      rows: store.retours_vente.map((r) => [
        r.id, r.numero, r.date_retour, r.bon_vente_id ?? null, r.client_id,
        r.total_ht ?? r.total, r.tva_total ?? 0, r.total,
        r.caisse_id ?? null, r.caisse_nom ?? null, Boolean(r.rembourse_caisse),
        r.motif ?? null, r.observations ?? null, r.statut,
        r.depot_id ?? null, r.depot_nom ?? null,
        JSON.stringify(r.lignes || []),
      ]),
    },
    retours_achat: {
      columns: [
        'id', 'numero', 'date_retour', 'bon_achat_id', 'fournisseur_id',
        'total_ht', 'tva_total', 'total', 'motif', 'observations', 'statut',
        'depot_id', 'depot_nom', 'lignes',
      ],
      rows: store.retours_achat.map((r) => [
        r.id, r.numero, r.date_retour, r.bon_achat_id ?? null,
        r.fournisseur_id, r.total_ht ?? r.total, r.tva_total ?? 0, r.total,
        r.motif ?? null, r.observations ?? null, r.statut,
        r.depot_id ?? null, r.depot_nom ?? null, JSON.stringify(r.lignes || []),
      ]),
    },
    retours_vendeur: {
      columns: [
        'id', 'numero', 'date_retour', 'vendeur_id', 'retourne_par', 'motif',
        'decision', 'imputation', 'statut', 'valeur_totale', 'observations',
        'motif_rejet', 'traite_par', 'date_traitement', 'depot_id', 'depot_nom', 'lignes',
      ],
      rows: store.retours_vendeur.map((r) => [
        r.id, r.numero, r.date_retour, r.vendeur_id, r.retourne_par ?? null,
        r.motif, r.decision, r.imputation, r.statut, r.valeur_totale,
        r.observations ?? null, r.motif_rejet ?? null, r.traite_par ?? null,
        r.date_traitement ?? null, r.depot_id ?? null, r.depot_nom ?? null, JSON.stringify(r.lignes || []),
      ]),
    },
    prospects_clients: {
      columns: [
        'id', 'code', 'nom', 'tel', 'adresse', 'wilaya', 'latitude',
        'longitude', 'vendeur_id', 'date_creation', 'statut', 'client_id',
        'solde',
      ],
      rows: store.prospects_clients.map((p) => [
        p.id, p.code, p.nom, p.tel ?? null, p.adresse ?? null,
        p.wilaya ?? null, p.latitude ?? null, p.longitude ?? null,
        p.vendeur_id ?? null, p.date_creation, p.statut,
        p.client_id ?? null, p.solde,
      ]),
    },
    tournee_pointages: {
      columns: [
        'id', 'client_id', 'vendeur_id', 'code_client', 'nom_client',
        'latitude', 'longitude', 'date_pointage', 'observations',
      ],
      rows: store.tournee_pointages.map((t) => [
        t.id, t.client_id ?? null, t.vendeur_id, t.code_client ?? null,
        t.nom_client ?? null, t.latitude ?? null, t.longitude ?? null,
        t.date_pointage, t.observations ?? null,
      ]),
    },
    mouvements_stock: {
      columns: [
        'id', 'date_mouvement', 'date_document', 'produit_id', 'depot_id', 'depot_nom',
        'type_mouvement', 'quantite', 'stock_avant', 'stock_apres', 'cout_unitaire',
        'valeur', 'pmp_apres', 'document_type', 'document_id', 'document_numero',
        'tiers_nom', 'motif', 'lots', 'utilisateur',
      ],
      rows: store.mouvements_stock.map((m) => [
        m.id, m.date_mouvement, m.date_document ?? null, m.produit_id,
        m.depot_id ?? null, m.depot_nom ?? null,
        m.type_mouvement, m.quantite, m.stock_avant, m.stock_apres,
        m.cout_unitaire, m.valeur, m.pmp_apres ?? null,
        m.document_type ?? null, m.document_id ?? null,
        m.document_numero ?? null, m.tiers_nom ?? null, m.motif ?? null,
        JSON.stringify(m.lots || []), m.utilisateur,
      ]),
    },
    depots: {
      columns: [
        'id', 'code', 'nom', 'adresse', 'responsable', 'tel',
        'est_principal', 'actif', 'date_creation',
      ],
      rows: store.depots.map((d) => [
        d.id, d.code, d.nom, d.adresse ?? null, d.responsable ?? null,
        d.tel ?? null, d.est_principal, d.actif, d.date_creation,
      ]),
    },
    stock_depots: {
      columns: ['id', 'produit_id', 'depot_id', 'quantite', 'stock_min', 'date_maj'],
      rows: store.stock_depots.map((sd) => [
        sd.id, sd.produit_id, sd.depot_id, sd.quantite, sd.stock_min ?? 0, sd.date_maj,
      ]),
    },
    lots_stock: {
      columns: [
        'id', 'produit_id', 'depot_id', 'numero_lot',
        'date_expiration', 'quantite', 'date_reception',
      ],
      rows: store.lots_stock.map((lot) => [
        lot.id, lot.produit_id, lot.depot_id, lot.numero_lot,
        lot.date_expiration, lot.quantite, lot.date_reception,
      ]),
    },
    transferts_depots: {
      columns: [
        'id', 'numero', 'date_transfert', 'depot_source_id', 'depot_dest_id',
        'statut', 'observations', 'cree_par', 'date_creation', 'lignes',
      ],
      rows: store.transferts_depots.map((t) => [
        t.id, t.numero, t.date_transfert, t.depot_source_id, t.depot_dest_id,
        t.statut, t.observations ?? null, t.cree_par, t.date_creation,
        JSON.stringify(t.lignes || []),
      ]),
    },
    caisses: {
      columns: [
        'id', 'code', 'nom', 'type_caisse', 'depot_id', 'solde_initial',
        'solde_actuel', 'est_defaut', 'actif', 'date_creation',
      ],
      rows: store.caisses.map((c) => [
        c.id, c.code, c.nom, c.type_caisse, c.depot_id ?? null,
        c.solde_initial, c.solde_actuel, c.est_defaut, c.actif, c.date_creation,
      ]),
    },
    sessions_caisse: {
      columns: [
        'id', 'numero', 'caisse_id', 'utilisateur', 'date_ouverture', 'date_fermeture',
        'fond_initial', 'total_entrees', 'total_sorties', 'solde_theorique',
        'montant_comptage', 'ecart', 'statut', 'notes_ouverture', 'notes_fermeture',
        'cloture_par',
      ],
      rows: store.sessions_caisse.map((s) => [
        s.id, s.numero, s.caisse_id, s.utilisateur, s.date_ouverture,
        s.date_fermeture ?? null, s.fond_initial, s.total_entrees,
        s.total_sorties, s.solde_theorique, s.montant_comptage ?? null,
        s.ecart ?? null, s.statut, s.notes_ouverture ?? null,
        s.notes_fermeture ?? null, s.cloture_par ?? null,
      ]),
    },
    mouvements_caisse: {
      columns: [
        'id', 'date_mouvement', 'caisse_id', 'session_caisse_id', 'sens',
        'type_operation', 'montant', 'droit_timbre', 'solde_avant', 'solde_apres', 'mode',
        'document_type', 'document_id', 'document_numero', 'tiers_nom',
        'motif', 'utilisateur',
      ],
      rows: store.mouvements_caisse.map((m) => [
        m.id, m.date_mouvement, m.caisse_id, m.session_caisse_id ?? null,
        m.sens, m.type_operation, m.montant, m.droit_timbre ?? 0, m.solde_avant, m.solde_apres,
        m.mode, m.document_type ?? null, m.document_id ?? null,
        m.document_numero ?? null, m.tiers_nom ?? null, m.motif ?? null,
        m.utilisateur,
      ]),
    },
    transferts_caisse: {
      columns: [
        'id', 'numero', 'date_transfert', 'caisse_source_id', 'caisse_dest_id',
        'montant', 'mode', 'reference', 'observations', 'utilisateur', 'date_creation',
      ],
      rows: store.transferts_caisse.map((t) => [
        t.id, t.numero, t.date_transfert, t.caisse_source_id, t.caisse_dest_id,
        t.montant, t.mode, t.reference ?? null, t.observations ?? null,
        t.utilisateur, t.date_creation,
      ]),
    },
    utilisateurs: {
      columns: [
        'id', 'username', 'nom_complet', 'password_hash', 'role', 'actif',
        'doit_changer_mdp', 'date_creation', 'derniere_connexion', 'cree_par',
        'totp_secret_enc', 'totp_enabled', 'totp_backup_codes', 'totp_last_used_step',
      ],
      rows: store.utilisateurs.map((u) => [
        u.id, u.username, u.nom_complet, u.password_hash, u.role, u.actif,
        u.doit_changer_mdp, u.date_creation, u.derniere_connexion ?? null,
        u.cree_par ?? null,
        u.totp_secret_enc ?? null,
        u.totp_enabled ?? 0,
        u.totp_backup_codes ?? null,
        u.totp_last_used_step ?? null,
      ]),
    },
    journal_audit: tableJournalAudit(),
    profils_entreprise: {
      columns: [
        'id', 'code', 'nom', 'type_profil', 'forme_juridique', 'activite',
        'capital_social', 'adresse', 'telephone', 'telephone2', 'email',
        'site_web', 'ville', 'code_postal', 'nif', 'nis', 'nrc',
        'registre_commerce', 'art_imp', 'banque', 'rib', 'devise',
        'tva_defaut', 'prefixe_bv', 'prefixe_facture', 'pied_page',
        'logo_data', 'est_defaut', 'actif', 'date_creation',
      ],
      rows: store.profils_entreprise.map((pr) => [
        pr.id, pr.code, pr.nom, pr.type_profil, pr.forme_juridique ?? null,
        pr.activite ?? null, pr.capital_social ?? null, pr.adresse,
        pr.telephone, pr.telephone2 ?? null, pr.email, pr.site_web ?? null,
        pr.ville, pr.code_postal ?? null, pr.nif, pr.nis, pr.nrc,
        pr.registre_commerce ?? null, pr.art_imp, pr.banque ?? null,
        pr.rib ?? null, pr.devise ?? null, pr.tva_defaut ?? null,
        pr.prefixe_bv ?? null, pr.prefixe_facture ?? null,
        pr.pied_page ?? null, pr.logo_data ?? null, pr.est_defaut,
        pr.actif, pr.date_creation ?? null,
      ]),
    },
    lignes_devis: {
      columns: [
        'id', 'devis_id', 'produit_id', 'designation', 'quantite',
        'prix_unitaire', 'remise', 'niveau_prix', 'total', 'total_ht',
        'tva_taux', 'total_tva', 'total_ttc',
      ],
      rows: store.devis.flatMap((dv) =>
        (dv.lignes || []).map((l) => [
          l.id, dv.id, l.produit_id, l.designation, l.quantite,
          l.prix_unitaire, l.remise ?? 0, l.niveau_prix ?? null,
          l.total, l.total_ht, l.tva_taux, l.total_tva, l.total_ttc,
        ])
      ),
    },
    license_state: {
      columns: [
        'id', 'license_id', 'installation_id', 'license_token', 'license_payload',
        'status', 'last_verified_at', 'last_sync_at', 'grace_period_ends_at',
        'is_valid', 'is_read_only', 'created_at', 'updated_at'
      ],
      rows: store.license ? [[
        1,
        store.license.licenseId,
        store.license.installationId,
        store.license.signedToken,
        JSON.stringify(store.license.payload),
        store.license.status,
        store.license.lastVerifiedAt,
        store.license.lastSyncAt ?? null,
        store.license.gracePeriodEndsAt ?? null,
        store.license.isValid,
        store.license.isReadOnly,
        new Date().toISOString(),
        new Date().toISOString()
      ]] : [],
    },
  };
}

function getConfigEntries(): Record<string, unknown> {
  return {
    document_profils: store.document_profils,
    delai_reservation_commandes_heures: store.delai_reservation_commandes_heures,
    unites_custom: store.unites_custom,
    sequences: store.getSeqSnapshot(),
    installation_id: store.installation_id,
  };
}

async function flushAllOrDiff(forceAll: boolean): Promise<void> {
  if (!pgActive || !pool) return;
  const tables = buildTableData();
  const configs = getConfigEntries();
  const diffs = forceAll ? null : calculerDiffs(tables);

  // Périodes verrouillées : aucune pièce datée dans une période clôturée ne peut être créée,
  // modifiée, annulée ou supprimée, quelle que soit la route utilisée.
  if (!forceAll) controlerPeriodes(tables, diffs!, lastRows);

  // Audit automatique avant/après + scellement de la chaîne (hors remplacement complet).
  const nbAvantAuto = store.journal_audit.length;
  if (!forceAll) {
    const ajoutees = produireAuditAutomatique(tables, diffs!);
    const scelles = sceller(store.journal_audit);
    if (ajoutees > 0 || scelles > 0) {
      tables.journal_audit = tableJournalAudit();
      diffs!.journal_audit = diffTable(tables.journal_audit, lastRowHashes.journal_audit);
    }
  }

  const tablesModifiees = Object.keys(tables).filter((n) => forceAll || !diffEstVide(diffs![n]));
  const configHash = sha(configs);
  const configDirty = forceAll || lastHashes.__app_config !== configHash;

  if (tablesModifiees.length === 0 && !configDirty) return;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const name of tablesModifiees) {
      if (forceAll && name !== 'journal_audit') {
        // Remplacement complet : premier démarrage ou restauration d'une sauvegarde applicative.
        await replaceTableRows(client, name, tables[name].columns, tables[name].rows);
      } else {
        // Le journal d'audit n'est jamais remplacé : ajout seul, même en remplacement complet.
        const d = forceAll ? diffTable(tables[name], undefined) : diffs![name];
        await appliquerDiff(client, name, tables[name].columns, d);
      }
    }
    if (configDirty) {
      for (const [key, value] of Object.entries(configs)) {
        await client.query(
          `INSERT INTO app_config (key, value) VALUES ($1, $2::jsonb)
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
          [key, JSON.stringify(value)]
        );
      }
    }
    await client.query('COMMIT');
    // Les empreintes ne sont mises à jour qu'après un COMMIT réussi.
    for (const name of tablesModifiees) {
      lastRowHashes[name] = forceAll
        ? diffTable(tables[name], undefined).hashes
        : diffs![name].hashes;
    }
    memoriserLignes(tables, forceAll ? undefined : tablesModifiees);
    if (configDirty) lastHashes.__app_config = configHash;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    // Les audits automatiques de cette validation ne doivent pas rester en mémoire.
    if (!forceAll) store.journal_audit.splice(nbAvantAuto);
    throw err;
  } finally {
    client.release();
  }
}

async function hydrateFromPostgres(): Promise<void> {
  if (!pool) return;
  const q = async <T = any>(sql: string): Promise<T[]> => {
    const res = await pool!.query(sql);
    return res.rows as T[];
  };

  store.produits = (await q<Produit>('SELECT * FROM produits ORDER BY id')).map((p) => ({
    ...p,
    code: p.code || `PRD-${p.id}`,
    designation: p.designation || 'Produit',
    unite: p.unite || 'Pièce',
    facteur_conversion: Number(p.facteur_conversion || 1),
    prix_achat: Number(p.prix_achat || 0),
    prix_moyen_pondere: Number(p.prix_moyen_pondere || p.prix_achat || 0),
    cout_total_stock: Number(p.cout_total_stock || 0),
    prix_super_gros: Number(p.prix_super_gros || 0),
    prix_gros: Number(p.prix_gros || 0),
    prix_detail: Number(p.prix_detail || p.prix_vente || 0),
    prix_special: Number(p.prix_special || 0),
    prix_vente: Number(p.prix_vente || p.prix_detail || 0),
    tva: Number(p.tva || 0),
    stock_actuel: Number(p.stock_actuel || 0),
    stock_min: Number(p.stock_min || 0),
    stock_retours_pieces: Number(p.stock_retours_pieces || 0),
    actif: Number(p.actif ?? 1),
    supprime: Number(p.supprime ?? 0),
  }));
  store.clients = (await q<Client>('SELECT * FROM clients ORDER BY id')).map((c) => {
    // Normalisation des champs RC/NRC : conserver les valeurs distinctes si présentes
    const rcVal = c.rc ?? '';
    const nrcVal = c.nrc ?? '';
    return {
      ...c,
      code: c.code || `CLT-${c.id}`,
      nom: c.nom || 'Client',
      adresse: c.adresse ?? '',
      tel: c.tel ?? '',
      email: c.email ?? '',
      rc: rcVal,
      nrc: nrcVal,
      ai: c.ai ?? '',
      solde: Number(c.solde || 0),
      solde_initial: Number(c.solde_initial || 0),
      niveau_prix: (c.niveau_prix || 'detail') as Client['niveau_prix'],
      portail_actif: Number(c.portail_actif ?? 1),
      plafond_credit: Math.max(0, Number(c.plafond_credit || 0)),
      bloquer_si_depasse: Number(c.bloquer_si_depasse ? 1 : 0),
    };
  });
  store.fournisseurs = (await q<Fournisseur>('SELECT * FROM fournisseurs ORDER BY id')).map((f) => ({
    ...f,
    code: f.code || `FRN-${f.id}`,
    nom: f.nom || 'Fournisseur',
    adresse: f.adresse ?? '',
    tel: f.tel ?? '',
    email: f.email ?? '',
    delai_approvisionnement_jours: Number(f.delai_approvisionnement_jours ?? 7),
    solde: Number(f.solde || 0),
    solde_initial: Number(f.solde_initial || 0),
  }));
  store.prix_speciaux_clients = await q<PrixSpecialClient>(
    'SELECT * FROM prix_speciaux_clients ORDER BY id'
  );
  store.prix_paliers = await q<PrixPalier>('SELECT * FROM prix_paliers ORDER BY id');
  const baremes = await q<BaremeDroitTimbre>(
    'SELECT * FROM baremes_droit_timbre ORDER BY date_effet'
  );
  if (baremes.length > 0) {
    store.baremes_droit_timbre = baremes.map((bareme) => ({
      ...bareme,
      plafond: bareme.plafond === null ? null : Number(bareme.plafond),
      seuil_minimum: Number(bareme.seuil_minimum),
      minimum_perception: Number(bareme.minimum_perception),
      actif: Number(bareme.actif),
      tranches: Array.isArray(bareme.tranches) ? bareme.tranches : [],
    }));
  }

  const bvRows = await q<Omit<BonVente, 'lignes'>>('SELECT * FROM bons_vente ORDER BY id');
  const lvRows = await q<LigneVente>('SELECT * FROM lignes_vente ORDER BY id');
  const lvByBon = new Map<number, LigneVente[]>();
  for (const l of lvRows) {
    const arr = lvByBon.get(l.bon_id) || [];
    arr.push(l);
    lvByBon.set(l.bon_id, arr);
  }
  store.bons_vente = bvRows.map((b) => ({
    ...b,
    droit_timbre: Number(b.droit_timbre || 0),
    montant_recu: b.montant_recu ?? null,
    rendu_monnaie: b.rendu_monnaie ?? null,
    mode_reglement: b.mode_reglement ?? null,
    caissier_nom: b.caissier_nom ?? null,
    date_echeance: b.date_echeance ?? null,
    lignes: lvByBon.get(b.id) || [],
  }));

  const baRows = await q<Omit<BonAchat, 'lignes'>>('SELECT * FROM bons_achat ORDER BY id');
  const laRows = await q<LigneAchat>('SELECT * FROM lignes_achat ORDER BY id');
  const laByBon = new Map<number, LigneAchat[]>();
  for (const l of laRows) {
    const arr = laByBon.get(l.bon_id) || [];
    arr.push(l);
    laByBon.set(l.bon_id, arr);
  }
  store.bons_achat = baRows.map((b) => ({ ...b, lignes: laByBon.get(b.id) || [] }));

  store.factures = await q<Facture>('SELECT * FROM factures ORDER BY id');
  store.devis = (await q<Devis>('SELECT * FROM devis ORDER BY id')).map((dv) => ({
    ...dv,
    total_ht: Number(dv.total_ht || 0),
    tva_total: Number(dv.tva_total || 0),
    total_ttc: Number(dv.total_ttc || 0),
    remise_valeur: Number(dv.remise_valeur || 0),
    remise_montant: Number(dv.remise_montant || 0),
    remise: Number(dv.remise || 0),
    lignes: Array.isArray(dv.lignes) ? dv.lignes : [],
  }));

  // Charger les lignes de devis depuis la table dédiée (si elle existe)
  let ldRows: any[] = [];
  try {
    ldRows = await q<any>('SELECT * FROM lignes_devis ORDER BY id');
  } catch {
    // Table pas encore créée (migration en cours), on garde les lignes JSON
  }
  if (ldRows.length > 0) {
    const ldByDevis = new Map<number, any[]>();
    for (const l of ldRows) {
      const arr = ldByDevis.get(l.devis_id) || [];
      arr.push(l);
      ldByDevis.set(l.devis_id, arr);
    }
    store.devis = store.devis.map((dv) => ({
      ...dv,
      lignes: ldByDevis.get(dv.id) || dv.lignes || [],
    }));
  }

  store.versements_clients = (await q<VersementClient>(
    'SELECT * FROM versements_clients ORDER BY id'
  )).map((v) => ({ ...v, droit_timbre: Number(v.droit_timbre || 0) }));
  store.versements_fournisseurs = await q<VersementFournisseur>(
    'SELECT * FROM versements_fournisseurs ORDER BY id'
  );
  store.versements_prospects = (await q<VersementProspect>(
    'SELECT * FROM versements_prospects ORDER BY id'
  )).map((v) => ({ ...v, droit_timbre: Number(v.droit_timbre || 0) }));
  store.versements_vendeurs = await q<VersementVendeur>(
    'SELECT * FROM versements_vendeurs ORDER BY id'
  );
  store.commandes_clients = await q<CommandeClient>(
    'SELECT * FROM commandes_clients ORDER BY id'
  );
  store.commandes_prospects = await q<CommandeProspect>(
    'SELECT * FROM commandes_prospects ORDER BY id'
  );
  store.vendeurs = await q<Vendeur>('SELECT * FROM vendeurs ORDER BY id');
  store.stock_camion_vendeur = (await q<StockCamionItem>(
    'SELECT * FROM stock_camion_vendeur ORDER BY id'
  )).map((s) => ({
    ...s,
    lots: Array.isArray(s.lots) ? s.lots : [],
  }));
  store.bons_chargement = await q<BonChargement>(
    'SELECT * FROM bons_chargement ORDER BY id'
  );
  store.dechargements_camion = await q<DechargementCamion>(
    'SELECT * FROM dechargements_camion ORDER BY id'
  );
  store.retours_vente = await q<RetourVente>('SELECT * FROM retours_vente ORDER BY id');
  store.retours_achat = await q<RetourAchat>('SELECT * FROM retours_achat ORDER BY id');
  store.retours_vendeur = await q<RetourVendeur>(
    'SELECT * FROM retours_vendeur ORDER BY id'
  );
  store.prospects_clients = await q<ProspectClient>(
    'SELECT * FROM prospects_clients ORDER BY id'
  );
  store.tournee_pointages = await q<TourneePointage>(
    'SELECT * FROM tournee_pointages ORDER BY id'
  );
  store.mouvements_stock = await q<MouvementStock>(
    'SELECT * FROM mouvements_stock ORDER BY id'
  );
  store.depots = (await q<Depot>('SELECT * FROM depots ORDER BY id')).map((d) => ({
    ...d,
    est_principal: Number(d.est_principal || 0),
    actif: Number(d.actif ?? 1),
  }));
  store.stock_depots = (await q<StockDepot>('SELECT * FROM stock_depots ORDER BY id')).map(
    (sd) => ({
      ...sd,
      quantite: Number(sd.quantite || 0),
      stock_min: Number(sd.stock_min || 0),
    })
  );
  store.lots_stock = await q<StockLot>('SELECT * FROM lots_stock ORDER BY id');
  store.transferts_depots = (
    await q<TransfertDepot>('SELECT * FROM transferts_depots ORDER BY id')
  ).map((t) => ({
    ...t,
    lignes: Array.isArray(t.lignes) ? t.lignes : [],
  }));
  store.caisses = (await q<Caisse>('SELECT * FROM caisses ORDER BY id')).map((c) => ({
    ...c,
    solde_initial: Number(c.solde_initial || 0),
    solde_actuel: Number(c.solde_actuel || 0),
    est_defaut: Number(c.est_defaut || 0),
    actif: Number(c.actif ?? 1),
  }));
  store.sessions_caisse = (
    await q<SessionCaisse>('SELECT * FROM sessions_caisse ORDER BY id')
  ).map((s) => ({
    ...s,
    fond_initial: Number(s.fond_initial || 0),
    total_entrees: Number(s.total_entrees || 0),
    total_sorties: Number(s.total_sorties || 0),
    solde_theorique: Number(s.solde_theorique || 0),
    montant_comptage: s.montant_comptage != null ? Number(s.montant_comptage) : null,
    ecart: s.ecart != null ? Number(s.ecart) : null,
  }));
  store.mouvements_caisse = (
    await q<MouvementCaisse>('SELECT * FROM mouvements_caisse ORDER BY id')
  ).map((m) => ({
    ...m,
    droit_timbre: Number(m.droit_timbre || 0),
    montant: Number(m.montant || 0),
    solde_avant: Number(m.solde_avant || 0),
    solde_apres: Number(m.solde_apres || 0),
  }));
  store.transferts_caisse = (
    await q<TransfertCaisse>('SELECT * FROM transferts_caisse ORDER BY id')
  ).map((t) => ({
    ...t,
    montant: Number(t.montant || 0),
  }));
  store.utilisateurs = await q<Utilisateur>('SELECT * FROM utilisateurs ORDER BY id');
  store.journal_audit = await q<JournalAudit>('SELECT * FROM journal_audit ORDER BY id');
  store.profils_entreprise = await q<ProfilEntreprise>(
    'SELECT * FROM profils_entreprise ORDER BY id'
  );

  store.compteurs = Object.fromEntries(
    (await q<{ prefixe: string; derniere_valeur: string | number }>(
      'SELECT prefixe, derniere_valeur FROM compteurs'
    )).map((r) => [r.prefixe, Number(r.derniere_valeur)])
  );

  const cfgRows = await q<{ key: string; value: any }>('SELECT key, value FROM app_config');
  for (const row of cfgRows) {
    if (row.key === 'document_profils' && row.value) store.document_profils = row.value;
    if (row.key === 'delai_reservation_commandes_heures') {
      store.delai_reservation_commandes_heures = Math.min(
        720,
        Math.max(1, Math.trunc(Number(row.value) || 24))
      );
    }
    if (row.key === 'unites_custom' && Array.isArray(row.value)) {
      store.unites_custom = row.value;
    }
    if (row.key === 'sequences' && row.value) {
      store.restoreSeqSnapshot(row.value);
    }
    if (row.key === 'installation_id' && row.value) {
      store.installation_id = row.value as string;
    }
  }

  // Load license state from database
  try {
    const licenseResult = await q<{
      license_id: string;
      installation_id: string;
      license_token: string;
      license_payload: any;
      status: string;
      last_verified_at: number;
      last_sync_at: number | null;
      grace_period_ends_at: number | null;
      is_valid: boolean;
      is_read_only: boolean;
    }>('SELECT * FROM license_state WHERE id = 1');
    if (licenseResult.length > 0) {
      const l = licenseResult[0];
      const licenseState: LicenseState = {
        licenseId: l.license_id,
        installationId: l.installation_id,
        payload: l.license_payload,
        signedToken: l.license_token,
        lastVerifiedAt: Number(l.last_verified_at),
        lastSyncAt: l.last_sync_at ? Number(l.last_sync_at) : null,
        gracePeriodEndsAt: l.grace_period_ends_at ? Number(l.grace_period_ends_at) : null,
        isValid: l.is_valid,
        isReadOnly: l.is_read_only,
        status: l.status as LicenseState['status']
      };
      store.license = licenseState;
    }
  } catch {
    // Table may not exist yet (migration pending)
  }

  // Marques : table dédiée (migration automatique depuis l'ancienne clé app_config.marques_custom)
  let marquesRows = await q<Marque>('SELECT id, nom, date_creation FROM marques ORDER BY id');
  if (marquesRows.length === 0) {
    const legacy = cfgRows.find((r) => r.key === 'marques_custom');
    const vus = new Set<string>();
    const noms: string[] = [];
    const ajouter = (n: unknown) => {
      const nom = String(n ?? '').trim();
      const cle = normaliserMarque(nom);
      if (nom && !vus.has(cle)) {
        vus.add(cle);
        noms.push(nom);
      }
    };
    if (legacy && Array.isArray(legacy.value)) legacy.value.forEach(ajouter);
    store.produits.forEach((p) => ajouter(p.marque));
    const jour = new Date().toISOString().slice(0, 10);
    for (let i = 0; i < noms.length; i++) {
      await pool!.query(
        'INSERT INTO marques (id, nom, nom_normalise, date_creation) VALUES ($1, $2, $3, $4)',
        [i + 1, noms[i], normaliserMarque(noms[i]), jour]
      );
    }
    await q("DELETE FROM app_config WHERE key = 'marques_custom'");
    marquesRows = await q<Marque>('SELECT id, nom, date_creation FROM marques ORDER BY id');
  }
  store.marques = marquesRows;

  // Ensure sequence counters are always >= max(id) of loaded rows
  const maxIds: Record<string, number> = {
    produits: Math.max(0, ...store.produits.map((x) => x.id)),
    clients: Math.max(0, ...store.clients.map((x) => x.id)),
    fournisseurs: Math.max(0, ...store.fournisseurs.map((x) => x.id)),
    prix_speciaux_clients: Math.max(0, ...store.prix_speciaux_clients.map((x) => x.id)),
    prix_paliers: Math.max(0, ...store.prix_paliers.map((x) => x.id)),
    baremes_droit_timbre: Math.max(0, ...store.baremes_droit_timbre.map((x) => x.id)),
    bons_vente: Math.max(0, ...store.bons_vente.map((x) => x.id)),
    lignes_vente: Math.max(0, ...lvRows.map((x) => x.id)),
    bons_achat: Math.max(0, ...store.bons_achat.map((x) => x.id)),
    lignes_achat: Math.max(0, ...laRows.map((x) => x.id)),
    factures: Math.max(0, ...store.factures.map((x) => x.id)),
    devis: Math.max(0, ...store.devis.map((x) => x.id)),
    lignes_devis: Math.max(0, ...store.devis.flatMap((dv) => (dv.lignes || []).map((l) => l.id || 0))),
    versements_clients: Math.max(0, ...store.versements_clients.map((x) => x.id)),
    versements_fournisseurs: Math.max(
      0,
      ...store.versements_fournisseurs.map((x) => x.id)
    ),
    versements_prospects: Math.max(0, ...store.versements_prospects.map((x) => x.id)),
    versements_vendeurs: Math.max(0, ...store.versements_vendeurs.map((x) => x.id)),
    commandes_clients: Math.max(0, ...store.commandes_clients.map((x) => x.id)),
    commandes_prospects: Math.max(0, ...store.commandes_prospects.map((x) => x.id)),
    vendeurs: Math.max(0, ...store.vendeurs.map((x) => x.id)),
    stock_camion_vendeur: Math.max(0, ...store.stock_camion_vendeur.map((x) => x.id)),
    bons_chargement: Math.max(0, ...store.bons_chargement.map((x) => x.id)),
    dechargements_camion: Math.max(0, ...store.dechargements_camion.map((x) => x.id)),
    retours_vente: Math.max(0, ...store.retours_vente.map((x) => x.id)),
    retours_achat: Math.max(0, ...store.retours_achat.map((x) => x.id)),
    retours_vendeur: Math.max(0, ...store.retours_vendeur.map((x) => x.id)),
    prospects_clients: Math.max(0, ...store.prospects_clients.map((x) => x.id)),
    tournee_pointages: Math.max(0, ...store.tournee_pointages.map((x) => x.id)),
    mouvements_stock: Math.max(0, ...store.mouvements_stock.map((x) => x.id)),
    depots: Math.max(0, ...store.depots.map((x) => x.id)),
    stock_depots: Math.max(0, ...store.stock_depots.map((x) => x.id)),
    transferts_depots: Math.max(0, ...store.transferts_depots.map((x) => x.id)),
    caisses: Math.max(0, ...store.caisses.map((x) => x.id)),
    sessions_caisse: Math.max(0, ...store.sessions_caisse.map((x) => x.id)),
    mouvements_caisse: Math.max(0, ...store.mouvements_caisse.map((x) => x.id)),
    transferts_caisse: Math.max(0, ...store.transferts_caisse.map((x) => x.id)),
    utilisateurs: Math.max(0, ...store.utilisateurs.map((x) => x.id)),
    journal_audit: Math.max(0, ...store.journal_audit.map((x) => x.id)),
    profils_entreprise: Math.max(0, ...store.profils_entreprise.map((x) => x.id)),
  };
  store.restoreSeqSnapshot(maxIds);
  store.ensureDefaultDepotsEtCaisses();

  // Snapshot initial hashes so unchanged tables are not re-written
  const tablesInit = buildTableData();
  memoriserEmpreintes(tablesInit);
  memoriserLignes(tablesInit);
  lastHashes.__app_config = sha(getConfigEntries());
}

export async function initPostgresStore(): Promise<void> {
  const database = (process.env.PGDATABASE || '').trim();
  const host = (process.env.PGHOST || 'localhost').trim();
  const port = Number(process.env.PGPORT || 5432);
  const user = (process.env.PGUSER || 'postgres').trim();
  const password = process.env.PGPASSWORD ?? '';

  if (!database || password === 'votre_mot_de_passe') {
    if (PG_OBLIGATOIRE) {
      throw new Error(
        '[PostgreSQL] Démarrage refusé (PG_REQUIRED) : PGDATABASE/PGPASSWORD non configurés.'
      );
    }
    console.log(
      '[PostgreSQL] Configuration .env absente ou exemple — mode mémoire actif.'
    );
    return;
  }

  const candidatePool = new Pool({
    host,
    port,
    user,
    password,
    database,
    max: 10,
    connectionTimeoutMillis: 3000,
  });

  candidatePool.on('error', (err) => {
    console.error('[PostgreSQL] Erreur pool idle:', err.message);
  });

  try {
    await candidatePool.query('SELECT 1');
    pool = candidatePool;
    pgActive = true;

    if (!(await acquerirVerrouEcrivain())) {
      throw new Error(
        "Une autre instance détient déjà le verrou d'écriture PostgreSQL (une seule instance applicative est supportée)."
      );
    }
    await pool.query(SCHEMA_SQL); // socle historique, idempotent
    await appliquerMigrations(pool); // migrations versionnées : échec = pas de démarrage
    await creerIndexUniquesNumeros();
    validerTable('utilisateurs');
    const countRes = await pool.query('SELECT COUNT(*)::int AS cnt FROM utilisateurs');
    const cnt = Number(countRes.rows[0]?.cnt || 0);

    if (cnt === 0) {
      // Preserve any tables the user already populated manually in pgAdmin
      const tables = buildTableData();
      const nonEmpty = new Set<string>();
      for (const tableName of Object.keys(tables)) {
        validerTable(tableName);
        const r = await pool.query(`SELECT COUNT(*)::int AS cnt FROM ${tableName}`);
        if (Number(r.rows[0]?.cnt || 0) > 0) {
          nonEmpty.add(tableName);
        }
      }
      if (nonEmpty.size > 0) {
        const backup = {
          produits: store.produits,
          clients: store.clients,
          fournisseurs: store.fournisseurs,
          prix_speciaux_clients: store.prix_speciaux_clients,
          prix_paliers: store.prix_paliers,
          baremes_droit_timbre: store.baremes_droit_timbre,
          bons_vente: store.bons_vente,
          bons_achat: store.bons_achat,
          factures: store.factures,
          devis: store.devis,
          versements_clients: store.versements_clients,
          versements_fournisseurs: store.versements_fournisseurs,
          versements_prospects: store.versements_prospects,
          versements_vendeurs: store.versements_vendeurs,
          commandes_clients: store.commandes_clients,
          commandes_prospects: store.commandes_prospects,
          vendeurs: store.vendeurs,
          stock_camion_vendeur: store.stock_camion_vendeur,
          lots_stock: store.lots_stock,
          bons_chargement: store.bons_chargement,
          dechargements_camion: store.dechargements_camion,
          retours_vente: store.retours_vente,
          retours_achat: store.retours_achat,
          retours_vendeur: store.retours_vendeur,
          prospects_clients: store.prospects_clients,
          tournee_pointages: store.tournee_pointages,
          mouvements_stock: store.mouvements_stock,
          utilisateurs: store.utilisateurs,
          journal_audit: store.journal_audit,
          profils_entreprise: store.profils_entreprise,
          document_profils: store.document_profils,
          marques_custom: store.marques_custom,
          unites_custom: store.unites_custom,
        };
        await hydrateFromPostgres();
        if (!nonEmpty.has('produits')) store.produits = backup.produits;
        if (!nonEmpty.has('clients')) store.clients = backup.clients;
        if (!nonEmpty.has('fournisseurs')) store.fournisseurs = backup.fournisseurs;
        if (!nonEmpty.has('prix_speciaux_clients')) store.prix_speciaux_clients = backup.prix_speciaux_clients;
        if (!nonEmpty.has('prix_paliers')) store.prix_paliers = backup.prix_paliers;
        if (!nonEmpty.has('baremes_droit_timbre')) {
          store.baremes_droit_timbre = backup.baremes_droit_timbre;
        }
        if (!nonEmpty.has('bons_vente')) store.bons_vente = backup.bons_vente;
        if (!nonEmpty.has('bons_achat')) store.bons_achat = backup.bons_achat;
        if (!nonEmpty.has('factures')) store.factures = backup.factures;
        if (!nonEmpty.has('devis')) store.devis = backup.devis;
        if (!nonEmpty.has('versements_clients')) store.versements_clients = backup.versements_clients;
        if (!nonEmpty.has('versements_fournisseurs')) store.versements_fournisseurs = backup.versements_fournisseurs;
        if (!nonEmpty.has('versements_prospects')) store.versements_prospects = backup.versements_prospects;
        if (!nonEmpty.has('versements_vendeurs')) store.versements_vendeurs = backup.versements_vendeurs;
        if (!nonEmpty.has('commandes_clients')) store.commandes_clients = backup.commandes_clients;
        if (!nonEmpty.has('commandes_prospects')) store.commandes_prospects = backup.commandes_prospects;
        if (!nonEmpty.has('vendeurs')) store.vendeurs = backup.vendeurs;
        if (!nonEmpty.has('stock_camion_vendeur')) store.stock_camion_vendeur = backup.stock_camion_vendeur;
        if (!nonEmpty.has('lots_stock')) store.lots_stock = backup.lots_stock;
        if (!nonEmpty.has('bons_chargement')) store.bons_chargement = backup.bons_chargement;
        if (!nonEmpty.has('dechargements_camion')) store.dechargements_camion = backup.dechargements_camion;
        if (!nonEmpty.has('retours_vente')) store.retours_vente = backup.retours_vente;
        if (!nonEmpty.has('retours_achat')) store.retours_achat = backup.retours_achat;
        if (!nonEmpty.has('retours_vendeur')) store.retours_vendeur = backup.retours_vendeur;
        if (!nonEmpty.has('prospects_clients')) store.prospects_clients = backup.prospects_clients;
        if (!nonEmpty.has('tournee_pointages')) store.tournee_pointages = backup.tournee_pointages;
        if (!nonEmpty.has('mouvements_stock')) store.mouvements_stock = backup.mouvements_stock;
        store.utilisateurs = backup.utilisateurs;
        if (!nonEmpty.has('journal_audit')) store.journal_audit = backup.journal_audit;
        if (!nonEmpty.has('profils_entreprise')) store.profils_entreprise = backup.profils_entreprise;
        store.document_profils = backup.document_profils;
        store.marques_custom = backup.marques_custom;
        store.unites_custom = backup.unites_custom;
      }
      store.reconcileBonsAchatTTC();
      await flushAllOrDiff(true);
      console.log(
        `[PostgreSQL] Connecté à "${database}" (${host}:${port}) — schéma initialisé (${store.clients.length} clients).`
      );
    } else {
      await hydrateFromPostgres();
      if (store.reconcileBonsAchatTTC()) {
        await flushAllOrDiff(true);
        console.log('[PostgreSQL] Soldes fournisseurs & bons d\'achat mis à jour en TTC.');
      }
      console.log(
        `[PostgreSQL] Connecté à "${database}" (${host}:${port}) — données restaurées (${store.produits.length} produits, ${store.clients.length} clients).`
      );
    }
  } catch (err: any) {
    pgActive = false;
    // Rendre la connexion qui porte le verrou, sinon pool.end() attend indéfiniment.
    if (verrouEcrivain) {
      await verrouEcrivain.query('SELECT pg_advisory_unlock($1)', [ID_VERROU_ECRIVAIN]).catch(() => {});
      verrouEcrivain.release();
      verrouEcrivain = null;
    }
    await candidatePool.end().catch(() => {});
    pool = null;
    if (PG_OBLIGATOIRE) {
      throw new Error(
        `[PostgreSQL] Démarrage refusé (PG_REQUIRED) : ${err?.message || err}`
      );
    }
    console.warn(
      `[PostgreSQL] Connexion impossible à "${database}" (${host}:${port}) : ${err?.message || err}. Mode mémoire actif.`
    );
  }
}

export function syncStoreToPostgres(): Promise<void> {
  if (!pgActive) return Promise.resolve();
  syncChain = syncChain
    .then(() => flushAllOrDiff(false))
    .catch((err) => {
      console.error('[PostgreSQL] Erreur synchronisation:', err);
    });
  return syncChain;
}

let commitChain: Promise<unknown> = Promise.resolve();

/**
 * Valide l'état courant en base dans UNE transaction SQL (tout ou rien) et PROPAGE l'erreur.
 * Les validations sont sérialisées ; une erreur n'empoisonne pas les suivantes.
 */
export function commitStore(): Promise<void> {
  if (!pgActive) return Promise.resolve();
  const run = commitChain.then(() => flushAllOrDiff(false));
  commitChain = run.catch(() => undefined);
  return run;
}

/** Vrai si la mémoire diffère de l'état validé en base (modifications non enregistrées). */
export function etatModifie(ignorer: string[] = []): boolean {
  if (!pgActive) return false;
  const tables = buildTableData();
  const diffs = calculerDiffs(tables);
  if (Object.entries(diffs).some(([n, d]) => !ignorer.includes(n) && !diffEstVide(d))) return true;
  return lastHashes.__app_config !== sha(getConfigEntries());
}

/** Annule toute modification non validée : recharge l'état de la base. */
export async function annulerModificationsNonValidees(): Promise<void> {
  if (!pgActive) return;
  await commitChain.catch(() => undefined);
  await hydrateFromPostgres();
}

export function forceSyncPostgres(): Promise<void> {
  if (!pgActive) return Promise.resolve();
  syncChain = syncChain
    .then(() => flushAllOrDiff(true))
    .catch((err) => {
      console.error('[PostgreSQL] Erreur synchronisation forcée:', err);
      throw err;
    });
  return syncChain;
}

export function getPool(): Pool | null {
  return pgActive ? pool : null;
}

export function isPostgresActive(): boolean {
  return pgActive;
}
