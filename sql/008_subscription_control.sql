-- Subscription Control Center. Additive and safe for existing fixed-term stores.
-- Existing shops retain their 14-day allocation; only new signups use admin settings.
ALTER TABLE shops ADD COLUMN IF NOT EXISTS trial_days_granted INTEGER NOT NULL DEFAULT 14;
ALTER TABLE shops ADD COLUMN IF NOT EXISTS subscription_mode TEXT NOT NULL DEFAULT 'FIXED';
ALTER TABLE shops ADD COLUMN IF NOT EXISTS subscription_kind TEXT NOT NULL DEFAULT 'TRIAL';
ALTER TABLE shops ADD COLUMN IF NOT EXISTS subscription_disabled_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ;
DO $$ BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conname='shops_subscription_mode_chk') THEN
    ALTER TABLE shops ADD CONSTRAINT shops_subscription_mode_chk CHECK(subscription_mode IN('FIXED','ONGOING'));
  END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conname='shops_subscription_kind_chk') THEN
    ALTER TABLE shops ADD CONSTRAINT shops_subscription_kind_chk CHECK(subscription_kind IN('TRIAL','MANAGED'));
  END IF;
END $$;

-- Existing manually renewed shops are already managed subscriptions, not free trials.
UPDATE shops s SET subscription_kind='MANAGED'
WHERE s.subscription_kind='TRIAL' AND EXISTS (
  SELECT 1 FROM platform_subscription_audit a WHERE a.shop_id=s.id
);

CREATE TABLE IF NOT EXISTS platform_settings (
  singleton_id INTEGER PRIMARY KEY DEFAULT 1 CHECK (singleton_id=1),
  trial_days INTEGER NOT NULL DEFAULT 15 CHECK (trial_days BETWEEN 1 AND 90),
  billing_contact_email TEXT NOT NULL DEFAULT 'contact@ozzyl.com',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by UUID REFERENCES users(id)
);
INSERT INTO platform_settings(singleton_id,trial_days,billing_contact_email)
VALUES(1,15,'contact@ozzyl.com') ON CONFLICT(singleton_id) DO NOTHING;

CREATE TABLE IF NOT EXISTS platform_settings_audit (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id UUID NOT NULL REFERENCES users(id),
  request_key TEXT NOT NULL UNIQUE,
  request_hash TEXT NOT NULL,
  old_trial_days INTEGER NOT NULL,
  new_trial_days INTEGER NOT NULL,
  old_contact TEXT NOT NULL,
  new_contact TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS platform_policy_audit (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id),
  actor_user_id UUID NOT NULL REFERENCES users(id),
  request_key TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  old_mode TEXT NOT NULL,
  new_mode TEXT NOT NULL,
  old_disabled BOOLEAN NOT NULL,
  new_disabled BOOLEAN NOT NULL,
  reason TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(shop_id,request_key)
);
CREATE INDEX IF NOT EXISTS platform_policy_audit_shop_date
  ON platform_policy_audit(shop_id,created_at DESC);

GRANT SELECT ON platform_settings,platform_settings_audit,platform_policy_audit TO ozzyl_app;
GRANT UPDATE(trial_days,billing_contact_email,updated_at,updated_by) ON platform_settings TO ozzyl_app;
GRANT INSERT ON platform_settings_audit,platform_policy_audit TO ozzyl_app;
GRANT UPDATE(subscription_mode,subscription_kind,subscription_disabled_at) ON shops TO ozzyl_app;
GRANT UPDATE(last_login_at) ON users TO ozzyl_app;
