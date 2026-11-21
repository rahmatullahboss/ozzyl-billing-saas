-- QA ONLY, after inspected sealed full return; reuse original paid cancellation writer.
CREATE OR REPLACE FUNCTION public.g16_pin_inspected_sealed_return(
 p_shop uuid,p_invoice uuid,p_return uuid,p_line uuid,p_actor uuid,p_location uuid,
 p_received jsonb,p_restore bigint,p_release bigint
) RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog,public AS $pin$
DECLARE l record; g record; item jsonb; ids uuid[]; delivered bigint:=0; allocated bigint:=0;
 n bigint; n_delivered bigint; n_allocated bigint; v_seen uuid[]:='{}';
BEGIN
 IF current_user<>'ozzyl_g16_bill_poster' OR session_user<>'ozzyl_app'
   OR p_shop IS DISTINCT FROM NULLIF(current_setting('app.shop_id',true),'')::uuid
   OR NOT EXISTS(SELECT 1 FROM public.invoice_order_returns r WHERE r.shop_id=p_shop AND r.id=p_return
     AND r.invoice_id=p_invoice AND (r.scope='FULL_RETURN' OR (r.scope='FULL_UNDELIVERED' AND p_restore=0)) AND r.actor_user_id=p_actor AND r.xmin::text=pg_current_xact_id()::text)
 THEN RAISE EXCEPTION 'SERIAL_PACK_RETURN_HEADER_REQUIRED' USING ERRCODE='42501'; END IF;
 SELECT * INTO l FROM public.invoice_lines WHERE shop_id=p_shop AND invoice_id=p_invoice AND id=p_line FOR SHARE;
 IF NOT FOUND OR l.source_location_id IS DISTINCT FROM p_location OR l.selling_unit_id IS NULL
   OR l.selling_unit_code NOT IN ('BOX','CARTON') OR p_restore+p_release<>l.base_stock_units
 THEN RAISE EXCEPTION 'SERIAL_PACK_RETURN_ORIGINAL_LINE_REQUIRED' USING ERRCODE='23514'; END IF;
 SELECT x INTO item FROM jsonb_array_elements(p_received) x WHERE x->>'invoiceLineId'=p_line::text;
 IF p_restore>0 THEN
   IF item IS NULL OR item->'intactSealsInspected' IS DISTINCT FROM 'true'::jsonb
      OR item->'inspected' IS DISTINCT FROM 'true'::jsonb OR item ? 'serialNumbers'
      OR jsonb_typeof(item->'physicalPackIds') IS DISTINCT FROM 'array'
      OR jsonb_array_length(item->'physicalPackIds') NOT BETWEEN 1 AND 500
   THEN RAISE EXCEPTION 'SERIAL_PACK_RETURN_INTACT_INSPECTION_REQUIRED' USING ERRCODE='23514'; END IF;
   SELECT array_agg(x::uuid ORDER BY x::uuid) INTO ids FROM jsonb_array_elements_text(item->'physicalPackIds') x;
   IF (SELECT count(DISTINCT x) FROM unnest(ids) x)<>cardinality(ids)
   THEN RAISE EXCEPTION 'SERIAL_PACK_RETURN_DUPLICATE_CONTAINER' USING ERRCODE='23514'; END IF;
 ELSE ids:='{}';
 END IF;
 FOR g IN SELECT * FROM public.electronics_serial_pack_invoice_groups WHERE shop_id=p_shop AND invoice_line_id=p_line ORDER BY container_id LOOP
   IF g.product_id<>l.product_id OR g.location_id<>p_location OR g.selling_factor<>l.selling_factor
      OR g.kind<>l.selling_unit_code OR g.source_kind<>'RESERVE' OR g.unit_ids&&v_seen
      OR NOT EXISTS(SELECT 1 FROM public.electronics_serial_pack_containers c WHERE c.shop_id=p_shop AND c.id=g.container_id AND c.state='SEALED' AND c.parent_carton_id IS NULL)
   THEN RAISE EXCEPTION 'SERIAL_PACK_RETURN_ORIGINAL_GROUP_MISMATCH' USING ERRCODE='23514'; END IF;
   PERFORM 1 FROM public.electronics_serial_units u WHERE u.shop_id=p_shop AND u.id=ANY(g.unit_ids) ORDER BY u.id FOR SHARE;
   SELECT count(*),count(*) FILTER(WHERE u.state='DELIVERED'),count(*) FILTER(WHERE u.state='ALLOCATED')
   INTO n,n_delivered,n_allocated FROM public.electronics_serial_units u
   JOIN public.electronics_serial_pack_memberships m ON m.shop_id=u.shop_id AND m.unit_id=u.id AND m.product_id=u.product_id AND m.receipt_line_id=u.receipt_line_id
   WHERE u.shop_id=p_shop AND u.id=ANY(g.unit_ids) AND u.invoice_line_id=p_line AND u.product_id=g.product_id
     AND u.custody_phase='ORIGIN' AND m.location_id=p_location AND m.box_id=ANY(g.box_ids);
   IF n<>g.selling_factor OR (n_delivered<>n AND n_allocated<>n)
   THEN RAISE EXCEPTION 'SERIAL_PACK_RETURN_GROUP_CUSTODY_MISMATCH' USING ERRCODE='23514'; END IF;
   IF n_delivered=n THEN
     IF NOT g.container_id=ANY(ids) THEN RAISE EXCEPTION 'SERIAL_PACK_RETURN_DELIVERED_GROUP_REQUIRED' USING ERRCODE='23514'; END IF;
     INSERT INTO public.electronics_serial_pack_return_inspections(shop_id,return_id,invoice_line_id,container_id,actor_user_id)
       VALUES(p_shop,p_return,p_line,g.container_id,p_actor);
     delivered:=delivered+n;
   ELSE
     IF g.container_id=ANY(ids) THEN RAISE EXCEPTION 'SERIAL_PACK_RETURN_UNDELIVERED_GROUP' USING ERRCODE='23514'; END IF;
     allocated:=allocated+n;
   END IF;
   v_seen:=v_seen||g.unit_ids;
 END LOOP;
 IF delivered<>p_restore OR allocated<>p_release OR cardinality(v_seen)<>l.base_stock_units
   OR cardinality(ids)<>(SELECT count(*) FROM public.electronics_serial_pack_return_inspections WHERE shop_id=p_shop AND return_id=p_return AND invoice_line_id=p_line)
 THEN RAISE EXCEPTION 'SERIAL_PACK_RETURN_EXACT_GROUPS_REQUIRED' USING ERRCODE='23514'; END IF;
END $pin$;
CREATE OR REPLACE FUNCTION public.g16_release_original_paid_unhanded_return(
 p_shop uuid,p_invoice uuid,p_return uuid,p_actor uuid,p_session text,p_epoch bigint,p_shift uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE i record; r record; l record; p record; s record; c record; v_branch uuid; v_refund record;
 v_physical bigint; v_reserved bigint; v_transit bigint; v_claimed bigint; v_qty bigint; v_result jsonb;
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
  IF EXISTS(SELECT 1 FROM public.electronics_product_profiles WHERE shop_id=p_shop AND product_id=p.id AND serial_tracking_enabled)
  OR EXISTS(SELECT 1 FROM public.electronics_serial_units WHERE shop_id=p_shop AND product_id=p.id) THEN
   PERFORM public.g16_pin_inspected_sealed_return(p_shop,p_invoice,p_return,l.id,p_actor,l.source_location_id,'[]'::jsonb,0,v_qty);
  END IF;
  IF EXISTS(SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=p_shop AND product_id=p.id)
  OR EXISTS(SELECT 1 FROM public.product_pack_allocations WHERE shop_id=p_shop AND product_id=p.id)
  THEN RAISE EXCEPTION 'G16_PAID_RETURN_SPECIAL_CUSTODY_REQUIRED' USING ERRCODE='23514'; END IF;
  SELECT branch_id INTO v_branch FROM public.inventory_locations WHERE shop_id=p_shop AND id=l.source_location_id AND active AND kind='SALEABLE' FOR SHARE;
  IF NOT FOUND OR v_branch IS DISTINCT FROM i.issue_branch_id THEN RAISE EXCEPTION 'G16_PAID_RETURN_LOCATION_INVALID' USING ERRCODE='23514'; END IF;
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
 END LOOP;
 UPDATE public.invoices SET status='REFUNDED',delivery_stage='CANCELLED',updated_at=now() WHERE shop_id=p_shop AND id=p_invoice AND status='POSTED';
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_PAID_RETURN_ORDER_RACE' USING ERRCODE='23514'; END IF;
 SELECT jsonb_agg(jsonb_build_object('productId',product_id,'pieces',pieces) ORDER BY product_id) INTO v_result
 FROM (SELECT x.product_id,sum(t.released_pieces)::bigint pieces FROM public.invoice_order_return_lines t JOIN public.invoice_lines x ON x.shop_id=t.shop_id AND x.id=t.invoice_line_id
 WHERE t.shop_id=p_shop AND t.return_id=p_return GROUP BY x.product_id) grouped;
 RETURN jsonb_build_object('releasedByProduct',v_result,'refundBranchId',v_refund.refund_branch_id);
END $f$;
