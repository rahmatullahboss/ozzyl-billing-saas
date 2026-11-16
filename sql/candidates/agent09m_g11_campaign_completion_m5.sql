-- G11 M5 ADDITIVE CANDIDATE ONLY, AFTER agent09m_g11_marketing_campaigns.sql
-- AND agent09m_g11_verified_marketing_m4.sql.
-- A00 owns numbered migration reservation/checksum/production release.
-- Do not apply automatically. No dispatch until independent provider approval.
CREATE TABLE g11_shop_dispatch_policy (
  shop_id UUID PRIMARY KEY REFERENCES shops(id),
  updated_by UUID NOT NULL REFERENCES users(id),
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  send_start_minute INTEGER NOT NULL DEFAULT 540 CHECK(send_start_minute BETWEEN 0 AND 1439),
  send_end_minute INTEGER NOT NULL DEFAULT 1200 CHECK(send_end_minute BETWEEN 1 AND 1440),
  max_attempts_per_minute INTEGER NOT NULL DEFAULT 5 CHECK(max_attempts_per_minute BETWEEN 1 AND 60),
  daily_budget_minor BIGINT NOT NULL DEFAULT 0 CHECK(daily_budget_minor BETWEEN 0 AND 9007199254740991),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  CHECK(send_start_minute < send_end_minute)
);
ALTER TABLE g11_shop_dispatch_policy ENABLE ROW LEVEL SECURITY;
ALTER TABLE g11_shop_dispatch_policy FORCE ROW LEVEL SECURITY;
CREATE POLICY g11_shop_dispatch_policy_shop ON g11_shop_dispatch_policy
  FOR ALL USING (shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK (shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON g11_shop_dispatch_policy FROM PUBLIC,ozzyl_app;
GRANT SELECT ON g11_shop_dispatch_policy TO ozzyl_app,ozzyl_marketing_writer;
GRANT INSERT ON g11_shop_dispatch_policy TO ozzyl_marketing_writer;
GRANT UPDATE(updated_by,enabled,send_start_minute,send_end_minute,
  max_attempts_per_minute,daily_budget_minor,updated_at)
  ON g11_shop_dispatch_policy TO ozzyl_marketing_writer;
ALTER TABLE g11_campaign_jobs
  ADD COLUMN first_leased_at TIMESTAMPTZ,
  ADD COLUMN last_leased_at TIMESTAMPTZ,
  ADD COLUMN send_started_at TIMESTAMPTZ;
GRANT UPDATE(first_leased_at,last_leased_at,send_started_at) ON g11_campaign_jobs
  TO ozzyl_marketing_writer;
CREATE INDEX g11_shop_dispatch_window
  ON g11_campaign_jobs(shop_id,last_leased_at)
  WHERE last_leased_at IS NOT NULL;
-- Irreversible provider-boundary receipt. A recovered worker must never
-- confirm (and post) the same leased provider request a second time.
ALTER TABLE g11_campaign_jobs ADD CONSTRAINT g11_send_start_has_lease
  CHECK(send_started_at IS NULL OR first_leased_at IS NOT NULL);
CREATE FUNCTION g11_guard_send_started_at() RETURNS trigger
  LANGUAGE plpgsql AS $g11_send_guard$
BEGIN
  IF OLD.send_started_at IS NOT NULL OR OLD.status<>'LEASED'
      OR NEW.send_started_at IS NULL THEN
    RAISE EXCEPTION 'G11_SEND_START_FENCE_IMMUTABLE' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $g11_send_guard$;
REVOKE ALL ON FUNCTION g11_guard_send_started_at() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER g11_send_start_once BEFORE UPDATE OF send_started_at
  ON g11_campaign_jobs FOR EACH ROW
  EXECUTE FUNCTION g11_guard_send_started_at();
-- Defense in depth: ordinary app role must not mutate the campaign policy.
DO $g11_m5$
BEGIN
  IF has_any_column_privilege('ozzyl_app','g11_shop_dispatch_policy','INSERT')
     OR has_any_column_privilege('ozzyl_app','g11_shop_dispatch_policy','UPDATE')
     OR pg_has_role('ozzyl_app','ozzyl_marketing_writer','MEMBER')
  THEN RAISE EXCEPTION 'G11_M5_POLICY_PRIVILEGE_BREACH' USING ERRCODE='42501';
  END IF;
END $g11_m5$;
