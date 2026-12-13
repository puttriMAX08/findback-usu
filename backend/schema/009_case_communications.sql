BEGIN;

CREATE TABLE IF NOT EXISTS case_messages (
  id uuid PRIMARY KEY,
  report_id integer NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
  party_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  claim_id uuid REFERENCES claims(id) ON DELETE SET NULL,
  sender_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  sender_role text NOT NULL,
  sender_name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('admin_request', 'admin_message', 'user_reply', 'internal_note')),
  message text NOT NULL DEFAULT '',
  attachment_ref text,
  deadline_at timestamptz,
  request_status text CHECK (request_status IS NULL OR request_status IN ('WAITING', 'ANSWERED', 'REVIEWED', 'CANCELLED')),
  reply_to_id uuid REFERENCES case_messages(id) ON DELETE SET NULL,
  read_by_admin boolean NOT NULL DEFAULT false,
  read_by_user boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS case_messages_by_report_party
  ON case_messages (report_id, party_id, created_at);

COMMIT;
