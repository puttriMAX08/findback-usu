BEGIN;

ALTER TABLE accounts
  ADD COLUMN IF NOT EXISTS pending_whatsapp text;

DO $$
DECLARE
  constraint_name text;
BEGIN
  SELECT conname INTO constraint_name
  FROM pg_constraint
  WHERE conrelid = 'otp_challenges'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) LIKE '%purpose%';
  IF constraint_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE otp_challenges DROP CONSTRAINT %I', constraint_name);
  END IF;
  ALTER TABLE otp_challenges
    ADD CONSTRAINT otp_challenges_purpose_check
    CHECK (purpose IN ('registration', 'password_reset', 'wa_change'));
END $$;

CREATE TABLE IF NOT EXISTS login_attempts (
  attempt_key text PRIMARY KEY,
  attempts smallint NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  locked_until timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS identity_disputes (
  id uuid PRIMARY KEY,
  matched_account_id text REFERENCES accounts(id) ON DELETE SET NULL,
  reporter_name text NOT NULL,
  identity_type text NOT NULL CHECK (identity_type IN ('NIM', 'NIP', 'NIDN', 'ID_PETUGAS')),
  identity_number text NOT NULL,
  contact_whatsapp text NOT NULL,
  description text NOT NULL,
  status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'RESOLVED')),
  resolution text,
  resolved_by text REFERENCES accounts(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);

CREATE INDEX IF NOT EXISTS identity_disputes_by_status
  ON identity_disputes (status, created_at DESC);

COMMIT;
