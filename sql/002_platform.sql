-- V1 manual SaaS subscription control. No payment claims/gateway/merchant invoicing.
-- Platform admin access is a separate, operator-provisioned whitelist.
CREATE TABLE IF NOT EXISTS platform_admins (
  user_id UUID PRIMARY KEY REFERENCES users(id),
  enabled BOOLEAN NOT NULL DEFAULT true,
  granted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  note TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS platform_subscription_audit (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id),
  actor_user_id UUID NOT NULL REFERENCES users(id),
  request_key TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  old_until TIMESTAMPTZ NOT NULL,
  new_until TIMESTAMPTZ NOT NULL,
  days_added INTEGER NOT NULL CHECK(days_added BETWEEN 1 AND 365),
  reason TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(shop_id,request_key)
);
CREATE INDEX IF NOT EXISTS platform_subscription_shop_date
  ON platform_subscription_audit(shop_id,created_at DESC);

-- Application role may READ admin grants but never create them.
GRANT SELECT ON platform_admins TO ozzyl_app;
GRANT SELECT,INSERT ON platform_subscription_audit TO ozzyl_app;
-- Admin renewal only updates shop expiration; role/identity is checked in API.
GRANT UPDATE(active_until) ON shops TO ozzyl_app;
