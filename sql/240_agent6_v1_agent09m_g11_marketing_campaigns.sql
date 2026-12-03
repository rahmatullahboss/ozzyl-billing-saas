-- AGENT 09-M CANDIDATE ONLY. A00 must reserve a NEW canonical number and
-- register immutable checksum only after independent PG18 and restore tests.
-- THIS FILE IS NOT IN THE MIGRATION MANIFEST. No production DDL is authorized.
-- Optional marketing cannot gate invoice posting or POS checkout.
DO $g11role$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ozzyl_marketing_writer') THEN
    CREATE ROLE ozzyl_marketing_writer NOLOGIN NOINHERIT NOSUPERUSER
      NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  END IF;
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ozzyl_marketing_writer'
      AND (rolcanlogin OR rolsuper OR rolcreatedb OR rolcreaterole
        OR rolreplication OR rolbypassrls))
    OR pg_has_role('ozzyl_app','ozzyl_marketing_writer','MEMBER')
    OR pg_has_role('ozzyl_consent_writer','ozzyl_marketing_writer','MEMBER')
  THEN RAISE EXCEPTION 'G11_MARKETING_ROLE_UNSAFE' USING ERRCODE='42501';
  END IF;
END $g11role$;
GRANT USAGE ON SCHEMA public TO ozzyl_marketing_writer;

-- RI07 is append-only; widen ONLY the future, explicit channel check.
ALTER TABLE marketing_consent_events DROP CONSTRAINT marketing_consent_events_channel_check;
ALTER TABLE marketing_consent_events
  ADD CONSTRAINT marketing_consent_events_channel_check
  CHECK(channel IN ('SMS','EMAIL','WHATSAPP'));

CREATE TABLE g11_campaigns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id),
  created_by UUID NOT NULL REFERENCES users(id),
  request_key UUID NOT NULL,
  request_fingerprint TEXT NOT NULL
    CHECK(length(request_fingerprint)=64 AND translate(request_fingerprint,'abcdef0123456789','')=''),
  kind TEXT NOT NULL CHECK(kind IN ('NEW_ARRIVAL','SEASONAL','BIRTHDAY')),
  channel TEXT NOT NULL CHECK(channel IN ('SMS','WHATSAPP')),
  purpose TEXT NOT NULL CHECK(purpose IN ('PROMOTIONAL_OFFERS','LOYALTY_OFFERS')),
  segment TEXT NOT NULL CHECK(segment IN ('top','repeat','oneTime','zeroPurchase')),
  window_days INTEGER CHECK(window_days IS NULL OR window_days IN (30,60,90)),
  language TEXT NOT NULL CHECK(language IN ('bn','en')),
  title TEXT NOT NULL CHECK(length(title) BETWEEN 4 AND 100),
  body TEXT NOT NULL CHECK(length(body) BETWEEN 10 AND 700),
  product_id UUID,
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  estimated_unit_cost_minor BIGINT NOT NULL CHECK(estimated_unit_cost_minor BETWEEN 1 AND 9007199254740991),
  budget_minor BIGINT NOT NULL CHECK(budget_minor BETWEEN 0 AND 9007199254740991),
  reserved_minor BIGINT NOT NULL DEFAULT 0 CHECK(reserved_minor BETWEEN 0 AND 9007199254740991),
  spent_minor BIGINT NOT NULL DEFAULT 0 CHECK(spent_minor BETWEEN 0 AND 9007199254740991),
  -- Explicit, independent activation is never inferred from scheduling a draft.
  state TEXT NOT NULL DEFAULT 'DRAFT'
    CHECK(state IN ('DRAFT','SCHEDULED','PAUSED','CANCELLED','COMPLETED')),
  activation_approved_at TIMESTAMPTZ,
  provider_approved_at TIMESTAMPTZ,
  kill_switch BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(shop_id,product_id) REFERENCES catalog_products(shop_id,id),
  CONSTRAINT g11_campaign_window CHECK(starts_at<ends_at),
  CONSTRAINT g11_campaign_budget CHECK(reserved_minor+spent_minor<=budget_minor),
  CONSTRAINT g11_campaign_activation CHECK(state='DRAFT' OR
    (activation_approved_at IS NOT NULL AND provider_approved_at IS NOT NULL)),
  UNIQUE(shop_id,id),UNIQUE(shop_id,created_by,request_key)
);
CREATE INDEX g11_campaign_scheduler ON g11_campaigns(shop_id,starts_at)
  WHERE state='SCHEDULED' AND NOT kill_switch;

-- Durable work queue is mutable for leases; immutable evidence is separate.
CREATE TABLE g11_campaign_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL,
  campaign_id UUID NOT NULL,
  customer_id UUID NOT NULL,
  -- Cannot be a phone number, plain email, or historical contact string.
  verified_address_ref TEXT NOT NULL CHECK(verified_address_ref ~ '^[A-Za-z0-9_-]{12,120}$'),
  delivery_key TEXT NOT NULL CHECK(delivery_key ~ '^[A-Za-z0-9_-]{12,120}$'),
  status TEXT NOT NULL DEFAULT 'QUEUED'
    CHECK(status IN ('QUEUED','LEASED','DONE','FAILED','SUPPRESSED')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5),
  lease_until TIMESTAMPTZ,
  reserved_minor BIGINT NOT NULL CHECK(reserved_minor BETWEEN 1 AND 9007199254740991),
  inserted_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(shop_id,campaign_id) REFERENCES g11_campaigns(shop_id,id),
  FOREIGN KEY(shop_id,customer_id) REFERENCES customers(shop_id,id),
  UNIQUE(shop_id,id), UNIQUE(shop_id,campaign_id,customer_id),
  UNIQUE(shop_id,delivery_key)
);
CREATE INDEX g11_campaign_ready_jobs ON g11_campaign_jobs(shop_id,status,lease_until);

CREATE TABLE g11_campaign_delivery_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL,
  campaign_id UUID NOT NULL,
  job_id UUID NOT NULL,
  event_type TEXT NOT NULL CHECK(event_type IN
    ('QUEUED','ATTEMPTED','DELIVERED','FAILED','BOUNCED','SUPPRESSED')),
  provider_event_id TEXT CHECK(provider_event_id IS NULL OR length(provider_event_id) BETWEEN 8 AND 160),
  cost_minor BIGINT NOT NULL DEFAULT 0 CHECK(cost_minor BETWEEN 0 AND 9007199254740991),
  origin TEXT NOT NULL CHECK(origin IN ('TEST','VERIFIED_PROVIDER','SYSTEM')),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(shop_id,campaign_id) REFERENCES g11_campaigns(shop_id,id),
  FOREIGN KEY(shop_id,job_id) REFERENCES g11_campaign_jobs(shop_id,id),
  UNIQUE(shop_id,id), UNIQUE(shop_id,provider_event_id)
);

-- STOP is append-only and takes precedence over later owner-recorded consent.
CREATE TABLE g11_campaign_suppressions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL,
  customer_id UUID NOT NULL,
  channel TEXT NOT NULL CHECK(channel IN ('SMS','WHATSAPP')),
  reason TEXT NOT NULL CHECK(reason IN ('STOP','PROVIDER_BOUNCE','MANUAL_SUPPRESS')),
  external_event_id TEXT NOT NULL CHECK(length(external_event_id) BETWEEN 8 AND 160),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(shop_id,customer_id) REFERENCES customers(shop_id,id),
  UNIQUE(shop_id,id), UNIQUE(shop_id,channel,external_event_id)
);
CREATE INDEX g11_campaign_suppressions_lookup
  ON g11_campaign_suppressions(shop_id,customer_id,channel);

-- A pending webhook is NOT a verified delivery. This is replay evidence.
CREATE TABLE g11_campaign_webhook_receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id),
  provider TEXT NOT NULL CHECK(provider IN ('WHATSAPP_BUSINESS','APPROVED_SMS')),
  provider_event_id TEXT NOT NULL CHECK(length(provider_event_id) BETWEEN 8 AND 160),
  event_fingerprint TEXT NOT NULL CHECK(event_fingerprint ~ '^[a-f0-9]{64}$'),
  signature_verified BOOLEAN NOT NULL CHECK(signature_verified),
  received_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(shop_id,id),UNIQUE(shop_id,provider,provider_event_id)
);

DO $g11rls$
DECLARE name TEXT;
BEGIN
  FOREACH name IN ARRAY ARRAY[
    'g11_campaigns','g11_campaign_jobs','g11_campaign_delivery_events',
    'g11_campaign_suppressions','g11_campaign_webhook_receipts'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',name);
    EXECUTE format('CREATE POLICY %I ON %I FOR ALL USING ('||
      'shop_id=NULLIF(current_setting(''app.shop_id'',true),'''')::uuid) '||
      'WITH CHECK (shop_id=NULLIF(current_setting(''app.shop_id'',true),'''')::uuid)',
      name||'_shop',name);
    EXECUTE format('REVOKE ALL ON TABLE %I FROM PUBLIC,ozzyl_app',name);
    EXECUTE format('GRANT SELECT ON TABLE %I TO ozzyl_marketing_writer',name);
  END LOOP;
END $g11rls$;
GRANT SELECT ON g11_campaigns,g11_campaign_jobs,g11_campaign_delivery_events,
  g11_campaign_suppressions TO ozzyl_app;
GRANT SELECT ON memberships,shops,customers,marketing_consent_events,
  catalog_products TO ozzyl_marketing_writer;
GRANT INSERT ON g11_campaigns,g11_campaign_jobs,g11_campaign_delivery_events,
  g11_campaign_suppressions,g11_campaign_webhook_receipts TO ozzyl_marketing_writer;
GRANT UPDATE(state,activation_approved_at,provider_approved_at,kill_switch,
  reserved_minor,spent_minor) ON g11_campaigns TO ozzyl_marketing_writer;
GRANT UPDATE(status,attempts,lease_until) ON g11_campaign_jobs
  TO ozzyl_marketing_writer;

CREATE FUNCTION g11_campaign_event_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'G11_CAMPAIGN_EVIDENCE_IMMUTABLE' USING ERRCODE='23514';
END $$;
REVOKE ALL ON FUNCTION g11_campaign_event_immutable() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER g11_campaign_delivery_immutable BEFORE UPDATE OR DELETE
  ON g11_campaign_delivery_events FOR EACH ROW EXECUTE FUNCTION g11_campaign_event_immutable();
CREATE TRIGGER g11_campaign_suppression_immutable BEFORE UPDATE OR DELETE
  ON g11_campaign_suppressions FOR EACH ROW EXECUTE FUNCTION g11_campaign_event_immutable();
CREATE TRIGGER g11_campaign_webhook_immutable BEFORE UPDATE OR DELETE
  ON g11_campaign_webhook_receipts FOR EACH ROW EXECUTE FUNCTION g11_campaign_event_immutable();

CREATE FUNCTION g11_campaign_insert_owner() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM memberships
      WHERE shop_id=NEW.shop_id AND user_id=NEW.created_by AND role='OWNER'
        AND active AND invite_revoked_at IS NULL)
    OR NEW.state<>'DRAFT' OR NOT NEW.kill_switch
    OR NEW.activation_approved_at IS NOT NULL OR NEW.provider_approved_at IS NOT NULL
    OR NEW.reserved_minor<>0 OR NEW.spent_minor<>0 THEN
    RAISE EXCEPTION 'G11_CAMPAIGN_OWNER_DRAFT_ONLY' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER g11_campaign_insert_guard BEFORE INSERT ON g11_campaigns
  FOR EACH ROW EXECUTE FUNCTION g11_campaign_insert_owner();

DO $g11check$
BEGIN
  IF has_any_column_privilege('ozzyl_app','g11_campaigns','INSERT')
    OR has_any_column_privilege('ozzyl_app','g11_campaign_jobs','UPDATE')
    OR has_table_privilege('ozzyl_app','g11_campaign_delivery_events','INSERT')
    OR pg_has_role('ozzyl_app','ozzyl_marketing_writer','MEMBER')
  THEN RAISE EXCEPTION 'G11_CAMPAIGN_APP_ROLE_WRITE_DENIED' USING ERRCODE='42501';
  END IF;
END $g11check$;
