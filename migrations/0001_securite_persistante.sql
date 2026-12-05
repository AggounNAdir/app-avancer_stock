-- 0001 : état de sécurité persistant (révocation JWT + limitation des tentatives).
-- Remplace les Map en mémoire : survit aux redémarrages et se partage entre instances.

CREATE TABLE IF NOT EXISTS jwt_revoques (
  digest     TEXT PRIMARY KEY,
  expire_le  TIMESTAMPTZ NOT NULL,
  revoque_le TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_jwt_revoques_expire ON jwt_revoques (expire_le);

CREATE TABLE IF NOT EXISTS tentatives_connexion (
  id    BIGSERIAL PRIMARY KEY,
  cle   TEXT NOT NULL,
  ts    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_tentatives_cle_ts ON tentatives_connexion (cle, ts);
