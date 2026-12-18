-- Migration 0013: License activation tables
-- Tables for storing license state and installation tracking

CREATE TABLE IF NOT EXISTS license_state (
  id INTEGER PRIMARY KEY DEFAULT 1,
  license_id TEXT NOT NULL,
  installation_id TEXT NOT NULL,
  license_token TEXT NOT NULL,          -- Full signed JWT from license service
  license_payload JSONB NOT NULL,       -- Parsed payload for querying
  status TEXT NOT NULL DEFAULT 'pending', -- active, expired, revoked, suspended, pending
  last_verified_at BIGINT NOT NULL,     -- Unix timestamp
  last_sync_at BIGINT,                  -- Unix timestamp of last successful sync
  grace_period_ends_at BIGINT,          -- Unix timestamp when grace period ends
  is_valid BOOLEAN NOT NULL DEFAULT false,
  is_read_only BOOLEAN NOT NULL DEFAULT true,
  created_at TEXT NOT NULL DEFAULT (now()::text),
  updated_at TEXT NOT NULL DEFAULT (now()::text)
);

-- Ensure only one row (id = 1)
CREATE UNIQUE INDEX IF NOT EXISTS ux_license_state_singleton ON license_state (id);

-- Index for faster status queries
CREATE INDEX IF NOT EXISTS idx_license_state_status ON license_state (status);
CREATE INDEX IF NOT EXISTS idx_license_state_installation ON license_state (installation_id);

-- Optional: Track activation attempts for rate limiting
CREATE TABLE IF NOT EXISTS license_activation_attempts (
  id SERIAL PRIMARY KEY,
  installation_id TEXT NOT NULL,
  license_key_hash TEXT NOT NULL,       -- Hash of attempted key (never store plaintext)
  ip_address TEXT,
  success BOOLEAN NOT NULL,
  error_code TEXT,
  created_at TEXT NOT NULL DEFAULT (now()::text)
);

CREATE INDEX IF NOT EXISTS idx_license_activation_attempts_installation ON license_activation_attempts (installation_id);
CREATE INDEX IF NOT EXISTS idx_license_activation_attempts_created ON license_activation_attempts (created_at);

-- Function to update updated_at timestamp (if using triggers, or handle in application)
-- PostgreSQL doesn't have built-in updated_at, handle in application layer