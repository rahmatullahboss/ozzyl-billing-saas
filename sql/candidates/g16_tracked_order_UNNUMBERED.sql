-- STOCK-02: proposed ONLY. Requires the unnumbered G16 location,
-- immediate-sale and Finance candidates. NEVER register/apply to production.
-- The original Fastify scopedTx remains the only business transaction;
-- this no-login definer is the narrow ACTIVE location implementation of
-- the original order stock port, NOT a second stock/payment ledger.
GRANT SELECT ON public.invoice_handovers,public.invoice_handover_lines,
  public.invoice_order_partial_return_lines,public.invoice_order_partial_returns,
  public.location_stock_events,public.pharmacy_product_controls
  TO ozzyl_g16_bill_poster;
GRANT UPDATE(delivered_quantity,reserved_pieces,source_location_id)
  ON public.invoice_lines TO ozzyl_g16_bill_poster;
GRANT UPDATE(stock_on_hand,reserved_pieces,updated_at)
  ON public.catalog_products TO ozzyl_g16_bill_poster;
GRANT INSERT,UPDATE,DELETE ON public.line_location_reservations
  TO ozzyl_g16_bill_poster;
GRANT INSERT ON public.invoice_handover_lines TO ozzyl_g16_bill_poster;

CREATE OR REPLACE FUNCTION public.g16_apply_original_tracked_order_line(
  p_shop uuid,p_invoice uuid,p_line uuid,p_location uuid,
  p_actor uuid,p_session_hash text,p_role text,p_epoch bigint,
  p_action text,p_handover uuid DEFAULT NULL,p_quantity text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public AS $g16_order$
DECLARE
  v_invoice record;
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
BEGIN
  IF session_user<>'ozzyl_app'
     OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
     OR length(COALESCE(p_session_hash,''))<16
     OR p_role NOT IN('OWNER','CASHIER')
     OR p_action NOT IN('RESERVE','HANDOVER','RELEASE')
  THEN RAISE EXCEPTION 'G16_ORDER_PRINCIPAL_DENIED' USING ERRCODE='42501'; END IF;
  PERFORM public.g16_assert_actor(p_shop,p_actor,p_session_hash,p_role,false);
  IF NOT EXISTS(
    SELECT 1 FROM public.g16_shop_authority
    WHERE shop_id=p_shop AND mode='ACTIVE' AND epoch=p_epoch FOR SHARE
  ) THEN RAISE EXCEPTION 'G16_ORDER_AUTHORITY_CHANGED' USING ERRCODE='42501'; END IF;

  -- Same canonical row-lock sequence as the original stock engine:
  -- invoice -> invoice line -> product -> source location.
  SELECT id,status,tracked_order,paid_minor,issue_branch_id,cashier_user_id,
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
     OR v_invoice.issue_branch_id IS DISTINCT FROM v_location.branch_id
  THEN RAISE EXCEPTION 'G16_ORDER_SOURCE_LOCATION_INVALID' USING ERRCODE='42501'; END IF;
  PERFORM public.g16_lock_active_branch(p_shop,v_location.branch_id,p_actor,p_role);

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
  SELECT reserved_base,product_id,invoice_id INTO v_claim
    FROM public.line_location_reservations
    WHERE shop_id=p_shop AND invoice_line_id=p_line FOR UPDATE;
  IF NOT FOUND OR v_claim.invoice_id IS DISTINCT FROM p_invoice
     OR v_claim.product_id IS DISTINCT FROM v_product.id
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

REVOKE ALL ON FUNCTION public.g16_apply_original_tracked_order_line(
  uuid,uuid,uuid,uuid,uuid,text,text,bigint,text,uuid,text)
  FROM PUBLIC,ozzyl_g16_executor,ozzyl_app;
ALTER FUNCTION public.g16_apply_original_tracked_order_line(
  uuid,uuid,uuid,uuid,uuid,text,text,bigint,text,uuid,text)
  OWNER TO ozzyl_g16_bill_poster;
GRANT EXECUTE ON FUNCTION public.g16_apply_original_tracked_order_line(
  uuid,uuid,uuid,uuid,uuid,text,text,bigint,text,uuid,text)
  TO ozzyl_app;
