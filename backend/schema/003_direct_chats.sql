BEGIN;

CREATE TABLE IF NOT EXISTS direct_chats (
  id uuid PRIMARY KEY,
  participant_a text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  participant_b text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  item_id integer REFERENCES reports(id) ON DELETE SET NULL,
  last_read_a integer NOT NULL DEFAULT 0 CHECK (last_read_a >= 0),
  last_read_b integer NOT NULL DEFAULT 0 CHECK (last_read_b >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (participant_a < participant_b),
  UNIQUE (participant_a, participant_b)
);

CREATE TABLE IF NOT EXISTS direct_messages (
  id uuid PRIMARY KEY,
  chat_id uuid NOT NULL REFERENCES direct_chats(id) ON DELETE CASCADE,
  sender_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  message text NOT NULL DEFAULT '',
  attachment_ref text,
  sent_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS direct_messages_by_chat
  ON direct_messages (chat_id, sent_at, id);

CREATE TABLE IF NOT EXISTS claim_reads (
  claim_id uuid NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  read_count integer NOT NULL DEFAULT 0 CHECK (read_count >= 0),
  PRIMARY KEY (claim_id, account_id)
);

COMMIT;
