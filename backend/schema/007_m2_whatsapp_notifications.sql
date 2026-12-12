BEGIN;

-- Izinkan notifikasi in-app untuk peristiwa akun tanpa laporan terkait
ALTER TABLE notifications
  ALTER COLUMN report_id DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS event_type text NOT NULL DEFAULT 'general',
  ADD COLUMN IF NOT EXISTS internal_path text,
  ADD COLUMN IF NOT EXISTS read_at timestamptz;

CREATE TABLE IF NOT EXISTS notification_preferences (
  account_id text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  event_type text NOT NULL,
  wa_enabled boolean NOT NULL DEFAULT true,
  in_app_enabled boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, event_type)
);

CREATE TABLE IF NOT EXISTS wa_outbox (
  id uuid PRIMARY KEY,
  idempotency_key text NOT NULL UNIQUE,
  recipient_id text REFERENCES accounts(id) ON DELETE SET NULL,
  recipient_whatsapp text NOT NULL,
  event_type text NOT NULL,
  template_name text NOT NULL,
  template_category text NOT NULL CHECK (template_category IN ('authentication', 'utility')),
  template_params jsonb NOT NULL DEFAULT '[]'::jsonb,
  rendered_body text NOT NULL,
  internal_path text,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'delivered', 'failed')),
  attempts smallint NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts smallint NOT NULL DEFAULT 5 CHECK (max_attempts >= 1),
  next_retry_at timestamptz NOT NULL DEFAULT now(),
  last_error text,
  provider text NOT NULL DEFAULT 'mock',
  provider_message_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  delivered_at timestamptz
);

CREATE INDEX IF NOT EXISTS wa_outbox_pending_idx
  ON wa_outbox (status, next_retry_at)
  WHERE status = 'queued';

CREATE INDEX IF NOT EXISTS wa_outbox_recipient_hour_idx
  ON wa_outbox (recipient_whatsapp, created_at DESC);

COMMIT;
