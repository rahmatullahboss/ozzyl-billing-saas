-- AGENT 3 QA-ONLY successor to g16_payment_correction_non_cash_posting_UNNUMBERED.sql.
-- No second ledger or provider action: only reclassifies recorded MANUAL_BANK vs
-- MANUAL_MOBILE, by appending an equal negative/positive pair to invoice_payments.
-- A00 must independently admit both candidates together; NEVER production auto-migrate.
ALTER TABLE public.invoice_payments
 ADD COLUMN g16_correction_paired_payment_id uuid;
ALTER TABLE public.invoice_payments
 ADD CONSTRAINT g16_correction_pair_fk
 FOREIGN KEY(shop_id,g16_correction_paired_payment_id) REFERENCES public.invoice_payments(shop_id,id);
CREATE UNIQUE INDEX g16_correction_pair_once
 ON public.invoice_payments(shop_id,g16_correction_paired_payment_id)
 WHERE g16_correction_paired_payment_id IS NOT NULL;
ALTER TABLE public.invoice_payments DROP CONSTRAINT invoice_payments_amount_minor_check;
ALTER TABLE public.invoice_payments ADD CONSTRAINT invoice_payments_amount_minor_check CHECK(
 (amount_minor>=0 AND g16_correction_source_payment_id IS NULL AND g16_correction_review_id IS NULL
  AND g16_correction_paired_payment_id IS NULL)
 OR
 (amount_minor<0 AND method IN('MANUAL_BANK','MANUAL_MOBILE') AND
  g16_correction_source_payment_id IS NOT NULL AND g16_correction_review_id IS NOT NULL
  AND g16_correction_paired_payment_id IS NULL)
 OR
 (amount_minor>0 AND method IN('MANUAL_BANK','MANUAL_MOBILE') AND
  g16_correction_source_payment_id IS NULL AND g16_correction_review_id IS NULL
  AND g16_correction_paired_payment_id IS NOT NULL)
);
CREATE OR REPLACE FUNCTION public.g16_correction_payment_insert_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
BEGIN
 IF NEW.g16_correction_paired_payment_id IS NOT NULL THEN
  IF current_user<>'ozzyl_g16_correction_writer' OR NEW.amount_minor<=0 OR
    NEW.method NOT IN('MANUAL_BANK','MANUAL_MOBILE') OR
    NEW.g16_correction_source_payment_id IS NOT NULL OR NEW.g16_correction_review_id IS NOT NULL
  THEN RAISE EXCEPTION 'G16_RECLASS_PAIRED_WRITER_REQUIRED' USING ERRCODE='42501'; END IF;
 ELSIF NEW.g16_correction_source_payment_id IS NOT NULL OR NEW.g16_correction_review_id IS NOT NULL OR NEW.amount_minor<0 THEN
  IF current_user<>'ozzyl_g16_correction_writer' OR NEW.amount_minor>=0
    OR NEW.method NOT IN('MANUAL_BANK','MANUAL_MOBILE')
    OR NEW.g16_correction_source_payment_id IS NULL OR NEW.g16_correction_review_id IS NULL
  THEN RAISE EXCEPTION 'G16_CORRECTION_RESTRICTED_WRITER_REQUIRED' USING ERRCODE='42501'; END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.g16_correction_payment_insert_guard() FROM PUBLIC;

CREATE FUNCTION public.g16_post_original_manual_method_reclassification(
 p_shop uuid,p_invoice uuid,p_source uuid,p_review uuid,p_actor uuid,
 p_session text,p_amount bigint,p_target text,p_digest text)
RETURNS TABLE(reversal_payment_id uuid,reclassified_payment_id uuid,posted_at timestamptz,net_paid_minor bigint)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE i record;origin record;rv record;v_alloc numeric;v_corrected numeric;
 v_sum numeric;v_refund numeric;v_credit numeric;v_reversal uuid;v_positive uuid;v_time timestamptz;
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 THEN RAISE EXCEPTION 'G16_RECLASS_TENANT_CONTEXT_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,'OWNER',true);
 PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_RECLASS_AUTHORITY_INACTIVE' USING ERRCODE='23514'; END IF;
 IF p_amount NOT BETWEEN 1 AND 9007199254740991 OR p_target NOT IN('MANUAL_BANK','MANUAL_MOBILE')
  OR p_digest !~ '^[a-f0-9]{64}$'
 THEN RAISE EXCEPTION 'G16_RECLASS_ARGUMENT_INVALID' USING ERRCODE='23514'; END IF;
 SELECT * INTO i FROM public.invoices WHERE shop_id=p_shop AND id=p_invoice FOR UPDATE;
 IF NOT FOUND OR NOT i.tracked_order OR i.status<>'POSTED' OR i.issue_branch_id IS NULL
 THEN RAISE EXCEPTION 'G16_RECLASS_ORIGINAL_INVOICE_UNSAFE' USING ERRCODE='23514'; END IF;
 SELECT * INTO rv FROM public.audit_events WHERE shop_id=p_shop AND id=p_review
  AND target_id=p_invoice AND action='ORDER_PAYMENT_CORRECTION_REVIEW_REQUESTED';
 IF NOT FOUND OR rv.user_id IS DISTINCT FROM p_actor
  OR rv.detail->>'paymentId' IS DISTINCT FROM p_source::text
  OR rv.detail->>'invoiceId' IS DISTINCT FROM p_invoice::text
  OR rv.detail->>'snapshotDigest' IS DISTINCT FROM p_digest
  OR rv.detail->>'requestedMinor' IS DISTINCT FROM p_amount::text
  OR rv.detail->>'targetMethod' IS DISTINCT FROM p_target
  OR EXISTS(SELECT 1 FROM public.audit_events a WHERE a.shop_id=p_shop AND a.target_id=p_invoice
    AND a.action='ORDER_PAYMENT_CORRECTION_REVIEW_WITHDRAWN' AND a.detail->>'reviewId'=p_review::text)
  OR EXISTS(SELECT 1 FROM public.invoice_payments p WHERE p.shop_id=p_shop AND p.g16_correction_review_id=p_review)
 THEN RAISE EXCEPTION 'G16_RECLASS_REVIEW_INVALID_OR_USED' USING ERRCODE='23514'; END IF;
 SELECT * INTO origin FROM public.invoice_payments WHERE shop_id=p_shop
  AND id=p_source AND invoice_id=p_invoice;
 IF NOT FOUND OR origin.amount_minor<=0 OR origin.g16_correction_review_id IS NOT NULL
  OR origin.method NOT IN('MANUAL_BANK','MANUAL_MOBILE') OR origin.method=p_target
  OR origin.collected_branch_id IS NULL OR origin.received_by IS NULL OR origin.received_at IS NULL
 THEN RAISE EXCEPTION 'G16_RECLASS_SOURCE_INVALID' USING ERRCODE='23514'; END IF;
 PERFORM public.g16_lock_active_branch(p_shop,origin.collected_branch_id,p_actor,'OWNER');
 SELECT COALESCE(SUM(a.amount_minor),0) INTO v_alloc FROM public.g16_refund_payment_allocations a
  WHERE a.shop_id=p_shop AND a.payment_id=p_source;
 SELECT COALESCE(SUM(c.amount_minor),0) INTO v_corrected FROM public.invoice_payments c
  WHERE c.shop_id=p_shop AND c.g16_correction_source_payment_id=p_source;
 IF origin.amount_minor+v_corrected-v_alloc<p_amount
 THEN RAISE EXCEPTION 'G16_RECLASS_SOURCE_EXHAUSTED' USING ERRCODE='23514'; END IF;
 SELECT COALESCE(SUM(p.amount_minor),0) INTO v_sum FROM public.invoice_payments p
  WHERE p.shop_id=p_shop AND p.invoice_id=p_invoice;
 SELECT COALESCE(SUM(f.amount_minor),0) INTO v_refund FROM public.refund_records f
  WHERE f.shop_id=p_shop AND f.invoice_id=p_invoice;
 SELECT COALESCE(SUM(cr.credit_minor),0) INTO v_credit FROM (
  SELECT credit_minor FROM public.invoice_order_returns WHERE shop_id=p_shop AND invoice_id=p_invoice
  UNION ALL SELECT credit_minor FROM public.invoice_order_partial_returns WHERE shop_id=p_shop AND invoice_id=p_invoice
 ) cr;
 IF i.paid_minor<>v_sum OR i.paid_minor<v_refund OR
  i.total_minor-v_credit-i.paid_minor+v_refund<0 OR v_credit>i.total_minor OR
  v_refund>v_credit
  OR EXISTS(SELECT 1 FROM public.refund_records f WHERE f.shop_id=p_shop
   AND f.invoice_id=p_invoice AND f.amount_minor<>(
    SELECT COALESCE(SUM(a.amount_minor),0) FROM public.g16_refund_payment_allocations a
    WHERE a.shop_id=f.shop_id AND a.refund_id=f.id))
 THEN RAISE EXCEPTION 'G16_RECLASS_FINANCIAL_HISTORY_UNSAFE' USING ERRCODE='23514'; END IF;
 INSERT INTO public.invoice_payments AS p(shop_id,invoice_id,method,amount_minor,
  collected_branch_id,received_by,received_at,received_on,reference,
  g16_correction_source_payment_id,g16_correction_review_id)
 VALUES(p_shop,p_invoice,origin.method,-p_amount,origin.collected_branch_id,p_actor,
  clock_timestamp(),(clock_timestamp() AT TIME ZONE 'Asia/Dhaka')::date,
  'RECORDED_METHOD_RECLASS_REVERSAL:'||p_review::text,p_source,p_review)
 RETURNING p.id INTO v_reversal;
 INSERT INTO public.invoice_payments AS p(shop_id,invoice_id,method,amount_minor,
  collected_branch_id,received_by,received_at,received_on,reference,
  g16_correction_paired_payment_id)
 VALUES(p_shop,p_invoice,p_target,p_amount,origin.collected_branch_id,p_actor,
  clock_timestamp(),(clock_timestamp() AT TIME ZONE 'Asia/Dhaka')::date,
  'RECORDED_METHOD_RECLASS_REPLACEMENT:'||p_review::text,v_reversal)
 RETURNING p.id,p.received_at INTO v_positive,v_time;
 -- Date-bearing original events never change; updated_at fences stale previews.
 UPDATE public.invoices SET updated_at=clock_timestamp() WHERE shop_id=p_shop AND id=p_invoice;
 INSERT INTO public.audit_events(shop_id,user_id,action,target_id,detail)
 VALUES(p_shop,p_actor,'ORDER_PAYMENT_METHOD_RECLASS_POSTED',p_invoice,
  jsonb_build_object('reviewId',p_review,'originalPaymentId',p_source,'reversalPaymentId',v_reversal,
   'reclassifiedPaymentId',v_positive,'originalMethod',origin.method,'targetMethod',p_target,
   'amountMinor',p_amount,'sourceBranchId',origin.collected_branch_id,
   'sourceRecordedAt',origin.received_at,'postingRecordedAt',v_time,
   'recordedOnly',true,'physicalCashDisbursed',false,'externalReversalExecuted',false));
 RETURN QUERY SELECT v_reversal,v_positive,v_time,i.paid_minor;
END $$;
ALTER FUNCTION public.g16_post_original_manual_method_reclassification(uuid,uuid,uuid,uuid,uuid,text,bigint,text,text)
 OWNER TO ozzyl_g16_correction_writer;
REVOKE ALL ON FUNCTION public.g16_post_original_manual_method_reclassification(uuid,uuid,uuid,uuid,uuid,text,bigint,text,text)
 FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.g16_post_original_manual_method_reclassification(uuid,uuid,uuid,uuid,uuid,text,bigint,text,text)
 TO ozzyl_app;
