-- QA ONLY, forward candidate after original owner-authorized expiry and multilocation return.
-- Original writers only, exact existing signatures/owners/ACL preserved by CREATE OR REPLACE.
-- Initial API scope: owner-controlled delayed ordinary PCS, one immutable location per line.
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
    IF p_role<>'OWNER' OR v_invoice.handover_method NOT IN('PICKUP_LATER','SHIP_LATER')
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

CREATE OR REPLACE FUNCTION public.g16_restore_original_multilocation_return(
 p_shop uuid,p_invoice uuid,p_return uuid,p_actor uuid,p_session text,p_epoch bigint,p_shift uuid,p_received jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE i record; r record; l record; p record; s record; c record; v_branch uuid; v_refund record;
 v_physical bigint; v_reserved bigint; v_transit bigint; v_claimed bigint; v_qty bigint; v_restore bigint; v_total bigint; v_handed numeric; v_move uuid; v_result jsonb; v_restocks jsonb; v_effects jsonb; v_refund_branch uuid;
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 OR p_session IS NULL OR length(p_session)<16 THEN RAISE EXCEPTION 'G16_FULL_RETURN_PRINCIPAL_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,'OWNER',true);
 PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' AND epoch=p_epoch FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_FULL_RETURN_EPOCH_CHANGED' USING ERRCODE='42501'; END IF;
 SELECT * INTO i FROM public.invoices WHERE shop_id=p_shop AND id=p_invoice FOR UPDATE;
 IF NOT FOUND OR NOT i.tracked_order OR i.status<>'POSTED' OR i.delivery_stage NOT IN('PARTIAL','FULFILLED')
 OR i.total_minor<=0 OR i.paid_minor<0 OR i.paid_minor>i.total_minor OR i.issue_branch_id IS NULL
 THEN RAISE EXCEPTION 'G16_FULL_RETURN_ORDER_INVALID' USING ERRCODE='23514'; END IF;
 SELECT *,xmin::text AS row_xid INTO r FROM public.invoice_order_returns WHERE shop_id=p_shop AND invoice_id=p_invoice AND id=p_return;
 IF NOT FOUND OR r.actor_user_id<>p_actor OR r.row_xid<>pg_current_xact_id()::text
 OR r.scope<>'FULL_RETURN' OR r.credit_minor<>i.total_minor OR r.refund_minor<>i.paid_minor

 THEN RAISE EXCEPTION 'G16_FULL_RETURN_EVENT_UNPROVEN' USING ERRCODE='23514'; END IF;
 IF i.paid_minor>0 THEN
 SELECT *,xmin::text AS row_xid INTO v_refund FROM public.refund_records WHERE shop_id=p_shop AND invoice_id=p_invoice AND partial_return_id IS NULL;
 IF NOT FOUND OR v_refund.row_xid<>pg_current_xact_id()::text OR v_refund.actor_user_id<>p_actor
 OR v_refund.original_cashier_user_id<>i.cashier_user_id OR v_refund.amount_minor<>i.paid_minor
 OR v_refund.refund_branch_id IS NULL OR v_refund.method NOT IN('CASH','MANUAL_MOBILE','MANUAL_BANK')
 THEN RAISE EXCEPTION 'G16_FULL_RETURN_REFUND_UNPROVEN' USING ERRCODE='23514'; END IF;
 v_refund_branch:=v_refund.refund_branch_id;
 PERFORM public.g16_lock_active_branch(p_shop,v_refund.refund_branch_id,p_actor,'OWNER');
 IF (v_refund.method='CASH' AND (p_shift IS NULL OR NOT EXISTS(SELECT 1 FROM public.cash_shifts sh WHERE sh.shop_id=p_shop AND sh.id=p_shift AND sh.branch_id=v_refund.refund_branch_id AND sh.status='OPEN')))
 OR (v_refund.method<>'CASH' AND p_shift IS NOT NULL) THEN RAISE EXCEPTION 'G16_FULL_RETURN_SHIFT_SOURCE_INVALID' USING ERRCODE='23514'; END IF;
 ELSE
 IF p_shift IS NOT NULL THEN RAISE EXCEPTION 'G16_FULL_RETURN_SHIFT_SOURCE_INVALID' USING ERRCODE='23514'; END IF;
 END IF;
 IF (SELECT count(*) FROM public.refund_records WHERE shop_id=p_shop AND invoice_id=p_invoice)<>(CASE WHEN i.paid_minor>0 THEN 1 ELSE 0 END)
 OR (SELECT COALESCE(sum(amount_minor),0) FROM public.invoice_payments WHERE shop_id=p_shop AND invoice_id=p_invoice)<>i.paid_minor
 OR EXISTS(SELECT 1 FROM public.invoice_payments WHERE shop_id=p_shop AND invoice_id=p_invoice AND collected_branch_id IS NULL)

 OR EXISTS(SELECT 1 FROM public.invoice_order_partial_returns WHERE shop_id=p_shop AND invoice_id=p_invoice)
 OR EXISTS(SELECT 1 FROM public.stock_movements m JOIN public.invoice_lines x ON x.shop_id=m.shop_id AND x.id=m.invoice_line_id WHERE x.shop_id=p_shop AND x.invoice_id=p_invoice AND m.kind<>'SALE')
 OR (SELECT COALESCE(sum(total_minor),0) FROM public.invoice_lines WHERE shop_id=p_shop AND invoice_id=p_invoice)-i.discount_minor<>i.total_minor
 THEN RAISE EXCEPTION 'G16_FULL_RETURN_HISTORY_MISMATCH' USING ERRCODE='23514'; END IF;
 IF p_received IS NULL OR jsonb_typeof(p_received)<>'array' OR jsonb_array_length(p_received)<1 OR jsonb_array_length(p_received)>50
 OR (SELECT count(*) FROM jsonb_array_elements(p_received) e)<>(SELECT count(DISTINCT e->>'invoiceLineId') FROM jsonb_array_elements(p_received) e)
 OR (SELECT count(DISTINCT source_location_id) FROM public.invoice_lines WHERE shop_id=p_shop AND invoice_id=p_invoice)<2
 OR EXISTS(SELECT 1 FROM public.invoice_order_return_lines WHERE shop_id=p_shop AND return_id=p_return)
 OR (SELECT count(*) FROM public.invoice_lines WHERE shop_id=p_shop AND invoice_id=p_invoice AND delivered_quantity>0)<>jsonb_array_length(p_received)
 THEN RAISE EXCEPTION 'G16_FULL_RETURN_LINES_UNPROVEN' USING ERRCODE='23514'; END IF;
 FOR l IN SELECT * FROM public.invoice_lines WHERE shop_id=p_shop AND invoice_id=p_invoice ORDER BY product_id,id FOR UPDATE LOOP
  IF l.requires_delivery IS DISTINCT FROM true OR l.unit_code<>'PCS' OR l.product_id IS NULL OR l.source_location_id IS NULL
  OR l.bundle_base_factor IS NOT NULL OR l.scale_base_units IS NOT NULL
  OR (l.selling_unit_id IS NULL)<>(l.selling_factor IS NULL)
  OR (l.selling_unit_id IS NULL)<>(l.base_stock_units IS NULL)
  OR l.delivered_quantity<0 OR l.delivered_quantity>l.quantity
  OR (l.quantity*COALESCE(l.selling_factor,1))<>trunc(l.quantity*COALESCE(l.selling_factor,1))
  OR (l.delivered_quantity*COALESCE(l.selling_factor,1))<>trunc(l.delivered_quantity*COALESCE(l.selling_factor,1))
  OR l.quantity*COALESCE(l.selling_factor,1) NOT BETWEEN 1 AND 1000000000
  OR (l.selling_unit_id IS NOT NULL AND l.base_stock_units IS DISTINCT FROM l.quantity*COALESCE(l.selling_factor,1))
  THEN RAISE EXCEPTION 'G16_FULL_RETURN_LINE_MISMATCH' USING ERRCODE='23514'; END IF;
  v_total:=l.quantity*COALESCE(l.selling_factor,1);
  v_restore:=l.delivered_quantity*COALESCE(l.selling_factor,1);
  v_qty:=l.reserved_pieces;
  IF v_qty<0 OR v_qty+v_restore<>v_total
  OR (v_restore>0 AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(p_received) e WHERE e->>'invoiceLineId'=l.id::text AND e->'inspected'='true'::jsonb AND (e->>'quantity')::numeric=l.delivered_quantity AND e->>'returnLocationId'=l.source_location_id::text AND NOT (e ? 'serialNumbers')))
  THEN RAISE EXCEPTION 'G16_FULL_RETURN_RECEIPT_MISMATCH' USING ERRCODE='23514'; END IF;
  SELECT branch_id INTO v_branch FROM public.inventory_locations WHERE shop_id=p_shop AND id=l.source_location_id AND active AND kind='SALEABLE' FOR SHARE;
  IF NOT FOUND OR v_branch IS NULL THEN RAISE EXCEPTION 'G16_FULL_RETURN_LOCATION_INVALID' USING ERRCODE='23514'; END IF;
  PERFORM public.g16_lock_active_branch(p_shop,i.issue_branch_id,p_actor,'OWNER');
  PERFORM public.g16_lock_active_branch(p_shop,v_branch,p_actor,'OWNER');
  SELECT COALESCE(sum(h.quantity),0) INTO v_handed FROM public.invoice_handover_lines h WHERE h.shop_id=p_shop AND h.invoice_id=p_invoice AND h.invoice_line_id=l.id;
  IF v_handed<>l.delivered_quantity OR (SELECT COALESCE(sum(-m.delta_pieces),0) FROM public.stock_movements m WHERE m.shop_id=p_shop AND m.invoice_line_id=l.id AND m.kind='SALE')<>v_restore
  OR EXISTS(SELECT 1 FROM public.invoice_handover_lines hl
    LEFT JOIN public.invoice_handovers h ON h.shop_id=hl.shop_id AND h.id=hl.handover_id AND h.invoice_id=p_invoice
    LEFT JOIN public.stock_movements m ON m.shop_id=hl.shop_id AND m.handover_line_id=hl.id AND m.invoice_line_id=l.id AND m.kind='SALE'
    LEFT JOIN public.location_stock_events e ON e.shop_id=hl.shop_id AND e.source_kind='HANDOVER' AND e.source_id=hl.id AND e.location_id=l.source_location_id AND e.product_id=l.product_id
    WHERE hl.shop_id=p_shop AND hl.invoice_id=p_invoice AND hl.invoice_line_id=l.id
      AND (h.id IS NULL OR h.handover_branch_id IS DISTINCT FROM v_branch OR m.id IS NULL OR m.product_id IS DISTINCT FROM l.product_id OR m.location_id IS DISTINCT FROM l.source_location_id
      OR m.delta_pieces IS DISTINCT FROM -(hl.quantity*COALESCE(l.selling_factor,1)) OR e.id IS NULL
      OR e.actor_user_id IS DISTINCT FROM h.actor_user_id OR m.actor_user_id IS DISTINCT FROM h.actor_user_id
      OR e.delta_physical_base IS DISTINCT FROM m.delta_pieces OR e.delta_reserved_base IS DISTINCT FROM m.delta_pieces))
  OR EXISTS(SELECT 1 FROM public.stock_movements m WHERE m.shop_id=p_shop AND m.invoice_line_id=l.id AND m.kind='SALE'
    AND NOT EXISTS(SELECT 1 FROM public.invoice_handover_lines hl WHERE hl.shop_id=p_shop AND hl.invoice_id=p_invoice AND hl.invoice_line_id=l.id AND hl.id=m.handover_line_id))
  THEN RAISE EXCEPTION 'G16_FULL_RETURN_ORIGINAL_SALE_MISMATCH' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM public.location_stock_events e WHERE e.shop_id=p_shop AND e.product_id=l.product_id AND e.location_id=l.source_location_id AND e.source_kind='RELEASE' AND e.source_id=l.id)
  OR NOT EXISTS(SELECT 1 FROM public.location_stock_events e WHERE e.shop_id=p_shop AND e.product_id=l.product_id AND e.location_id=l.source_location_id AND e.source_kind='RESERVE' AND e.source_id=l.id AND e.delta_reserved_base=v_total)
  THEN RAISE EXCEPTION 'G16_FULL_RETURN_RESERVATION_HISTORY_MISMATCH' USING ERRCODE='23514'; END IF;
  SELECT id,active,track_stock,unit_code,stock_on_hand,reserved_pieces INTO p FROM public.catalog_products WHERE shop_id=p_shop AND id=l.product_id FOR UPDATE;
  IF NOT FOUND OR NOT p.active OR NOT p.track_stock OR p.unit_code<>'PCS' OR p.reserved_pieces<v_qty
  THEN RAISE EXCEPTION 'G16_FULL_RETURN_PRODUCT_INVALID' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM public.electronics_product_profiles WHERE shop_id=p_shop AND product_id=p.id AND serial_tracking_enabled)
  OR EXISTS(SELECT 1 FROM public.electronics_serial_units WHERE shop_id=p_shop AND product_id=p.id)
  OR EXISTS(SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=p_shop AND product_id=p.id)
  OR EXISTS(SELECT 1 FROM public.product_pack_allocations WHERE shop_id=p_shop AND product_id=p.id)
  OR EXISTS(SELECT 1 FROM public.catalog_product_variants WHERE shop_id=p_shop AND product_id=p.id)
  OR EXISTS(SELECT 1 FROM public.product_bundle_components WHERE shop_id=p_shop AND product_id=p.id)
  OR EXISTS(SELECT 1 FROM public.product_selling_units WHERE shop_id=p_shop AND product_id=p.id AND base_units_per_unit<>1)
  THEN RAISE EXCEPTION 'G16_FULL_RETURN_SPECIAL_CUSTODY_REQUIRED' USING ERRCODE='23514'; END IF;
  SELECT physical_base,reserved_base,revision INTO s FROM public.location_stock WHERE shop_id=p_shop AND product_id=p.id AND location_id=l.source_location_id FOR UPDATE;
  IF NOT FOUND OR s.reserved_base<v_qty THEN RAISE EXCEPTION 'G16_FULL_RETURN_STOCK_UNPROVEN' USING ERRCODE='23514'; END IF;
  SELECT * INTO c FROM public.line_location_reservations WHERE shop_id=p_shop AND invoice_line_id=l.id FOR UPDATE;
  IF (v_qty>0 AND (NOT FOUND OR c.invoice_id<>p_invoice OR c.product_id<>p.id OR c.source_location_id<>l.source_location_id OR c.reserved_base<>v_qty))
    OR (v_qty=0 AND FOUND)
  THEN RAISE EXCEPTION 'G16_FULL_RETURN_CLAIM_MISMATCH' USING ERRCODE='23514'; END IF;
  SELECT COALESCE(sum(physical_base),0),COALESCE(sum(reserved_base),0) INTO v_physical,v_reserved FROM public.location_stock WHERE shop_id=p_shop AND product_id=p.id;
  SELECT COALESCE(sum(dispatched_base-accepted_base-quarantined_base-lost_base-return_received_base),0) INTO v_transit FROM public.branch_transfer_lines WHERE shop_id=p_shop AND product_id=p.id;
  SELECT COALESCE(sum(reserved_base),0) INTO v_claimed FROM public.line_location_reservations WHERE shop_id=p_shop AND product_id=p.id;
  IF v_transit<0 OR v_physical+v_transit<>p.stock_on_hand OR v_reserved<>p.reserved_pieces OR v_claimed<>p.reserved_pieces
  THEN RAISE EXCEPTION 'G16_FULL_RETURN_CONSERVATION_MISMATCH' USING ERRCODE='23514'; END IF;
  IF p.stock_on_hand+v_restore>1000000000 THEN RAISE EXCEPTION 'G16_FULL_RETURN_STOCK_OVERFLOW' USING ERRCODE='23514'; END IF;
  INSERT INTO public.invoice_order_return_lines(shop_id,return_id,invoice_id,invoice_line_id,quantity,released_pieces,physical_restocked_pieces)
    VALUES(p_shop,p_return,p_invoice,l.id,l.quantity,v_qty,v_restore);
  UPDATE public.location_stock SET reserved_base=reserved_base-v_qty,physical_base=physical_base+v_restore,revision=revision+1 WHERE shop_id=p_shop AND product_id=p.id AND location_id=l.source_location_id AND revision=s.revision;
  IF NOT FOUND THEN RAISE EXCEPTION 'G16_FULL_RETURN_LOCATION_RACE' USING ERRCODE='23514'; END IF;
  UPDATE public.catalog_products SET reserved_pieces=reserved_pieces-v_qty,stock_on_hand=stock_on_hand+v_restore,updated_at=now() WHERE shop_id=p_shop AND id=p.id AND reserved_pieces=p.reserved_pieces;
  IF NOT FOUND THEN RAISE EXCEPTION 'G16_FULL_RETURN_GLOBAL_RACE' USING ERRCODE='23514'; END IF;
  IF v_qty>0 THEN
    UPDATE public.invoice_lines SET reserved_pieces=0 WHERE shop_id=p_shop AND id=l.id AND reserved_pieces=v_qty;
    IF NOT FOUND THEN RAISE EXCEPTION 'G16_FULL_RETURN_LINE_RACE' USING ERRCODE='23514'; END IF;
    DELETE FROM public.line_location_reservations WHERE shop_id=p_shop AND invoice_line_id=l.id AND reserved_base=v_qty;
    IF NOT FOUND THEN RAISE EXCEPTION 'G16_FULL_RETURN_CLAIM_RACE' USING ERRCODE='23514'; END IF;
    INSERT INTO public.location_stock_events(shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id)
    VALUES(p_shop,l.source_location_id,p.id,'RELEASE',l.id,s.physical_base,0,s.physical_base,s.reserved_base,-v_qty,s.reserved_base-v_qty,p_actor);
  END IF;
  IF v_restore>0 THEN
    INSERT INTO public.stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason,invoice_line_id,order_return_id,location_id)
      VALUES(p_shop,p.id,p_actor,'RETURN',v_restore,p.stock_on_hand,p.stock_on_hand+v_restore,'Original inspected tracked return',l.id,p_return,l.source_location_id) RETURNING id INTO v_move;
    INSERT INTO public.location_stock_events(shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id)
      VALUES(p_shop,l.source_location_id,p.id,'RETURN',v_move,s.physical_base,v_restore,s.physical_base+v_restore,s.reserved_base-v_qty,0,s.reserved_base-v_qty,p_actor);
  END IF;
 END LOOP;
 UPDATE public.invoices SET status='REFUNDED',delivery_stage='CANCELLED',updated_at=now() WHERE shop_id=p_shop AND id=p_invoice AND status='POSTED';
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_FULL_RETURN_ORDER_RACE' USING ERRCODE='23514'; END IF;
 SELECT COALESCE(jsonb_agg(jsonb_build_object('productId',product_id,'pieces',released) ORDER BY product_id) FILTER(WHERE released>0),'[]'::jsonb),
        COALESCE(jsonb_agg(jsonb_build_object('productId',product_id,'pieces',restored) ORDER BY product_id) FILTER(WHERE restored>0),'[]'::jsonb)
 INTO v_result,v_restocks FROM (SELECT x.product_id,sum(t.released_pieces)::bigint released,sum(t.physical_restocked_pieces)::bigint restored FROM public.invoice_order_return_lines t JOIN public.invoice_lines x ON x.shop_id=t.shop_id AND x.id=t.invoice_line_id
 WHERE t.shop_id=p_shop AND t.return_id=p_return GROUP BY x.product_id) grouped;
 SELECT jsonb_agg(jsonb_build_object('invoiceLineId',invoice_line_id,'releasedPieces',released_pieces,'restockedPieces',physical_restocked_pieces,'returnLocationId',(SELECT source_location_id FROM public.invoice_lines WHERE shop_id=p_shop AND id=invoice_line_id)) ORDER BY invoice_line_id)
 INTO v_effects FROM public.invoice_order_return_lines WHERE shop_id=p_shop AND return_id=p_return;
 RETURN jsonb_build_object('releasedByProduct',v_result,'restockedByProduct',v_restocks,'effects',v_effects,'refundBranchId',v_refund_branch);
END $f$;

CREATE OR REPLACE FUNCTION public.g16_release_original_paid_unhanded_return(
 p_shop uuid,p_invoice uuid,p_return uuid,p_actor uuid,p_session text,p_epoch bigint,p_shift uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE i record; r record; l record; p record; s record; c record; v_branch uuid; v_refund record;
 v_physical bigint; v_reserved bigint; v_transit bigint; v_claimed bigint; v_qty bigint; v_result jsonb; v_serial boolean; v_packed boolean; v_unit record; v_released bigint;
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 OR p_session IS NULL OR length(p_session)<16 THEN RAISE EXCEPTION 'G16_PAID_RETURN_PRINCIPAL_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,'OWNER',true);
 PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' AND epoch=p_epoch FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_PAID_RETURN_EPOCH_CHANGED' USING ERRCODE='42501'; END IF;
 SELECT * INTO i FROM public.invoices WHERE shop_id=p_shop AND id=p_invoice FOR UPDATE;
 IF NOT FOUND OR NOT i.tracked_order OR i.status<>'POSTED' OR i.delivery_stage NOT IN('PENDING','READY')
 OR i.total_minor<=0 OR i.paid_minor<=0 OR i.paid_minor>i.total_minor OR i.issue_branch_id IS NULL
 THEN RAISE EXCEPTION 'G16_PAID_RETURN_ORDER_INVALID' USING ERRCODE='23514'; END IF;
 SELECT *,xmin::text AS row_xid INTO r FROM public.invoice_order_returns WHERE shop_id=p_shop AND invoice_id=p_invoice AND id=p_return;
 IF NOT FOUND OR r.actor_user_id<>p_actor OR r.row_xid<>pg_current_xact_id()::text
 OR r.scope NOT IN('FULL_UNDELIVERED','FULL_RETURN') OR r.credit_minor<>i.total_minor OR r.refund_minor<>i.paid_minor
 OR (r.scope='FULL_UNDELIVERED' AND i.paid_minor<>i.total_minor)
 THEN RAISE EXCEPTION 'G16_PAID_RETURN_EVENT_UNPROVEN' USING ERRCODE='23514'; END IF;
 SELECT *,xmin::text AS row_xid INTO v_refund FROM public.refund_records WHERE shop_id=p_shop AND invoice_id=p_invoice AND partial_return_id IS NULL;
 IF NOT FOUND OR v_refund.row_xid<>pg_current_xact_id()::text OR v_refund.actor_user_id<>p_actor
 OR v_refund.original_cashier_user_id<>i.cashier_user_id OR v_refund.amount_minor<>i.paid_minor
 OR v_refund.refund_branch_id IS NULL OR v_refund.method NOT IN('CASH','MANUAL_MOBILE','MANUAL_BANK')
 THEN RAISE EXCEPTION 'G16_PAID_RETURN_REFUND_UNPROVEN' USING ERRCODE='23514'; END IF;
 PERFORM public.g16_lock_active_branch(p_shop,v_refund.refund_branch_id,p_actor,'OWNER');
 IF (v_refund.method='CASH' AND (p_shift IS NULL OR NOT EXISTS(SELECT 1 FROM public.cash_shifts sh WHERE sh.shop_id=p_shop AND sh.id=p_shift AND sh.branch_id=v_refund.refund_branch_id AND sh.status='OPEN')))
 OR (v_refund.method<>'CASH' AND p_shift IS NOT NULL) THEN RAISE EXCEPTION 'G16_PAID_RETURN_SHIFT_SOURCE_INVALID' USING ERRCODE='23514'; END IF;
 IF (SELECT count(*) FROM public.refund_records WHERE shop_id=p_shop AND invoice_id=p_invoice)<>1
 OR (SELECT COALESCE(sum(amount_minor),0) FROM public.invoice_payments WHERE shop_id=p_shop AND invoice_id=p_invoice)<>i.paid_minor
 OR EXISTS(SELECT 1 FROM public.invoice_payments WHERE shop_id=p_shop AND invoice_id=p_invoice AND collected_branch_id IS NULL)
 OR EXISTS(SELECT 1 FROM public.invoice_handovers WHERE shop_id=p_shop AND invoice_id=p_invoice)
 OR EXISTS(SELECT 1 FROM public.invoice_order_partial_returns WHERE shop_id=p_shop AND invoice_id=p_invoice)
 OR EXISTS(SELECT 1 FROM public.stock_movements m JOIN public.invoice_lines x ON x.shop_id=m.shop_id AND x.id=m.invoice_line_id WHERE x.shop_id=p_shop AND x.invoice_id=p_invoice)
 OR (SELECT COALESCE(sum(total_minor),0) FROM public.invoice_lines WHERE shop_id=p_shop AND invoice_id=p_invoice)-i.discount_minor<>i.total_minor
 THEN RAISE EXCEPTION 'G16_PAID_RETURN_HISTORY_MISMATCH' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.invoice_lines WHERE shop_id=p_shop AND invoice_id=p_invoice)
 OR (SELECT count(*) FROM public.invoice_lines WHERE shop_id=p_shop AND invoice_id=p_invoice)<>(SELECT count(*) FROM public.invoice_order_return_lines WHERE shop_id=p_shop AND return_id=p_return)
 THEN RAISE EXCEPTION 'G16_PAID_RETURN_LINES_UNPROVEN' USING ERRCODE='23514'; END IF;
 FOR l IN SELECT * FROM public.invoice_lines WHERE shop_id=p_shop AND invoice_id=p_invoice ORDER BY product_id,id FOR UPDATE LOOP
  IF NOT l.requires_delivery OR l.delivered_quantity<>0 OR l.unit_code<>'PCS' OR l.product_id IS NULL OR l.source_location_id IS NULL
  OR l.bundle_base_factor IS NOT NULL OR l.scale_base_units IS NOT NULL
  OR l.reserved_pieces<=0 OR l.quantity*COALESCE(l.selling_factor,1)<>l.reserved_pieces
  OR NOT EXISTS(SELECT 1 FROM public.invoice_order_return_lines x WHERE x.shop_id=p_shop AND x.return_id=p_return AND x.invoice_line_id=l.id
     AND x.quantity=l.quantity AND x.released_pieces=l.reserved_pieces AND x.physical_restocked_pieces=0 AND x.xmin::text=pg_current_xact_id()::text)
  THEN RAISE EXCEPTION 'G16_PAID_RETURN_LINE_MISMATCH' USING ERRCODE='23514'; END IF;
  v_qty:=l.reserved_pieces;
  SELECT id,active,track_stock,unit_code,stock_on_hand,reserved_pieces INTO p FROM public.catalog_products WHERE shop_id=p_shop AND id=l.product_id FOR UPDATE;
  IF NOT FOUND OR NOT p.active OR NOT p.track_stock OR p.unit_code<>'PCS' OR p.reserved_pieces<v_qty
  THEN RAISE EXCEPTION 'G16_PAID_RETURN_PRODUCT_INVALID' USING ERRCODE='23514'; END IF;
  v_serial:=EXISTS(SELECT 1 FROM public.electronics_product_profiles WHERE shop_id=p_shop AND product_id=p.id AND serial_tracking_enabled);
  v_packed:=EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups g WHERE g.shop_id=p_shop AND g.invoice_line_id=l.id);
  IF NOT v_serial AND (v_packed OR EXISTS(SELECT 1 FROM public.electronics_serial_units WHERE shop_id=p_shop AND product_id=p.id))
  THEN RAISE EXCEPTION 'SERIAL_PAID_RETURN_PROFILE_MISMATCH' USING ERRCODE='23514'; END IF;
  IF v_serial THEN
    IF v_packed THEN
      PERFORM public.g16_pin_inspected_sealed_return(p_shop,p_invoice,p_return,l.id,p_actor,l.source_location_id,'[]'::jsonb,0,v_qty);
    ELSE
      IF COALESCE(l.selling_factor,1)<>1 OR v_qty>500 OR
       (SELECT count(*) FROM public.electronics_serial_units u JOIN public.electronics_serial_pack_memberships m
         ON m.shop_id=u.shop_id AND m.unit_id=u.id AND m.product_id=u.product_id AND m.receipt_line_id=u.receipt_line_id
         WHERE u.shop_id=p_shop AND u.product_id=p.id AND u.invoice_line_id=l.id AND u.state='ALLOCATED' AND u.handover_line_id IS NULL
          AND m.box_id IS NULL AND u.custody_phase IN('ORIGIN','AT_LOCATION') AND COALESCE(u.custody_location_id,m.location_id)=l.source_location_id)<>v_qty
       OR (SELECT count(*) FROM public.electronics_serial_units u WHERE u.shop_id=p_shop AND u.invoice_line_id=l.id)<>v_qty
      THEN RAISE EXCEPTION 'SERIAL_PAID_RETURN_EXACT_RESERVATION_REQUIRED' USING ERRCODE='23514'; END IF;
    END IF;
    PERFORM public.g16_serial_assert_custody_conservation(p_shop,p.id);
  END IF;
  IF EXISTS(SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=p_shop AND product_id=p.id)
  OR EXISTS(SELECT 1 FROM public.product_pack_allocations WHERE shop_id=p_shop AND product_id=p.id)
  THEN RAISE EXCEPTION 'G16_PAID_RETURN_SPECIAL_CUSTODY_REQUIRED' USING ERRCODE='23514'; END IF;
  SELECT branch_id INTO v_branch FROM public.inventory_locations WHERE shop_id=p_shop AND id=l.source_location_id AND active AND kind='SALEABLE' FOR SHARE;
  IF NOT FOUND OR v_branch IS NULL THEN RAISE EXCEPTION 'G16_PAID_RETURN_LOCATION_INVALID' USING ERRCODE='23514'; END IF;
   IF v_branch IS DISTINCT FROM i.issue_branch_id THEN
     IF v_serial OR v_packed OR COALESCE(l.selling_factor,1)<>1 OR i.handover_method NOT IN('PICKUP_LATER','SHIP_LATER')
       OR EXISTS(SELECT 1 FROM public.catalog_product_variants WHERE shop_id=p_shop AND product_id=p.id)
       OR EXISTS(SELECT 1 FROM public.product_bundle_components WHERE shop_id=p_shop AND product_id=p.id)
       OR EXISTS(SELECT 1 FROM public.product_selling_units WHERE shop_id=p_shop AND product_id=p.id AND base_units_per_unit<>1)
     THEN RAISE EXCEPTION 'G16_CROSS_BRANCH_ORDINARY_OWNER_REQUIRED' USING ERRCODE='42501'; END IF;
     PERFORM public.g16_lock_active_branch(p_shop,i.issue_branch_id,p_actor,'OWNER');
   END IF;
  PERFORM public.g16_lock_active_branch(p_shop,v_branch,p_actor,'OWNER');
  SELECT physical_base,reserved_base,revision INTO s FROM public.location_stock WHERE shop_id=p_shop AND product_id=p.id AND location_id=l.source_location_id FOR UPDATE;
  IF NOT FOUND OR s.reserved_base<v_qty THEN RAISE EXCEPTION 'G16_PAID_RETURN_STOCK_UNPROVEN' USING ERRCODE='23514'; END IF;
  SELECT * INTO c FROM public.line_location_reservations WHERE shop_id=p_shop AND invoice_line_id=l.id FOR UPDATE;
  IF NOT FOUND OR c.invoice_id<>p_invoice OR c.product_id<>p.id OR c.source_location_id<>l.source_location_id OR c.reserved_base<>v_qty
  OR NOT EXISTS(SELECT 1 FROM public.location_stock_events e WHERE e.shop_id=p_shop AND e.product_id=p.id AND e.location_id=l.source_location_id AND e.source_kind='RESERVE' AND e.source_id=l.id AND e.delta_reserved_base=v_qty)
  THEN RAISE EXCEPTION 'G16_PAID_RETURN_CLAIM_MISMATCH' USING ERRCODE='23514'; END IF;
  SELECT COALESCE(sum(physical_base),0),COALESCE(sum(reserved_base),0) INTO v_physical,v_reserved FROM public.location_stock WHERE shop_id=p_shop AND product_id=p.id;
  SELECT COALESCE(sum(dispatched_base-accepted_base-quarantined_base-lost_base-return_received_base),0) INTO v_transit FROM public.branch_transfer_lines WHERE shop_id=p_shop AND product_id=p.id;
  SELECT COALESCE(sum(reserved_base),0) INTO v_claimed FROM public.line_location_reservations WHERE shop_id=p_shop AND product_id=p.id;
  IF v_transit<0 OR v_physical+v_transit<>p.stock_on_hand OR v_reserved<>p.reserved_pieces OR v_claimed<>p.reserved_pieces
  THEN RAISE EXCEPTION 'G16_PAID_RETURN_CONSERVATION_MISMATCH' USING ERRCODE='23514'; END IF;
  UPDATE public.location_stock SET reserved_base=reserved_base-v_qty,revision=revision+1 WHERE shop_id=p_shop AND product_id=p.id AND location_id=l.source_location_id AND revision=s.revision;
  IF NOT FOUND THEN RAISE EXCEPTION 'G16_PAID_RETURN_LOCATION_RACE' USING ERRCODE='23514'; END IF;
  UPDATE public.catalog_products SET reserved_pieces=reserved_pieces-v_qty,updated_at=now() WHERE shop_id=p_shop AND id=p.id AND reserved_pieces=p.reserved_pieces;
  IF NOT FOUND THEN RAISE EXCEPTION 'G16_PAID_RETURN_GLOBAL_RACE' USING ERRCODE='23514'; END IF;
  UPDATE public.invoice_lines SET reserved_pieces=0 WHERE shop_id=p_shop AND id=l.id AND reserved_pieces=v_qty;
  IF NOT FOUND THEN RAISE EXCEPTION 'G16_PAID_RETURN_LINE_RACE' USING ERRCODE='23514'; END IF;
  DELETE FROM public.line_location_reservations WHERE shop_id=p_shop AND invoice_line_id=l.id AND reserved_base=v_qty;
  IF NOT FOUND THEN RAISE EXCEPTION 'G16_PAID_RETURN_CLAIM_RACE' USING ERRCODE='23514'; END IF;
  INSERT INTO public.location_stock_events(shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id)
  VALUES(p_shop,l.source_location_id,p.id,'RELEASE',l.id,s.physical_base,0,s.physical_base,s.reserved_base,-v_qty,s.reserved_base-v_qty,p_actor);
  IF v_serial THEN
    v_released:=0;
    FOR v_unit IN SELECT id FROM public.electronics_serial_units
      WHERE shop_id=p_shop AND product_id=p.id AND invoice_line_id=l.id AND state='ALLOCATED'
      AND handover_line_id IS NULL ORDER BY id FOR UPDATE LOOP
      UPDATE public.electronics_serial_units SET state='AVAILABLE',invoice_line_id=NULL,handover_line_id=NULL
       WHERE shop_id=p_shop AND id=v_unit.id AND state='ALLOCATED' AND invoice_line_id=l.id;
      IF NOT FOUND THEN RAISE EXCEPTION 'SERIAL_PAID_RETURN_RELEASE_RACE' USING ERRCODE='23514'; END IF;
      INSERT INTO public.electronics_serial_events(shop_id,unit_id,event_type,invoice_line_id,actor_user_id,note,order_return_id)
       VALUES(p_shop,v_unit.id,'RELEASED',l.id,p_actor,'Original paid unhanded return release',p_return);
      v_released:=v_released+1;
    END LOOP;
    IF v_released<>v_qty THEN RAISE EXCEPTION 'SERIAL_PAID_RETURN_RELEASE_COUNT' USING ERRCODE='23514'; END IF;
    PERFORM public.g16_serial_assert_custody_conservation(p_shop,p.id);
  END IF;
 END LOOP;
 UPDATE public.invoices SET status='REFUNDED',delivery_stage='CANCELLED',updated_at=now() WHERE shop_id=p_shop AND id=p_invoice AND status='POSTED';
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_PAID_RETURN_ORDER_RACE' USING ERRCODE='23514'; END IF;
 SELECT jsonb_agg(jsonb_build_object('productId',product_id,'pieces',pieces) ORDER BY product_id) INTO v_result
 FROM (SELECT x.product_id,sum(t.released_pieces)::bigint pieces FROM public.invoice_order_return_lines t JOIN public.invoice_lines x ON x.shop_id=t.shop_id AND x.id=t.invoice_line_id
 WHERE t.shop_id=p_shop AND t.return_id=p_return GROUP BY x.product_id) grouped;
 RETURN jsonb_build_object('releasedByProduct',v_result,'refundBranchId',v_refund.refund_branch_id);
END $f$;

-- The original app-owned transaction must finish every source assignment before
-- COMMIT. Direct invocation cannot leave an unsupported foreign-only invoice.
CREATE FUNCTION public.g16_guard_cross_branch_order_shape() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog,public AS $shape$
DECLARE v_issue uuid;
BEGIN
 SELECT issue_branch_id INTO v_issue FROM public.invoices WHERE shop_id=NEW.shop_id AND id=NEW.invoice_id AND tracked_order;
 IF NOT FOUND THEN RETURN NEW; END IF;
 IF EXISTS(SELECT 1 FROM public.invoice_lines l JOIN public.inventory_locations loc ON loc.shop_id=l.shop_id AND loc.id=l.source_location_id
  WHERE l.shop_id=NEW.shop_id AND l.invoice_id=NEW.invoice_id AND loc.branch_id IS DISTINCT FROM v_issue) THEN
  IF NOT EXISTS(SELECT 1 FROM public.invoice_lines l JOIN public.inventory_locations loc ON loc.shop_id=l.shop_id AND loc.id=l.source_location_id
    WHERE l.shop_id=NEW.shop_id AND l.invoice_id=NEW.invoice_id AND loc.branch_id=v_issue)
   OR EXISTS(SELECT 1 FROM public.invoice_lines l LEFT JOIN public.inventory_locations loc ON loc.shop_id=l.shop_id AND loc.id=l.source_location_id
    WHERE l.shop_id=NEW.shop_id AND l.invoice_id=NEW.invoice_id AND
     (l.requires_delivery IS DISTINCT FROM true OR l.product_id IS NULL OR loc.branch_id IS NULL OR loc.kind<>'SALEABLE' OR loc.active IS DISTINCT FROM true))
  THEN RAISE EXCEPTION 'G16_CROSS_BRANCH_ISSUE_SOURCE_REQUIRED' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $shape$;
CREATE CONSTRAINT TRIGGER g16_cross_branch_order_shape
 AFTER INSERT OR UPDATE OF source_location_id ON public.invoice_lines
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.source_location_id IS NOT NULL)
 EXECUTE FUNCTION public.g16_guard_cross_branch_order_shape();
REVOKE ALL ON FUNCTION public.g16_guard_cross_branch_order_shape() FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;

CREATE FUNCTION public.g16_cross_branch_order_admitted() RETURNS boolean
 LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,public AS $$ SELECT true $$;
REVOKE ALL ON FUNCTION public.g16_cross_branch_order_admitted() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.g16_cross_branch_order_admitted() TO ozzyl_app;
