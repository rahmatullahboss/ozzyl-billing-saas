-- AGENT 3 QA-ONLY successor after existing 110 canonical candidates.
-- Original invoice_payments + cash_drawer_events ONLY. No competing cash ledger.
-- Requires full original payment-correction pair, 038 drawer guard and G16 shift authority.
-- Never admit to production without A00 historical-collision/role/merchant acceptance.
ALTER TABLE public.invoice_payments ADD COLUMN g16_cash_correction_shift_id uuid;
ALTER TABLE public.invoice_payments ADD CONSTRAINT g16_cash_correction_shift_fk
 FOREIGN KEY(shop_id,g16_cash_correction_shift_id) REFERENCES public.cash_shifts(shop_id,id);
ALTER TABLE public.invoice_payments DROP CONSTRAINT invoice_payments_amount_minor_check;
ALTER TABLE public.invoice_payments ADD CONSTRAINT invoice_payments_amount_minor_check CHECK(
 (amount_minor>=0 AND g16_correction_source_payment_id IS NULL AND g16_correction_review_id IS NULL
   AND g16_correction_paired_payment_id IS NULL AND g16_cash_correction_shift_id IS NULL)
 OR (amount_minor<0 AND g16_correction_source_payment_id IS NOT NULL
   AND g16_correction_review_id IS NOT NULL AND g16_correction_paired_payment_id IS NULL AND
   ((method IN('MANUAL_BANK','MANUAL_MOBILE') AND g16_cash_correction_shift_id IS NULL)
    OR (method='CASH' AND g16_cash_correction_shift_id IS NOT NULL)))
 OR (amount_minor>0 AND g16_correction_source_payment_id IS NULL AND g16_correction_review_id IS NULL
   AND g16_correction_paired_payment_id IS NOT NULL AND
   ((method IN('MANUAL_BANK','MANUAL_MOBILE') AND g16_cash_correction_shift_id IS NULL)
    OR (method='CASH' AND g16_cash_correction_shift_id IS NOT NULL)))
);
CREATE OR REPLACE FUNCTION public.g16_correction_payment_insert_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
BEGIN
 IF NEW.g16_correction_paired_payment_id IS NOT NULL THEN
  IF current_user<>'ozzyl_g16_correction_writer' OR NEW.amount_minor<=0 OR
    NEW.g16_correction_source_payment_id IS NOT NULL OR NEW.g16_correction_review_id IS NOT NULL OR
    NOT ((NEW.method IN('MANUAL_BANK','MANUAL_MOBILE') AND NEW.g16_cash_correction_shift_id IS NULL)
      OR (NEW.method='CASH' AND NEW.g16_cash_correction_shift_id IS NOT NULL))
  THEN RAISE EXCEPTION 'G16_RECLASS_PAIRED_WRITER_REQUIRED' USING ERRCODE='42501'; END IF;
 ELSIF NEW.g16_correction_source_payment_id IS NOT NULL OR NEW.g16_correction_review_id IS NOT NULL
   OR NEW.amount_minor<0 THEN
  IF current_user<>'ozzyl_g16_correction_writer' OR NEW.amount_minor>=0 OR
     NEW.g16_correction_source_payment_id IS NULL OR NEW.g16_correction_review_id IS NULL OR
     NOT ((NEW.method IN('MANUAL_BANK','MANUAL_MOBILE') AND NEW.g16_cash_correction_shift_id IS NULL)
       OR (NEW.method='CASH' AND NEW.g16_cash_correction_shift_id IS NOT NULL))
  THEN RAISE EXCEPTION 'G16_CORRECTION_RESTRICTED_WRITER_REQUIRED' USING ERRCODE='42501'; END IF;
 ELSIF NEW.g16_cash_correction_shift_id IS NOT NULL THEN
  RAISE EXCEPTION 'G16_CASH_CORRECTION_ORIGINAL_WRITER_REQUIRED' USING ERRCODE='42501';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.g16_correction_payment_insert_guard() FROM PUBLIC;

-- One correction event is an ACCOUNTING DE-ATTRIBUTION OF A WRONG CASH RECEIPT,
-- not a cash payout. The signed original invoice payment remains the only money journal.
ALTER TABLE public.cash_drawer_events DROP CONSTRAINT cash_drawer_events_event_kind_check;
ALTER TABLE public.cash_drawer_events ADD CONSTRAINT cash_drawer_events_event_kind_check CHECK(
 event_kind IN('CASH_SALE','CASH_COLLECTION','CASH_RECORD_CORRECTION','CASH_REFUND','CASH_PAID_OUT','CASH_TOPUP'));
ALTER TABLE public.cash_drawer_events DROP CONSTRAINT cash_drawer_events_check;
ALTER TABLE public.cash_drawer_events ADD CONSTRAINT cash_drawer_events_check CHECK(
 (event_kind IN('CASH_SALE','CASH_COLLECTION') AND invoice_payment_id IS NOT NULL AND reason IS NULL)
 OR (event_kind='CASH_RECORD_CORRECTION' AND invoice_payment_id IS NOT NULL AND reason IS NOT NULL)
 OR (event_kind IN('CASH_REFUND','CASH_PAID_OUT','CASH_TOPUP') AND invoice_payment_id IS NULL AND reason IS NOT NULL));

GRANT SELECT,INSERT ON public.cash_drawer_events TO ozzyl_g16_correction_writer;
GRANT SELECT ON public.cash_shifts TO ozzyl_g16_correction_writer;
-- PostgreSQL FOR UPDATE also requires a column-level UPDATE privilege; the
-- existing ACTIVE g16_original_shift_authority trigger still blocks mutations
-- by this independent NOLOGIN correction role.
GRANT UPDATE(status) ON public.cash_shifts TO ozzyl_g16_correction_writer;

-- A cash correction or reclassed cash receipt MUST have exactly one signed
-- original drawer counterpart at COMMIT. Not an optional best-effort side effect.
CREATE FUNCTION public.g16_cash_correction_commit_guard() RETURNS trigger
 LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
BEGIN
 IF NEW.g16_cash_correction_shift_id IS NOT NULL AND
   NOT EXISTS(SELECT 1 FROM public.cash_drawer_events d
     WHERE d.shop_id=NEW.shop_id AND d.shift_id=NEW.g16_cash_correction_shift_id
     AND d.invoice_payment_id=NEW.id AND d.amount_minor=abs(NEW.amount_minor)
     AND d.event_kind=CASE WHEN NEW.amount_minor<0 THEN 'CASH_RECORD_CORRECTION' ELSE 'CASH_COLLECTION' END)
 THEN RAISE EXCEPTION 'G16_CASH_CORRECTION_DRAWER_EVIDENCE_MISSING' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER g16_cash_correction_requires_drawer
 AFTER INSERT ON public.invoice_payments DEFERRABLE INITIALLY DEFERRED
 FOR EACH ROW EXECUTE FUNCTION public.g16_cash_correction_commit_guard();
REVOKE ALL ON FUNCTION public.g16_cash_correction_commit_guard() FROM PUBLIC;

-- Extend the EXISTING 038 source guard without weakening other branches.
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
  ELSIF NEW.event_kind='CASH_RECORD_CORRECTION' THEN
    SELECT p.method,p.amount_minor,p.received_by,p.collected_branch_id,p.g16_cash_correction_shift_id,
      p.g16_correction_review_id,p.g16_correction_source_payment_id,
      src.method AS source_method,src.amount_minor AS source_minor,
      src.collected_branch_id AS source_branch,src.received_by AS source_cashier
    INTO source_payment
    FROM public.invoice_payments p
    JOIN public.invoice_payments src ON src.shop_id=p.shop_id
      AND src.id=p.g16_correction_source_payment_id AND src.invoice_id=p.invoice_id
    WHERE p.shop_id=NEW.shop_id AND p.id=NEW.invoice_payment_id;
    IF current_user<>'ozzyl_g16_correction_writer' OR NOT FOUND
      OR source_payment.method IS DISTINCT FROM 'CASH'
      OR source_payment.amount_minor IS DISTINCT FROM -NEW.amount_minor
      OR source_payment.received_by IS DISTINCT FROM NEW.actor_user_id
      OR source_payment.collected_branch_id IS DISTINCT FROM NEW.branch_id
      OR source_payment.g16_cash_correction_shift_id IS DISTINCT FROM NEW.shift_id
      OR source_payment.g16_correction_review_id IS NULL
      OR source_payment.source_method IS DISTINCT FROM 'CASH'
      OR source_payment.source_minor<=0
      OR source_payment.source_branch IS DISTINCT FROM NEW.branch_id
      OR source_payment.source_cashier IS DISTINCT FROM NEW.cashier_user_id
      OR NOT EXISTS(SELECT 1 FROM public.cash_drawer_events original
        WHERE original.shop_id=NEW.shop_id
        AND original.invoice_payment_id=source_payment.g16_correction_source_payment_id
        AND original.shift_id=NEW.shift_id AND original.cashier_user_id=NEW.cashier_user_id
        AND original.branch_id=NEW.branch_id
        AND original.event_kind='CASH_COLLECTION'
        AND original.amount_minor=source_payment.source_minor)
    THEN
      RAISE EXCEPTION 'G16_CASH_CORRECTION_ORIGINAL_DRAWER_MISMATCH' USING ERRCODE='23514';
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

-- Existing restricted G16 shift closer must net correction evidence.
CREATE OR REPLACE FUNCTION public.g16_close_original_cash_shift(p_shop uuid,p_shift uuid,p_actor uuid,p_session text,p_role text,
 p_counted bigint,p_note text,p_receiver uuid)
 RETURNS TABLE(closed_at timestamptz,expected_minor bigint,variance_minor bigint,collected_minor bigint,refunds_minor bigint,paid_out_minor bigint,topup_minor bigint,event_count bigint)
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE s record; ct numeric; rt numeric; pt numeric; tt numeric; expected numeric; n bigint; closed_time timestamptz;
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 THEN RAISE EXCEPTION 'G16_SHIFT_CONTEXT_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,p_role,false);
 PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_SHIFT_NOT_ACTIVE' USING ERRCODE='23514'; END IF;
 SELECT * INTO s FROM public.cash_shifts h WHERE h.shop_id=p_shop AND h.id=p_shift FOR UPDATE;
 IF NOT FOUND OR s.status<>'OPEN' OR s.branch_id IS NULL THEN RAISE EXCEPTION 'G16_SHIFT_SOURCE_INVALID' USING ERRCODE='23514'; END IF;
 IF s.cashier_user_id<>p_actor AND p_role<>'OWNER' THEN RAISE EXCEPTION 'G16_SHIFT_ACTOR_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_lock_active_branch(p_shop,s.branch_id,p_actor,p_role);
 IF p_counted IS NULL OR p_counted NOT BETWEEN 0 AND 9007199254740991 OR p_note IS NULL
 OR char_length(btrim(p_note)) NOT BETWEEN 5 AND 300
 OR (s.cashier_user_id<>p_actor AND char_length(btrim(p_note))<8)
 THEN RAISE EXCEPTION 'G16_SHIFT_CLOSE_INPUT_INVALID' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM public.cash_drawer_events e WHERE e.shop_id=p_shop AND e.shift_id=p_shift
 AND (e.branch_id IS DISTINCT FROM s.branch_id OR e.cashier_user_id IS DISTINCT FROM s.cashier_user_id))
 THEN RAISE EXCEPTION 'G16_SHIFT_EVENT_ORIGIN_MISMATCH' USING ERRCODE='23514'; END IF;
 SELECT coalesce(sum(CASE WHEN event_kind IN('CASH_SALE','CASH_COLLECTION') THEN amount_minor
  WHEN event_kind='CASH_RECORD_CORRECTION' THEN -amount_minor ELSE 0 END),0),
 coalesce(sum(amount_minor) FILTER(WHERE event_kind='CASH_REFUND'),0),
 coalesce(sum(amount_minor) FILTER(WHERE event_kind='CASH_PAID_OUT'),0),
 coalesce(sum(amount_minor) FILTER(WHERE event_kind='CASH_TOPUP'),0),count(*)
 INTO ct,rt,pt,tt,n FROM public.cash_drawer_events e WHERE e.shop_id=p_shop AND e.shift_id=p_shift;
 expected:=s.opening_float_minor+ct+tt-rt-pt;
 IF expected NOT BETWEEN 0 AND 9007199254740991 OR greatest(ct,rt,pt,tt)>9007199254740991
 THEN RAISE EXCEPTION 'G16_SHIFT_CLOSE_TOTAL_INVALID' USING ERRCODE='23514'; END IF;
 UPDATE public.cash_shifts h SET status='CLOSED',closed_at=clock_timestamp(),closed_by=p_actor,closing_note=btrim(p_note),
 counted_cash_minor=p_counted,expected_cash_minor=expected::bigint,variance_minor=(p_counted-expected)::bigint,
 collected_cash_minor=ct::bigint,cash_refunds_minor=rt::bigint,cash_paid_out_minor=pt::bigint,cash_topups_minor=tt::bigint
 WHERE h.shop_id=p_shop AND h.id=p_shift AND h.status='OPEN' RETURNING h.closed_at INTO closed_time;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_SHIFT_CLOSE_RACE' USING ERRCODE='23514'; END IF;
 IF p_receiver IS NOT NULL THEN
   PERFORM public.g16_offer_cash_shift_handover(p_shop,p_shift,p_actor,p_session,p_role,p_receiver);
 END IF;
 RETURN QUERY SELECT closed_time,expected::bigint,(p_counted-expected)::bigint,ct::bigint,rt::bigint,pt::bigint,tt::bigint,n;
END $$;

-- Legacy owner drawer adjustment likewise reads the corrected open-shift balance.
CREATE OR REPLACE FUNCTION public.g16_adjust_original_cash_drawer(p_shop uuid,p_shift uuid,p_actor uuid,p_session text,
 p_kind text,p_amount bigint,p_reason text,p_reference text,p_key text)
 RETURNS TABLE(id uuid,recorded_at timestamptz)
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE sh record; prior record; balance numeric; new_id uuid; new_at timestamptz; cashier_role text;
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 THEN RAISE EXCEPTION 'G16_DRAWER_CONTEXT_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,'OWNER',true);
 PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_DRAWER_NOT_ACTIVE' USING ERRCODE='23514'; END IF;
 IF p_kind IS NULL OR p_kind NOT IN ('CASH_TOPUP','CASH_PAID_OUT') OR p_amount IS NULL OR p_amount NOT BETWEEN 1 AND 9007199254740991
 OR p_reason IS NULL OR char_length(btrim(p_reason)) NOT BETWEEN 5 AND 300
 OR (p_reference IS NOT NULL AND char_length(btrim(p_reference)) NOT BETWEEN 1 AND 120)
 OR p_key IS NULL OR p_key !~ '^[A-Za-z0-9_-]{16,100}$'
 THEN RAISE EXCEPTION 'G16_DRAWER_ADJUST_INPUT_INVALID' USING ERRCODE='23514'; END IF;
 SELECT s.id,s.branch_id,s.cashier_user_id,s.status,s.opening_float_minor INTO sh
 FROM public.cash_shifts s WHERE s.shop_id=p_shop AND s.id=p_shift FOR UPDATE;
 IF NOT FOUND OR sh.branch_id IS NULL THEN RAISE EXCEPTION 'G16_DRAWER_SHIFT_INVALID' USING ERRCODE='23514'; END IF;
 PERFORM public.g16_lock_active_branch(p_shop,sh.branch_id,p_actor,'OWNER');
 SELECT m.role INTO cashier_role FROM public.memberships m
 WHERE m.shop_id=p_shop AND m.user_id=sh.cashier_user_id AND m.active AND m.invite_revoked_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_DRAWER_CASHIER_REVOKED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_lock_active_branch(p_shop,sh.branch_id,sh.cashier_user_id,cashier_role);
 SELECT d.id,d.recorded_at,d.event_kind,d.amount_minor,d.reason,d.reference,d.actor_user_id INTO prior
 FROM public.cash_drawer_events d WHERE d.shop_id=p_shop AND d.shift_id=p_shift AND d.manual_adjustment_key=p_key;
 IF FOUND THEN
   IF (prior.event_kind,prior.amount_minor,prior.reason,prior.reference,prior.actor_user_id)
     IS DISTINCT FROM (p_kind,p_amount,btrim(p_reason),nullif(btrim(p_reference),''),p_actor)
   THEN RAISE EXCEPTION 'G16_DRAWER_IDEMPOTENCY_MISMATCH' USING ERRCODE='23514'; END IF;
   RETURN QUERY SELECT prior.id,prior.recorded_at; RETURN;
 END IF;
 IF sh.status<>'OPEN' THEN RAISE EXCEPTION 'G16_DRAWER_SHIFT_CLOSED' USING ERRCODE='23514'; END IF;
 SELECT sh.opening_float_minor+coalesce(sum(CASE WHEN d.event_kind IN ('CASH_SALE','CASH_COLLECTION','CASH_TOPUP') THEN d.amount_minor::numeric
 WHEN d.event_kind IN ('CASH_REFUND','CASH_PAID_OUT','CASH_RECORD_CORRECTION') THEN -d.amount_minor::numeric ELSE 0 END),0)
 INTO balance FROM public.cash_drawer_events d WHERE d.shop_id=p_shop AND d.shift_id=p_shift;
 IF balance NOT BETWEEN 0 AND 9007199254740991 OR
 (p_kind='CASH_PAID_OUT' AND balance<p_amount) OR (p_kind='CASH_TOPUP' AND balance+p_amount>9007199254740991)
 THEN RAISE EXCEPTION 'G16_DRAWER_ADJUST_BALANCE_INVALID' USING ERRCODE='23514'; END IF;
 INSERT INTO public.cash_drawer_events AS d(shop_id,shift_id,cashier_user_id,actor_user_id,event_kind,amount_minor,
 reason,reference,branch_id,manual_adjustment_key)
 VALUES(p_shop,p_shift,sh.cashier_user_id,p_actor,p_kind,p_amount,btrim(p_reason),nullif(btrim(p_reference),''),sh.branch_id,p_key)
 RETURNING d.id,d.recorded_at INTO new_id,new_at;
 RETURN QUERY SELECT new_id,new_at;
END $$;

-- True canonical original-journal settlement of a *recording error* in an
-- OPEN cash shift. Never calls external provider, records a customer payout,
-- or claims a bank/mobile transfer actually happened.
CREATE FUNCTION public.g16_post_original_cash_payment_adjustment(
 p_shop uuid,p_invoice uuid,p_source uuid,p_review uuid,p_actor uuid,p_session text,
 p_amount bigint,p_digest text,p_shift uuid,p_observed_cash bigint,p_cash_confirmed boolean)
RETURNS TABLE(reversal_payment_id uuid,replacement_payment_id uuid,drawer_event_id uuid,
 posted_at timestamptz,net_paid_minor bigint)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE inv record;origin record;rv record;sh record;v_target text;v_amount numeric;
 v_alloc numeric;v_corrected numeric;v_sum numeric;v_refund numeric;v_credit numeric;
 v_balance numeric;v_expected numeric;v_rev uuid;v_pos uuid;v_drawer uuid;
 v_time timestamptz;v_new numeric;v_direction text;
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 THEN RAISE EXCEPTION 'G16_CASH_CORRECTION_TENANT_CONTEXT_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,'OWNER',true);
 PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_CASH_CORRECTION_NOT_ACTIVE' USING ERRCODE='23514'; END IF;
 IF p_amount IS NULL OR p_amount NOT BETWEEN 1 AND 9007199254740991 OR
   p_observed_cash IS NULL OR p_observed_cash NOT BETWEEN 0 AND 9007199254740991 OR
   p_cash_confirmed IS DISTINCT FROM true OR p_digest !~ '^[a-f0-9]{64}$'
 THEN RAISE EXCEPTION 'G16_CASH_CORRECTION_ATTESTATION_REQUIRED' USING ERRCODE='23514'; END IF;

 SELECT * INTO inv FROM public.invoices i WHERE i.shop_id=p_shop AND i.id=p_invoice FOR UPDATE;
 IF NOT FOUND OR NOT inv.tracked_order OR inv.status<>'POSTED' OR inv.issue_branch_id IS NULL
 THEN RAISE EXCEPTION 'G16_CASH_CORRECTION_INVOICE_UNSAFE' USING ERRCODE='23514'; END IF;
 SELECT * INTO rv FROM public.audit_events a WHERE a.shop_id=p_shop AND a.id=p_review
   AND a.target_id=p_invoice AND a.action='ORDER_PAYMENT_CORRECTION_REVIEW_REQUESTED';
 IF NOT FOUND OR rv.user_id IS DISTINCT FROM p_actor
   OR rv.detail->>'paymentId' IS DISTINCT FROM p_source::text
   OR rv.detail->>'invoiceId' IS DISTINCT FROM p_invoice::text
   OR rv.detail->>'snapshotDigest' IS DISTINCT FROM p_digest
   OR rv.detail->>'requestedMinor' IS DISTINCT FROM p_amount::text
   OR EXISTS(SELECT 1 FROM public.audit_events a WHERE a.shop_id=p_shop AND a.target_id=p_invoice
       AND a.action='ORDER_PAYMENT_CORRECTION_REVIEW_WITHDRAWN' AND a.detail->>'reviewId'=p_review::text)
   OR EXISTS(SELECT 1 FROM public.invoice_payments p WHERE p.shop_id=p_shop AND p.g16_correction_review_id=p_review)
 THEN RAISE EXCEPTION 'G16_CASH_CORRECTION_REVIEW_INVALID_OR_USED' USING ERRCODE='23514'; END IF;

 SELECT * INTO origin FROM public.invoice_payments p WHERE p.shop_id=p_shop
   AND p.invoice_id=p_invoice AND p.id=p_source;
 IF NOT FOUND OR origin.amount_minor<=0 OR origin.g16_correction_review_id IS NOT NULL
  OR origin.g16_correction_paired_payment_id IS NOT NULL
  OR origin.method NOT IN('CASH','MANUAL_BANK','MANUAL_MOBILE')
  OR origin.collected_branch_id IS NULL OR origin.received_by IS NULL OR origin.received_at IS NULL
 THEN RAISE EXCEPTION 'G16_CASH_CORRECTION_ORIGINAL_PAYMENT_UNSAFE' USING ERRCODE='23514'; END IF;
 v_target:=rv.detail->>'targetMethod';
 IF NOT ((origin.method='CASH' AND (v_target IS NULL OR v_target IN('MANUAL_BANK','MANUAL_MOBILE')))
    OR (origin.method IN('MANUAL_BANK','MANUAL_MOBILE') AND v_target='CASH'))
 THEN RAISE EXCEPTION 'G16_CASH_CORRECTION_METHOD_UNSAFE' USING ERRCODE='23514'; END IF;

 SELECT * INTO sh FROM public.cash_shifts s WHERE s.shop_id=p_shop AND s.id=p_shift FOR UPDATE;
 IF NOT FOUND OR sh.status<>'OPEN' OR sh.branch_id IS NULL
  OR sh.branch_id IS DISTINCT FROM origin.collected_branch_id
 THEN RAISE EXCEPTION 'G16_CASH_CORRECTION_OPEN_SHIFT_REQUIRED' USING ERRCODE='23514'; END IF;
 PERFORM public.g16_lock_active_branch(p_shop,sh.branch_id,p_actor,'OWNER');
 IF origin.method='CASH' AND
  NOT EXISTS(SELECT 1 FROM public.cash_drawer_events d
   WHERE d.shop_id=p_shop AND d.shift_id=p_shift
     AND d.invoice_payment_id=p_source AND d.event_kind='CASH_COLLECTION'
     AND d.cashier_user_id=sh.cashier_user_id AND d.branch_id=sh.branch_id
     AND d.amount_minor=origin.amount_minor)
 THEN RAISE EXCEPTION 'G16_CASH_CORRECTION_SOURCE_DRAWER_MISSING' USING ERRCODE='23514'; END IF;
 IF origin.method='CASH' AND (origin.received_by IS DISTINCT FROM sh.cashier_user_id
   OR origin.received_at<sh.opened_at)
 THEN RAISE EXCEPTION 'G16_CASH_CORRECTION_SOURCE_CASHIER_OR_SHIFT_TIME_MISMATCH' USING ERRCODE='23514'; END IF;

 SELECT COALESCE(sum(a.amount_minor),0) INTO v_alloc FROM public.g16_refund_payment_allocations a
 WHERE a.shop_id=p_shop AND a.payment_id=p_source;
 SELECT COALESCE(sum(c.amount_minor),0) INTO v_corrected FROM public.invoice_payments c
 WHERE c.shop_id=p_shop AND c.g16_correction_source_payment_id=p_source;
 IF origin.amount_minor+v_corrected-v_alloc<p_amount
 THEN RAISE EXCEPTION 'G16_CASH_CORRECTION_SOURCE_EXHAUSTED' USING ERRCODE='23514'; END IF;
 SELECT COALESCE(sum(p.amount_minor),0) INTO v_sum FROM public.invoice_payments p
 WHERE p.shop_id=p_shop AND p.invoice_id=p_invoice;
 SELECT COALESCE(sum(r.amount_minor),0) INTO v_refund FROM public.refund_records r
 WHERE r.shop_id=p_shop AND r.invoice_id=p_invoice;
 SELECT COALESCE(sum(credit_minor),0) INTO v_credit FROM (
  SELECT credit_minor FROM public.invoice_order_returns WHERE shop_id=p_shop AND invoice_id=p_invoice
  UNION ALL SELECT credit_minor FROM public.invoice_order_partial_returns WHERE shop_id=p_shop AND invoice_id=p_invoice
 ) cr;
 v_new:=inv.paid_minor-CASE WHEN v_target IS NULL THEN p_amount ELSE 0 END;
 IF inv.paid_minor<>v_sum OR v_new<0 OR v_new<v_refund OR
   inv.total_minor-v_credit-v_new+v_refund<0 OR v_credit>inv.total_minor OR
   v_refund>v_credit OR EXISTS(SELECT 1 FROM public.refund_records f
     WHERE f.shop_id=p_shop AND f.invoice_id=p_invoice
     AND f.amount_minor<>(SELECT COALESCE(sum(a.amount_minor),0)
        FROM public.g16_refund_payment_allocations a
        WHERE a.shop_id=f.shop_id AND a.refund_id=f.id))
 THEN RAISE EXCEPTION 'G16_CASH_CORRECTION_FINANCIAL_HISTORY_UNSAFE' USING ERRCODE='23514'; END IF;

 SELECT sh.opening_float_minor+COALESCE(sum(CASE
     WHEN d.event_kind IN('CASH_SALE','CASH_COLLECTION','CASH_TOPUP') THEN d.amount_minor::numeric
     WHEN d.event_kind IN('CASH_REFUND','CASH_PAID_OUT','CASH_RECORD_CORRECTION') THEN -d.amount_minor::numeric
     ELSE 0 END),0)
 INTO v_balance FROM public.cash_drawer_events d WHERE d.shop_id=p_shop AND d.shift_id=p_shift;
 v_direction:=CASE WHEN origin.method='CASH' THEN 'REVERSE_RECORDED_CASH' ELSE 'ATTRIBUTED_PHYSICAL_CASH' END;
 v_expected:=v_balance+CASE WHEN origin.method='CASH' THEN -p_amount ELSE p_amount END;
 IF v_balance NOT BETWEEN 0 AND 9007199254740991 OR
   v_expected NOT BETWEEN 0 AND 9007199254740991 OR v_expected<>p_observed_cash
 THEN RAISE EXCEPTION 'G16_CASH_CORRECTION_COUNTED_DRAWER_MISMATCH' USING ERRCODE='23514'; END IF;

 INSERT INTO public.invoice_payments AS p(shop_id,invoice_id,method,amount_minor,
   collected_branch_id,received_by,received_at,received_on,reference,
   g16_correction_source_payment_id,g16_correction_review_id,g16_cash_correction_shift_id)
 VALUES(p_shop,p_invoice,origin.method,-p_amount,origin.collected_branch_id,p_actor,
   clock_timestamp(),(clock_timestamp() AT TIME ZONE 'Asia/Dhaka')::date,
   'RECORDED_CASH_CORRECTION:'||p_review::text,p_source,p_review,
   CASE WHEN origin.method='CASH' THEN p_shift ELSE NULL END)
 RETURNING p.id INTO v_rev;
 IF v_target IS NOT NULL THEN
  INSERT INTO public.invoice_payments AS p(shop_id,invoice_id,method,amount_minor,
    collected_branch_id,received_by,received_at,received_on,reference,
    g16_correction_paired_payment_id,g16_cash_correction_shift_id)
  VALUES(p_shop,p_invoice,v_target,p_amount,origin.collected_branch_id,
    CASE WHEN v_target='CASH' THEN sh.cashier_user_id ELSE p_actor END,
    clock_timestamp(),(clock_timestamp() AT TIME ZONE 'Asia/Dhaka')::date,
    'RECORDED_CASH_RECLASS:'||p_review::text,v_rev,
    CASE WHEN v_target='CASH' THEN p_shift ELSE NULL END)
  RETURNING p.id INTO v_pos;
 END IF;
 IF origin.method='CASH' THEN
  INSERT INTO public.cash_drawer_events AS d(shop_id,shift_id,cashier_user_id,
    actor_user_id,event_kind,amount_minor,invoice_payment_id,reason,branch_id)
  VALUES(p_shop,p_shift,sh.cashier_user_id,p_actor,'CASH_RECORD_CORRECTION',p_amount,
    v_rev,rv.detail->>'reason',sh.branch_id)
  RETURNING d.id,d.recorded_at INTO v_drawer,v_time;
 ELSE
  INSERT INTO public.cash_drawer_events AS d(shop_id,shift_id,cashier_user_id,
    actor_user_id,event_kind,amount_minor,invoice_payment_id,branch_id)
  VALUES(p_shop,p_shift,sh.cashier_user_id,sh.cashier_user_id,'CASH_COLLECTION',p_amount,v_pos,sh.branch_id)
  RETURNING d.id,d.recorded_at INTO v_drawer,v_time;
 END IF;

 UPDATE public.invoices i SET paid_minor=v_new::bigint,updated_at=clock_timestamp()
 WHERE i.shop_id=p_shop AND i.id=p_invoice;
 INSERT INTO public.audit_events(shop_id,user_id,action,target_id,detail)
 VALUES(p_shop,p_actor,'ORDER_PAYMENT_CASH_CORRECTION_POSTED',p_invoice,
   jsonb_build_object('reviewId',p_review,'sourcePaymentId',p_source,'compensatingPaymentId',v_rev,
     'reclassifiedPaymentId',v_pos,'sourceMethod',origin.method,'targetMethod',v_target,
     'cashShiftId',p_shift,'sourceBranchId',origin.collected_branch_id,
     'drawerEventId',v_drawer,'cashDrawerExpectedAfterMinor',v_expected,
     'ownerConfirmedCashCount',p_cash_confirmed,'amountMinor',p_amount,
     'direction',v_direction,'cashRecordingCorrection',origin.method='CASH',
     'recordedOnly',true,'physicalCashDisbursed',false,'externalReversalExecuted',false));
 RETURN QUERY SELECT v_rev,v_pos,v_drawer,v_time,v_new::bigint;
END $$;
ALTER FUNCTION public.g16_post_original_cash_payment_adjustment(uuid,uuid,uuid,uuid,uuid,text,bigint,text,uuid,bigint,boolean)
 OWNER TO ozzyl_g16_correction_writer;
REVOKE ALL ON FUNCTION public.g16_post_original_cash_payment_adjustment(uuid,uuid,uuid,uuid,uuid,text,bigint,text,uuid,bigint,boolean)
 FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.g16_post_original_cash_payment_adjustment(uuid,uuid,uuid,uuid,uuid,text,bigint,text,uuid,bigint,boolean)
 TO ozzyl_app;

-- Existing protected physical refund still computes real drawer balance.
CREATE OR REPLACE FUNCTION confirm_physical_cash_refund(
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
      WHEN event_kind IN ('CASH_PAID_OUT','CASH_REFUND','CASH_RECORD_CORRECTION') THEN -amount_minor::numeric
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

-- Supplier physical cash writer uses the same corrected open-drawer balance.
CREATE OR REPLACE FUNCTION public.g16_confirm_original_supplier_cash(
 p_shop uuid,p_actor uuid,p_session text,p_shift uuid,p_payment uuid,p_receipt uuid
) RETURNS TABLE(event_id uuid,branch_id uuid,cashier_id uuid,amount_minor bigint,settled_at timestamptz)
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE src record; sh record; v_cashier_role text; v_kind text; v_reason text; v_balance numeric; v_id uuid; v_when timestamptz;
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 OR (p_payment IS NULL)=(p_receipt IS NULL)
 THEN RAISE EXCEPTION 'G16_SUPPLIER_CASH_CONTEXT_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,'OWNER',true);
 PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_SUPPLIER_CASH_NOT_ACTIVE' USING ERRCODE='23514'; END IF;
 IF p_payment IS NOT NULL THEN
   SELECT p.amount_minor,p.method,p.recorded_by,p.reference,p.recorded_only,p.xmin::text AS xid,p.recorded_at AS effective_at,
          a.original_amount_minor AS ceiling,
          (SELECT COALESCE(sum(k.amount_minor),0) FROM public.purchase_supplier_payments k WHERE k.shop_id=p_shop AND k.payable_id=p.payable_id)+
          (SELECT COALESCE(sum(k.ap_offset_minor),0) FROM public.purchase_supplier_return_allocations k WHERE k.shop_id=p_shop AND k.payable_id=p.payable_id) AS aggregate
   INTO src FROM public.purchase_supplier_payments p JOIN public.purchase_payables a ON a.shop_id=p.shop_id AND a.id=p.payable_id
    WHERE p.shop_id=p_shop AND p.id=p_payment;
   v_kind:='CASH_PAID_OUT';v_reason:='Original supplier cash payment';
 ELSE
   SELECT p.amount_minor,p.method,p.recorded_by,p.reference,p.recorded_only,p.xmin::text AS xid,p.received_at AS effective_at,
          c.amount_minor AS ceiling,
          (SELECT COALESCE(sum(k.amount_minor),0) FROM public.purchase_supplier_refund_receipts k WHERE k.shop_id=p_shop AND k.receivable_id=p.receivable_id) AS aggregate
   INTO src FROM public.purchase_supplier_refund_receipts p JOIN public.purchase_supplier_refund_receivables c ON c.shop_id=p.shop_id AND c.id=p.receivable_id
    WHERE p.shop_id=p_shop AND p.id=p_receipt;
   v_kind:='CASH_TOPUP';v_reason:='Original supplier cash refund receipt';
 END IF;
 IF NOT FOUND OR src.xid IS DISTINCT FROM pg_current_xact_id()::text OR src.recorded_by IS DISTINCT FROM p_actor
 OR src.method<>'CASH' OR src.recorded_only IS DISTINCT FROM true OR src.amount_minor<=0 OR src.aggregate>src.ceiling
 OR src.effective_at<transaction_timestamp()-interval '5 minutes' OR src.effective_at>clock_timestamp()+interval '5 minutes'
 THEN RAISE EXCEPTION 'G16_SUPPLIER_CASH_SOURCE_UNPROVEN' USING ERRCODE='23514'; END IF;
 SELECT s.id,s.branch_id,s.cashier_user_id,s.status,s.opening_float_minor INTO sh FROM public.cash_shifts s
 WHERE s.shop_id=p_shop AND s.id=p_shift FOR UPDATE;
 IF NOT FOUND OR sh.status<>'OPEN' OR sh.branch_id IS NULL THEN
   RAISE EXCEPTION 'G16_SUPPLIER_CASH_SHIFT_INVALID' USING ERRCODE='23514';
 END IF;
 PERFORM public.g16_lock_active_branch(p_shop,sh.branch_id,p_actor,'OWNER');
 SELECT m.role INTO v_cashier_role FROM public.memberships m WHERE m.shop_id=p_shop AND m.user_id=sh.cashier_user_id AND m.active AND m.invite_revoked_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_SUPPLIER_CASH_CASHIER_REVOKED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_lock_active_branch(p_shop,sh.branch_id,sh.cashier_user_id,v_cashier_role);
 SELECT sh.opening_float_minor+
   COALESCE(sum(CASE WHEN d.event_kind IN('CASH_SALE','CASH_COLLECTION','CASH_TOPUP') THEN d.amount_minor::numeric
        WHEN d.event_kind IN('CASH_REFUND','CASH_PAID_OUT','CASH_RECORD_CORRECTION') THEN -d.amount_minor::numeric ELSE 0 END),0)
 INTO v_balance FROM public.cash_drawer_events d WHERE d.shop_id=p_shop AND d.shift_id=p_shift;
 IF v_balance NOT BETWEEN 0 AND 9007199254740991 OR
    (v_kind='CASH_PAID_OUT' AND v_balance<src.amount_minor) OR
    (v_kind='CASH_TOPUP' AND v_balance+src.amount_minor>9007199254740991)
 THEN RAISE EXCEPTION 'G16_SUPPLIER_CASH_DRAWER_BALANCE_INVALID' USING ERRCODE='23514'; END IF;
 INSERT INTO public.cash_drawer_events AS d(shop_id,shift_id,cashier_user_id,actor_user_id,event_kind,amount_minor,
   reason,reference,branch_id,supplier_payment_id,supplier_refund_receipt_id)
 VALUES(p_shop,p_shift,sh.cashier_user_id,p_actor,v_kind,src.amount_minor,v_reason,src.reference,sh.branch_id,p_payment,p_receipt)
 RETURNING d.id,d.recorded_at INTO v_id,v_when;
 RETURN QUERY SELECT v_id,sh.branch_id,sh.cashier_user_id,src.amount_minor,v_when;
END $$;
