ALTER TABLE commandes_clients
  ADD COLUMN IF NOT EXISTS cle_idempotence TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS ux_commandes_clients_client_idempotence
  ON commandes_clients (client_id, cle_idempotence)
  WHERE cle_idempotence IS NOT NULL;
