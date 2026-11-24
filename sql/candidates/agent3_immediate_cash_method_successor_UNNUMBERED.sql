-- AGENT 3 forward-only QA-only successor after original Agent3 CASH candidate.
-- The original 87 installed migrations and pinned 110 candidates MUST remain byte-for-byte unchanged.
-- Original money/drawer writers only. No second journal, bank record, payout, or production admission.
-- Immediate retail permits equal-value CASH<->MANUAL recorded method reclassification only.

CREATE OR REPLACE FUNCTION public.g16_cash_correction_commit_guard() RETURNS trigger
 LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
BEGIN
 IF NEW.g16_cash_correction_shift_id IS NOT NULL AND
   NOT EXISTS(SELECT 1 FROM public.cash_drawer_events d
     WHERE d.shop_id=NEW.shop_id AND d.shift_id=NEW.g16_cash_correction_shift_id
     AND d.invoice_payment_id=NEW.id AND d.amount_minor=abs(NEW.amount_minor)
     AND d.event_kind=CASE WHEN NEW.amount_minor<0 THEN 'CASH_RECORD_CORRECTION'
       WHEN EXISTS(SELECT 1 FROM public.invoices i WHERE i.shop_id=NEW.shop_id AND i.id=NEW.invoice_id AND i.tracked_order) THEN 'CASH_COLLECTION'
       ELSE 'CASH_SALE' END)
 THEN RAISE EXCEPTION 'G16_CASH_CORRECTION_DRAWER_EVIDENCE_MISSING' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
-- Existing deferred trigger is reused unchanged; only its function body is extended.
REVOKE ALL ON FUNCTION public.g16_cash_correction_commit_guard() FROM PUBLIC;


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
      src.collected_branch_id AS source_branch,src.received_by AS source_cashier,
      i.tracked_order AS source_tracked_order
    INTO source_payment
    FROM public.invoice_payments p
    JOIN public.invoice_payments src ON src.shop_id=p.shop_id
      AND src.id=p.g16_correction_source_payment_id AND src.invoice_id=p.invoice_id
    JOIN public.invoices i ON i.shop_id=src.shop_id AND i.id=src.invoice_id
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
        AND original.event_kind=CASE WHEN source_payment.source_tracked_order THEN 'CASH_COLLECTION' ELSE 'CASH_SALE' END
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


CREATE OR REPLACE FUNCTION public.g16_post_original_cash_payment_adjustment(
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
 IF NOT FOUND OR inv.status<>'POSTED' OR inv.issue_branch_id IS NULL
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
 -- Immediate POS is already fulfilled and fully paid. Permit method reclassification only.
 -- Standalone amount corrections cannot create an uncollectable immediate-sale debt.
 IF NOT inv.tracked_order AND (v_target IS NULL OR inv.total_minor<=0 OR inv.paid_minor<>inv.total_minor)
 THEN RAISE EXCEPTION 'G16_RETAIL_CASH_METHOD_ONLY' USING ERRCODE='23514'; END IF;
 IF NOT ((origin.method='CASH' AND (v_target IS NULL OR v_target IN('MANUAL_BANK','MANUAL_MOBILE')))
    OR (origin.method IN('MANUAL_BANK','MANUAL_MOBILE') AND v_target='CASH'))
 THEN RAISE EXCEPTION 'G16_CASH_CORRECTION_METHOD_UNSAFE' USING ERRCODE='23514'; END IF;

 SELECT * INTO sh FROM public.cash_shifts s WHERE s.shop_id=p_shop AND s.id=p_shift FOR UPDATE;
 IF NOT FOUND OR sh.status<>'OPEN' OR sh.branch_id IS NULL
  OR sh.branch_id IS DISTINCT FROM origin.collected_branch_id
 THEN RAISE EXCEPTION 'G16_CASH_CORRECTION_OPEN_SHIFT_REQUIRED' USING ERRCODE='23514'; END IF;
 PERFORM public.g16_lock_active_branch(p_shop,sh.branch_id,p_actor,'OWNER');
 IF NOT inv.tracked_order AND (origin.received_by IS DISTINCT FROM sh.cashier_user_id
   OR origin.received_at<inv.created_at)
 THEN RAISE EXCEPTION 'G16_RETAIL_CASHIER_PROVENANCE_MISMATCH' USING ERRCODE='23514'; END IF;
 IF origin.method='CASH' AND
  NOT EXISTS(SELECT 1 FROM public.cash_drawer_events d
   WHERE d.shop_id=p_shop AND d.shift_id=p_shift
     AND d.invoice_payment_id=p_source AND d.event_kind=CASE WHEN inv.tracked_order THEN 'CASH_COLLECTION' ELSE 'CASH_SALE' END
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
 IF NOT inv.tracked_order AND (v_refund<>0 OR v_credit<>0 OR
   EXISTS(SELECT 1 FROM public.invoice_order_returns r WHERE r.shop_id=p_shop AND r.invoice_id=p_invoice) OR
   EXISTS(SELECT 1 FROM public.invoice_order_partial_returns r WHERE r.shop_id=p_shop AND r.invoice_id=p_invoice))
 THEN RAISE EXCEPTION 'G16_RETAIL_CASH_RETURN_HISTORY_UNSAFE' USING ERRCODE='23514'; END IF;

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
    CASE WHEN NOT inv.tracked_order THEN origin.received_by
         WHEN v_target='CASH' THEN sh.cashier_user_id ELSE p_actor END,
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
  VALUES(p_shop,p_shift,sh.cashier_user_id,sh.cashier_user_id,
     CASE WHEN inv.tracked_order THEN 'CASH_COLLECTION' ELSE 'CASH_SALE' END,p_amount,v_pos,sh.branch_id)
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



-- Effective original sources only: signed corrections are never refund sources.
-- Parent writer still owns original owner/RLS, invoice lock and allocation caps.
CREATE OR REPLACE FUNCTION public.g16_allocate_original_immediate_refund_payment(
 p_shop uuid,p_invoice uuid,p_refund uuid,p_actor uuid,p_session text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $immediate$
DECLARE sources jsonb;
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 OR NOT EXISTS(SELECT 1 FROM public.invoices WHERE shop_id=p_shop AND id=p_invoice AND NOT tracked_order)
 THEN RAISE EXCEPTION 'G16_IMMEDIATE_REFUND_ALLOCATION_DENIED' USING ERRCODE='42501'; END IF;
 SELECT jsonb_agg(jsonb_build_object('paymentId',q.id,'amountMinor',q.effective) ORDER BY q.id)
 INTO sources FROM (
   SELECT p.id,p.amount_minor+COALESCE((
     SELECT SUM(c.amount_minor) FROM public.invoice_payments c
     WHERE c.shop_id=p.shop_id AND c.invoice_id=p.invoice_id
       AND c.g16_correction_source_payment_id=p.id),0) AS effective
   FROM public.invoice_payments p
   WHERE p.shop_id=p_shop AND p.invoice_id=p_invoice AND p.amount_minor>0
 ) q WHERE q.effective>0;
 IF sources IS NULL THEN
   RAISE EXCEPTION 'G16_IMMEDIATE_REFUND_NO_EFFECTIVE_PAYMENT' USING ERRCODE='23514'; END IF;
 RETURN public.g16_allocate_original_return_payment(p_shop,p_invoice,p_refund,p_actor,p_session,sources);
END $immediate$;

-- Read-only schema-admission marker. UI stays hidden if this successor was not applied.
CREATE FUNCTION public.g16_immediate_cash_method_ready()
 RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,public
 AS $ready$ SELECT true $ready$;
REVOKE ALL ON FUNCTION public.g16_immediate_cash_method_ready() FROM PUBLIC;
