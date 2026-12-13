ALTER TABLE commandes_clients
  ADD COLUMN IF NOT EXISTS reservation_depot_id INTEGER;

ALTER TABLE commandes_clients
  ADD COLUMN IF NOT EXISTS reservation_expire_a TEXT;
