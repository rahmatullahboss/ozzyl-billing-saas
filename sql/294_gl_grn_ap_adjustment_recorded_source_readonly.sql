-- GL294 / GL05BC: exact Owner-only GRN/AP recorded supplier settlement source.
-- Never equate recorded-only supplier payment or refund with proven bank cash,
-- never post journals or certify compensating returns/accounting close.
CREATE FUNCTION public.g17_grn_ap_adjustment_source_readback(
 p_shop uuid,p_receipt uuid
) RETURNS TABLE(
 receipt_found boolean,payable_found boolean,source_consistent boolean,
 scan_overflow boolean,payment_count bigint,return_count bigint,
 refund_receipt_count bigint,original_minor text,
 recorded_payment_minor text,return_credit_minor text,
 ap_offset_minor text,refund_receivable_minor text,
 recorded_refund_receipt_minor text,recorded_due_minor text,
 reason text
) LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public AS $grnap_adj$
DECLARE
 v_receipt public.purchase_receipts%ROWTYPE;
 v_order public.purchase_orders%ROWTYPE;
 v_payable public.purchase_payables%ROWTYPE;
 v_payment public.purchase_supplier_payments%ROWTYPE;
 v_return public.purchase_supplier_returns%ROWTYPE;
 v_allocation public.purchase_supplier_return_allocations%ROWTYPE;
 v_receivable public.purchase_supplier_refund_receivables%ROWTYPE;
 v_refund public.purchase_supplier_refund_receipts%ROWTYPE;
 v_count bigint;v_stock_count bigint;
 v_paid numeric:=0;v_credit numeric:=0;v_ap numeric:=0;
 v_recv numeric:=0;v_refunded numeric:=0;
 v_failure text:=NULL;
BEGIN
 IF p_shop IS NULL OR p_receipt IS NULL OR
    NOT public.g17_chart_owner_authorized(p_shop) THEN
  RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501';
 END IF;
 receipt_found:=false;payable_found:=false;source_consistent:=false;
 scan_overflow:=false;payment_count:=0;return_count:=0;
 refund_receipt_count:=0;original_minor:=NULL;
 recorded_payment_minor:=NULL;return_credit_minor:=NULL;
 ap_offset_minor:=NULL;refund_receivable_minor:=NULL;
 recorded_refund_receipt_minor:=NULL;recorded_due_minor:=NULL;
 reason:='RECEIPT_NOT_FOUND';
 <<source_check>>
 LOOP
  SELECT * INTO v_receipt FROM public.purchase_receipts r
   WHERE r.shop_id=p_shop AND r.id=p_receipt;
  IF NOT FOUND THEN EXIT source_check;END IF;
  receipt_found:=true;reason:='PAYABLE_NOT_FOUND';
  SELECT * INTO v_payable FROM public.purchase_payables p
   WHERE p.shop_id=p_shop AND p.receipt_id=p_receipt;
  IF NOT FOUND THEN EXIT source_check;END IF;
  payable_found:=true;reason:='ORIGINAL_AP_SOURCE_CONFLICT';
  SELECT * INTO v_order FROM public.purchase_orders o
   WHERE o.shop_id=p_shop AND o.id=v_receipt.order_id;
  IF NOT FOUND OR v_receipt.total_minor<=0 OR
     v_order.supplier_id IS NULL OR
     v_payable.order_id IS DISTINCT FROM v_receipt.order_id OR
     v_payable.supplier_id IS DISTINCT FROM v_order.supplier_id OR
     v_payable.original_amount_minor IS DISTINCT FROM v_receipt.total_minor OR
     v_payable.created_at<v_receipt.created_at OR
     v_payable.created_at>clock_timestamp()
  THEN EXIT source_check;END IF;
  original_minor:=v_payable.original_amount_minor::text;
  SELECT count(*) INTO v_count FROM (
   SELECT id FROM public.purchase_supplier_payments p
    WHERE p.shop_id=p_shop AND p.payable_id=v_payable.id LIMIT 1001
  ) x;
  IF v_count>1000 THEN
   scan_overflow:=true;reason:='PAYMENT_SCAN_OVERFLOW';EXIT source_check;
  END IF;
  SELECT count(*) INTO v_count FROM (
   SELECT id FROM public.purchase_supplier_returns r
    WHERE r.shop_id=p_shop AND r.payable_id=v_payable.id LIMIT 1001
  ) x;
  IF v_count>1000 THEN
   scan_overflow:=true;reason:='RETURN_SCAN_OVERFLOW';EXIT source_check;
  END IF;
  SELECT count(*) INTO v_count FROM (
   SELECT rr.id FROM public.purchase_supplier_refund_receivables rv
    JOIN public.purchase_supplier_refund_receipts rr
     ON rr.shop_id=rv.shop_id AND rr.receivable_id=rv.id
    WHERE rv.shop_id=p_shop AND rv.payable_id=v_payable.id LIMIT 1001
  ) x;
  IF v_count>1000 THEN
   scan_overflow:=true;reason:='REFUND_SCAN_OVERFLOW';EXIT source_check;
  END IF;
  FOR v_payment IN SELECT * FROM public.purchase_supplier_payments p
   WHERE p.shop_id=p_shop AND p.payable_id=v_payable.id
   ORDER BY p.id
  LOOP
   payment_count:=payment_count+1;
   IF v_payment.amount_minor<=0 OR
      v_payment.recorded_only IS DISTINCT FROM true OR
      v_payment.recorded_at<v_payable.created_at OR
      v_payment.recorded_at>clock_timestamp() OR
      v_payment.method NOT IN ('CASH','MANUAL_MOBILE','MANUAL_BANK')
   THEN
    v_failure:='PAYMENT_SOURCE_CONFLICT';EXIT source_check;
   END IF;
   v_paid:=v_paid+v_payment.amount_minor;
  END LOOP;
  FOR v_return IN SELECT * FROM public.purchase_supplier_returns r
   WHERE r.shop_id=p_shop AND r.payable_id=v_payable.id
   ORDER BY r.id
  LOOP
   return_count:=return_count+1;
   IF v_return.receipt_id IS DISTINCT FROM p_receipt OR
      v_return.recorded_at<v_payable.created_at OR
      v_return.recorded_at>clock_timestamp() OR
      v_return.credit_minor<0 THEN
    v_failure:='RETURN_SOURCE_CONFLICT';EXIT source_check;
   END IF;
   SELECT count(*) INTO v_stock_count FROM public.stock_movements m
   WHERE m.shop_id=p_shop AND m.purchase_supplier_return_id=v_return.id
     AND m.product_id=v_return.product_id AND m.kind='SUPPLIER_RETURN'
     AND m.delta_pieces=-v_return.returned_base_units
     AND m.before_pieces=v_return.stock_before
     AND m.after_pieces=v_return.stock_after
     AND m.created_at<=clock_timestamp();
   IF v_stock_count<>1 THEN
    v_failure:='RETURN_PHYSICAL_EVIDENCE_CONFLICT';EXIT source_check;
   END IF;
   SELECT * INTO v_allocation FROM public.purchase_supplier_return_allocations a
   WHERE a.shop_id=p_shop AND a.return_id=v_return.id
     AND a.payable_id=v_payable.id;
   IF NOT FOUND OR v_allocation.created_at<v_return.recorded_at OR
      v_allocation.created_at>clock_timestamp() OR
      v_allocation.ap_offset_minor<0 OR
      v_allocation.receivable_minor<0 OR
      v_allocation.ap_offset_minor+v_allocation.receivable_minor
        <>v_return.credit_minor
   THEN v_failure:='RETURN_ALLOCATION_CONFLICT';EXIT source_check;END IF;
   SELECT * INTO v_receivable FROM public.purchase_supplier_refund_receivables rv
   WHERE rv.shop_id=p_shop AND rv.return_allocation_id=v_allocation.id;
   IF v_allocation.receivable_minor>0 THEN
    IF NOT FOUND OR
       v_receivable.payable_id IS DISTINCT FROM v_payable.id OR
       v_receivable.supplier_id IS DISTINCT FROM v_payable.supplier_id OR
       v_receivable.amount_minor<>v_allocation.receivable_minor
    THEN v_failure:='REFUND_RECEIVABLE_CONFLICT';EXIT source_check;END IF;
    FOR v_refund IN SELECT * FROM public.purchase_supplier_refund_receipts rr
      WHERE rr.shop_id=p_shop AND rr.receivable_id=v_receivable.id
      ORDER BY rr.id
    LOOP
     refund_receipt_count:=refund_receipt_count+1;
     IF v_refund.amount_minor<=0 OR
        v_refund.recorded_only IS DISTINCT FROM true OR
        v_refund.recorded_at<v_allocation.created_at OR
        v_refund.recorded_at>clock_timestamp() OR
        v_refund.received_at>v_refund.recorded_at OR
        v_refund.method NOT IN ('CASH','MANUAL_MOBILE','MANUAL_BANK') THEN
      v_failure:='REFUND_RECEIPT_SOURCE_CONFLICT';EXIT source_check;
     END IF;
     v_refunded:=v_refunded+v_refund.amount_minor;
    END LOOP;
   ELSIF FOUND THEN
    v_failure:='UNEXPECTED_REFUND_RECEIVABLE';EXIT source_check;
   END IF;
   v_credit:=v_credit+v_return.credit_minor;
   v_ap:=v_ap+v_allocation.ap_offset_minor;
   v_recv:=v_recv+v_allocation.receivable_minor;
  END LOOP;
  IF v_paid+v_ap>v_payable.original_amount_minor OR
     v_credit>v_payable.original_amount_minor OR
     v_credit<>v_ap+v_recv OR v_refunded>v_recv OR
     GREATEST(v_paid,v_credit,v_ap,v_recv,v_refunded)>9223372036854775807
  THEN v_failure:='ADJUSTMENT_TOTAL_UNRECONCILED';EXIT source_check;END IF;
  source_consistent:=true;
  recorded_payment_minor:=v_paid::bigint::text;
  return_credit_minor:=v_credit::bigint::text;
  ap_offset_minor:=v_ap::bigint::text;
  refund_receivable_minor:=v_recv::bigint::text;
  recorded_refund_receipt_minor:=v_refunded::bigint::text;
  recorded_due_minor:=(v_payable.original_amount_minor-v_paid-v_ap)::bigint::text;
  reason:=CASE WHEN payment_count=0 AND return_count=0 AND
       refund_receipt_count=0 THEN 'NO_RECORDED_ADJUSTMENTS'
       ELSE 'RECORDED_ONLY_NOT_BANK_OR_GL_CERTIFIED' END;
  EXIT source_check;
 END LOOP;
 IF v_failure IS NOT NULL THEN reason:=v_failure;END IF;
 -- Never return partial sums on conflict or truncated source.
 IF NOT source_consistent THEN
  original_minor:=NULL;recorded_payment_minor:=NULL;
  return_credit_minor:=NULL;ap_offset_minor:=NULL;
  refund_receivable_minor:=NULL;recorded_refund_receipt_minor:=NULL;
  recorded_due_minor:=NULL;
 END IF;
 RETURN NEXT;
END $grnap_adj$;
REVOKE ALL ON FUNCTION public.g17_grn_ap_adjustment_source_readback(uuid,uuid)
 FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.g17_grn_ap_adjustment_source_readback(uuid,uuid)
 TO ozzyl_app;
-- No GRN/AP posting, supplier settlement, direct GL INSERT or bank writer grant.
