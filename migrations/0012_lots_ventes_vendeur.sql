ALTER TABLE lignes_vente
  ADD COLUMN IF NOT EXISTS lots JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE bons_vente
  ADD COLUMN IF NOT EXISTS cle_idempotence TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_bons_vente_vendeur_idempotence
  ON bons_vente (vendeur_id, cle_idempotence)
  WHERE cle_idempotence IS NOT NULL;
