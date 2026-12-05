-- GL264 restricted fully-paid immediate-sale full refund journal.
-- Two atomically linked immutable entries: reversal of original invoice
-- and refund recorded clearing against original receivable. NO APP EXECUTE.
CREATE FUNCTION g17_post_full_immediate_refund_engine(p_shop uuid,p_refund uuid)
RETURNS TABLE(invoice_reversal_id uuid,recorded_refund_id uuid,exact_replay boolean)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $post$
DECLARE
 v_actor uuid;v_refund public.refund_records%ROWTYPE;v_invoice public.invoices%ROWTYPE;
 v_issue public.gl_journal_entries%ROWTYPE;v_payment public.invoice_payments%ROWTYPE;
 v_payment_post public.gl_journal_entries%ROWTYPE;
 v_fiscal public.gl_fiscal_policies%ROWTYPE;v_map public.gl_payment_mapping_revisions%ROWTYPE;
 v_ar jsonb;v_rev_lines jsonb;v_refund_lines jsonb;v_refund_digest text;
 v_reversal public.gl_journal_entries%ROWTYPE;v_record public.gl_journal_entries%ROWTYPE;
 v_receipts jsonb:='[]'::jsonb;v_payment_digest text;
 v_code text;v_source text;v_kind text;v_asset public.gl_chart_accounts%ROWTYPE;
 v_revenue numeric:=0;v_tax numeric:=0;v_count int:=0;v_paid numeric:=0;
 v_line_count int;v_gross numeric;v_canonical_lines jsonb;v_net numeric;
 v_tax_snapshot public.invoice_tax_snapshots%ROWTYPE;v_tax_raw jsonb;v_invoice_digest text;
 v_refund_day date;
BEGIN
 IF p_shop IS NULL OR p_refund IS NULL OR NOT public.g17_chart_owner_authorized(p_shop)
 THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 SELECT user_id INTO v_actor FROM public.sessions
 WHERE token_hash=encode(sha256(convert_to(NULLIF(current_setting('app.g17_bearer_token',true),''),'UTF8')),'hex')
 AND expires_at>clock_timestamp() LIMIT 1;
 IF v_actor IS NULL THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('g17_full_refund'),hashtext(p_shop::text||':'||p_refund::text));
 SELECT * INTO v_refund FROM public.refund_records
 WHERE shop_id=p_shop AND id=p_refund FOR SHARE;
 IF NOT FOUND OR v_refund.partial_return_id IS NOT NULL OR
   v_refund.recorded_only IS DISTINCT FROM true OR
   v_refund.method NOT IN ('CASH','MANUAL_BANK','MANUAL_MOBILE') OR
   v_refund.amount_minor IS NULL OR v_refund.amount_minor<=0 OR
   v_refund.recorded_at IS NULL OR v_refund.recorded_at>clock_timestamp()
 THEN RAISE EXCEPTION 'G17_REFUND_SOURCE_NOT_ELIGIBLE' USING ERRCODE='23514'; END IF;
 SELECT * INTO v_invoice FROM public.invoices
 WHERE shop_id=p_shop AND id=v_refund.invoice_id FOR SHARE;
 IF NOT FOUND OR v_invoice.status<>'REFUNDED' OR v_invoice.tracked_order IS DISTINCT FROM false
  OR v_invoice.voided_at IS NOT NULL OR v_invoice.created_at IS NULL OR
  v_invoice.created_at>v_refund.recorded_at OR
  v_invoice.total_minor<=0 OR v_invoice.paid_minor<>v_invoice.total_minor OR
  v_invoice.discount_minor IS NULL OR v_invoice.discount_minor<0 OR
  v_refund.amount_minor<>v_invoice.total_minor
 THEN RAISE EXCEPTION 'G17_REFUND_INVOICE_NOT_ELIGIBLE' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM public.invoice_order_returns WHERE shop_id=p_shop AND invoice_id=v_invoice.id)
 OR EXISTS(SELECT 1 FROM public.invoice_order_partial_returns WHERE shop_id=p_shop AND invoice_id=v_invoice.id)
 OR (SELECT count(*) FROM public.refund_records WHERE shop_id=p_shop AND invoice_id=v_invoice.id)<>1
 OR EXISTS(SELECT 1 FROM public.invoice_payments p
  WHERE p.shop_id=p_shop AND p.invoice_id=v_invoice.id AND
   (p.amount_minor<=0 OR p.g16_correction_source_payment_id IS NOT NULL OR
    p.g16_correction_paired_payment_id IS NOT NULL))
 THEN RAISE EXCEPTION 'G17_REFUND_CORRECTION_OR_RETURN_UNSUPPORTED' USING ERRCODE='23514'; END IF;
 v_refund_day:=(v_refund.recorded_at AT TIME ZONE 'Asia/Dhaka')::date;
 SELECT * INTO v_issue FROM public.gl_journal_entries
 WHERE shop_id=p_shop AND source_kind='INVOICE_ISSUED' AND source_id=v_invoice.id::text;
 IF NOT FOUND OR v_issue.effective_day>v_refund_day OR
  v_issue.debit_minor<>v_invoice.total_minor OR
  NOT EXISTS(SELECT 1 FROM public.gl_journal_source_audit a
     WHERE a.shop_id=p_shop AND a.journal_id=v_issue.id
      AND a.source_kind='INVOICE_ISSUED' AND a.source_id=v_invoice.id::text
      AND a.source_digest=v_issue.source_digest)
 THEN RAISE EXCEPTION 'G17_REFUND_ORIGINAL_JOURNAL_REQUIRED' USING ERRCODE='40001'; END IF;
 SELECT value INTO v_ar FROM jsonb_array_elements(v_issue.lines)
  WHERE value->>'lineId'='receivable' AND value->>'side'='DEBIT' LIMIT 1;
 IF NOT FOUND OR v_ar->>'accountKind'<>'ASSET' OR
  (v_ar->>'amountMinor')::numeric<>v_invoice.total_minor
 THEN RAISE EXCEPTION 'G17_REFUND_ORIGINAL_RECEIVABLE_INVALID' USING ERRCODE='40001'; END IF;
 SELECT count(*)::int,COALESCE(sum(l.total_minor::numeric),0),
  jsonb_agg(jsonb_build_array(l.id::text,l.total_minor::text) ORDER BY l.id)
 INTO v_line_count,v_gross,v_canonical_lines
 FROM (SELECT id,total_minor FROM public.invoice_lines
  WHERE shop_id=p_shop AND invoice_id=v_invoice.id ORDER BY id LIMIT 1001) l;
 IF v_line_count NOT BETWEEN 1 AND 1000 OR v_gross>9223372036854775807 OR
  v_invoice.discount_minor>v_gross OR
  v_gross-v_invoice.discount_minor<=0
 THEN RAISE EXCEPTION 'G17_REFUND_INVOICE_LINES_CHANGED' USING ERRCODE='23514'; END IF;
 v_net:=v_gross-v_invoice.discount_minor;
 SELECT * INTO v_tax_snapshot FROM public.invoice_tax_snapshots
  WHERE shop_id=p_shop AND invoice_id=v_invoice.id;
 IF FOUND THEN
   IF v_tax_snapshot.subtotal_minor<>v_net OR
    v_tax_snapshot.total_minor<>v_invoice.total_minor OR
    v_tax_snapshot.calculation_mode<>'EXCLUSIVE' OR
    v_tax_snapshot.rate_bps NOT BETWEEN 0 AND 10000 OR
    v_tax_snapshot.policy_version<0 OR
    v_tax_snapshot.subtotal_minor+v_tax_snapshot.tax_minor<>v_tax_snapshot.total_minor OR
    floor((v_net*v_tax_snapshot.rate_bps+5000)/10000)<>v_tax_snapshot.tax_minor
   THEN RAISE EXCEPTION 'G17_REFUND_TAX_SOURCE_CHANGED' USING ERRCODE='23514'; END IF;
   v_tax_raw:=jsonb_build_array(v_tax_snapshot.subtotal_minor::text,
    v_tax_snapshot.tax_minor::text,v_tax_snapshot.total_minor::text,
    v_tax_snapshot.policy_version::text,v_tax_snapshot.rate_bps,
    v_tax_snapshot.calculation_mode);
 ELSE v_tax_raw:='null'::jsonb; END IF;
 IF v_net+COALESCE(v_tax_snapshot.tax_minor,0)<>v_invoice.total_minor
 THEN RAISE EXCEPTION 'G17_REFUND_INVOICE_TOTAL_CHANGED' USING ERRCODE='23514'; END IF;
 v_invoice_digest:=encode(sha256(convert_to(jsonb_build_array('GL_DB_INVOICE_ISSUE_V1',
   p_shop::text,v_invoice.id::text,
   to_char(v_invoice.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
   v_invoice.total_minor::text,v_invoice.discount_minor::text,
   v_canonical_lines,v_tax_raw)::text,'UTF8')),'hex');
 IF v_invoice_digest<>v_issue.source_digest THEN
   RAISE EXCEPTION 'G17_REFUND_ORIGINAL_INVOICE_CHANGED' USING ERRCODE='40001'; END IF;
 SELECT COALESCE(sum((l.value->>'amountMinor')::numeric)
   FILTER (WHERE l.value->>'lineId'='revenue' AND l.value->>'side'='CREDIT'),0),
   COALESCE(sum((l.value->>'amountMinor')::numeric)
   FILTER (WHERE l.value->>'lineId'='sales-tax' AND l.value->>'side'='CREDIT'),0)
 INTO v_revenue,v_tax FROM jsonb_array_elements(v_issue.lines) l(value);
 IF v_revenue<>v_net OR v_tax<>COALESCE(v_tax_snapshot.tax_minor,0) OR
   jsonb_array_length(v_issue.lines)<>(CASE WHEN v_tax>0 THEN 3 ELSE 2 END)
 THEN RAISE EXCEPTION 'G17_REFUND_ORIGINAL_JOURNAL_INCOMPLETE' USING ERRCODE='40001'; END IF;
 FOR v_payment IN SELECT * FROM public.invoice_payments p WHERE p.shop_id=p_shop AND
   p.invoice_id=v_invoice.id ORDER BY p.id FOR SHARE LOOP
  v_count:=v_count+1;
  IF v_count>100 OR v_payment.amount_minor<=0 OR
    v_payment.method NOT IN ('CASH','MANUAL_BANK','MANUAL_MOBILE') OR
    v_payment.received_at IS NULL OR v_payment.received_on IS NULL OR
    v_payment.received_at<v_invoice.created_at OR
    v_payment.received_at>v_refund.recorded_at OR
    v_payment.received_on<(v_invoice.created_at AT TIME ZONE 'Asia/Dhaka')::date OR
    v_payment.received_on>(v_payment.received_at AT TIME ZONE 'Asia/Dhaka')::date OR
    v_payment.received_on>v_refund_day
  THEN RAISE EXCEPTION 'G17_REFUND_PAYMENT_SOURCE_INVALID' USING ERRCODE='23514'; END IF;
  v_payment_digest:=encode(sha256(convert_to(jsonb_build_array('GL_DB_PAYMENT_SOURCE_V1',
    p_shop::text,v_payment.id::text,v_invoice.id::text,v_payment.method,
    v_payment.amount_minor::text,to_char(v_payment.received_on,'YYYY-MM-DD'),
    to_char(v_payment.received_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    to_char(v_invoice.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'))::text,'UTF8')),'hex');
  SELECT * INTO v_payment_post FROM public.gl_journal_entries j
   WHERE j.shop_id=p_shop AND j.source_kind='INVOICE_PAYMENT_RECORDED'
    AND j.source_id=v_payment.id::text;
  IF NOT FOUND OR v_payment_post.source_digest<>v_payment_digest OR
    v_payment_post.debit_minor<>v_payment.amount_minor OR
    v_payment_post.credit_minor<>v_payment.amount_minor OR
    NOT EXISTS(SELECT 1 FROM public.gl_journal_source_audit a WHERE a.shop_id=p_shop
      AND a.journal_id=v_payment_post.id AND a.source_kind='INVOICE_PAYMENT_RECORDED'
      AND a.source_id=v_payment.id::text AND a.source_digest=v_payment_digest)
  THEN RAISE EXCEPTION 'G17_REFUND_ORIGINAL_PAYMENT_JOURNAL_REQUIRED' USING ERRCODE='40001'; END IF;
  v_paid:=v_paid+v_payment.amount_minor;
  v_receipts:=v_receipts||jsonb_build_array(jsonb_build_array(
    v_payment.id::text,v_payment.amount_minor::text,v_payment_post.receipt_digest));
 END LOOP;
 IF v_count<1 OR v_paid<>v_invoice.total_minor OR
    (SELECT COALESCE(sum(p.amount_minor::numeric),0) FROM public.invoice_payments p
      WHERE p.shop_id=p_shop AND p.invoice_id=v_invoice.id)<>v_paid
 THEN RAISE EXCEPTION 'G17_REFUND_PAYMENT_COVERAGE_INCOMPLETE' USING ERRCODE='23514'; END IF;
 v_refund_digest:=encode(sha256(convert_to(jsonb_build_array('GL_DB_FULL_REFUND_V1',
   p_shop::text,p_refund::text,v_invoice.id::text,
   v_refund.amount_minor::text,v_refund.method,
   to_char(v_refund.recorded_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
   v_issue.receipt_digest,v_receipts)::text,'UTF8')),'hex');
 -- No mixed partial-state retry. A refund must own its linked original reversal
 -- and recorded clearing in one committed transaction.
 SELECT * INTO v_reversal FROM public.gl_journal_entries j
 WHERE j.shop_id=p_shop AND j.source_kind='JOURNAL_REVERSAL'
  AND j.source_id=v_issue.id::text;
 SELECT * INTO v_record FROM public.gl_journal_entries j
 WHERE j.shop_id=p_shop AND j.source_kind='REFUND_RECORDED'
  AND j.source_id=p_refund::text;
 IF v_record.id IS NOT NULL OR v_reversal.id IS NOT NULL THEN
  IF v_record.id IS NULL OR v_reversal.id IS NULL OR
    v_record.source_digest<>v_refund_digest OR
    v_reversal.source_digest<>v_issue.receipt_digest OR
    v_reversal.reverses_id<>v_issue.id OR
    v_record.effective_day<>v_refund_day OR
    v_reversal.effective_day<>v_refund_day OR
    NOT EXISTS(SELECT 1 FROM public.gl_journal_source_audit a WHERE
      a.shop_id=p_shop AND a.journal_id=v_record.id AND
      a.source_kind='REFUND_RECORDED' AND a.source_id=p_refund::text
      AND a.source_digest=v_refund_digest)
  THEN RAISE EXCEPTION 'G17_REFUND_JOURNAL_SOURCE_CONFLICT' USING ERRCODE='40001'; END IF;
  invoice_reversal_id:=v_reversal.id;recorded_refund_id:=v_record.id;exact_replay:=true;
  RETURN NEXT;RETURN;
 END IF;
 SELECT * INTO v_fiscal FROM public.gl_fiscal_policies WHERE shop_id=p_shop FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G17_REFUND_FISCAL_REQUIRED' USING ERRCODE='40001'; END IF;
 SELECT * INTO v_map FROM public.gl_payment_mapping_revisions
  WHERE shop_id=p_shop ORDER BY revision DESC LIMIT 1 FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G17_REFUND_MAPPING_REQUIRED' USING ERRCODE='40001'; END IF;
 v_code:=CASE v_refund.method WHEN 'CASH' THEN 'CASH_RECORDED_CLEARING'
    WHEN 'MANUAL_BANK' THEN 'MANUAL_BANK_CLEARING' ELSE 'MANUAL_MOBILE_CLEARING' END;
 FOR v_source,v_kind IN SELECT 'RECEIVABLE','receivable'
  UNION ALL SELECT v_code,'recorded-refund-clearing' LOOP
  v_ar:=v_map.slots->v_source;
  IF v_ar IS NULL OR jsonb_typeof(v_ar)<>'object' OR
    jsonb_typeof(v_ar->'accountId')<>'string' OR
    jsonb_typeof(v_ar->'accountRevision')<>'string' OR
    NOT COALESCE(v_ar->>'accountId' ~ '^[0-9a-f-]{36}$',false) OR
    NOT COALESCE(v_ar->>'accountRevision' ~ '^[1-9][0-9]{0,15}$',false)
  THEN RAISE EXCEPTION 'G17_REFUND_MAPPING_SLOT_MISSING' USING ERRCODE='40001'; END IF;
  SELECT * INTO v_asset FROM public.gl_chart_accounts a WHERE
    a.shop_id=p_shop AND a.id=(v_ar->>'accountId')::uuid FOR SHARE;
  IF NOT FOUND OR NOT v_asset.active OR v_asset.kind<>'ASSET' OR
    v_asset.revision::text<>v_ar->>'accountRevision' OR
    (v_source='RECEIVABLE' AND v_asset.id<>(SELECT (l.value->>'accountId')::uuid
      FROM jsonb_array_elements(v_issue.lines) l(value) WHERE l.value->>'lineId'='receivable')) OR
    (v_source<>'RECEIVABLE' AND v_asset.id=(SELECT (l.value->>'accountId')::uuid
      FROM jsonb_array_elements(v_issue.lines) l(value) WHERE l.value->>'lineId'='receivable'))
  THEN RAISE EXCEPTION 'G17_REFUND_RECEIVABLE_OR_CLEARING_STALE' USING ERRCODE='40001'; END IF;
  v_refund_lines:=COALESCE(v_refund_lines,'[]'::jsonb)||jsonb_build_array(jsonb_build_object(
   'lineId',v_kind,'accountId',v_asset.id::text,'accountRevision',v_asset.revision::text,
   'side',CASE v_kind WHEN 'receivable' THEN 'DEBIT' ELSE 'CREDIT' END,
   'amountMinor',v_refund.amount_minor::text));
 END LOOP;
 SELECT jsonb_agg((l.value-'accountCode'-'accountName'-'accountKind')||
    jsonb_build_object('side',
      CASE l.value->>'side' WHEN 'DEBIT' THEN 'CREDIT' ELSE 'DEBIT' END)
    ORDER BY l.value->>'lineId')
 INTO v_rev_lines FROM jsonb_array_elements(v_issue.lines) l(value);
 INSERT INTO public.gl_journal_entries(shop_id,id,effective_day,source_kind,source_id,
  source_digest,fiscal_revision,mapping_revision,reverses_id,lines,
  debit_minor,credit_minor,receipt_digest)
 VALUES(p_shop,gen_random_uuid(),v_refund_day,'JOURNAL_REVERSAL',v_issue.id::text,
  v_issue.receipt_digest,v_fiscal.revision,v_issue.mapping_revision,v_issue.id,
  v_rev_lines,1,1,repeat('0',64)) RETURNING * INTO v_reversal;
 INSERT INTO public.gl_journal_source_audit(shop_id,journal_id,source_kind,source_id,source_digest,actor_id)
 VALUES(p_shop,v_reversal.id,'JOURNAL_REVERSAL',v_issue.id::text,v_issue.receipt_digest,v_actor);
 INSERT INTO public.gl_journal_entries(shop_id,id,effective_day,source_kind,source_id,
  source_digest,fiscal_revision,mapping_revision,reverses_id,lines,
  debit_minor,credit_minor,receipt_digest)
 VALUES(p_shop,gen_random_uuid(),v_refund_day,'REFUND_RECORDED',p_refund::text,
  v_refund_digest,v_fiscal.revision,v_map.revision,NULL,v_refund_lines,
  1,1,repeat('0',64)) RETURNING * INTO v_record;
 INSERT INTO public.gl_journal_source_audit(shop_id,journal_id,source_kind,source_id,source_digest,actor_id)
 VALUES(p_shop,v_record.id,'REFUND_RECORDED',p_refund::text,v_refund_digest,v_actor);
 invoice_reversal_id:=v_reversal.id;recorded_refund_id:=v_record.id;exact_replay:=false;
 RETURN NEXT;
END $post$;
REVOKE ALL ON FUNCTION g17_post_full_immediate_refund_engine(uuid,uuid) FROM PUBLIC,ozzyl_app;
