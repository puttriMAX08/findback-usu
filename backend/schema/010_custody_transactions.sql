BEGIN;

ALTER TABLE deposits
  ADD COLUMN IF NOT EXISTS expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS rejection_reason text;
UPDATE deposits SET expires_at = created_at + interval '24 hours' WHERE expires_at IS NULL;
ALTER TABLE deposits DROP CONSTRAINT IF EXISTS deposits_state_check;
ALTER TABLE deposits ADD CONSTRAINT deposits_state_check CHECK (state IN ('pending', 'accepted', 'cancelled', 'rejected'));

ALTER TABLE handovers ADD COLUMN IF NOT EXISTS expires_at timestamptz;
UPDATE handovers SET expires_at = accepted_at + interval '24 hours' WHERE expires_at IS NULL;

ALTER TABLE claims ADD COLUMN IF NOT EXISTS linked_lost_id integer REFERENCES reports(id);
ALTER TABLE claims DROP CONSTRAINT IF EXISTS claims_state_check;
ALTER TABLE claims ADD CONSTRAINT claims_state_check CHECK (state IN ('Menunggu', 'Ditolak', 'Disetujui', 'Dibatalkan'));
CREATE INDEX IF NOT EXISTS claims_by_linked_loss ON claims (linked_lost_id) WHERE linked_lost_id IS NOT NULL;

ALTER TABLE complaints DROP CONSTRAINT IF EXISTS complaints_report_id_author_id_key;
CREATE UNIQUE INDEX IF NOT EXISTS one_open_complaint_per_author
  ON complaints (report_id, author_id) WHERE status <> 'RESOLVED';

CREATE TABLE IF NOT EXISTS physical_inspections (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  report_id integer NOT NULL REFERENCES reports(id),
  staff_id text NOT NULL REFERENCES accounts(id),
  outcome text NOT NULL CHECK (outcome IN ('available', 'condition_changed', 'damaged', 'missing')),
  note text NOT NULL DEFAULT '',
  inspected_at timestamptz NOT NULL DEFAULT now()
);

COMMIT;
