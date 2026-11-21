-- Forward-only, unnumbered candidate. Requires original GRN and G16 finance/stock schemas.
-- Only ordinary PCS from exact original receiving location; no serial, pharmacy or pack custody guessing.
GRANT SELECT ON public.purchase_supplier_returns,public.purchase_payables,
 public.purchase_supplier_return_allocations,public.purchase_supplier_refund_receivables,
 public.purchase_supplier_payments,public.pharmacy_product_controls,public.product_pack_allocations
 TO ozzyl_g16_bill_poster;
-- Strictly for locking the original mutable PO serialization anchor, not changing it.
GRANT UPDATE(status) ON public.purchase_orders TO ozzyl_g16_bill_poster;

CREATE OR REPLACE FUNCTION public.g16_post_canonical_supplier_return(
 p_shop uuid,p_return uuid,p_actor uuid,p_session_hash text,p_role text,p_epoch bigint
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public AS $g16supplierreturn$
DECLARE
 v_return record; v_source record; v_location record; v_product record; v_allocation record;
 v_epoch bigint; v_prior bigint; v_expected numeric; v_paid bigint; v_ap_prior bigint;
 v_total_physical bigint; v_total_reserved bigint; v_transit bigint; v_claimed bigint;
 v_qty bigint;
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
   OR p_session_hash IS NULL OR length(p_session_hash)<16 OR p_role IS DISTINCT FROM 'OWNER'
 THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_PRINCIPAL_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session_hash,p_role,true);
 SELECT epoch INTO v_epoch FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' FOR SHARE;
 IF NOT FOUND OR v_epoch<>p_epoch THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_EPOCH_CHANGED' USING ERRCODE='42501'; END IF;
 -- Original immutable return and AP allocation must be created in THIS transaction.
 SELECT r.*,r.xmin::text AS row_xid,p.original_amount_minor,p.order_id,rl.received_base_units,rl.received_cost_minor,pl.sale_unit_code
 INTO v_return
 FROM public.purchase_supplier_returns r
 JOIN public.purchase_payables p ON p.shop_id=r.shop_id AND p.id=r.payable_id AND p.receipt_id=r.receipt_id
 JOIN public.purchase_receipt_lines rl ON rl.shop_id=r.shop_id AND rl.id=r.purchase_receipt_line_id AND rl.receipt_id=r.receipt_id AND rl.product_id=r.product_id
 JOIN public.purchase_order_lines pl ON pl.shop_id=rl.shop_id AND pl.id=rl.purchase_order_line_id
 WHERE r.shop_id=p_shop AND r.id=p_return;
 IF NOT FOUND OR v_return.row_xid<>pg_current_xact_id()::text OR v_return.recorded_by IS DISTINCT FROM p_actor
   OR v_return.sale_unit_code IS DISTINCT FROM 'PCS'
 THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_ORIGINAL_UNPROVEN' USING ERRCODE='23514'; END IF;
 PERFORM 1 FROM public.purchase_orders WHERE shop_id=p_shop AND id=v_return.order_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_ORDER_UNPROVEN' USING ERRCODE='23514'; END IF;
 v_qty:=v_return.returned_base_units;
 -- Exact original canonical GRN and local immutable source event, not a default location.
 SELECT m.location_id,l.branch_id,l.kind INTO v_source
 FROM public.stock_movements m
 JOIN public.location_stock_events e ON e.shop_id=m.shop_id AND e.product_id=m.product_id
   AND e.location_id=m.location_id AND e.source_kind='GRN' AND e.source_id=m.purchase_receipt_line_id
 JOIN public.inventory_locations l ON l.shop_id=m.shop_id AND l.id=m.location_id
 WHERE m.shop_id=p_shop AND m.purchase_receipt_line_id=v_return.purchase_receipt_line_id
 AND m.product_id=v_return.product_id AND m.kind='PURCHASE' AND m.delta_pieces=v_return.received_base_units
 AND e.delta_physical_base=v_return.received_base_units AND e.delta_reserved_base=0
 AND l.active AND l.kind IN('SALEABLE','WAREHOUSE')
 FOR SHARE OF l;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_GRN_SOURCE_UNPROVEN' USING ERRCODE='23514'; END IF;
 IF v_source.branch_id IS NOT NULL THEN PERFORM public.g16_lock_active_branch(p_shop,v_source.branch_id,p_actor,p_role); END IF;
 SELECT id,stock_on_hand,reserved_pieces,track_stock,unit_code INTO v_product
 FROM public.catalog_products WHERE shop_id=p_shop AND id=v_return.product_id FOR UPDATE;
 IF NOT FOUND OR NOT v_product.track_stock OR v_product.unit_code<>'PCS'
 OR v_product.stock_on_hand<>v_return.stock_before OR v_return.stock_after<>v_product.stock_on_hand-v_qty
 OR v_product.stock_on_hand-v_product.reserved_pieces<v_qty
 THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_BALANCE_MISMATCH' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM public.electronics_product_profiles WHERE shop_id=p_shop AND product_id=v_product.id AND serial_tracking_enabled)
 OR EXISTS(SELECT 1 FROM public.electronics_serial_units WHERE shop_id=p_shop AND product_id=v_product.id)
 OR EXISTS(SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=p_shop AND product_id=v_product.id)
 OR EXISTS(SELECT 1 FROM public.product_pack_allocations WHERE shop_id=p_shop AND product_id=v_product.id)
 THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_SPECIAL_CUSTODY_REQUIRED' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM public.stock_movements WHERE shop_id=p_shop AND purchase_supplier_return_id=p_return)
 THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_ALREADY_POSTED' USING ERRCODE='23505'; END IF;
 SELECT COALESCE(SUM(returned_base_units),0) INTO v_prior FROM public.purchase_supplier_returns
 WHERE shop_id=p_shop AND purchase_receipt_line_id=v_return.purchase_receipt_line_id AND id<>p_return;
 IF EXISTS(SELECT 1 FROM public.purchase_supplier_returns prior
  LEFT JOIN public.stock_movements m ON m.shop_id=prior.shop_id AND m.purchase_supplier_return_id=prior.id
    AND m.kind='SUPPLIER_RETURN' AND m.product_id=prior.product_id AND m.delta_pieces=-prior.returned_base_units
  WHERE prior.shop_id=p_shop AND prior.purchase_receipt_line_id=v_return.purchase_receipt_line_id AND prior.id<>p_return AND m.id IS NULL)
 THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_PRIOR_SOURCE_UNPROVEN' USING ERRCODE='23514'; END IF;
 IF v_prior+v_qty>v_return.received_base_units THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_OVER_RECEIPT' USING ERRCODE='23514'; END IF;
 v_expected:=floor((2::numeric*v_return.received_cost_minor*(v_prior+v_qty)+v_return.received_base_units)/(2::numeric*v_return.received_base_units))
 -floor((2::numeric*v_return.received_cost_minor*v_prior+v_return.received_base_units)/(2::numeric*v_return.received_base_units));
 SELECT a.*,a.xmin::text AS row_xid INTO v_allocation FROM public.purchase_supplier_return_allocations a
 WHERE shop_id=p_shop AND return_id=p_return AND payable_id=v_return.payable_id;
 IF NOT FOUND OR v_allocation.row_xid<>pg_current_xact_id()::text OR v_allocation.created_by<>p_actor
 OR v_return.credit_minor<>v_expected OR v_allocation.ap_offset_minor+v_allocation.receivable_minor<>v_expected
 THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_ALLOCATION_MISMATCH' USING ERRCODE='23514'; END IF;
 SELECT COALESCE(SUM(amount_minor),0) INTO v_paid FROM public.purchase_supplier_payments WHERE shop_id=p_shop AND payable_id=v_return.payable_id;
 SELECT COALESCE(SUM(ap_offset_minor),0) INTO v_ap_prior FROM public.purchase_supplier_return_allocations
 WHERE shop_id=p_shop AND payable_id=v_return.payable_id AND return_id<>p_return;
 IF v_paid+v_ap_prior>v_return.original_amount_minor
 OR v_allocation.ap_offset_minor<>least(v_expected,v_return.original_amount_minor-v_paid-v_ap_prior)
 OR (v_allocation.receivable_minor>0 AND NOT EXISTS(
 SELECT 1 FROM public.purchase_supplier_refund_receivables c WHERE c.shop_id=p_shop AND c.return_allocation_id=v_allocation.id
 AND c.payable_id=v_return.payable_id AND c.amount_minor=v_allocation.receivable_minor AND c.created_by=p_actor
 AND c.xmin::text=pg_current_xact_id()::text))
 OR (v_allocation.receivable_minor=0 AND EXISTS(SELECT 1 FROM public.purchase_supplier_refund_receivables c
 WHERE c.shop_id=p_shop AND c.return_allocation_id=v_allocation.id))
 THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_AP_EVIDENCE_MISMATCH' USING ERRCODE='23514'; END IF;
 SELECT COALESCE(SUM(physical_base),0),COALESCE(SUM(reserved_base),0) INTO v_total_physical,v_total_reserved
 FROM public.location_stock WHERE shop_id=p_shop AND product_id=v_product.id;
 SELECT COALESCE(SUM(dispatched_base-accepted_base-quarantined_base-lost_base-return_received_base),0) INTO v_transit
 FROM public.branch_transfer_lines WHERE shop_id=p_shop AND product_id=v_product.id;
 SELECT COALESCE(SUM(reserved_base),0) INTO v_claimed FROM public.line_location_reservations WHERE shop_id=p_shop AND product_id=v_product.id;
 IF v_transit<0 OR v_total_physical+v_transit<>v_product.stock_on_hand OR
 v_total_reserved<>v_product.reserved_pieces OR v_claimed<>v_product.reserved_pieces
 THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_CONSERVATION_MISMATCH' USING ERRCODE='23514'; END IF;
 SELECT physical_base,reserved_base,revision INTO v_location FROM public.location_stock
 WHERE shop_id=p_shop AND location_id=v_source.location_id AND product_id=v_product.id FOR UPDATE;
 IF NOT FOUND OR v_location.physical_base-v_location.reserved_base<v_qty
 THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_ORIGINAL_LOCATION_INSUFFICIENT' USING ERRCODE='23514'; END IF;
 UPDATE public.location_stock SET physical_base=physical_base-v_qty,revision=revision+1
 WHERE shop_id=p_shop AND location_id=v_source.location_id AND product_id=v_product.id AND revision=v_location.revision;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_LOCATION_RACE' USING ERRCODE='23514'; END IF;
 INSERT INTO public.location_stock_events(shop_id,location_id,product_id,source_kind,source_id,
 before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id)
 VALUES(p_shop,v_source.location_id,v_product.id,'RETURN',p_return,v_location.physical_base,-v_qty,
 v_location.physical_base-v_qty,v_location.reserved_base,0,v_location.reserved_base,p_actor);
 UPDATE public.catalog_products SET stock_on_hand=stock_on_hand-v_qty,updated_at=now()
 WHERE shop_id=p_shop AND id=v_product.id AND stock_on_hand=v_product.stock_on_hand;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_GLOBAL_RACE' USING ERRCODE='23514'; END IF;
 INSERT INTO public.stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason,purchase_supplier_return_id,location_id)
 VALUES(p_shop,v_product.id,p_actor,'SUPPLIER_RETURN',-v_qty,v_return.stock_before,v_return.stock_after,
 'G16 original supplier return from verified GRN location',p_return,v_source.location_id);
 RETURN v_source.location_id;
END $g16supplierreturn$;
REVOKE ALL ON FUNCTION public.g16_post_canonical_supplier_return(uuid,uuid,uuid,text,text,bigint)
 FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
ALTER FUNCTION public.g16_post_canonical_supplier_return(uuid,uuid,uuid,text,text,bigint) OWNER TO ozzyl_g16_bill_poster;
GRANT EXECUTE ON FUNCTION public.g16_post_canonical_supplier_return(uuid,uuid,uuid,text,text,bigint) TO ozzyl_app;
