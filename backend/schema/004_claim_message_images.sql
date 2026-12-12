BEGIN;

ALTER TABLE claim_messages
  ADD COLUMN IF NOT EXISTS request_id text,
  ADD COLUMN IF NOT EXISTS image_bytes bytea,
  ADD COLUMN IF NOT EXISTS image_type text;

CREATE UNIQUE INDEX IF NOT EXISTS claim_messages_dedupe
  ON claim_messages (claim_id, author_id, request_id)
  WHERE request_id IS NOT NULL;

COMMIT;
