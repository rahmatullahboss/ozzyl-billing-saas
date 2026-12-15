-- GL05AT-ZP: PRIVATE, unnumbered tracked-order recorded-payment journal.
-- NO normal-app EXECUTE, no SQL migration, no external payout/settlement.
-- Original TRACKED_INVOICE_ISSUED must be posted and audited first.
-- Branch-linked recorded cash/manual payment is NOT independent provider
-- or physical cash handover verification.
CREATE FUNCTION public.g17_post_tracked_recorded_payment_private(p_shop uuid,p_payment uuid)
RETURNS TABLE(journal_id uuid,receipt_digest text,exact_replay boolean)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $post$
DECLARE
 v_actor uuid;v_payment public.invoice_payments%ROWTYPE;v_invoice public.invoices%ROWTYPE;
 v_issue public.gl_journal_entries%ROWTYPE;v_issue_ar jsonb;
 v_map public.gl_payment_mapping_revisions%ROWTYPE;v_fiscal public.gl_fiscal_policies%ROWTYPE;
 v_slot jsonb;v_receivable uuid;v_account public.gl_chart_accounts%ROWTYPE;
 v_lines jsonb:='[]'::jsonb;v_key text;v_expected text;v_kind text;
 v_digest text;v_existing public.gl_journal_entries%ROWTYPE;v_created public.gl_journal_entries%ROWTYPE;
BEGIN
 IF p_shop IS NULL OR p_payment IS NULL OR
  NULLIF(current_setting('app.shop_id',true),'')::uuid IS DISTINCT FROM p_shop
  OR NOT public.g17_chart_owner_authorized(p_shop) THEN
  RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 SELECT user_id INTO v_actor FROM public.sessions WHERE
  token_hash=encode(sha256(convert_to(NULLIF(current_setting('app.g17_bearer_token',true),''),'UTF8')),'hex')
  AND expires_at>clock_timestamp() LIMIT 1;
 IF v_actor IS NULL THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('g17_payment_source'),hashtext(p_shop::text||':'||p_payment::text));
 SELECT * INTO v_payment FROM public.invoice_payments
  WHERE shop_id=p_shop AND id=p_payment FOR SHARE;
 IF NOT FOUND OR v_payment.amount_minor IS NULL OR v_payment.amount_minor<=0 OR
   v_payment.received_at IS NULL OR v_payment.received_on IS NULL OR
   v_payment.collected_branch_id IS NULL OR
   v_payment.g16_correction_source_payment_id IS NOT NULL OR
   v_payment.g16_correction_paired_payment_id IS NOT NULL OR
   v_payment.method NOT IN ('CASH','MANUAL_BANK','MANUAL_MOBILE')
 THEN RAISE EXCEPTION 'G17_PAYMENT_SOURCE_NOT_ELIGIBLE' USING ERRCODE='23514'; END IF;
 SELECT * INTO v_invoice FROM public.invoices
   WHERE shop_id=p_shop AND id=v_payment.invoice_id FOR SHARE;
 IF NOT FOUND OR v_invoice.status<>'POSTED' OR v_invoice.tracked_order IS DISTINCT FROM true
   OR v_invoice.issue_branch_id IS NULL OR v_invoice.paid_minor<=0
   OR v_invoice.paid_minor>v_invoice.total_minor
   OR v_invoice.voided_at IS NOT NULL OR v_invoice.created_at IS NULL OR
   v_payment.received_at>clock_timestamp() OR
   v_payment.received_at<v_invoice.created_at OR
   v_payment.collected_branch_id IS DISTINCT FROM v_invoice.issue_branch_id OR v_payment.received_at>clock_timestamp() OR
   v_payment.received_on<(v_invoice.created_at AT TIME ZONE 'Asia/Dhaka')::date OR
   v_payment.received_on>(v_payment.received_at AT TIME ZONE 'Asia/Dhaka')::date
 THEN RAISE EXCEPTION 'G17_PAYMENT_INVOICE_OR_DATE_NOT_ELIGIBLE' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM public.refund_records r WHERE r.shop_id=p_shop AND r.invoice_id=v_invoice.id)
  OR EXISTS(SELECT 1 FROM public.invoice_order_returns r WHERE r.shop_id=p_shop AND r.invoice_id=v_invoice.id)
  OR EXISTS(SELECT 1 FROM public.invoice_order_partial_returns r WHERE r.shop_id=p_shop AND r.invoice_id=v_invoice.id)
  OR EXISTS(SELECT 1 FROM public.invoice_payments p WHERE p.shop_id=p_shop AND p.invoice_id=v_invoice.id
    AND (p.collected_branch_id IS DISTINCT FROM v_invoice.issue_branch_id
      OR p.amount_minor<=0 OR p.g16_correction_source_payment_id IS NOT NULL
      OR p.g16_correction_paired_payment_id IS NOT NULL))
  OR (SELECT COALESCE(SUM(p.amount_minor::numeric),0) FROM public.invoice_payments p
      WHERE p.shop_id=p_shop AND p.invoice_id=v_invoice.id)<>v_invoice.paid_minor
 THEN RAISE EXCEPTION 'G17_PAYMENT_CORRECTION_OR_SUM_NOT_RECONCILED' USING ERRCODE='23514'; END IF;
 -- The original receivable is a *booked* invoice asset, not merely a POS invoice.
 SELECT * INTO v_issue FROM public.gl_journal_entries j
  WHERE j.shop_id=p_shop AND j.source_kind='TRACKED_INVOICE_ISSUED' AND j.source_id=v_invoice.id::text;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.gl_journal_source_audit a
   WHERE a.shop_id=p_shop AND a.journal_id=v_issue.id AND
     a.source_kind='TRACKED_INVOICE_ISSUED' AND a.source_id=v_invoice.id::text
     AND a.source_digest=v_issue.source_digest)
 THEN RAISE EXCEPTION 'G17_PAYMENT_ORIGINAL_JOURNAL_REQUIRED' USING ERRCODE='40001'; END IF;
 SELECT value INTO v_issue_ar FROM jsonb_array_elements(v_issue.lines)
   WHERE value->>'lineId'='receivable' AND value->>'side'='DEBIT' LIMIT 1;
 IF NOT FOUND OR jsonb_typeof(v_issue_ar->'accountId')<>'string'
 THEN RAISE EXCEPTION 'G17_PAYMENT_ORIGINAL_AR_MISSING' USING ERRCODE='40001'; END IF;
 v_receivable:=(v_issue_ar->>'accountId')::uuid;
 v_digest:=encode(sha256(convert_to(jsonb_build_array('GL_DB_TRACKED_PAYMENT_SOURCE_V1',
    p_shop::text,p_payment::text,v_invoice.id::text,v_payment.method,
    v_payment.amount_minor::text,
    to_char(v_payment.received_on,'YYYY-MM-DD'),
    to_char(v_payment.received_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    to_char(v_invoice.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'))::text,'UTF8')),'hex');
 SELECT * INTO v_existing FROM public.gl_journal_entries j
  WHERE j.shop_id=p_shop AND j.source_kind='TRACKED_PAYMENT_RECORDED' AND j.source_id=(v_invoice.id::text||':'||p_payment::text);
 IF FOUND THEN
  IF v_existing.source_digest<>v_digest OR NOT EXISTS(
   SELECT 1 FROM public.gl_journal_source_audit a WHERE a.shop_id=p_shop AND
    a.journal_id=v_existing.id AND a.source_kind='TRACKED_PAYMENT_RECORDED'
    AND a.source_id=(v_invoice.id::text||':'||p_payment::text) AND a.source_digest=v_digest)
  THEN RAISE EXCEPTION 'G17_JOURNAL_SOURCE_CONFLICT' USING ERRCODE='40001'; END IF;
  journal_id:=v_existing.id;receipt_digest:=v_existing.receipt_digest;exact_replay:=true;
  RETURN NEXT;RETURN;
 END IF;
 SELECT * INTO v_map FROM public.gl_payment_mapping_revisions
  WHERE shop_id=p_shop ORDER BY revision DESC LIMIT 1 FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G17_PAYMENT_MAPPING_MISSING' USING ERRCODE='40001'; END IF;
 SELECT * INTO v_fiscal FROM public.gl_fiscal_policies WHERE shop_id=p_shop FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G17_FISCAL_CONFIG_MISSING' USING ERRCODE='40001'; END IF;
 FOR v_key,v_expected,v_kind IN
   SELECT 'RECEIVABLE','ASSET','receivable'
   UNION ALL SELECT CASE v_payment.method WHEN 'CASH' THEN 'CASH_RECORDED_CLEARING'
     WHEN 'MANUAL_BANK' THEN 'MANUAL_BANK_CLEARING'
     ELSE 'MANUAL_MOBILE_CLEARING' END,'ASSET','recorded-clearing'
 LOOP
   v_slot:=v_map.slots->v_key;
   IF v_slot IS NULL OR jsonb_typeof(v_slot)<>'object' OR
     jsonb_typeof(v_slot->'accountId')<>'string' OR
     jsonb_typeof(v_slot->'accountRevision')<>'string' OR
     NOT COALESCE(v_slot->>'accountId' ~ '^[0-9a-f-]{36}$',false) OR
     NOT COALESCE(v_slot->>'accountRevision' ~ '^[1-9][0-9]{0,15}$',false)
   THEN RAISE EXCEPTION 'G17_PAYMENT_MAPPING_SLOT_MISSING' USING ERRCODE='40001'; END IF;
   SELECT * INTO v_account FROM public.gl_chart_accounts
    WHERE shop_id=p_shop AND id=(v_slot->>'accountId')::uuid FOR SHARE;
   IF NOT FOUND OR NOT v_account.active OR v_account.kind<>v_expected OR
    v_account.revision::text<>v_slot->>'accountRevision' OR
    (v_key='RECEIVABLE' AND v_account.id<>v_receivable) OR
    (v_key<>'RECEIVABLE' AND v_account.id=v_receivable)
   THEN RAISE EXCEPTION 'G17_PAYMENT_MAPPING_CATEGORY_OR_AR_MISMATCH' USING ERRCODE='40001'; END IF;
   v_lines:=v_lines||jsonb_build_array(jsonb_build_object(
     'lineId',v_kind,'accountId',v_account.id::text,'accountRevision',v_account.revision::text,
     'side',CASE v_kind WHEN 'receivable' THEN 'CREDIT' ELSE 'DEBIT' END,
     'amountMinor',v_payment.amount_minor::text));
 END LOOP;
 INSERT INTO public.gl_journal_entries(shop_id,id,effective_day,source_kind,source_id,
  source_digest,fiscal_revision,mapping_revision,reverses_id,lines,
  debit_minor,credit_minor,receipt_digest)
 VALUES(p_shop,gen_random_uuid(),v_payment.received_on,
  'TRACKED_PAYMENT_RECORDED',v_invoice.id::text||':'||p_payment::text,v_digest,v_fiscal.revision,
  v_map.revision,NULL,v_lines,1,1,repeat('0',64)) RETURNING * INTO v_created;
 INSERT INTO public.gl_journal_source_audit(shop_id,journal_id,source_kind,source_id,
  source_digest,actor_id)
 VALUES(p_shop,v_created.id,'TRACKED_PAYMENT_RECORDED',v_invoice.id::text||':'||p_payment::text,v_digest,v_actor);
 journal_id:=v_created.id;receipt_digest:=v_created.receipt_digest;exact_replay:=false;
 RETURN NEXT;
END $post$;
REVOKE ALL ON FUNCTION public.g17_post_tracked_recorded_payment_private(uuid,uuid) FROM PUBLIC,ozzyl_app;
