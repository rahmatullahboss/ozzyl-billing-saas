-- QA only: physical source need not equal the independently authorized issue branch.
-- Preserve original full-return writer identity and deferred order-shape trigger.
-- Original reservation function MUST precede this candidate (owner, issue branch and actual stock branch locks).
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
 OR ((SELECT count(DISTINCT source_location_id) FROM public.invoice_lines WHERE shop_id=p_shop AND invoice_id=p_invoice)<2
  AND NOT EXISTS(SELECT 1 FROM public.invoice_lines x JOIN public.inventory_locations loc ON loc.shop_id=x.shop_id AND loc.id=x.source_location_id
    WHERE x.shop_id=p_shop AND x.invoice_id=p_invoice AND loc.branch_id IS DISTINCT FROM i.issue_branch_id))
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

CREATE OR REPLACE FUNCTION public.g16_guard_cross_branch_order_shape() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog,public AS $shape$
DECLARE v_issue uuid; v_actor uuid; v_method text;
BEGIN
 SELECT issue_branch_id,cashier_user_id,handover_method INTO v_issue,v_actor,v_method FROM public.invoices WHERE shop_id=NEW.shop_id AND id=NEW.invoice_id AND tracked_order;
 IF NOT FOUND THEN RETURN NEW; END IF;
 IF EXISTS(SELECT 1 FROM public.invoice_lines l JOIN public.inventory_locations loc ON loc.shop_id=l.shop_id AND loc.id=l.source_location_id
  WHERE l.shop_id=NEW.shop_id AND l.invoice_id=NEW.invoice_id AND loc.branch_id IS DISTINCT FROM v_issue) THEN
  PERFORM public.g16_lock_active_branch(NEW.shop_id,v_issue,v_actor,'OWNER');
  IF v_method NOT IN('PICKUP_LATER','SHIP_LATER') OR v_method IS NULL
   OR EXISTS(SELECT 1 FROM public.invoice_lines l LEFT JOIN public.inventory_locations loc ON loc.shop_id=l.shop_id AND loc.id=l.source_location_id
    WHERE l.shop_id=NEW.shop_id AND l.invoice_id=NEW.invoice_id AND
     (l.requires_delivery IS DISTINCT FROM true OR l.product_id IS NULL OR loc.branch_id IS NULL OR loc.kind<>'SALEABLE' OR loc.active IS DISTINCT FROM true))
  THEN RAISE EXCEPTION 'G16_CROSS_BRANCH_ISSUE_SOURCE_REQUIRED' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $shape$;

CREATE FUNCTION public.g16_all_remote_issue_ready() RETURNS boolean
 LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,public AS $$ SELECT true $$;
REVOKE ALL ON FUNCTION public.g16_all_remote_issue_ready() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.g16_all_remote_issue_ready() TO ozzyl_app;
