-- GL05AT-ZA: PRIVATE / UNNUMBERED / READ-ONLY PostgreSQL 18 source lock.
-- Reuses GL05AL for original Invoice+COGS and return physical custody. Independently
-- replays ORIGINAL R09 EXCLUSIVE VAT and ZX signed G16 cumulative line allocations.
-- NO financial posting, tax adjustment, credit note or refund/settlement authority.
-- NOT a numbered migration; install only in an isolated, disposable PG18 QA DB.
CREATE FUNCTION public.g17_lock_vat_partial_finance_source_candidate(
 p_shop uuid,p_invoice uuid,p_document uuid
) RETURNS TABLE(
 net_credit_minor bigint,vat_credit_minor bigint,total_credit_minor bigint,
 restored_cost_minor bigint,original_net_minor bigint,original_vat_minor bigint,
 original_cost_minor bigint,effective_day date,source_digest text,
 original_invoice_receipt_digest text,original_cogs_receipt_digest text
) LANGUAGE plpgsql VOLATILE SECURITY DEFINER
 SET search_path=pg_catalog,public AS $proof$
DECLARE
 v_actor uuid;v_pair record;v_physical record;
 v_inv public.invoices%ROWTYPE;v_tax public.invoice_tax_snapshots%ROWTYPE;
 v_orig public.gl_journal_entries%ROWTYPE;
 v_orig_cogs public.gl_journal_entries%ROWTYPE;
 v_line record;v_q record;v_a public.g16_vat_partial_return_allocations_candidate%ROWTYPE;
 v_doc public.invoice_order_partial_returns%ROWTYPE;
 v_net numeric;v_tax_total numeric;v_gross numeric;
 v_line_net numeric;v_line_tax numeric;v_alloc_net numeric:=0;v_alloc_tax numeric:=0;
 v_prev_qty numeric;v_prev_net numeric;v_prev_tax numeric;
 v_line_delta_net numeric;v_line_delta_tax numeric;
 v_sum_net numeric:=0;v_sum_vat numeric:=0;v_target_net numeric:=0;
 v_target_vat numeric:=0;v_target_total numeric:=0;
 v_q_count int;v_allocation_count int;v_doc_count int;v_line_count int;
 v_target_lines jsonb;v_tax_digest text;
BEGIN
 IF p_shop IS NULL OR p_invoice IS NULL OR p_document IS NULL
   OR NULLIF(current_setting('app.shop_id',true),'')::uuid IS DISTINCT FROM p_shop
   OR NOT public.g17_chart_owner_authorized(p_shop)
 THEN RAISE EXCEPTION 'G17_ZA_OWNER_TENANT_REQUIRED' USING ERRCODE='42501'; END IF;
 SELECT s.user_id INTO v_actor FROM public.sessions s
  WHERE s.token_hash=encode(sha256(convert_to(
    NULLIF(current_setting('app.g17_bearer_token',true),''),'UTF8')),'hex')
    AND s.expires_at>clock_timestamp() LIMIT 1;
 IF v_actor IS NULL THEN
   RAISE EXCEPTION 'G17_ZA_OWNER_SESSION_REQUIRED' USING ERRCODE='42501'; END IF;

 -- GL05AL locks invoice and verifies BOTH immutable original journals and the
 -- genuine SALE+COGS evidence. GL05AL's physical function locks/validates
 -- the target RETURN movements + cost source (no cost inferred from price).
 SELECT * INTO v_pair FROM public.g17_lock_partial_original_pair(p_shop,p_invoice);
 SELECT * INTO v_physical FROM public.g17_lock_partial_return_physical_source(
   p_shop,p_invoice,p_document);
 IF v_pair.invoice_journal_id IS NULL OR v_pair.cogs_journal_id IS NULL
    OR v_physical.document_id IS DISTINCT FROM p_document
    OR v_physical.original_cogs_journal_id IS DISTINCT FROM v_pair.cogs_journal_id
    OR v_physical.restored_cost_minor IS NULL OR v_physical.restored_cost_minor<=0
    OR v_physical.restored_cost_minor>v_pair.original_cost_minor
    OR v_physical.source_digest !~ '^[a-f0-9]{64}$'
 THEN RAISE EXCEPTION 'G17_ZA_ORIGINAL_OR_PHYSICAL_UNVERIFIED' USING ERRCODE='40001'; END IF;
 SELECT * INTO v_inv FROM public.invoices i
  WHERE i.shop_id=p_shop AND i.id=p_invoice FOR SHARE;
 IF NOT FOUND OR v_inv.status IS DISTINCT FROM 'POSTED'
    OR v_inv.tracked_order IS DISTINCT FROM true OR v_inv.voided_at IS NOT NULL
    OR v_inv.created_at IS NULL OR v_inv.created_at>clock_timestamp()
    OR v_inv.paid_minor IS DISTINCT FROM 0
    OR v_inv.discount_minor IS NULL OR v_inv.discount_minor<0
    OR EXISTS(SELECT 1 FROM public.invoice_payments p
      WHERE p.shop_id=p_shop AND p.invoice_id=p_invoice)
    OR EXISTS(SELECT 1 FROM public.refund_records f
      WHERE f.shop_id=p_shop AND f.invoice_id=p_invoice)
    OR EXISTS(SELECT 1 FROM public.invoice_order_returns f
      WHERE f.shop_id=p_shop AND f.invoice_id=p_invoice)
 THEN RAISE EXCEPTION 'G17_ZA_UNPAID_REFUND_FREE_TRACKED_SCOPE_ONLY'
   USING ERRCODE='23514'; END IF;
 SELECT count(*) INTO v_doc_count FROM
   (SELECT 1 FROM public.invoice_order_partial_returns d
    WHERE d.shop_id=p_shop AND d.invoice_id=p_invoice LIMIT 51) d;
 SELECT count(*) INTO v_q_count FROM
   (SELECT 1 FROM public.invoice_order_partial_return_lines q
    WHERE q.shop_id=p_shop AND q.invoice_id=p_invoice LIMIT 501) q;
 SELECT count(*) INTO v_allocation_count FROM
   (SELECT 1 FROM public.g16_vat_partial_return_allocations_candidate a
    WHERE a.shop_id=p_shop AND a.invoice_id=p_invoice LIMIT 501) a;
 IF v_doc_count NOT BETWEEN 1 AND 50 OR v_q_count NOT BETWEEN 1 AND 500
    OR v_allocation_count<>v_q_count
    OR EXISTS(SELECT 1 FROM public.invoice_order_partial_returns d
      WHERE d.shop_id=p_shop AND d.invoice_id=p_invoice AND (
        d.credit_minor IS NULL OR d.credit_minor<=0
        OR d.refund_minor IS DISTINCT FROM 0
        OR d.recorded_only IS DISTINCT FROM true
        OR d.recorded_at IS NULL OR d.recorded_at<v_inv.created_at
        OR d.recorded_at>clock_timestamp()
        OR NOT EXISTS(SELECT 1 FROM public.invoice_order_partial_return_lines q
          WHERE q.shop_id=d.shop_id AND q.invoice_id=d.invoice_id
          AND q.partial_return_id=d.id)
        OR d.credit_minor IS DISTINCT FROM
          (SELECT COALESCE(sum(q.credit_minor::numeric),0)
           FROM public.invoice_order_partial_return_lines q
           WHERE q.shop_id=d.shop_id AND q.invoice_id=d.invoice_id
             AND q.partial_return_id=d.id)))
    OR EXISTS(SELECT 1 FROM public.g16_vat_partial_return_allocations_candidate a
      WHERE a.shop_id=p_shop AND a.invoice_id=p_invoice AND NOT EXISTS(
        SELECT 1 FROM public.invoice_order_partial_return_lines q
        WHERE q.shop_id=a.shop_id AND q.invoice_id=a.invoice_id
          AND q.partial_return_id=a.partial_return_id
          AND q.invoice_line_id=a.invoice_line_id
          AND q.credit_minor=a.total_credit_minor))
    OR EXISTS(SELECT 1 FROM public.invoice_order_partial_return_lines q
      WHERE q.shop_id=p_shop AND q.invoice_id=p_invoice AND NOT EXISTS(
        SELECT 1 FROM public.g16_vat_partial_return_allocations_candidate a
        WHERE a.shop_id=q.shop_id AND a.invoice_id=q.invoice_id
          AND a.partial_return_id=q.partial_return_id
          AND a.invoice_line_id=q.invoice_line_id
          AND a.total_credit_minor=q.credit_minor))
 THEN RAISE EXCEPTION 'G17_ZA_SIGNED_DOCUMENT_COVERAGE_INVALID' USING ERRCODE='23514'; END IF;
 SELECT * INTO v_doc FROM public.invoice_order_partial_returns d
   WHERE d.shop_id=p_shop AND d.invoice_id=p_invoice AND d.id=p_document FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G17_ZA_RETURN_DOCUMENT_NOT_FOUND' USING ERRCODE='23514'; END IF;

 SELECT * INTO v_tax FROM public.invoice_tax_snapshots t
   WHERE t.shop_id=p_shop AND t.invoice_id=p_invoice FOR SHARE;
 IF NOT FOUND OR v_tax.tax_minor IS NULL OR v_tax.tax_minor<=0
    OR v_tax.subtotal_minor IS NULL OR v_tax.subtotal_minor<=0
    OR v_tax.total_minor IS DISTINCT FROM v_inv.total_minor
    OR v_tax.calculation_mode IS DISTINCT FROM 'EXCLUSIVE'
    OR v_tax.rate_bps NOT BETWEEN 1 AND 10000
    OR v_tax.policy_version IS NULL OR v_tax.policy_version<0
    OR v_tax.subtotal_minor+v_tax.tax_minor<>v_tax.total_minor
    OR floor((v_tax.subtotal_minor::numeric*v_tax.rate_bps+5000)/10000)<>v_tax.tax_minor
 THEN RAISE EXCEPTION 'G17_ZA_ORIGINAL_R09_TAX_UNVERIFIED' USING ERRCODE='23514'; END IF;
 v_net:=v_tax.subtotal_minor;v_tax_total:=v_tax.tax_minor;
 v_tax_digest:=encode(sha256(convert_to(jsonb_build_array(
    'GL05AT_ZX_R09_EXCLUSIVE_V1',p_shop::text,p_invoice::text,
    v_tax.subtotal_minor::text,v_tax.tax_minor::text,v_tax.total_minor::text,
    v_tax.rate_bps,v_tax.policy_version)::text,'UTF8')),'hex');

 -- The original TRACKED Invoice must have ACTUALLY credited the same tax
 -- Liability, not merely billed VAT in an unbooked tax snapshot.
 SELECT * INTO v_orig FROM public.gl_journal_entries j
   WHERE j.shop_id=p_shop AND j.id=v_pair.invoice_journal_id FOR SHARE;
 SELECT * INTO v_orig_cogs FROM public.gl_journal_entries j
   WHERE j.shop_id=p_shop AND j.id=v_pair.cogs_journal_id FOR SHARE;
 IF v_orig.id IS NULL OR v_orig_cogs.id IS NULL
   OR v_orig.source_kind IS DISTINCT FROM 'TRACKED_INVOICE_ISSUED'
   OR v_orig.source_id IS DISTINCT FROM p_invoice::text
   OR v_orig.source_digest IS DISTINCT FROM v_pair.invoice_source_digest
   OR v_orig_cogs.source_kind IS DISTINCT FROM 'TRACKED_SALE_COGS_VERIFIED'
   OR v_orig_cogs.source_digest IS DISTINCT FROM v_pair.cogs_source_digest
   OR v_orig.debit_minor IS DISTINCT FROM v_inv.total_minor
   OR v_orig.credit_minor IS DISTINCT FROM v_inv.total_minor
   OR v_orig_cogs.debit_minor IS DISTINCT FROM v_pair.original_cost_minor
   OR jsonb_array_length(v_orig.lines)<>3
   OR (SELECT count(*) FROM jsonb_array_elements(v_orig.lines) j
      WHERE (j->>'lineId'='receivable' AND j->>'side'='DEBIT'
        AND j->>'accountKind'='ASSET'
        AND j->>'amountMinor'=v_inv.total_minor::text)
        OR (j->>'lineId'='revenue' AND j->>'side'='CREDIT'
        AND j->>'accountKind'='REVENUE'
        AND j->>'amountMinor'=v_net::bigint::text)
        OR (j->>'lineId'='sales-tax' AND j->>'side'='CREDIT'
        AND j->>'accountKind'='LIABILITY'
        AND j->>'amountMinor'=v_tax_total::bigint::text))<>3
 THEN RAISE EXCEPTION 'G17_ZA_ORIGINAL_BOOKED_TAX_LIABILITY_REQUIRED'
   USING ERRCODE='40001'; END IF;

 SELECT count(*)::int,COALESCE(sum(l.total_minor::numeric),0)
 INTO v_line_count,v_gross FROM (
   SELECT total_minor FROM public.invoice_lines
   WHERE shop_id=p_shop AND invoice_id=p_invoice LIMIT 101) l;
 IF v_line_count NOT BETWEEN 1 AND 100 OR v_gross<=0
   OR v_gross>9007199254740991
   OR v_gross-v_inv.discount_minor IS DISTINCT FROM v_net
   OR EXISTS(SELECT 1 FROM public.invoice_lines l
       WHERE l.shop_id=p_shop AND l.invoice_id=p_invoice
         AND (l.line_no IS NULL OR l.total_minor IS NULL OR l.total_minor<=0
          OR l.quantity IS NULL OR l.quantity<=0 OR l.quantity<>trunc(l.quantity)
          OR l.quantity>1000000000 OR l.unit_code IS DISTINCT FROM 'PCS'))
 THEN RAISE EXCEPTION 'G17_ZA_ORIGINAL_LINE_TOTAL_INVALID' USING ERRCODE='23514'; END IF;

 -- The exact same last-line residual arithmetic as ZX/G16, including
 -- chronological per-line cumulative fractional-cent allocation.
 FOR v_line IN SELECT l.*,row_number() OVER(ORDER BY l.line_no,l.id) AS rn,
    count(*) OVER() AS line_count FROM public.invoice_lines l
   WHERE l.shop_id=p_shop AND l.invoice_id=p_invoice ORDER BY l.line_no,l.id
 LOOP
   v_line_net:=CASE WHEN v_line.rn=v_line.line_count
       THEN v_net-v_alloc_net
       ELSE floor(v_line.total_minor::numeric*v_net/v_gross) END;
   v_line_tax:=CASE WHEN v_line.rn=v_line.line_count
       THEN v_tax_total-v_alloc_tax
       ELSE floor(v_line_net*v_tax_total/v_net) END;
   IF v_line_net<=0 OR v_line_tax<0
      OR v_line_net+v_alloc_net>v_net OR v_line_tax+v_alloc_tax>v_tax_total
   THEN RAISE EXCEPTION 'G17_ZA_ORIGINAL_LINE_SPLIT_INVALID' USING ERRCODE='23514'; END IF;
   v_alloc_net:=v_alloc_net+v_line_net;v_alloc_tax:=v_alloc_tax+v_line_tax;
   v_prev_qty:=0;v_prev_net:=0;v_prev_tax:=0;
   FOR v_q IN
     SELECT q.*,d.recorded_at AS document_at,d.actor_user_id AS document_actor
     FROM public.invoice_order_partial_return_lines q
     JOIN public.invoice_order_partial_returns d
      ON d.shop_id=q.shop_id AND d.invoice_id=q.invoice_id AND d.id=q.partial_return_id
     WHERE q.shop_id=p_shop AND q.invoice_id=p_invoice
       AND q.invoice_line_id=v_line.id
     ORDER BY d.recorded_at,d.id
   LOOP
     IF v_q.quantity IS NULL OR v_q.quantity<=0
       OR v_q.quantity<>trunc(v_q.quantity)
       OR v_prev_qty+v_q.quantity>v_line.quantity
       OR v_q.received_quantity IS DISTINCT FROM v_q.quantity
       OR v_q.unhanded_quantity IS DISTINCT FROM 0
       OR v_q.restocked_pieces IS DISTINCT FROM v_q.quantity
       OR v_q.released_pieces IS DISTINCT FROM 0
       OR v_q.inspected IS DISTINCT FROM true
       OR v_q.restockable IS DISTINCT FROM true
       OR v_q.credit_minor IS NULL OR v_q.credit_minor<=0
     THEN RAISE EXCEPTION 'G17_ZA_RETURN_LINE_NOT_FULLY_RESTOCKED'
       USING ERRCODE='23514'; END IF;
     v_line_delta_net:=floor(v_line_net*(v_prev_qty+v_q.quantity)/v_line.quantity)
       -floor(v_line_net*v_prev_qty/v_line.quantity);
     v_line_delta_tax:=floor(v_line_tax*(v_prev_qty+v_q.quantity)/v_line.quantity)
       -floor(v_line_tax*v_prev_qty/v_line.quantity);
     SELECT * INTO v_a FROM public.g16_vat_partial_return_allocations_candidate a
       WHERE a.shop_id=p_shop AND a.invoice_id=p_invoice
       AND a.partial_return_id=v_q.partial_return_id
       AND a.invoice_line_id=v_q.invoice_line_id;
     IF NOT FOUND OR v_a.net_credit_minor IS DISTINCT FROM v_line_delta_net
       OR v_a.vat_credit_minor IS DISTINCT FROM v_line_delta_tax
       OR v_a.total_credit_minor IS DISTINCT FROM v_line_delta_net+v_line_delta_tax
       OR v_a.total_credit_minor IS DISTINCT FROM v_q.credit_minor
       OR v_a.original_tax_policy_version IS DISTINCT FROM v_tax.policy_version
       OR v_a.tax_snapshot_digest IS DISTINCT FROM v_tax_digest
       OR v_a.actor_user_id IS DISTINCT FROM v_q.document_actor
     THEN RAISE EXCEPTION 'G17_ZA_SIGNED_VAT_ALLOCATION_SOURCE_DRIFT'
       USING ERRCODE='40001'; END IF;
     v_prev_qty:=v_prev_qty+v_q.quantity;
     v_prev_net:=v_prev_net+v_line_delta_net;
     v_prev_tax:=v_prev_tax+v_line_delta_tax;
     IF v_q.partial_return_id=p_document THEN
       v_target_net:=v_target_net+v_line_delta_net;
       v_target_vat:=v_target_vat+v_line_delta_tax;
       v_target_total:=v_target_total+v_line_delta_net+v_line_delta_tax;
     END IF;
   END LOOP;
   IF v_prev_net IS DISTINCT FROM floor(v_line_net*v_prev_qty/v_line.quantity)
     OR v_prev_tax IS DISTINCT FROM floor(v_line_tax*v_prev_qty/v_line.quantity)
   THEN RAISE EXCEPTION 'G17_ZA_CUMULATIVE_TAX_ROUNDING_CONFLICT'
     USING ERRCODE='40001'; END IF;
   v_sum_net:=v_sum_net+v_prev_net;v_sum_vat:=v_sum_vat+v_prev_tax;
 END LOOP;
 IF v_alloc_net IS DISTINCT FROM v_net OR v_alloc_tax IS DISTINCT FROM v_tax_total
   OR v_sum_net>v_net OR v_sum_vat>v_tax_total
   OR v_sum_net+v_sum_vat IS DISTINCT FROM
     (SELECT COALESCE(sum(d.credit_minor::numeric),0)
      FROM public.invoice_order_partial_returns d
      WHERE d.shop_id=p_shop AND d.invoice_id=p_invoice)
   OR v_target_net<=0 OR v_target_vat<=0 OR v_target_total<=0
   OR v_target_total IS DISTINCT FROM v_doc.credit_minor
   OR v_target_total>v_inv.total_minor
 THEN RAISE EXCEPTION 'G17_ZA_RETURN_REVENUE_VAT_TOTAL_INVALID'
   USING ERRCODE='23514'; END IF;
 SELECT jsonb_agg(jsonb_build_array(
   a.invoice_line_id::text,a.net_credit_minor::text,
   a.vat_credit_minor::text,a.total_credit_minor::text)
   ORDER BY l.line_no,l.id) INTO v_target_lines
 FROM public.g16_vat_partial_return_allocations_candidate a
 JOIN public.invoice_lines l ON l.shop_id=a.shop_id AND l.id=a.invoice_line_id
 WHERE a.shop_id=p_shop AND a.invoice_id=p_invoice
   AND a.partial_return_id=p_document;
 IF v_target_lines IS NULL OR jsonb_array_length(v_target_lines) NOT BETWEEN 1 AND 50
 THEN RAISE EXCEPTION 'G17_ZA_TARGET_ALLOCATION_MISSING' USING ERRCODE='23514'; END IF;
 -- Recheck principal after all locks. Sign only SQL-read original + signed ZX
 -- amounts and GL05AL original/physical receipts, never an API preview.
 IF NOT public.g17_chart_owner_authorized(p_shop)
 THEN RAISE EXCEPTION 'G17_ZA_OWNER_REVOKED' USING ERRCODE='42501'; END IF;
 net_credit_minor:=v_target_net::bigint;vat_credit_minor:=v_target_vat::bigint;
 total_credit_minor:=v_target_total::bigint;
 restored_cost_minor:=v_physical.restored_cost_minor;
 original_net_minor:=v_net::bigint;original_vat_minor:=v_tax_total::bigint;
 original_cost_minor:=v_pair.original_cost_minor;
 effective_day:=v_physical.effective_day;
 original_invoice_receipt_digest:=v_orig.receipt_digest;
 original_cogs_receipt_digest:=v_orig_cogs.receipt_digest;
 source_digest:=encode(sha256(convert_to(jsonb_build_array(
   'GL_DB_TRACKED_PARTIAL_VAT_FINANCE_SOURCE_V1',
   p_shop::text,p_invoice::text,p_document::text,v_tax_digest,
   v_orig.receipt_digest,v_orig_cogs.receipt_digest,
   v_physical.source_digest,v_target_net::bigint::text,
   v_target_vat::bigint::text,v_target_total::bigint::text,
   v_physical.restored_cost_minor::text,v_target_lines)::text,'UTF8')),'hex');
 RETURN NEXT;
END $proof$;
REVOKE ALL ON FUNCTION
 public.g17_lock_vat_partial_finance_source_candidate(uuid,uuid,uuid)
 FROM PUBLIC,ozzyl_app;
