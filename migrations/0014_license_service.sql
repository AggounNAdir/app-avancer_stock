CREATE TABLE IF NOT EXISTS license_issued_keys (
  license_id TEXT PRIMARY KEY,
  key_hash TEXT NOT NULL UNIQUE,
  customer_name TEXT NOT NULL,
  expires_at BIGINT NOT NULL,
  features JSONB NOT NULL,
  max_installations INTEGER NOT NULL CHECK (max_installations > 0),
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_license_issued_keys_expiry
  ON license_issued_keys (expires_at);

CREATE TABLE IF NOT EXISTS license_service_installations (
  license_id TEXT NOT NULL REFERENCES license_issued_keys (license_id),
  installation_id TEXT NOT NULL,
  app_version TEXT NOT NULL DEFAULT '',
  hostname TEXT NOT NULL DEFAULT '',
  activated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deactivated_at TIMESTAMPTZ,
  PRIMARY KEY (license_id, installation_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS ux_license_service_active_installation
  ON license_service_installations (installation_id)
  WHERE deactivated_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_license_service_installations_license
  ON license_service_installations (license_id)
  WHERE deactivated_at IS NULL;
