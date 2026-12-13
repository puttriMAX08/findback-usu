BEGIN;

-- 1. Kolom tata kelola pada accounts
ALTER TABLE accounts
  ADD COLUMN IF NOT EXISTS restricted boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS restriction_reason text,
  ADD COLUMN IF NOT EXISTS warning_count smallint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS service_unit_id text;

-- 2. Layanan fakultas dinamis (terhubung dengan campus_services yang ada)
CREATE TABLE IF NOT EXISTS faculty_services (
  id text PRIMARY KEY,
  name text NOT NULL,
  storage_location text NOT NULL,
  description text NOT NULL DEFAULT '',
  active boolean NOT NULL DEFAULT true,
  primary_staff_id text REFERENCES accounts(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO faculty_services (id, name, storage_location, active, primary_staff_id)
SELECT account_id, name, storage_location, true, account_id
FROM campus_services
ON CONFLICT (id) DO NOTHING;

UPDATE accounts
SET service_unit_id = id
WHERE role = 'staff' AND service_unit_id IS NULL AND id IN (SELECT id FROM faculty_services);

-- 3. Moderasi granular, penahanan serah terima, dan unit layanan pada reports
ALTER TABLE reports
  ADD COLUMN IF NOT EXISTS hidden_from_public boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS hidden_reason text,
  ADD COLUMN IF NOT EXISTS claims_restricted boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS claims_restricted_reason text,
  ADD COLUMN IF NOT EXISTS handover_held boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS handover_hold_reason text,
  ADD COLUMN IF NOT EXISTS physical_check_required boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS physical_check_note text,
  ADD COLUMN IF NOT EXISTS moderation_category text,
  ADD COLUMN IF NOT EXISTS service_unit_id text REFERENCES faculty_services(id) ON DELETE SET NULL;

UPDATE reports
SET service_unit_id = custodian_id
WHERE type = 'temuan' AND service_unit_id IS NULL AND custodian_id IN (SELECT id FROM faculty_services);

-- 4. Metadata keputusan & ruang mediasi resmi pada claims (terpisah dari chat asli)
ALTER TABLE claims
  ADD COLUMN IF NOT EXISTS decided_by text REFERENCES accounts(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS mediation_notes jsonb NOT NULL DEFAULT '[]'::jsonb;

-- 5. Kategori, status, dan catatan pemeriksaan pada complaints
ALTER TABLE complaints
  ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT 'salah_pengembalian',
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'OPEN',
  ADD COLUMN IF NOT EXISTS notes jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS resolved_by text REFERENCES accounts(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS resolved_at timestamptz;

UPDATE complaints SET status = 'RESOLVED' WHERE resolution IS NOT NULL AND resolution <> '' AND status = 'OPEN';

-- 6. Riwayat peringatan & pembatasan akun
CREATE TABLE IF NOT EXISTS account_warnings (
  id uuid PRIMARY KEY,
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  admin_id text NOT NULL REFERENCES accounts(id),
  action_type text NOT NULL CHECK (action_type IN ('warn', 'restrict', 'unrestrict', 'suspend', 'reactivate')),
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS account_warnings_by_account
  ON account_warnings (account_id, created_at DESC);

-- 7. Case-Based Access Control (CBAC) untuk akses baca terbatas Admin ke chat klaim
CREATE TABLE IF NOT EXISTS chat_access_grants (
  id uuid PRIMARY KEY,
  admin_id text NOT NULL REFERENCES accounts(id),
  report_id integer NOT NULL REFERENCES reports(id),
  claim_id uuid NOT NULL REFERENCES claims(id),
  case_type text NOT NULL CHECK (case_type IN ('arbitration', 'appeal', 'complaint', 'sla_escalation')),
  reason text NOT NULL,
  granted_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  revoked_reason text
);

CREATE INDEX IF NOT EXISTS chat_access_grants_active
  ON chat_access_grants (admin_id, claim_id)
  WHERE revoked_at IS NULL;

-- 8. Audit log immutable (append-only, tanpa endpoint ubah/hapus)
CREATE TABLE IF NOT EXISTS audit_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id text REFERENCES accounts(id) ON DELETE SET NULL,
  actor_role text NOT NULL,
  action text NOT NULL,
  target_type text NOT NULL,
  target_id text,
  reason text,
  outcome text NOT NULL DEFAULT 'success',
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS audit_logs_created_idx
  ON audit_logs (created_at DESC, id DESC);

-- 9. Pengaturan sistem terpusat
CREATE TABLE IF NOT EXISTS system_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  updated_by text REFERENCES accounts(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMIT;
