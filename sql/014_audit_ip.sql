-- R06: additive, repeatable migration. Historical events retain NULL IP.
ALTER TABLE audit_events ADD COLUMN IF NOT EXISTS ip_address INET;

-- Defensive RLS (the canonical 001 policy already restricts shop_id).
ALTER TABLE audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_events FORCE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS audit_shop_date_page_idx
  ON audit_events (shop_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS audit_shop_actor_date_idx
  ON audit_events (shop_id, user_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS audit_shop_action_date_idx
  ON audit_events (shop_id, action, created_at DESC, id DESC);

-- Application writes remain append-only. The DDL/owner role still controls migrations.
REVOKE UPDATE, DELETE, TRUNCATE ON audit_events FROM ozzyl_app;
GRANT SELECT, INSERT ON audit_events TO ozzyl_app;
