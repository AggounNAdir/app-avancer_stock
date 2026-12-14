ALTER TABLE fournisseurs
  ADD COLUMN IF NOT EXISTS delai_approvisionnement_jours INTEGER NOT NULL DEFAULT 7;
