-- 0004 : Support 2FA TOTP (RFC 6238) pour les utilisateurs administrateurs.
-- Ajoute les colonnes nécessaires pour le secret chiffré, l'état d'activation
-- et les codes de secours (hashés) à usage unique.

ALTER TABLE utilisateurs
  ADD COLUMN IF NOT EXISTS totp_secret_enc TEXT,         -- Secret TOTP chiffré (AES-256-GCM, base64)
  ADD COLUMN IF NOT EXISTS totp_enabled INTEGER NOT NULL DEFAULT 0,  -- 1 = 2FA activée
  ADD COLUMN IF NOT EXISTS totp_backup_codes TEXT,       -- JSON array de codes de secours hashés (bcrypt)
  ADD COLUMN IF NOT EXISTS totp_last_used_step BIGINT;   -- Dernier time-step utilisé (anti-replay)

CREATE INDEX IF NOT EXISTS ix_utilisateurs_totp_enabled ON utilisateurs (totp_enabled) WHERE totp_enabled = 1;