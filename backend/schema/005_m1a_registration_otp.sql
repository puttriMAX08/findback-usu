BEGIN;

ALTER TABLE accounts
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'ACTIVE',
  ADD COLUMN IF NOT EXISTS identity_type text,
  ADD COLUMN IF NOT EXISTS identity_number text,
  ADD COLUMN IF NOT EXISTS whatsapp text,
  ADD COLUMN IF NOT EXISTS requested_role text,
  ADD COLUMN IF NOT EXISTS privacy_consent_at timestamptz,
  ADD COLUMN IF NOT EXISTS wa_opt_in_at timestamptz,
  ADD COLUMN IF NOT EXISTS honesty_pledge_at timestamptz,
  ADD COLUMN IF NOT EXISTS review_reason text,
  ADD COLUMN IF NOT EXISTS reviewed_by text REFERENCES accounts(id),
  ADD COLUMN IF NOT EXISTS reviewed_at timestamptz,
  ADD COLUMN IF NOT EXISTS resubmit_count smallint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS proof_attachment text,
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'accounts_status_check') THEN
    ALTER TABLE accounts
      ADD CONSTRAINT accounts_status_check
      CHECK (status IN ('PENDING_OTP', 'PENDING_APPROVAL', 'ACTIVE', 'REJECTED', 'SUSPENDED'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'accounts_identity_type_check') THEN
    ALTER TABLE accounts
      ADD CONSTRAINT accounts_identity_type_check
      CHECK (identity_type IS NULL OR identity_type IN ('NIM', 'NIP', 'NIDN', 'ID_PETUGAS'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'accounts_requested_role_check') THEN
    ALTER TABLE accounts
      ADD CONSTRAINT accounts_requested_role_check
      CHECK (requested_role IS NULL OR requested_role IN ('user', 'staff'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'accounts_resubmit_count_check') THEN
    ALTER TABLE accounts
      ADD CONSTRAINT accounts_resubmit_count_check
      CHECK (resubmit_count >= 0);
  END IF;
END $$;

UPDATE accounts
SET status = CASE WHEN active THEN 'ACTIVE' ELSE 'PENDING_APPROVAL' END
WHERE status = 'ACTIVE' AND NOT active;

UPDATE accounts
SET identity_type = 'NIM', identity_number = nim
WHERE nim IS NOT NULL AND identity_number IS NULL;

UPDATE accounts
SET requested_role = role
WHERE requested_role IS NULL AND role IN ('user', 'staff');

CREATE UNIQUE INDEX IF NOT EXISTS accounts_identity_number_unique
  ON accounts (identity_number) WHERE identity_number IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS accounts_whatsapp_unique
  ON accounts (whatsapp) WHERE whatsapp IS NOT NULL;

CREATE TABLE IF NOT EXISTS otp_challenges (
  id uuid PRIMARY KEY,
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('registration')),
  whatsapp text NOT NULL,
  code_hmac bytea NOT NULL,
  attempts smallint NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  sent_at timestamptz NOT NULL DEFAULT now(),
  client_ip text NOT NULL
);

CREATE INDEX IF NOT EXISTS otp_by_whatsapp_time
  ON otp_challenges (whatsapp, sent_at DESC);

CREATE INDEX IF NOT EXISTS otp_by_ip_time
  ON otp_challenges (client_ip, sent_at DESC);

CREATE INDEX IF NOT EXISTS otp_by_account
  ON otp_challenges (account_id, sent_at DESC);

CREATE TABLE IF NOT EXISTS registration_duplicate_signals (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  matched_account_id text REFERENCES accounts(id) ON DELETE SET NULL,
  attempted_name text NOT NULL,
  identity_type text,
  identity_number text,
  whatsapp text,
  signal_type text NOT NULL,
  client_ip text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS dup_signals_by_account
  ON registration_duplicate_signals (matched_account_id, created_at DESC);

COMMIT;
