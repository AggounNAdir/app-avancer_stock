-- Migration : numérotation par compteurs (table compteurs) + unicité des numéros.
--
-- Facultative : l'application exécute les mêmes opérations au démarrage
-- (création de la table, index uniques, alignement des compteurs sur les numéros existants).
-- Ce script permet de les faire à la main, de contrôler les doublons avant l'index unique,
-- ou de recalculer les compteurs. Il est idempotent : il peut être relancé sans risque.
--
-- Usage : psql -U postgres -d gestion_stock -f migrations/2026-12-02_numerotation.sql
--         (arrêtez l'application avant, ou redémarrez-la après)

BEGIN;

-- 1. Table des compteurs (un compteur par préfixe, ex. 'BV-20261202-', 'PRD-')
CREATE TABLE IF NOT EXISTS compteurs (
  prefixe TEXT PRIMARY KEY,
  derniere_valeur BIGINT NOT NULL CHECK (derniere_valeur >= 0)
);

-- 2. Initialisation : chaque compteur = plus grand numéro existant (le prochain sera +1).
--    Seuls les suffixes de 1 à 6 chiffres précédés d'un tiret sont pris en compte
--    (les codes libres et codes-barres sont ignorés, comme dans l'application).
WITH numeros AS (
            SELECT numero AS n FROM bons_vente
  UNION ALL SELECT numero FROM bons_achat
  UNION ALL SELECT numero FROM factures
  UNION ALL SELECT numero FROM devis
  UNION ALL SELECT numero FROM versements_clients
  UNION ALL SELECT numero FROM versements_fournisseurs
  UNION ALL SELECT numero FROM versements_prospects
  UNION ALL SELECT numero FROM versements_vendeurs
  UNION ALL SELECT numero FROM commandes_clients
  UNION ALL SELECT numero FROM commandes_prospects
  UNION ALL SELECT numero FROM bons_chargement
  UNION ALL SELECT numero FROM dechargements_camion
  UNION ALL SELECT numero FROM retours_vente
  UNION ALL SELECT numero FROM retours_achat
  UNION ALL SELECT numero FROM retours_vendeur
  UNION ALL SELECT code FROM produits
  UNION ALL SELECT code FROM clients
  UNION ALL SELECT code FROM fournisseurs
  UNION ALL SELECT code FROM vendeurs
), decoupes AS (
  SELECT substring(n FROM '^(.*-)')                  AS prefixe,
         substring(n FROM '([0-9]{1,6})$')::bigint   AS valeur
  FROM numeros
  WHERE n ~ '-[0-9]{1,6}$'
)
INSERT INTO compteurs (prefixe, derniere_valeur)
SELECT prefixe, MAX(valeur) FROM decoupes GROUP BY prefixe
ON CONFLICT (prefixe) DO UPDATE
  SET derniere_valeur = GREATEST(compteurs.derniere_valeur, EXCLUDED.derniere_valeur);

COMMIT;

-- 3. Contrôle des doublons AVANT de créer les index uniques.
--    Cette requête doit renvoyer 0 ligne. Sinon, corrigez les numéros en double d'abord.
SELECT t, numero, COUNT(*) AS nb FROM (
            SELECT 'bons_vente' AS t, numero FROM bons_vente
  UNION ALL SELECT 'bons_achat', numero FROM bons_achat
  UNION ALL SELECT 'factures', numero FROM factures
  UNION ALL SELECT 'devis', numero FROM devis
  UNION ALL SELECT 'versements_clients', numero FROM versements_clients
  UNION ALL SELECT 'versements_fournisseurs', numero FROM versements_fournisseurs
  UNION ALL SELECT 'versements_prospects', numero FROM versements_prospects
  UNION ALL SELECT 'versements_vendeurs', numero FROM versements_vendeurs
  UNION ALL SELECT 'commandes_clients', numero FROM commandes_clients
  UNION ALL SELECT 'commandes_prospects', numero FROM commandes_prospects
  UNION ALL SELECT 'bons_chargement', numero FROM bons_chargement
  UNION ALL SELECT 'dechargements_camion', numero FROM dechargements_camion
  UNION ALL SELECT 'retours_vente', numero FROM retours_vente
  UNION ALL SELECT 'retours_achat', numero FROM retours_achat
  UNION ALL SELECT 'retours_vendeur', numero FROM retours_vendeur
) x GROUP BY t, numero HAVING COUNT(*) > 1 ORDER BY t, numero;

-- 4. Unicité garantie par la base (à lancer seulement si l'étape 3 ne renvoie aucune ligne).
CREATE UNIQUE INDEX IF NOT EXISTS ux_bons_vente_numero              ON bons_vente (numero);
CREATE UNIQUE INDEX IF NOT EXISTS ux_bons_achat_numero              ON bons_achat (numero);
CREATE UNIQUE INDEX IF NOT EXISTS ux_factures_numero                ON factures (numero);
CREATE UNIQUE INDEX IF NOT EXISTS ux_devis_numero                   ON devis (numero);
CREATE UNIQUE INDEX IF NOT EXISTS ux_versements_clients_numero      ON versements_clients (numero);
CREATE UNIQUE INDEX IF NOT EXISTS ux_versements_fournisseurs_numero ON versements_fournisseurs (numero);
CREATE UNIQUE INDEX IF NOT EXISTS ux_versements_prospects_numero    ON versements_prospects (numero);
CREATE UNIQUE INDEX IF NOT EXISTS ux_versements_vendeurs_numero     ON versements_vendeurs (numero);
CREATE UNIQUE INDEX IF NOT EXISTS ux_commandes_clients_numero       ON commandes_clients (numero);
CREATE UNIQUE INDEX IF NOT EXISTS ux_commandes_prospects_numero     ON commandes_prospects (numero);
CREATE UNIQUE INDEX IF NOT EXISTS ux_bons_chargement_numero         ON bons_chargement (numero);
CREATE UNIQUE INDEX IF NOT EXISTS ux_dechargements_camion_numero    ON dechargements_camion (numero);
CREATE UNIQUE INDEX IF NOT EXISTS ux_retours_vente_numero           ON retours_vente (numero);
CREATE UNIQUE INDEX IF NOT EXISTS ux_retours_achat_numero           ON retours_achat (numero);
CREATE UNIQUE INDEX IF NOT EXISTS ux_retours_vendeur_numero         ON retours_vendeur (numero);
