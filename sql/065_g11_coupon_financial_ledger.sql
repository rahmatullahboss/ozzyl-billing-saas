-- G11 065 CANDIDATE ONLY: not registered in the canonical manifest.
-- An independent, trusted coupon-capable checkout LOGIN will later inherit
-- ozzyl_app + ozzyl_coupon_writer in ONE PostgreSQL transaction. Generic
-- ozzyl_app SQL may never mint or change coupon financial evidence.
-- No existing invoice, payment, stock, discount, refund or tax row is altered.
DO $coupon_role$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ozzyl_coupon_writer') THEN
    CREATE ROLE ozzyl_coupon_writer NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB
      NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  END IF;
END $coupon_role$;

CREATE TABLE g11_coupon_offers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id),
  code TEXT NOT NULL CHECK(code ~ '^[A-Z0-9][A-Z0-9_-]{3,31}$'),
  created_by UUID NOT NULL REFERENCES users(id),
  active BOOLEAN NOT NULL DEFAULT FALSE,
  ever_activated BOOLEAN NOT NULL DEFAULT FALSE,
  CONSTRAINT g11_coupon_active_evidence CHECK(NOT active OR ever_activated),
  discount_mode TEXT NOT NULL CHECK(discount_mode IN ('FIXED_MINOR','PERCENT_BPS')),
  discount_value BIGINT NOT NULL CHECK(discount_value>0 AND discount_value<=9007199254740991),
  minimum_subtotal_minor BIGINT NOT NULL DEFAULT 0
    CHECK(minimum_subtotal_minor BETWEEN 0 AND 9007199254740991),
  maximum_discount_minor BIGINT
    CHECK(maximum_discount_minor IS NULL OR maximum_discount_minor BETWEEN 1 AND 9007199254740991),
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  campaign_use_limit BIGINT NOT NULL CHECK(campaign_use_limit BETWEEN 1 AND 1000000000),
  customer_use_limit BIGINT NOT NULL CHECK(customer_use_limit BETWEEN 1 AND 1000000000),
  stacking_policy TEXT NOT NULL DEFAULT 'EXCLUSIVE' CHECK(stacking_policy='EXCLUSIVE'),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT g11_coupon_time_valid CHECK(starts_at<ends_at),
  CONSTRAINT g11_coupon_percentage_valid CHECK(discount_mode<>'PERCENT_BPS' OR discount_value<=10000),
  UNIQUE(shop_id,id), UNIQUE(shop_id,code)
);
CREATE INDEX g11_coupon_offer_ending ON g11_coupon_offers(shop_id,ends_at) WHERE active;

CREATE TABLE g11_coupon_redemptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL,
  offer_id UUID NOT NULL,
  customer_id UUID NOT NULL,
  invoice_id UUID NOT NULL,
  actor_user_id UUID NOT NULL REFERENCES users(id),
  idem_key TEXT NOT NULL CHECK(idem_key ~ '^[A-Za-z0-9_-]{16,100}$'),
  request_fingerprint TEXT NOT NULL CHECK(request_fingerprint ~ '^[a-f0-9]{64}
  discount_minor BIGINT NOT NULL CHECK(discount_minor BETWEEN 1 AND 9007199254740991),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(shop_id,offer_id) REFERENCES g11_coupon_offers(shop_id,id),
  FOREIGN KEY(shop_id,customer_id) REFERENCES customers(shop_id,id),
  FOREIGN KEY(shop_id,invoice_id) REFERENCES invoices(shop_id,id),
  UNIQUE(shop_id,id), UNIQUE(shop_id,invoice_id),
  UNIQUE(shop_id,offer_id,idem_key)
);
CREATE INDEX g11_coupon_redemption_usage
  ON g11_coupon_redemptions(shop_id,offer_id,customer_id,id);

CREATE TABLE g11_coupon_reversals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL,
  redemption_id UUID NOT NULL,
  invoice_id UUID NOT NULL,
  reversal_event_id UUID NOT NULL,
  reversal_type TEXT NOT NULL CHECK(reversal_type IN ('VOID','FULL_RETURN','PARTIAL_RETURN')),
  credited_minor BIGINT NOT NULL CHECK(credited_minor BETWEEN 1 AND 9007199254740991),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(shop_id,redemption_id) REFERENCES g11_coupon_redemptions(shop_id,id),
  FOREIGN KEY(shop_id,invoice_id) REFERENCES invoices(shop_id,id),
  UNIQUE(shop_id,id), UNIQUE(shop_id,reversal_type,reversal_event_id)
);
CREATE INDEX g11_coupon_reversal_redemption
  ON g11_coupon_reversals(shop_id,redemption_id,id);

DO $coupon_rls$
DECLARE tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['g11_coupon_offers','g11_coupon_redemptions','g11_coupon_reversals'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tbl);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR ALL USING (shop_id=NULLIF(current_setting(''app.shop_id'',true),'''')::uuid) WITH CHECK (shop_id=NULLIF(current_setting(''app.shop_id'',true),'''')::uuid)',
      tbl||'_shop',tbl);
    EXECUTE format('REVOKE ALL ON TABLE %I FROM PUBLIC,ozzyl_app',tbl);
    EXECUTE format('GRANT SELECT,INSERT ON TABLE %I TO ozzyl_coupon_writer',tbl);
  END LOOP;
END $coupon_rls$;
-- Generic POS needs shop-scoped *read-only* proof that a posted invoice
-- used a coupon, so later void/refund operations can choose the dedicated
-- coupon-capable PG connection. This is FORCE-RLS protected and never allows
-- direct app-role redemption or reversal writes.
GRANT SELECT ON g11_coupon_redemptions,g11_coupon_reversals TO ozzyl_app;

-- PostgreSQL SELECT FOR UPDATE needs UPDATE on at least one column.
-- Only the independent NOLOGIN writer group receives this capability.
GRANT UPDATE(active) ON g11_coupon_offers TO ozzyl_coupon_writer;

CREATE FUNCTION g11_coupon_immutable() RETURNS trigger
LANGUAGE plpgsql AS $immutable$
BEGIN
  RAISE EXCEPTION 'G11_COUPON_EVIDENCE_IMMUTABLE' USING ERRCODE='23514';
END $immutable$;
REVOKE ALL ON FUNCTION g11_coupon_immutable() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER g11_coupon_redemption_immutable
  BEFORE UPDATE OR DELETE ON g11_coupon_redemptions
  FOR EACH ROW EXECUTE FUNCTION g11_coupon_immutable();
CREATE TRIGGER g11_coupon_reversal_immutable
  BEFORE UPDATE OR DELETE ON g11_coupon_reversals
  FOR EACH ROW EXECUTE FUNCTION g11_coupon_immutable();
-- Offer parameters are immutable after issuance: only 'active' may be
-- turned OFF by an authenticated server writer. Re-enable is forbidden.
CREATE FUNCTION g11_coupon_offer_update_guard() RETURNS trigger
LANGUAGE plpgsql AS $offer_guard$
BEGIN
  IF TG_OP='DELETE' THEN
    RAISE EXCEPTION 'G11_COUPON_OFFER_IMMUTABLE' USING ERRCODE='23514';
  END IF;
  IF ROW(OLD.shop_id,OLD.id,OLD.code,OLD.created_by,OLD.discount_mode,
         OLD.discount_value,OLD.minimum_subtotal_minor,OLD.maximum_discount_minor,
         OLD.starts_at,OLD.ends_at,OLD.campaign_use_limit,OLD.customer_use_limit,
         OLD.stacking_policy,OLD.recorded_at) IS DISTINCT FROM
     ROW(NEW.shop_id,NEW.id,NEW.code,NEW.created_by,NEW.discount_mode,
         NEW.discount_value,NEW.minimum_subtotal_minor,NEW.maximum_discount_minor,
         NEW.starts_at,NEW.ends_at,NEW.campaign_use_limit,NEW.customer_use_limit,
         NEW.stacking_policy,NEW.recorded_at) THEN
    RAISE EXCEPTION 'G11_COUPON_OFFER_IMMUTABLE' USING ERRCODE='23514';
  END IF;
  IF NOT OLD.active AND NEW.active THEN
    -- Only one DRAFT -> ACTIVE transition. Once CLOSED, reopening needs a
    -- separately authorized replacement offer with a new code/evidence.
    IF OLD.ever_activated OR NOT EXISTS(
       SELECT 1 FROM memberships WHERE shop_id=OLD.shop_id
         AND user_id=OLD.created_by AND role='OWNER' AND active
         AND invite_revoked_at IS NULL) OR NOT EXISTS(
       SELECT 1 FROM shops WHERE id=OLD.shop_id
         AND subscription_disabled_at IS NULL
         AND (subscription_mode='ONGOING' OR active_until>transaction_timestamp()))
    THEN
      RAISE EXCEPTION 'G11_COUPON_REACTIVATION_DENIED' USING ERRCODE='23514';
    END IF;
    NEW.ever_activated=TRUE;
  ELSE
    NEW.ever_activated=OLD.ever_activated;
  END IF;
  RETURN NEW;
END $offer_guard$;
REVOKE ALL ON FUNCTION g11_coupon_offer_update_guard() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER g11_coupon_offer_guard
  BEFORE UPDATE OR DELETE ON g11_coupon_offers
  FOR EACH ROW EXECUTE FUNCTION g11_coupon_offer_update_guard();

CREATE FUNCTION g11_coupon_assert_owner() RETURNS trigger
LANGUAGE plpgsql AS $owner_guard$
BEGIN
  IF NEW.active OR NEW.ever_activated THEN
    RAISE EXCEPTION 'G11_COUPON_DRAFT_FIRST' USING ERRCODE='23514';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM memberships WHERE shop_id=NEW.shop_id
       AND user_id=NEW.created_by AND role='OWNER' AND active
       AND invite_revoked_at IS NULL)
     OR NOT EXISTS(SELECT 1 FROM shops WHERE id=NEW.shop_id
       AND subscription_disabled_at IS NULL AND
       (subscription_mode='ONGOING' OR active_until>transaction_timestamp())) THEN
    RAISE EXCEPTION 'G11_COUPON_OWNER_NOT_ACTIVE' USING ERRCODE='23514';
  END IF;
  NEW.id=gen_random_uuid();
  NEW.recorded_at=clock_timestamp();
  RETURN NEW;
END $owner_guard$;
REVOKE ALL ON FUNCTION g11_coupon_assert_owner() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER g11_coupon_offer_owner_guard
  BEFORE INSERT ON g11_coupon_offers
  FOR EACH ROW EXECUTE FUNCTION g11_coupon_assert_owner();

CREATE FUNCTION g11_coupon_assert_redemption() RETURNS trigger
LANGUAGE plpgsql AS $redeem_guard$
DECLARE off g11_coupon_offers%ROWTYPE;
        invoice_row RECORD;
        campaign_uses BIGINT;
        customer_uses BIGINT;
BEGIN
  -- Every active/redemption/reversal writer serializes on ONE offer row.
  SELECT * INTO off FROM g11_coupon_offers
   WHERE shop_id=NEW.shop_id AND id=NEW.offer_id FOR UPDATE;
  IF off.id IS NULL OR NOT off.active OR transaction_timestamp()<off.starts_at
     OR transaction_timestamp()>=off.ends_at THEN
    RAISE EXCEPTION 'G11_COUPON_NOT_AVAILABLE' USING ERRCODE='23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM customers WHERE shop_id=NEW.shop_id
       AND id=NEW.customer_id AND active=TRUE)
     OR NOT EXISTS (SELECT 1 FROM memberships WHERE shop_id=NEW.shop_id
       AND user_id=NEW.actor_user_id AND active=TRUE AND invite_revoked_at IS NULL
       AND role IN ('OWNER','CASHIER')) THEN
    RAISE EXCEPTION 'G11_COUPON_ACTOR_OR_CUSTOMER_INVALID' USING ERRCODE='23514';
  END IF;
  SELECT id,customer_id,discount_minor,discount_mode,status,tracked_order
   INTO invoice_row FROM invoices WHERE shop_id=NEW.shop_id AND id=NEW.invoice_id;
  IF invoice_row.id IS NULL OR invoice_row.customer_id IS DISTINCT FROM NEW.customer_id
       OR invoice_row.discount_minor<>NEW.discount_minor OR
       invoice_row.discount_mode<>'FIXED' OR invoice_row.status<>'POSTED' THEN
    RAISE EXCEPTION 'G11_COUPON_INVOICE_MISMATCH' USING ERRCODE='23514';
  END IF;
  -- No independent coupon claim outside an actual committed-in-this-TX
  -- invoice discount snapshot. Cancelled claims free a use only after
  -- a verified complete refund/void compensation is recorded.
  SELECT count(*)::bigint INTO campaign_uses FROM g11_coupon_redemptions r
   WHERE r.shop_id=NEW.shop_id AND r.offer_id=NEW.offer_id
     AND (SELECT COALESCE(sum(v.credited_minor),0) FROM g11_coupon_reversals v
          WHERE v.shop_id=r.shop_id AND v.redemption_id=r.id)<r.discount_minor;
  SELECT count(*)::bigint INTO customer_uses FROM g11_coupon_redemptions r
   WHERE r.shop_id=NEW.shop_id AND r.offer_id=NEW.offer_id
     AND r.customer_id=NEW.customer_id
     AND (SELECT COALESCE(sum(v.credited_minor),0) FROM g11_coupon_reversals v
          WHERE v.shop_id=r.shop_id AND v.redemption_id=r.id)<r.discount_minor;
  IF campaign_uses>=off.campaign_use_limit OR customer_uses>=off.customer_use_limit THEN
    RAISE EXCEPTION 'G11_COUPON_USE_LIMIT' USING ERRCODE='23514';
  END IF;
  -- Exact used coupon code from the locked Offer, never client input.
  NEW.code_snapshot=off.code;
  NEW.id=gen_random_uuid();
  NEW.recorded_at=clock_timestamp();
  RETURN NEW;
END $redeem_guard$;
REVOKE ALL ON FUNCTION g11_coupon_assert_redemption() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER g11_coupon_redemption_guard
  BEFORE INSERT ON g11_coupon_redemptions
  FOR EACH ROW EXECUTE FUNCTION g11_coupon_assert_redemption();

CREATE FUNCTION g11_coupon_assert_reversal() RETURNS trigger
LANGUAGE plpgsql AS $reverse_guard$
DECLARE redemption RECORD;
        inv_status TEXT;
        invoice_net BIGINT;
        partial_recorded TIMESTAMPTZ;
        cumulative_return BIGINT;
        expected_partial_credit BIGINT;
        used BIGINT;
BEGIN
  -- Consistent lock order: offer first, then redemption history.
  SELECT r.offer_id,r.invoice_id,r.discount_minor
    INTO redemption FROM g11_coupon_redemptions r
    WHERE r.shop_id=NEW.shop_id AND r.id=NEW.redemption_id;
  IF redemption.offer_id IS NULL OR redemption.invoice_id<>NEW.invoice_id THEN
    RAISE EXCEPTION 'G11_COUPON_REVERSAL_SCOPE' USING ERRCODE='23514';
  END IF;
  PERFORM 1 FROM g11_coupon_offers WHERE shop_id=NEW.shop_id
       AND id=redemption.offer_id FOR UPDATE;
  SELECT status,total_minor INTO inv_status,invoice_net FROM invoices
    WHERE shop_id=NEW.shop_id AND id=NEW.invoice_id;
  IF NEW.reversal_type='VOID' THEN
    IF inv_status<>'VOIDED' OR NOT EXISTS(SELECT 1 FROM audit_events
          WHERE shop_id=NEW.shop_id AND id=NEW.reversal_event_id
            AND target_id=NEW.invoice_id AND action='BILL_VOIDED') THEN
      RAISE EXCEPTION 'G11_COUPON_VOID_EVIDENCE_MISSING' USING ERRCODE='23514';
    END IF;
  ELSIF NEW.reversal_type='FULL_RETURN' THEN
    IF inv_status<>'REFUNDED' OR NOT EXISTS(SELECT 1 FROM refund_records
          WHERE shop_id=NEW.shop_id AND id=NEW.reversal_event_id
            AND invoice_id=NEW.invoice_id) THEN
      RAISE EXCEPTION 'G11_COUPON_REFUND_EVIDENCE_MISSING' USING ERRCODE='23514';
    END IF;
  ELSE
    SELECT recorded_at INTO partial_recorded FROM invoice_order_partial_returns
      WHERE shop_id=NEW.shop_id AND id=NEW.reversal_event_id
        AND invoice_id=NEW.invoice_id;
    IF partial_recorded IS NULL THEN
      RAISE EXCEPTION 'G11_COUPON_PARTIAL_EVIDENCE_MISSING' USING ERRCODE='23514';
    END IF;
  END IF;
  SELECT COALESCE(sum(credited_minor),0) INTO used FROM g11_coupon_reversals
    WHERE shop_id=NEW.shop_id AND redemption_id=NEW.redemption_id;
  IF NEW.reversal_type='PARTIAL_RETURN' THEN
    SELECT COALESCE(SUM(credit_minor),0) INTO cumulative_return
      FROM invoice_order_partial_returns
      WHERE shop_id=NEW.shop_id AND invoice_id=NEW.invoice_id
        AND (recorded_at,id)<=(partial_recorded,NEW.reversal_event_id);
    IF invoice_net<=0 OR cumulative_return>invoice_net THEN
      RAISE EXCEPTION 'G11_COUPON_PARTIAL_TOTAL_INVALID' USING ERRCODE='23514';
    END IF;
    -- Canonical order-return credit is the NET original invoice amount.
    -- Integer-floor cumulative telescoping prevents rounding arbitrage.
    expected_partial_credit=FLOOR(
      redemption.discount_minor::numeric*cumulative_return::numeric/
      invoice_net::numeric)::bigint-used;
    IF expected_partial_credit<=0 OR NEW.credited_minor<>expected_partial_credit THEN
      RAISE EXCEPTION 'G11_COUPON_PARTIAL_DISCOUNT_MISMATCH' USING ERRCODE='23514';
    END IF;
  END IF;
  IF used+NEW.credited_minor>redemption.discount_minor THEN
    RAISE EXCEPTION 'G11_COUPON_REVERSAL_OVER_CREDIT' USING ERRCODE='23514';
  END IF;
  IF NEW.reversal_type IN ('VOID','FULL_RETURN') AND
       used+NEW.credited_minor<>redemption.discount_minor THEN
    RAISE EXCEPTION 'G11_COUPON_FULL_REVERSAL_INCOMPLETE' USING ERRCODE='23514';
  END IF;
  IF used+NEW.credited_minor=redemption.discount_minor AND
       inv_status NOT IN ('VOIDED','REFUNDED') THEN
    RAISE EXCEPTION 'G11_COUPON_PREMATURE_USAGE_RESTORE' USING ERRCODE='23514';
  END IF;
  NEW.id=gen_random_uuid();
  NEW.recorded_at=clock_timestamp();
  RETURN NEW;
END $reverse_guard$;
REVOKE ALL ON FUNCTION g11_coupon_assert_reversal() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER g11_coupon_reversal_guard
  BEFORE INSERT ON g11_coupon_reversals
  FOR EACH ROW EXECUTE FUNCTION g11_coupon_assert_reversal();

-- Last-line fail-closed guard: if an operator accidentally disables the
-- runtime coupon ledger feature flag after coupon sales have happened,
-- a generic POS refund/void cannot commit a closed coupon invoice without
-- its already-recorded, exact immutable coupon reversal evidence.
-- DEFERRABLE permits the canonical refund/void to update invoice status,
-- then insert coupon compensation in the SAME financial transaction.
CREATE FUNCTION g11_coupon_closed_invoice_guard() RETURNS trigger
LANGUAGE plpgsql AS $coupon_invoice_closed$
DECLARE original_discount BIGINT;
        credited_total BIGINT;
BEGIN
  IF NEW.status NOT IN ('VOIDED','REFUNDED') OR
     NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;
  SELECT discount_minor INTO original_discount
    FROM g11_coupon_redemptions
    WHERE shop_id=NEW.shop_id AND invoice_id=NEW.id;
  IF original_discount IS NULL THEN RETURN NEW; END IF;
  SELECT COALESCE(SUM(v.credited_minor),0) INTO credited_total
    FROM g11_coupon_redemptions r JOIN g11_coupon_reversals v
      ON v.shop_id=r.shop_id AND v.redemption_id=r.id
    WHERE r.shop_id=NEW.shop_id AND r.invoice_id=NEW.id;
  IF credited_total<>original_discount THEN
    RAISE EXCEPTION 'G11_COUPON_CLOSED_WITHOUT_FULL_REVERSAL'
      USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $coupon_invoice_closed$;
REVOKE ALL ON FUNCTION g11_coupon_closed_invoice_guard() FROM PUBLIC,ozzyl_app;
CREATE CONSTRAINT TRIGGER g11_coupon_closed_invoice_requires_compensation
  AFTER UPDATE OF status ON invoices
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status AND
    NEW.status IN ('VOIDED','REFUNDED'))
  EXECUTE FUNCTION g11_coupon_closed_invoice_guard();

-- A coupon-backed tracked order may remain POSTED during a PARTIAL_ITEMS
-- return. Closing-invoice protection alone cannot catch a partial credit
-- without coupon compensation. Enforce the exact cumulative allocation for
-- EVERY partial event at COMMIT; zero-poisha coupon slices need no receipt.
-- This stays dormant for all ordinary orders with no coupon redemption.
CREATE FUNCTION g11_coupon_partial_event_guard() RETURNS trigger
LANGUAGE plpgsql AS $coupon_partial_guard$
DECLARE original_coupon BIGINT;
        original_net BIGINT;
        returned_so_far BIGINT;
        credited_so_far BIGINT;
        expected_coupon BIGINT;
BEGIN
  SELECT r.discount_minor,i.total_minor
    INTO original_coupon,original_net
    FROM g11_coupon_redemptions r
    JOIN invoices i ON i.shop_id=r.shop_id AND i.id=r.invoice_id
    WHERE r.shop_id=NEW.shop_id AND r.invoice_id=NEW.invoice_id;
  IF original_coupon IS NULL THEN RETURN NEW; END IF;
  IF original_net<=0 THEN
    RAISE EXCEPTION 'G11_COUPON_PARTIAL_INVOICE_INVALID' USING ERRCODE='23514';
  END IF;
  SELECT COALESCE(SUM(p.credit_minor),0) INTO returned_so_far
    FROM invoice_order_partial_returns p
    WHERE p.shop_id=NEW.shop_id AND p.invoice_id=NEW.invoice_id
      AND (p.recorded_at,p.id)<=(NEW.recorded_at,NEW.id);
  IF returned_so_far<0 OR returned_so_far>original_net THEN
    RAISE EXCEPTION 'G11_COUPON_PARTIAL_CREDIT_OVERFLOW' USING ERRCODE='23514';
  END IF;
  expected_coupon=FLOOR(
    original_coupon::numeric*returned_so_far::numeric/original_net::numeric
  )::bigint;
  SELECT COALESCE(SUM(v.credited_minor),0) INTO credited_so_far
    FROM g11_coupon_redemptions r
    JOIN g11_coupon_reversals v ON v.shop_id=r.shop_id
      AND v.redemption_id=r.id AND v.reversal_type='PARTIAL_RETURN'
    JOIN invoice_order_partial_returns p ON p.shop_id=v.shop_id
      AND p.id=v.reversal_event_id
    WHERE r.shop_id=NEW.shop_id AND r.invoice_id=NEW.invoice_id
      AND (p.recorded_at,p.id)<=(NEW.recorded_at,NEW.id);
  IF credited_so_far<>expected_coupon THEN
    RAISE EXCEPTION 'G11_COUPON_PARTIAL_WITHOUT_EXACT_REVERSAL'
      USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $coupon_partial_guard$;
REVOKE ALL ON FUNCTION g11_coupon_partial_event_guard() FROM PUBLIC,ozzyl_app;
CREATE CONSTRAINT TRIGGER g11_coupon_partial_event_requires_compensation
  AFTER INSERT ON invoice_order_partial_returns
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION g11_coupon_partial_event_guard();

-- App-role forged inserts must stay DENIED even if the app can read bills.
-- No runtime LOGIN/secrets are created here; no feature is automatically ON.
DO $coupon_acl$
BEGIN
  IF pg_has_role('ozzyl_app','ozzyl_coupon_writer','MEMBER')
    OR has_any_column_privilege('ozzyl_app','g11_coupon_offers','INSERT')
    OR has_any_column_privilege('ozzyl_app','g11_coupon_redemptions','INSERT')
    OR has_any_column_privilege('ozzyl_app','g11_coupon_reversals','INSERT') THEN
    RAISE EXCEPTION 'G11_COUPON_GENERIC_SQL_FORGERY_BOUNDARY' USING ERRCODE='42501';
  END IF;
END $coupon_acl$;
),
  code_snapshot TEXT NOT NULL CHECK(code_snapshot ~ '^[A-Z0-9][A-Z0-9_-]{3,31}
  discount_minor BIGINT NOT NULL CHECK(discount_minor BETWEEN 1 AND 9007199254740991),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(shop_id,offer_id) REFERENCES g11_coupon_offers(shop_id,id),
  FOREIGN KEY(shop_id,customer_id) REFERENCES customers(shop_id,id),
  FOREIGN KEY(shop_id,invoice_id) REFERENCES invoices(shop_id,id),
  UNIQUE(shop_id,id), UNIQUE(shop_id,invoice_id),
  UNIQUE(shop_id,offer_id,idem_key)
);
CREATE INDEX g11_coupon_redemption_usage
  ON g11_coupon_redemptions(shop_id,offer_id,customer_id,id);

CREATE TABLE g11_coupon_reversals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL,
  redemption_id UUID NOT NULL,
  invoice_id UUID NOT NULL,
  reversal_event_id UUID NOT NULL,
  reversal_type TEXT NOT NULL CHECK(reversal_type IN ('VOID','FULL_RETURN','PARTIAL_RETURN')),
  credited_minor BIGINT NOT NULL CHECK(credited_minor BETWEEN 1 AND 9007199254740991),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(shop_id,redemption_id) REFERENCES g11_coupon_redemptions(shop_id,id),
  FOREIGN KEY(shop_id,invoice_id) REFERENCES invoices(shop_id,id),
  UNIQUE(shop_id,id), UNIQUE(shop_id,reversal_type,reversal_event_id)
);
CREATE INDEX g11_coupon_reversal_redemption
  ON g11_coupon_reversals(shop_id,redemption_id,id);

DO $coupon_rls$
DECLARE tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['g11_coupon_offers','g11_coupon_redemptions','g11_coupon_reversals'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tbl);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR ALL USING (shop_id=NULLIF(current_setting(''app.shop_id'',true),'''')::uuid) WITH CHECK (shop_id=NULLIF(current_setting(''app.shop_id'',true),'''')::uuid)',
      tbl||'_shop',tbl);
    EXECUTE format('REVOKE ALL ON TABLE %I FROM PUBLIC,ozzyl_app',tbl);
    EXECUTE format('GRANT SELECT,INSERT ON TABLE %I TO ozzyl_coupon_writer',tbl);
  END LOOP;
END $coupon_rls$;
-- Generic POS needs shop-scoped *read-only* proof that a posted invoice
-- used a coupon, so later void/refund operations can choose the dedicated
-- coupon-capable PG connection. This is FORCE-RLS protected and never allows
-- direct app-role redemption or reversal writes.
GRANT SELECT ON g11_coupon_redemptions,g11_coupon_reversals TO ozzyl_app;

-- PostgreSQL SELECT FOR UPDATE needs UPDATE on at least one column.
-- Only the independent NOLOGIN writer group receives this capability.
GRANT UPDATE(active) ON g11_coupon_offers TO ozzyl_coupon_writer;

CREATE FUNCTION g11_coupon_immutable() RETURNS trigger
LANGUAGE plpgsql AS $immutable$
BEGIN
  RAISE EXCEPTION 'G11_COUPON_EVIDENCE_IMMUTABLE' USING ERRCODE='23514';
END $immutable$;
REVOKE ALL ON FUNCTION g11_coupon_immutable() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER g11_coupon_redemption_immutable
  BEFORE UPDATE OR DELETE ON g11_coupon_redemptions
  FOR EACH ROW EXECUTE FUNCTION g11_coupon_immutable();
CREATE TRIGGER g11_coupon_reversal_immutable
  BEFORE UPDATE OR DELETE ON g11_coupon_reversals
  FOR EACH ROW EXECUTE FUNCTION g11_coupon_immutable();
-- Offer parameters are immutable after issuance: only 'active' may be
-- turned OFF by an authenticated server writer. Re-enable is forbidden.
CREATE FUNCTION g11_coupon_offer_update_guard() RETURNS trigger
LANGUAGE plpgsql AS $offer_guard$
BEGIN
  IF TG_OP='DELETE' THEN
    RAISE EXCEPTION 'G11_COUPON_OFFER_IMMUTABLE' USING ERRCODE='23514';
  END IF;
  IF ROW(OLD.shop_id,OLD.id,OLD.code,OLD.created_by,OLD.discount_mode,
         OLD.discount_value,OLD.minimum_subtotal_minor,OLD.maximum_discount_minor,
         OLD.starts_at,OLD.ends_at,OLD.campaign_use_limit,OLD.customer_use_limit,
         OLD.stacking_policy,OLD.recorded_at) IS DISTINCT FROM
     ROW(NEW.shop_id,NEW.id,NEW.code,NEW.created_by,NEW.discount_mode,
         NEW.discount_value,NEW.minimum_subtotal_minor,NEW.maximum_discount_minor,
         NEW.starts_at,NEW.ends_at,NEW.campaign_use_limit,NEW.customer_use_limit,
         NEW.stacking_policy,NEW.recorded_at) THEN
    RAISE EXCEPTION 'G11_COUPON_OFFER_IMMUTABLE' USING ERRCODE='23514';
  END IF;
  IF NOT OLD.active AND NEW.active THEN
    -- Only one DRAFT -> ACTIVE transition. Once CLOSED, reopening needs a
    -- separately authorized replacement offer with a new code/evidence.
    IF OLD.ever_activated OR NOT EXISTS(
       SELECT 1 FROM memberships WHERE shop_id=OLD.shop_id
         AND user_id=OLD.created_by AND role='OWNER' AND active
         AND invite_revoked_at IS NULL) OR NOT EXISTS(
       SELECT 1 FROM shops WHERE id=OLD.shop_id
         AND subscription_disabled_at IS NULL
         AND (subscription_mode='ONGOING' OR active_until>transaction_timestamp()))
    THEN
      RAISE EXCEPTION 'G11_COUPON_REACTIVATION_DENIED' USING ERRCODE='23514';
    END IF;
    NEW.ever_activated=TRUE;
  ELSE
    NEW.ever_activated=OLD.ever_activated;
  END IF;
  RETURN NEW;
END $offer_guard$;
REVOKE ALL ON FUNCTION g11_coupon_offer_update_guard() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER g11_coupon_offer_guard
  BEFORE UPDATE OR DELETE ON g11_coupon_offers
  FOR EACH ROW EXECUTE FUNCTION g11_coupon_offer_update_guard();

CREATE FUNCTION g11_coupon_assert_owner() RETURNS trigger
LANGUAGE plpgsql AS $owner_guard$
BEGIN
  IF NEW.active OR NEW.ever_activated THEN
    RAISE EXCEPTION 'G11_COUPON_DRAFT_FIRST' USING ERRCODE='23514';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM memberships WHERE shop_id=NEW.shop_id
       AND user_id=NEW.created_by AND role='OWNER' AND active
       AND invite_revoked_at IS NULL)
     OR NOT EXISTS(SELECT 1 FROM shops WHERE id=NEW.shop_id
       AND subscription_disabled_at IS NULL AND
       (subscription_mode='ONGOING' OR active_until>transaction_timestamp())) THEN
    RAISE EXCEPTION 'G11_COUPON_OWNER_NOT_ACTIVE' USING ERRCODE='23514';
  END IF;
  NEW.id=gen_random_uuid();
  NEW.recorded_at=clock_timestamp();
  RETURN NEW;
END $owner_guard$;
REVOKE ALL ON FUNCTION g11_coupon_assert_owner() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER g11_coupon_offer_owner_guard
  BEFORE INSERT ON g11_coupon_offers
  FOR EACH ROW EXECUTE FUNCTION g11_coupon_assert_owner();

CREATE FUNCTION g11_coupon_assert_redemption() RETURNS trigger
LANGUAGE plpgsql AS $redeem_guard$
DECLARE off g11_coupon_offers%ROWTYPE;
        invoice_row RECORD;
        campaign_uses BIGINT;
        customer_uses BIGINT;
BEGIN
  -- Every active/redemption/reversal writer serializes on ONE offer row.
  SELECT * INTO off FROM g11_coupon_offers
   WHERE shop_id=NEW.shop_id AND id=NEW.offer_id FOR UPDATE;
  IF off.id IS NULL OR NOT off.active OR transaction_timestamp()<off.starts_at
     OR transaction_timestamp()>=off.ends_at THEN
    RAISE EXCEPTION 'G11_COUPON_NOT_AVAILABLE' USING ERRCODE='23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM customers WHERE shop_id=NEW.shop_id
       AND id=NEW.customer_id AND active=TRUE)
     OR NOT EXISTS (SELECT 1 FROM memberships WHERE shop_id=NEW.shop_id
       AND user_id=NEW.actor_user_id AND active=TRUE AND invite_revoked_at IS NULL
       AND role IN ('OWNER','CASHIER')) THEN
    RAISE EXCEPTION 'G11_COUPON_ACTOR_OR_CUSTOMER_INVALID' USING ERRCODE='23514';
  END IF;
  SELECT id,customer_id,discount_minor,discount_mode,status,tracked_order
   INTO invoice_row FROM invoices WHERE shop_id=NEW.shop_id AND id=NEW.invoice_id;
  IF invoice_row.id IS NULL OR invoice_row.customer_id IS DISTINCT FROM NEW.customer_id
       OR invoice_row.discount_minor<>NEW.discount_minor OR
       invoice_row.discount_mode<>'FIXED' OR invoice_row.status<>'POSTED' THEN
    RAISE EXCEPTION 'G11_COUPON_INVOICE_MISMATCH' USING ERRCODE='23514';
  END IF;
  -- No independent coupon claim outside an actual committed-in-this-TX
  -- invoice discount snapshot. Cancelled claims free a use only after
  -- a verified complete refund/void compensation is recorded.
  SELECT count(*)::bigint INTO campaign_uses FROM g11_coupon_redemptions r
   WHERE r.shop_id=NEW.shop_id AND r.offer_id=NEW.offer_id
     AND (SELECT COALESCE(sum(v.credited_minor),0) FROM g11_coupon_reversals v
          WHERE v.shop_id=r.shop_id AND v.redemption_id=r.id)<r.discount_minor;
  SELECT count(*)::bigint INTO customer_uses FROM g11_coupon_redemptions r
   WHERE r.shop_id=NEW.shop_id AND r.offer_id=NEW.offer_id
     AND r.customer_id=NEW.customer_id
     AND (SELECT COALESCE(sum(v.credited_minor),0) FROM g11_coupon_reversals v
          WHERE v.shop_id=r.shop_id AND v.redemption_id=r.id)<r.discount_minor;
  IF campaign_uses>=off.campaign_use_limit OR customer_uses>=off.customer_use_limit THEN
    RAISE EXCEPTION 'G11_COUPON_USE_LIMIT' USING ERRCODE='23514';
  END IF;
  NEW.id=gen_random_uuid();
  NEW.recorded_at=clock_timestamp();
  RETURN NEW;
END $redeem_guard$;
REVOKE ALL ON FUNCTION g11_coupon_assert_redemption() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER g11_coupon_redemption_guard
  BEFORE INSERT ON g11_coupon_redemptions
  FOR EACH ROW EXECUTE FUNCTION g11_coupon_assert_redemption();

CREATE FUNCTION g11_coupon_assert_reversal() RETURNS trigger
LANGUAGE plpgsql AS $reverse_guard$
DECLARE redemption RECORD;
        inv_status TEXT;
        invoice_net BIGINT;
        partial_recorded TIMESTAMPTZ;
        cumulative_return BIGINT;
        expected_partial_credit BIGINT;
        used BIGINT;
BEGIN
  -- Consistent lock order: offer first, then redemption history.
  SELECT r.offer_id,r.invoice_id,r.discount_minor
    INTO redemption FROM g11_coupon_redemptions r
    WHERE r.shop_id=NEW.shop_id AND r.id=NEW.redemption_id;
  IF redemption.offer_id IS NULL OR redemption.invoice_id<>NEW.invoice_id THEN
    RAISE EXCEPTION 'G11_COUPON_REVERSAL_SCOPE' USING ERRCODE='23514';
  END IF;
  PERFORM 1 FROM g11_coupon_offers WHERE shop_id=NEW.shop_id
       AND id=redemption.offer_id FOR UPDATE;
  SELECT status,total_minor INTO inv_status,invoice_net FROM invoices
    WHERE shop_id=NEW.shop_id AND id=NEW.invoice_id;
  IF NEW.reversal_type='VOID' THEN
    IF inv_status<>'VOIDED' OR NOT EXISTS(SELECT 1 FROM audit_events
          WHERE shop_id=NEW.shop_id AND id=NEW.reversal_event_id
            AND target_id=NEW.invoice_id AND action='BILL_VOIDED') THEN
      RAISE EXCEPTION 'G11_COUPON_VOID_EVIDENCE_MISSING' USING ERRCODE='23514';
    END IF;
  ELSIF NEW.reversal_type='FULL_RETURN' THEN
    IF inv_status<>'REFUNDED' OR NOT EXISTS(SELECT 1 FROM refund_records
          WHERE shop_id=NEW.shop_id AND id=NEW.reversal_event_id
            AND invoice_id=NEW.invoice_id) THEN
      RAISE EXCEPTION 'G11_COUPON_REFUND_EVIDENCE_MISSING' USING ERRCODE='23514';
    END IF;
  ELSE
    SELECT recorded_at INTO partial_recorded FROM invoice_order_partial_returns
      WHERE shop_id=NEW.shop_id AND id=NEW.reversal_event_id
        AND invoice_id=NEW.invoice_id;
    IF partial_recorded IS NULL THEN
      RAISE EXCEPTION 'G11_COUPON_PARTIAL_EVIDENCE_MISSING' USING ERRCODE='23514';
    END IF;
  END IF;
  SELECT COALESCE(sum(credited_minor),0) INTO used FROM g11_coupon_reversals
    WHERE shop_id=NEW.shop_id AND redemption_id=NEW.redemption_id;
  IF NEW.reversal_type='PARTIAL_RETURN' THEN
    SELECT COALESCE(SUM(credit_minor),0) INTO cumulative_return
      FROM invoice_order_partial_returns
      WHERE shop_id=NEW.shop_id AND invoice_id=NEW.invoice_id
        AND (recorded_at,id)<=(partial_recorded,NEW.reversal_event_id);
    IF invoice_net<=0 OR cumulative_return>invoice_net THEN
      RAISE EXCEPTION 'G11_COUPON_PARTIAL_TOTAL_INVALID' USING ERRCODE='23514';
    END IF;
    -- Canonical order-return credit is the NET original invoice amount.
    -- Integer-floor cumulative telescoping prevents rounding arbitrage.
    expected_partial_credit=FLOOR(
      redemption.discount_minor::numeric*cumulative_return::numeric/
      invoice_net::numeric)::bigint-used;
    IF expected_partial_credit<=0 OR NEW.credited_minor<>expected_partial_credit THEN
      RAISE EXCEPTION 'G11_COUPON_PARTIAL_DISCOUNT_MISMATCH' USING ERRCODE='23514';
    END IF;
  END IF;
  IF used+NEW.credited_minor>redemption.discount_minor THEN
    RAISE EXCEPTION 'G11_COUPON_REVERSAL_OVER_CREDIT' USING ERRCODE='23514';
  END IF;
  IF NEW.reversal_type IN ('VOID','FULL_RETURN') AND
       used+NEW.credited_minor<>redemption.discount_minor THEN
    RAISE EXCEPTION 'G11_COUPON_FULL_REVERSAL_INCOMPLETE' USING ERRCODE='23514';
  END IF;
  IF used+NEW.credited_minor=redemption.discount_minor AND
       inv_status NOT IN ('VOIDED','REFUNDED') THEN
    RAISE EXCEPTION 'G11_COUPON_PREMATURE_USAGE_RESTORE' USING ERRCODE='23514';
  END IF;
  NEW.id=gen_random_uuid();
  NEW.recorded_at=clock_timestamp();
  RETURN NEW;
END $reverse_guard$;
REVOKE ALL ON FUNCTION g11_coupon_assert_reversal() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER g11_coupon_reversal_guard
  BEFORE INSERT ON g11_coupon_reversals
  FOR EACH ROW EXECUTE FUNCTION g11_coupon_assert_reversal();

-- Last-line fail-closed guard: if an operator accidentally disables the
-- runtime coupon ledger feature flag after coupon sales have happened,
-- a generic POS refund/void cannot commit a closed coupon invoice without
-- its already-recorded, exact immutable coupon reversal evidence.
-- DEFERRABLE permits the canonical refund/void to update invoice status,
-- then insert coupon compensation in the SAME financial transaction.
CREATE FUNCTION g11_coupon_closed_invoice_guard() RETURNS trigger
LANGUAGE plpgsql AS $coupon_invoice_closed$
DECLARE original_discount BIGINT;
        credited_total BIGINT;
BEGIN
  IF NEW.status NOT IN ('VOIDED','REFUNDED') OR
     NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;
  SELECT discount_minor INTO original_discount
    FROM g11_coupon_redemptions
    WHERE shop_id=NEW.shop_id AND invoice_id=NEW.id;
  IF original_discount IS NULL THEN RETURN NEW; END IF;
  SELECT COALESCE(SUM(v.credited_minor),0) INTO credited_total
    FROM g11_coupon_redemptions r JOIN g11_coupon_reversals v
      ON v.shop_id=r.shop_id AND v.redemption_id=r.id
    WHERE r.shop_id=NEW.shop_id AND r.invoice_id=NEW.id;
  IF credited_total<>original_discount THEN
    RAISE EXCEPTION 'G11_COUPON_CLOSED_WITHOUT_FULL_REVERSAL'
      USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $coupon_invoice_closed$;
REVOKE ALL ON FUNCTION g11_coupon_closed_invoice_guard() FROM PUBLIC,ozzyl_app;
CREATE CONSTRAINT TRIGGER g11_coupon_closed_invoice_requires_compensation
  AFTER UPDATE OF status ON invoices
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status AND
    NEW.status IN ('VOIDED','REFUNDED'))
  EXECUTE FUNCTION g11_coupon_closed_invoice_guard();

-- A coupon-backed tracked order may remain POSTED during a PARTIAL_ITEMS
-- return. Closing-invoice protection alone cannot catch a partial credit
-- without coupon compensation. Enforce the exact cumulative allocation for
-- EVERY partial event at COMMIT; zero-poisha coupon slices need no receipt.
-- This stays dormant for all ordinary orders with no coupon redemption.
CREATE FUNCTION g11_coupon_partial_event_guard() RETURNS trigger
LANGUAGE plpgsql AS $coupon_partial_guard$
DECLARE original_coupon BIGINT;
        original_net BIGINT;
        returned_so_far BIGINT;
        credited_so_far BIGINT;
        expected_coupon BIGINT;
BEGIN
  SELECT r.discount_minor,i.total_minor
    INTO original_coupon,original_net
    FROM g11_coupon_redemptions r
    JOIN invoices i ON i.shop_id=r.shop_id AND i.id=r.invoice_id
    WHERE r.shop_id=NEW.shop_id AND r.invoice_id=NEW.invoice_id;
  IF original_coupon IS NULL THEN RETURN NEW; END IF;
  IF original_net<=0 THEN
    RAISE EXCEPTION 'G11_COUPON_PARTIAL_INVOICE_INVALID' USING ERRCODE='23514';
  END IF;
  SELECT COALESCE(SUM(p.credit_minor),0) INTO returned_so_far
    FROM invoice_order_partial_returns p
    WHERE p.shop_id=NEW.shop_id AND p.invoice_id=NEW.invoice_id
      AND (p.recorded_at,p.id)<=(NEW.recorded_at,NEW.id);
  IF returned_so_far<0 OR returned_so_far>original_net THEN
    RAISE EXCEPTION 'G11_COUPON_PARTIAL_CREDIT_OVERFLOW' USING ERRCODE='23514';
  END IF;
  expected_coupon=FLOOR(
    original_coupon::numeric*returned_so_far::numeric/original_net::numeric
  )::bigint;
  SELECT COALESCE(SUM(v.credited_minor),0) INTO credited_so_far
    FROM g11_coupon_redemptions r
    JOIN g11_coupon_reversals v ON v.shop_id=r.shop_id
      AND v.redemption_id=r.id AND v.reversal_type='PARTIAL_RETURN'
    JOIN invoice_order_partial_returns p ON p.shop_id=v.shop_id
      AND p.id=v.reversal_event_id
    WHERE r.shop_id=NEW.shop_id AND r.invoice_id=NEW.invoice_id
      AND (p.recorded_at,p.id)<=(NEW.recorded_at,NEW.id);
  IF credited_so_far<>expected_coupon THEN
    RAISE EXCEPTION 'G11_COUPON_PARTIAL_WITHOUT_EXACT_REVERSAL'
      USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $coupon_partial_guard$;
REVOKE ALL ON FUNCTION g11_coupon_partial_event_guard() FROM PUBLIC,ozzyl_app;
CREATE CONSTRAINT TRIGGER g11_coupon_partial_event_requires_compensation
  AFTER INSERT ON invoice_order_partial_returns
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION g11_coupon_partial_event_guard();

-- App-role forged inserts must stay DENIED even if the app can read bills.
-- No runtime LOGIN/secrets are created here; no feature is automatically ON.
DO $coupon_acl$
BEGIN
  IF pg_has_role('ozzyl_app','ozzyl_coupon_writer','MEMBER')
    OR has_any_column_privilege('ozzyl_app','g11_coupon_offers','INSERT')
    OR has_any_column_privilege('ozzyl_app','g11_coupon_redemptions','INSERT')
    OR has_any_column_privilege('ozzyl_app','g11_coupon_reversals','INSERT') THEN
    RAISE EXCEPTION 'G11_COUPON_GENERIC_SQL_FORGERY_BOUNDARY' USING ERRCODE='42501';
  END IF;
END $coupon_acl$;
),
  discount_minor BIGINT NOT NULL CHECK(discount_minor BETWEEN 1 AND 9007199254740991),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(shop_id,offer_id) REFERENCES g11_coupon_offers(shop_id,id),
  FOREIGN KEY(shop_id,customer_id) REFERENCES customers(shop_id,id),
  FOREIGN KEY(shop_id,invoice_id) REFERENCES invoices(shop_id,id),
  UNIQUE(shop_id,id), UNIQUE(shop_id,invoice_id),
  UNIQUE(shop_id,offer_id,idem_key)
);
CREATE INDEX g11_coupon_redemption_usage
  ON g11_coupon_redemptions(shop_id,offer_id,customer_id,id);

CREATE TABLE g11_coupon_reversals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL,
  redemption_id UUID NOT NULL,
  invoice_id UUID NOT NULL,
  reversal_event_id UUID NOT NULL,
  reversal_type TEXT NOT NULL CHECK(reversal_type IN ('VOID','FULL_RETURN','PARTIAL_RETURN')),
  credited_minor BIGINT NOT NULL CHECK(credited_minor BETWEEN 1 AND 9007199254740991),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(shop_id,redemption_id) REFERENCES g11_coupon_redemptions(shop_id,id),
  FOREIGN KEY(shop_id,invoice_id) REFERENCES invoices(shop_id,id),
  UNIQUE(shop_id,id), UNIQUE(shop_id,reversal_type,reversal_event_id)
);
CREATE INDEX g11_coupon_reversal_redemption
  ON g11_coupon_reversals(shop_id,redemption_id,id);

DO $coupon_rls$
DECLARE tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['g11_coupon_offers','g11_coupon_redemptions','g11_coupon_reversals'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tbl);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR ALL USING (shop_id=NULLIF(current_setting(''app.shop_id'',true),'''')::uuid) WITH CHECK (shop_id=NULLIF(current_setting(''app.shop_id'',true),'''')::uuid)',
      tbl||'_shop',tbl);
    EXECUTE format('REVOKE ALL ON TABLE %I FROM PUBLIC,ozzyl_app',tbl);
    EXECUTE format('GRANT SELECT,INSERT ON TABLE %I TO ozzyl_coupon_writer',tbl);
  END LOOP;
END $coupon_rls$;
-- Generic POS needs shop-scoped *read-only* proof that a posted invoice
-- used a coupon, so later void/refund operations can choose the dedicated
-- coupon-capable PG connection. This is FORCE-RLS protected and never allows
-- direct app-role redemption or reversal writes.
GRANT SELECT ON g11_coupon_redemptions,g11_coupon_reversals TO ozzyl_app;

-- PostgreSQL SELECT FOR UPDATE needs UPDATE on at least one column.
-- Only the independent NOLOGIN writer group receives this capability.
GRANT UPDATE(active) ON g11_coupon_offers TO ozzyl_coupon_writer;

CREATE FUNCTION g11_coupon_immutable() RETURNS trigger
LANGUAGE plpgsql AS $immutable$
BEGIN
  RAISE EXCEPTION 'G11_COUPON_EVIDENCE_IMMUTABLE' USING ERRCODE='23514';
END $immutable$;
REVOKE ALL ON FUNCTION g11_coupon_immutable() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER g11_coupon_redemption_immutable
  BEFORE UPDATE OR DELETE ON g11_coupon_redemptions
  FOR EACH ROW EXECUTE FUNCTION g11_coupon_immutable();
CREATE TRIGGER g11_coupon_reversal_immutable
  BEFORE UPDATE OR DELETE ON g11_coupon_reversals
  FOR EACH ROW EXECUTE FUNCTION g11_coupon_immutable();
-- Offer parameters are immutable after issuance: only 'active' may be
-- turned OFF by an authenticated server writer. Re-enable is forbidden.
CREATE FUNCTION g11_coupon_offer_update_guard() RETURNS trigger
LANGUAGE plpgsql AS $offer_guard$
BEGIN
  IF TG_OP='DELETE' THEN
    RAISE EXCEPTION 'G11_COUPON_OFFER_IMMUTABLE' USING ERRCODE='23514';
  END IF;
  IF ROW(OLD.shop_id,OLD.id,OLD.code,OLD.created_by,OLD.discount_mode,
         OLD.discount_value,OLD.minimum_subtotal_minor,OLD.maximum_discount_minor,
         OLD.starts_at,OLD.ends_at,OLD.campaign_use_limit,OLD.customer_use_limit,
         OLD.stacking_policy,OLD.recorded_at) IS DISTINCT FROM
     ROW(NEW.shop_id,NEW.id,NEW.code,NEW.created_by,NEW.discount_mode,
         NEW.discount_value,NEW.minimum_subtotal_minor,NEW.maximum_discount_minor,
         NEW.starts_at,NEW.ends_at,NEW.campaign_use_limit,NEW.customer_use_limit,
         NEW.stacking_policy,NEW.recorded_at) THEN
    RAISE EXCEPTION 'G11_COUPON_OFFER_IMMUTABLE' USING ERRCODE='23514';
  END IF;
  IF NOT OLD.active AND NEW.active THEN
    -- Only one DRAFT -> ACTIVE transition. Once CLOSED, reopening needs a
    -- separately authorized replacement offer with a new code/evidence.
    IF OLD.ever_activated OR NOT EXISTS(
       SELECT 1 FROM memberships WHERE shop_id=OLD.shop_id
         AND user_id=OLD.created_by AND role='OWNER' AND active
         AND invite_revoked_at IS NULL) OR NOT EXISTS(
       SELECT 1 FROM shops WHERE id=OLD.shop_id
         AND subscription_disabled_at IS NULL
         AND (subscription_mode='ONGOING' OR active_until>transaction_timestamp()))
    THEN
      RAISE EXCEPTION 'G11_COUPON_REACTIVATION_DENIED' USING ERRCODE='23514';
    END IF;
    NEW.ever_activated=TRUE;
  ELSE
    NEW.ever_activated=OLD.ever_activated;
  END IF;
  RETURN NEW;
END $offer_guard$;
REVOKE ALL ON FUNCTION g11_coupon_offer_update_guard() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER g11_coupon_offer_guard
  BEFORE UPDATE OR DELETE ON g11_coupon_offers
  FOR EACH ROW EXECUTE FUNCTION g11_coupon_offer_update_guard();

CREATE FUNCTION g11_coupon_assert_owner() RETURNS trigger
LANGUAGE plpgsql AS $owner_guard$
BEGIN
  IF NEW.active OR NEW.ever_activated THEN
    RAISE EXCEPTION 'G11_COUPON_DRAFT_FIRST' USING ERRCODE='23514';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM memberships WHERE shop_id=NEW.shop_id
       AND user_id=NEW.created_by AND role='OWNER' AND active
       AND invite_revoked_at IS NULL)
     OR NOT EXISTS(SELECT 1 FROM shops WHERE id=NEW.shop_id
       AND subscription_disabled_at IS NULL AND
       (subscription_mode='ONGOING' OR active_until>transaction_timestamp())) THEN
    RAISE EXCEPTION 'G11_COUPON_OWNER_NOT_ACTIVE' USING ERRCODE='23514';
  END IF;
  NEW.id=gen_random_uuid();
  NEW.recorded_at=clock_timestamp();
  RETURN NEW;
END $owner_guard$;
REVOKE ALL ON FUNCTION g11_coupon_assert_owner() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER g11_coupon_offer_owner_guard
  BEFORE INSERT ON g11_coupon_offers
  FOR EACH ROW EXECUTE FUNCTION g11_coupon_assert_owner();

CREATE FUNCTION g11_coupon_assert_redemption() RETURNS trigger
LANGUAGE plpgsql AS $redeem_guard$
DECLARE off g11_coupon_offers%ROWTYPE;
        invoice_row RECORD;
        campaign_uses BIGINT;
        customer_uses BIGINT;
BEGIN
  -- Every active/redemption/reversal writer serializes on ONE offer row.
  SELECT * INTO off FROM g11_coupon_offers
   WHERE shop_id=NEW.shop_id AND id=NEW.offer_id FOR UPDATE;
  IF off.id IS NULL OR NOT off.active OR transaction_timestamp()<off.starts_at
     OR transaction_timestamp()>=off.ends_at THEN
    RAISE EXCEPTION 'G11_COUPON_NOT_AVAILABLE' USING ERRCODE='23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM customers WHERE shop_id=NEW.shop_id
       AND id=NEW.customer_id AND active=TRUE)
     OR NOT EXISTS (SELECT 1 FROM memberships WHERE shop_id=NEW.shop_id
       AND user_id=NEW.actor_user_id AND active=TRUE AND invite_revoked_at IS NULL
       AND role IN ('OWNER','CASHIER')) THEN
    RAISE EXCEPTION 'G11_COUPON_ACTOR_OR_CUSTOMER_INVALID' USING ERRCODE='23514';
  END IF;
  SELECT id,customer_id,discount_minor,discount_mode,status,tracked_order
   INTO invoice_row FROM invoices WHERE shop_id=NEW.shop_id AND id=NEW.invoice_id;
  IF invoice_row.id IS NULL OR invoice_row.customer_id IS DISTINCT FROM NEW.customer_id
       OR invoice_row.discount_minor<>NEW.discount_minor OR
       invoice_row.discount_mode<>'FIXED' OR invoice_row.status<>'POSTED' THEN
    RAISE EXCEPTION 'G11_COUPON_INVOICE_MISMATCH' USING ERRCODE='23514';
  END IF;
  -- No independent coupon claim outside an actual committed-in-this-TX
  -- invoice discount snapshot. Cancelled claims free a use only after
  -- a verified complete refund/void compensation is recorded.
  SELECT count(*)::bigint INTO campaign_uses FROM g11_coupon_redemptions r
   WHERE r.shop_id=NEW.shop_id AND r.offer_id=NEW.offer_id
     AND (SELECT COALESCE(sum(v.credited_minor),0) FROM g11_coupon_reversals v
          WHERE v.shop_id=r.shop_id AND v.redemption_id=r.id)<r.discount_minor;
  SELECT count(*)::bigint INTO customer_uses FROM g11_coupon_redemptions r
   WHERE r.shop_id=NEW.shop_id AND r.offer_id=NEW.offer_id
     AND r.customer_id=NEW.customer_id
     AND (SELECT COALESCE(sum(v.credited_minor),0) FROM g11_coupon_reversals v
          WHERE v.shop_id=r.shop_id AND v.redemption_id=r.id)<r.discount_minor;
  IF campaign_uses>=off.campaign_use_limit OR customer_uses>=off.customer_use_limit THEN
    RAISE EXCEPTION 'G11_COUPON_USE_LIMIT' USING ERRCODE='23514';
  END IF;
  NEW.id=gen_random_uuid();
  NEW.recorded_at=clock_timestamp();
  RETURN NEW;
END $redeem_guard$;
REVOKE ALL ON FUNCTION g11_coupon_assert_redemption() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER g11_coupon_redemption_guard
  BEFORE INSERT ON g11_coupon_redemptions
  FOR EACH ROW EXECUTE FUNCTION g11_coupon_assert_redemption();

CREATE FUNCTION g11_coupon_assert_reversal() RETURNS trigger
LANGUAGE plpgsql AS $reverse_guard$
DECLARE redemption RECORD;
        inv_status TEXT;
        invoice_net BIGINT;
        partial_recorded TIMESTAMPTZ;
        cumulative_return BIGINT;
        expected_partial_credit BIGINT;
        used BIGINT;
BEGIN
  -- Consistent lock order: offer first, then redemption history.
  SELECT r.offer_id,r.invoice_id,r.discount_minor
    INTO redemption FROM g11_coupon_redemptions r
    WHERE r.shop_id=NEW.shop_id AND r.id=NEW.redemption_id;
  IF redemption.offer_id IS NULL OR redemption.invoice_id<>NEW.invoice_id THEN
    RAISE EXCEPTION 'G11_COUPON_REVERSAL_SCOPE' USING ERRCODE='23514';
  END IF;
  PERFORM 1 FROM g11_coupon_offers WHERE shop_id=NEW.shop_id
       AND id=redemption.offer_id FOR UPDATE;
  SELECT status,total_minor INTO inv_status,invoice_net FROM invoices
    WHERE shop_id=NEW.shop_id AND id=NEW.invoice_id;
  IF NEW.reversal_type='VOID' THEN
    IF inv_status<>'VOIDED' OR NOT EXISTS(SELECT 1 FROM audit_events
          WHERE shop_id=NEW.shop_id AND id=NEW.reversal_event_id
            AND target_id=NEW.invoice_id AND action='BILL_VOIDED') THEN
      RAISE EXCEPTION 'G11_COUPON_VOID_EVIDENCE_MISSING' USING ERRCODE='23514';
    END IF;
  ELSIF NEW.reversal_type='FULL_RETURN' THEN
    IF inv_status<>'REFUNDED' OR NOT EXISTS(SELECT 1 FROM refund_records
          WHERE shop_id=NEW.shop_id AND id=NEW.reversal_event_id
            AND invoice_id=NEW.invoice_id) THEN
      RAISE EXCEPTION 'G11_COUPON_REFUND_EVIDENCE_MISSING' USING ERRCODE='23514';
    END IF;
  ELSE
    SELECT recorded_at INTO partial_recorded FROM invoice_order_partial_returns
      WHERE shop_id=NEW.shop_id AND id=NEW.reversal_event_id
        AND invoice_id=NEW.invoice_id;
    IF partial_recorded IS NULL THEN
      RAISE EXCEPTION 'G11_COUPON_PARTIAL_EVIDENCE_MISSING' USING ERRCODE='23514';
    END IF;
  END IF;
  SELECT COALESCE(sum(credited_minor),0) INTO used FROM g11_coupon_reversals
    WHERE shop_id=NEW.shop_id AND redemption_id=NEW.redemption_id;
  IF NEW.reversal_type='PARTIAL_RETURN' THEN
    SELECT COALESCE(SUM(credit_minor),0) INTO cumulative_return
      FROM invoice_order_partial_returns
      WHERE shop_id=NEW.shop_id AND invoice_id=NEW.invoice_id
        AND (recorded_at,id)<=(partial_recorded,NEW.reversal_event_id);
    IF invoice_net<=0 OR cumulative_return>invoice_net THEN
      RAISE EXCEPTION 'G11_COUPON_PARTIAL_TOTAL_INVALID' USING ERRCODE='23514';
    END IF;
    -- Canonical order-return credit is the NET original invoice amount.
    -- Integer-floor cumulative telescoping prevents rounding arbitrage.
    expected_partial_credit=FLOOR(
      redemption.discount_minor::numeric*cumulative_return::numeric/
      invoice_net::numeric)::bigint-used;
    IF expected_partial_credit<=0 OR NEW.credited_minor<>expected_partial_credit THEN
      RAISE EXCEPTION 'G11_COUPON_PARTIAL_DISCOUNT_MISMATCH' USING ERRCODE='23514';
    END IF;
  END IF;
  IF used+NEW.credited_minor>redemption.discount_minor THEN
    RAISE EXCEPTION 'G11_COUPON_REVERSAL_OVER_CREDIT' USING ERRCODE='23514';
  END IF;
  IF NEW.reversal_type IN ('VOID','FULL_RETURN') AND
       used+NEW.credited_minor<>redemption.discount_minor THEN
    RAISE EXCEPTION 'G11_COUPON_FULL_REVERSAL_INCOMPLETE' USING ERRCODE='23514';
  END IF;
  IF used+NEW.credited_minor=redemption.discount_minor AND
       inv_status NOT IN ('VOIDED','REFUNDED') THEN
    RAISE EXCEPTION 'G11_COUPON_PREMATURE_USAGE_RESTORE' USING ERRCODE='23514';
  END IF;
  NEW.id=gen_random_uuid();
  NEW.recorded_at=clock_timestamp();
  RETURN NEW;
END $reverse_guard$;
REVOKE ALL ON FUNCTION g11_coupon_assert_reversal() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER g11_coupon_reversal_guard
  BEFORE INSERT ON g11_coupon_reversals
  FOR EACH ROW EXECUTE FUNCTION g11_coupon_assert_reversal();

-- Last-line fail-closed guard: if an operator accidentally disables the
-- runtime coupon ledger feature flag after coupon sales have happened,
-- a generic POS refund/void cannot commit a closed coupon invoice without
-- its already-recorded, exact immutable coupon reversal evidence.
-- DEFERRABLE permits the canonical refund/void to update invoice status,
-- then insert coupon compensation in the SAME financial transaction.
CREATE FUNCTION g11_coupon_closed_invoice_guard() RETURNS trigger
LANGUAGE plpgsql AS $coupon_invoice_closed$
DECLARE original_discount BIGINT;
        credited_total BIGINT;
BEGIN
  IF NEW.status NOT IN ('VOIDED','REFUNDED') OR
     NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;
  SELECT discount_minor INTO original_discount
    FROM g11_coupon_redemptions
    WHERE shop_id=NEW.shop_id AND invoice_id=NEW.id;
  IF original_discount IS NULL THEN RETURN NEW; END IF;
  SELECT COALESCE(SUM(v.credited_minor),0) INTO credited_total
    FROM g11_coupon_redemptions r JOIN g11_coupon_reversals v
      ON v.shop_id=r.shop_id AND v.redemption_id=r.id
    WHERE r.shop_id=NEW.shop_id AND r.invoice_id=NEW.id;
  IF credited_total<>original_discount THEN
    RAISE EXCEPTION 'G11_COUPON_CLOSED_WITHOUT_FULL_REVERSAL'
      USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $coupon_invoice_closed$;
REVOKE ALL ON FUNCTION g11_coupon_closed_invoice_guard() FROM PUBLIC,ozzyl_app;
CREATE CONSTRAINT TRIGGER g11_coupon_closed_invoice_requires_compensation
  AFTER UPDATE OF status ON invoices
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status AND
    NEW.status IN ('VOIDED','REFUNDED'))
  EXECUTE FUNCTION g11_coupon_closed_invoice_guard();

-- A coupon-backed tracked order may remain POSTED during a PARTIAL_ITEMS
-- return. Closing-invoice protection alone cannot catch a partial credit
-- without coupon compensation. Enforce the exact cumulative allocation for
-- EVERY partial event at COMMIT; zero-poisha coupon slices need no receipt.
-- This stays dormant for all ordinary orders with no coupon redemption.
CREATE FUNCTION g11_coupon_partial_event_guard() RETURNS trigger
LANGUAGE plpgsql AS $coupon_partial_guard$
DECLARE original_coupon BIGINT;
        original_net BIGINT;
        returned_so_far BIGINT;
        credited_so_far BIGINT;
        expected_coupon BIGINT;
BEGIN
  SELECT r.discount_minor,i.total_minor
    INTO original_coupon,original_net
    FROM g11_coupon_redemptions r
    JOIN invoices i ON i.shop_id=r.shop_id AND i.id=r.invoice_id
    WHERE r.shop_id=NEW.shop_id AND r.invoice_id=NEW.invoice_id;
  IF original_coupon IS NULL THEN RETURN NEW; END IF;
  IF original_net<=0 THEN
    RAISE EXCEPTION 'G11_COUPON_PARTIAL_INVOICE_INVALID' USING ERRCODE='23514';
  END IF;
  SELECT COALESCE(SUM(p.credit_minor),0) INTO returned_so_far
    FROM invoice_order_partial_returns p
    WHERE p.shop_id=NEW.shop_id AND p.invoice_id=NEW.invoice_id
      AND (p.recorded_at,p.id)<=(NEW.recorded_at,NEW.id);
  IF returned_so_far<0 OR returned_so_far>original_net THEN
    RAISE EXCEPTION 'G11_COUPON_PARTIAL_CREDIT_OVERFLOW' USING ERRCODE='23514';
  END IF;
  expected_coupon=FLOOR(
    original_coupon::numeric*returned_so_far::numeric/original_net::numeric
  )::bigint;
  SELECT COALESCE(SUM(v.credited_minor),0) INTO credited_so_far
    FROM g11_coupon_redemptions r
    JOIN g11_coupon_reversals v ON v.shop_id=r.shop_id
      AND v.redemption_id=r.id AND v.reversal_type='PARTIAL_RETURN'
    JOIN invoice_order_partial_returns p ON p.shop_id=v.shop_id
      AND p.id=v.reversal_event_id
    WHERE r.shop_id=NEW.shop_id AND r.invoice_id=NEW.invoice_id
      AND (p.recorded_at,p.id)<=(NEW.recorded_at,NEW.id);
  IF credited_so_far<>expected_coupon THEN
    RAISE EXCEPTION 'G11_COUPON_PARTIAL_WITHOUT_EXACT_REVERSAL'
      USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $coupon_partial_guard$;
REVOKE ALL ON FUNCTION g11_coupon_partial_event_guard() FROM PUBLIC,ozzyl_app;
CREATE CONSTRAINT TRIGGER g11_coupon_partial_event_requires_compensation
  AFTER INSERT ON invoice_order_partial_returns
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION g11_coupon_partial_event_guard();

-- App-role forged inserts must stay DENIED even if the app can read bills.
-- No runtime LOGIN/secrets are created here; no feature is automatically ON.
DO $coupon_acl$
BEGIN
  IF pg_has_role('ozzyl_app','ozzyl_coupon_writer','MEMBER')
    OR has_any_column_privilege('ozzyl_app','g11_coupon_offers','INSERT')
    OR has_any_column_privilege('ozzyl_app','g11_coupon_redemptions','INSERT')
    OR has_any_column_privilege('ozzyl_app','g11_coupon_reversals','INSERT') THEN
    RAISE EXCEPTION 'G11_COUPON_GENERIC_SQL_FORGERY_BOUNDARY' USING ERRCODE='42501';
  END IF;
END $coupon_acl$;
