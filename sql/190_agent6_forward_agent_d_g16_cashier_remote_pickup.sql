-- QA only, forward successor after Agent D cross-branch order.
-- Cashier may hand over original remote PICKUP_LATER line(s) only.
-- Both original issue and physical pickup branch grants are locked by the existing writer.
-- Owner-only reservation, cancellation, returns, shipping and all historical finance unchanged.
CREATE OR REPLACE FUNCTION public.g16_apply_original_tracked_order_line(
  p_shop uuid,p_invoice uuid,p_line uuid,p_location uuid,
  p_actor uuid,p_session_hash text,p_role text,p_epoch bigint,
  p_action text,p_handover uuid DEFAULT NULL,p_quantity text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public AS $g16_order$
DECLARE
  v_invoice record;
  v_cross_branch boolean;
  v_line record;
  v_product record;
  v_location record;
  v_stock record;
  v_claim record;
  v_pieces bigint;
  v_required numeric;
  v_handover_line uuid;
  v_total_physical bigint;
  v_total_reserved bigint;
  v_in_transit bigint;
  v_claimed bigint;
  v_unhanded numeric;
  v_after_physical bigint;
  v_after_reserved bigint;
  v_worker boolean:=pg_has_role(session_user,'ozzyl_g16_expiry_executor','USAGE');
BEGIN
  IF p_shop IS NULL OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
     OR p_role IS NULL OR p_role NOT IN('OWNER','CASHIER') OR p_action IS NULL OR p_action NOT IN('RESERVE','HANDOVER','RELEASE')
     OR (v_worker AND (p_action<>'RELEASE' OR p_role<>'OWNER' OR p_session_hash IS NOT NULL OR p_handover IS NOT NULL OR p_quantity IS NOT NULL))
     OR (NOT v_worker AND (session_user<>'ozzyl_app' OR length(COALESCE(p_session_hash,''))<16))
  THEN RAISE EXCEPTION 'G16_ORDER_PRINCIPAL_DENIED' USING ERRCODE='42501'; END IF;
  IF NOT v_worker THEN PERFORM public.g16_assert_actor(p_shop,p_actor,p_session_hash,p_role,false); END IF;
  IF NOT EXISTS(
    SELECT 1 FROM public.g16_shop_authority
    WHERE shop_id=p_shop AND mode='ACTIVE' AND epoch=p_epoch FOR SHARE
  ) THEN RAISE EXCEPTION 'G16_ORDER_AUTHORITY_CHANGED' USING ERRCODE='42501'; END IF;

  -- Same canonical row-lock sequence as the original stock engine:
  -- invoice -> invoice line -> product -> source location.
  SELECT id,status,tracked_order,paid_minor,issue_branch_id,cashier_user_id,handover_method,
         xmin::text AS original_xid INTO v_invoice
    FROM public.invoices WHERE shop_id=p_shop AND id=p_invoice FOR UPDATE;
  IF NOT FOUND OR v_invoice.tracked_order IS DISTINCT FROM true
     OR v_invoice.status<>'POSTED'
  THEN RAISE EXCEPTION 'G16_ORDER_NOT_POSTED' USING ERRCODE='23514'; END IF;
  IF p_action='RESERVE' AND (
     v_invoice.cashier_user_id IS DISTINCT FROM p_actor
     OR v_invoice.original_xid<>pg_current_xact_id()::text)
  THEN RAISE EXCEPTION 'G16_ORDER_NEW_SOURCE_REQUIRED' USING ERRCODE='42501'; END IF;

  SELECT id,invoice_id,product_id,description,quantity,unit_code,
         selling_factor,selling_unit_id,base_stock_units,
         bundle_base_factor,scale_base_units,requires_delivery,
         delivered_quantity,reserved_pieces,source_location_id,
         xmin::text AS original_xid
    INTO v_line FROM public.invoice_lines
    WHERE shop_id=p_shop AND invoice_id=p_invoice AND id=p_line FOR UPDATE;
  IF NOT FOUND OR v_line.product_id IS NULL OR v_line.requires_delivery IS DISTINCT FROM true
     OR v_line.unit_code IS DISTINCT FROM 'PCS'
     OR v_line.bundle_base_factor IS NOT NULL OR v_line.scale_base_units IS NOT NULL
     OR (v_line.selling_unit_id IS NULL)<>(v_line.selling_factor IS NULL)
     OR (v_line.selling_unit_id IS NULL)<>(v_line.base_stock_units IS NULL)
  THEN RAISE EXCEPTION 'G16_ORDER_UNSUPPORTED_SOURCE_LINE' USING ERRCODE='23514'; END IF;

  v_required:=v_line.quantity*COALESCE(v_line.selling_factor,1);
  IF v_required IS NULL OR v_required<1 OR v_required>1000000000
     OR v_required<>trunc(v_required)
     OR (v_line.selling_unit_id IS NOT NULL AND v_line.base_stock_units IS DISTINCT FROM v_required)
  THEN RAISE EXCEPTION 'G16_ORDER_NON_PCS_QUANTITY' USING ERRCODE='23514'; END IF;

  SELECT id,name,active,track_stock,unit_code,stock_on_hand,reserved_pieces
    INTO v_product FROM public.catalog_products
    WHERE shop_id=p_shop AND id=v_line.product_id FOR UPDATE;
  IF NOT FOUND OR v_product.active IS DISTINCT FROM true
     OR v_product.track_stock IS DISTINCT FROM true
     OR v_product.unit_code IS DISTINCT FROM 'PCS'
     OR v_product.name IS DISTINCT FROM v_line.description
  THEN RAISE EXCEPTION 'G16_ORDER_PRODUCT_IDENTITY_INVALID' USING ERRCODE='23514'; END IF;
  -- A00 integration interface: original serial allocation is still performed
  -- by the original Electronics adapter in the SAME caller transaction.
  -- The independently reviewed SERIAL-P0 trigger must be installed before
  -- admitting a tracked serial product. Never grant a second stock writer.
  IF EXISTS(SELECT 1 FROM public.electronics_product_profiles e
      WHERE e.shop_id=p_shop AND e.product_id=v_product.id
        AND e.serial_tracking_enabled=true)
    AND (to_regprocedure('public.g16_serial_unit_custody_guard()') IS NULL
      OR to_regprocedure('public.g16_serial_verify_location_event()') IS NULL)
  THEN RAISE EXCEPTION 'G16_ORDER_SERIAL_CUSTODY_NOT_CERTIFIED'
    USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM public.pharmacy_product_controls c
      WHERE c.shop_id=p_shop AND c.product_id=v_product.id)
  THEN RAISE EXCEPTION 'G16_ORDER_BATCH_CUSTODY_NOT_CERTIFIED'
    USING ERRCODE='23514'; END IF;
  SELECT id,branch_id,kind,active INTO v_location FROM public.inventory_locations
    WHERE shop_id=p_shop AND id=p_location FOR SHARE;
  IF NOT FOUND OR v_location.kind<>'SALEABLE' OR v_location.active IS DISTINCT FROM true
     OR v_location.branch_id IS NULL
     OR v_invoice.issue_branch_id IS NULL
  THEN RAISE EXCEPTION 'G16_ORDER_SOURCE_LOCATION_INVALID' USING ERRCODE='42501'; END IF;
  v_cross_branch:=v_location.branch_id IS DISTINCT FROM v_invoice.issue_branch_id OR EXISTS(
    SELECT 1 FROM public.invoice_lines x JOIN public.inventory_locations o
      ON o.shop_id=x.shop_id AND o.id=x.source_location_id
    WHERE x.shop_id=p_shop AND x.invoice_id=p_invoice AND o.branch_id IS DISTINCT FROM v_invoice.issue_branch_id);
  IF v_cross_branch THEN
    IF (p_role<>'OWNER' AND NOT (p_role='CASHIER' AND p_action='HANDOVER'
          AND v_invoice.handover_method='PICKUP_LATER' AND v_location.branch_id IS DISTINCT FROM v_invoice.issue_branch_id))
       OR v_invoice.handover_method NOT IN('PICKUP_LATER','SHIP_LATER')
      OR EXISTS(SELECT 1 FROM public.invoice_lines x LEFT JOIN public.catalog_products c ON c.shop_id=x.shop_id AND c.id=x.product_id
        WHERE x.shop_id=p_shop AND x.invoice_id=p_invoice AND (
          x.product_id IS NULL OR x.requires_delivery IS DISTINCT FROM true OR x.unit_code<>'PCS'
          OR x.bundle_base_factor IS NOT NULL OR x.scale_base_units IS NOT NULL OR COALESCE(x.selling_factor,1)<>1
          OR c.active IS DISTINCT FROM true OR c.track_stock IS DISTINCT FROM true OR c.unit_code<>'PCS'
          OR EXISTS(SELECT 1 FROM public.electronics_product_profiles e WHERE e.shop_id=x.shop_id AND e.product_id=x.product_id AND e.serial_tracking_enabled)
          OR EXISTS(SELECT 1 FROM public.electronics_serial_units e WHERE e.shop_id=x.shop_id AND e.product_id=x.product_id)
          OR EXISTS(SELECT 1 FROM public.pharmacy_product_controls e WHERE e.shop_id=x.shop_id AND e.product_id=x.product_id)
          OR EXISTS(SELECT 1 FROM public.product_pack_allocations e WHERE e.shop_id=x.shop_id AND e.product_id=x.product_id)
          OR EXISTS(SELECT 1 FROM public.catalog_product_variants e WHERE e.shop_id=x.shop_id AND e.product_id=x.product_id)
          OR EXISTS(SELECT 1 FROM public.product_bundle_components e WHERE e.shop_id=x.shop_id AND e.product_id=x.product_id)
          OR EXISTS(SELECT 1 FROM public.product_selling_units e WHERE e.shop_id=x.shop_id AND e.product_id=x.product_id AND e.base_units_per_unit<>1)))
    THEN RAISE EXCEPTION 'G16_CROSS_BRANCH_ORDINARY_OWNER_REQUIRED' USING ERRCODE='42501'; END IF;
    IF v_worker THEN PERFORM public.g16_assert_expiry_delegation(p_shop,p_actor,v_invoice.issue_branch_id);
    ELSE PERFORM public.g16_lock_active_branch(p_shop,v_invoice.issue_branch_id,p_actor,p_role); END IF;
  END IF;
  IF v_worker THEN
    PERFORM public.g16_assert_expiry_delegation(p_shop,p_actor,v_location.branch_id);
    IF NOT EXISTS(SELECT 1 FROM public.invoices i WHERE i.shop_id=p_shop AND i.id=p_invoice
     AND i.reservation_auto_release_by=p_actor AND i.reservation_expires_on<(clock_timestamp() AT TIME ZONE 'Asia/Dhaka')::date
     AND i.paid_minor=0 AND i.delivery_stage IN ('PENDING','READY'))
     OR EXISTS(SELECT 1 FROM public.invoice_payments WHERE shop_id=p_shop AND invoice_id=p_invoice)
     OR EXISTS(SELECT 1 FROM public.invoice_handovers WHERE shop_id=p_shop AND invoice_id=p_invoice)
     OR EXISTS(SELECT 1 FROM public.invoice_order_returns WHERE shop_id=p_shop AND invoice_id=p_invoice)
     OR NOT public.g16_expiry_ordinary_line(p_shop,p_line)
    THEN RAISE EXCEPTION 'G16_AUTO_EXPIRY_SOURCE_DENIED' USING ERRCODE='42501'; END IF;
  ELSE PERFORM public.g16_lock_active_branch(p_shop,v_location.branch_id,p_actor,p_role); END IF;

  -- Prior to every mutation, all physical and active reservation sources must
  -- reconcile to the ONE original global catalog stock.
  SELECT COALESCE(SUM(physical_base),0)::bigint,
         COALESCE(SUM(reserved_base),0)::bigint
    INTO v_total_physical,v_total_reserved FROM public.location_stock
    WHERE shop_id=p_shop AND product_id=v_product.id;
  SELECT COALESCE(SUM(
      dispatched_base-accepted_base-quarantined_base-lost_base-return_received_base
    ),0)::bigint INTO v_in_transit FROM public.branch_transfer_lines
    WHERE shop_id=p_shop AND product_id=v_product.id;
  SELECT COALESCE(SUM(reserved_base),0)::bigint INTO v_claimed
    FROM public.line_location_reservations
    WHERE shop_id=p_shop AND product_id=v_product.id;
  IF v_total_physical+v_in_transit<>v_product.stock_on_hand
     OR v_total_reserved<>v_product.reserved_pieces
     OR v_claimed<>v_product.reserved_pieces
  THEN RAISE EXCEPTION 'G16_ORDER_OPENING_OR_RESERVATION_UNPROVEN'
     USING ERRCODE='23514'; END IF;
  SELECT physical_base,reserved_base,revision INTO v_stock
    FROM public.location_stock
    WHERE shop_id=p_shop AND location_id=p_location AND product_id=v_product.id
    FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'G16_ORDER_LOCATION_STOCK_UNPROVEN'
    USING ERRCODE='23514'; END IF;
  -- A matching total alone does not prove original opening/GRN custody.
  -- Every source shelf must have an independently committed original
  -- cutover/receiving/transfer receipt event before a new reservation.
  IF NOT EXISTS(SELECT 1 FROM public.location_stock_events e
      WHERE e.shop_id=p_shop AND e.product_id=v_product.id
        AND e.location_id=p_location
        AND e.source_kind IN('CUTOVER','GRN','TRANSFER_ACCEPT','TRANSFER_RETURN'))
  THEN RAISE EXCEPTION 'G16_ORDER_OPENING_PROVENANCE_MISSING'
    USING ERRCODE='23514'; END IF;
  IF p_action='RESERVE' THEN
    IF v_invoice.paid_minor<>0 OR EXISTS(SELECT 1 FROM public.invoice_payments p
       WHERE p.shop_id=p_shop AND p.invoice_id=p_invoice)
       OR v_line.original_xid<>pg_current_xact_id()::text
       OR v_line.source_location_id IS NOT NULL
       OR v_line.reserved_pieces<>0 OR v_line.delivered_quantity<>0
       OR p_handover IS NOT NULL OR p_quantity IS NOT NULL
       OR EXISTS(SELECT 1 FROM public.line_location_reservations
          WHERE shop_id=p_shop AND invoice_line_id=p_line)
    THEN RAISE EXCEPTION 'G16_ORDER_ALREADY_RESERVED_OR_STALE'
      USING ERRCODE='23514'; END IF;
    v_pieces:=v_required::bigint;
    IF v_stock.physical_base-v_stock.reserved_base<v_pieces
       OR v_product.stock_on_hand-v_product.reserved_pieces<v_pieces
    THEN RAISE EXCEPTION 'G16_ORDER_SOURCE_INSUFFICIENT' USING ERRCODE='23514'; END IF;
    UPDATE public.location_stock
      SET reserved_base=reserved_base+v_pieces,revision=revision+1
      WHERE shop_id=p_shop AND location_id=p_location AND product_id=v_product.id
        AND revision=v_stock.revision;
    IF NOT FOUND THEN RAISE EXCEPTION 'G16_ORDER_LOCATION_RACE' USING ERRCODE='23514'; END IF;
    UPDATE public.catalog_products
      SET reserved_pieces=reserved_pieces+v_pieces,updated_at=now()
      WHERE shop_id=p_shop AND id=v_product.id
        AND stock_on_hand-reserved_pieces>=v_pieces;
    IF NOT FOUND THEN RAISE EXCEPTION 'G16_ORDER_GLOBAL_RACE' USING ERRCODE='23514'; END IF;
    UPDATE public.invoice_lines
      SET reserved_pieces=v_pieces,source_location_id=p_location
      WHERE shop_id=p_shop AND invoice_id=p_invoice AND id=p_line
        AND reserved_pieces=0 AND source_location_id IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'G16_ORDER_LINE_RACE' USING ERRCODE='23514'; END IF;
    INSERT INTO public.line_location_reservations(
      shop_id,invoice_line_id,invoice_id,product_id,source_location_id,
      reserved_base,provenance_digest)
    VALUES(p_shop,p_line,p_invoice,v_product.id,p_location,
      v_pieces,md5(p_shop::text||':'||p_invoice::text||':'||p_line::text||':'||p_location::text||':'||v_pieces::text));
    INSERT INTO public.location_stock_events(
      shop_id,location_id,product_id,source_kind,source_id,
      before_physical_base,delta_physical_base,after_physical_base,
      before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id)
    VALUES(p_shop,p_location,v_product.id,'RESERVE',p_line,
      v_stock.physical_base,0,v_stock.physical_base,
      v_stock.reserved_base,v_pieces,v_stock.reserved_base+v_pieces,p_actor);
    RETURN jsonb_build_object('productId',v_product.id,'stockPieces',v_pieces);
  END IF;

  IF v_line.source_location_id IS DISTINCT FROM p_location
  THEN RAISE EXCEPTION 'G16_ORDER_SOURCE_LOCATION_MISMATCH' USING ERRCODE='23514'; END IF;
  SELECT reserved_base,product_id,invoice_id,source_location_id INTO v_claim
    FROM public.line_location_reservations
    WHERE shop_id=p_shop AND invoice_line_id=p_line FOR UPDATE;
  IF NOT FOUND OR v_claim.invoice_id IS DISTINCT FROM p_invoice
     OR v_claim.product_id IS DISTINCT FROM v_product.id
     OR v_claim.source_location_id IS DISTINCT FROM p_location
     OR v_claim.reserved_base IS DISTINCT FROM v_line.reserved_pieces
     OR v_stock.reserved_base<v_claim.reserved_base
  THEN RAISE EXCEPTION 'G16_ORDER_RESERVATION_CUSTODY_MISMATCH' USING ERRCODE='23514'; END IF;

  IF p_action='RELEASE' THEN
    IF v_invoice.paid_minor<>0 OR v_line.delivered_quantity<>0
       OR EXISTS(SELECT 1 FROM public.invoice_lines x
         WHERE x.shop_id=p_shop AND x.invoice_id=p_invoice AND x.delivered_quantity>0)
       OR EXISTS(SELECT 1 FROM public.invoice_order_partial_returns r
         WHERE r.shop_id=p_shop AND r.invoice_id=p_invoice)
       OR p_handover IS NOT NULL OR p_quantity IS NOT NULL
    THEN RAISE EXCEPTION 'G16_ORDER_CANCEL_ORIGINAL_SOURCE_REQUIRED'
      USING ERRCODE='23514'; END IF;
    v_pieces:=v_claim.reserved_base;
    UPDATE public.location_stock
      SET reserved_base=reserved_base-v_pieces,revision=revision+1
      WHERE shop_id=p_shop AND location_id=p_location AND product_id=v_product.id
        AND revision=v_stock.revision AND reserved_base>=v_pieces;
    IF NOT FOUND THEN RAISE EXCEPTION 'G16_ORDER_LOCATION_RELEASE_RACE' USING ERRCODE='23514'; END IF;
    UPDATE public.catalog_products
      SET reserved_pieces=reserved_pieces-v_pieces,updated_at=now()
      WHERE shop_id=p_shop AND id=v_product.id AND reserved_pieces>=v_pieces;
    IF NOT FOUND THEN RAISE EXCEPTION 'G16_ORDER_GLOBAL_RELEASE_RACE' USING ERRCODE='23514'; END IF;
    UPDATE public.invoice_lines SET reserved_pieces=0
      WHERE shop_id=p_shop AND id=p_line AND invoice_id=p_invoice AND reserved_pieces=v_pieces;
    IF NOT FOUND THEN RAISE EXCEPTION 'G16_ORDER_LINE_RELEASE_RACE' USING ERRCODE='23514'; END IF;
    DELETE FROM public.line_location_reservations
      WHERE shop_id=p_shop AND invoice_line_id=p_line AND reserved_base=v_pieces;
    IF NOT FOUND THEN RAISE EXCEPTION 'G16_ORDER_RESERVATION_RELEASE_RACE' USING ERRCODE='23514'; END IF;
    INSERT INTO public.location_stock_events(
      shop_id,location_id,product_id,source_kind,source_id,
      before_physical_base,delta_physical_base,after_physical_base,
      before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id)
    VALUES(p_shop,p_location,v_product.id,'RELEASE',p_line,
      v_stock.physical_base,0,v_stock.physical_base,
      v_stock.reserved_base,-v_pieces,v_stock.reserved_base-v_pieces,p_actor);
    RETURN jsonb_build_object('productId',v_product.id,'stockPieces',v_pieces);
  END IF;

  IF p_action='HANDOVER' THEN
    IF p_handover IS NULL OR p_quantity IS NULL
    THEN RAISE EXCEPTION 'G16_ORDER_HANDOVER_SOURCE_REQUIRED' USING ERRCODE='23514'; END IF;
    IF NOT EXISTS(SELECT 1 FROM public.invoice_handovers h
      WHERE h.shop_id=p_shop AND h.invoice_id=p_invoice AND h.id=p_handover
        AND h.handover_branch_id=v_location.branch_id
        AND h.actor_user_id=p_actor
        AND (NOT v_cross_branch OR p_role<>'CASHIER' OR h.handed_over_on=(clock_timestamp() AT TIME ZONE 'Asia/Dhaka')::date)
        AND h.xmin::text=pg_current_xact_id()::text)
    THEN RAISE EXCEPTION 'G16_ORDER_NEW_HANDOVER_REQUIRED' USING ERRCODE='23514'; END IF;
    BEGIN
      v_required:=p_quantity::numeric;
    EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN
      RAISE EXCEPTION 'G16_ORDER_BAD_HANDOVER_QUANTITY' USING ERRCODE='23514';
    END;
    v_required:=v_required*COALESCE(v_line.selling_factor,1);
    IF v_required IS NULL OR v_required<1 OR v_required>1000000000
       OR v_required<>trunc(v_required)
    THEN RAISE EXCEPTION 'G16_ORDER_NON_PCS_HANDOVER_QUANTITY' USING ERRCODE='23514'; END IF;
    v_pieces:=v_required::bigint;
    SELECT COALESCE(SUM(unhanded_quantity),0) INTO v_unhanded
      FROM public.invoice_order_partial_return_lines
      WHERE shop_id=p_shop AND invoice_id=p_invoice AND invoice_line_id=p_line;
    IF v_pieces>v_claim.reserved_base OR v_stock.physical_base<v_pieces
       OR v_product.stock_on_hand<v_pieces
       OR v_line.delivered_quantity+p_quantity::numeric+v_unhanded>v_line.quantity
    THEN RAISE EXCEPTION 'G16_ORDER_OVERHANDOVER' USING ERRCODE='23514'; END IF;
    INSERT INTO public.invoice_handover_lines(shop_id,handover_id,invoice_line_id,quantity)
      VALUES(p_shop,p_handover,p_line,p_quantity::numeric) RETURNING id INTO v_handover_line;
    UPDATE public.invoice_lines
      SET delivered_quantity=delivered_quantity+p_quantity::numeric,
          reserved_pieces=reserved_pieces-v_pieces
      WHERE shop_id=p_shop AND invoice_id=p_invoice AND id=p_line
        AND reserved_pieces>=v_pieces;
    IF NOT FOUND THEN RAISE EXCEPTION 'G16_ORDER_LINE_HANDOVER_RACE' USING ERRCODE='23514'; END IF;
    UPDATE public.location_stock
      SET physical_base=physical_base-v_pieces,
          reserved_base=reserved_base-v_pieces,revision=revision+1
      WHERE shop_id=p_shop AND location_id=p_location AND product_id=v_product.id
        AND revision=v_stock.revision AND reserved_base>=v_pieces
        AND physical_base>=v_pieces;
    IF NOT FOUND THEN RAISE EXCEPTION 'G16_ORDER_LOCATION_HANDOVER_RACE' USING ERRCODE='23514'; END IF;
    UPDATE public.catalog_products
      SET stock_on_hand=stock_on_hand-v_pieces,
          reserved_pieces=reserved_pieces-v_pieces,updated_at=now()
      WHERE shop_id=p_shop AND id=v_product.id
        AND reserved_pieces>=v_pieces AND stock_on_hand>=v_pieces;
    IF NOT FOUND THEN RAISE EXCEPTION 'G16_ORDER_GLOBAL_HANDOVER_RACE' USING ERRCODE='23514'; END IF;
    IF v_claim.reserved_base=v_pieces THEN
      DELETE FROM public.line_location_reservations
        WHERE shop_id=p_shop AND invoice_line_id=p_line AND reserved_base=v_pieces;
    ELSE
      UPDATE public.line_location_reservations
        SET reserved_base=reserved_base-v_pieces
        WHERE shop_id=p_shop AND invoice_line_id=p_line AND reserved_base>=v_pieces;
    END IF;
    IF NOT FOUND THEN RAISE EXCEPTION 'G16_ORDER_CLAIM_HANDOVER_RACE' USING ERRCODE='23514'; END IF;
    INSERT INTO public.stock_movements(
      shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,
      after_pieces,reason,invoice_line_id,handover_line_id,location_id)
    VALUES(p_shop,v_product.id,p_actor,'SALE',-v_pieces,
      v_product.stock_on_hand,v_product.stock_on_hand-v_pieces,
      'Original tracked-order G16 handover',p_line,v_handover_line,p_location);
    INSERT INTO public.location_stock_events(
      shop_id,location_id,product_id,source_kind,source_id,
      before_physical_base,delta_physical_base,after_physical_base,
      before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id)
    VALUES(p_shop,p_location,v_product.id,'HANDOVER',v_handover_line,
      v_stock.physical_base,-v_pieces,v_stock.physical_base-v_pieces,
      v_stock.reserved_base,-v_pieces,v_stock.reserved_base-v_pieces,p_actor);
    RETURN jsonb_build_object('productId',v_product.id,'stockPieces',v_pieces,
      'handoverLineId',v_handover_line);
  END IF;
  RAISE EXCEPTION 'G16_ORDER_ACTION_INVALID' USING ERRCODE='23514';
END $g16_order$;

CREATE FUNCTION public.g16_cashier_remote_pickup_ready() RETURNS boolean
 LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,public AS $$ SELECT true $$;
REVOKE ALL ON FUNCTION public.g16_cashier_remote_pickup_ready() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.g16_cashier_remote_pickup_ready() TO ozzyl_app;
