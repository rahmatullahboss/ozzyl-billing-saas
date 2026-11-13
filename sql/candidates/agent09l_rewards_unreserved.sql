-- Agent 09-L candidate A: shop-customer loyalty (NOT in MIGRATION_FILES).
-- A00 must reserve a UNIQUE forward-only number; never edit historical 001-065.
-- Apply through the canonical checksum-locked migrator after independent PG18 QA.
-- NOT a shop SaaS subscription, money ledger, referral marketing consent, or PSP.
CREATE TABLE g11_loyalty_policies(
  shop_id UUID PRIMARY KEY REFERENCES shops(id),
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  earn_unit_minor BIGINT NOT NULL DEFAULT 10000 CHECK(earn_unit_minor BETWEEN 1 AND 100000000),
  redeem_minor_per_point BIGINT NOT NULL DEFAULT 100 CHECK(redeem_minor_per_point BETWEEN 1 AND 1000000),
  referral_bonus_points BIGINT NOT NULL DEFAULT 10 CHECK(referral_bonus_points BETWEEN 0 AND 100000),
  referral_min_invoice_minor BIGINT NOT NULL DEFAULT 10000 CHECK(referral_min_invoice_minor BETWEEN 1 AND 100000000000),
  expiry_days INT NOT NULL DEFAULT 365 CHECK(expiry_days BETWEEN 1 AND 3650),
  updated_by UUID REFERENCES users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE g11_customer_memberships(
  shop_id UUID NOT NULL,
  customer_id UUID NOT NULL,
  tier TEXT NOT NULL DEFAULT 'SILVER' CHECK(tier IN ('SILVER','GOLD','VIP')),
  customer_group TEXT NOT NULL DEFAULT 'RETAIL' CHECK(customer_group IN ('RETAIL','WHOLESALE')),
  points_multiplier_bps INT NOT NULL DEFAULT 10000 CHECK(points_multiplier_bps BETWEEN 0 AND 30000),
  tier_discount_bps INT NOT NULL DEFAULT 0 CHECK(tier_discount_bps BETWEEN 0 AND 3000),
  changed_by UUID NOT NULL REFERENCES users(id),
  changed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(shop_id,customer_id),
  FOREIGN KEY(shop_id,customer_id) REFERENCES customers(shop_id,id)
);
CREATE TABLE g11_customer_membership_events(
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL,
  customer_id UUID NOT NULL,
  actor_user_id UUID NOT NULL REFERENCES users(id),
  before_tier TEXT,after_tier TEXT NOT NULL CHECK(after_tier IN ('SILVER','GOLD','VIP')),
  before_group TEXT,after_group TEXT NOT NULL CHECK(after_group IN ('RETAIL','WHOLESALE')),
  before_points_multiplier_bps INT,after_points_multiplier_bps INT NOT NULL,
  before_tier_discount_bps INT,after_tier_discount_bps INT NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(shop_id,customer_id) REFERENCES customers(shop_id,id),
  UNIQUE(shop_id,id)
);
CREATE TABLE g11_points_accounts(
  shop_id UUID NOT NULL,
  customer_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(shop_id,customer_id),
  FOREIGN KEY(shop_id,customer_id) REFERENCES customers(shop_id,id)
);
CREATE TABLE g11_referral_codes(
  shop_id UUID NOT NULL,
  customer_id UUID NOT NULL,
  code TEXT NOT NULL CHECK(code ~ '^[A-Z2-9]{10,18}$'),
  created_by UUID NOT NULL REFERENCES users(id),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(shop_id,customer_id),
  UNIQUE(shop_id,code),
  FOREIGN KEY(shop_id,customer_id) REFERENCES customers(shop_id,id)
);
CREATE TABLE g11_referral_claims(
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL,
  referred_customer_id UUID NOT NULL,
  referrer_customer_id UUID NOT NULL,
  qualifying_invoice_id UUID NOT NULL,
  referral_code TEXT NOT NULL,
  actor_user_id UUID NOT NULL REFERENCES users(id),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT g11_no_self_referral CHECK(referred_customer_id<>referrer_customer_id),
  FOREIGN KEY(shop_id,referred_customer_id) REFERENCES customers(shop_id,id),
  FOREIGN KEY(shop_id,referrer_customer_id) REFERENCES customers(shop_id,id),
  FOREIGN KEY(shop_id,qualifying_invoice_id) REFERENCES invoices(shop_id,id),
  FOREIGN KEY(shop_id,referrer_customer_id) REFERENCES g11_referral_codes(shop_id,customer_id),
  UNIQUE(shop_id,id),
  UNIQUE(shop_id,referred_customer_id),
  UNIQUE(shop_id,qualifying_invoice_id)
);
CREATE TABLE g11_points_events(
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL,
  customer_id UUID NOT NULL,
  actor_user_id UUID NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK(kind IN
    ('EARN','REDEEM','EXPIRE','REVERSE_EARN','RESTORE_REDEEM','REFERRAL')),
  points_delta BIGINT NOT NULL CHECK(points_delta BETWEEN -1000000000000 AND 1000000000000),
  source_invoice_id UUID,
  source_event_id UUID,
  expires_at TIMESTAMPTZ,
  redeem_minor_per_point BIGINT CHECK(redeem_minor_per_point BETWEEN 1 AND 1000000),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(shop_id,customer_id) REFERENCES customers(shop_id,id),
  FOREIGN KEY(shop_id,source_invoice_id) REFERENCES invoices(shop_id,id),
  FOREIGN KEY(shop_id,source_event_id) REFERENCES g11_points_events(shop_id,id),
  UNIQUE(shop_id,id),
  CONSTRAINT g11_points_kind_sign CHECK (
    (kind IN ('EARN','REFERRAL','RESTORE_REDEEM') AND points_delta>0)
    OR (kind IN ('REDEEM','EXPIRE') AND points_delta<0)
    OR (kind='REVERSE_EARN' AND points_delta<=0)),
  CONSTRAINT g11_points_expiry CHECK (
    (kind IN ('EARN','REFERRAL','RESTORE_REDEEM') AND expires_at IS NOT NULL)
    OR (kind IN ('REDEEM','EXPIRE','REVERSE_EARN') AND expires_at IS NULL)),
  CONSTRAINT g11_points_source CHECK (
    (kind IN ('EARN','REFERRAL') AND source_event_id IS NULL AND source_invoice_id IS NOT NULL)
    OR (kind IN ('REDEEM','EXPIRE','REVERSE_EARN','RESTORE_REDEEM') AND source_event_id IS NOT NULL)),
  CONSTRAINT g11_points_redeem_unit CHECK (
    (kind='REDEEM' AND redeem_minor_per_point IS NOT NULL)
    OR (kind<>'REDEEM' AND redeem_minor_per_point IS NULL))
);
CREATE UNIQUE INDEX g11_points_invoice_earn_unique ON g11_points_events(shop_id,source_invoice_id)
  WHERE kind='EARN';
CREATE UNIQUE INDEX g11_points_invoice_referral_unique ON g11_points_events(shop_id,source_invoice_id)
  WHERE kind='REFERRAL';
CREATE UNIQUE INDEX g11_points_single_compensation ON g11_points_events(shop_id,kind,source_event_id)
  WHERE kind IN ('EXPIRE','REVERSE_EARN','RESTORE_REDEEM');
CREATE UNIQUE INDEX g11_points_invoice_lot_redeem ON g11_points_events(shop_id,source_invoice_id,source_event_id)
  WHERE kind='REDEEM';
CREATE INDEX g11_points_customer_history ON g11_points_events(shop_id,customer_id,recorded_at DESC,id DESC);
CREATE INDEX g11_points_source_link ON g11_points_events(shop_id,source_event_id);
CREATE INDEX g11_referral_claims_referrer ON g11_referral_claims(shop_id,referrer_customer_id,recorded_at DESC);

DO $rls$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'g11_loyalty_policies','g11_customer_memberships','g11_customer_membership_events',
    'g11_points_accounts','g11_referral_codes','g11_referral_claims','g11_points_events'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
    EXECUTE format('CREATE POLICY %I ON %I FOR ALL USING (shop_id=NULLIF(current_setting(''app.shop_id'',true),'''')::uuid) WITH CHECK (shop_id=NULLIF(current_setting(''app.shop_id'',true),'''')::uuid)',
      t||'_scope',t);
  END LOOP;
END $rls$;
CREATE FUNCTION g11_loyalty_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'G11_LOYALTY_IMMUTABLE' USING ERRCODE='23514';
END $$;
REVOKE ALL ON FUNCTION g11_loyalty_immutable() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER g11_points_account_immutable BEFORE UPDATE OR DELETE ON g11_points_accounts
  FOR EACH ROW EXECUTE FUNCTION g11_loyalty_immutable();
CREATE TRIGGER g11_membership_event_immutable BEFORE UPDATE OR DELETE ON g11_customer_membership_events
  FOR EACH ROW EXECUTE FUNCTION g11_loyalty_immutable();
CREATE TRIGGER g11_points_event_immutable BEFORE UPDATE OR DELETE ON g11_points_events
  FOR EACH ROW EXECUTE FUNCTION g11_loyalty_immutable();
CREATE TRIGGER g11_referral_codes_immutable BEFORE UPDATE OR DELETE ON g11_referral_codes
  FOR EACH ROW EXECUTE FUNCTION g11_loyalty_immutable();
CREATE TRIGGER g11_referral_claims_immutable BEFORE UPDATE OR DELETE ON g11_referral_claims
  FOR EACH ROW EXECUTE FUNCTION g11_loyalty_immutable();

-- The DB is a second line of defense against forged points and referral minting.
-- Source invoices must match scope, customer, status and policy.
CREATE FUNCTION g11_points_insert_guard() RETURNS trigger LANGUAGE plpgsql AS $guard$
DECLARE p g11_loyalty_policies%ROWTYPE; src g11_points_events%ROWTYPE;
  i RECORD; claim RECORD; remaining BIGINT; expected BIGINT; mult INT;
BEGIN
  -- Per-customer lock serializes simultaneous invoice earn/redeem/refund/expiry.
  PERFORM 1 FROM g11_points_accounts
    WHERE shop_id=NEW.shop_id AND customer_id=NEW.customer_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'G11_POINTS_ACCOUNT_MISSING' USING ERRCODE='23514'; END IF;
  SELECT * INTO p FROM g11_loyalty_policies WHERE shop_id=NEW.shop_id FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'G11_POINTS_POLICY_MISSING' USING ERRCODE='23514'; END IF;
  IF NOT EXISTS(SELECT 1 FROM memberships WHERE shop_id=NEW.shop_id
      AND user_id=NEW.actor_user_id AND active AND invite_revoked_at IS NULL
      AND role IN ('OWNER','CASHIER')) THEN
    RAISE EXCEPTION 'G11_POINTS_ACTOR_REVOKED' USING ERRCODE='23514';
  END IF;
  IF NEW.source_invoice_id IS NOT NULL THEN
    SELECT id,customer_id,status,total_minor,discount_minor,discount_mode,paid_minor
      INTO i FROM invoices WHERE shop_id=NEW.shop_id AND id=NEW.source_invoice_id;
    IF i.id IS NULL THEN RAISE EXCEPTION 'G11_POINTS_INVOICE_MISSING' USING ERRCODE='23514'; END IF;
  END IF;
  IF NEW.kind IN ('EARN','REDEEM','REFERRAL') THEN
    IF NOT p.enabled OR i.status<>'POSTED' OR i.paid_minor<>i.total_minor THEN
      RAISE EXCEPTION 'G11_POINTS_POSTING_DISABLED' USING ERRCODE='23514';
    END IF;
  END IF;
  IF NEW.kind='EARN' THEN
    SELECT points_multiplier_bps INTO mult FROM g11_customer_memberships
      WHERE shop_id=NEW.shop_id AND customer_id=NEW.customer_id;
    IF mult IS NULL OR i.customer_id<>NEW.customer_id THEN
      RAISE EXCEPTION 'G11_POINTS_MEMBERSHIP_MISSING' USING ERRCODE='23514';
    END IF;
    -- Numeric-to-bigint rounds; explicit floor is required.
    expected=floor(i.total_minor::numeric*mult/(p.earn_unit_minor::numeric*10000))::bigint;
    IF NEW.points_delta<>expected OR expected<=0 OR NEW.expires_at<=transaction_timestamp() THEN
      RAISE EXCEPTION 'G11_POINTS_EARN_AMOUNT' USING ERRCODE='23514';
    END IF;
  ELSIF NEW.kind='REFERRAL' THEN
    SELECT * INTO claim FROM g11_referral_claims WHERE shop_id=NEW.shop_id
      AND qualifying_invoice_id=NEW.source_invoice_id;
    IF claim.id IS NULL OR claim.referrer_customer_id<>NEW.customer_id
       OR NEW.points_delta<>p.referral_bonus_points OR NEW.points_delta<=0
       OR NEW.expires_at<=transaction_timestamp() THEN
      RAISE EXCEPTION 'G11_REFERRAL_REWARD_INVALID' USING ERRCODE='23514';
    END IF;
  ELSIF NEW.kind IN ('REDEEM','EXPIRE','REVERSE_EARN','RESTORE_REDEEM') THEN
    SELECT * INTO src FROM g11_points_events WHERE shop_id=NEW.shop_id
      AND id=NEW.source_event_id;
    IF src.id IS NULL OR src.customer_id<>NEW.customer_id THEN
      RAISE EXCEPTION 'G11_POINTS_SOURCE_SCOPE' USING ERRCODE='23514';
    END IF;
    IF NEW.kind IN ('REDEEM','EXPIRE','REVERSE_EARN') AND
       src.kind NOT IN ('EARN','REFERRAL','RESTORE_REDEEM') THEN
      RAISE EXCEPTION 'G11_POINTS_SOURCE_KIND' USING ERRCODE='23514';
    END IF;
    IF NEW.kind='REDEEM' THEN
      IF i.customer_id<>NEW.customer_id OR i.discount_mode<>'FIXED'
        OR NEW.redeem_minor_per_point<>p.redeem_minor_per_point
        OR src.expires_at<=transaction_timestamp() THEN
        RAISE EXCEPTION 'G11_POINTS_REDEEM_INVOICE' USING ERRCODE='23514';
      END IF;
    ELSIF NEW.kind='EXPIRE' THEN
      IF src.expires_at>transaction_timestamp() OR NEW.source_invoice_id IS NOT NULL THEN
        RAISE EXCEPTION 'G11_POINTS_NOT_EXPIRED' USING ERRCODE='23514';
      END IF;
    ELSIF NEW.kind='REVERSE_EARN' THEN
      IF src.kind NOT IN ('EARN','REFERRAL') OR NEW.source_invoice_id IS DISTINCT FROM src.source_invoice_id
        OR i.status NOT IN ('VOIDED','REFUNDED') OR
        (i.status='REFUNDED' AND NOT EXISTS(
          SELECT 1 FROM refund_records rr WHERE rr.shop_id=NEW.shop_id
            AND rr.invoice_id=NEW.source_invoice_id)) OR
        (i.status='VOIDED' AND NOT EXISTS(
          SELECT 1 FROM audit_events a WHERE a.shop_id=NEW.shop_id
            AND a.target_id=NEW.source_invoice_id AND a.action='BILL_VOIDED')) OR
        NEW.points_delta<>(-src.points_delta-
          COALESCE((SELECT sum(e.points_delta) FROM g11_points_events e
            WHERE e.shop_id=NEW.shop_id AND e.source_event_id=src.id
              AND e.kind='EXPIRE'),0)) THEN
        RAISE EXCEPTION 'G11_POINTS_REVERSAL_EVIDENCE' USING ERRCODE='23514';
      END IF;
    ELSE
      IF src.kind<>'REDEEM' OR NEW.source_invoice_id IS DISTINCT FROM src.source_invoice_id
        OR i.status NOT IN ('VOIDED','REFUNDED') OR NEW.points_delta<>-src.points_delta
        OR (i.status='REFUNDED' AND NOT EXISTS(
          SELECT 1 FROM refund_records rr WHERE rr.shop_id=NEW.shop_id
            AND rr.invoice_id=NEW.source_invoice_id)) OR
        (i.status='VOIDED' AND NOT EXISTS(
          SELECT 1 FROM audit_events a WHERE a.shop_id=NEW.shop_id
            AND a.target_id=NEW.source_invoice_id AND a.action='BILL_VOIDED')) OR
        NEW.expires_at IS DISTINCT FROM (SELECT expires_at FROM g11_points_events
          WHERE shop_id=NEW.shop_id AND id=src.source_event_id) THEN
        RAISE EXCEPTION 'G11_POINTS_RESTORE_EVIDENCE' USING ERRCODE='23514';
      END IF;
    END IF;
    IF NEW.kind IN ('REDEEM','EXPIRE') THEN
      SELECT src.points_delta+COALESCE(SUM(d.points_delta),0)::bigint INTO remaining
       FROM g11_points_events d WHERE d.shop_id=NEW.shop_id
          AND d.source_event_id=src.id AND d.kind IN ('REDEEM','EXPIRE','REVERSE_EARN');
      IF remaining+NEW.points_delta<0 OR NEW.points_delta>=0 THEN
        RAISE EXCEPTION 'G11_POINTS_OVERDRAW' USING ERRCODE='23514';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END $guard$;
REVOKE ALL ON FUNCTION g11_points_insert_guard() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER g11_points_insert_proof BEFORE INSERT ON g11_points_events
  FOR EACH ROW EXECUTE FUNCTION g11_points_insert_guard();

-- Enforce that the ENTIRE redeemed points allocation equals the invoice's
-- frozen financial discount, once the existing checkout transaction completes.
CREATE FUNCTION g11_points_redemption_complete() RETURNS trigger LANGUAGE plpgsql AS $check$
DECLARE amount NUMERIC; invoice_discount BIGINT;
BEGIN
  IF NEW.kind='REDEEM' THEN
    SELECT COALESCE(SUM(-points_delta::numeric*redeem_minor_per_point),0)
      INTO amount FROM g11_points_events
      WHERE shop_id=NEW.shop_id AND source_invoice_id=NEW.source_invoice_id AND kind='REDEEM';
    SELECT discount_minor INTO invoice_discount FROM invoices WHERE shop_id=NEW.shop_id AND id=NEW.source_invoice_id;
    IF amount<>invoice_discount THEN
      RAISE EXCEPTION 'G11_REDEEM_DISCOUNT_MISMATCH' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NULL;
END $check$;
REVOKE ALL ON FUNCTION g11_points_redemption_complete() FROM PUBLIC,ozzyl_app;
CREATE CONSTRAINT TRIGGER g11_points_redeem_matches_invoice AFTER INSERT ON g11_points_events
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION g11_points_redemption_complete();

CREATE FUNCTION g11_referral_claim_guard() RETURNS trigger LANGUAGE plpgsql AS $claim$
DECLARE invoice RECORD; ref RECORD; buyer RECORD; rule RECORD;
BEGIN
  SELECT customer_id,status,total_minor,paid_minor INTO invoice FROM invoices
    WHERE shop_id=NEW.shop_id AND id=NEW.qualifying_invoice_id FOR UPDATE;
  SELECT phone,active INTO ref FROM customers
    WHERE shop_id=NEW.shop_id AND id=NEW.referrer_customer_id;
  SELECT phone,active INTO buyer FROM customers
    WHERE shop_id=NEW.shop_id AND id=NEW.referred_customer_id;
  SELECT enabled,referral_min_invoice_minor INTO rule FROM g11_loyalty_policies
    WHERE shop_id=NEW.shop_id FOR SHARE;
  IF NOT rule.enabled OR NOT ref.active OR NOT buyer.active OR ref.phone=buyer.phone
    OR invoice.customer_id IS DISTINCT FROM NEW.referred_customer_id OR invoice.status<>'POSTED'
    OR invoice.paid_minor<>invoice.total_minor OR invoice.total_minor<rule.referral_min_invoice_minor
    OR NOT EXISTS(SELECT 1 FROM g11_referral_codes WHERE shop_id=NEW.shop_id
      AND customer_id=NEW.referrer_customer_id AND code=NEW.referral_code)
    OR EXISTS(SELECT 1 FROM invoices WHERE shop_id=NEW.shop_id
      AND customer_id=NEW.referred_customer_id AND id<>NEW.qualifying_invoice_id)
    OR NOT EXISTS(SELECT 1 FROM invoices WHERE shop_id=NEW.shop_id
      AND customer_id=NEW.referrer_customer_id AND status='POSTED'
      AND id<>NEW.qualifying_invoice_id) THEN
    RAISE EXCEPTION 'G11_REFERRAL_NOT_QUALIFIED' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $claim$;
REVOKE ALL ON FUNCTION g11_referral_claim_guard() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER g11_referral_claim_proof BEFORE INSERT ON g11_referral_claims
  FOR EACH ROW EXECUTE FUNCTION g11_referral_claim_guard();

-- App role can never UPDATE/DELETE immutable event evidence.
REVOKE ALL ON g11_loyalty_policies,g11_customer_memberships,g11_customer_membership_events,
  g11_points_accounts,g11_points_events,g11_referral_codes,g11_referral_claims FROM PUBLIC,ozzyl_app;
GRANT SELECT,INSERT ON g11_loyalty_policies TO ozzyl_app;
GRANT UPDATE(enabled,earn_unit_minor,redeem_minor_per_point,referral_bonus_points,
  referral_min_invoice_minor,expiry_days,updated_by,updated_at) ON g11_loyalty_policies TO ozzyl_app;
GRANT SELECT,INSERT ON g11_customer_memberships TO ozzyl_app;
GRANT UPDATE(tier,customer_group,points_multiplier_bps,tier_discount_bps,changed_by,changed_at)
  ON g11_customer_memberships TO ozzyl_app;
GRANT SELECT,INSERT ON g11_customer_membership_events,g11_points_accounts,
  g11_referral_codes,g11_referral_claims,g11_points_events TO ozzyl_app;
-- PostgreSQL SELECT ... FOR UPDATE needs UPDATE privilege. Grant ONLY the
-- nonfinancial timestamp column on an immutable lock anchor; trigger
-- rejects actual changes. No UPDATE/DELETE on the financial events.
GRANT UPDATE(created_at) ON g11_points_accounts TO ozzyl_app;

-- Independent fail-closed protection: disabling the HTTP loyalty flag after
-- selling rewards may never allow an ordinary refund/void to strand points.
-- Deferral lets the existing financial transaction write its immutable
-- compensation events before the invoice status change commits.
CREATE FUNCTION g11_loyalty_closed_invoice_guard() RETURNS trigger
LANGUAGE plpgsql AS $closed$
BEGIN
  IF NEW.status NOT IN ('VOIDED','REFUNDED') OR
     NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;
  IF EXISTS(
    SELECT 1 FROM g11_points_events original
     WHERE original.shop_id=NEW.shop_id AND original.source_invoice_id=NEW.id
       AND original.kind IN ('EARN','REFERRAL','REDEEM')
       AND NOT EXISTS(
         SELECT 1 FROM g11_points_events reversal
          WHERE reversal.shop_id=original.shop_id
            AND reversal.customer_id=original.customer_id
            AND reversal.source_invoice_id=NEW.id
            AND reversal.source_event_id=original.id
            AND reversal.kind=CASE WHEN original.kind='REDEEM'
              THEN 'RESTORE_REDEEM' ELSE 'REVERSE_EARN' END
       )
  ) THEN
    RAISE EXCEPTION 'G11_LOYALTY_CLOSED_WITHOUT_FULL_REVERSAL'
      USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $closed$;
REVOKE ALL ON FUNCTION g11_loyalty_closed_invoice_guard() FROM PUBLIC,ozzyl_app;
CREATE CONSTRAINT TRIGGER g11_loyalty_closed_invoice_requires_compensation
  AFTER UPDATE OF status ON invoices
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (OLD.status IS DISTINCT FROM NEW.status AND
        NEW.status IN ('VOIDED','REFUNDED'))
  EXECUTE FUNCTION g11_loyalty_closed_invoice_guard();
