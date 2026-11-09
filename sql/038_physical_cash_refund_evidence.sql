-- 038: physical cash refund evidence, additive after certified G03 source guard 037.
-- A refund_records row is recorded-only and NEVER a drawer/payment outflow by itself.
ALTER TABLE refund_records ADD CONSTRAINT refund_records_drawer_identity UNIQUE(shop_id,id);

CREATE TABLE cash_refund_payouts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id),
  refund_record_id UUID NOT NULL,
  shift_id UUID NOT NULL,
  cashier_user_id UUID NOT NULL,
  owner_user_id UUID NOT NULL REFERENCES users(id),
  amount_minor BIGINT NOT NULL CHECK(amount_minor BETWEEN 1 AND 9007199254740991),
  method TEXT NOT NULL DEFAULT 'CASH' CHECK(method='CASH'),
  reason TEXT NOT NULL CHECK(length(btrim(reason)) BETWEEN 5 AND 300),
  reference TEXT CHECK(reference IS NULL OR length(btrim(reference)) BETWEEN 1 AND 120),
  physically_disbursed_at TIMESTAMPTZ NOT NULL,
  FOREIGN KEY(shop_id,refund_record_id) REFERENCES refund_records(shop_id,id),
  FOREIGN KEY(shop_id,shift_id,cashier_user_id)
    REFERENCES cash_shifts(shop_id,id,cashier_user_id),
  -- The payout is inserted first; the source-verified drawer event MUST exist at COMMIT.
  FOREIGN KEY(shop_id,id) REFERENCES cash_drawer_events(shop_id,id)
    DEFERRABLE INITIALLY DEFERRED,
  UNIQUE(shop_id,id), UNIQUE(shop_id,refund_record_id)
);
CREATE INDEX cash_refund_payouts_shift_date
  ON cash_refund_payouts(shop_id,shift_id,physically_disbursed_at,id);

ALTER TABLE cash_refund_payouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE cash_refund_payouts FORCE ROW LEVEL SECURITY;
CREATE POLICY cash_refund_payouts_shop ON cash_refund_payouts FOR ALL
 USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON cash_refund_payouts FROM PUBLIC,ozzyl_app;
GRANT SELECT ON cash_refund_payouts TO ozzyl_app;
-- No direct INSERT/UPDATE/DELETE for app. A narrowly validated SECURITY DEFINER
-- function performs both evidence inserts; API separately authenticates its owner.
CREATE FUNCTION cash_refund_payout_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 RAISE EXCEPTION 'Physical cash refund payout evidence is immutable' USING ERRCODE='23514';
END $$;
CREATE TRIGGER cash_refund_payout_no_edit BEFORE UPDATE OR DELETE ON cash_refund_payouts
 FOR EACH ROW EXECUTE FUNCTION cash_refund_payout_immutable();

-- A privileged maintenance writer cannot change the original recorded source
-- AFTER it has been physically disbursed. Older non-paid refund history untouched.
CREATE FUNCTION cash_refund_source_snapshot_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM cash_refund_payouts WHERE shop_id=OLD.shop_id AND refund_record_id=OLD.id)
 THEN RAISE EXCEPTION 'Physically disbursed refund source is immutable' USING ERRCODE='23514';
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER cash_refund_source_paid_immutable BEFORE UPDATE OR DELETE ON refund_records
 FOR EACH ROW EXECUTE FUNCTION cash_refund_source_snapshot_guard();

-- Replace 037 function ONLY through this forward migration. All 037 sale/
-- collection and manual adjustment checks are preserved unchanged.
CREATE OR REPLACE FUNCTION cash_drawer_verify_source() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  source_payment RECORD;
  actor_role TEXT;
  payout RECORD;
BEGIN
  IF NEW.event_kind IN ('CASH_SALE','CASH_COLLECTION') THEN
    SELECT p.method,p.amount_minor,p.received_by,
           i.cashier_user_id,i.tracked_order
      INTO source_payment
      FROM invoice_payments p
      JOIN invoices i ON i.shop_id=p.shop_id AND i.id=p.invoice_id
      WHERE p.shop_id=NEW.shop_id AND p.id=NEW.invoice_payment_id;
    IF NOT FOUND OR source_payment.method IS DISTINCT FROM 'CASH'
      OR source_payment.amount_minor IS DISTINCT FROM NEW.amount_minor
      OR COALESCE(source_payment.received_by,source_payment.cashier_user_id)
           IS DISTINCT FROM NEW.cashier_user_id
      OR (NEW.event_kind='CASH_SALE' AND source_payment.tracked_order IS DISTINCT FROM FALSE)
      OR (NEW.event_kind='CASH_COLLECTION' AND source_payment.tracked_order IS DISTINCT FROM TRUE)
    THEN
      RAISE EXCEPTION 'Cash drawer event does not match original cash payment evidence'
        USING ERRCODE='23514';
    END IF;
  ELSIF NEW.event_kind IN ('CASH_TOPUP','CASH_PAID_OUT') THEN
    SELECT m.role INTO actor_role FROM memberships m
      WHERE m.shop_id=NEW.shop_id AND m.user_id=NEW.actor_user_id
        AND m.active=true AND m.invite_revoked_at IS NULL;
    IF actor_role IS DISTINCT FROM 'OWNER' THEN
      RAISE EXCEPTION 'Manual cash drawer adjustment requires active shop owner'
        USING ERRCODE='23514';
    END IF;
  ELSIF NEW.event_kind='CASH_REFUND' THEN
    SELECT p.shift_id,p.cashier_user_id,p.owner_user_id,p.amount_minor,
           p.method,p.reason,p.reference,p.physically_disbursed_at,
           r.amount_minor AS original_minor,r.method AS original_method,
           r.recorded_only
      INTO payout
      FROM cash_refund_payouts p
      JOIN refund_records r ON r.shop_id=p.shop_id AND r.id=p.refund_record_id
      WHERE p.shop_id=NEW.shop_id AND p.id=NEW.id;
    IF NOT FOUND OR payout.shift_id IS DISTINCT FROM NEW.shift_id
      OR payout.cashier_user_id IS DISTINCT FROM NEW.cashier_user_id
      OR payout.owner_user_id IS DISTINCT FROM NEW.actor_user_id
      OR payout.method IS DISTINCT FROM 'CASH'
      OR payout.original_method IS DISTINCT FROM 'CASH'
      OR payout.recorded_only IS DISTINCT FROM TRUE
      OR payout.amount_minor IS DISTINCT FROM NEW.amount_minor
      OR payout.original_minor IS DISTINCT FROM NEW.amount_minor
      OR payout.reason IS DISTINCT FROM NEW.reason
      OR payout.reference IS DISTINCT FROM NEW.reference
      OR payout.physically_disbursed_at IS DISTINCT FROM NEW.recorded_at
      OR NEW.invoice_payment_id IS NOT NULL
    THEN
      RAISE EXCEPTION 'Cash refund drawer event requires matching physical payout evidence'
        USING ERRCODE='23514';
    END IF;
    SELECT m.role INTO actor_role FROM memberships m
      WHERE m.shop_id=NEW.shop_id AND m.user_id=NEW.actor_user_id
        AND m.active=true AND m.invite_revoked_at IS NULL;
    IF actor_role IS DISTINCT FROM 'OWNER' THEN
      RAISE EXCEPTION 'Physical cash refund requires active shop owner'
        USING ERRCODE='23514';
    END IF;
  ELSE
    RAISE EXCEPTION 'Unknown cash drawer source' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;

-- Privileged executor is a NOLOGIN group role, never granted to ozzyl_app.
-- The independently provisioned, isolated executor login inherits only the
-- limited permissions below. Its credentials must not be shared with the
-- generic application DB connection or exposed to SQL run as ozzyl_app.
DO $role$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ozzyl_cash_refund_executor') THEN
    CREATE ROLE ozzyl_cash_refund_executor NOLOGIN NOSUPERUSER NOCREATEDB
      NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  END IF;
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ozzyl_cash_refund_executor'
    AND (rolcanlogin OR rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb))
    OR pg_has_role('ozzyl_app','ozzyl_cash_refund_executor','MEMBER') THEN
    RAISE EXCEPTION 'Unsafe cash refund executor role configuration' USING ERRCODE='42501';
  END IF;
END $role$;
REVOKE ALL ON cash_refund_payouts FROM ozzyl_cash_refund_executor;
GRANT USAGE ON SCHEMA public TO ozzyl_cash_refund_executor;
-- No direct memberships/shops read or write: a definer checks and locks the
-- authenticated Owner within the *same* transaction without giving the login
-- membership UPDATE privileges merely to acquire a row lock.
GRANT SELECT,INSERT ON idempotency_keys TO ozzyl_cash_refund_executor;
GRANT UPDATE(response_json) ON idempotency_keys TO ozzyl_cash_refund_executor;

-- Owner/membership lock is retained until COMMIT, before idempotency/payout.
-- Only the isolated executor connection may call this privileged authorization
-- function; generic SQL using ozzyl_app cannot forge an actor/tenant GUC.
CREATE FUNCTION assert_cash_refund_owner(p_shop UUID,p_actor UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $refauth$
DECLARE v_valid BOOLEAN;
BEGIN
  IF p_shop IS NULL OR NULLIF(current_setting('app.shop_id',true),'')::uuid
      IS DISTINCT FROM p_shop THEN
    RAISE EXCEPTION 'Shop scope required' USING ERRCODE='42501';
  END IF;
  SELECT m.role='OWNER' AND m.active=true AND m.invite_revoked_at IS NULL
      AND s.subscription_disabled_at IS NULL
      AND (s.subscription_mode='ONGOING' OR s.active_until>now())
    INTO v_valid FROM memberships m JOIN shops s ON s.id=m.shop_id
    WHERE m.shop_id=p_shop AND m.user_id=p_actor
    FOR SHARE OF m,s;
  IF v_valid IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'Active shop owner required' USING ERRCODE='42501';
  END IF;
END $refauth$;
REVOKE ALL ON FUNCTION assert_cash_refund_owner(UUID,UUID) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION assert_cash_refund_owner(UUID,UUID)
  TO ozzyl_cash_refund_executor;

-- This function is called inside ONE dedicated executor connection transaction,
-- which also contains the membership lock, idempotency and final response.
-- Lock order: shop membership -> original refund row -> target OPEN shift.
-- Closing-shift and alternative refund attempts serialize on those rows.
CREATE FUNCTION confirm_physical_cash_refund(
  p_shop UUID,p_refund UUID,p_shift UUID,p_actor UUID,p_amount BIGINT,
  p_reason TEXT,p_reference TEXT
) RETURNS TABLE(payout_id UUID,event_id UUID,paid_at TIMESTAMPTZ)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE
  v_refund RECORD;
  v_shift RECORD;
  v_id UUID:=gen_random_uuid();
  v_paid_at TIMESTAMPTZ;
  v_balance NUMERIC;
BEGIN
  IF p_shop IS NULL OR NULLIF(current_setting('app.shop_id',true),'')::uuid IS DISTINCT FROM p_shop THEN
    RAISE EXCEPTION 'Shop scope required' USING ERRCODE='42501';
  END IF;
  IF NOT EXISTS(
    SELECT 1 FROM memberships m JOIN shops s ON s.id=m.shop_id
    WHERE m.shop_id=p_shop AND m.user_id=p_actor AND m.role='OWNER'
      AND m.active=true AND m.invite_revoked_at IS NULL
      AND s.subscription_disabled_at IS NULL
      AND (s.subscription_mode='ONGOING' OR s.active_until>now())
  ) THEN RAISE EXCEPTION 'Active shop owner required' USING ERRCODE='42501'; END IF;
  IF p_amount IS NULL OR p_amount<=0 OR p_amount>9007199254740991
     OR p_reason IS NULL OR char_length(btrim(p_reason)) NOT BETWEEN 5 AND 300
     OR (p_reference IS NOT NULL AND char_length(btrim(p_reference)) NOT BETWEEN 1 AND 120)
  THEN RAISE EXCEPTION 'Invalid physical refund request' USING ERRCODE='23514'; END IF;

  SELECT r.amount_minor,r.method,r.recorded_only,r.invoice_id,
         r.partial_return_id,i.status AS invoice_status
    INTO v_refund
    FROM refund_records r
    JOIN invoices i ON i.shop_id=r.shop_id AND i.id=r.invoice_id
    WHERE r.shop_id=p_shop AND r.id=p_refund FOR UPDATE OF r;
  IF NOT FOUND OR v_refund.recorded_only IS DISTINCT FROM TRUE
    OR v_refund.method IS DISTINCT FROM 'CASH'
    OR (v_refund.invoice_status IS DISTINCT FROM 'REFUNDED' AND v_refund.partial_return_id IS NULL)
  THEN RAISE EXCEPTION 'Eligible recorded CASH refund not found' USING ERRCODE='23514'; END IF;
  IF p_amount IS DISTINCT FROM v_refund.amount_minor THEN
    RAISE EXCEPTION 'Partial or excess physical payout is unsupported' USING ERRCODE='23514';
  END IF;
  IF EXISTS(SELECT 1 FROM cash_refund_payouts WHERE shop_id=p_shop AND refund_record_id=p_refund)
  THEN RAISE EXCEPTION 'Refund was already physically disbursed' USING ERRCODE='23505'; END IF;

  SELECT id,cashier_user_id,opening_float_minor,status INTO v_shift
    FROM cash_shifts WHERE shop_id=p_shop AND id=p_shift FOR UPDATE;
  IF NOT FOUND OR v_shift.status IS DISTINCT FROM 'OPEN' THEN
    RAISE EXCEPTION 'Target physical cash shift is not OPEN' USING ERRCODE='23514';
  END IF;
  SELECT v_shift.opening_float_minor::numeric+
    COALESCE(SUM(CASE
      WHEN event_kind IN ('CASH_SALE','CASH_COLLECTION','CASH_TOPUP') THEN amount_minor::numeric
      WHEN event_kind IN ('CASH_PAID_OUT','CASH_REFUND') THEN -amount_minor::numeric
      ELSE 0 END),0)
   INTO v_balance FROM cash_drawer_events WHERE shop_id=p_shop AND shift_id=p_shift;
  IF v_balance<p_amount OR v_balance>9007199254740991 THEN
    RAISE EXCEPTION 'Insufficient or invalid expected drawer cash' USING ERRCODE='23514';
  END IF;

  v_paid_at:=clock_timestamp();
  INSERT INTO cash_refund_payouts(
    id,shop_id,refund_record_id,shift_id,cashier_user_id,owner_user_id,
    amount_minor,method,reason,reference,physically_disbursed_at)
  VALUES(v_id,p_shop,p_refund,p_shift,v_shift.cashier_user_id,p_actor,
    p_amount,'CASH',btrim(p_reason),NULLIF(btrim(p_reference),''),
    v_paid_at);
  INSERT INTO cash_drawer_events(
    id,shop_id,shift_id,cashier_user_id,actor_user_id,
    event_kind,amount_minor,reason,reference,recorded_at)
  VALUES(v_id,p_shop,p_shift,v_shift.cashier_user_id,p_actor,
    'CASH_REFUND',p_amount,btrim(p_reason),NULLIF(btrim(p_reference),''),v_paid_at);
  INSERT INTO audit_events(shop_id,user_id,action,target_id,detail)
  VALUES(p_shop,p_actor,'CASH_REFUND_PHYSICALLY_DISBURSED',v_id,
    jsonb_build_object('refundRecordId',p_refund,'shiftId',p_shift,
      'amountMinor',p_amount::text,'method','CASH',
      'originalRefundRecordedOnly',true,'bankEffect',false,'expenseEffect',false));
  RETURN QUERY SELECT v_id,v_id,v_paid_at;
END $$;
REVOKE ALL ON FUNCTION confirm_physical_cash_refund(
 UUID,UUID,UUID,UUID,BIGINT,TEXT,TEXT) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION confirm_physical_cash_refund(
 UUID,UUID,UUID,UUID,BIGINT,TEXT,TEXT) TO ozzyl_cash_refund_executor;
