-- STOCK-P0: supplier GRN posts through the ORIGINAL receipt transaction.
-- Candidate only: UNNUMBERED, OFF by default, never installed in production.
-- Requires g16_location_runtime and g16_active_immediate_sale candidates first.
-- Uses the SAME NOLOGIN original-invoice stock poster as the G16 PCS checkout.
-- No broad ozzyl_app stock grants, no duplicate inventory tables or payment writers.
GRANT SELECT ON public.purchase_receipts,public.purchase_receipt_lines,
  public.purchase_order_lines,public.purchase_orders TO ozzyl_g16_bill_poster;
GRANT SELECT ON public.line_location_reservations,public.branch_transfer_lines,
  public.location_stock_events TO ozzyl_g16_bill_poster;

CREATE OR REPLACE FUNCTION public.g16_post_canonical_grn(
  p_shop uuid,p_receipt_line uuid,p_location uuid,p_actor uuid,
  p_session_hash text,p_role text,p_epoch bigint
) RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public AS $g16grn$
DECLARE
  v_epoch bigint; v_branch uuid; v_loc_kind text;
  v_line record; v_product record; v_loc record; v_qty bigint;
  v_total_physical bigint; v_total_reserved bigint;
  v_in_transit bigint; v_claimed bigint;
BEGIN
  IF session_user<>'ozzyl_app'
      OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
      OR p_session_hash IS NULL OR length(p_session_hash)<16
      OR p_role IS DISTINCT FROM 'OWNER'
  THEN RAISE EXCEPTION 'G16_GRN_PRINCIPAL_DENIED' USING ERRCODE='42501';
  END IF;
  PERFORM public.g16_assert_actor(p_shop,p_actor,p_session_hash,p_role,true);
  SELECT epoch INTO v_epoch FROM public.g16_shop_authority
    WHERE shop_id=p_shop AND mode='ACTIVE' FOR SHARE;
  IF NOT FOUND OR v_epoch<>p_epoch THEN
    RAISE EXCEPTION 'G16_GRN_AUTHORITY_CHANGED' USING ERRCODE='42501';
  END IF;
  SELECT branch_id,kind INTO v_branch,v_loc_kind FROM public.inventory_locations
    WHERE shop_id=p_shop AND id=p_location AND active=true
      AND kind IN('SALEABLE','WAREHOUSE') FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'G16_GRN_LOCATION_NOT_ACTIVE' USING ERRCODE='42501';
  END IF;
  IF v_branch IS NOT NULL THEN
    PERFORM public.g16_lock_active_branch(p_shop,v_branch,p_actor,p_role);
  END IF;

  -- Original, accepted GRN line and its parent were just inserted by the
  -- authenticated Purchase route in this SAME PostgreSQL transaction.
  -- An old line can never be replayed to mint new stock.
  SELECT rl.product_id,rl.received_base_units,rl.stock_before,rl.stock_after,
    rl.purchase_order_line_id,rl.xmin::text AS line_xid,
    r.xmin::text AS receipt_xid,r.received_by AS received_by,
    r.id AS receipt_id,r.order_id,
    po.product_id AS ordered_product,po.sale_unit_code,po.purchase_order_id,
    oh.status AS order_status,oh.confirmed_at AS order_confirmed_at
  INTO v_line
  FROM public.purchase_receipt_lines rl
  JOIN public.purchase_receipts r ON r.shop_id=rl.shop_id AND r.id=rl.receipt_id
  JOIN public.purchase_order_lines po
    ON po.shop_id=rl.shop_id AND po.id=rl.purchase_order_line_id
  JOIN public.purchase_orders oh ON oh.shop_id=r.shop_id AND oh.id=r.order_id
  WHERE rl.shop_id=p_shop AND rl.id=p_receipt_line;
  IF NOT FOUND OR v_line.received_by IS DISTINCT FROM p_actor
     OR v_line.line_xid<>pg_current_xact_id()::text
     OR v_line.receipt_xid<>pg_current_xact_id()::text
     OR v_line.product_id IS DISTINCT FROM v_line.ordered_product
     OR v_line.order_id IS DISTINCT FROM v_line.purchase_order_id
     OR v_line.order_status NOT IN('ORDERED','PART_RECEIVED')
     OR v_line.order_confirmed_at IS NULL
  THEN RAISE EXCEPTION 'G16_GRN_ORIGINAL_SOURCE_UNPROVEN' USING ERRCODE='23514';
  END IF;
  v_qty:=v_line.received_base_units;
  IF v_qty IS NULL OR v_qty<1 OR v_qty>1000000000
     OR v_line.sale_unit_code IS DISTINCT FROM 'PCS'
  THEN RAISE EXCEPTION 'G16_GRN_PCS_SOURCE_REQUIRED' USING ERRCODE='23514';
  END IF;
  SELECT id,active,track_stock,unit_code,stock_on_hand,reserved_pieces
    INTO v_product
  FROM public.catalog_products
  WHERE shop_id=p_shop AND id=v_line.product_id FOR UPDATE;
  IF NOT FOUND OR v_product.active IS DISTINCT FROM true
     OR v_product.track_stock IS DISTINCT FROM true
     OR v_product.unit_code IS DISTINCT FROM 'PCS'
     OR v_line.stock_before IS DISTINCT FROM v_product.stock_on_hand
     OR v_line.stock_after IS DISTINCT FROM v_product.stock_on_hand+v_qty
     OR v_product.stock_on_hand+v_qty>1000000000
  THEN RAISE EXCEPTION 'G16_GRN_CANONICAL_BALANCE_MISMATCH' USING ERRCODE='23514';
  END IF;
  IF EXISTS(SELECT 1 FROM public.stock_movements
    WHERE shop_id=p_shop AND purchase_receipt_line_id=p_receipt_line)
  THEN RAISE EXCEPTION 'G16_GRN_ALREADY_POSTED' USING ERRCODE='23505';
  END IF;
  SELECT COALESCE(SUM(physical_base),0),COALESCE(SUM(reserved_base),0)
    INTO v_total_physical,v_total_reserved
  FROM public.location_stock WHERE shop_id=p_shop AND product_id=v_product.id;
  SELECT COALESCE(SUM(dispatched_base-accepted_base-quarantined_base-
    lost_base-return_received_base),0) INTO v_in_transit
  FROM public.branch_transfer_lines WHERE shop_id=p_shop AND product_id=v_product.id;
  SELECT COALESCE(SUM(reserved_base),0) INTO v_claimed
  FROM public.line_location_reservations WHERE shop_id=p_shop AND product_id=v_product.id;
  IF v_total_physical+v_in_transit<>v_product.stock_on_hand
      OR v_total_reserved<>v_product.reserved_pieces
      OR v_claimed<>v_product.reserved_pieces
      OR v_in_transit<0 THEN
    RAISE EXCEPTION 'G16_GRN_OPENING_OR_RESERVATION_UNPROVEN' USING ERRCODE='23514';
  END IF;
  SELECT physical_base,reserved_base,revision INTO v_loc
  FROM public.location_stock WHERE shop_id=p_shop AND product_id=v_product.id
    AND location_id=p_location FOR UPDATE;
  IF NOT FOUND OR v_loc.physical_base+v_qty>1000000000 THEN
    RAISE EXCEPTION 'G16_GRN_LOCATION_OPENING_UNPROVEN' USING ERRCODE='23514';
  END IF;
  UPDATE public.location_stock
    SET physical_base=physical_base+v_qty,revision=revision+1
  WHERE shop_id=p_shop AND location_id=p_location AND product_id=v_product.id
    AND revision=v_loc.revision;
  IF NOT FOUND THEN RAISE EXCEPTION 'G16_GRN_LOCATION_RACE' USING ERRCODE='23514'; END IF;
  INSERT INTO public.location_stock_events(
    shop_id,location_id,product_id,source_kind,source_id,
    before_physical_base,delta_physical_base,after_physical_base,
    before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id)
  VALUES(p_shop,p_location,v_product.id,'GRN',p_receipt_line,
    v_loc.physical_base,v_qty,v_loc.physical_base+v_qty,
    v_loc.reserved_base,0,v_loc.reserved_base,p_actor);
  UPDATE public.catalog_products SET stock_on_hand=stock_on_hand+v_qty,updated_at=now()
    WHERE shop_id=p_shop AND id=v_product.id
      AND stock_on_hand=v_product.stock_on_hand;
  IF NOT FOUND THEN RAISE EXCEPTION 'G16_GRN_GLOBAL_RACE' USING ERRCODE='23514'; END IF;
  INSERT INTO public.stock_movements(
    shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,
    after_pieces,reason,purchase_receipt_line_id,location_id)
  VALUES(p_shop,v_product.id,p_actor,'PURCHASE',v_qty,
    v_product.stock_on_hand,v_product.stock_on_hand+v_qty,
    'G16 original supplier GRN accepted at verified location',
    p_receipt_line,p_location);
  RETURN v_qty;
END $g16grn$;

REVOKE ALL ON FUNCTION public.g16_post_canonical_grn(
  uuid,uuid,uuid,uuid,text,text,bigint)
  FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
ALTER FUNCTION public.g16_post_canonical_grn(
  uuid,uuid,uuid,uuid,text,text,bigint) OWNER TO ozzyl_g16_bill_poster;
GRANT EXECUTE ON FUNCTION public.g16_post_canonical_grn(
  uuid,uuid,uuid,uuid,text,text,bigint) TO ozzyl_app;
