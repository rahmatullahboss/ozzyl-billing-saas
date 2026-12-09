-- GL295 / GL05BD: independent read-only supplier return carrying-cost evidence.
-- Supplier CREDIT is not inventory COST and this never authorizes bank/payment
-- or compensating GL journal posting. Exact Owner, one GRN receipt, 100 returns max.
CREATE FUNCTION public.g17_grn_ap_supplier_return_cost_readback(
 p_shop uuid,p_receipt uuid
) RETURNS TABLE(
 receipt_found boolean,payable_found boolean,source_consistent boolean,
 scan_overflow boolean,return_count bigint,verified_return_count bigint,
 return_credit_minor text,verified_carrying_cost_minor text,
 carrying_cost_minus_credit_minor text,reason text
) LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public AS $gl295$
DECLARE
 v_payable uuid;v_original bigint;
 v_return public.purchase_supplier_returns%ROWTYPE;
 v_movement public.stock_movements%ROWTYPE;
 v_evidence public.cogs_stock_events%ROWTYPE;
 v_source jsonb;v_proven boolean;
 v_move_count bigint;v_event_count bigint;v_count bigint;
 v_credit numeric:=0;v_cost numeric:=0;
 v_bad text:=null;
BEGIN
 IF p_shop IS NULL OR p_receipt IS NULL OR
   NOT public.g17_chart_owner_authorized(p_shop) THEN
  RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501';
 END IF;
 receipt_found:=false;payable_found:=false;source_consistent:=false;
 scan_overflow:=false;return_count:=0;verified_return_count:=0;
 return_credit_minor:=null;verified_carrying_cost_minor:=null;
 carrying_cost_minus_credit_minor:=null;reason:='RECEIPT_NOT_FOUND';
 SELECT r.id INTO v_payable FROM public.purchase_receipts r
 WHERE r.shop_id=p_shop AND r.id=p_receipt;
 IF NOT FOUND THEN RETURN NEXT;RETURN;END IF;
 receipt_found:=true;reason:='PAYABLE_NOT_FOUND';
 SELECT p.id,p.original_amount_minor INTO v_payable,v_original
 FROM public.purchase_payables p
 WHERE p.shop_id=p_shop AND p.receipt_id=p_receipt;
 IF NOT FOUND THEN RETURN NEXT;RETURN;END IF;
 payable_found:=true;
 SELECT count(*) INTO v_count FROM (
  SELECT id FROM public.purchase_supplier_returns r
  WHERE r.shop_id=p_shop AND r.payable_id=v_payable LIMIT 101
 ) q;
 return_count:=v_count;
 IF v_count>100 THEN
  scan_overflow:=true;reason:='RETURN_COST_SCAN_OVERFLOW';
  RETURN NEXT;RETURN;
 END IF;
 FOR v_return IN
  SELECT * FROM public.purchase_supplier_returns r
  WHERE r.shop_id=p_shop AND r.payable_id=v_payable ORDER BY r.id
 LOOP
  IF v_return.receipt_id IS DISTINCT FROM p_receipt OR
    v_return.returned_base_units<=0 OR v_return.credit_minor<0 OR
    v_return.stock_before-v_return.returned_base_units<>v_return.stock_after OR
    v_return.recorded_at>clock_timestamp()
  THEN v_bad:='RETURN_SOURCE_IDENTITY_INVALID';EXIT;END IF;
  -- Original purchase-line pack conversion and original recorded cost;
  -- never use a mutable catalog list/retail price to infer return cost.
  IF NOT EXISTS(
    SELECT 1 FROM public.purchase_receipt_lines l
    JOIN public.purchase_order_lines o ON o.shop_id=l.shop_id
      AND o.id=l.purchase_order_line_id AND o.product_id=l.product_id
      AND o.purchase_order_id=l.order_id
    WHERE l.shop_id=p_shop AND l.id=v_return.purchase_receipt_line_id
      AND l.receipt_id=p_receipt AND l.product_id=v_return.product_id
      AND l.received_base_units>=v_return.returned_base_units
      AND l.received_base_units=o.base_units_per_pack*l.received_pack_quantity
      AND l.received_cost_minor=round(l.received_pack_quantity*o.unit_cost_minor)
   ) THEN v_bad:='RETURN_ORIGINAL_RECEIPT_COST_UNVERIFIED';EXIT;END IF;
  SELECT * INTO v_movement FROM public.stock_movements m
  WHERE m.shop_id=p_shop AND m.purchase_supplier_return_id=v_return.id;
  IF NOT FOUND OR v_movement.kind IS DISTINCT FROM 'SUPPLIER_RETURN' OR
     v_movement.product_id IS DISTINCT FROM v_return.product_id OR
     v_movement.actor_user_id IS DISTINCT FROM v_return.recorded_by OR
     v_movement.delta_pieces IS DISTINCT FROM -v_return.returned_base_units OR
     v_movement.before_pieces IS DISTINCT FROM v_return.stock_before OR
     v_movement.after_pieces IS DISTINCT FROM v_return.stock_after OR
     v_movement.created_at<v_return.recorded_at
  THEN v_bad:='RETURN_STOCK_MOVEMENT_UNVERIFIED';EXIT;END IF;
  SELECT * INTO v_evidence FROM public.cogs_stock_events e
  WHERE e.shop_id=p_shop AND e.stock_movement_id=v_movement.id;
  IF NOT FOUND OR v_evidence.kind IS DISTINCT FROM 'SUPPLIER_RETURN' OR
     v_evidence.product_id IS DISTINCT FROM v_return.product_id OR
     v_evidence.physical_base IS DISTINCT FROM v_movement.delta_pieces OR
     v_evidence.on_hand_before IS DISTINCT FROM v_movement.before_pieces OR
     v_evidence.on_hand_after IS DISTINCT FROM v_movement.after_pieces OR
     v_evidence.unknown_before IS DISTINCT FROM 0 OR
     v_evidence.unknown_after IS DISTINCT FROM 0 OR
     v_evidence.unknown_reason IS NOT NULL OR
     v_evidence.cost_minor IS NULL OR
     v_evidence.asset_before-v_evidence.asset_after IS DISTINCT FROM v_evidence.cost_minor OR
     v_evidence.cost_minor<0 OR v_evidence.valuation_version<2 OR
     v_evidence.recorded_at<v_movement.created_at
  THEN v_bad:='RETURN_CARRYING_COST_UNVERIFIED';EXIT;END IF;
  -- A cost event is only as strong as its immutable purchase/opening sources.
  IF jsonb_typeof(v_evidence.source_evidence)<>'array' OR
     jsonb_array_length(v_evidence.source_evidence) NOT BETWEEN 1 AND 100
  THEN v_bad:='RETURN_COST_PROVENANCE_MISSING';EXIT;END IF;
  v_proven:=true;
  FOR v_source IN
   SELECT value FROM jsonb_array_elements(v_evidence.source_evidence)
  LOOP
   IF jsonb_typeof(v_source)<>'object' OR
      (SELECT count(*) FROM jsonb_object_keys(v_source))<>3 OR
      NOT COALESCE(v_source->>'referenceId' ~
      '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',false) OR
      NULLIF(v_source->>'sourceVersion','') IS NULL THEN
    v_proven:=false;EXIT;
   END IF;
   IF v_source->>'kind'='VERIFIED_RECEIPT' THEN
    IF NOT EXISTS(
     SELECT 1 FROM public.cogs_stock_events oe
     JOIN public.purchase_receipt_lines rl ON
       rl.shop_id=oe.shop_id AND rl.id=oe.source_purchase_receipt_line_id
       AND rl.product_id=oe.product_id
     JOIN public.stock_movements om ON om.shop_id=oe.shop_id
       AND om.id=oe.stock_movement_id AND om.kind='PURCHASE'
       AND om.product_id=oe.product_id
       AND om.purchase_receipt_line_id=rl.id
     WHERE oe.shop_id=p_shop AND oe.product_id=v_return.product_id
       AND rl.id=(v_source->>'referenceId')::uuid
       AND oe.kind='PURCHASE'
       AND oe.valuation_version::text=v_source->>'sourceVersion'
       AND oe.source_purchase_receipt_line_id=rl.id
       AND oe.physical_base=om.delta_pieces
       AND oe.on_hand_before=om.before_pieces
       AND oe.on_hand_after=om.after_pieces
       AND oe.cost_minor IS NULL
       AND oe.unknown_reason='NON_SALE_PURCHASE_ASSET'
       AND oe.asset_after-oe.asset_before=rl.received_cost_minor
    ) THEN v_proven:=false;EXIT;END IF;
   ELSIF v_source->>'kind'='APPROVED_OPENING' THEN
    IF NOT EXISTS(SELECT 1 FROM public.cogs_opening_evidence o
       WHERE o.shop_id=p_shop AND o.id=(v_source->>'referenceId')::uuid
         AND o.product_id=v_return.product_id
         AND o.recorded_at::text=v_source->>'sourceVersion')
    THEN v_proven:=false;EXIT;END IF;
   ELSE v_proven:=false;EXIT;
   END IF;
  END LOOP;
  IF NOT v_proven THEN
   v_bad:='RETURN_COST_PROVENANCE_UNVERIFIED';EXIT;
  END IF;
  verified_return_count:=verified_return_count+1;
  v_credit:=v_credit+v_return.credit_minor;
  v_cost:=v_cost+v_evidence.cost_minor;
  IF v_credit>9223372036854775807 OR
     v_cost>9223372036854775807 THEN
    v_bad:='RETURN_COST_AMOUNT_OVERFLOW';EXIT;
  END IF;
 END LOOP;
 IF v_bad IS NOT NULL THEN
  reason:=v_bad;RETURN NEXT;RETURN;
 END IF;
 source_consistent:=true;
 return_credit_minor:=v_credit::bigint::text;
 verified_carrying_cost_minor:=v_cost::bigint::text;
 carrying_cost_minus_credit_minor:=(v_cost-v_credit)::bigint::text;
 reason:=CASE WHEN return_count=0 THEN 'NO_RECORDED_RETURNS'
   WHEN v_cost=v_credit THEN 'CARRYING_COST_EQUALS_CREDIT_NOT_SETTLEMENT'
   ELSE 'CARRYING_COST_CREDIT_VARIANCE_REVIEW_REQUIRED' END;
 RETURN NEXT;
END $gl295$;
REVOKE ALL ON FUNCTION public.g17_grn_ap_supplier_return_cost_readback(uuid,uuid)
 FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.g17_grn_ap_supplier_return_cost_readback(uuid,uuid)
 TO ozzyl_app;
-- No generic inventory, journal or supplier payment grant.
