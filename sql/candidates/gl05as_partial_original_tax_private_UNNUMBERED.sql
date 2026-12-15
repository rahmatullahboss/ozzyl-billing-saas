-- GL05AS: source-verified ORIGINAL TAX evidence for tracked partial returns.
-- PRIVATE, owner-authenticated, read-only. Not in the canonical manifest.
-- NO generic app EXECUTE grant, no tax allocation, GL, cash or AR posting.
-- Run installation only inside an approved migration-owner transaction.
CREATE FUNCTION public.g17_private_partial_original_tax_evidence(p_shop uuid,p_invoice uuid)
 RETURNS jsonb
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public
 AS $tax$
DECLARE
 v_actor uuid;v_invoice public.invoices%ROWTYPE;
 v_tax public.invoice_tax_snapshots%ROWTYPE;
 v_count integer;v_partial_count integer;
 v_gross numeric;v_net numeric;v_tax_amount numeric:=0;
 v_snapshot_count integer:=0;
BEGIN
 IF p_shop IS NULL OR p_invoice IS NULL
  OR NULLIF(current_setting('app.shop_id',true),'')::uuid IS DISTINCT FROM p_shop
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
  OR v_invoice.paid_minor IS NULL OR v_invoice.paid_minor<0
  OR v_invoice.paid_minor>v_invoice.total_minor
  OR v_invoice.discount_minor IS NULL OR v_invoice.discount_minor<0
 THEN RAISE EXCEPTION 'G17_PARTIAL_ORIGINAL_INVOICE_INVALID' USING ERRCODE='23514'; END IF;
 SELECT count(*)::integer INTO v_partial_count FROM (
  SELECT 1 FROM public.invoice_order_partial_returns d
   WHERE d.shop_id=p_shop AND d.invoice_id=p_invoice LIMIT 51) bounded;
 IF v_partial_count NOT BETWEEN 1 AND 50
 THEN RAISE EXCEPTION 'G17_PARTIAL_DOCUMENT_SCOPE_INVALID' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM public.invoice_order_returns d
    WHERE d.shop_id=p_shop AND d.invoice_id=p_invoice)
  OR EXISTS(SELECT 1 FROM public.refund_records r
    WHERE r.shop_id=p_shop AND r.invoice_id=p_invoice AND
      (r.partial_return_id IS NULL OR NOT EXISTS(
        SELECT 1 FROM public.invoice_order_partial_returns d
        WHERE d.shop_id=p_shop AND d.invoice_id=p_invoice
          AND d.id=r.partial_return_id)))
 THEN RAISE EXCEPTION 'G17_PARTIAL_MIXED_RETURN_LIFECYCLE' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM public.invoice_payments p
   WHERE p.shop_id=p_shop AND p.invoice_id=p_invoice AND
    (p.amount_minor<=0 OR p.g16_correction_source_payment_id IS NOT NULL
      OR p.g16_correction_paired_payment_id IS NOT NULL))
  OR (SELECT COALESCE(sum(p.amount_minor::numeric),0) FROM public.invoice_payments p
   WHERE p.shop_id=p_shop AND p.invoice_id=p_invoice)<>v_invoice.paid_minor
 THEN RAISE EXCEPTION 'G17_PARTIAL_ORIGINAL_PAYMENT_INVALID' USING ERRCODE='23514'; END IF;
 SELECT count(*)::integer,COALESCE(sum(l.total_minor::numeric),0)
  INTO v_count,v_gross FROM (
    SELECT total_minor FROM public.invoice_lines l
     WHERE l.shop_id=p_shop AND l.invoice_id=p_invoice LIMIT 1001) l;
 IF v_count NOT BETWEEN 1 AND 1000
   OR EXISTS(SELECT 1 FROM public.invoice_lines l WHERE l.shop_id=p_shop
      AND l.invoice_id=p_invoice AND (l.total_minor IS NULL OR l.total_minor<0))
   OR v_gross>9007199254740991 OR v_invoice.discount_minor>v_gross
 THEN RAISE EXCEPTION 'G17_PARTIAL_ORIGINAL_LINES_INVALID' USING ERRCODE='23514'; END IF;
 v_net:=v_gross-v_invoice.discount_minor;
 SELECT count(*)::integer INTO v_snapshot_count FROM (
  SELECT 1 FROM public.invoice_tax_snapshots t
   WHERE t.shop_id=p_shop AND t.invoice_id=p_invoice LIMIT 2) bounded;
 IF v_snapshot_count>1
 THEN RAISE EXCEPTION 'G17_PARTIAL_ORIGINAL_TAX_CARDINALITY_INVALID' USING ERRCODE='23514'; END IF;
 SELECT * INTO v_tax FROM public.invoice_tax_snapshots t
  WHERE t.shop_id=p_shop AND t.invoice_id=p_invoice;
 IF FOUND THEN
  IF v_tax.subtotal_minor IS NULL OR v_tax.tax_minor IS NULL
     OR v_tax.total_minor IS NULL OR v_tax.rate_bps IS NULL
     OR v_tax.policy_version IS NULL OR
     v_tax.subtotal_minor<>v_net OR
     v_tax.total_minor<>v_invoice.total_minor OR
     v_tax.calculation_mode IS DISTINCT FROM 'EXCLUSIVE' OR
     v_tax.rate_bps NOT BETWEEN 0 AND 10000 OR
     v_tax.policy_version<0 OR
     v_tax.subtotal_minor+v_tax.tax_minor<>v_tax.total_minor OR
     floor((v_net*v_tax.rate_bps+5000)/10000)<>v_tax.tax_minor
  THEN RAISE EXCEPTION 'G17_PARTIAL_ORIGINAL_TAX_INVALID' USING ERRCODE='23514'; END IF;
  v_tax_amount:=v_tax.tax_minor;
 END IF;
 IF v_net<=0 OR v_net+v_tax_amount<>v_invoice.total_minor
 THEN RAISE EXCEPTION 'G17_PARTIAL_ORIGINAL_TOTAL_INVALID' USING ERRCODE='23514'; END IF;
 RETURN jsonb_build_object(
  'shopId',p_shop::text,'invoiceId',p_invoice::text,
  'invoiceTotalMinor',v_invoice.total_minor::text,
  'invoicePaidMinor',v_invoice.paid_minor::text,
  'invoiceDiscountMinor',v_invoice.discount_minor::text,
  'lineGrossMinor',v_gross::bigint::text,'lineCount',v_count::text,
  'taxSnapshotCount',v_snapshot_count::text,
  'taxSubtotalMinor',CASE WHEN v_snapshot_count=1 THEN v_tax.subtotal_minor::text ELSE NULL END,
  'taxMinor',CASE WHEN v_snapshot_count=1 THEN v_tax.tax_minor::text ELSE NULL END,
  'taxTotalMinor',CASE WHEN v_snapshot_count=1 THEN v_tax.total_minor::text ELSE NULL END,
  'taxRateBps',CASE WHEN v_snapshot_count=1 THEN v_tax.rate_bps::text ELSE NULL END,
  'taxPolicyVersion',CASE WHEN v_snapshot_count=1 THEN v_tax.policy_version::text ELSE NULL END,
  'taxCalculationMode',CASE WHEN v_snapshot_count=1 THEN v_tax.calculation_mode ELSE NULL END);
END $tax$;
REVOKE ALL ON FUNCTION public.g17_private_partial_original_tax_evidence(uuid,uuid) FROM PUBLIC,ozzyl_app;
