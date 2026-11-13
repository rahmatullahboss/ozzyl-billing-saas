-- Agent 09-M M4 additive candidate, to be concatenated AFTER M3 candidate.
-- A00 must assign ONE unique forward-only migration number and checksum.
-- Neither file is registered in MIGRATION_FILES; no live DDL.
CREATE TABLE g11_marketing_provider_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id),
  channel TEXT NOT NULL CHECK(channel IN ('SMS','WHATSAPP')),
  provider TEXT NOT NULL CHECK(provider IN ('APPROVED_SMS','WHATSAPP_BUSINESS')),
  provider_account_id TEXT NOT NULL CHECK(length(provider_account_id) BETWEEN 6 AND 160),
  template_name TEXT NOT NULL CHECK(length(template_name) BETWEEN 3 AND 100),
  template_language TEXT NOT NULL CHECK(template_language IN ('bn','en_US')),
  unit_cost_minor BIGINT NOT NULL CHECK(unit_cost_minor BETWEEN 1 AND 9007199254740991),
  approved_at TIMESTAMPTZ,
  active BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  CHECK ((channel='WHATSAPP' AND provider='WHATSAPP_BUSINESS') OR
         (channel='SMS' AND provider='APPROVED_SMS')),
  CHECK(NOT active OR approved_at IS NOT NULL),
  UNIQUE(shop_id,id),UNIQUE(shop_id,channel,provider_account_id),
  UNIQUE(provider,provider_account_id)
);
-- Must be provisioned by an independent A00/platform credential. Merchant
-- OWNER cannot mark a provider approved by changing a request body.
CREATE TABLE g11_marketing_verified_channel_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL,
  customer_id UUID NOT NULL,
  channel TEXT NOT NULL CHECK(channel IN ('SMS','WHATSAPP')),
  provider_account_id TEXT NOT NULL,
  provider_event_id TEXT NOT NULL CHECK(length(provider_event_id) BETWEEN 8 AND 160),
  contact_hmac TEXT NOT NULL CHECK(contact_hmac ~ '^[a-f0-9]{64}$'),
  action TEXT NOT NULL CHECK(action IN ('OPT_IN_PROMO','OPT_IN_LOYALTY','STOP')),
  signature_digest TEXT NOT NULL CHECK(signature_digest ~ '^[a-f0-9]{64}$'),
  received_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(shop_id,customer_id) REFERENCES customers(shop_id,id),
  FOREIGN KEY(shop_id,channel,provider_account_id)
    REFERENCES g11_marketing_provider_accounts(shop_id,channel,provider_account_id),
  UNIQUE(shop_id,id),UNIQUE(shop_id,channel,provider_account_id,provider_event_id)
);
CREATE INDEX g11_verified_contact_lookup ON g11_marketing_verified_channel_events
  (shop_id,customer_id,channel,received_at DESC);
-- Queue leases and retry schedule. A provider acceptance is NOT a delivery.
ALTER TABLE g11_campaign_jobs
  DROP CONSTRAINT g11_campaign_jobs_status_check;
ALTER TABLE g11_campaign_jobs
  ADD CONSTRAINT g11_campaign_jobs_status_check CHECK(status IN
    ('QUEUED','LEASED','AWAITING_RECEIPT','DONE','FAILED','SUPPRESSED','UNKNOWN_ACCEPTANCE'));
ALTER TABLE g11_campaign_jobs
  ADD COLUMN next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  ADD COLUMN lease_token UUID,
  ADD COLUMN provider_message_id TEXT,
  ADD COLUMN last_error_code TEXT,
  ADD COLUMN completed_at TIMESTAMPTZ,
  ADD COLUMN provider_account_id TEXT,
  ADD COLUMN contact_hmac TEXT CHECK(contact_hmac IS NULL OR contact_hmac ~ '^[a-f0-9]{64}$');
CREATE UNIQUE INDEX g11_campaign_provider_message_uniq
  ON g11_campaign_jobs(shop_id,provider_message_id) WHERE provider_message_id IS NOT NULL;
CREATE INDEX g11_campaign_due_jobs ON g11_campaign_jobs
  (shop_id,status,next_attempt_at,lease_until) WHERE status IN ('QUEUED','LEASED');
ALTER TABLE g11_campaign_delivery_events
  ADD COLUMN verified_cost_minor BIGINT CHECK(verified_cost_minor BETWEEN 0 AND 9007199254740991);
-- Existing cost_minor is a conservative charge estimate, NEVER actual provider cost.
-- Real delivery analytics uses verified_cost_minor only when independently billed.
ALTER TABLE g11_campaign_webhook_receipts
  ADD COLUMN provider_message_id TEXT,
  ADD COLUMN provider_account_id TEXT,
  ADD COLUMN received_status TEXT,
  ADD COLUMN job_id UUID,
  ADD FOREIGN KEY(shop_id,job_id) REFERENCES g11_campaign_jobs(shop_id,id);
DO $rls$
DECLARE name TEXT;
BEGIN
  FOREACH name IN ARRAY ARRAY[
    'g11_marketing_provider_accounts','g11_marketing_verified_channel_events'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',name);
    EXECUTE format('CREATE POLICY %I ON %I FOR ALL USING ('||
      'shop_id=NULLIF(current_setting(''app.shop_id'',true),'''')::uuid) '||
      'WITH CHECK(shop_id=NULLIF(current_setting(''app.shop_id'',true),'''')::uuid)',
      name||'_shop',name);
    EXECUTE format('REVOKE ALL ON %I FROM PUBLIC,ozzyl_app',name);
    EXECUTE format('GRANT SELECT ON %I TO ozzyl_marketing_writer',name);
  END LOOP;
END $rls$;
GRANT SELECT ON g11_marketing_provider_accounts,g11_marketing_verified_channel_events
  TO ozzyl_app;
GRANT INSERT ON g11_marketing_verified_channel_events TO ozzyl_marketing_writer;
-- Deliberately NO INSERT/UPDATE on provider accounts for application/marketing
-- writer. Only independently verified platform configuration can activate one.
-- RI03 authoritative source is read-only to the independent marketing writer.
GRANT SELECT ON invoices,invoice_order_returns,invoice_order_partial_returns,
  refund_records TO ozzyl_marketing_writer;
GRANT INSERT ON marketing_consent_events TO ozzyl_marketing_writer;
GRANT UPDATE(next_attempt_at,lease_token,provider_message_id,last_error_code,
  completed_at,provider_account_id,contact_hmac)
  ON g11_campaign_jobs TO ozzyl_marketing_writer;
GRANT UPDATE(verified_cost_minor) ON g11_campaign_delivery_events TO ozzyl_marketing_writer;
-- Event evidence (including provider actual charges) is immutable. Disallow
-- UPDATE despite column GRANT for additional safety.
REVOKE UPDATE(verified_cost_minor) ON g11_campaign_delivery_events
  FROM ozzyl_marketing_writer;
CREATE TRIGGER g11_verified_channel_immutable BEFORE UPDATE OR DELETE
  ON g11_marketing_verified_channel_events
  FOR EACH ROW EXECUTE FUNCTION g11_campaign_event_immutable();
CREATE FUNCTION g11_marketing_provider_account_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' THEN
    RAISE EXCEPTION 'G11_PROVIDER_ACCOUNT_DELETE_DENIED' USING ERRCODE='23514';
  END IF;
  IF ROW(OLD.shop_id,OLD.channel,OLD.provider,OLD.provider_account_id,OLD.created_at)
     IS DISTINCT FROM
     ROW(NEW.shop_id,NEW.channel,NEW.provider,NEW.provider_account_id,NEW.created_at)
  THEN RAISE EXCEPTION 'G11_PROVIDER_ACCOUNT_IDENTITY_IMMUTABLE' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER g11_provider_account_guard BEFORE UPDATE OR DELETE
  ON g11_marketing_provider_accounts
  FOR EACH ROW EXECUTE FUNCTION g11_marketing_provider_account_guard();
DO $priv$
BEGIN
  IF has_table_privilege('ozzyl_app','g11_marketing_provider_accounts','INSERT')
    OR has_table_privilege('ozzyl_marketing_writer','g11_marketing_provider_accounts','INSERT')
    OR NOT has_table_privilege('ozzyl_marketing_writer','marketing_consent_events','INSERT')
    OR pg_has_role('ozzyl_app','ozzyl_marketing_writer','MEMBER') THEN
    RAISE EXCEPTION 'G11_M4_PRIVILEGE_BOUNDARY_INVALID' USING ERRCODE='42501';
  END IF;
END $priv$;


-- Preserve historical 059 append trigger; replace only its forward-safe guard.
-- The restricted marketing writer may append VERIFIED_CUSTOMER only if
-- matching immutable, shop/customer/channel/event proof was already recorded.
-- Ordinary ozzyl_app, owner consent writer, or a supplied phone is not proof.
GRANT EXECUTE ON FUNCTION
  public.marketing_consent_lock_authority(uuid,uuid,uuid)
  TO ozzyl_marketing_writer;
CREATE OR REPLACE FUNCTION public.assert_marketing_consent_append()
RETURNS trigger LANGUAGE plpgsql AS $g11_verified_guard$
DECLARE
  previous_revision bigint;
  active_customer boolean;
BEGIN
  IF NEW.actor_kind='VERIFIED_CUSTOMER' THEN
    IF NOT pg_has_role(session_user,'ozzyl_marketing_writer','USAGE')
      OR NEW.actor_id<>NEW.customer_id
      OR NEW.source<>'VERIFIED_CUSTOMER_ACTION'
      OR NEW.verification_ref IS NULL
      OR NOT EXISTS (
        SELECT 1 FROM public.g11_marketing_verified_channel_events e
        WHERE e.shop_id=NEW.shop_id AND e.customer_id=NEW.customer_id
          AND e.channel=NEW.channel
          AND NEW.verification_ref=('G11:'||e.channel||':'||e.provider_event_id)
          AND (
            (e.action='STOP' AND NEW.decision='UNSUBSCRIBE')
            OR (e.action='OPT_IN_PROMO' AND NEW.decision='OPT_IN'
                AND NEW.purpose='PROMOTIONAL_OFFERS')
            OR (e.action='OPT_IN_LOYALTY' AND NEW.decision='OPT_IN'
                AND NEW.purpose='LOYALTY_OFFERS')
          )
      )
    THEN
      RAISE EXCEPTION 'G11_UNVERIFIED_CONSENT_SOURCE_DENIED' USING ERRCODE='42501';
    END IF;
    active_customer:=public.marketing_consent_lock_authority(
      NEW.shop_id,NEW.customer_id,NULL);
  ELSE
    active_customer:=public.marketing_consent_lock_authority(
      NEW.shop_id,NEW.customer_id,NEW.actor_id);
  END IF;
  IF NEW.decision='OPT_IN' AND active_customer IS NOT TRUE THEN
    RAISE EXCEPTION 'G11_ARCHIVED_CUSTOMER_CONSENT_DENIED' USING ERRCODE='23514';
  END IF;
  SELECT COALESCE(MAX(revision),0) INTO previous_revision
    FROM public.marketing_consent_events
    WHERE shop_id=NEW.shop_id AND customer_id=NEW.customer_id
      AND channel=NEW.channel AND purpose=NEW.purpose;
  IF NEW.revision<>previous_revision+1 THEN
    RAISE EXCEPTION 'MARKETING_CONSENT_REVISION_GAP' USING ERRCODE='23514';
  END IF;
  NEW.recorded_at=clock_timestamp();
  NEW.id=gen_random_uuid();
  RETURN NEW;
END $g11_verified_guard$;
