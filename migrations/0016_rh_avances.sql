-- Migration 0016: Module RH - Avances sur salaire / Prêts employés
-- Table pour gérer les avances, acomptes et prêts remboursables sur salaire

-- Types d'avances
CREATE TYPE type_avance AS ENUM ('Avance', 'Acompte', 'Pret', 'Autre');

-- Statuts avance
CREATE TYPE statut_avance AS ENUM ('En attente', 'Approuvee', 'Versee', 'Rembourse', 'Annulee', 'Refusee');

-- Table des avances/prêts employés
CREATE TABLE IF NOT EXISTS avances_employes (
  id SERIAL PRIMARY KEY,
  employe_id INTEGER NOT NULL REFERENCES employes(id) ON DELETE CASCADE,

  -- Identification
  numero VARCHAR(30) UNIQUE NOT NULL,               -- Ex: AV-202501-0001
  type type_avance NOT NULL DEFAULT 'Avance',       -- Avance, Acompte, Pret, Autre
  statut statut_avance NOT NULL DEFAULT 'En attente',

  -- Montants
  montant_demande NUMERIC(12,2) NOT NULL,           -- Montant demandé
  montant_accorde NUMERIC(12,2),                    -- Montant approuvé (peut différer)
  montant_verse NUMERIC(12,2) DEFAULT 0,            -- Montant effectivement versé
  montant_rembourse NUMERIC(12,2) DEFAULT 0,        -- Total remboursé à ce jour
  solde_restant NUMERIC(12,2) GENERATED ALWAYS AS (COALESCE(montant_accorde, montant_demande) - montant_rembourse) STORED,

  -- Remboursement
  mode_remboursement VARCHAR(20) DEFAULT 'Mensuel', -- Mensuel, Hebdomadaire, En une fois, Sur prime
  nombre_echeances INTEGER DEFAULT 1,               -- Nombre d'échéances prévues
  montant_echeance NUMERIC(12,2),                   -- Montant par échéance (calculé ou saisi)
  date_premiere_echeance DATE,                      -- Date de début remboursement

  -- Intérêts (pour prêts)
  taux_interet DECIMAL(5,2) DEFAULT 0,              -- Taux % annuel si prêt avec intérêts
  interets_total NUMERIC(10,2) DEFAULT 0,           -- Intérêts totaux calculés

  -- Dates
  date_demande DATE NOT NULL DEFAULT CURRENT_DATE,
  date_approbation DATE,
  date_versement DATE,
  date_dernier_remboursement DATE,

  -- Workflow
  demande_par INTEGER REFERENCES utilisateurs(id),  -- Employé ou RH qui demande
  approuve_par INTEGER REFERENCES utilisateurs(id), -- Validateur
  verse_par INTEGER REFERENCES utilisateurs(id),    -- Caissier/comptable qui verse
  motif_refus TEXT,

  -- Description
  motif TEXT,                                       -- Motif: urgence, médical, projet, etc.
  notes TEXT,                                       -- Notes internes

  -- Métadonnées
  cree_par INTEGER REFERENCES utilisateurs(id),
  cree_le TIMESTAMPTZ NOT NULL DEFAULT now(),
  modifie_par INTEGER REFERENCES utilisateurs(id),
  modifie_le TIMESTAMPTZ,
  supprime_le TIMESTAMPTZ
);

-- Index
CREATE INDEX IF NOT EXISTS idx_avances_employe ON avances_employes(employe_id);
CREATE INDEX IF NOT EXISTS idx_avances_statut ON avances_employes(statut);
CREATE INDEX IF NOT EXISTS idx_avances_date_demande ON avances_employes(date_demande);
CREATE INDEX IF NOT EXISTS idx_avances_numero ON avances_employes(numero);

-- Échéances de remboursement (détail par mensualité)
CREATE TABLE IF NOT EXISTS echeances_avance (
  id SERIAL PRIMARY KEY,
  avance_id INTEGER NOT NULL REFERENCES avances_employes(id) ON DELETE CASCADE,
  employe_id INTEGER NOT NULL REFERENCES employes(id) ON DELETE CASCADE,

  numero_echeance INTEGER NOT NULL,                 -- 1, 2, 3...
  date_echeance DATE NOT NULL,
  montant_capital NUMERIC(12,2) NOT NULL,           -- Part capital
  montant_interets NUMERIC(10,2) DEFAULT 0,         -- Part intérêts
  montant_total NUMERIC(12,2) NOT NULL,             -- Total échéance

  statut VARCHAR(20) DEFAULT 'A payer',             -- A payer, Payee, Partielle, En retard
  date_paiement DATE,
  montant_paye NUMERIC(12,2) DEFAULT 0,
  mode_paiement VARCHAR(20),                        -- Virement, Espèces, Retenue salaire
  reference_paiement VARCHAR(50),                   -- N° virement, chèque, etc.

  -- Liaison paie
  periode_paie VARCHAR(7),                          -- Ex: 2025-01
  variable_paie_id INTEGER REFERENCES variables_paie(id), -- Ligne créée dans paie

  cree_le TIMESTAMPTZ NOT NULL DEFAULT now(),
  modifie_le TIMESTAMPTZ,
  UNIQUE (avance_id, numero_echeance)
);

CREATE INDEX IF NOT EXISTS idx_echeances_avance ON echeances_avance(avance_id);
CREATE INDEX IF NOT EXISTS idx_echeances_employe_date ON echeances_avance(employe_id, date_echeance);
CREATE INDEX IF NOT EXISTS idx_echeances_statut ON echeances_avance(statut);
CREATE INDEX IF NOT EXISTS idx_echeances_periode ON echeances_avance(periode_paie);

-- Fonction pour générer le numéro d'avance
CREATE OR REPLACE FUNCTION generer_numero_avance()
RETURNS TEXT AS $$
DECLARE
  annee_mois TEXT := to_char(CURRENT_DATE, 'YYYYMM');
  seq INTEGER;
  new_num TEXT;
BEGIN
  -- Compter les avances du mois actuel
  SELECT COUNT(*) + 1 INTO seq
  FROM avances_employes
  WHERE numero LIKE 'AV-' || annee_mois || '-%';

  new_num := 'AV-' || annee_mois || '-' || LPAD(seq::TEXT, 4, '0');
  RETURN new_num;
END;
$$ LANGUAGE plpgsql;

-- Trigger pour auto-générer le numéro
CREATE OR REPLACE FUNCTION set_numero_avance()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.numero IS NULL OR NEW.numero = '' THEN
    NEW.numero := generer_numero_avance();
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_set_numero_avance ON avances_employes;
CREATE TRIGGER trg_set_numero_avance
  BEFORE INSERT ON avances_employes
  FOR EACH ROW EXECUTE FUNCTION set_numero_avance();

-- Fonction pour générer les échéances automatiquement
CREATE OR REPLACE FUNCTION generer_echeances_avance(
  p_avance_id INTEGER,
  p_nombre_echeances INTEGER,
  p_montant_total NUMERIC,
  p_date_debut DATE,
  p_mode_remboursement VARCHAR,
  p_taux_interet DECIMAL DEFAULT 0
)
RETURNS VOID AS $$
DECLARE
  v_mensualite NUMERIC;
  v_interet_mensuel NUMERIC;
  v_capital_restant NUMERIC := p_montant_total;
  v_date DATE := p_date_debut;
  v_num INTEGER;
  v_interet_total NUMERIC := 0;
BEGIN
  -- Calcul mensualité (simplifié: capital constant + intérêts sur capital restant)
  -- Pour un vrai amortissement, utiliser la formule standard
  IF p_taux_interet > 0 THEN
    -- Formule amortissement constant (mensualité fixe)
    -- M = C * (t/12) / (1 - (1 + t/12)^-n)
    v_mensualite := p_montant_total * (p_taux_interet / 100 / 12) /
                    (1 - POWER(1 + p_taux_interet / 100 / 12, -p_nombre_echeances));
  ELSE
    v_mensualite := p_montant_total / p_nombre_echeances;
  END IF;

  FOR v_num IN 1..p_nombre_echeances LOOP
    v_interet_mensuel := ROUND(v_capital_restant * (p_taux_interet / 100 / 12), 2);
    v_interet_total := v_interet_total + v_interet_mensuel;

    INSERT INTO echeances_avance (
      avance_id, employe_id, numero_echeance, date_echeance,
      montant_capital, montant_interets, montant_total, statut
    )
    SELECT
      p_avance_id, e.employe_id, v_num, v_date,
      ROUND(v_mensualite - v_interet_mensuel, 2),
      v_interet_mensuel,
      v_mensualite,
      'A payer'
    FROM avances_employes e WHERE e.id = p_avance_id;

    v_capital_restant := v_capital_restant - (v_mensualite - v_interet_mensuel);

    -- Date échéance suivante selon mode
    IF p_mode_remboursement = 'Mensuel' THEN
      v_date := v_date + INTERVAL '1 month';
    ELSIF p_mode_remboursement = 'Hebdomadaire' THEN
      v_date := v_date + INTERVAL '1 week';
    ELSE
      v_date := v_date + INTERVAL '1 month';
    END IF;
  END LOOP;

  -- Mettre à jour intérêts total sur l'avance
  UPDATE avances_employes SET interets_total = ROUND(v_interet_total, 2) WHERE id = p_avance_id;
END;
$$ LANGUAGE plpgsql;

-- Vue pour suivre avances par employé
CREATE OR REPLACE VIEW v_avances_employe AS
SELECT
  a.*,
  e.matricule,
  e.nom,
  e.prenom,
  e.poste,
  e.departement,
  e.salaire_base,
  COUNT(ec.id) FILTER (WHERE ec.statut = 'A payer') AS echeances_restantes,
  COALESCE(SUM(ec.montant_total) FILTER (WHERE ec.statut = 'A payer'), 0) AS total_a_rembourser,
  COALESCE(SUM(ec.montant_paye) FILTER (WHERE ec.statut = 'Payee'), 0) AS total_rembourse_echeances
FROM avances_employes a
JOIN employes e ON e.id = a.employe_id
LEFT JOIN echeances_avance ec ON ec.avance_id = a.id
WHERE a.supprime_le IS NULL
GROUP BY a.id, e.matricule, e.nom, e.prenom, e.poste, e.departement, e.salaire_base;