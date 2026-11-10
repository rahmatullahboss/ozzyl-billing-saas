-- 054: marketing consent events; append-only, per tenant/customer/channel/purpose.
-- A00 current-main slot reservation. Conflicting subscription feature branches
-- must be rebased to later unused forward-only migrations before integration.
-- NEVER infer grants from preexisting contacts.
CREATE TABLE marketing_consent_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL,
  customer_id UUID NOT NULL,
  channel TEXT NOT NULL CHECK(channel IN ('SMS','EMAIL')),
  purpose TEXT NOT NULL CHECK(purpose IN ('PROMOTIONAL_OFFERS','LOYALTY_OFFERS')),
  revision BIGINT NOT NULL CHECK(revision BETWEEN 1 AND 9007199254740991),
  command_id UUID NOT NULL,
  request_fingerprint TEXT NOT NULL CHECK(request_fingerprint ~ '^[a-f0-9]{64}$'),
  decision TEXT NOT NULL CHECK(decision IN ('OPT_IN','REVOKE','UNSUBSCRIBE')),
  actor_kind TEXT NOT NULL CHECK(actor_kind IN ('SHOP_OWNER','VERIFIED_CUSTOMER')),
  actor_id UUID NOT NULL,
  verification_ref TEXT CHECK(verification_ref IS NULL OR length(verification_ref) BETWEEN 12 AND 200),
  source TEXT NOT NULL CHECK(source IN ('OWNER_RECORDED_AFFIRMATION','VERIFIED_CUSTOMER_ACTION')),
  notice_version TEXT NOT NULL CHECK(length(notice_version) BETWEEN 1 AND 80),
  notice_text TEXT NOT NULL CHECK(length(notice_text) BETWEEN 20 AND 1000),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(shop_id,customer_id) REFERENCES customers(shop_id,id),
  CONSTRAINT marketing_consent_actor_source_valid CHECK (
    (actor_kind='SHOP_OWNER' AND source='OWNER_RECORDED_AFFIRMATION'
      AND verification_ref IS NULL AND decision<>'UNSUBSCRIBE')
    OR
    (actor_kind='VERIFIED_CUSTOMER' AND source='VERIFIED_CUSTOMER_ACTION'
      AND verification_ref IS NOT NULL AND actor_id=customer_id)),
  UNIQUE(shop_id,id),
  UNIQUE(shop_id,customer_id,channel,purpose,revision),
  UNIQUE(shop_id,customer_id,channel,purpose,command_id)
);
CREATE INDEX marketing_consent_scope_history
  ON marketing_consent_events(shop_id,customer_id,channel,purpose,revision);
ALTER TABLE marketing_consent_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketing_consent_events FORCE ROW LEVEL SECURITY;
CREATE POLICY marketing_consent_events_shop ON marketing_consent_events FOR ALL
  USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON marketing_consent_events FROM PUBLIC,ozzyl_app;
GRANT SELECT,INSERT ON marketing_consent_events TO ozzyl_app;

-- No caller, even one accidentally granted UPDATE, may rewrite consent history.
CREATE FUNCTION deny_marketing_consent_rewrite()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'MARKETING_CONSENT_IMMUTABLE' USING ERRCODE='23514';
END $$;
REVOKE ALL ON FUNCTION deny_marketing_consent_rewrite() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER marketing_consent_immutable
  BEFORE UPDATE OR DELETE ON marketing_consent_events
  FOR EACH ROW EXECUTE FUNCTION deny_marketing_consent_rewrite();

-- Require consecutive revisions; A00 repository locks the scoped customer before
-- computing revision, while unique keys also reject unauthorized concurrent writes.
CREATE FUNCTION assert_marketing_consent_append()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE prior BIGINT;
BEGIN
  SELECT COALESCE(MAX(revision),0) INTO prior FROM marketing_consent_events
   WHERE shop_id=NEW.shop_id AND customer_id=NEW.customer_id
     AND channel=NEW.channel AND purpose=NEW.purpose;
  IF NEW.revision<>prior+1 THEN
    RAISE EXCEPTION 'MARKETING_CONSENT_REVISION_GAP' USING ERRCODE='23514';
  END IF;
  IF NEW.actor_kind='SHOP_OWNER' AND NOT EXISTS (
    SELECT 1 FROM memberships m WHERE m.shop_id=NEW.shop_id
      AND m.user_id=NEW.actor_id AND m.role='OWNER'
      AND m.active=true AND m.invite_revoked_at IS NULL
  ) THEN
    RAISE EXCEPTION 'MARKETING_CONSENT_OWNER_NOT_ACTIVE' USING ERRCODE='23514';
  END IF;
  -- No application-provided timestamps/ids may impersonate server evidence.
  NEW.recorded_at=clock_timestamp();
  NEW.id=gen_random_uuid();
  RETURN NEW;
END $$;
CREATE TRIGGER marketing_consent_append_guard
  BEFORE INSERT ON marketing_consent_events
  FOR EACH ROW EXECUTE FUNCTION assert_marketing_consent_append();
