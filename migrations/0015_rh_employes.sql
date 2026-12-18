-- Migration 0015: Module RH - Employés
-- Tables pour la gestion des ressources humaines

-- Types de contrats
CREATE TYPE type_contrat AS ENUM ('CDI', 'CDD', 'Stage', 'Intérim', 'Apprentissage', 'Freelance');

-- Statuts employé
CREATE TYPE statut_employe AS ENUM ('Actif', 'En congé', 'Suspendu', 'Démissionné', 'Licencié', 'Retraité');

-- Table principale des employés
CREATE TABLE IF NOT EXISTS employes (
  id SERIAL PRIMARY KEY,
  matricule VARCHAR(20) UNIQUE NOT NULL,           -- Ex: EMP-0001
  utilisateur_id INTEGER REFERENCES utilisateurs(id) ON DELETE SET NULL, -- Lien utilisateur app (optionnel)

  -- Infos personnelles
  civilite VARCHAR(10) DEFAULT 'M.',               -- M., Mme, Mlle
  nom VARCHAR(100) NOT NULL,
  prenom VARCHAR(100) NOT NULL,
  nom_jeune_fille VARCHAR(100),
  date_naissance DATE,
  lieu_naissance VARCHAR(100),
  nationalite VARCHAR(50) DEFAULT 'Algérienne',
  sexe CHAR(1) CHECK (sexe IN ('M', 'F')),
  situation_familiale VARCHAR(20) DEFAULT 'Célibataire', -- Célibataire, Marié(e), Divorcé(e), Veuf(ve)
  nombre_enfants INTEGER DEFAULT 0,
  adresse TEXT,
  code_postal VARCHAR(10),
  ville VARCHAR(100),
  pays VARCHAR(50) DEFAULT 'Algérie',
  telephone VARCHAR(20),
  telephone_urgence VARCHAR(20),
  email_personnel VARCHAR(150),
  email_professionnel VARCHAR(150),
  numero_securite_sociale VARCHAR(20),
  num_cnas VARCHAR(20),                            -- CNAS
  num_casnos VARCHAR(20),                          -- CASNOS
  rib VARCHAR(34),                                 -- IBAN pour virement salaire
  banque VARCHAR(100),
  photo_url TEXT,

  -- Infos professionnelles
  date_embauche DATE NOT NULL,
  date_fin_essai DATE,
  date_fin_contrat DATE,                           -- Pour CDD
  type_contrat type_contrat NOT NULL DEFAULT 'CDI',
  statut statut_employe NOT NULL DEFAULT 'Actif',
  poste VARCHAR(100) NOT NULL,
  departement VARCHAR(100),
  service VARCHAR(100),
  manager_id INTEGER REFERENCES employes(id) ON DELETE SET NULL,
  coefficient INTEGER DEFAULT 100,                 -- Pour calcul salaire (ex: 100 = base, 150 = cadre)
  categorie_professionnelle VARCHAR(50),           -- Ex: Cadre, Employé, Ouvrier, Agent de maîtrise
  convention_collective VARCHAR(100),              -- Ex: Convention collective nationale

  -- Rémunération
  salaire_base NUMERIC(12,2) DEFAULT 0,            -- Salaire de base mensuel
  prime_anciennete NUMERIC(10,2) DEFAULT 0,
  prime_responsabilite NUMERIC(10,2) DEFAULT 0,
  prime_autre NUMERIC(10,2) DEFAULT 0,
  avantages_nature TEXT,                           -- Logement, véhicule, repas...
  mode_paiement VARCHAR(20) DEFAULT 'Virement',    -- Virement, Espèces, Chèque
  jour_paiement INTEGER DEFAULT 28,                -- Jour du mois pour paie

  -- Documents
  contrat_url TEXT,
  cv_url TEXT,
  piece_identite_url TEXT,
  justificatif_domicile_url TEXT,
  diplome_url TEXT,
  certificat_medical_url TEXT,

  -- Métadonnées
  cree_par INTEGER REFERENCES utilisateurs(id),
  cree_le TIMESTAMPTZ NOT NULL DEFAULT now(),
  modifie_par INTEGER REFERENCES utilisateurs(id),
  modifie_le TIMESTAMPTZ,
  supprime_le TIMESTAMPTZ,
  notes TEXT
);

-- Index pour recherches fréquentes
CREATE INDEX IF NOT EXISTS idx_employes_matricule ON employes(matricule);
CREATE INDEX IF NOT EXISTS idx_employes_nom_prenom ON employes(nom, prenom);
CREATE INDEX IF NOT EXISTS idx_employes_statut ON employes(statut);
CREATE INDEX IF NOT EXISTS idx_employes_departement ON employes(departement);
CREATE INDEX IF NOT EXISTS idx_employes_manager ON employes(manager_id);
CREATE INDEX IF NOT EXISTS idx_employes_date_embauche ON employes(date_embauche);
CREATE INDEX IF NOT EXISTS idx_employes_utilisateur ON employes(utilisateur_id);

-- Types de congés
CREATE TABLE IF NOT EXISTS types_conges (
  id SERIAL PRIMARY KEY,
  code VARCHAR(20) UNIQUE NOT NULL,                -- Ex: ANN, MAL, MAT, PAT, EXC, SANS
  libelle VARCHAR(100) NOT NULL,                   -- Ex: Annuel, Maladie, Maternité, Paternité, Exceptionnel, Sans solde
  description TEXT,
  duree_max_jours INTEGER,                         -- Null = illimité
  necessite_justificatif BOOLEAN DEFAULT true,
  deductible_annuel BOOLEAN DEFAULT true,          -- Déduit du solde annuel
  couleur VARCHAR(7) DEFAULT '#3b82f6',            -- Pour UI (hex)
  actif BOOLEAN NOT NULL DEFAULT true,
  ordre INTEGER DEFAULT 0
);

-- Insérer types de congés par défaut
INSERT INTO types_conges (code, libelle, description, duree_max_jours, necessite_justificatif, deductible_annuel, couleur, ordre) VALUES
  ('ANN', 'Congé Annuel', 'Congé payé annuel', 30, false, true, '#22c55e', 1),
  ('MAL', 'Congé Maladie', 'Arrêt maladie avec certificat médical', null, true, false, '#ef4444', 2),
  ('MAT', 'Congé Maternité', 'Congé maternité légal', 98, true, false, '#ec4899', 3),
  ('PAT', 'Congé Paternité', 'Congé paternité légal', 15, true, false, '#8b5cf6', 4),
  ('EXC', 'Congé Exceptionnel', 'Mariage, décès, déménagement...', 5, true, true, '#f59e0b', 5),
  ('SANS', 'Congé Sans Solde', 'Congé non rémunéré', null, true, false, '#6b7280', 6),
  ('FORM', 'Congé Formation', 'Formation professionnelle', null, true, true, '#06b6d4', 7),
  ('RECUP', 'Récupération', 'Heures supplémentaires récupérées', null, false, false, '#84cc16', 8)
ON CONFLICT (code) DO NOTHING;

-- Demandes de congés
CREATE TABLE IF NOT EXISTS conges (
  id SERIAL PRIMARY KEY,
  employe_id INTEGER NOT NULL REFERENCES employes(id) ON DELETE CASCADE,
  type_conge_id INTEGER NOT NULL REFERENCES types_conges(id),
  date_debut DATE NOT NULL,
  date_fin DATE NOT NULL,
  nombre_jours DECIMAL(4,1) NOT NULL,              -- Ex: 2.5 pour demi-journées
  motif TEXT,
  justificatif_url TEXT,                           -- Certificat médical, acte mariage...

  -- Workflow validation
  statut VARCHAR(20) NOT NULL DEFAULT 'En attente', -- En attente, Validé, Refusé, Annulé
  valide_par INTEGER REFERENCES utilisateurs(id),
  valide_le TIMESTAMPTZ,
  motif_refus TEXT,

  -- Remplacement
  remplacant_id INTEGER REFERENCES employes(id) ON DELETE SET NULL,

  cree_par INTEGER REFERENCES utilisateurs(id),
  cree_le TIMESTAMPTZ NOT NULL DEFAULT now(),
  modifie_par INTEGER REFERENCES utilisateurs(id),
  modifie_le TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_conges_employe ON conges(employe_id);
CREATE INDEX IF NOT EXISTS idx_conges_dates ON conges(date_debut, date_fin);
CREATE INDEX IF NOT EXISTS idx_conges_statut ON conges(statut);
CREATE INDEX IF NOT EXISTS idx_conges_valide_par ON conges(valide_par);

-- Soldes de congés par employé par an
CREATE TABLE IF NOT EXISTS soldes_conges (
  id SERIAL PRIMARY KEY,
  employe_id INTEGER NOT NULL REFERENCES employes(id) ON DELETE CASCADE,
  annee INTEGER NOT NULL,
  type_conge_id INTEGER NOT NULL REFERENCES types_conges(id),
  acquis DECIMAL(5,2) DEFAULT 0,                   -- Jours acquis (ex: 30.0)
  pris DECIMAL(5,2) DEFAULT 0,                     -- Jours pris/validés
  reporte DECIMAL(5,2) DEFAULT 0,                  -- Reporté année précédente
  solde DECIMAL(5,2) GENERATED ALWAYS AS (acquis + reporte - pris) STORED,
  mis_a_jour_le TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (employe_id, annee, type_conge_id)
);

CREATE INDEX IF NOT EXISTS idx_soldes_employe_annee ON soldes_conges(employe_id, annee);

-- Pointages (entrées/sorties)
CREATE TABLE IF NOT EXISTS pointages (
  id SERIAL PRIMARY KEY,
  employe_id INTEGER NOT NULL REFERENCES employes(id) ON DELETE CASCADE,
  date_pointage DATE NOT NULL,
  heure_entree_matin TIME,
  heure_sortie_matin TIME,
  heure_entree_aprem TIME,
  heure_sortie_aprem TIME,
  heure_entree_nuit TIME,                          -- Pour travail de nuit
  heure_sortie_nuit TIME,

  -- Calculs
  duree_travail_heures DECIMAL(4,2) GENERATED ALWAYS AS (
    COALESCE(EXTRACT(EPOCH FROM (heure_sortie_matin - heure_entree_matin))/3600, 0) +
    COALESCE(EXTRACT(EPOCH FROM (heure_sortie_aprem - heure_entree_aprem))/3600, 0) +
    COALESCE(EXTRACT(EPOCH FROM (heure_sortie_nuit - heure_entree_nuit))/3600, 0)
  ) STORED,
  heures_supplementaires DECIMAL(4,2) DEFAULT 0,   -- Calculé par batch ou trigger
  heures_nuit DECIMAL(4,2) DEFAULT 0,

  -- Statut
  statut VARCHAR(20) DEFAULT 'Normal',             -- Normal, Retard, Absence, Demi-journée, Heures sup
  justificatif TEXT,                               -- Motif retard/absence
  valide_par INTEGER REFERENCES utilisateurs(id),
  valide_le TIMESTAMPTZ,

  -- Métadonnées
  cree_par INTEGER REFERENCES utilisateurs(id),
  cree_le TIMESTAMPTZ NOT NULL DEFAULT now(),
  modifie_par INTEGER REFERENCES utilisateurs(id),
  modifie_le TIMESTAMPTZ,
  UNIQUE (employe_id, date_pointage)
);

CREATE INDEX IF NOT EXISTS idx_pointages_employe_date ON pointages(employe_id, date_pointage);
CREATE INDEX IF NOT EXISTS idx_pointages_date ON pointages(date_pointage);
CREATE INDEX IF NOT EXISTS idx_pointages_statut ON pointages(statut);

-- Heures supplémentaires (détail pour paie)
CREATE TABLE IF NOT EXISTS heures_supplementaires (
  id SERIAL PRIMARY KEY,
  employe_id INTEGER NOT NULL REFERENCES employes(id) ON DELETE CASCADE,
  date_heure_sup DATE NOT NULL,
  heures DECIMAL(4,2) NOT NULL,
  taux_majoration DECIMAL(3,2) DEFAULT 1.25,       -- 1.25 = +25%, 1.50 = +50%, 2.00 = +100%
  type_majoration VARCHAR(20) DEFAULT 'Normale',   -- Normale, Nuit, Dimanche, Férié
  validee BOOLEAN DEFAULT false,
  payee BOOLEAN DEFAULT false,
  periode_paie VARCHAR(7),                         -- Ex: 2025-01
  valide_par INTEGER REFERENCES utilisateurs(id),
  valide_le TIMESTAMPTZ,
  cree_le TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_hsup_employe_periode ON heures_supplementaires(employe_id, periode_paie);
CREATE INDEX IF NOT EXISTS idx_hsup_date ON heures_supplementaires(date_heure_sup);

-- Variables de paie (pour export)
CREATE TABLE IF NOT EXISTS variables_paie (
  id SERIAL PRIMARY KEY,
  employe_id INTEGER NOT NULL REFERENCES employes(id) ON DELETE CASCADE,
  periode VARCHAR(7) NOT NULL,                     -- Ex: 2025-01
  code VARCHAR(50) NOT NULL,                       -- Ex: BASE, HS25, HS50, HN, PANIER, TRANSPORT, AVANTAGE
  libelle VARCHAR(100) NOT NULL,
  montant NUMERIC(12,2) NOT NULL,
  base_calcul NUMERIC(12,2),                       -- Base pour calcul (ex: salaire_base pour %)
  taux DECIMAL(5,2),                               -- Taux % si applicable
  type VARCHAR(20) DEFAULT 'Gain',                 -- Gain, Retenue, Cotisation
  valide BOOLEAN DEFAULT false,
  valide_par INTEGER REFERENCES utilisateurs(id),
  valide_le TIMESTAMPTZ,
  UNIQUE (employe_id, periode, code)
);

CREATE INDEX IF NOT EXISTS idx_variables_paie_periode ON variables_paie(periode);
CREATE INDEX IF NOT EXISTS idx_variables_paie_employe ON variables_paie(employe_id, periode);

-- Vue pour export paie simplifié
CREATE OR REPLACE VIEW v_paie_mensuelle AS
SELECT
  e.id AS employe_id,
  e.matricule,
  e.nom,
  e.prenom,
  e.poste,
  e.departement,
  e.salaire_base,
  e.prime_anciennete,
  e.prime_responsabilite,
  e.prime_autre,
  e.coefficient,
  e.mode_paiement,
  e.rib,
  e.banque,
  vp.periode,
  COALESCE(SUM(CASE WHEN vp.type = 'Gain' THEN vp.montant ELSE 0 END), 0) AS total_gains,
  COALESCE(SUM(CASE WHEN vp.type = 'Retenue' THEN vp.montant ELSE 0 END), 0) AS total_retenues,
  COALESCE(SUM(CASE WHEN vp.type = 'Cotisation' THEN vp.montant ELSE 0 END), 0) AS total_cotisations,
  (COALESCE(SUM(CASE WHEN vp.type = 'Gain' THEN vp.montant ELSE 0 END), 0) -
   COALESCE(SUM(CASE WHEN vp.type = 'Retenue' THEN vp.montant ELSE 0 END), 0) -
   COALESCE(SUM(CASE WHEN vp.type = 'Cotisation' THEN vp.montant ELSE 0 END), 0)) AS net_a_payer
FROM employes e
LEFT JOIN variables_paie vp ON vp.employe_id = e.id
WHERE e.statut IN ('Actif', 'En congé')
GROUP BY e.id, e.matricule, e.nom, e.prenom, e.poste, e.departement,
         e.salaire_base, e.prime_anciennete, e.prime_responsabilite, e.prime_autre,
         e.coefficient, e.mode_paiement, e.rib, e.banque, vp.periode;