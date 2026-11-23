-- AGENT 3 QA-ONLY proposal. This file MUST NOT be numbered/applied to a live
-- installation without A00 migration admission and independent finance review.
-- One canonical payment journal: source rows immutable; only approved signed
-- MANUAL_BANK/MANUAL_MOBILE corrections append to invoice_payments.
-- An erroneous *recorded* manual collection is corrected; no bank settlement,
-- provider refund, physical cash payout or cash drawer movement is implied.
DO $role$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ozzyl_g16_correction_writer') THEN
  CREATE ROLE ozzyl_g16_correction_writer NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
 END IF;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ozzyl_g16_correction_writer' AND
  (rolcanlogin OR rolinherit OR rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole OR rolreplication))
 OR EXISTS(SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.roleid OR r.oid=m.member
   WHERE r.rolname='ozzyl_g16_correction_writer')
 THEN RAISE EXCEPTION 'G16_CORRECTION_WRITER_ROLE_UNSAFE' USING ERRCODE='42501'; END IF;
END $role$;

ALTER TABLE public.invoice_payments
 ADD COLUMN g16_correction_source_payment_id uuid,
 ADD COLUMN g16_correction_review_id uuid;
ALTER TABLE public.invoice_payments DROP CONSTRAINT invoice_payments_amount_minor_check;
ALTER TABLE public.invoice_payments ADD CONSTRAINT invoice_payments_amount_minor_check CHECK(
 (amount_minor>=0 AND g16_correction_source_payment_id IS NULL AND g16_correction_review_id IS NULL)
 OR (amount_minor<0 AND method IN('MANUAL_BANK','MANUAL_MOBILE')
  AND g16_correction_source_payment_id IS NOT NULL AND g16_correction_review_id IS NOT NULL));
ALTER TABLE public.invoice_payments ADD CONSTRAINT g16_correction_source_fk
 FOREIGN KEY(shop_id,g16_correction_source_payment_id) REFERENCES public.invoice_payments(shop_id,id);
CREATE UNIQUE INDEX g16_payment_correction_once ON public.invoice_payments(shop_id,g16_correction_review_id)
 WHERE g16_correction_review_id IS NOT NULL;
CREATE INDEX g16_payment_correction_source ON public.invoice_payments(shop_id,g16_correction_source_payment_id)
 WHERE g16_correction_source_payment_id IS NOT NULL;

CREATE FUNCTION public.g16_correction_payment_insert_guard() RETURNS trigger
 LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
BEGIN
 IF NEW.g16_correction_source_payment_id IS NOT NULL OR NEW.g16_correction_review_id IS NOT NULL OR NEW.amount_minor<0 THEN
  IF current_user<>'ozzyl_g16_correction_writer' OR NEW.amount_minor>=0
    OR NEW.method NOT IN('MANUAL_BANK','MANUAL_MOBILE')
    OR NEW.g16_correction_source_payment_id IS NULL OR NEW.g16_correction_review_id IS NULL
  THEN RAISE EXCEPTION 'G16_CORRECTION_RESTRICTED_WRITER_REQUIRED' USING ERRCODE='42501'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER g16_correction_payment_guard BEFORE INSERT ON public.invoice_payments
 FOR EACH ROW EXECUTE FUNCTION public.g16_correction_payment_insert_guard();
REVOKE ALL ON FUNCTION public.g16_correction_payment_insert_guard() FROM PUBLIC;

-- The original source cannot be reallocated for a refunded amount that was
-- subsequently corrected. This is a cap, not a competing refund ledger.
CREATE FUNCTION public.g16_correction_refund_source_cap() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE original_amount numeric; prior numeric; corrected numeric;
BEGIN
 SELECT amount_minor INTO original_amount FROM public.invoice_payments
  WHERE shop_id=NEW.shop_id AND id=NEW.payment_id AND invoice_id=NEW.invoice_id;
 IF original_amount IS NULL OR original_amount<=0 OR
  EXISTS(SELECT 1 FROM public.invoice_payments WHERE shop_id=NEW.shop_id
    AND id=NEW.payment_id AND g16_correction_review_id IS NOT NULL)
 THEN RAISE EXCEPTION 'G16_CORRECTION_REFUND_SOURCE_INVALID' USING ERRCODE='23514'; END IF;
 SELECT COALESCE(SUM(amount_minor),0) INTO corrected FROM public.invoice_payments
  WHERE shop_id=NEW.shop_id AND g16_correction_source_payment_id=NEW.payment_id;
 SELECT COALESCE(SUM(amount_minor),0) INTO prior FROM public.g16_refund_payment_allocations
  WHERE shop_id=NEW.shop_id AND payment_id=NEW.payment_id;
 IF prior+NEW.amount_minor>original_amount+corrected
 THEN RAISE EXCEPTION 'G16_CORRECTION_REFUND_CAP_EXCEEDED' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.g16_correction_refund_source_cap() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER g16_correction_refund_cap BEFORE INSERT ON public.g16_refund_payment_allocations
 FOR EACH ROW EXECUTE FUNCTION public.g16_correction_refund_source_cap();

GRANT USAGE ON SCHEMA public TO ozzyl_g16_correction_writer;
GRANT SELECT ON public.invoices,public.invoice_payments,public.g16_shop_authority,
 public.g16_refund_payment_allocations,public.audit_events,public.refund_records,
 public.invoice_order_returns,public.invoice_order_partial_returns TO ozzyl_g16_correction_writer;
GRANT INSERT ON public.invoice_payments,public.audit_events TO ozzyl_g16_correction_writer;
GRANT UPDATE(paid_minor,updated_at) ON public.invoices TO ozzyl_g16_correction_writer;
GRANT UPDATE(epoch) ON public.g16_shop_authority TO ozzyl_g16_correction_writer;
GRANT EXECUTE ON FUNCTION public.g16_assert_actor(uuid,uuid,text,text,boolean),
 public.g16_lock_active_branch(uuid,uuid,uuid,text) TO ozzyl_g16_correction_writer;

CREATE FUNCTION public.g16_post_original_non_cash_payment_correction(
 p_shop uuid,p_invoice uuid,p_source uuid,p_review uuid,p_actor uuid,p_session text,p_amount bigint,p_digest text)
 RETURNS TABLE(payment_id uuid,posted_at timestamptz,net_paid_minor bigint)
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE inv record;source record;review record;v_alloc numeric;v_corrected numeric;v_payments numeric;
 v_credit numeric;v_refund numeric;v_id uuid;v_time timestamptz;v_new numeric;
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 THEN RAISE EXCEPTION 'G16_CORRECTION_TENANT_CONTEXT_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,'OWNER',true);
 PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_CORRECTION_ORIGINAL_AUTHORITY_INACTIVE' USING ERRCODE='23514'; END IF;
 IF p_amount IS NULL OR p_amount NOT BETWEEN 1 AND 9007199254740991 OR p_digest IS NULL OR p_digest !~ '^[a-f0-9]{64}$'
 THEN RAISE EXCEPTION 'G16_CORRECTION_INVALID_REQUEST' USING ERRCODE='23514'; END IF;
 SELECT * INTO inv FROM public.invoices WHERE shop_id=p_shop AND id=p_invoice FOR UPDATE;
 IF NOT FOUND OR NOT inv.tracked_order OR inv.status<>'POSTED' OR inv.issue_branch_id IS NULL
 THEN RAISE EXCEPTION 'G16_CORRECTION_INVOICE_UNSAFE' USING ERRCODE='23514'; END IF;
 SELECT * INTO review FROM public.audit_events WHERE shop_id=p_shop AND id=p_review
  AND target_id=p_invoice AND action='ORDER_PAYMENT_CORRECTION_REVIEW_REQUESTED';
 IF NOT FOUND OR review.user_id IS DISTINCT FROM p_actor
  OR review.detail->>'paymentId' IS DISTINCT FROM p_source::text
  OR review.detail->>'invoiceId' IS DISTINCT FROM p_invoice::text
  OR review.detail->>'snapshotDigest' IS DISTINCT FROM p_digest
  OR review.detail->>'requestedMinor' IS DISTINCT FROM p_amount::text
  OR review.detail->>'targetMethod' IS NOT NULL
  OR EXISTS(SELECT 1 FROM public.audit_events a WHERE a.shop_id=p_shop AND a.target_id=p_invoice
    AND a.action='ORDER_PAYMENT_CORRECTION_REVIEW_WITHDRAWN' AND a.detail->>'reviewId'=p_review::text)
  OR EXISTS(SELECT 1 FROM public.invoice_payments p WHERE p.shop_id=p_shop AND p.g16_correction_review_id=p_review)
 THEN RAISE EXCEPTION 'G16_CORRECTION_REVIEW_INVALID_OR_USED' USING ERRCODE='23514'; END IF;
 SELECT * INTO source FROM public.invoice_payments WHERE shop_id=p_shop AND invoice_id=p_invoice AND id=p_source;
 IF NOT FOUND OR source.amount_minor<=0 OR source.g16_correction_review_id IS NOT NULL OR
  source.method NOT IN('MANUAL_BANK','MANUAL_MOBILE') OR source.collected_branch_id IS NULL
  OR source.received_at IS NULL OR source.received_by IS NULL
 THEN RAISE EXCEPTION 'G16_CORRECTION_SOURCE_UNSAFE' USING ERRCODE='23514'; END IF;
 PERFORM public.g16_lock_active_branch(p_shop,source.collected_branch_id,p_actor,'OWNER');
 SELECT COALESCE(SUM(a.amount_minor),0) INTO v_alloc FROM public.g16_refund_payment_allocations a
  WHERE a.shop_id=p_shop AND a.payment_id=p_source;
 SELECT COALESCE(SUM(amount_minor),0) INTO v_corrected FROM public.invoice_payments
  WHERE shop_id=p_shop AND g16_correction_source_payment_id=p_source;
 IF source.amount_minor+v_corrected-v_alloc<p_amount
 THEN RAISE EXCEPTION 'G16_CORRECTION_EXCEEDS_UNALLOCATED_SOURCE' USING ERRCODE='23514'; END IF;
 SELECT COALESCE(SUM(amount_minor),0) INTO v_payments FROM public.invoice_payments
  WHERE shop_id=p_shop AND invoice_id=p_invoice;
 SELECT COALESCE(SUM(amount_minor),0) INTO v_refund FROM public.refund_records
  WHERE shop_id=p_shop AND invoice_id=p_invoice;
 SELECT COALESCE(SUM(credit_minor),0) INTO v_credit FROM (
  SELECT credit_minor FROM public.invoice_order_returns WHERE shop_id=p_shop AND invoice_id=p_invoice
  UNION ALL SELECT credit_minor FROM public.invoice_order_partial_returns WHERE shop_id=p_shop AND invoice_id=p_invoice
 ) cr;
 v_new:=inv.paid_minor-p_amount;
 IF inv.paid_minor<>v_payments OR v_new<0 OR v_new<v_refund
  OR inv.total_minor-v_credit-v_new+v_refund<0 OR v_credit>inv.total_minor
  OR v_refund>v_credit OR EXISTS(SELECT 1 FROM public.refund_records f
    WHERE f.shop_id=p_shop AND f.invoice_id=p_invoice AND f.amount_minor<>(SELECT COALESCE(sum(a.amount_minor),0)
     FROM public.g16_refund_payment_allocations a WHERE a.shop_id=f.shop_id AND a.refund_id=f.id))
 THEN RAISE EXCEPTION 'G16_CORRECTION_FINANCIAL_HISTORY_UNSAFE' USING ERRCODE='23514'; END IF;
 INSERT INTO public.invoice_payments AS p(shop_id,invoice_id,method,amount_minor,
  collected_branch_id,received_by,received_at,received_on,reference,
  g16_correction_source_payment_id,g16_correction_review_id)
 VALUES(p_shop,p_invoice,source.method,-p_amount,source.collected_branch_id,p_actor,
  clock_timestamp(),(clock_timestamp() AT TIME ZONE 'Asia/Dhaka')::date,
  'RECORDED_CORRECTION:'||p_review::text,p_source,p_review)
 RETURNING p.id,p.received_at INTO v_id,v_time;
 UPDATE public.invoices SET paid_minor=v_new::bigint,updated_at=clock_timestamp()
  WHERE shop_id=p_shop AND id=p_invoice;
 INSERT INTO public.audit_events(shop_id,user_id,action,target_id,detail)
 VALUES(p_shop,p_actor,'ORDER_PAYMENT_CORRECTION_POSTED',p_invoice,
  jsonb_build_object('reviewId',p_review,'sourcePaymentId',p_source,'compensatingPaymentId',v_id,
   'reversedRecordedMinor',p_amount,'sourceMethod',source.method,'sourceBranchId',source.collected_branch_id,
   'recordedOnly',true,'externalReversalExecuted',false,'physicalCashDisbursed',false,
   'snapshotDigest',p_digest));
 RETURN QUERY SELECT v_id,v_time,v_new::bigint;
END $$;
ALTER FUNCTION public.g16_post_original_non_cash_payment_correction(uuid,uuid,uuid,uuid,uuid,text,bigint,text)
 OWNER TO ozzyl_g16_correction_writer;
REVOKE ALL ON FUNCTION public.g16_post_original_non_cash_payment_correction(uuid,uuid,uuid,uuid,uuid,text,bigint,text) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.g16_post_original_non_cash_payment_correction(uuid,uuid,uuid,uuid,uuid,text,bigint,text) TO ozzyl_app;
