-- 0003 : journal d'audit en « ajout seul », chaîné par empreintes SHA-256.
--  * hash_precedent / hash : chaque entrée est liée à la précédente (toute suppression ou modification
--    au milieu de la chaîne est détectable) ;
--  * un déclencheur interdit UPDATE / DELETE / TRUNCATE au niveau de la base, y compris pour l'application.
--    Seule exception : le « scellement » d'une ancienne entrée (hash NULL -> renseigné), sans changer son contenu.

-- Autonome : identique à la définition du schéma de base (sans effet si la table existe déjà).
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

ALTER TABLE journal_audit ADD COLUMN IF NOT EXISTS hash_precedent TEXT;
ALTER TABLE journal_audit ADD COLUMN IF NOT EXISTS hash TEXT;

CREATE OR REPLACE FUNCTION journal_audit_immuable() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'journal_audit est en ajout seul : suppression interdite (id=%)', OLD.id
      USING ERRCODE = '42501';
  END IF;
  IF OLD.hash IS NULL AND NEW.hash IS NOT NULL AND
     (OLD.id, OLD.date_action, OLD.utilisateur, OLD.action, OLD.cible_type, OLD.cible_id, OLD.details, OLD.reussite)
     IS NOT DISTINCT FROM
     (NEW.id, NEW.date_action, NEW.utilisateur, NEW.action, NEW.cible_type, NEW.cible_id, NEW.details, NEW.reussite)
  THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'journal_audit est en ajout seul : modification interdite (id=%)', OLD.id
    USING ERRCODE = '42501';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_journal_audit_immuable ON journal_audit;
CREATE TRIGGER trg_journal_audit_immuable
  BEFORE UPDATE OR DELETE ON journal_audit
  FOR EACH ROW EXECUTE FUNCTION journal_audit_immuable();

CREATE OR REPLACE FUNCTION journal_audit_pas_de_truncate() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'journal_audit est en ajout seul : TRUNCATE interdit' USING ERRCODE = '42501';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_journal_audit_pas_de_truncate ON journal_audit;
CREATE TRIGGER trg_journal_audit_pas_de_truncate
  BEFORE TRUNCATE ON journal_audit
  FOR EACH STATEMENT EXECUTE FUNCTION journal_audit_pas_de_truncate();
