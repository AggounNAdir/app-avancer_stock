ALTER TABLE produits
  ADD COLUMN IF NOT EXISTS suivi_lots INTEGER NOT NULL DEFAULT 0;
ALTER TABLE lignes_achat
  ADD COLUMN IF NOT EXISTS numero_lot TEXT;
ALTER TABLE lignes_achat
  ADD COLUMN IF NOT EXISTS date_expiration TEXT;
ALTER TABLE stock_camion_vendeur
  ADD COLUMN IF NOT EXISTS lots JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE mouvements_stock
  ADD COLUMN IF NOT EXISTS lots JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE TABLE IF NOT EXISTS lots_stock (
  id INTEGER PRIMARY KEY,
  produit_id INTEGER NOT NULL REFERENCES produits(id),
  depot_id INTEGER NOT NULL REFERENCES depots(id),
  numero_lot TEXT NOT NULL,
  date_expiration TEXT,
  quantite DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (quantite >= 0),
  date_reception TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_lots_stock_produit_depot_expiration
  ON lots_stock(produit_id, depot_id, date_expiration, id);
