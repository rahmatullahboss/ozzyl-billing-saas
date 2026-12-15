-- GL05AT-ZR: narrow private, unnumbered, synthetic-PG18-only journal candidate.
-- Bounded (<=100 original, <=50/doc and <=500 return lines) fully-restocked
-- ordinary PCS invoice lines; zero tax and refund-free; audited original
-- recorded payment is permitted only below remaining AR. Canonical discount
-- replay applies. No exchange/full/mixed return. No normal app EXECUTE.
-- Financial journal Dr Sales Revenue/Cr AR; physical COGS Dr Asset/Cr COGS.
-- The linked GL05AM private writer is invoked in the SAME caller transaction.
-- Not installed, numbered, or executed in Production.
CREATE FUNCTION public.g17_post_tracked_partial_zero_tax_pair(
 p_shop uuid,p_invoice uuid,p_document uuid)
 RETURNS TABLE(cogs_journal_id uuid,revenue_journal_id uuid,
   revenue_receipt_digest text,exact_replay boolean)
 LANGUAGE plpgsql VOLATILE SECURITY DEFINER
 SET search_path=pg_catalog,public AS $pair$
DECLARE
 v_actor uuid;v_pair record;v_physical record;v_cogs record;v_check record;
 v_origin public.gl_journal_entries%ROWTYPE;
 v_existing public.gl_journal_entries%ROWTYPE;
 v_created public.gl_journal_entries%ROWTYPE;
 v_prior public.gl_journal_entries%ROWTYPE;
 v_map public.gl_payment_mapping_revisions%ROWTYPE;
 v_fiscal public.gl_fiscal_policies%ROWTYPE;
 v_ar public.gl_chart_accounts%ROWTYPE;v_rev public.gl_chart_accounts%ROWTYPE;
 v_invoice public.invoices%ROWTYPE;v_line public.invoice_lines%ROWTYPE;
 v_doc record;v_q record;v_prior_doc record;
 v_payment public.invoice_payments%ROWTYPE;v_payment_post public.gl_journal_entries%ROWTYPE;
 v_origin_ar jsonb;v_origin_rev jsonb;v_ar_slot jsonb;v_rev_slot jsonb;
 v_total numeric;v_gross numeric;v_line_net numeric;v_allocated numeric;v_more boolean;
 v_doc_credit numeric:=0;v_credit numeric:=0;
 v_prior_returned numeric:=0;v_expected numeric;v_all_credit numeric:=0;
 v_return_count int;v_doc_line_count int;
 v_count int;v_prior_count int:=0;v_prior_credit numeric:=0;
 v_payment_count int:=0;v_payment_total numeric:=0;v_payment_digest text;
 v_payment_receipts jsonb:='[]'::jsonb;
 v_digest text;v_prior_digest text;v_receipt text;v_lines jsonb;
BEGIN
 IF p_shop IS NULL OR p_invoice IS NULL OR p_document IS NULL
  OR NULLIF(current_setting('app.shop_id',true),'')::uuid IS DISTINCT FROM p_shop
  OR NOT public.g17_chart_owner_authorized(p_shop)
 THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 SELECT s.user_id INTO v_actor FROM public.sessions s
  WHERE s.token_hash=encode(sha256(convert_to(
   NULLIF(current_setting('app.g17_bearer_token',true),''),'UTF8')),'hex')
   AND s.expires_at>clock_timestamp() LIMIT 1;
 IF v_actor IS NULL THEN
  RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;

 -- Recompute immutable original Invoice + COGS digests and actual restock
 -- under the same original invoice lock as the G16 return/cost writer.
 SELECT * INTO v_pair FROM public.g17_lock_partial_original_pair(p_shop,p_invoice);
 SELECT * INTO v_physical FROM public.g17_lock_partial_return_physical_source(
   p_shop,p_invoice,p_document);
 IF v_pair.invoice_journal_id IS NULL OR v_pair.cogs_journal_id IS NULL
   OR v_physical.document_id IS DISTINCT FROM p_document
   OR v_physical.original_cogs_journal_id IS DISTINCT FROM v_pair.cogs_journal_id
   OR v_physical.source_digest IS NULL OR v_physical.restored_cost_minor<=0
 THEN RAISE EXCEPTION 'G17_ZR_ORIGINAL_OR_RESTOCK_UNPROVEN' USING ERRCODE='40001'; END IF;

 SELECT * INTO v_invoice FROM public.invoices i
  WHERE i.shop_id=p_shop AND i.id=p_invoice FOR SHARE;
 IF NOT FOUND OR v_invoice.status<>'POSTED' OR v_invoice.tracked_order IS DISTINCT FROM true
   OR v_invoice.voided_at IS NOT NULL OR v_invoice.total_minor<=0
   OR v_invoice.total_minor>9007199254740991
   OR v_invoice.discount_minor IS NULL OR v_invoice.discount_minor<0
   OR EXISTS(SELECT 1 FROM public.refund_records r
      WHERE r.shop_id=p_shop AND r.invoice_id=p_invoice)
   OR EXISTS(SELECT 1 FROM public.invoice_order_returns d
      WHERE d.shop_id=p_shop AND d.invoice_id=p_invoice)
 THEN RAISE EXCEPTION 'G17_ZR_ZERO_TAX_REFUND_FREE_SCOPE_ONLY' USING ERRCODE='23514'; END IF;
 SELECT count(*)::int INTO v_count FROM (
  SELECT 1 FROM public.invoice_tax_snapshots t
  WHERE t.shop_id=p_shop AND t.invoice_id=p_invoice LIMIT 2) tax;
 IF v_count>1 OR EXISTS(SELECT 1 FROM public.invoice_tax_snapshots t
     WHERE t.shop_id=p_shop AND t.invoice_id=p_invoice
       AND (t.tax_minor IS DISTINCT FROM 0
       OR t.subtotal_minor IS DISTINCT FROM v_invoice.total_minor
       OR t.total_minor IS DISTINCT FROM v_invoice.total_minor
       OR t.rate_bps IS DISTINCT FROM 0
       OR t.calculation_mode IS DISTINCT FROM 'EXCLUSIVE'))
 THEN RAISE EXCEPTION 'G17_ZR_ORIGINAL_TAX_NOT_ZERO' USING ERRCODE='23514'; END IF;
 SELECT count(*)::int,COALESCE(sum(l.total_minor::numeric),0)
  INTO v_count,v_gross FROM
  (SELECT total_minor FROM public.invoice_lines l WHERE
     l.shop_id=p_shop AND l.invoice_id=p_invoice LIMIT 101) l;
 IF v_count NOT BETWEEN 1 AND 100 OR v_gross>9007199254740991
  OR v_invoice.discount_minor>9007199254740991 OR v_invoice.discount_minor>v_gross
  OR v_gross-v_invoice.discount_minor IS DISTINCT FROM v_invoice.total_minor
  OR EXISTS(SELECT 1 FROM public.invoice_lines l
    WHERE l.shop_id=p_shop AND l.invoice_id=p_invoice
      AND (l.quantity IS NULL OR l.quantity<=0 OR l.quantity>1000000000
       OR l.quantity<>trunc(l.quantity) OR l.total_minor IS NULL
       OR l.total_minor<=0 OR l.total_minor>9007199254740991
       OR l.unit_code IS DISTINCT FROM 'PCS'))
 THEN RAISE EXCEPTION 'G17_ZR_ORIGINAL_LINES_OR_TOTAL_INVALID' USING ERRCODE='23514'; END IF;
 v_total:=v_invoice.total_minor;
 -- Payment receipts are not settlement evidence; they are verified,
 -- immutable original cash/manual clearing entries booked *before* returns.
 -- Never offset an AR credit beyond the original unrefunded receivable.
 IF v_invoice.paid_minor IS NULL OR v_invoice.paid_minor<0
   OR v_invoice.paid_minor>v_invoice.total_minor
   OR v_invoice.paid_minor>0 AND v_invoice.issue_branch_id IS NULL
 THEN RAISE EXCEPTION 'G17_ZP_ORIGINAL_PAID_SOURCE_INVALID' USING ERRCODE='23514'; END IF;
 FOR v_payment IN SELECT p.* FROM public.invoice_payments p
    WHERE p.shop_id=p_shop AND p.invoice_id=p_invoice
    ORDER BY p.id LIMIT 101 FOR SHARE
 LOOP
  v_payment_count:=v_payment_count+1;
  IF v_payment_count>100 OR v_payment.id IS NULL OR
    v_payment.amount_minor IS NULL OR v_payment.amount_minor<=0 OR
    v_payment.method NOT IN('CASH','MANUAL_BANK','MANUAL_MOBILE') OR
    v_payment.collected_branch_id IS DISTINCT FROM v_invoice.issue_branch_id OR
    v_payment.g16_correction_source_payment_id IS NOT NULL OR
    v_payment.g16_correction_paired_payment_id IS NOT NULL OR
    v_payment.received_at IS NULL OR
    v_payment.received_at<v_invoice.created_at OR
    v_payment.received_at>clock_timestamp() OR
    v_payment.received_on IS NULL OR
    v_payment.received_on<(v_invoice.created_at AT TIME ZONE 'Asia/Dhaka')::date OR
    v_payment.received_on>(v_payment.received_at AT TIME ZONE 'Asia/Dhaka')::date
  THEN RAISE EXCEPTION 'G17_ZP_PAYMENT_SOURCE_INVALID' USING ERRCODE='23514'; END IF;
  v_payment_digest:=encode(sha256(convert_to(jsonb_build_array(
    'GL_DB_TRACKED_PAYMENT_SOURCE_V1',p_shop::text,v_payment.id::text,
    v_invoice.id::text,v_payment.method,v_payment.amount_minor::text,
    to_char(v_payment.received_on,'YYYY-MM-DD'),
    to_char(v_payment.received_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    to_char(v_invoice.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
    )::text,'UTF8')),'hex');
  SELECT * INTO v_payment_post FROM public.gl_journal_entries j
   WHERE j.shop_id=p_shop AND j.source_kind='TRACKED_PAYMENT_RECORDED'
    AND j.source_id=(p_invoice::text||':'||v_payment.id::text);
  IF NOT FOUND OR v_payment_post.source_digest IS DISTINCT FROM v_payment_digest
    OR v_payment_post.debit_minor IS DISTINCT FROM v_payment.amount_minor
    OR v_payment_post.credit_minor IS DISTINCT FROM v_payment.amount_minor
    OR v_payment_post.reverses_id IS NOT NULL OR
    jsonb_array_length(v_payment_post.lines)<>2 OR
    (SELECT count(*) FROM public.gl_journal_source_audit a
      WHERE a.shop_id=p_shop AND a.journal_id=v_payment_post.id
        AND a.source_kind=v_payment_post.source_kind
        AND a.source_id=v_payment_post.source_id
        AND a.source_digest=v_payment_digest)<>1 OR
    (SELECT count(*) FROM jsonb_array_elements(v_payment_post.lines) l
      WHERE l->>'lineId'='receivable' AND l->>'side'='CREDIT'
       AND l->>'amountMinor'=v_payment.amount_minor::text)<>1 OR
    (SELECT count(*) FROM jsonb_array_elements(v_payment_post.lines) l
      WHERE l->>'lineId'='recorded-clearing' AND l->>'side'='DEBIT'
       AND l->>'amountMinor'=v_payment.amount_minor::text)<>1
  THEN RAISE EXCEPTION 'G17_ZP_BOOKED_PAYMENT_RECEIPT_REQUIRED' USING ERRCODE='40001'; END IF;
  v_payment_total:=v_payment_total+v_payment.amount_minor;
  v_payment_receipts:=v_payment_receipts||jsonb_build_array(jsonb_build_array(
   v_payment.id::text,v_payment.amount_minor::text,v_payment_post.receipt_digest));
 END LOOP;
 IF v_payment_total IS DISTINCT FROM v_invoice.paid_minor OR
   v_payment_count<>(SELECT count(*) FROM public.invoice_payments p
     WHERE p.shop_id=p_shop AND p.invoice_id=p_invoice)
 THEN RAISE EXCEPTION 'G17_ZP_PAYMENT_COVERAGE_INCOMPLETE' USING ERRCODE='23514'; END IF;
 SELECT * INTO v_origin FROM public.gl_journal_entries j WHERE
   j.shop_id=p_shop AND j.id=v_pair.invoice_journal_id FOR SHARE;
 IF NOT FOUND OR v_origin.source_kind<>'TRACKED_INVOICE_ISSUED'
  OR v_origin.source_id IS DISTINCT FROM p_invoice::text
  OR v_origin.source_digest IS DISTINCT FROM v_pair.invoice_source_digest
  OR v_origin.reverses_id IS NOT NULL
  OR v_origin.debit_minor IS DISTINCT FROM v_invoice.total_minor
  OR jsonb_array_length(v_origin.lines)<>2
  OR (SELECT count(*) FROM public.gl_journal_source_audit a
     WHERE a.shop_id=p_shop AND a.journal_id=v_origin.id
      AND a.source_kind=v_origin.source_kind AND a.source_id=v_origin.source_id
      AND a.source_digest=v_origin.source_digest)<>1
 THEN RAISE EXCEPTION 'G17_ZR_ORIGINAL_BOOKED_REVENUE_REQUIRED' USING ERRCODE='40001'; END IF;
 SELECT value INTO v_origin_ar FROM jsonb_array_elements(v_origin.lines)
   WHERE value->>'lineId'='receivable' AND value->>'side'='DEBIT'
   AND value->>'accountKind'='ASSET';
 SELECT value INTO v_origin_rev FROM jsonb_array_elements(v_origin.lines)
   WHERE value->>'lineId'='revenue' AND value->>'side'='CREDIT'
   AND value->>'accountKind'='REVENUE';
 IF EXISTS(SELECT 1 FROM public.gl_journal_entries j WHERE j.shop_id=p_shop
   AND j.source_kind='TRACKED_PAYMENT_RECORDED' AND
   j.source_id LIKE (p_invoice::text||':%') AND NOT EXISTS(
    SELECT 1 FROM public.invoice_payments p WHERE p.shop_id=p_shop
     AND p.invoice_id=p_invoice AND j.source_id=(p_invoice::text||':'||p.id::text)))
 THEN RAISE EXCEPTION 'G17_ZP_ORPHAN_PAYMENT_JOURNAL' USING ERRCODE='40001'; END IF;
 IF v_origin_ar IS NULL OR v_origin_rev IS NULL
   OR v_origin_ar->>'accountId'=v_origin_rev->>'accountId'
   OR EXISTS(SELECT 1 FROM public.gl_journal_entries j
     WHERE j.shop_id=p_shop AND j.source_kind='TRACKED_PAYMENT_RECORDED'
       AND j.source_id LIKE (p_invoice::text||':%')
       AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(j.lines) l
         WHERE l->>'lineId'='receivable' AND l->>'side'='CREDIT'
           AND l->>'accountId'=v_origin_ar->>'accountId'))
   OR v_origin_ar->>'amountMinor' IS DISTINCT FROM v_total::bigint::text
   OR v_origin_rev->>'amountMinor' IS DISTINCT FROM v_total::bigint::text
 THEN RAISE EXCEPTION 'G17_ZR_ORIGINAL_JOURNAL_LINES_INVALID' USING ERRCODE='40001'; END IF;

 -- Replay ALL G16 line credits in canonical chronological order.
 -- Replay G16 original line order (line_no,id) for discounted invoices:
 -- each non-last line floor(gross_line*invoice_net/gross_total), with the
 -- residual assigned exactly to the last line. With zero discount, all
 -- line nets equal line gross, including legacy test fixtures without line_no.
 -- Never floor a document aggregate or guess a VAT allocation.
 SELECT count(*)::int INTO v_count FROM (
  SELECT 1 FROM public.invoice_order_partial_returns d
    WHERE d.shop_id=p_shop AND d.invoice_id=p_invoice LIMIT 51) docs;
 IF v_count NOT BETWEEN 1 AND 50
 THEN RAISE EXCEPTION 'G17_ZR_DOCUMENT_LIMIT' USING ERRCODE='23514'; END IF;
 SELECT count(*)::int INTO v_return_count FROM (
  SELECT 1 FROM public.invoice_order_partial_return_lines q
   WHERE q.shop_id=p_shop AND q.invoice_id=p_invoice LIMIT 501) bounded;
 IF v_return_count NOT BETWEEN 1 AND 500
 THEN RAISE EXCEPTION 'G17_ZR_RETURN_LINE_LIMIT' USING ERRCODE='23514'; END IF;
 FOR v_doc IN SELECT d.* FROM public.invoice_order_partial_returns d
    WHERE d.shop_id=p_shop AND d.invoice_id=p_invoice
    ORDER BY d.recorded_at,d.id LIMIT 51
 LOOP
  v_doc_credit:=0;
  SELECT count(*)::int INTO v_doc_line_count FROM public.invoice_order_partial_return_lines q
    WHERE q.shop_id=p_shop AND q.invoice_id=p_invoice AND q.partial_return_id=v_doc.id;
  IF v_doc_line_count NOT BETWEEN 1 AND 50 OR
    v_doc_line_count<>(SELECT count(DISTINCT q.invoice_line_id)
      FROM public.invoice_order_partial_return_lines q
      WHERE q.shop_id=p_shop AND q.invoice_id=p_invoice
       AND q.partial_return_id=v_doc.id)
  THEN RAISE EXCEPTION 'G17_ZR_DOCUMENT_LINES_NOT_UNIQUE' USING ERRCODE='23514'; END IF;
  IF v_doc.credit_minor IS NULL OR v_doc.credit_minor<=0 OR
    v_doc.refund_minor IS DISTINCT FROM 0 OR
    v_doc.recorded_only IS DISTINCT FROM true OR
    v_doc.recorded_at IS NULL OR v_doc.recorded_at>clock_timestamp()
  THEN RAISE EXCEPTION 'G17_ZR_DOCUMENT_HEADER_INVALID' USING ERRCODE='23514'; END IF;
  FOR v_q IN SELECT q.* FROM public.invoice_order_partial_return_lines q
    WHERE q.shop_id=p_shop AND q.invoice_id=p_invoice AND q.partial_return_id=v_doc.id
    ORDER BY q.invoice_line_id LIMIT 51
  LOOP
   SELECT * INTO v_line FROM public.invoice_lines l
     WHERE l.shop_id=p_shop AND l.invoice_id=p_invoice
       AND l.id=v_q.invoice_line_id;
   IF NOT FOUND OR v_q.quantity IS NULL OR v_q.quantity<=0
     OR v_q.quantity<>trunc(v_q.quantity)
     OR v_q.restocked_pieces IS DISTINCT FROM v_q.quantity
     OR v_q.received_quantity IS DISTINCT FROM v_q.quantity
     OR v_q.unhanded_quantity IS DISTINCT FROM 0
     OR v_q.released_pieces IS DISTINCT FROM 0
     OR v_q.inspected IS DISTINCT FROM true
     OR v_q.restockable IS DISTINCT FROM true
     OR v_q.credit_minor IS NULL OR v_q.credit_minor<=0
   THEN RAISE EXCEPTION 'G17_ZR_RETURN_LINE_SOURCE_INVALID' USING ERRCODE='23514'; END IF;
   SELECT COALESCE(sum(q.quantity::numeric),0)
     INTO v_prior_returned FROM public.invoice_order_partial_return_lines q
    JOIN public.invoice_order_partial_returns d
      ON d.shop_id=q.shop_id AND d.invoice_id=q.invoice_id
       AND d.id=q.partial_return_id
    WHERE q.shop_id=p_shop AND q.invoice_id=p_invoice
     AND q.invoice_line_id=v_q.invoice_line_id
     AND (d.recorded_at,d.id)<(v_doc.recorded_at,v_doc.id);
   IF v_prior_returned<0 OR v_prior_returned+v_q.quantity>v_line.quantity
   THEN RAISE EXCEPTION 'G17_ZR_CUMULATIVE_RETURN_QUANTITY_OVERFLOW' USING ERRCODE='23514'; END IF;
   IF v_invoice.discount_minor=0 THEN
    v_line_net:=v_line.total_minor;
   ELSE
    IF v_line.line_no IS NULL OR EXISTS(SELECT 1 FROM public.invoice_lines l
        WHERE l.shop_id=p_shop AND l.invoice_id=p_invoice AND l.line_no IS NULL)
    THEN RAISE EXCEPTION 'G17_ZD_ORIGINAL_LINE_ORDER_UNKNOWN' USING ERRCODE='23514'; END IF;
    SELECT EXISTS(SELECT 1 FROM public.invoice_lines l
      WHERE l.shop_id=p_shop AND l.invoice_id=p_invoice
       AND (l.line_no,l.id)>(v_line.line_no,v_line.id)) INTO v_more;
    IF v_more THEN
     v_line_net:=floor(v_line.total_minor::numeric*v_total/v_gross);
    ELSE
     SELECT COALESCE(sum(floor(l.total_minor::numeric*v_total/v_gross)),0)
      INTO v_allocated FROM public.invoice_lines l
      WHERE l.shop_id=p_shop AND l.invoice_id=p_invoice
       AND (l.line_no,l.id)<(v_line.line_no,v_line.id);
     v_line_net:=v_total-v_allocated;
    END IF;
   END IF;
   IF v_line_net<=0
   THEN RAISE EXCEPTION 'G17_ZD_DISCOUNTED_LINE_NET_ZERO' USING ERRCODE='23514'; END IF;
   v_expected:=floor(v_line_net*(v_prior_returned+v_q.quantity)/v_line.quantity)
     -floor(v_line_net*v_prior_returned/v_line.quantity);
   IF v_q.credit_minor IS DISTINCT FROM v_expected OR v_expected<=0
   THEN RAISE EXCEPTION 'G17_ZR_CUMULATIVE_G16_LINE_CREDIT_CHANGED' USING ERRCODE='23514'; END IF;
   v_doc_credit:=v_doc_credit+v_expected;
  END LOOP;
  IF v_doc_credit IS DISTINCT FROM v_doc.credit_minor
  THEN RAISE EXCEPTION 'G17_ZR_DOCUMENT_CREDIT_SUM_MISMATCH' USING ERRCODE='23514'; END IF;
  v_all_credit:=v_all_credit+v_doc_credit;
  IF v_doc.id=p_document THEN v_credit:=v_doc_credit; END IF;
 END LOOP;
 IF v_credit<=0 OR v_all_credit>v_total OR
    v_invoice.paid_minor>v_total-v_all_credit OR
   EXISTS(SELECT 1 FROM public.invoice_order_partial_return_lines q
     WHERE q.shop_id=p_shop AND q.invoice_id=p_invoice AND NOT EXISTS(
      SELECT 1 FROM public.invoice_order_partial_returns d
       WHERE d.shop_id=q.shop_id AND d.invoice_id=q.invoice_id AND d.id=q.partial_return_id))
 THEN RAISE EXCEPTION 'G17_ZR_DOCUMENT_OR_TOTAL_INCOMPLETE' USING ERRCODE='23514'; END IF;

 SELECT * INTO v_map FROM public.gl_payment_mapping_revisions
  WHERE shop_id=p_shop ORDER BY revision DESC LIMIT 1 FOR SHARE;
 SELECT * INTO v_fiscal FROM public.gl_fiscal_policies
  WHERE shop_id=p_shop FOR SHARE;
 IF v_map.revision IS NULL OR v_fiscal.revision IS NULL
 THEN RAISE EXCEPTION 'G17_ZR_CHART_OR_FISCAL_MISSING' USING ERRCODE='40001'; END IF;
 v_ar_slot:=v_map.slots->'RECEIVABLE';
 v_rev_slot:=v_map.slots->'SALES_REVENUE';
 IF jsonb_typeof(v_ar_slot) IS DISTINCT FROM 'object' OR
  jsonb_typeof(v_rev_slot) IS DISTINCT FROM 'object' OR
  (v_ar_slot->>'accountId') IS DISTINCT FROM v_origin_ar->>'accountId' OR
  (v_rev_slot->>'accountId') IS DISTINCT FROM v_origin_rev->>'accountId' OR
  NOT COALESCE((v_ar_slot->>'accountRevision') ~ '^[1-9][0-9]{0,15}$',false) OR
  NOT COALESCE((v_rev_slot->>'accountRevision') ~ '^[1-9][0-9]{0,15}$',false)
 THEN RAISE EXCEPTION 'G17_ZR_CHART_MAPPING_CHANGED' USING ERRCODE='40001'; END IF;
 SELECT * INTO v_ar FROM public.gl_chart_accounts
   WHERE shop_id=p_shop AND id=(v_ar_slot->>'accountId')::uuid FOR SHARE;
 SELECT * INTO v_rev FROM public.gl_chart_accounts
   WHERE shop_id=p_shop AND id=(v_rev_slot->>'accountId')::uuid FOR SHARE;
 IF v_ar.id IS NULL OR NOT v_ar.active OR v_ar.kind<>'ASSET'
  OR v_ar.revision::text IS DISTINCT FROM v_ar_slot->>'accountRevision'
  OR v_rev.id IS NULL OR NOT v_rev.active OR v_rev.kind<>'REVENUE'
  OR v_rev.revision::text IS DISTINCT FROM v_rev_slot->>'accountRevision'
 THEN RAISE EXCEPTION 'G17_ZR_CHART_ACCOUNT_STALE' USING ERRCODE='40001'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.gl_accounting_periods p
  WHERE p.shop_id=p_shop
   AND p.period_start=date_trunc('month',v_physical.effective_day::timestamp)::date
   AND p.status='OPEN')
 THEN RAISE EXCEPTION 'G17_ZR_ACCOUNTING_PERIOD_CLOSED' USING ERRCODE='40001'; END IF;

 v_digest:=encode(sha256(convert_to(jsonb_build_array('GL_DB_TRACKED_PARTIAL_ZERO_TAX_REVENUE_V2',
   p_shop::text,p_invoice::text,p_document::text,v_origin.receipt_digest,
   v_physical.source_digest,v_payment_receipts,v_credit::bigint::text,
   v_physical.effective_day::text)::text,'UTF8')),'hex');

 -- Audited prior revenue credits MUST agree with current physical evidence
 -- and original booked Revenue/AR; old or extra rows block later posting.
 FOR v_prior IN SELECT j.* FROM public.gl_journal_entries j
   WHERE j.shop_id=p_shop AND j.source_kind='TRACKED_PARTIAL_ZERO_TAX_CREDIT'
     AND j.source_id LIKE (p_invoice::text||':%')
   ORDER BY j.source_id LIMIT 51
 LOOP
  v_prior_count:=v_prior_count+1;
  IF v_prior_count>50 THEN
   RAISE EXCEPTION 'G17_ZR_PRIOR_JOURNAL_OVERFLOW' USING ERRCODE='40001'; END IF;
  IF v_prior.source_id !~ ('^'||p_invoice::text||':[a-f0-9-]{36}$')
  THEN RAISE EXCEPTION 'G17_ZR_PRIOR_SOURCE_ID_INVALID' USING ERRCODE='40001'; END IF;
  SELECT * INTO v_prior_doc FROM public.invoice_order_partial_returns d
    WHERE d.shop_id=p_shop AND d.invoice_id=p_invoice
      AND d.id::text=split_part(v_prior.source_id,':',2);
  IF NOT FOUND THEN RAISE EXCEPTION 'G17_ZR_PRIOR_DOCUMENT_DISAPPEARED' USING ERRCODE='40001'; END IF;
  SELECT * INTO v_check FROM public.g17_lock_partial_return_physical_source(
    p_shop,p_invoice,split_part(v_prior.source_id,':',2)::uuid);
  v_prior_digest:=encode(sha256(convert_to(jsonb_build_array(
    'GL_DB_TRACKED_PARTIAL_ZERO_TAX_REVENUE_V2',p_shop::text,p_invoice::text,
    split_part(v_prior.source_id,':',2),v_origin.receipt_digest,v_check.source_digest,
    v_payment_receipts,v_prior_doc.credit_minor::text,v_check.effective_day::text)::text,'UTF8')),'hex');
  IF v_prior.source_digest IS DISTINCT FROM v_prior_digest OR
    v_prior.debit_minor IS DISTINCT FROM v_prior_doc.credit_minor OR
    v_prior.credit_minor IS DISTINCT FROM v_prior_doc.credit_minor OR
    v_prior.reverses_id IS NOT NULL OR
    v_prior.effective_day IS DISTINCT FROM v_check.effective_day OR
    jsonb_array_length(v_prior.lines)<>2 OR
    (SELECT count(*) FROM public.gl_journal_source_audit a
      WHERE a.shop_id=p_shop AND a.journal_id=v_prior.id
       AND a.source_kind=v_prior.source_kind AND a.source_id=v_prior.source_id
       AND a.source_digest=v_prior.source_digest)<>1 OR
    (SELECT count(*) FROM jsonb_array_elements(v_prior.lines) l WHERE
      (l->>'lineId'='partial-revenue-reduction' AND l->>'side'='DEBIT'
       AND l->>'accountId'=v_rev.id::text
       AND l->>'amountMinor'=v_prior_doc.credit_minor::text) OR
      (l->>'lineId'='partial-receivable-credit' AND l->>'side'='CREDIT'
       AND l->>'accountId'=v_ar.id::text
       AND l->>'amountMinor'=v_prior_doc.credit_minor::text))<>2
  THEN RAISE EXCEPTION 'G17_ZR_PRIOR_JOURNAL_SOURCE_CONFLICT' USING ERRCODE='40001'; END IF;
  v_prior_credit:=v_prior_credit+v_prior.debit_minor;
  IF v_prior.source_id=(p_invoice::text||':'||p_document::text) THEN v_existing:=v_prior; END IF;
 END LOOP;
 IF v_prior_credit>v_all_credit OR
  EXISTS(SELECT 1 FROM public.gl_journal_entries j
   WHERE j.shop_id=p_shop AND j.source_kind='TRACKED_PARTIAL_ZERO_TAX_CREDIT'
    AND j.source_id=(p_invoice::text||':'||p_document::text) AND
    (v_existing.id IS NULL OR j.id<>v_existing.id))
 THEN RAISE EXCEPTION 'G17_ZR_UNMATCHED_CREDIT_JOURNAL' USING ERRCODE='40001'; END IF;

 -- COGS and Revenue must use one transaction. Any error in revenue rolls
 -- back a newly created physical COGS journal and its audit row.
 SELECT * INTO v_cogs FROM public.g17_post_tracked_partial_cogs_engine(
   p_shop,p_invoice,p_document);
 IF v_cogs.journal_id IS NULL OR v_cogs.receipt_digest IS NULL
 THEN RAISE EXCEPTION 'G17_ZR_COGS_PAIR_REQUIRED' USING ERRCODE='40001'; END IF;
 IF v_existing.id IS NOT NULL THEN
  IF v_existing.source_digest IS DISTINCT FROM v_digest
   OR v_existing.debit_minor IS DISTINCT FROM v_credit
  THEN RAISE EXCEPTION 'G17_ZR_EXACT_REPLAY_CONFLICT' USING ERRCODE='40001'; END IF;
  cogs_journal_id:=v_cogs.journal_id;revenue_journal_id:=v_existing.id;
  revenue_receipt_digest:=v_existing.receipt_digest;exact_replay:=true;
  RETURN NEXT;RETURN;
 END IF;

 v_lines:=jsonb_build_array(
  jsonb_build_object('lineId','partial-revenue-reduction',
    'accountId',v_rev.id::text,'accountRevision',v_rev.revision::text,
    'side','DEBIT','amountMinor',v_credit::bigint::text),
  jsonb_build_object('lineId','partial-receivable-credit',
    'accountId',v_ar.id::text,'accountRevision',v_ar.revision::text,
    'side','CREDIT','amountMinor',v_credit::bigint::text));
 INSERT INTO public.gl_journal_entries(shop_id,id,effective_day,source_kind,
  source_id,source_digest,fiscal_revision,mapping_revision,reverses_id,
  lines,debit_minor,credit_minor,receipt_digest)
 VALUES(p_shop,gen_random_uuid(),v_physical.effective_day,
  'TRACKED_PARTIAL_ZERO_TAX_CREDIT',p_invoice::text||':'||p_document::text,v_digest,
  v_fiscal.revision,v_map.revision,NULL,v_lines,1,1,repeat('0',64))
 RETURNING * INTO v_created;
 INSERT INTO public.gl_journal_source_audit(shop_id,journal_id,source_kind,
  source_id,source_digest,actor_id)
 VALUES(p_shop,v_created.id,'TRACKED_PARTIAL_ZERO_TAX_CREDIT',
  p_invoice::text||':'||p_document::text,v_digest,v_actor);
 cogs_journal_id:=v_cogs.journal_id;revenue_journal_id:=v_created.id;
 revenue_receipt_digest:=v_created.receipt_digest;exact_replay:=false;
 RETURN NEXT;
END $pair$;
REVOKE ALL ON FUNCTION public.g17_post_tracked_partial_zero_tax_pair(uuid,uuid,uuid)
 FROM PUBLIC,ozzyl_app;
