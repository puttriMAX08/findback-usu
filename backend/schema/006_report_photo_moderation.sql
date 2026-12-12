BEGIN;

ALTER TABLE reports
  ADD COLUMN IF NOT EXISTS photo_revision integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS photo_review_required boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS moderated_photo bytea;

CREATE TABLE IF NOT EXISTS report_photo_moderations (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  report_id integer NOT NULL REFERENCES reports(id),
  moderator_id text NOT NULL REFERENCES accounts(id),
  original_ref text NOT NULL,
  areas jsonb NOT NULL,
  reason text NOT NULL,
  moderated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS report_photo_moderations_history
  ON report_photo_moderations (report_id, id DESC);

COMMIT;
