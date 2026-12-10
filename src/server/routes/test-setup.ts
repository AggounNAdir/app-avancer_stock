/**
 * Utilitaire de mise en place d'un magasin de test isolé.
 *
 * Chaque appel crée un nouvel Express Router monté sur /api/bureau et /api/portal,
 * avec un store in-memory entièrement neuf (pas de PostgreSQL, pas de base
 * existante touchée). Les identifiants de test sont créés ex nihilo et supprimés
 * à la fin du test.
 */
import express from 'express';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { store } from '../store.ts';
import {
  createAccessToken,
  createAdminToken,
  empreinteMotDePasse,
  hashPassword,
} from '../security.ts';
import { bureauRouter } from './bureauApi.ts';
import { portalRouter } from './portalApi.ts';

export interface TestUsers {
  adminToken: string;
  adminId: number;
  vendeurToken: string;
  vendeurId: number;
  gestionnaireToken: string;
  clientToken: string;
  clientId: number;
  clientCode: string;
  lecteurToken: string;
}

export interface TestContext {
  app: express.Application;
  server: Server;
  base: string;
  users: TestUsers;
  produitTestId: number;
  clientTestId: number;
  depotId: number;
}

/**
 * Construit un contexte de test isolé sur un port éphémère.
 * Le store est réinitialisé à zéro pour ce test (données de démo effacées).
 */
export async function creerContexteTest(): Promise<TestContext> {
  // Réinitialiser complètement le store pour une base de test vierge
  store.resetOperationalData('systeme-test');

  const app = express();
  app.use(express.json());
  app.use('/api/bureau', bureauRouter);
  app.use('/api/portal', portalRouter);

  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  // ── Utilisateurs de test ──
  const adminId = store.nextId('utilisateurs');
  const adminHash = hashPassword('AdminTest#2026');
  store.utilisateurs.push({
    id: adminId,
    username: 'admin_test',
    nom_complet: 'Admin Test',
    password_hash: adminHash,
    role: 'admin',
    actif: 1,
    doit_changer_mdp: 0,
    date_creation: '2026-01-01 00:00:00',
    cree_par: 'test',
  });

  const vendeurId = store.nextId('utilisateurs');
  const vendeurHash = hashPassword('VendeurTest#2026');
  store.utilisateurs.push({
    id: vendeurId,
    username: 'vendeur_test',
    nom_complet: 'Vendeur Test',
    password_hash: vendeurHash,
    role: 'vendeur',
    actif: 1,
    doit_changer_mdp: 0,
    date_creation: '2026-01-01 00:00:00',
    cree_par: 'test',
  });

  const gestionnaireId = store.nextId('utilisateurs');
  const gestionnaireHash = hashPassword('GestionnaireTest#2026');
  store.utilisateurs.push({
    id: gestionnaireId,
    username: 'gestionnaire_test',
    nom_complet: 'Gestionnaire Test',
    password_hash: gestionnaireHash,
    role: 'gestionnaire',
    actif: 1,
    doit_changer_mdp: 0,
    date_creation: '2026-01-01 00:00:00',
    cree_par: 'test',
  });

  const lecteurId = store.nextId('utilisateurs');
  const lecteurHash = hashPassword('LecteurTest#2026');
  store.utilisateurs.push({
    id: lecteurId,
    username: 'lecteur_test',
    nom_complet: 'Lecteur Test',
    password_hash: lecteurHash,
    role: 'lecture_seule',
    actif: 1,
    doit_changer_mdp: 0,
    date_creation: '2026-01-01 00:00:00',
    cree_par: 'test',
  });

  // Client de test pour le portail
  const clientId = store.nextId('clients');
  const clientHash = hashPassword('ClientTest#2026');
  store.clients.push({
    id: clientId,
    code: 'CLT-TEST',
    nom: 'Client Test',
    adresse: 'Rue de Test, Alger',
    tel: '0550 00 00 00',
    email: 'test@client.dz',
    ville: 'Alger',
    solde: 0,
    niveau_prix: 'detail',
    portail_actif: 1,
    password_hash: clientHash,
    latitude: null,
    longitude: null,
    vendeur_id: null,
    plafond_credit: 100000,
    bloquer_si_depasse: 1,
    nif: '099900000000001',
    nis: '099900000000002',
    rc: '16/00-TEST',
    ai: '16000000000',
  });

  // Produit de test avec stock connu
  const produitTestId = store.nextId('produits');
  store.produits.push({
    id: produitTestId,
    code: 'PRD-TEST',
    barcode: null,
    designation: 'Produit Test Audit',
    marque: null,
    fournisseur: null,
    unite: 'Pcs',
    facteur_conversion: 1,
    prix_achat: 100,
    prix_moyen_pondere: 100,
    cout_total_stock: 1000,
    prix_super_gros: 150,
    prix_gros: 160,
    prix_detail: 200,
    prix_special: 180,
    prix_vente: 200,
    tva: 19,
    stock_actuel: 50,
    stock_min: 5,
    stock_retours_pieces: 0,
    actif: 1,
    supprime: 0,
  });

  // Dépôt par défaut (déjà créé par reset via ensureDefaultDepotsEtCaisses)
  const depotId = store.depots.find((d) => d.est_principal === 1)?.id ?? store.depots[0]?.id ?? 1;

  const users: TestUsers = {
    adminToken: createAdminToken(adminId, 'admin_test', empreinteMotDePasse(adminHash)),
    adminId,
    vendeurToken: createAdminToken(vendeurId, 'vendeur_test', empreinteMotDePasse(vendeurHash)),
    vendeurId,
    gestionnaireToken: createAdminToken(
      gestionnaireId,
      'gestionnaire_test',
      empreinteMotDePasse(gestionnaireHash)
    ),
    clientToken: createAccessToken(clientId, 'CLT-TEST', empreinteMotDePasse(clientHash)),
    clientId,
    clientCode: 'CLT-TEST',
    lecteurToken: createAdminToken(lecteurId, 'lecteur_test', empreinteMotDePasse(lecteurHash)),
  };

  return { app, server, base, users, produitTestId, clientTestId: clientId, depotId };
}

/**
 * Requête helper avec token Bearer.
 */
export async function reqBearer(
  base: string,
  method: string,
  path: string,
  token: string,
  body?: unknown
): Promise<{ status: number; body: any; headers: Headers }> {
  const res = await fetch(base + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      'X-Requested-With': 'GestStock',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, body: json as any, headers: res.headers };
}

/**
 * Requête helper avec cookie (authentification portail/admin via cookie).
 */
export async function reqCookie(
  base: string,
  method: string,
  path: string,
  cookieValue: string,
  cookieName: string,
  body?: unknown,
  extraHeaders: Record<string, string> = {}
): Promise<{ status: number; body: any; headers: Headers }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Cookie: `${cookieName}=${encodeURIComponent(cookieValue)}`,
    'X-Requested-With': 'GestStock',
    ...extraHeaders,
  };
  const res = await fetch(base + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, body: json as any, headers: res.headers };
}

/**
 * Nettoie les entités de test créées.
 */
export function nettoyerContexte(ctx: TestContext): void {
  const { users, produitTestId, clientTestId } = ctx;
  store.utilisateurs = store.utilisateurs.filter(
    (u) => u.id !== users.adminId && u.id !== users.vendeurId
  );
  store.produits = store.produits.filter((p) => p.id !== produitTestId);
  store.clients = store.clients.filter((c) => c.id !== clientTestId);
}
