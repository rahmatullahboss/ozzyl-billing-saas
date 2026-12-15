-- GL05AT-TX: same-transaction, original-tax + partial-line evidence.
-- PRIVATE MIGRATION-OWNER-ONLY SQL CANDIDATE. NOT registered, installed, or granted
-- to normal app. Does NOT calculate tax allocation or post GL/AR/refund/stock.
-- Requires GL05AS g17_private_partial_original_tax_evidence to be installed
-- under the same trusted owner role before this companion function.
CREATE FUNCTION public.g17_private_partial_credit_bundle(p_shop uuid,p_invoice uuid)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
 SET search_path=pg_catalog,public AS $bundle$
DECLARE
 v_actor uuid;v_tax jsonb;
 v_lines jsonb;v_docs jsonb;v_return_lines jsonb;
 v_line_count int;v_doc_count int;v_return_count int;
BEGIN
 IF p_shop IS NULL OR p_invoice IS NULL
  OR current_setting('transaction_isolation') IS DISTINCT FROM 'repeatable read'
  OR current_setting('transaction_read_only') IS DISTINCT FROM 'on'
 THEN RAISE EXCEPTION 'G17_PARTIAL_SNAPSHOT_READONLY_REQUIRED' USING ERRCODE='42501'; END IF;
 IF NULLIF(current_setting('app.shop_id',true),'')::uuid IS DISTINCT FROM p_shop
  OR NOT public.g17_chart_owner_authorized(p_shop)
 THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 SELECT s.user_id INTO v_actor FROM public.sessions s
 WHERE s.token_hash=encode(sha256(convert_to(
   NULLIF(current_setting('app.g17_bearer_token',true),''),'UTF8')),'hex')
 AND s.expires_at>clock_timestamp() LIMIT 1;
 IF v_actor IS NULL
 THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;

 -- Invoke the independent restricted GL05AS original proof *in this same
 -- statement/transaction*, not supplied by a client or earlier request.
 SELECT public.g17_private_partial_original_tax_evidence(p_shop,p_invoice)
 INTO v_tax;
 IF v_tax IS NULL OR v_tax->>'shopId' IS DISTINCT FROM p_shop::text
  OR v_tax->>'invoiceId' IS DISTINCT FROM p_invoice::text
 THEN RAISE EXCEPTION 'G17_PRIVATE_ORIGINAL_TAX_PROOF_INVALID' USING ERRCODE='23514'; END IF;

 SELECT count(*)::int INTO v_line_count FROM (
  SELECT 1 FROM public.invoice_lines l
  WHERE l.shop_id=p_shop AND l.invoice_id=p_invoice LIMIT 101) x;
 IF v_line_count NOT BETWEEN 1 AND 100 OR
  v_tax->>'lineCount' IS DISTINCT FROM v_line_count::text
 THEN RAISE EXCEPTION 'G17_PARTIAL_ORIGINAL_LINE_CAP' USING ERRCODE='23514'; END IF;
 SELECT COALESCE(jsonb_agg(jsonb_build_object(
  'shopId',l.shop_id::text,'invoiceId',l.invoice_id::text,
  'invoiceLineId',l.id::text,'lineNo',l.line_no::text,
  'quantity',l.quantity::text,'grossMinor',l.total_minor::text)
  ORDER BY l.line_no,l.id),'[]'::jsonb) INTO v_lines
 FROM public.invoice_lines l
 WHERE l.shop_id=p_shop AND l.invoice_id=p_invoice;

 SELECT count(*)::int INTO v_doc_count FROM (
  SELECT 1 FROM public.invoice_order_partial_returns d
  WHERE d.shop_id=p_shop AND d.invoice_id=p_invoice LIMIT 51) x;
 IF v_doc_count NOT BETWEEN 1 AND 50
 THEN RAISE EXCEPTION 'G17_PARTIAL_DOCUMENT_CAP' USING ERRCODE='23514'; END IF;
 SELECT COALESCE(jsonb_agg(jsonb_build_object(
  'shopId',d.shop_id::text,'invoiceId',d.invoice_id::text,
  'documentId',d.id::text,
  'recordedAt',to_char(d.recorded_at AT TIME ZONE 'UTC',
      'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
  'creditMinor',d.credit_minor::text,'refundMinor',d.refund_minor::text,
  'recordedOnly',d.recorded_only)
  ORDER BY d.recorded_at,d.id),'[]'::jsonb) INTO v_docs
 FROM public.invoice_order_partial_returns d
 WHERE d.shop_id=p_shop AND d.invoice_id=p_invoice;

 -- Explicitly reject orphan partial lines. A join alone would silently omit
 -- them; no partial ledger may be certified from an incomplete source.
 IF EXISTS(
  SELECT 1 FROM public.invoice_order_partial_return_lines q
  WHERE q.shop_id=p_shop AND q.invoice_id=p_invoice AND NOT EXISTS(
   SELECT 1 FROM public.invoice_order_partial_returns d
   WHERE d.shop_id=q.shop_id AND d.invoice_id=q.invoice_id
    AND d.id=q.partial_return_id))
 THEN RAISE EXCEPTION 'G17_PARTIAL_ORPHAN_LINE_INVALID' USING ERRCODE='23514'; END IF;

 SELECT count(*)::int INTO v_return_count FROM (
  SELECT 1 FROM public.invoice_order_partial_return_lines q
  WHERE q.shop_id=p_shop AND q.invoice_id=p_invoice LIMIT 501) x;
 IF v_return_count NOT BETWEEN 1 AND 500
 THEN RAISE EXCEPTION 'G17_PARTIAL_RETURN_LINE_CAP' USING ERRCODE='23514'; END IF;

 SELECT COALESCE(jsonb_agg(jsonb_build_object(
  'shopId',q.shop_id::text,'invoiceId',q.invoice_id::text,
  'documentId',q.partial_return_id::text,
  'invoiceLineId',q.invoice_line_id::text,
  'quantity',q.quantity::text,'creditMinor',q.credit_minor::text)
  ORDER BY d.recorded_at,d.id,q.invoice_line_id),'[]'::jsonb)
 INTO v_return_lines
 FROM public.invoice_order_partial_return_lines q
 JOIN public.invoice_order_partial_returns d
  ON d.shop_id=q.shop_id AND d.invoice_id=q.invoice_id
   AND d.id=q.partial_return_id
 WHERE q.shop_id=p_shop AND q.invoice_id=p_invoice;
 IF jsonb_array_length(v_lines)<>v_line_count
  OR jsonb_array_length(v_docs)<>v_doc_count
  OR jsonb_array_length(v_return_lines)<>v_return_count
 THEN RAISE EXCEPTION 'G17_PARTIAL_SNAPSHOT_COVERAGE_INVALID' USING ERRCODE='23514'; END IF;

 RETURN jsonb_build_object(
 'mode','GL05AT_PRIVATE_SNAPSHOT_BUNDLE_V1',
 'shopId',p_shop::text,'invoiceId',p_invoice::text,
 'originalTaxEvidence',v_tax,'invoiceLines',v_lines,
 'documents',v_docs,'partialLines',v_return_lines,
 'canPostJournal',false,'taxAllocationMinor',null,
 'refundSettlementVerified',false);
END $bundle$;
REVOKE ALL ON FUNCTION public.g17_private_partial_credit_bundle(uuid,uuid)
 FROM PUBLIC,ozzyl_app;
