-- 0002 : périodes comptables verrouillées (aucune écriture/pièce datée dans une période clôturée).

CREATE TABLE IF NOT EXISTS periodes_verrouillees (
  id           BIGSERIAL PRIMARY KEY,
  date_debut   DATE NOT NULL,
  date_fin     DATE NOT NULL,
  verrouille_par TEXT NOT NULL,
  verrouille_le  TIMESTAMPTZ NOT NULL DEFAULT now(),
  motif        TEXT,
  CHECK (date_fin >= date_debut)
);
CREATE INDEX IF NOT EXISTS ix_periodes_verrouillees ON periodes_verrouillees (date_debut, date_fin);
