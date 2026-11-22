-- QA-only forward successor to combined 86, preserve original cross-branch writer.
ALTER TABLE public.invoice_order_partial_return_lines ADD COLUMN damaged_unit_ids uuid[],
 ADD CONSTRAINT partial_return_mixed_exact CHECK(damaged_unit_ids IS NULL OR
  (restockable AND inspected AND restocked_pieces>0 AND cardinality(damaged_unit_ids) BETWEEN 1 AND 499));

CREATE OR REPLACE FUNCTION public.g16_apply_original_partial_return(
 p_shop uuid,p_invoice uuid,p_return uuid,p_actor uuid,p_session text,p_epoch bigint,p_shift uuid,p_items jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE i record; r record; l record; p record; s record; c record; f record; x jsonb;
 old_credit numeric; old_refund numeric; gross numeric; allocated numeric:=0; line_net numeric; line_credit numeric;
 prior_qty numeric; prior_unhanded numeric; prior_received numeric; prior_credit numeric;
 qty numeric; unhanded numeric; received numeric; factor numeric; rel bigint; restore bigint;
 total_credit numeric:=0; remaining numeric:=0; physical bigint; reserved bigint; transit bigint; claimed bigint;
 release_id uuid; move_id uuid; effects jsonb:='[]'; branch uuid; v_serial boolean; v_cross boolean; v_damaged_ids uuid[]; v_damaged_keys text[]; v_group_keys text[]; v_selected_roots uuid[];
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_PRINCIPAL_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,'OWNER',true);
 PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' AND epoch=p_epoch FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_EPOCH_CHANGED' USING ERRCODE='42501'; END IF;
 SELECT * INTO i FROM public.invoices WHERE shop_id=p_shop AND id=p_invoice FOR UPDATE;
 IF NOT FOUND OR NOT i.tracked_order OR i.status<>'POSTED' OR i.issue_branch_id IS NULL OR i.total_minor<=0
 THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_INVOICE_INVALID' USING ERRCODE='23514'; END IF;
 v_cross:=EXISTS(SELECT 1 FROM public.invoice_lines li JOIN public.inventory_locations loc ON loc.shop_id=li.shop_id AND loc.id=li.source_location_id
   WHERE li.shop_id=p_shop AND li.invoice_id=p_invoice AND loc.branch_id IS DISTINCT FROM i.issue_branch_id);
 IF v_cross THEN
   IF i.handover_method NOT IN('PICKUP_LATER','SHIP_LATER')
    OR EXISTS(SELECT 1 FROM public.invoice_lines li LEFT JOIN public.catalog_products prd ON prd.shop_id=li.shop_id AND prd.id=li.product_id
      LEFT JOIN public.inventory_locations loc ON loc.shop_id=li.shop_id AND loc.id=li.source_location_id
      WHERE li.shop_id=p_shop AND li.invoice_id=p_invoice AND
       (li.requires_delivery IS DISTINCT FROM true OR li.product_id IS NULL OR li.unit_code<>'PCS' OR COALESCE(li.selling_factor,1)<>1
        OR li.bundle_base_factor IS NOT NULL OR li.scale_base_units IS NOT NULL
        OR loc.branch_id IS NULL OR loc.kind<>'SALEABLE' OR loc.active IS DISTINCT FROM true
        OR prd.active IS DISTINCT FROM true OR prd.track_stock IS DISTINCT FROM true OR prd.unit_code<>'PCS'
        OR EXISTS(SELECT 1 FROM public.electronics_product_profiles e WHERE e.shop_id=li.shop_id AND e.product_id=li.product_id AND e.serial_tracking_enabled)
        OR EXISTS(SELECT 1 FROM public.electronics_serial_units e WHERE e.shop_id=li.shop_id AND e.product_id=li.product_id)
        OR EXISTS(SELECT 1 FROM public.pharmacy_product_controls e WHERE e.shop_id=li.shop_id AND e.product_id=li.product_id)
        OR EXISTS(SELECT 1 FROM public.product_pack_allocations e WHERE e.shop_id=li.shop_id AND e.product_id=li.product_id)
        OR EXISTS(SELECT 1 FROM public.catalog_product_variants e WHERE e.shop_id=li.shop_id AND e.product_id=li.product_id)
        OR EXISTS(SELECT 1 FROM public.product_bundle_components e WHERE e.shop_id=li.shop_id AND e.product_id=li.product_id)
        OR EXISTS(SELECT 1 FROM public.product_selling_units e WHERE e.shop_id=li.shop_id AND e.product_id=li.product_id AND e.base_units_per_unit<>1)))
   THEN RAISE EXCEPTION 'G16_CROSS_BRANCH_ORDINARY_OWNER_REQUIRED' USING ERRCODE='42501'; END IF;
   PERFORM public.g16_lock_active_branch(p_shop,i.issue_branch_id,p_actor,'OWNER');
 END IF;
 SELECT *,xmin::text AS xid INTO r FROM public.invoice_order_partial_returns WHERE shop_id=p_shop AND invoice_id=p_invoice AND id=p_return;
 IF NOT FOUND OR r.xid<>pg_current_xact_id()::text OR r.actor_user_id<>p_actor OR
 EXISTS(SELECT 1 FROM public.invoice_order_partial_return_lines WHERE shop_id=p_shop AND partial_return_id=p_return)
 OR jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 50
 OR (SELECT count(DISTINCT e->>'invoiceLineId') FROM jsonb_array_elements(p_items) e)<>jsonb_array_length(p_items)
 THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_EVENT_INVALID' USING ERRCODE='23514'; END IF;
 IF v_cross AND (SELECT count(DISTINCT e->>'returnLocationId') FROM jsonb_array_elements(p_items) e
      WHERE (e->>'receivedQuantity')::numeric>0)>1
 THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_ONE_RECEIVING_LOCATION_REQUIRED' USING ERRCODE='23514'; END IF;
 SELECT COALESCE(sum(credit_minor),0),COALESCE(sum(refund_minor),0) INTO old_credit,old_refund
 FROM public.invoice_order_partial_returns WHERE shop_id=p_shop AND invoice_id=p_invoice AND id<>p_return;
 IF EXISTS(SELECT 1 FROM public.invoice_order_returns WHERE shop_id=p_shop AND invoice_id=p_invoice)
 OR EXISTS(SELECT 1 FROM public.refund_records WHERE shop_id=p_shop AND invoice_id=p_invoice AND partial_return_id IS NULL)
 OR EXISTS(SELECT 1 FROM public.invoice_payments WHERE shop_id=p_shop AND invoice_id=p_invoice AND collected_branch_id IS NULL)
 OR (SELECT COALESCE(sum(amount_minor),0) FROM public.invoice_payments WHERE shop_id=p_shop AND invoice_id=p_invoice)<>i.paid_minor
 OR (SELECT COALESCE(sum(amount_minor),0) FROM public.refund_records WHERE shop_id=p_shop AND invoice_id=p_invoice AND partial_return_id<>p_return)<>old_refund
 OR (SELECT COALESCE(sum(credit_minor),0) FROM public.invoice_order_partial_return_lines WHERE shop_id=p_shop AND invoice_id=p_invoice)<>old_credit
 OR i.total_minor-old_credit-r.credit_minor< i.paid_minor-old_refund-r.refund_minor
 OR i.paid_minor-old_refund-r.refund_minor<0 OR old_credit+r.credit_minor>i.total_minor
 THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_MONEY_HISTORY_INVALID' USING ERRCODE='23514'; END IF;
 IF r.refund_minor>0 THEN
  SELECT *,xmin::text AS xid INTO f FROM public.refund_records WHERE shop_id=p_shop AND invoice_id=p_invoice AND partial_return_id=p_return;
  IF NOT FOUND OR f.xid<>pg_current_xact_id()::text OR f.actor_user_id<>p_actor OR f.original_cashier_user_id<>i.cashier_user_id
   OR f.amount_minor<>r.refund_minor OR f.refund_branch_id IS NULL OR f.method NOT IN('CASH','MANUAL_BANK','MANUAL_MOBILE')
  THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_REFUND_INVALID' USING ERRCODE='23514'; END IF;
  PERFORM public.g16_lock_active_branch(p_shop,f.refund_branch_id,p_actor,'OWNER');
  IF (f.method='CASH' AND (p_shift IS NULL OR NOT EXISTS(SELECT 1 FROM public.cash_shifts WHERE shop_id=p_shop AND id=p_shift AND branch_id=f.refund_branch_id AND status='OPEN')))
   OR (f.method<>'CASH' AND p_shift IS NOT NULL) THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_SHIFT_INVALID' USING ERRCODE='23514'; END IF;
 ELSIF p_shift IS NOT NULL OR EXISTS(SELECT 1 FROM public.refund_records WHERE shop_id=p_shop AND partial_return_id=p_return)
 THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_REFUND_INVALID' USING ERRCODE='23514'; END IF;
 SELECT COALESCE(sum(total_minor),0) INTO gross FROM public.invoice_lines WHERE shop_id=p_shop AND invoice_id=p_invoice;
 IF gross<=0 OR gross-i.discount_minor<>i.total_minor THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_TOTAL_INVALID' USING ERRCODE='23514'; END IF;
 -- Order and lock all products consistently before any physical mutation.
 PERFORM 1 FROM public.catalog_products WHERE shop_id=p_shop AND id IN (SELECT product_id FROM public.invoice_lines WHERE shop_id=p_shop AND invoice_id=p_invoice) ORDER BY id FOR UPDATE;
 FOR l IN SELECT *,row_number() OVER(ORDER BY line_no,id) AS rn,count(*) OVER() AS n FROM public.invoice_lines WHERE shop_id=p_shop AND invoice_id=p_invoice ORDER BY line_no,id LOOP
  IF NOT l.requires_delivery OR l.unit_code<>'PCS' OR l.product_id IS NULL OR l.source_location_id IS NULL OR l.bundle_base_factor IS NOT NULL OR l.scale_base_units IS NOT NULL
   OR (l.selling_unit_id IS NULL)<>(l.selling_factor IS NULL) OR (l.selling_unit_id IS NULL)<>(l.base_stock_units IS NULL)
   OR l.quantity<=0 THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_LINE_INVALID' USING ERRCODE='23514'; END IF;
  factor:=COALESCE(l.selling_factor,1);
  IF l.quantity*factor<>trunc(l.quantity*factor) OR l.quantity*factor NOT BETWEEN 1 AND 1000000000
   OR (l.selling_unit_id IS NOT NULL AND l.base_stock_units<>l.quantity*factor)
   THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_FACTOR_INVALID' USING ERRCODE='23514'; END IF;
  line_net:=CASE WHEN l.rn=l.n THEN i.total_minor-allocated ELSE floor(l.total_minor::numeric*i.total_minor/gross) END;
  allocated:=allocated+line_net;
  SELECT COALESCE(sum(quantity),0),COALESCE(sum(unhanded_quantity),0),COALESCE(sum(received_quantity),0),COALESCE(sum(credit_minor),0)
  INTO prior_qty,prior_unhanded,prior_received,prior_credit FROM public.invoice_order_partial_return_lines
  WHERE shop_id=p_shop AND invoice_id=p_invoice AND invoice_line_id=l.id;
  IF prior_credit<>floor(line_net*prior_qty/l.quantity) OR prior_qty<>prior_unhanded+prior_received
   OR prior_received>l.delivered_quantity OR prior_unhanded+l.delivered_quantity>l.quantity
   OR l.reserved_pieces<>(l.quantity-l.delivered_quantity-prior_unhanded)*factor
  THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_PRIOR_LINE_INVALID' USING ERRCODE='23514'; END IF;
  SELECT e INTO x FROM jsonb_array_elements(p_items) e WHERE e->>'invoiceLineId'=l.id::text;
  IF NOT FOUND THEN remaining:=remaining+l.quantity-prior_qty; CONTINUE; END IF;
  qty:=(x->>'quantity')::numeric; unhanded:=(x->>'unhandedQuantity')::numeric;received:=(x->>'receivedQuantity')::numeric;
  IF qty IS NULL OR unhanded IS NULL OR received IS NULL OR qty<=0 OR unhanded<0 OR received<0 OR qty<>unhanded+received
   OR prior_qty+qty>l.quantity OR prior_received+received>l.delivered_quantity OR prior_unhanded+unhanded+l.delivered_quantity>l.quantity
   OR unhanded*factor<>trunc(unhanded*factor) OR received*factor<>trunc(received*factor)
   OR (received>0 AND (x->>'returnLocationId' IS DISTINCT FROM l.source_location_id::text OR x->'inspected' IS DISTINCT FROM 'true'::jsonb OR jsonb_typeof(x->'restockable') IS DISTINCT FROM 'boolean'))
   OR (received=0 AND x->'restockable' IS DISTINCT FROM 'false'::jsonb)
   OR x->>'originalSaleMovementId' IS NOT NULL
  THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_RECEIPT_INVALID' USING ERRCODE='23514'; END IF;
  line_credit:=floor(line_net*(prior_qty+qty)/l.quantity)-prior_credit;
  IF line_credit IS DISTINCT FROM (x->>'creditMinor')::numeric THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_CREDIT_INVALID' USING ERRCODE='23514'; END IF;
  SELECT * INTO p FROM public.catalog_products WHERE shop_id=p_shop AND id=l.product_id;
  IF NOT FOUND OR NOT p.active OR NOT p.track_stock OR p.unit_code<>'PCS'
    OR (NOT EXISTS(SELECT 1 FROM public.electronics_product_profiles WHERE shop_id=p_shop AND product_id=p.id AND serial_tracking_enabled)
        AND EXISTS(SELECT 1 FROM public.electronics_serial_units WHERE shop_id=p_shop AND product_id=p.id))
    OR EXISTS(SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=p_shop AND product_id=p.id)
    OR EXISTS(SELECT 1 FROM public.product_pack_allocations WHERE shop_id=p_shop AND product_id=p.id)
  THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_SPECIAL_CUSTODY_REQUIRED' USING ERRCODE='23514'; END IF;
  v_serial:=EXISTS(SELECT 1 FROM public.electronics_product_profiles WHERE shop_id=p_shop AND product_id=p.id AND serial_tracking_enabled);
   IF v_serial THEN
    IF received>0 AND x->'restockable'='false'::jsonb AND factor<>1 AND NOT EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups g WHERE g.shop_id=p_shop AND g.invoice_line_id=l.id) THEN RAISE EXCEPTION 'SERIAL_PARTIAL_RETURN_DAMAGED_PACK_NOT_CERTIFIED' USING ERRCODE='23514'; END IF;
    PERFORM public.g16_serial_assert_custody_conservation(p_shop,p.id);
   ELSIF (received>0 AND x->'restockable' IS DISTINCT FROM 'true'::jsonb) OR x ?| ARRAY['serialNumbers','releaseSerialNumbers','physicalPackIds','releasePhysicalPackIds','intactSealsInspected','damagedPackSerialNumbers'] THEN
    RAISE EXCEPTION 'SERIAL_PARTIAL_RETURN_UNTRACKED_EVIDENCE' USING ERRCODE='23514';
   END IF;
   SELECT branch_id INTO branch FROM public.inventory_locations WHERE shop_id=p_shop AND id=l.source_location_id AND active AND kind='SALEABLE' FOR SHARE;
  IF NOT FOUND OR branch IS NULL OR (NOT v_cross AND branch IS DISTINCT FROM i.issue_branch_id) THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_LOCATION_INVALID' USING ERRCODE='23514'; END IF;
  PERFORM public.g16_lock_active_branch(p_shop,branch,p_actor,'OWNER');
  IF (SELECT COALESCE(sum(quantity),0) FROM public.invoice_handover_lines WHERE shop_id=p_shop AND invoice_id=p_invoice AND invoice_line_id=l.id)<>l.delivered_quantity
   OR (SELECT COALESCE(sum(-delta_pieces),0) FROM public.stock_movements WHERE shop_id=p_shop AND invoice_line_id=l.id AND kind='SALE')<>l.delivered_quantity*factor
   OR EXISTS(SELECT 1 FROM public.invoice_handover_lines hl LEFT JOIN public.invoice_handovers h ON h.shop_id=hl.shop_id AND h.id=hl.handover_id
     LEFT JOIN public.stock_movements m ON m.shop_id=hl.shop_id AND m.handover_line_id=hl.id AND m.invoice_line_id=l.id AND m.kind='SALE'
     LEFT JOIN public.location_stock_events e ON e.shop_id=hl.shop_id AND e.source_kind='HANDOVER' AND e.source_id=hl.id AND e.product_id=l.product_id AND e.location_id=l.source_location_id
     WHERE hl.shop_id=p_shop AND hl.invoice_id=p_invoice AND hl.invoice_line_id=l.id AND
     (h.id IS NULL OR h.handover_branch_id IS DISTINCT FROM branch OR m.id IS NULL OR m.product_id IS DISTINCT FROM l.product_id
      OR m.location_id IS DISTINCT FROM l.source_location_id OR m.delta_pieces IS DISTINCT FROM -hl.quantity*factor OR e.id IS NULL
      OR e.delta_physical_base IS DISTINCT FROM m.delta_pieces OR e.delta_reserved_base IS DISTINCT FROM m.delta_pieces OR e.actor_user_id IS DISTINCT FROM h.actor_user_id))
   OR NOT EXISTS(SELECT 1 FROM public.location_stock_events WHERE shop_id=p_shop AND source_kind='RESERVE' AND source_id=l.id AND location_id=l.source_location_id AND product_id=l.product_id AND delta_reserved_base=l.quantity*factor)
  THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_SALE_HISTORY_INVALID' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM public.invoice_order_partial_return_lines a WHERE a.shop_id=p_shop AND a.invoice_line_id=l.id AND
      ((a.released_pieces>0 AND NOT EXISTS(SELECT 1 FROM public.location_stock_events e WHERE e.shop_id=p_shop AND e.source_kind='RELEASE' AND e.source_id=md5(a.partial_return_id::text||':'||l.id::text)::uuid AND e.location_id=l.source_location_id AND e.product_id=l.product_id AND e.delta_reserved_base=-a.released_pieces))
       OR (a.restocked_pieces>0 AND NOT EXISTS(SELECT 1 FROM public.stock_movements m JOIN public.location_stock_events e ON e.shop_id=m.shop_id AND e.source_kind='RETURN' AND e.source_id=m.id WHERE m.shop_id=p_shop AND m.order_partial_return_id=a.partial_return_id AND m.invoice_line_id=l.id AND m.kind='RETURN' AND m.location_id=l.source_location_id AND m.delta_pieces=a.restocked_pieces AND e.delta_physical_base=m.delta_pieces))))
  THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_PRIOR_CUSTODY_INVALID' USING ERRCODE='23514'; END IF;
  rel:=unhanded*factor;restore:=CASE WHEN x->'restockable'='true'::jsonb THEN received*factor ELSE 0 END;
   v_damaged_ids:=NULL;
   IF x->'restockable'='true'::jsonb AND x ? 'damagedPackSerialNumbers' THEN
    IF NOT v_serial OR v_cross OR received<2 OR l.selling_unit_code NOT IN('BOX','CARTON') OR factor<=1
      OR x->'intactSealsInspected' IS DISTINCT FROM 'true'::jsonb
      OR jsonb_typeof(x->'damagedPackSerialNumbers') IS DISTINCT FROM 'array'
      OR jsonb_typeof(x->'physicalPackIds') IS DISTINCT FROM 'array'
    THEN RAISE EXCEPTION 'SERIAL_PARTIAL_MIXED_PACK_REQUIRED' USING ERRCODE='23514'; END IF;
    SELECT coalesce(array_agg(upper(btrim(k)) ORDER BY upper(btrim(k))),'{}') INTO v_damaged_keys FROM jsonb_array_elements_text(x->'damagedPackSerialNumbers') k;
    SELECT coalesce(array_agg(k::uuid),'{}') INTO v_selected_roots FROM jsonb_array_elements_text(x->'physicalPackIds') k;
    IF cardinality(v_selected_roots)<>received OR cardinality(v_selected_roots)<>(SELECT count(DISTINCT k) FROM unnest(v_selected_roots) k)
      OR cardinality(v_damaged_keys) NOT BETWEEN 1 AND received*factor-1 OR cardinality(v_damaged_keys)<>(SELECT count(DISTINCT k) FROM unnest(v_damaged_keys) k)
    THEN RAISE EXCEPTION 'SERIAL_PARTIAL_MIXED_PARTITION_INVALID' USING ERRCODE='23514'; END IF;
    SELECT coalesce(array_agg(k ORDER BY k),'{}') INTO v_group_keys FROM public.electronics_serial_pack_invoice_groups g CROSS JOIN LATERAL unnest(g.serial_keys) k
    WHERE g.shop_id=p_shop AND g.invoice_line_id=l.id AND g.container_id=ANY(v_selected_roots) AND g.serial_keys<@v_damaged_keys;
    SELECT coalesce(array_agg(k ORDER BY k),'{}') INTO v_damaged_ids FROM public.electronics_serial_pack_invoice_groups g CROSS JOIN LATERAL unnest(g.unit_ids) k
    WHERE g.shop_id=p_shop AND g.invoice_line_id=l.id AND g.container_id=ANY(v_selected_roots) AND g.serial_keys<@v_damaged_keys;
    IF v_group_keys IS DISTINCT FROM v_damaged_keys OR cardinality(v_damaged_ids)<>cardinality(v_damaged_keys) OR cardinality(v_damaged_ids)<>(SELECT count(DISTINCT k) FROM unnest(v_damaged_ids) k)
    THEN RAISE EXCEPTION 'SERIAL_PARTIAL_MIXED_PARTITION_INVALID' USING ERRCODE='23514'; END IF;
    restore:=restore-cardinality(v_damaged_ids);
   END IF;
  SELECT * INTO s FROM public.location_stock WHERE shop_id=p_shop AND product_id=p.id AND location_id=l.source_location_id FOR UPDATE;
  IF NOT FOUND OR s.reserved_base<rel OR p.stock_on_hand+restore>1000000000 OR p.reserved_pieces<rel THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_STOCK_INVALID' USING ERRCODE='23514'; END IF;
  SELECT * INTO c FROM public.line_location_reservations WHERE shop_id=p_shop AND invoice_line_id=l.id FOR UPDATE;
  IF (l.reserved_pieces=0 AND FOUND) OR (l.reserved_pieces>0 AND (NOT FOUND OR c.invoice_id<>p_invoice OR c.product_id<>p.id OR c.source_location_id<>l.source_location_id OR c.reserved_base<>l.reserved_pieces))
  THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_CLAIM_INVALID' USING ERRCODE='23514'; END IF;
  SELECT COALESCE(sum(physical_base),0),COALESCE(sum(reserved_base),0) INTO physical,reserved FROM public.location_stock WHERE shop_id=p_shop AND product_id=p.id;
  SELECT COALESCE(sum(dispatched_base-accepted_base-quarantined_base-lost_base-return_received_base),0) INTO transit FROM public.branch_transfer_lines WHERE shop_id=p_shop AND product_id=p.id;
  SELECT COALESCE(sum(reserved_base),0) INTO claimed FROM public.line_location_reservations WHERE shop_id=p_shop AND product_id=p.id;
  IF transit<0 OR physical+transit<>p.stock_on_hand OR reserved<>p.reserved_pieces OR claimed<>p.reserved_pieces
  THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_CONSERVATION_INVALID' USING ERRCODE='23514'; END IF;
  INSERT INTO public.invoice_order_partial_return_lines(shop_id,partial_return_id,invoice_id,invoice_line_id,quantity,unhanded_quantity,received_quantity,released_pieces,restocked_pieces,credit_minor,inspected,restockable,damaged_unit_ids)
  VALUES(p_shop,p_return,p_invoice,l.id,qty,unhanded,received,rel,restore,line_credit,received>0,restore>0,v_damaged_ids);
  UPDATE public.location_stock SET reserved_base=reserved_base-rel,physical_base=physical_base+restore,revision=revision+1 WHERE shop_id=p_shop AND product_id=p.id AND location_id=l.source_location_id;
  UPDATE public.catalog_products SET reserved_pieces=reserved_pieces-rel,stock_on_hand=stock_on_hand+restore,updated_at=now() WHERE shop_id=p_shop AND id=p.id;
  IF rel>0 THEN
   UPDATE public.invoice_lines SET reserved_pieces=reserved_pieces-rel WHERE shop_id=p_shop AND id=l.id;
   IF c.reserved_base=rel THEN DELETE FROM public.line_location_reservations WHERE shop_id=p_shop AND invoice_line_id=l.id;
   ELSE UPDATE public.line_location_reservations SET reserved_base=reserved_base-rel WHERE shop_id=p_shop AND invoice_line_id=l.id; END IF;
   release_id:=md5(p_return::text||':'||l.id::text)::uuid;
   INSERT INTO public.location_stock_events(shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id)
   VALUES(p_shop,l.source_location_id,p.id,'RELEASE',release_id,s.physical_base,0,s.physical_base,s.reserved_base,-rel,s.reserved_base-rel,p_actor);
  END IF;
  IF restore>0 THEN
   INSERT INTO public.stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason,invoice_line_id,order_partial_return_id,location_id)
   VALUES(p_shop,p.id,p_actor,'RETURN',restore,p.stock_on_hand,p.stock_on_hand+restore,'Original inspected partial return',l.id,p_return,l.source_location_id) RETURNING id INTO move_id;
   INSERT INTO public.location_stock_events(shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id)
   VALUES(p_shop,l.source_location_id,p.id,'RETURN',move_id,s.physical_base,restore,s.physical_base+restore,s.reserved_base-rel,0,s.reserved_base-rel,p_actor);
  END IF;
  IF v_serial THEN
    PERFORM public.g16_apply_exact_serial_partial_return(p_shop,p_invoice,p_return,l.id,p_actor,x);
   END IF;
   effects:=effects||jsonb_build_array(jsonb_build_object('invoiceLineId',l.id,'releasedPieces',rel,'restockedPieces',restore,'returnedQuantity',x->>'quantity','receivedQuantity',x->>'receivedQuantity','creditMinor',line_credit::text));
  total_credit:=total_credit+line_credit;remaining:=remaining+l.quantity-prior_qty-qty;
 END LOOP;
 IF total_credit<>r.credit_minor OR allocated<>i.total_minor OR jsonb_array_length(effects)<>jsonb_array_length(p_items)
 OR (remaining=0 AND (old_credit+r.credit_minor<>i.total_minor OR old_refund+r.refund_minor<>i.paid_minor))
 THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_RECONCILIATION_INVALID' USING ERRCODE='23514'; END IF;
 RETURN jsonb_build_object('effects',effects,'allReturned',remaining=0);
END $$;

CREATE OR REPLACE FUNCTION public.g16_apply_exact_serial_partial_return(p_shop uuid,p_invoice uuid,p_return uuid,p_line uuid,p_actor uuid,p_item jsonb)
 RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog,public AS $partial$
DECLARE l record; t record; r record; v_unit record; g record; recv uuid[]:='{}'; rel uuid[]:='{}';
 recv_keys text[]:='{}'; rel_keys text[]:='{}'; selected uuid[]:='{}'; nrec bigint:=0; nrel bigint:=0;
 v_packed boolean; expected_state text; v_action text; selected_ids uuid[]; selected_keys text[];
BEGIN
 IF session_user<>'ozzyl_app' OR current_user<>'ozzyl_g16_bill_poster' OR p_shop IS DISTINCT FROM NULLIF(current_setting('app.shop_id',true),'')::uuid
 THEN RAISE EXCEPTION 'SERIAL_PARTIAL_RETURN_PRINCIPAL_DENIED' USING ERRCODE='42501'; END IF;
 SELECT * INTO l FROM public.invoice_lines WHERE shop_id=p_shop AND invoice_id=p_invoice AND id=p_line;
 SELECT * INTO t FROM public.invoice_order_partial_return_lines WHERE shop_id=p_shop AND invoice_id=p_invoice AND partial_return_id=p_return AND invoice_line_id=p_line AND xmin::text=pg_current_xact_id()::text;
 IF NOT FOUND THEN RAISE EXCEPTION 'SERIAL_PARTIAL_RETURN_LINE_REQUIRED' USING ERRCODE='23514'; END IF;
 SELECT * INTO r FROM public.invoice_order_partial_returns WHERE shop_id=p_shop AND invoice_id=p_invoice AND id=p_return AND actor_user_id=p_actor AND xmin::text=pg_current_xact_id()::text;
 IF NOT FOUND OR l.product_id IS NULL OR l.source_location_id IS NULL OR (t.received_quantity*COALESCE(l.selling_factor,1)+t.released_pieces) NOT BETWEEN 1 AND 500
 OR t.received_quantity<>trunc(t.received_quantity) OR t.unhanded_quantity<>trunc(t.unhanded_quantity)
 THEN RAISE EXCEPTION 'SERIAL_PARTIAL_RETURN_LINE_INVALID' USING ERRCODE='23514'; END IF;
 v_packed:=EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups WHERE shop_id=p_shop AND invoice_line_id=p_line);
 IF v_packed THEN
  IF t.received_quantity>0 AND NOT t.restockable THEN
 IF p_item ? 'intactSealsInspected' OR jsonb_typeof(p_item->'damagedPackSerialNumbers') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'SERIAL_DAMAGED_PACK_EXACT_WITNESS_REQUIRED' USING ERRCODE='23514'; END IF;
 SELECT COALESCE(array_agg(upper(btrim(x))),'{}') INTO recv_keys FROM jsonb_array_elements_text(p_item->'damagedPackSerialNumbers') x;
 IF cardinality(recv_keys)<>t.received_quantity*l.selling_factor OR cardinality(recv_keys)<>(SELECT count(DISTINCT x) FROM unnest(recv_keys) x) THEN RAISE EXCEPTION 'SERIAL_DAMAGED_PACK_EXACT_WITNESS_REQUIRED' USING ERRCODE='23514'; END IF;
 ELSIF p_item ? 'damagedPackSerialNumbers' AND t.damaged_unit_ids IS NULL THEN RAISE EXCEPTION 'SERIAL_DAMAGED_PACK_CONDITION_INVALID' USING ERRCODE='23514'; END IF;
  IF p_item ?| ARRAY['serialNumbers','releaseSerialNumbers'] OR l.selling_unit_code NOT IN('BOX','CARTON')
  OR (t.restocked_pieces>0 AND p_item->'intactSealsInspected' IS DISTINCT FROM 'true'::jsonb)
  THEN RAISE EXCEPTION 'SERIAL_PARTIAL_RETURN_INTACT_PACK_REQUIRED' USING ERRCODE='23514'; END IF;
  SELECT COALESCE(array_agg(x::uuid),'{}') INTO recv FROM jsonb_array_elements_text(COALESCE(p_item->'physicalPackIds','[]')) x;
  SELECT COALESCE(array_agg(x::uuid),'{}') INTO rel FROM jsonb_array_elements_text(COALESCE(p_item->'releasePhysicalPackIds','[]')) x;
  IF cardinality(recv)<>t.received_quantity OR cardinality(rel)<>t.unhanded_quantity OR recv&&rel
   OR cardinality(recv)<>(SELECT count(DISTINCT x) FROM unnest(recv) x)
   OR cardinality(rel)<>(SELECT count(DISTINCT x) FROM unnest(rel) x)
  THEN RAISE EXCEPTION 'SERIAL_PARTIAL_RETURN_EXACT_PACK_IDS_REQUIRED' USING ERRCODE='23514'; END IF;
  FOR g IN SELECT * FROM public.electronics_serial_pack_invoice_groups WHERE shop_id=p_shop AND invoice_line_id=p_line AND container_id=ANY(recv||rel) ORDER BY container_id LOOP
   IF g.product_id<>l.product_id OR g.location_id<>l.source_location_id OR g.kind<>l.selling_unit_code
    OR g.selling_factor<>l.selling_factor OR g.source_kind<>'RESERVE' OR g.unit_ids&&selected
    OR NOT EXISTS(SELECT 1 FROM public.electronics_serial_pack_containers c WHERE c.shop_id=p_shop AND c.id=g.container_id AND c.state='SEALED' AND c.parent_carton_id IS NULL)
   THEN RAISE EXCEPTION 'SERIAL_PARTIAL_RETURN_ORIGINAL_PACK_MISMATCH' USING ERRCODE='23514'; END IF;
   expected_state:=CASE WHEN g.container_id=ANY(recv) THEN 'DELIVERED' ELSE 'ALLOCATED' END;
   v_action:=CASE WHEN expected_state='DELIVERED' THEN 'RECEIVED' ELSE 'RELEASED' END;
   PERFORM 1 FROM public.electronics_serial_units WHERE shop_id=p_shop AND id=ANY(g.unit_ids) ORDER BY id FOR UPDATE;
   IF (SELECT count(*) FROM public.electronics_serial_units u JOIN public.electronics_serial_pack_memberships m
    ON m.shop_id=u.shop_id AND m.unit_id=u.id AND m.product_id=u.product_id AND m.receipt_line_id=u.receipt_line_id
    WHERE u.shop_id=p_shop AND u.id=ANY(g.unit_ids) AND u.invoice_line_id=p_line AND u.product_id=l.product_id AND u.state=expected_state
    AND u.custody_phase IN ('ORIGIN','AT_LOCATION') AND coalesce(u.custody_location_id,m.location_id)=l.source_location_id AND m.location_id=l.source_location_id AND m.box_id=ANY(g.box_ids))<>g.selling_factor
   THEN RAISE EXCEPTION 'SERIAL_PARTIAL_RETURN_GROUP_NOT_WHOLE' USING ERRCODE='23514'; END IF;
   INSERT INTO public.electronics_serial_partial_return_units(shop_id,partial_return_id,invoice_line_id,unit_id,container_id,handover_line_id,action,actor_user_id)
    SELECT p_shop,p_return,p_line,u.id,g.container_id,u.handover_line_id,v_action,p_actor FROM public.electronics_serial_units u WHERE u.shop_id=p_shop AND u.id=ANY(g.unit_ids);
   selected:=selected||g.unit_ids;
 IF t.damaged_unit_ids IS NOT NULL AND expected_state='DELIVERED' AND g.unit_ids&&t.damaged_unit_ids AND NOT g.unit_ids<@t.damaged_unit_ids THEN RAISE EXCEPTION 'SERIAL_PARTIAL_MIXED_PARTITION_INVALID' USING ERRCODE='23514'; END IF;
 IF NOT t.restockable AND expected_state='DELIVERED' AND NOT g.serial_keys <@ recv_keys THEN RAISE EXCEPTION 'SERIAL_DAMAGED_PACK_ORIGINAL_SERIALS_REQUIRED' USING ERRCODE='23514'; END IF;
  END LOOP;
 ELSE
  IF p_item ?| ARRAY['physicalPackIds','releasePhysicalPackIds','intactSealsInspected','damagedPackSerialNumbers'] OR COALESCE(l.selling_factor,1)<>1
  THEN RAISE EXCEPTION 'SERIAL_PARTIAL_RETURN_LOOSE_FACTOR_INVALID' USING ERRCODE='23514'; END IF;
  SELECT COALESCE(array_agg(upper(btrim(x))),'{}') INTO recv_keys FROM jsonb_array_elements_text(COALESCE(p_item->'serialNumbers','[]')) x;
  SELECT COALESCE(array_agg(upper(btrim(x))),'{}') INTO rel_keys FROM jsonb_array_elements_text(COALESCE(p_item->'releaseSerialNumbers','[]')) x;
  IF cardinality(recv_keys)<>t.received_quantity OR cardinality(rel_keys)<>t.released_pieces OR recv_keys&&rel_keys
   OR cardinality(recv_keys)<>(SELECT count(DISTINCT x) FROM unnest(recv_keys) x) OR cardinality(rel_keys)<>(SELECT count(DISTINCT x) FROM unnest(rel_keys) x)
  THEN RAISE EXCEPTION 'SERIAL_PARTIAL_RETURN_EXACT_SERIALS_REQUIRED' USING ERRCODE='23514'; END IF;
  FOR v_unit IN SELECT u.id,u.handover_line_id,u.serial_key,u.state FROM public.electronics_serial_units u
   JOIN public.electronics_serial_pack_memberships m ON m.shop_id=u.shop_id AND m.unit_id=u.id AND m.product_id=u.product_id AND m.receipt_line_id=u.receipt_line_id
   WHERE u.shop_id=p_shop AND u.invoice_line_id=p_line AND u.product_id=l.product_id AND m.box_id IS NULL
   AND u.custody_phase IN('ORIGIN','AT_LOCATION') AND COALESCE(u.custody_location_id,m.location_id)=l.source_location_id
   AND ((u.state='DELIVERED' AND u.serial_key=ANY(recv_keys)) OR (u.state='ALLOCATED' AND u.serial_key=ANY(rel_keys))) ORDER BY u.id FOR UPDATE OF u LOOP
   INSERT INTO public.electronics_serial_partial_return_units(shop_id,partial_return_id,invoice_line_id,unit_id,handover_line_id,action,actor_user_id)
   VALUES(p_shop,p_return,p_line,v_unit.id,v_unit.handover_line_id,CASE WHEN v_unit.state='DELIVERED' THEN 'RECEIVED' ELSE 'RELEASED' END,p_actor);
  END LOOP;
 END IF;
 SELECT count(*) FILTER(WHERE action='RECEIVED'),count(*) FILTER(WHERE action='RELEASED') INTO nrec,nrel FROM public.electronics_serial_partial_return_units
 WHERE shop_id=p_shop AND partial_return_id=p_return AND invoice_line_id=p_line;
 IF nrec<>t.received_quantity*COALESCE(l.selling_factor,1) OR nrel<>t.released_pieces THEN RAISE EXCEPTION 'SERIAL_PARTIAL_RETURN_QUANTITY_MISMATCH' USING ERRCODE='23514'; END IF;
 IF t.damaged_unit_ids IS NOT NULL AND (NOT v_packed OR t.restocked_pieces<>nrec-cardinality(t.damaged_unit_ids) OR cardinality(t.damaged_unit_ids)<>(SELECT count(*) FROM public.electronics_serial_partial_return_units q WHERE q.shop_id=p_shop AND q.partial_return_id=p_return AND q.invoice_line_id=p_line AND q.action='RECEIVED' AND q.unit_id=ANY(t.damaged_unit_ids))) THEN RAISE EXCEPTION 'SERIAL_PARTIAL_MIXED_PARTITION_INVALID' USING ERRCODE='23514'; END IF;
 FOR v_unit IN SELECT q.*,s.state FROM public.electronics_serial_partial_return_units q JOIN public.electronics_serial_units s ON s.shop_id=q.shop_id AND s.id=q.unit_id
 WHERE q.shop_id=p_shop AND q.partial_return_id=p_return AND q.invoice_line_id=p_line ORDER BY q.unit_id LOOP
  IF v_unit.action='RECEIVED' THEN
   IF NOT EXISTS(SELECT 1 FROM public.invoice_handover_lines h JOIN public.electronics_serial_events ev ON ev.shop_id=h.shop_id AND ev.invoice_line_id=h.invoice_line_id AND ev.handover_line_id=h.id
      WHERE h.shop_id=p_shop AND h.invoice_id=p_invoice AND h.invoice_line_id=p_line AND h.id=v_unit.handover_line_id AND ev.unit_id=v_unit.unit_id AND ev.event_type='DELIVERED')
   THEN RAISE EXCEPTION 'SERIAL_PARTIAL_RETURN_ORIGINAL_HANDOVER_REQUIRED' USING ERRCODE='23514'; END IF;
   UPDATE public.electronics_serial_units SET state=CASE WHEN t.restockable AND NOT (v_unit.unit_id=ANY(coalesce(t.damaged_unit_ids,'{}'))) THEN 'RETURN_QUARANTINE' ELSE 'RETURN_NONSTOCK' END WHERE shop_id=p_shop AND id=v_unit.unit_id AND invoice_line_id=p_line AND state='DELIVERED';
   IF NOT FOUND THEN RAISE EXCEPTION 'SERIAL_PARTIAL_RETURN_RACE' USING ERRCODE='23514'; END IF;
   INSERT INTO public.electronics_serial_events(shop_id,unit_id,event_type,invoice_line_id,handover_line_id,actor_user_id,note,order_partial_return_id)
   VALUES(p_shop,v_unit.unit_id,'RETURNED',p_line,v_unit.handover_line_id,p_actor,'Original inspected partial receipt',p_return);
   IF t.restockable AND NOT (v_unit.unit_id=ANY(coalesce(t.damaged_unit_ids,'{}'))) THEN
   UPDATE public.electronics_serial_units SET state='AVAILABLE',invoice_line_id=NULL,handover_line_id=NULL WHERE shop_id=p_shop AND id=v_unit.unit_id AND invoice_line_id=p_line AND state='RETURN_QUARANTINE';
   IF NOT FOUND THEN RAISE EXCEPTION 'SERIAL_PARTIAL_RETURN_RACE' USING ERRCODE='23514'; END IF;
   INSERT INTO public.electronics_serial_events(shop_id,unit_id,event_type,invoice_line_id,actor_user_id,note,order_partial_return_id)
   VALUES(p_shop,v_unit.unit_id,'RESTOCKED',p_line,p_actor,'Inspected saleable original partial return',p_return);
   END IF;
  ELSE
   UPDATE public.electronics_serial_units SET state='AVAILABLE',invoice_line_id=NULL,handover_line_id=NULL WHERE shop_id=p_shop AND id=v_unit.unit_id AND invoice_line_id=p_line AND state='ALLOCATED' AND handover_line_id IS NULL;
   IF NOT FOUND THEN RAISE EXCEPTION 'SERIAL_PARTIAL_RELEASE_RACE' USING ERRCODE='23514'; END IF;
   INSERT INTO public.electronics_serial_events(shop_id,unit_id,event_type,invoice_line_id,actor_user_id,note,order_partial_return_id)
   VALUES(p_shop,v_unit.unit_id,'RELEASED',p_line,p_actor,'Original partial reservation release',p_return);
  END IF;
 END LOOP;
 PERFORM public.g16_serial_assert_custody_conservation(p_shop,l.product_id);
END $partial$;

CREATE OR REPLACE FUNCTION public.g16_serial_unit_custody_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $guard$
DECLARE v_xid text:=pg_current_xact_id()::text;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.g16_shop_authority a
    WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE') THEN RETURN NEW; END IF;
  IF TG_OP='UPDATE' AND
     (OLD.state,OLD.invoice_line_id,OLD.handover_line_id) IS NOT DISTINCT FROM
     (NEW.state,NEW.invoice_line_id,NEW.handover_line_id) THEN RETURN NEW; END IF;
  IF TG_OP='UPDATE' AND OLD.state='AVAILABLE' AND NEW.state='TRANSFER_LOST'
    AND NEW.custody_phase='LOST' AND NEW.custody_event_id IS DISTINCT FROM OLD.custody_event_id
    AND current_user='ozzyl_g16_bill_poster' AND pg_has_role(session_user,'ozzyl_g16_executor','USAGE')
  THEN RETURN NEW; END IF;
  IF TG_OP='UPDATE' AND OLD.custody_phase NOT IN ('ORIGIN','AT_LOCATION') THEN
    RAISE EXCEPTION 'SERIAL_TRANSFER_STILL_IN_CUSTODY' USING ERRCODE='23514';
  END IF;
  IF TG_OP='UPDATE' AND OLD.state='AVAILABLE' AND NEW.state='STOCK_DISPOSED'
   AND OLD.custody_phase='AT_LOCATION' AND current_user='ozzyl_g16_bill_poster' AND pg_has_role(session_user,'ozzyl_g16_executor','USAGE')
   AND (NEW.invoice_line_id,NEW.handover_line_id,NEW.custody_phase,NEW.custody_location_id,NEW.custody_event_id) IS NOT DISTINCT FROM (OLD.invoice_line_id,OLD.handover_line_id,OLD.custody_phase,OLD.custody_location_id,OLD.custody_event_id)
   AND EXISTS(SELECT 1 FROM public.g16_pcs_quarantine_events q JOIN public.stock_movements s ON s.shop_id=q.shop_id AND s.id=q.stock_movement_id
   JOIN public.electronics_serial_pack_memberships m ON m.shop_id=q.shop_id AND m.unit_id=q.serial_unit_id AND m.product_id=q.product_id
   WHERE q.shop_id=NEW.shop_id AND q.serial_unit_id=NEW.id AND q.action='DISPOSE' AND q.product_id=NEW.product_id
   AND q.source_location_id=OLD.custody_location_id AND q.origin_transfer_event_id=OLD.custody_event_id AND m.box_id IS NULL
   AND s.kind='DAMAGE' AND s.delta_pieces=-1 AND s.location_id=q.source_location_id AND s.actor_user_id=q.actor_user_id
   AND q.xmin::text=pg_current_xact_id()::text AND s.xmin::text=pg_current_xact_id()::text) THEN RETURN NEW; END IF;
  IF session_user<>'ozzyl_app' THEN
    RAISE EXCEPTION 'G16_SERIAL_ORIGINAL_TRANSACTION_REQUIRED' USING ERRCODE='42501';
  END IF;
  IF TG_OP='UPDATE' AND current_user='ozzyl_g16_bill_poster' AND ((OLD.state='DELIVERED' AND NEW.state='RETURN_QUARANTINE' AND NEW.invoice_line_id=OLD.invoice_line_id AND NEW.handover_line_id IS NOT DISTINCT FROM OLD.handover_line_id)
    OR (OLD.state='RETURN_QUARANTINE' AND NEW.state='AVAILABLE' AND NEW.invoice_line_id IS NULL AND NEW.handover_line_id IS NULL)
    OR (OLD.state='ALLOCATED' AND NEW.state='AVAILABLE' AND NEW.invoice_line_id IS NULL AND NEW.handover_line_id IS NULL)) AND EXISTS(SELECT 1 FROM public.electronics_serial_partial_return_units q JOIN public.invoice_lines l ON l.shop_id=q.shop_id AND l.id=q.invoice_line_id
   JOIN public.invoice_order_partial_return_lines a ON a.shop_id=q.shop_id AND a.partial_return_id=q.partial_return_id AND a.invoice_line_id=q.invoice_line_id
   JOIN public.invoice_order_partial_returns r ON r.shop_id=a.shop_id AND r.id=a.partial_return_id AND r.invoice_id=a.invoice_id
   WHERE q.shop_id=NEW.shop_id AND q.unit_id=NEW.id AND q.invoice_line_id=OLD.invoice_line_id AND l.product_id=NEW.product_id
   AND q.actor_user_id=r.actor_user_id AND q.xmin::text=pg_current_xact_id()::text AND a.xmin::text=pg_current_xact_id()::text AND r.xmin::text=pg_current_xact_id()::text
   AND ((q.action='RELEASED' AND OLD.state='ALLOCATED' AND OLD.handover_line_id IS NULL AND EXISTS(SELECT 1 FROM public.location_stock_events e
      WHERE e.shop_id=l.shop_id AND e.source_kind='RELEASE' AND e.source_id=md5(q.partial_return_id::text||':'||l.id::text)::uuid AND e.location_id=l.source_location_id
      AND e.product_id=l.product_id AND e.actor_user_id=r.actor_user_id AND e.delta_reserved_base=-a.released_pieces AND e.xmin::text=pg_current_xact_id()::text))
    OR (q.action='RECEIVED' AND NOT(q.unit_id=ANY(coalesce(a.damaged_unit_ids,'{}'))) AND OLD.state IN('DELIVERED','RETURN_QUARANTINE') AND q.handover_line_id=OLD.handover_line_id AND EXISTS(SELECT 1 FROM public.stock_movements s
      JOIN public.location_stock_events e ON e.shop_id=s.shop_id AND e.source_kind='RETURN' AND e.source_id=s.id
      WHERE s.shop_id=l.shop_id AND s.order_partial_return_id=q.partial_return_id AND s.invoice_line_id=l.id AND s.product_id=l.product_id AND s.location_id=l.source_location_id
      AND s.kind='RETURN' AND s.delta_pieces=a.restocked_pieces AND e.delta_physical_base=s.delta_pieces AND s.actor_user_id=r.actor_user_id AND e.actor_user_id=r.actor_user_id
      AND s.xmin::text=pg_current_xact_id()::text AND e.xmin::text=pg_current_xact_id()::text))))
  THEN RETURN NEW; END IF;
  IF TG_OP='UPDATE' AND OLD.state='DELIVERED' AND NEW.state='RETURN_NONSTOCK'
   AND current_user='ozzyl_g16_bill_poster' AND session_user='ozzyl_app'
   AND NEW.invoice_line_id=OLD.invoice_line_id AND OLD.handover_line_id IS NULL AND NEW.handover_line_id IS NULL
   AND (NEW.custody_phase,NEW.custody_location_id,NEW.custody_event_id) IS NOT DISTINCT FROM (OLD.custody_phase,OLD.custody_location_id,OLD.custody_event_id)
  THEN
   IF public.g16_immediate_damaged_refund_member(NEW.shop_id,OLD.invoice_line_id,NEW.id,true) THEN RETURN NEW; END IF;
  END IF;
  IF TG_OP='UPDATE' AND OLD.state='DELIVERED' AND NEW.state='RETURN_NONSTOCK'
   AND current_user='ozzyl_g16_bill_poster' AND NEW.invoice_line_id=OLD.invoice_line_id AND NEW.handover_line_id IS NOT DISTINCT FROM OLD.handover_line_id
   AND EXISTS(SELECT 1 FROM public.electronics_serial_partial_return_units q
    JOIN public.invoice_order_partial_return_lines a ON a.shop_id=q.shop_id AND a.partial_return_id=q.partial_return_id AND a.invoice_line_id=q.invoice_line_id
    JOIN public.invoice_order_partial_returns r ON r.shop_id=a.shop_id AND r.id=a.partial_return_id AND r.invoice_id=a.invoice_id
    JOIN public.invoice_lines l ON l.shop_id=a.shop_id AND l.id=a.invoice_line_id AND l.invoice_id=r.invoice_id
    JOIN public.electronics_serial_pack_memberships m ON m.shop_id=NEW.shop_id AND m.unit_id=NEW.id AND m.product_id=NEW.product_id AND m.receipt_line_id=NEW.receipt_line_id
    JOIN public.invoice_handover_lines h ON h.shop_id=l.shop_id AND h.id=q.handover_line_id AND h.invoice_line_id=l.id AND h.invoice_id=r.invoice_id
    WHERE q.shop_id=NEW.shop_id AND q.unit_id=NEW.id AND q.invoice_line_id=OLD.invoice_line_id AND q.handover_line_id=OLD.handover_line_id
     AND q.action='RECEIVED' AND l.product_id=NEW.product_id AND ((q.container_id IS NULL AND m.box_id IS NULL AND COALESCE(l.selling_factor,1)=1) OR EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups g WHERE g.shop_id=q.shop_id AND g.invoice_line_id=q.invoice_line_id AND g.container_id=q.container_id AND g.product_id=NEW.product_id AND g.location_id=l.source_location_id AND g.selling_factor=l.selling_factor AND NEW.id=ANY(g.unit_ids) AND m.box_id=ANY(g.box_ids)))
     AND l.source_location_id=COALESCE(NEW.custody_location_id,m.location_id)
     AND a.inspected AND ((NOT a.restockable AND a.restocked_pieces=0) OR q.unit_id=ANY(a.damaged_unit_ids)) AND a.received_quantity>0 AND q.actor_user_id=r.actor_user_id
     AND q.xmin::text=v_xid AND a.xmin::text=v_xid AND r.xmin::text=v_xid
     AND EXISTS(SELECT 1 FROM public.electronics_serial_events e WHERE e.shop_id=q.shop_id AND e.unit_id=q.unit_id AND e.invoice_line_id=l.id AND e.handover_line_id=h.id AND e.event_type='DELIVERED'))
  THEN RETURN NEW; END IF;
  IF TG_OP='UPDATE' AND current_user='ozzyl_g16_bill_poster' AND ((OLD.state='DELIVERED' AND NEW.state='RETURN_QUARANTINE' AND NEW.invoice_line_id=OLD.invoice_line_id AND OLD.handover_line_id IS NULL AND NEW.handover_line_id IS NULL)
 OR (OLD.state='RETURN_QUARANTINE' AND NEW.state='AVAILABLE' AND OLD.handover_line_id IS NULL AND NEW.invoice_line_id IS NULL AND NEW.handover_line_id IS NULL)) AND EXISTS(SELECT 1 FROM public.g16_immediate_refund_lines q JOIN public.refund_records r ON r.shop_id=q.shop_id AND r.id=q.refund_id
   JOIN public.stock_movements s ON s.shop_id=q.shop_id AND s.id=q.reversal_movement_id AND s.kind='REFUND' AND s.reverses_id=q.sale_movement_id
   JOIN public.location_stock_events e ON e.shop_id=s.shop_id AND e.source_kind='RETURN' AND e.source_id=s.id
   WHERE q.shop_id=NEW.shop_id AND q.invoice_line_id=OLD.invoice_line_id AND NEW.id=ANY(q.serial_unit_ids)
    AND s.invoice_line_id=q.invoice_line_id AND s.product_id=NEW.product_id AND e.product_id=NEW.product_id
    AND e.location_id=q.location_id AND s.location_id=q.location_id AND s.delta_pieces=e.delta_physical_base AND e.delta_reserved_base=0
    AND q.actor_user_id=r.actor_user_id AND s.actor_user_id=q.actor_user_id AND e.actor_user_id=q.actor_user_id
    AND q.xmin::text=pg_current_xact_id()::text AND r.xmin::text=pg_current_xact_id()::text AND s.xmin::text=pg_current_xact_id()::text AND e.xmin::text=pg_current_xact_id()::text)
  THEN RETURN NEW; END IF;
  IF TG_OP='INSERT' THEN
    IF NEW.state<>'AVAILABLE' OR NEW.invoice_line_id IS NOT NULL
      OR NEW.handover_line_id IS NOT NULL OR NOT EXISTS(
        SELECT 1 FROM public.location_stock_events e
        JOIN public.stock_movements s ON s.shop_id=e.shop_id AND s.product_id=e.product_id
          AND s.purchase_receipt_line_id=e.source_id AND s.location_id=e.location_id
        WHERE e.shop_id=NEW.shop_id AND e.product_id=NEW.product_id
          AND e.source_id=NEW.receipt_line_id AND e.source_kind='GRN'
          AND s.kind='PURCHASE' AND s.delta_pieces=e.delta_physical_base
          AND e.xmin::text=v_xid AND s.xmin::text=v_xid) THEN
      RAISE EXCEPTION 'G16_SERIAL_ORIGINAL_GRN_REQUIRED' USING ERRCODE='23514';
    END IF;
  ELSIF OLD.state='AVAILABLE' AND NEW.state='DELIVERED'
     AND NEW.invoice_line_id IS NOT NULL AND NEW.handover_line_id IS NULL THEN
    IF NOT EXISTS(
      SELECT 1 FROM public.electronics_serial_pack_memberships m
      JOIN public.invoice_lines l ON l.shop_id=m.shop_id
        AND l.product_id=m.product_id AND l.id=NEW.invoice_line_id
        AND l.source_location_id=COALESCE(NEW.custody_location_id,m.location_id)
      JOIN public.invoices i ON i.shop_id=l.shop_id AND i.id=l.invoice_id
      JOIN public.location_stock_events e ON e.shop_id=l.shop_id
        AND e.product_id=l.product_id AND e.location_id=l.source_location_id
        AND e.source_id=l.id AND e.source_kind='SALE'
      JOIN public.stock_movements s ON s.shop_id=l.shop_id AND s.product_id=l.product_id
        AND s.location_id=l.source_location_id AND s.invoice_line_id=l.id AND s.kind='SALE'
      WHERE m.shop_id=NEW.shop_id AND m.product_id=NEW.product_id
        AND m.unit_id=NEW.id AND m.receipt_line_id=NEW.receipt_line_id
        AND l.unit_code='PCS' AND l.bundle_base_factor IS NULL AND l.scale_base_units IS NULL
        AND ((m.box_id IS NULL AND (l.selling_unit_id IS NULL OR (l.selling_factor=1
             AND upper(l.selling_unit_code) IN ('PCS','PIECE')))) OR (NEW.custody_phase IN ('ORIGIN','AT_LOCATION') AND coalesce(NEW.custody_location_id,m.location_id)=m.location_id AND EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups g WHERE g.shop_id=m.shop_id AND g.invoice_line_id=l.id AND g.product_id=m.product_id AND g.location_id=m.location_id AND m.unit_id=ANY(g.unit_ids) AND m.box_id=ANY(g.box_ids))))
        AND i.cashier_user_id=e.actor_user_id AND s.actor_user_id=e.actor_user_id
        AND s.delta_pieces=e.delta_physical_base
        AND l.xmin::text=v_xid AND e.xmin::text=v_xid AND s.xmin::text=v_xid
    ) THEN
      RAISE EXCEPTION 'G16_SERIAL_LOOSE_SALE_SOURCE_MISMATCH' USING ERRCODE='23514';
    END IF;
  ELSIF OLD.state='AVAILABLE' AND NEW.state='ALLOCATED'
    AND NEW.invoice_line_id IS NOT NULL AND NEW.handover_line_id IS NULL THEN
    IF NOT EXISTS(
      SELECT 1 FROM public.electronics_serial_pack_memberships m
      JOIN public.invoice_lines l ON l.shop_id=m.shop_id AND l.id=NEW.invoice_line_id
        AND l.product_id=m.product_id AND l.source_location_id=COALESCE(NEW.custody_location_id,m.location_id)
      JOIN public.invoices i ON i.shop_id=l.shop_id AND i.id=l.invoice_id
      JOIN public.location_stock_events e ON e.shop_id=l.shop_id AND e.product_id=l.product_id
        AND e.location_id=l.source_location_id AND e.source_id=l.id AND e.source_kind='RESERVE'
      WHERE m.shop_id=NEW.shop_id AND m.product_id=NEW.product_id AND m.unit_id=NEW.id
        AND m.receipt_line_id=NEW.receipt_line_id
        AND i.tracked_order AND l.requires_delivery AND l.unit_code='PCS'
        AND l.bundle_base_factor IS NULL AND l.scale_base_units IS NULL
        AND ((m.box_id IS NULL AND (l.selling_unit_id IS NULL OR (l.selling_factor=1
             AND upper(l.selling_unit_code) IN ('PCS','PIECE')))) OR (NEW.custody_phase IN ('ORIGIN','AT_LOCATION') AND coalesce(NEW.custody_location_id,m.location_id)=m.location_id AND EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups g WHERE g.shop_id=m.shop_id AND g.invoice_line_id=l.id AND g.product_id=m.product_id AND g.location_id=m.location_id AND m.unit_id=ANY(g.unit_ids) AND m.box_id=ANY(g.box_ids))))
        AND i.cashier_user_id=e.actor_user_id
        AND l.xmin::text=v_xid AND e.xmin::text=v_xid
    ) THEN RAISE EXCEPTION 'G16_SERIAL_LOOSE_RESERVE_SOURCE_MISMATCH' USING ERRCODE='23514'; END IF;
  ELSIF OLD.state='ALLOCATED' AND NEW.state='DELIVERED'
    AND NEW.invoice_line_id=OLD.invoice_line_id AND NEW.handover_line_id IS NOT NULL THEN
    IF NOT EXISTS(
      SELECT 1 FROM public.electronics_serial_pack_memberships m
      JOIN public.invoice_lines l ON l.shop_id=m.shop_id AND l.id=OLD.invoice_line_id
        AND l.product_id=m.product_id AND l.source_location_id=COALESCE(NEW.custody_location_id,m.location_id)
      JOIN public.invoice_handover_lines h ON h.shop_id=l.shop_id AND h.invoice_line_id=l.id
        AND h.id=NEW.handover_line_id
      JOIN public.invoice_handovers hh ON hh.shop_id=h.shop_id AND hh.id=h.handover_id
        AND hh.invoice_id=l.invoice_id
      JOIN public.location_stock_events e ON e.shop_id=l.shop_id AND e.product_id=l.product_id
        AND e.location_id=l.source_location_id AND e.source_id=h.id AND e.source_kind='HANDOVER'
      JOIN public.stock_movements s ON s.shop_id=l.shop_id AND s.product_id=l.product_id
        AND s.location_id=l.source_location_id AND s.invoice_line_id=l.id
        AND s.handover_line_id=h.id AND s.kind='SALE'
      WHERE m.shop_id=NEW.shop_id AND m.product_id=NEW.product_id AND m.unit_id=NEW.id
        AND m.receipt_line_id=NEW.receipt_line_id AND (m.box_id IS NULL OR (NEW.custody_phase IN ('ORIGIN','AT_LOCATION') AND coalesce(NEW.custody_location_id,m.location_id)=m.location_id AND EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups g WHERE g.shop_id=m.shop_id AND g.invoice_line_id=l.id AND g.product_id=m.product_id AND g.location_id=m.location_id AND m.unit_id=ANY(g.unit_ids) AND m.box_id=ANY(g.box_ids))))
        AND hh.actor_user_id=e.actor_user_id AND s.actor_user_id=e.actor_user_id
        AND s.delta_pieces=e.delta_physical_base
        AND h.xmin::text=v_xid AND e.xmin::text=v_xid AND s.xmin::text=v_xid
    ) THEN RAISE EXCEPTION 'G16_SERIAL_LOOSE_HANDOVER_SOURCE_MISMATCH' USING ERRCODE='23514'; END IF;
  ELSIF OLD.state='ALLOCATED' AND NEW.state='AVAILABLE'
    AND NEW.invoice_line_id IS NULL AND NEW.handover_line_id IS NULL THEN
    IF NOT EXISTS(
      SELECT 1 FROM public.electronics_serial_pack_memberships m
      JOIN public.invoice_lines l ON l.shop_id=m.shop_id AND l.id=OLD.invoice_line_id
        AND l.product_id=m.product_id AND l.source_location_id=COALESCE(NEW.custody_location_id,m.location_id)
      JOIN public.location_stock_events e ON e.shop_id=l.shop_id AND e.product_id=l.product_id
        AND e.location_id=l.source_location_id AND e.source_id=l.id AND e.source_kind='RELEASE'
      WHERE m.shop_id=NEW.shop_id AND m.product_id=NEW.product_id AND m.unit_id=NEW.id
        AND m.receipt_line_id=NEW.receipt_line_id AND (m.box_id IS NULL OR (NEW.custody_phase IN ('ORIGIN','AT_LOCATION') AND coalesce(NEW.custody_location_id,m.location_id)=m.location_id AND EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups g WHERE g.shop_id=m.shop_id AND g.invoice_line_id=l.id AND g.product_id=m.product_id AND g.location_id=m.location_id AND m.unit_id=ANY(g.unit_ids) AND m.box_id=ANY(g.box_ids))))
        AND l.xmin::text=v_xid AND e.xmin::text=v_xid
    ) THEN RAISE EXCEPTION 'G16_SERIAL_LOOSE_RELEASE_SOURCE_MISMATCH' USING ERRCODE='23514'; END IF;
  ELSIF current_user='ozzyl_g16_bill_poster' AND ((OLD.state='DELIVERED' AND NEW.state='RETURN_QUARANTINE'
         AND (NEW.invoice_line_id,NEW.handover_line_id) IS NOT DISTINCT FROM (OLD.invoice_line_id,OLD.handover_line_id))
       OR (OLD.state='RETURN_QUARANTINE' AND NEW.state='AVAILABLE' AND NEW.invoice_line_id IS NULL AND NEW.handover_line_id IS NULL)) AND EXISTS(SELECT 1 FROM public.electronics_serial_pack_memberships m WHERE m.shop_id=NEW.shop_id AND m.unit_id=NEW.id AND m.product_id=NEW.product_id AND m.box_id IS NOT NULL) THEN
    IF NOT EXISTS(SELECT 1 FROM public.electronics_serial_pack_return_inspections r
      JOIN public.electronics_serial_pack_invoice_groups g ON g.shop_id=r.shop_id AND g.invoice_line_id=r.invoice_line_id AND g.container_id=r.container_id
      JOIN public.stock_movements s ON s.shop_id=r.shop_id AND s.order_return_id=r.return_id AND s.invoice_line_id=r.invoice_line_id AND s.kind='RETURN'
      JOIN public.location_stock_events e ON e.shop_id=s.shop_id AND e.source_kind='RETURN' AND e.source_id=s.id AND e.product_id=g.product_id AND e.location_id=g.location_id
      WHERE r.shop_id=NEW.shop_id AND r.invoice_line_id=OLD.invoice_line_id AND NEW.id=ANY(g.unit_ids)
        AND g.product_id=NEW.product_id AND r.actor_user_id=e.actor_user_id AND s.actor_user_id=r.actor_user_id
        AND r.xmin::text=pg_current_xact_id()::text AND s.xmin::text=pg_current_xact_id()::text AND e.xmin::text=pg_current_xact_id()::text) THEN RAISE EXCEPTION 'SERIAL_PACK_RETURN_ORIGINAL_SOURCE_REQUIRED' USING ERRCODE='23514'; END IF;
  ELSIF current_user='ozzyl_g16_bill_poster' AND OLD.state='AVAILABLE' AND NEW.state='SUPPLIER_RETURNED'
    AND NEW.invoice_line_id IS NULL AND NEW.handover_line_id IS NULL THEN
   IF NOT EXISTS(SELECT 1 FROM public.purchase_supplier_returns r
    JOIN public.stock_movements s ON s.shop_id=r.shop_id AND s.purchase_supplier_return_id=r.id AND s.product_id=r.product_id AND s.kind='SUPPLIER_RETURN'
    JOIN public.location_stock_events e ON e.shop_id=s.shop_id AND e.product_id=s.product_id AND e.location_id=s.location_id AND e.source_kind='RETURN' AND e.source_id=r.id
    JOIN public.electronics_serial_pack_memberships m ON m.shop_id=r.shop_id AND m.product_id=r.product_id AND m.receipt_line_id=r.purchase_receipt_line_id
    WHERE r.shop_id=NEW.shop_id AND r.product_id=NEW.product_id AND r.purchase_receipt_line_id=NEW.receipt_line_id
     AND m.unit_id=NEW.id AND (m.box_id IS NULL OR public.g16_supplier_pack_member(r.shop_id,r.id,NEW.id)) AND m.location_id=s.location_id
     AND COALESCE(NEW.custody_location_id,m.location_id)=s.location_id AND upper(btrim(NEW.serial_number))=ANY(r.serial_keys)
     AND r.recorded_by=e.actor_user_id AND s.actor_user_id=e.actor_user_id AND s.delta_pieces=e.delta_physical_base
     AND r.xmin::text=v_xid AND s.xmin::text=v_xid AND e.xmin::text=v_xid)
    THEN RAISE EXCEPTION 'G16_SERIAL_SUPPLIER_RETURN_ORIGINAL_SOURCE_REQUIRED' USING ERRCODE='23514'; END IF;
  ELSIF current_user='ozzyl_g16_bill_poster' AND
    ((OLD.state='DELIVERED' AND NEW.state='RETURN_QUARANTINE' AND NEW.invoice_line_id=OLD.invoice_line_id
        AND NEW.handover_line_id IS NOT DISTINCT FROM OLD.handover_line_id)
      OR (OLD.state='RETURN_QUARANTINE' AND NEW.state='AVAILABLE' AND NEW.invoice_line_id IS NULL AND NEW.handover_line_id IS NULL))
  THEN
   IF NOT EXISTS(SELECT 1 FROM public.electronics_serial_pack_memberships m
       JOIN public.invoice_lines l ON l.shop_id=m.shop_id AND l.product_id=m.product_id AND l.id=OLD.invoice_line_id
       JOIN public.invoice_order_return_lines t ON t.shop_id=l.shop_id AND t.invoice_line_id=l.id AND t.invoice_id=l.invoice_id
       JOIN public.invoice_order_returns r ON r.shop_id=t.shop_id AND r.id=t.return_id AND r.invoice_id=t.invoice_id
       JOIN public.stock_movements s ON s.shop_id=l.shop_id AND s.invoice_line_id=l.id AND s.order_return_id=r.id
         AND s.product_id=l.product_id AND s.location_id=l.source_location_id AND s.kind='RETURN'
       JOIN public.location_stock_events e ON e.shop_id=s.shop_id AND e.product_id=s.product_id AND e.location_id=s.location_id
         AND e.source_id=s.id AND e.source_kind='RETURN'
       WHERE m.shop_id=NEW.shop_id AND m.unit_id=NEW.id AND m.product_id=NEW.product_id AND m.receipt_line_id=NEW.receipt_line_id
         AND m.box_id IS NULL AND l.source_location_id=COALESCE(NEW.custody_location_id,m.location_id)
         AND r.scope='FULL_RETURN' AND t.physical_restocked_pieces=s.delta_pieces AND s.delta_pieces=e.delta_physical_base
         AND e.actor_user_id=r.actor_user_id AND s.actor_user_id=r.actor_user_id
         AND r.xmin::text=v_xid AND t.xmin::text=v_xid AND s.xmin::text=v_xid AND e.xmin::text=v_xid)
   THEN RAISE EXCEPTION 'G16_SERIAL_FULL_RETURN_ORIGINAL_RECEIPT_REQUIRED' USING ERRCODE='23514'; END IF;
  ELSE
    RAISE EXCEPTION 'G16_SERIAL_CUSTODY_TRANSITION_NOT_CERTIFIED' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $guard$;

CREATE OR REPLACE FUNCTION public.electronics_pack_sale_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $sale$
BEGIN
 IF OLD.state IS DISTINCT FROM NEW.state AND EXISTS(
    SELECT 1 FROM public.electronics_serial_pack_memberships m
      WHERE m.shop_id=OLD.shop_id AND m.unit_id=OLD.id AND m.box_id IS NOT NULL)
 THEN
   IF OLD.state='AVAILABLE' AND OLD.custody_phase='FORWARD_TRANSIT' AND NEW.state='TRANSFER_LOST'
    AND NEW.custody_phase='LOST' AND NEW.custody_location_id IS NULL
    AND NEW.custody_transfer_line_id=OLD.custody_transfer_line_id
    AND NEW.custody_event_id IS DISTINCT FROM OLD.custody_event_id
    AND current_user='ozzyl_g16_bill_poster' AND pg_has_role(session_user,'ozzyl_g16_executor','USAGE')
   THEN
     IF public.g16_whole_pack_loss_source(NEW.shop_id,NEW.product_id,NEW.id,NEW.custody_event_id,NEW.custody_transfer_line_id) IS NOT NULL THEN RETURN NEW; END IF;
   END IF;
   IF current_user='ozzyl_g16_bill_poster' AND session_user='ozzyl_app' AND OLD.state='DELIVERED' AND NEW.state='RETURN_NONSTOCK'
   AND NEW.invoice_line_id=OLD.invoice_line_id AND OLD.handover_line_id IS NULL AND NEW.handover_line_id IS NULL THEN
    IF public.g16_immediate_damaged_refund_member(NEW.shop_id,OLD.invoice_line_id,NEW.id,true) THEN RETURN NEW; END IF;
   END IF;
   IF current_user='ozzyl_g16_bill_poster' AND session_user='ozzyl_app' AND OLD.state='DELIVERED' AND NEW.state='RETURN_NONSTOCK' AND NEW.invoice_line_id=OLD.invoice_line_id AND NEW.handover_line_id=OLD.handover_line_id AND EXISTS(SELECT 1 FROM public.electronics_serial_partial_return_units q JOIN public.invoice_order_partial_return_lines l ON l.shop_id=q.shop_id AND l.partial_return_id=q.partial_return_id AND l.invoice_line_id=q.invoice_line_id
 JOIN public.invoice_order_partial_returns r ON r.shop_id=l.shop_id AND r.id=l.partial_return_id AND r.invoice_id=l.invoice_id
 JOIN public.electronics_serial_pack_invoice_groups g ON g.shop_id=q.shop_id AND g.invoice_line_id=q.invoice_line_id AND g.container_id=q.container_id
 WHERE q.shop_id=NEW.shop_id AND q.unit_id=NEW.id AND q.invoice_line_id=OLD.invoice_line_id AND q.handover_line_id=OLD.handover_line_id AND q.action='RECEIVED' AND q.actor_user_id=r.actor_user_id AND NEW.id=ANY(g.unit_ids) AND l.inspected AND ((NOT l.restockable AND l.restocked_pieces=0) OR q.unit_id=ANY(l.damaged_unit_ids)) AND q.xmin::text=pg_current_xact_id()::text AND l.xmin::text=pg_current_xact_id()::text AND r.xmin::text=pg_current_xact_id()::text) THEN RETURN NEW; END IF;
 IF current_user='ozzyl_g16_bill_poster' AND session_user='ozzyl_app' AND OLD.state='AVAILABLE' AND NEW.state='SUPPLIER_RETURNED'
 AND EXISTS(SELECT 1 FROM public.purchase_supplier_returns r JOIN public.stock_movements s ON s.shop_id=r.shop_id AND s.purchase_supplier_return_id=r.id AND s.kind='SUPPLIER_RETURN'
 JOIN public.location_stock_events e ON e.shop_id=s.shop_id AND e.source_kind='RETURN' AND e.source_id=r.id
 WHERE r.shop_id=NEW.shop_id AND r.product_id=NEW.product_id AND r.purchase_receipt_line_id=NEW.receipt_line_id AND upper(btrim(NEW.serial_number))=ANY(r.serial_keys)
 AND public.g16_supplier_pack_member(r.shop_id,r.id,NEW.id) AND s.location_id=e.location_id AND s.delta_pieces=e.delta_physical_base AND r.recorded_by=s.actor_user_id AND r.recorded_by=e.actor_user_id AND r.xmin::text=pg_current_xact_id()::text AND s.xmin::text=pg_current_xact_id()::text AND e.xmin::text=pg_current_xact_id()::text)
 THEN RETURN NEW; END IF;
 IF current_user='ozzyl_g16_bill_poster' AND session_user='ozzyl_app' AND ((OLD.state='DELIVERED' AND NEW.state='RETURN_QUARANTINE' AND NEW.invoice_line_id=OLD.invoice_line_id AND OLD.handover_line_id IS NULL AND NEW.handover_line_id IS NULL)
 OR (OLD.state='RETURN_QUARANTINE' AND NEW.state='AVAILABLE' AND OLD.handover_line_id IS NULL AND NEW.invoice_line_id IS NULL AND NEW.handover_line_id IS NULL)) AND EXISTS(SELECT 1 FROM public.g16_immediate_refund_lines q JOIN public.refund_records r ON r.shop_id=q.shop_id AND r.id=q.refund_id
   JOIN public.stock_movements s ON s.shop_id=q.shop_id AND s.id=q.reversal_movement_id AND s.kind='REFUND' AND s.reverses_id=q.sale_movement_id
   JOIN public.location_stock_events e ON e.shop_id=s.shop_id AND e.source_kind='RETURN' AND e.source_id=s.id
   WHERE q.shop_id=NEW.shop_id AND q.invoice_line_id=OLD.invoice_line_id AND NEW.id=ANY(q.serial_unit_ids)
    AND s.invoice_line_id=q.invoice_line_id AND s.product_id=NEW.product_id AND e.product_id=NEW.product_id
    AND e.location_id=q.location_id AND s.location_id=q.location_id AND s.delta_pieces=e.delta_physical_base AND e.delta_reserved_base=0
    AND q.actor_user_id=r.actor_user_id AND s.actor_user_id=q.actor_user_id AND e.actor_user_id=q.actor_user_id
    AND q.xmin::text=pg_current_xact_id()::text AND r.xmin::text=pg_current_xact_id()::text AND s.xmin::text=pg_current_xact_id()::text AND e.xmin::text=pg_current_xact_id()::text) THEN RETURN NEW; END IF;
   IF current_user='ozzyl_g16_bill_poster' AND session_user='ozzyl_app' AND ((OLD.state='DELIVERED' AND NEW.state='RETURN_QUARANTINE' AND NEW.invoice_line_id=OLD.invoice_line_id AND NEW.handover_line_id IS NOT DISTINCT FROM OLD.handover_line_id)
    OR (OLD.state='RETURN_QUARANTINE' AND NEW.state='AVAILABLE' AND NEW.invoice_line_id IS NULL AND NEW.handover_line_id IS NULL)
    OR (OLD.state='ALLOCATED' AND NEW.state='AVAILABLE' AND NEW.invoice_line_id IS NULL AND NEW.handover_line_id IS NULL)) AND EXISTS(SELECT 1 FROM public.electronics_serial_partial_return_units q JOIN public.invoice_lines l ON l.shop_id=q.shop_id AND l.id=q.invoice_line_id
   JOIN public.invoice_order_partial_return_lines a ON a.shop_id=q.shop_id AND a.partial_return_id=q.partial_return_id AND a.invoice_line_id=q.invoice_line_id
   JOIN public.invoice_order_partial_returns r ON r.shop_id=a.shop_id AND r.id=a.partial_return_id AND r.invoice_id=a.invoice_id
   WHERE q.shop_id=NEW.shop_id AND q.unit_id=NEW.id AND q.invoice_line_id=OLD.invoice_line_id AND l.product_id=NEW.product_id
   AND q.actor_user_id=r.actor_user_id AND q.xmin::text=pg_current_xact_id()::text AND a.xmin::text=pg_current_xact_id()::text AND r.xmin::text=pg_current_xact_id()::text
   AND ((q.action='RELEASED' AND OLD.state='ALLOCATED' AND OLD.handover_line_id IS NULL AND EXISTS(SELECT 1 FROM public.location_stock_events e
      WHERE e.shop_id=l.shop_id AND e.source_kind='RELEASE' AND e.source_id=md5(q.partial_return_id::text||':'||l.id::text)::uuid AND e.location_id=l.source_location_id
      AND e.product_id=l.product_id AND e.actor_user_id=r.actor_user_id AND e.delta_reserved_base=-a.released_pieces AND e.xmin::text=pg_current_xact_id()::text))
    OR (q.action='RECEIVED' AND NOT(q.unit_id=ANY(coalesce(a.damaged_unit_ids,'{}'))) AND OLD.state IN('DELIVERED','RETURN_QUARANTINE') AND q.handover_line_id=OLD.handover_line_id AND EXISTS(SELECT 1 FROM public.stock_movements s
      JOIN public.location_stock_events e ON e.shop_id=s.shop_id AND e.source_kind='RETURN' AND e.source_id=s.id
      WHERE s.shop_id=l.shop_id AND s.order_partial_return_id=q.partial_return_id AND s.invoice_line_id=l.id AND s.product_id=l.product_id AND s.location_id=l.source_location_id
      AND s.kind='RETURN' AND s.delta_pieces=a.restocked_pieces AND e.delta_physical_base=s.delta_pieces AND s.actor_user_id=r.actor_user_id AND e.actor_user_id=r.actor_user_id
      AND s.xmin::text=pg_current_xact_id()::text AND e.xmin::text=pg_current_xact_id()::text))))
   THEN RETURN NEW; END IF;
   IF current_user='ozzyl_g16_bill_poster' AND ((OLD.state='DELIVERED' AND NEW.state='RETURN_QUARANTINE'
         AND (NEW.invoice_line_id,NEW.handover_line_id) IS NOT DISTINCT FROM (OLD.invoice_line_id,OLD.handover_line_id))
       OR (OLD.state='RETURN_QUARANTINE' AND NEW.state='AVAILABLE' AND NEW.invoice_line_id IS NULL AND NEW.handover_line_id IS NULL)) AND EXISTS(SELECT 1 FROM public.electronics_serial_pack_return_inspections r
      JOIN public.electronics_serial_pack_invoice_groups g ON g.shop_id=r.shop_id AND g.invoice_line_id=r.invoice_line_id AND g.container_id=r.container_id
      JOIN public.stock_movements s ON s.shop_id=r.shop_id AND s.order_return_id=r.return_id AND s.invoice_line_id=r.invoice_line_id AND s.kind='RETURN'
      JOIN public.location_stock_events e ON e.shop_id=s.shop_id AND e.source_kind='RETURN' AND e.source_id=s.id AND e.product_id=g.product_id AND e.location_id=g.location_id
      WHERE r.shop_id=NEW.shop_id AND r.invoice_line_id=OLD.invoice_line_id AND NEW.id=ANY(g.unit_ids)
        AND g.product_id=NEW.product_id AND r.actor_user_id=e.actor_user_id AND s.actor_user_id=r.actor_user_id
        AND r.xmin::text=pg_current_xact_id()::text AND s.xmin::text=pg_current_xact_id()::text AND e.xmin::text=pg_current_xact_id()::text) THEN RETURN NEW; END IF;
   IF NOT EXISTS(SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE')
      OR NOT ((OLD.state='AVAILABLE' AND NEW.state IN ('ALLOCATED','DELIVERED') AND NEW.invoice_line_id IS NOT NULL)
           OR (OLD.state='ALLOCATED' AND NEW.state='DELIVERED' AND NEW.invoice_line_id=OLD.invoice_line_id)
           OR (OLD.state='ALLOCATED' AND NEW.state='AVAILABLE' AND NEW.invoice_line_id IS NULL))
      OR NOT EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups g
         JOIN public.electronics_serial_pack_memberships m ON m.shop_id=g.shop_id
           AND m.product_id=g.product_id AND m.location_id=g.location_id
           AND m.unit_id=NEW.id AND m.box_id=ANY(g.box_ids)
         WHERE g.shop_id=NEW.shop_id AND g.invoice_line_id=COALESCE(NEW.invoice_line_id,OLD.invoice_line_id)
           AND g.product_id=NEW.product_id AND NEW.id=ANY(g.unit_ids)
           AND (OLD.state<>'AVAILABLE' OR g.xmin::text=pg_current_xact_id()::text))
   THEN RAISE EXCEPTION 'SERIAL_SEALED_PIECE_NOT_SALEABLE' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $sale$;

CREATE OR REPLACE FUNCTION public.electronics_pack_verify_whole_transition() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $whole$
DECLARE g public.electronics_serial_pack_invoice_groups%ROWTYPE;
 n bigint; event_count bigint; v_xid text:=pg_current_xact_id()::text;
 v_event text; v_line uuid;
BEGIN
 IF OLD.state IS NOT DISTINCT FROM NEW.state THEN RETURN NULL; END IF;
 IF NEW.shop_id IS DISTINCT FROM NULLIF(current_setting('app.shop_id',true),'')::uuid
 THEN RAISE EXCEPTION 'SERIAL_PACK_INVOICE_TENANT_REQUIRED' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.electronics_serial_pack_memberships m WHERE m.shop_id=NEW.shop_id
   AND m.unit_id=NEW.id AND m.box_id IS NOT NULL) THEN RETURN NULL; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE')
 THEN RAISE EXCEPTION 'SERIAL_SEALED_PIECE_NOT_SALEABLE' USING ERRCODE='23514'; END IF;
 IF OLD.state='AVAILABLE' AND NEW.state='TRANSFER_LOST' THEN
   IF NOT EXISTS(SELECT 1 FROM public.electronics_serial_pack_events e
     WHERE e.shop_id=NEW.shop_id AND e.product_id=NEW.product_id AND e.kind='TRANSFER_LOSS'
     AND e.transfer_event_id=NEW.custody_event_id AND NEW.id=ANY(e.affected_unit_ids)
     AND e.xmin::text=v_xid AND (e.before_state->>'rootId')::uuid=public.g16_whole_pack_loss_source(NEW.shop_id,NEW.product_id,NEW.id,NEW.custody_event_id,NEW.custody_transfer_line_id))
   THEN RAISE EXCEPTION 'G16_WHOLE_PACK_LOSS_RECEIPT_REQUIRED' USING ERRCODE='23514'; END IF;
   RETURN NULL;
 END IF;
 IF OLD.state='AVAILABLE' AND NEW.state='SUPPLIER_RETURNED' THEN
 IF NOT EXISTS(SELECT 1 FROM public.electronics_serial_events ev JOIN public.purchase_supplier_returns r ON r.shop_id=ev.shop_id AND r.id=ev.supplier_return_id
 WHERE ev.shop_id=NEW.shop_id AND ev.unit_id=NEW.id AND ev.event_type='SUPPLIER_RETURNED' AND ev.xmin::text=v_xid AND r.xmin::text=v_xid AND ev.actor_user_id=r.recorded_by AND public.g16_supplier_pack_member(r.shop_id,r.id,NEW.id)
 AND NOT EXISTS(SELECT 1 FROM public.electronics_serial_units u WHERE u.shop_id=r.shop_id AND u.product_id=r.product_id AND u.receipt_line_id=r.purchase_receipt_line_id AND public.g16_supplier_pack_member(r.shop_id,r.id,u.id)
 AND (u.state<>'SUPPLIER_RETURNED' OR NOT EXISTS(SELECT 1 FROM public.electronics_serial_events e WHERE e.shop_id=r.shop_id AND e.unit_id=u.id AND e.supplier_return_id=r.id AND e.event_type='SUPPLIER_RETURNED' AND e.xmin::text=v_xid)))
 ) THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_WHOLE_PACK_REQUIRED' USING ERRCODE='23514'; END IF;
 RETURN NULL;
 END IF;
 IF OLD.state='DELIVERED' AND NEW.state='RETURN_NONSTOCK' AND OLD.handover_line_id IS NULL THEN
  IF NOT public.g16_immediate_damaged_refund_member(NEW.shop_id,OLD.invoice_line_id,NEW.id,true)
   OR NOT EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups pgp
    JOIN public.g16_immediate_refund_lines q ON q.shop_id=pgp.shop_id AND q.invoice_line_id=pgp.invoice_line_id AND q.damaged_serial_keys IS NOT NULL
    WHERE pgp.shop_id=NEW.shop_id AND pgp.invoice_line_id=OLD.invoice_line_id AND NEW.id=ANY(pgp.unit_ids)
    AND pgp.unit_ids <@ COALESCE(q.damaged_unit_ids,q.serial_unit_ids) AND pgp.serial_keys <@ q.damaged_serial_keys
    AND pgp.selling_factor=(SELECT count(*) FROM public.electronics_serial_units u JOIN public.electronics_serial_events ev ON ev.shop_id=u.shop_id AND ev.unit_id=u.id
     WHERE u.shop_id=pgp.shop_id AND u.id=ANY(pgp.unit_ids) AND u.state='RETURN_NONSTOCK' AND u.invoice_line_id=pgp.invoice_line_id AND u.handover_line_id IS NULL
     AND ev.invoice_line_id=pgp.invoice_line_id AND ev.event_type='RETURNED' AND ev.handover_line_id IS NULL AND ev.actor_user_id=q.actor_user_id AND ev.xmin::text=v_xid))
  THEN RAISE EXCEPTION 'G16_IMMEDIATE_REFUND_DAMAGED_WHOLE_REQUIRED' USING ERRCODE='23514'; END IF;
  RETURN NULL;
 END IF;
 IF OLD.state='DELIVERED' AND NEW.state='RETURN_NONSTOCK' THEN
 IF NOT EXISTS(SELECT 1 FROM public.electronics_serial_partial_return_units q JOIN public.invoice_order_partial_return_lines l ON l.shop_id=q.shop_id AND l.partial_return_id=q.partial_return_id AND l.invoice_line_id=q.invoice_line_id
 JOIN public.invoice_order_partial_returns r ON r.shop_id=l.shop_id AND r.id=l.partial_return_id AND r.invoice_id=l.invoice_id
 JOIN public.electronics_serial_pack_invoice_groups pgp ON pgp.shop_id=q.shop_id AND pgp.invoice_line_id=q.invoice_line_id AND pgp.container_id=q.container_id
 WHERE q.shop_id=NEW.shop_id AND q.unit_id=NEW.id AND q.invoice_line_id=OLD.invoice_line_id AND q.handover_line_id=OLD.handover_line_id AND q.action='RECEIVED' AND q.actor_user_id=r.actor_user_id AND NEW.id=ANY(pgp.unit_ids) AND l.inspected AND ((NOT l.restockable AND l.restocked_pieces=0) OR pgp.unit_ids<@l.damaged_unit_ids) AND q.xmin::text=pg_current_xact_id()::text AND l.xmin::text=pg_current_xact_id()::text AND r.xmin::text=pg_current_xact_id()::text
 AND pgp.selling_factor=(SELECT count(*) FROM public.electronics_serial_units u JOIN public.electronics_serial_partial_return_units x ON x.shop_id=u.shop_id AND x.unit_id=u.id AND x.invoice_line_id=pgp.invoice_line_id AND x.container_id=pgp.container_id AND x.partial_return_id=q.partial_return_id AND x.action='RECEIVED'
 JOIN public.electronics_serial_events ev ON ev.shop_id=x.shop_id AND ev.unit_id=x.unit_id AND ev.invoice_line_id=x.invoice_line_id AND ev.order_partial_return_id=x.partial_return_id AND ev.event_type='RETURNED' AND ev.actor_user_id=x.actor_user_id AND ev.handover_line_id=x.handover_line_id
 WHERE u.shop_id=pgp.shop_id AND u.id=ANY(pgp.unit_ids) AND u.state='RETURN_NONSTOCK' AND u.invoice_line_id=pgp.invoice_line_id AND x.actor_user_id=r.actor_user_id AND x.xmin::text=v_xid AND ev.xmin::text=v_xid))
 THEN RAISE EXCEPTION 'SERIAL_DAMAGED_PACK_WHOLE_RETURN_REQUIRED' USING ERRCODE='23514'; END IF; RETURN NULL;
 END IF;
 v_line:=COALESCE(NEW.invoice_line_id,OLD.invoice_line_id);
 v_event:=CASE WHEN OLD.state='RETURN_QUARANTINE' AND NEW.state='AVAILABLE' THEN 'RESTOCKED'
               WHEN NEW.state='RETURN_QUARANTINE' AND OLD.state='DELIVERED' THEN 'RETURNED'
               WHEN NEW.state='AVAILABLE' THEN 'RELEASED'
               WHEN NEW.state='ALLOCATED' THEN 'ALLOCATED'
               WHEN NEW.state='DELIVERED' THEN 'DELIVERED' ELSE NULL END;
 SELECT * INTO g FROM public.electronics_serial_pack_invoice_groups
   WHERE shop_id=NEW.shop_id AND invoice_line_id=v_line AND NEW.id=ANY(unit_ids);
 IF NOT FOUND OR v_event IS NULL THEN RAISE EXCEPTION 'SERIAL_PACK_WHOLE_TRANSITION_SOURCE_REQUIRED' USING ERRCODE='23514'; END IF;
 SELECT count(DISTINCT ev.unit_id) INTO event_count FROM public.electronics_serial_events ev
   WHERE ev.shop_id=g.shop_id AND ev.invoice_line_id=g.invoice_line_id AND ev.unit_id=ANY(g.unit_ids)
     AND ev.xmin::text=v_xid AND ev.event_type=v_event
     AND ev.handover_line_id IS NOT DISTINCT FROM NEW.handover_line_id;
 IF event_count<>g.selling_factor THEN RAISE EXCEPTION 'SERIAL_PACK_WHOLE_TRANSITION_REQUIRED' USING ERRCODE='23514'; END IF;
 -- For TAKE_NOW the final state is DELIVERED; verify allocation events above,
 -- and the subsequent delivery trigger independently verifies the whole group.
 IF NEW.state='ALLOCATED' THEN
   SELECT count(*) INTO n FROM public.electronics_serial_units u WHERE u.shop_id=g.shop_id
     AND u.id=ANY(g.unit_ids) AND u.invoice_line_id=g.invoice_line_id AND u.state IN ('ALLOCATED','DELIVERED');
 ELSIF NEW.state='DELIVERED' THEN
   SELECT count(*) INTO n FROM public.electronics_serial_units u WHERE u.shop_id=g.shop_id
     AND u.id=ANY(g.unit_ids) AND u.invoice_line_id=g.invoice_line_id AND u.state='DELIVERED'
     AND u.handover_line_id IS NOT DISTINCT FROM NEW.handover_line_id;
 ELSE
   SELECT count(*) INTO n FROM public.electronics_serial_units u WHERE u.shop_id=g.shop_id
     AND u.id=ANY(g.unit_ids) AND u.state='AVAILABLE' AND u.invoice_line_id IS NULL AND u.handover_line_id IS NULL;
 END IF;
 IF n<>g.selling_factor THEN RAISE EXCEPTION 'SERIAL_PACK_WHOLE_TRANSITION_REQUIRED' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $whole$;

CREATE OR REPLACE FUNCTION public.g16_serial_nonstock_event_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $g$
BEGIN
 IF NEW.event_type IN('NONSTOCK_SALVAGE_INSPECTED','NONSTOCK_SALVAGE_REJECTED') THEN
   IF NEW.nonstock_origin_event_id IS NULL OR session_user<>'ozzyl_app' OR current_user<>'ozzyl_g16_bill_poster'
     OR NEW.shop_id IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
     OR NOT EXISTS(SELECT 1 FROM public.electronics_serial_events h WHERE h.shop_id=NEW.shop_id AND h.unit_id=NEW.unit_id AND h.nonstock_origin_event_id=NEW.nonstock_origin_event_id
       AND h.event_type='NONSTOCK_HELD' AND h.nonstock_location_id=NEW.nonstock_location_id AND h.invoice_line_id=NEW.invoice_line_id)
     OR EXISTS(SELECT 1 FROM public.electronics_serial_events d WHERE d.shop_id=NEW.shop_id AND d.unit_id=NEW.unit_id AND d.nonstock_origin_event_id=NEW.nonstock_origin_event_id AND d.event_type='NONSTOCK_DISPOSED')
     OR (NEW.event_type='NONSTOCK_SALVAGE_REJECTED' AND NOT EXISTS(SELECT 1 FROM public.electronics_serial_events i WHERE i.shop_id=NEW.shop_id AND i.unit_id=NEW.unit_id AND i.nonstock_origin_event_id=NEW.nonstock_origin_event_id AND i.event_type='NONSTOCK_SALVAGE_INSPECTED' AND i.nonstock_location_id=NEW.nonstock_location_id))
   THEN RAISE EXCEPTION 'G16_NONSTOCK_SALVAGE_EVIDENCE_DENIED' USING ERRCODE='42501'; END IF;
 END IF;
 IF NEW.nonstock_origin_event_id IS NOT NULL AND session_user='ozzyl_app' AND current_user='ozzyl_g16_bill_poster'
 AND EXISTS(SELECT 1 FROM public.electronics_serial_events e JOIN public.electronics_serial_units u ON u.shop_id=e.shop_id AND u.id=e.unit_id
 JOIN public.g16_immediate_refund_lines q ON q.shop_id=e.shop_id AND q.invoice_line_id=e.invoice_line_id AND e.unit_id=ANY(COALESCE(q.damaged_unit_ids,q.serial_unit_ids))
 WHERE e.shop_id=NEW.shop_id AND e.id=NEW.nonstock_origin_event_id AND e.event_type='RETURNED' AND e.order_partial_return_id IS NULL
 AND e.handover_line_id IS NULL AND e.unit_id=NEW.unit_id AND e.invoice_line_id=NEW.invoice_line_id AND u.state='RETURN_NONSTOCK'
 AND u.invoice_line_id=e.invoice_line_id AND q.damaged_serial_keys IS NOT NULL AND q.actor_user_id=e.actor_user_id)
 THEN
  IF public.g16_immediate_damaged_refund_member(NEW.shop_id,NEW.invoice_line_id,NEW.unit_id,false) THEN RETURN NEW; END IF;
 END IF;
 IF NEW.nonstock_origin_event_id IS NOT NULL AND (
 session_user<>'ozzyl_app' OR current_user<>'ozzyl_g16_bill_poster' OR NOT EXISTS(
  SELECT 1 FROM public.electronics_serial_events e
  JOIN public.electronics_serial_units u ON u.shop_id=e.shop_id AND u.id=e.unit_id
  JOIN public.invoice_order_partial_return_lines l ON l.shop_id=e.shop_id AND l.partial_return_id=e.order_partial_return_id AND l.invoice_line_id=e.invoice_line_id
  WHERE e.shop_id=NEW.shop_id AND e.id=NEW.nonstock_origin_event_id AND e.event_type='RETURNED'
    AND e.unit_id=NEW.unit_id AND e.invoice_line_id=NEW.invoice_line_id AND u.state='RETURN_NONSTOCK'
    AND u.invoice_line_id=e.invoice_line_id AND ((NOT l.restockable AND l.restocked_pieces=0) OR e.unit_id=ANY(l.damaged_unit_ids))
    AND EXISTS(SELECT 1 FROM public.electronics_serial_partial_return_units q WHERE q.shop_id=e.shop_id AND q.partial_return_id=e.order_partial_return_id AND q.invoice_line_id=e.invoice_line_id AND q.unit_id=e.unit_id AND q.action='RECEIVED' AND (q.container_id IS NULL OR EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups g WHERE g.shop_id=q.shop_id AND g.invoice_line_id=q.invoice_line_id AND g.container_id=q.container_id AND q.unit_id=ANY(g.unit_ids))) AND q.actor_user_id=e.actor_user_id)))
 THEN RAISE EXCEPTION 'G16_SERIAL_NONSTOCK_EVIDENCE_DENIED' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $g$;

CREATE OR REPLACE FUNCTION public.g16_serial_nonstock_disposition(p_shop uuid,p_unit uuid,p_origin uuid,p_location uuid,p_actor uuid,p_session text,p_epoch bigint,p_action text,p_serial text,p_reference text,p_note text,p_confirmed boolean)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE u record; orig record; loc record; hold record; eid uuid; product uuid;
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 OR p_action NOT IN('HOLD','DISPOSE','SALVAGE_INSPECT','SALVAGE_REJECT') OR p_confirmed IS DISTINCT FROM true
 OR length(btrim(coalesce(p_reference,''))) NOT BETWEEN 5 AND 120 OR length(btrim(coalesce(p_note,''))) NOT BETWEEN 12 AND 400
 THEN RAISE EXCEPTION 'G16_SERIAL_NONSTOCK_PRINCIPAL_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,'OWNER',true);
 PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' AND epoch=p_epoch FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_SERIAL_NONSTOCK_EPOCH_CHANGED' USING ERRCODE='42501'; END IF;
 SELECT product_id INTO product FROM public.electronics_serial_units WHERE shop_id=p_shop AND id=p_unit;
 PERFORM 1 FROM public.catalog_products WHERE shop_id=p_shop AND id=product FOR UPDATE;
 SELECT id,state,serial_key,invoice_line_id,handover_line_id INTO u FROM public.electronics_serial_units WHERE shop_id=p_shop AND id=p_unit FOR UPDATE;
 IF NOT FOUND OR u.state<>'RETURN_NONSTOCK' OR u.serial_key IS DISTINCT FROM upper(btrim(p_serial))
 THEN RAISE EXCEPTION 'G16_SERIAL_NONSTOCK_UNIT_INVALID' USING ERRCODE='23514'; END IF;
 SELECT e.*,l.invoice_id INTO orig FROM public.electronics_serial_events e
 JOIN public.invoice_order_partial_return_lines l ON l.shop_id=e.shop_id AND l.partial_return_id=e.order_partial_return_id AND l.invoice_line_id=e.invoice_line_id
 WHERE e.shop_id=p_shop AND e.id=p_origin AND e.unit_id=p_unit AND e.invoice_line_id=u.invoice_line_id
  AND e.event_type='RETURNED' AND ((NOT l.restockable AND l.restocked_pieces=0) OR e.unit_id=ANY(l.damaged_unit_ids)) AND EXISTS(SELECT 1 FROM public.electronics_serial_partial_return_units q WHERE q.shop_id=e.shop_id AND q.partial_return_id=e.order_partial_return_id AND q.invoice_line_id=e.invoice_line_id AND q.unit_id=e.unit_id AND q.action='RECEIVED' AND (q.container_id IS NULL OR EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups g WHERE g.shop_id=q.shop_id AND g.invoice_line_id=q.invoice_line_id AND g.container_id=q.container_id AND q.unit_id=ANY(g.unit_ids))) AND q.actor_user_id=e.actor_user_id);
 IF NOT FOUND THEN
  SELECT e.*,l.invoice_id INTO orig FROM public.electronics_serial_events e
   JOIN public.g16_immediate_refund_lines q ON q.shop_id=e.shop_id AND q.invoice_line_id=e.invoice_line_id AND e.unit_id=ANY(COALESCE(q.damaged_unit_ids,q.serial_unit_ids))
   JOIN public.invoice_lines l ON l.shop_id=q.shop_id AND l.id=q.invoice_line_id
   WHERE e.shop_id=p_shop AND e.id=p_origin AND e.unit_id=p_unit AND e.invoice_line_id=u.invoice_line_id
   AND e.event_type='RETURNED' AND e.order_partial_return_id IS NULL AND e.handover_line_id IS NULL
   AND q.damaged_serial_keys IS NOT NULL AND q.actor_user_id=e.actor_user_id
   AND public.g16_immediate_damaged_refund_member(p_shop,u.invoice_line_id,p_unit,false);
 END IF;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_SERIAL_NONSTOCK_ORIGINAL_RECEIPT_REQUIRED' USING ERRCODE='23514'; END IF;
 SELECT * INTO loc FROM public.inventory_locations WHERE shop_id=p_shop AND id=p_location AND kind='QUARANTINE' AND active FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_SERIAL_NONSTOCK_LOCATION_INVALID' USING ERRCODE='23514'; END IF;
 IF loc.branch_id IS NOT NULL THEN PERFORM public.g16_lock_active_branch(p_shop,loc.branch_id,p_actor,'OWNER'); END IF;
 IF EXISTS(SELECT 1 FROM public.electronics_serial_events WHERE shop_id=p_shop AND unit_id=p_unit AND nonstock_origin_event_id=p_origin AND event_type='NONSTOCK_DISPOSED')
 THEN RAISE EXCEPTION 'G16_SERIAL_NONSTOCK_ALREADY_DISPOSED' USING ERRCODE='23514'; END IF;
 SELECT * INTO hold FROM public.electronics_serial_events WHERE shop_id=p_shop AND unit_id=p_unit AND nonstock_origin_event_id=p_origin AND event_type='NONSTOCK_HELD';
 IF (p_action='HOLD' AND hold.id IS NOT NULL) OR (p_action IN('DISPOSE','SALVAGE_INSPECT','SALVAGE_REJECT') AND (hold.id IS NULL OR hold.nonstock_location_id IS DISTINCT FROM p_location))
 THEN RAISE EXCEPTION 'G16_SERIAL_NONSTOCK_HOLD_MISMATCH' USING ERRCODE='23514'; END IF;
 -- Inspection is not a recovery movement. It preserves nonstock custody and
 -- blocks disposal until a contradictory physical inspection is recorded.
 IF p_action='SALVAGE_INSPECT' AND EXISTS(SELECT 1 FROM public.electronics_serial_events WHERE shop_id=p_shop AND unit_id=p_unit AND nonstock_origin_event_id=p_origin AND event_type='NONSTOCK_SALVAGE_INSPECTED')
 THEN RAISE EXCEPTION 'G16_NONSTOCK_SALVAGE_ALREADY_INSPECTED' USING ERRCODE='23514'; END IF;
 IF p_action IN('DISPOSE','SALVAGE_REJECT') THEN
   IF EXISTS(SELECT 1 FROM public.electronics_serial_events WHERE shop_id=p_shop AND unit_id=p_unit AND nonstock_origin_event_id=p_origin AND event_type='NONSTOCK_SALVAGE_INSPECTED')
     AND NOT EXISTS(SELECT 1 FROM public.electronics_serial_events WHERE shop_id=p_shop AND unit_id=p_unit AND nonstock_origin_event_id=p_origin AND event_type='NONSTOCK_SALVAGE_REJECTED') THEN
      IF p_action='DISPOSE' THEN RAISE EXCEPTION 'G16_NONSTOCK_SALVAGE_REVIEW_REQUIRED' USING ERRCODE='23514'; END IF;
   ELSIF p_action='SALVAGE_REJECT' THEN RAISE EXCEPTION 'G16_NONSTOCK_SALVAGE_NOT_PENDING' USING ERRCODE='23514';
   END IF;
 END IF;
 PERFORM public.g16_serial_assert_custody_conservation(p_shop,product);
 INSERT INTO public.electronics_serial_events(shop_id,unit_id,event_type,invoice_line_id,handover_line_id,actor_user_id,note,nonstock_origin_event_id,nonstock_location_id,nonstock_reference)
 VALUES(p_shop,p_unit,CASE p_action WHEN 'HOLD' THEN 'NONSTOCK_HELD' WHEN 'SALVAGE_INSPECT' THEN 'NONSTOCK_SALVAGE_INSPECTED' WHEN 'SALVAGE_REJECT' THEN 'NONSTOCK_SALVAGE_REJECTED' ELSE 'NONSTOCK_DISPOSED' END,u.invoice_line_id,u.handover_line_id,p_actor,btrim(p_note),p_origin,p_location,btrim(p_reference))
 RETURNING id INTO eid;
 RETURN eid;
END $f$;

CREATE OR REPLACE FUNCTION public.g16_serial_combined_partial_line_complete() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $complete$
DECLARE factor numeric; received_count bigint; released_count bigint; event_received bigint; event_restocked bigint; event_released bigint;
BEGIN
 IF NEW.shop_id IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid THEN RAISE EXCEPTION 'SERIAL_PARTIAL_TENANT_REQUIRED' USING ERRCODE='42501'; END IF;
 SELECT COALESCE(l.selling_factor,1) INTO factor FROM public.invoice_lines l JOIN public.electronics_product_profiles p ON p.shop_id=l.shop_id AND p.product_id=l.product_id AND p.serial_tracking_enabled
 WHERE l.shop_id=NEW.shop_id AND l.id=NEW.invoice_line_id AND EXISTS(SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=l.shop_id AND a.mode='ACTIVE');
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT count(*) FILTER(WHERE q.action='RECEIVED'),count(*) FILTER(WHERE q.action='RELEASED') INTO received_count,released_count
 FROM public.electronics_serial_partial_return_units q WHERE q.shop_id=NEW.shop_id AND q.partial_return_id=NEW.partial_return_id AND q.invoice_line_id=NEW.invoice_line_id AND q.xmin::text=pg_current_xact_id()::text;
 SELECT count(*) FILTER(WHERE e.event_type='RETURNED'),count(*) FILTER(WHERE e.event_type='RESTOCKED'),count(*) FILTER(WHERE e.event_type='RELEASED')
 INTO event_received,event_restocked,event_released FROM public.electronics_serial_events e
 JOIN public.electronics_serial_partial_return_units q ON q.shop_id=e.shop_id AND q.unit_id=e.unit_id AND q.partial_return_id=e.order_partial_return_id AND q.invoice_line_id=e.invoice_line_id AND q.actor_user_id=e.actor_user_id
 JOIN public.electronics_serial_units u ON u.shop_id=e.shop_id AND u.id=e.unit_id
 WHERE q.shop_id=NEW.shop_id AND q.partial_return_id=NEW.partial_return_id AND q.invoice_line_id=NEW.invoice_line_id
 AND q.xmin::text=pg_current_xact_id()::text AND e.xmin::text=pg_current_xact_id()::text
 AND ((q.action='RECEIVED' AND e.event_type='RETURNED' AND ((NEW.restockable AND NOT(q.unit_id=ANY(coalesce(NEW.damaged_unit_ids,'{}'))) AND u.state='AVAILABLE' AND u.invoice_line_id IS NULL) OR ((NOT NEW.restockable OR q.unit_id=ANY(NEW.damaged_unit_ids)) AND u.state='RETURN_NONSTOCK' AND u.invoice_line_id=q.invoice_line_id AND u.handover_line_id=q.handover_line_id)))
 OR (q.action='RECEIVED' AND e.event_type='RESTOCKED' AND NEW.restockable AND NOT(q.unit_id=ANY(coalesce(NEW.damaged_unit_ids,'{}'))) AND u.state='AVAILABLE' AND u.invoice_line_id IS NULL)
 OR (q.action='RELEASED' AND e.event_type='RELEASED' AND u.state='AVAILABLE' AND u.invoice_line_id IS NULL));
 IF received_count<>NEW.received_quantity*factor OR released_count<>NEW.released_pieces OR event_received<>received_count OR event_released<>released_count OR event_restocked<>NEW.restocked_pieces
 THEN RAISE EXCEPTION 'SERIAL_PARTIAL_EXACT_EVIDENCE_REQUIRED' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $complete$;

CREATE FUNCTION public.g16_partial_mixed_return_complete() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog,public AS $mixed$
 BEGIN
 IF NEW.damaged_unit_ids IS NOT NULL AND (
  cardinality(NEW.damaged_unit_ids)<>(SELECT count(DISTINCT q.unit_id) FROM public.electronics_serial_partial_return_units q
   JOIN public.electronics_serial_units u ON u.shop_id=q.shop_id AND u.id=q.unit_id
   JOIN public.electronics_serial_events e ON e.shop_id=q.shop_id AND e.unit_id=q.unit_id AND e.invoice_line_id=q.invoice_line_id AND e.order_partial_return_id=q.partial_return_id AND e.event_type='RETURNED' AND e.actor_user_id=q.actor_user_id
   WHERE q.shop_id=NEW.shop_id AND q.partial_return_id=NEW.partial_return_id AND q.invoice_line_id=NEW.invoice_line_id AND q.action='RECEIVED' AND q.unit_id=ANY(NEW.damaged_unit_ids)
   AND u.state='RETURN_NONSTOCK' AND u.invoice_line_id=NEW.invoice_line_id AND e.xmin::text=pg_current_xact_id()::text)
  OR NEW.restocked_pieces<>(SELECT count(DISTINCT q.unit_id) FROM public.electronics_serial_partial_return_units q
   JOIN public.electronics_serial_units u ON u.shop_id=q.shop_id AND u.id=q.unit_id
   JOIN public.electronics_serial_events e ON e.shop_id=q.shop_id AND e.unit_id=q.unit_id AND e.invoice_line_id=q.invoice_line_id AND e.order_partial_return_id=q.partial_return_id AND e.event_type='RESTOCKED' AND e.actor_user_id=q.actor_user_id
   WHERE q.shop_id=NEW.shop_id AND q.partial_return_id=NEW.partial_return_id AND q.invoice_line_id=NEW.invoice_line_id AND q.action='RECEIVED' AND NOT(q.unit_id=ANY(NEW.damaged_unit_ids))
    AND u.state='AVAILABLE' AND u.invoice_line_id IS NULL AND e.xmin::text=pg_current_xact_id()::text))
 THEN RAISE EXCEPTION 'SERIAL_PARTIAL_MIXED_INCOMPLETE' USING ERRCODE='23514'; END IF;
 RETURN NULL;
 END $mixed$;
 REVOKE ALL ON FUNCTION public.g16_partial_mixed_return_complete() FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
 CREATE CONSTRAINT TRIGGER g16_partial_mixed_return_complete AFTER INSERT ON public.invoice_order_partial_return_lines DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.g16_partial_mixed_return_complete();

