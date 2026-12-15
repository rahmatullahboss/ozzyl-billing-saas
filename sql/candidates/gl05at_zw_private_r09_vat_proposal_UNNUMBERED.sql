-- GL05AT-ZW: Owner-authenticated R09 EXCLUSIVE VAT Partial Return *proposal*.
-- Private / UNNUMBERED / read-only / no G16 source, journal, stock or refund write.
-- SQL236 currently rejects VAT-bearing G16 return source. This SQL NEVER
-- authorizes credit, tax adjustment, accounting or cash/provider settlement.
-- Input p_proposals are hypothetical quantities only, NOT G16 source records.
CREATE FUNCTION public.g17_private_r09_vat_return_proposal(
 p_shop uuid,p_invoice uuid,p_proposals jsonb
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
 SET search_path=pg_catalog,public AS $proposal$
DECLARE
 v_actor uuid;v_invoice public.invoices%ROWTYPE;
 v_tax public.invoice_tax_snapshots%ROWTYPE;
 v_gross numeric;v_count int;v_doc_count int;v_tax_count int;
 v_revenue_alloc numeric:=0;v_vat_alloc numeric:=0;
 v_line record;v_line_net numeric;v_line_vat numeric;
 v_state jsonb:='{}'::jsonb;v_entry jsonb;
 v_doc jsonb;v_row jsonb;v_doc_id text;v_line_id text;
 v_seen_docs text[]:='{}';v_seen_lines text[];
 v_lines_seen int:=0;
 v_rows jsonb;v_docs jsonb:='[]'::jsonb;
 v_qty numeric;v_prior numeric;v_net_credit numeric;v_vat_credit numeric;
 v_doc_net numeric;v_doc_vat numeric;v_return_net numeric:=0;v_return_vat numeric:=0;
 v_remaining numeric;v_paid numeric;
BEGIN
 IF p_shop IS NULL OR p_invoice IS NULL OR
   current_setting('transaction_isolation') IS DISTINCT FROM 'repeatable read' OR
   current_setting('transaction_read_only') IS DISTINCT FROM 'on'
 THEN RAISE EXCEPTION 'G17_ZW_SNAPSHOT_READ_ONLY_REQUIRED' USING ERRCODE='42501'; END IF;
 IF NULLIF(current_setting('app.shop_id',true),'')::uuid IS DISTINCT FROM p_shop
   OR NOT public.g17_chart_owner_authorized(p_shop)
 THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 SELECT s.user_id INTO v_actor FROM public.sessions s
  WHERE s.token_hash=encode(sha256(convert_to(
    NULLIF(current_setting('app.g17_bearer_token',true),''),'UTF8')),'hex')
    AND s.expires_at>clock_timestamp() LIMIT 1;
 IF v_actor IS NULL
 THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 SELECT * INTO v_invoice FROM public.invoices i
  WHERE i.shop_id=p_shop AND i.id=p_invoice;
 IF NOT FOUND OR v_invoice.tracked_order IS DISTINCT FROM true
   OR v_invoice.status IS DISTINCT FROM 'POSTED' OR v_invoice.voided_at IS NOT NULL
   OR v_invoice.created_at IS NULL OR v_invoice.created_at>clock_timestamp()
   OR v_invoice.total_minor IS NULL OR v_invoice.total_minor<=0
   OR v_invoice.total_minor>9007199254740991
   OR v_invoice.discount_minor IS NULL OR v_invoice.discount_minor<0
   OR v_invoice.paid_minor IS NULL OR v_invoice.paid_minor<0
   OR v_invoice.paid_minor>v_invoice.total_minor
 THEN RAISE EXCEPTION 'G17_ZW_ORIGINAL_INVOICE_INVALID' USING ERRCODE='23514'; END IF;
 -- Preview only a clean original; no signed VAT-bearing partial G16 source
 -- currently exists. Never silently exclude existing returns/refund records.
 IF EXISTS(SELECT 1 FROM public.invoice_order_returns d
     WHERE d.shop_id=p_shop AND d.invoice_id=p_invoice)
  OR EXISTS(SELECT 1 FROM public.invoice_order_partial_returns d
     WHERE d.shop_id=p_shop AND d.invoice_id=p_invoice)
  OR EXISTS(SELECT 1 FROM public.refund_records r
     WHERE r.shop_id=p_shop AND r.invoice_id=p_invoice)
  OR EXISTS(SELECT 1 FROM public.invoice_payments p
     WHERE p.shop_id=p_shop AND p.invoice_id=p_invoice
      AND (p.amount_minor IS NULL OR p.amount_minor<=0
       OR p.g16_correction_source_payment_id IS NOT NULL
       OR p.g16_correction_paired_payment_id IS NOT NULL))
  OR (SELECT COALESCE(sum(p.amount_minor::numeric),0)
      FROM public.invoice_payments p
      WHERE p.shop_id=p_shop AND p.invoice_id=p_invoice)<>v_invoice.paid_minor
 THEN RAISE EXCEPTION 'G17_ZW_ORIGINAL_MONEY_OR_RETURN_HISTORY_UNSAFE' USING ERRCODE='23514'; END IF;
 SELECT count(*)::int,COALESCE(sum(l.total_minor::numeric),0) INTO v_count,v_gross
  FROM (SELECT total_minor FROM public.invoice_lines l
      WHERE l.shop_id=p_shop AND l.invoice_id=p_invoice LIMIT 101) l;
 IF v_count NOT BETWEEN 1 AND 100 OR v_gross<=0
  OR v_count<>(SELECT count(DISTINCT l.id) FROM public.invoice_lines l
    WHERE l.shop_id=p_shop AND l.invoice_id=p_invoice)
  OR v_gross>9007199254740991 OR v_invoice.discount_minor>=v_gross
  OR EXISTS(SELECT 1 FROM public.invoice_lines l
   WHERE l.shop_id=p_shop AND l.invoice_id=p_invoice
    AND (l.id IS NULL OR l.line_no IS NULL OR l.line_no<0
      OR l.total_minor IS NULL OR l.total_minor<=0
      OR l.quantity IS NULL OR l.quantity<=0
      OR l.quantity<>trunc(l.quantity) OR l.quantity>1000000000))
 THEN RAISE EXCEPTION 'G17_ZW_ORIGINAL_LINES_INVALID' USING ERRCODE='23514'; END IF;
 SELECT count(*)::int INTO v_tax_count FROM (
  SELECT 1 FROM public.invoice_tax_snapshots t
  WHERE t.shop_id=p_shop AND t.invoice_id=p_invoice LIMIT 2) bounded;
 IF v_tax_count<>1
 THEN RAISE EXCEPTION 'G17_ZW_TAX_SNAPSHOT_CARDINALITY_INVALID' USING ERRCODE='23514'; END IF;
 SELECT * INTO v_tax FROM public.invoice_tax_snapshots t
   WHERE t.shop_id=p_shop AND t.invoice_id=p_invoice;
 IF NOT FOUND OR v_tax.calculation_mode IS DISTINCT FROM 'EXCLUSIVE'
   OR v_tax.subtotal_minor IS NULL OR v_tax.subtotal_minor<=0
   OR v_tax.tax_minor IS NULL OR v_tax.tax_minor<=0
   OR v_tax.rate_bps IS NULL OR v_tax.rate_bps NOT BETWEEN 1 AND 10000
   OR v_tax.policy_version IS NULL OR v_tax.policy_version<0
   OR v_tax.total_minor IS DISTINCT FROM v_invoice.total_minor
   OR v_tax.subtotal_minor IS DISTINCT FROM (v_gross-v_invoice.discount_minor)
   OR v_tax.subtotal_minor+v_tax.tax_minor<>v_tax.total_minor
   OR floor((v_tax.subtotal_minor::numeric*v_tax.rate_bps+5000)/10000)<>v_tax.tax_minor
 THEN RAISE EXCEPTION 'G17_ZW_TAX_SNAPSHOT_UNVERIFIED' USING ERRCODE='23514'; END IF;
 IF jsonb_typeof(p_proposals) IS DISTINCT FROM 'array'
 THEN RAISE EXCEPTION 'G17_ZW_PROPOSALS_MUST_BE_ARRAY' USING ERRCODE='23514'; END IF;
 v_doc_count:=jsonb_array_length(p_proposals);
 IF v_doc_count NOT BETWEEN 1 AND 50
 THEN RAISE EXCEPTION 'G17_ZW_PROPOSAL_COUNT_OUT_OF_BOUNDS' USING ERRCODE='23514'; END IF;
 -- Deterministic G16 line ordering: non-last floor and exact last residual.
 -- This is only an engineering hypothesis, NOT an adopted VAT-return policy.
 FOR v_line IN SELECT l.*,row_number() OVER (ORDER BY l.line_no,l.id) rn,
      count(*) OVER () n
    FROM public.invoice_lines l WHERE l.shop_id=p_shop AND l.invoice_id=p_invoice
    ORDER BY l.line_no,l.id
 LOOP
  IF v_line.rn=v_line.n THEN
   v_line_net:=v_tax.subtotal_minor-v_revenue_alloc;
   v_line_vat:=v_tax.tax_minor-v_vat_alloc;
  ELSE
   v_line_net:=floor(v_line.total_minor::numeric*v_tax.subtotal_minor/v_gross);
   v_line_vat:=floor(v_line_net*v_tax.tax_minor/v_tax.subtotal_minor);
  END IF;
  IF v_line_net<=0 OR v_line_vat<0
    OR v_revenue_alloc+v_line_net>v_tax.subtotal_minor
    OR v_vat_alloc+v_line_vat>v_tax.tax_minor
  THEN RAISE EXCEPTION 'G17_ZW_LINE_ALLOCATION_INVALID' USING ERRCODE='23514'; END IF;
  v_revenue_alloc:=v_revenue_alloc+v_line_net;
  v_vat_alloc:=v_vat_alloc+v_line_vat;
  v_state:=v_state||jsonb_build_object(v_line.id::text,
    jsonb_build_object('quantity',v_line.quantity::text,
    'net',v_line_net::bigint::text,
    'vat',v_line_vat::bigint::text,'returned','0'));
 END LOOP;
 IF v_revenue_alloc<>v_tax.subtotal_minor OR v_vat_alloc<>v_tax.tax_minor
 THEN RAISE EXCEPTION 'G17_ZW_ORIGINAL_ALLOCATION_INCOMPLETE' USING ERRCODE='23514'; END IF;
 FOR v_doc IN SELECT value FROM jsonb_array_elements(p_proposals)
 LOOP
  IF jsonb_typeof(v_doc) IS DISTINCT FROM 'object' OR
    (SELECT count(*) FROM jsonb_object_keys(v_doc))<>2 OR
    jsonb_typeof(v_doc->'documentId') IS DISTINCT FROM 'string' OR
    jsonb_typeof(v_doc->'lines') IS DISTINCT FROM 'array'
  THEN RAISE EXCEPTION 'G17_ZW_DOCUMENT_SHAPE_INVALID' USING ERRCODE='23514'; END IF;
  v_doc_id:=v_doc->>'documentId';
  IF v_doc_id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    OR v_doc_id=ANY(v_seen_docs)
  THEN RAISE EXCEPTION 'G17_ZW_DOCUMENT_ID_DUPLICATED' USING ERRCODE='23514'; END IF;
  v_seen_docs:=array_append(v_seen_docs,v_doc_id);
  IF jsonb_array_length(v_doc->'lines') NOT BETWEEN 1 AND 50
  THEN RAISE EXCEPTION 'G17_ZW_DOCUMENT_LINES_OUT_OF_BOUNDS' USING ERRCODE='23514'; END IF;
  v_seen_lines:='{}';v_doc_net:=0;v_doc_vat:=0;v_rows:='[]'::jsonb;
  FOR v_row IN SELECT value FROM jsonb_array_elements(v_doc->'lines')
  LOOP
   v_lines_seen:=v_lines_seen+1;
   IF v_lines_seen>500 OR jsonb_typeof(v_row) IS DISTINCT FROM 'object'
     OR (SELECT count(*) FROM jsonb_object_keys(v_row))<>2
     OR jsonb_typeof(v_row->'invoiceLineId') IS DISTINCT FROM 'string'
     OR jsonb_typeof(v_row->'quantity') IS DISTINCT FROM 'string'
   THEN RAISE EXCEPTION 'G17_ZW_RETURN_LINE_SHAPE_INVALID' USING ERRCODE='23514'; END IF;
   v_line_id:=v_row->>'invoiceLineId';
   IF v_line_id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    OR v_line_id=ANY(v_seen_lines) OR NOT (v_state ? v_line_id)
   THEN RAISE EXCEPTION 'G17_ZW_RETURN_LINE_NOT_OWNED_OR_DUPLICATE' USING ERRCODE='23514'; END IF;
   v_seen_lines:=array_append(v_seen_lines,v_line_id);
   IF (v_row->>'quantity') !~ '^[1-9][0-9]{0,9}$'
   THEN RAISE EXCEPTION 'G17_ZW_RETURN_QUANTITY_INVALID' USING ERRCODE='23514'; END IF;
   v_qty:=(v_row->>'quantity')::numeric;
   v_entry:=v_state->v_line_id;
   v_prior:=(v_entry->>'returned')::numeric;
   IF v_qty<=0 OR v_qty>1000000000 OR v_prior+v_qty>(v_entry->>'quantity')::numeric
   THEN RAISE EXCEPTION 'G17_ZW_RETURN_QUANTITY_EXCEEDS_ORIGINAL' USING ERRCODE='23514'; END IF;
   v_net_credit:=floor((v_entry->>'net')::numeric*(v_prior+v_qty)/(v_entry->>'quantity')::numeric)
     -floor((v_entry->>'net')::numeric*v_prior/(v_entry->>'quantity')::numeric);
   v_vat_credit:=floor((v_entry->>'vat')::numeric*(v_prior+v_qty)/(v_entry->>'quantity')::numeric)
     -floor((v_entry->>'vat')::numeric*v_prior/(v_entry->>'quantity')::numeric);
   IF v_net_credit<0 OR v_vat_credit<0
   THEN RAISE EXCEPTION 'G17_ZW_CUMULATIVE_CREDIT_INVALID' USING ERRCODE='23514'; END IF;
   v_state:=jsonb_set(v_state,ARRAY[v_line_id,'returned'],to_jsonb((v_prior+v_qty)::bigint::text));
   v_doc_net:=v_doc_net+v_net_credit;v_doc_vat:=v_doc_vat+v_vat_credit;
   v_rows:=v_rows||jsonb_build_array(jsonb_build_object(
     'invoiceLineId',v_line_id,'quantity',v_qty::bigint::text,
     'proposedNetCreditMinor',v_net_credit::bigint::text,
     'proposedVatCreditMinor',v_vat_credit::bigint::text,
     'proposedCombinedCreditMinor',(v_net_credit+v_vat_credit)::bigint::text));
  END LOOP;
  IF v_doc_net+v_doc_vat<=0
  THEN RAISE EXCEPTION 'G17_ZW_ZERO_VALUE_RETURN' USING ERRCODE='23514'; END IF;
  v_return_net:=v_return_net+v_doc_net;
  v_return_vat:=v_return_vat+v_doc_vat;
  v_remaining:=v_invoice.total_minor-v_return_net-v_return_vat;
  IF v_return_net>v_tax.subtotal_minor OR v_return_vat>v_tax.tax_minor
    OR v_remaining<0
  THEN RAISE EXCEPTION 'G17_ZW_CREDIT_EXCEEDS_ORIGINAL' USING ERRCODE='23514'; END IF;
  v_docs:=v_docs||jsonb_build_array(jsonb_build_object(
    'documentId',v_doc_id,'lines',v_rows,
    'proposedNetCreditMinor',v_doc_net::bigint::text,
    'proposedVatCreditMinor',v_doc_vat::bigint::text,
    'proposedCombinedCreditMinor',(v_doc_net+v_doc_vat)::bigint::text,
    'additionalRefundRequiredMinor',
      greatest(0::numeric,v_invoice.paid_minor-v_remaining)::bigint::text));
 END LOOP;
 v_paid:=v_invoice.paid_minor;
 RETURN jsonb_build_object(
  'mode','GL05AT_ZW_UNAPPROVED_DB_R09_VAT_PREVIEW',
  'status','POLICY_REVIEW_REQUIRED',
  'shopId',p_shop::text,'invoiceId',p_invoice::text,
  'originalNetMinor',v_tax.subtotal_minor::text,
  'originalTaxMinor',v_tax.tax_minor::text,
  'originalInvoiceTotalMinor',v_invoice.total_minor::text,
  'taxRateBps',v_tax.rate_bps::text,'taxPolicyVersion',v_tax.policy_version::text,
  'proposedRevenueReductionMinor',v_return_net::bigint::text,
  'proposedTaxCreditMinor',v_return_vat::bigint::text,
  'proposedTotalCreditMinor',(v_return_net+v_return_vat)::bigint::text,
  'remainingRecordedDueBeforeSettlementMinor',
    (v_invoice.total_minor-v_return_net-v_return_vat-v_paid)::bigint::text,
  'suggestedDocuments',v_docs,
  'taxAllocationMinor',null,'taxAllocationApproved',false,
  'taxAdjustmentPosted',false,'receivableJournalPosted',false,
  'independentSettlementVerified',false,'canPostJournal',false,
  'blockers',jsonb_build_array(
    'CURRENT_G16_POSITIVE_VAT_RETURN_WRITER_NOT_COMPATIBLE',
    'RETURN_VAT_ALLOCATOR_NOT_ADOPTED_OR_STATUTORILY_VERIFIED'));
END $proposal$;
REVOKE ALL ON FUNCTION public.g17_private_r09_vat_return_proposal(uuid,uuid,jsonb)
 FROM PUBLIC,ozzyl_app;
