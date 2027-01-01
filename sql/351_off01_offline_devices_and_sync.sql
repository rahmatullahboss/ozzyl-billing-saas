-- 351 OFF-01: Offline POS registered devices, idempotent sync command ledger,
-- and owner conflict review queue (supports Windows Tauri v2, Android Capacitor, and Web PWA).
-- Strict shop-scoped RLS + least-privilege ozzyl_app grants.

CREATE TABLE offline_devices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  registered_by_user_id UUID NOT NULL REFERENCES users(id),
  device_fingerprint TEXT NOT NULL CHECK (char_length(trim(device_fingerprint)) BETWEEN 8 AND 128),
  device_name TEXT NOT NULL CHECK (char_length(trim(device_name)) BETWEEN 1 AND 120),
  platform TEXT NOT NULL CHECK (platform IN ('WINDOWS_TAURI', 'ANDROID_CAPACITOR', 'WEB_PWA')),
  sequence_prefix TEXT NOT NULL CHECK (sequence_prefix ~ '^OFF-[A-Z0-9]{2,8}$'),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'REVOKED')),
  allowed_modes JSONB NOT NULL DEFAULT '["CASH_SALE","DUE_SALE","HOLD_CART"]'::jsonb,
  lease_expires_at TIMESTAMPTZ NOT NULL,
  last_pull_cursor TIMESTAMPTZ NULL,
  last_sync_at TIMESTAMPTZ NULL,
  revoked_at TIMESTAMPTZ NULL,
  revoked_by UUID NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (shop_id, device_fingerprint),
  UNIQUE (shop_id, sequence_prefix)
);

CREATE INDEX offline_devices_shop_status_idx
  ON offline_devices (shop_id, status, updated_at DESC, id DESC);

ALTER TABLE offline_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE offline_devices FORCE ROW LEVEL SECURITY;
CREATE POLICY offline_devices_shop_rls ON offline_devices
  USING (shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid)
  WITH CHECK (shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid);

GRANT SELECT, INSERT ON public.offline_devices TO ozzyl_app;
GRANT UPDATE (
  device_name, status, allowed_modes, lease_expires_at,
  last_pull_cursor, last_sync_at, revoked_at, revoked_by, updated_at
) ON public.offline_devices TO ozzyl_app;

CREATE TABLE offline_sync_commands (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  device_id UUID NOT NULL REFERENCES offline_devices(id) ON DELETE RESTRICT,
  actor_id UUID NOT NULL REFERENCES users(id),
  idempotency_key TEXT NOT NULL CHECK (idempotency_key ~ '^[A-Za-z0-9_-]{16,100}$'),
  command_type TEXT NOT NULL CHECK (command_type IN ('CASH_SALE', 'DUE_SALE', 'HOLD_CART')),
  local_receipt_no TEXT NOT NULL CHECK (char_length(trim(local_receipt_no)) BETWEEN 4 AND 48),
  payload_sha256 TEXT NOT NULL CHECK (payload_sha256 ~ '^[a-f0-9]{64}$'),
  payload_json JSONB NOT NULL,
  client_created_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('CONFIRMED', 'CONFLICT_REVIEW', 'REJECTED')),
  server_invoice_id UUID NULL,
  server_invoice_no TEXT NULL,
  conflict_flags JSONB NOT NULL DEFAULT '[]'::jsonb,
  error_code TEXT NULL,
  error_message TEXT NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (shop_id, idempotency_key)
);

CREATE INDEX offline_sync_commands_shop_device_idx
  ON offline_sync_commands (shop_id, device_id, processed_at DESC, id DESC);
CREATE INDEX offline_sync_commands_shop_status_idx
  ON offline_sync_commands (shop_id, status, processed_at DESC);

ALTER TABLE offline_sync_commands ENABLE ROW LEVEL SECURITY;
ALTER TABLE offline_sync_commands FORCE ROW LEVEL SECURITY;
CREATE POLICY offline_sync_commands_shop_rls ON offline_sync_commands
  USING (shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid)
  WITH CHECK (shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid);

GRANT SELECT, INSERT ON public.offline_sync_commands TO ozzyl_app;
GRANT UPDATE (status, server_invoice_id, server_invoice_no, conflict_flags, error_code, error_message, processed_at)
  ON public.offline_sync_commands TO ozzyl_app;

CREATE TABLE offline_conflict_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  sync_command_id UUID NOT NULL REFERENCES offline_sync_commands(id) ON DELETE CASCADE,
  conflict_type TEXT NOT NULL CHECK (
    conflict_type IN (
      'PRICE_DRIFT',
      'STOCK_OVERSELL',
      'DISABLED_PRODUCT',
      'CUSTOMER_MISMATCH',
      'DUE_LIMIT_WARNING',
      'REVOKED_ACTOR'
    )
  ),
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  resolution_status TEXT NOT NULL DEFAULT 'OPEN' CHECK (resolution_status IN ('OPEN', 'ACKNOWLEDGED', 'ADJUSTED')),
  resolution_note TEXT NULL CHECK (resolution_note IS NULL OR char_length(resolution_note) <= 500),
  resolved_by UUID NULL REFERENCES users(id),
  resolved_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX offline_conflict_reviews_shop_status_idx
  ON offline_conflict_reviews (shop_id, resolution_status, created_at DESC, id DESC);

ALTER TABLE offline_conflict_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE offline_conflict_reviews FORCE ROW LEVEL SECURITY;
CREATE POLICY offline_conflict_reviews_shop_rls ON offline_conflict_reviews
  USING (shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid)
  WITH CHECK (shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid);

GRANT SELECT, INSERT ON public.offline_conflict_reviews TO ozzyl_app;
GRANT UPDATE (resolution_status, resolution_note, resolved_by, resolved_at)
  ON public.offline_conflict_reviews TO ozzyl_app;
