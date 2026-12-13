BEGIN;

ALTER TABLE accounts
  ADD COLUMN IF NOT EXISTS display_name text,
  ADD COLUMN IF NOT EXISTS avatar_ref text,
  ADD COLUMN IF NOT EXISTS user_type text,
  ADD COLUMN IF NOT EXISTS study_program text,
  ADD COLUMN IF NOT EXISTS requested_service_unit text;
ALTER TABLE accounts DROP CONSTRAINT IF EXISTS accounts_status_check;
ALTER TABLE accounts ADD CONSTRAINT accounts_status_check
  CHECK (status IN ('PENDING_OTP', 'PENDING_APPROVAL', 'NEEDS_REVISION', 'ACTIVE', 'REJECTED', 'SUSPENDED'));

CREATE TABLE IF NOT EXISTS account_data_change_requests (
  id uuid PRIMARY KEY,
  account_id text NOT NULL REFERENCES accounts(id),
  field_name text NOT NULL CHECK (field_name IN ('name', 'identityNumber', 'studyProgram', 'whatsapp', 'email')),
  old_value text NOT NULL,
  new_value text NOT NULL,
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
  review_reason text,
  reviewed_by text REFERENCES accounts(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS account_recovery_requests (
  id uuid PRIMARY KEY,
  account_id text NOT NULL REFERENCES accounts(id),
  note text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'COMPLETED')),
  token_hash text UNIQUE,
  token_expires_at timestamptz,
  review_reason text,
  reviewed_by text REFERENCES accounts(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS dismissed_report_matches (
  lost_id integer NOT NULL REFERENCES reports(id),
  found_id integer NOT NULL REFERENCES reports(id),
  PRIMARY KEY (lost_id, found_id)
);

ALTER TABLE direct_messages ADD COLUMN IF NOT EXISTS request_id text;
CREATE UNIQUE INDEX IF NOT EXISTS direct_messages_request_uidx
  ON direct_messages (chat_id, sender_id, request_id) WHERE request_id IS NOT NULL;

COMMIT;
