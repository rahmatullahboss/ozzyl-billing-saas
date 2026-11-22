-- Agent A QA-only successor to A00 immediate damaged pack refund (candidate 67).
-- Same immutable refund record, one reversal for the intact partition only.
-- Keep legacy all-damaged rows compatible. serial_unit_ids remains the exact
-- restored IDs for positive stock movements; mixed damaged IDs are separate
-- evidence in the same original refund row, never a second stock ledger.
ALTER TABLE public.g16_immediate_refund_lines
 ADD COLUMN damaged_unit_ids uuid[],
 DROP CONSTRAINT g16_immediate_refund_condition,
 ADD CONSTRAINT g16_immediate_refund_condition CHECK(
   (reversal_movement_id IS NOT NULL AND damaged_serial_keys IS NULL AND damaged_unit_ids IS NULL)
   OR (reversal_movement_id IS NULL AND damaged_serial_keys IS NOT NULL AND damaged_unit_ids IS NULL
      AND cardinality(damaged_serial_keys)=cardinality(serial_unit_ids)
      AND cardinality(serial_unit_ids) BETWEEN 1 AND 500)
   OR (reversal_movement_id IS NOT NULL AND damaged_serial_keys IS NOT NULL AND damaged_unit_ids IS NOT NULL
      AND cardinality(serial_unit_ids)>0 AND cardinality(damaged_unit_ids) BETWEEN 1 AND 500
      AND cardinality(damaged_unit_ids)=cardinality(damaged_serial_keys)
      AND NOT (serial_unit_ids&&damaged_unit_ids)));

CREATE OR REPLACE FUNCTION public.g16_immediate_damaged_refund_member(p_shop uuid,p_line uuid,p_unit uuid,p_same_tx boolean)
 RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,public AS $proof$
 SELECT EXISTS(
  SELECT 1 FROM public.g16_immediate_refund_lines q
  JOIN public.refund_records r ON r.shop_id=q.shop_id AND r.id=q.refund_id
  JOIN public.invoice_lines l ON l.shop_id=q.shop_id AND l.id=q.invoice_line_id AND l.invoice_id=r.invoice_id
  JOIN public.invoices i ON i.shop_id=l.shop_id AND i.id=l.invoice_id
  JOIN public.stock_movements s ON s.shop_id=q.shop_id AND s.id=q.sale_movement_id AND s.invoice_line_id=l.id
  JOIN public.electronics_serial_pack_invoice_groups g ON g.shop_id=l.shop_id AND g.invoice_line_id=l.id AND g.source_kind='SALE' AND g.product_id=l.product_id
  JOIN public.electronics_serial_units u ON u.shop_id=g.shop_id AND u.id=p_unit AND u.id=ANY(g.unit_ids) AND u.product_id=g.product_id
  WHERE q.shop_id=p_shop AND q.invoice_line_id=p_line AND p_unit=ANY(COALESCE(q.damaged_unit_ids,q.serial_unit_ids))
    AND q.damaged_serial_keys IS NOT NULL AND (q.reversal_movement_id IS NULL OR q.damaged_unit_ids IS NOT NULL)
    AND q.location_id=l.source_location_id AND g.location_id=q.location_id AND s.location_id=q.location_id
    AND s.kind='SALE' AND s.delta_pieces=-(cardinality(q.serial_unit_ids)+COALESCE(cardinality(q.damaged_unit_ids),0)) AND s.actor_user_id=i.cashier_user_id
    AND q.actor_user_id=r.actor_user_id AND r.partial_return_id IS NULL AND NOT i.tracked_order
    AND r.amount_minor=i.paid_minor AND i.paid_minor=i.total_minor AND u.serial_key=ANY(q.damaged_serial_keys)
    AND (NOT p_same_tx OR (q.xmin::text=pg_current_xact_id()::text AND r.xmin::text=pg_current_xact_id()::text))
 );
$proof$;

CREATE OR REPLACE FUNCTION public.g16_restore_original_immediate_refund(p_shop uuid,p_invoice uuid,p_refund uuid,p_actor uuid,p_session text,p_epoch bigint,p_shift uuid,p_received jsonb)
 RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $refund$
DECLARE i record; r record; l record; p record; s record; sale record; g record; v_unit record; item jsonb;
 v_branch uuid; v_move uuid; v_pieces bigint; v_physical bigint; v_reserved bigint; v_transit bigint; v_claimed bigint;
 v_serial boolean; v_damaged boolean; v_mixed boolean; v_damaged_units uuid[]; v_restore bigint; v_groups uuid[]; v_keys text[]; v_units uuid[]; v_expected uuid[]; v_count integer:=0; v_selected integer:=0;
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM NULLIF(current_setting('app.shop_id',true),'')::uuid THEN RAISE EXCEPTION 'G16_IMMEDIATE_REFUND_PRINCIPAL_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,'OWNER',true);
 PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' AND epoch=p_epoch FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_IMMEDIATE_REFUND_EPOCH_CHANGED' USING ERRCODE='42501'; END IF;
 SELECT * INTO i FROM public.invoices WHERE shop_id=p_shop AND id=p_invoice FOR UPDATE;
 IF NOT FOUND OR i.tracked_order OR i.status<>'POSTED' OR i.issue_branch_id IS NULL OR i.total_minor<=0 OR i.total_minor<>i.paid_minor
 THEN RAISE EXCEPTION 'G16_IMMEDIATE_REFUND_INVOICE_INVALID' USING ERRCODE='23514'; END IF;
 SELECT * INTO r FROM public.refund_records WHERE shop_id=p_shop AND invoice_id=p_invoice AND id=p_refund AND partial_return_id IS NULL AND xmin::text=pg_current_xact_id()::text;
 IF NOT FOUND OR r.actor_user_id<>p_actor OR r.original_cashier_user_id<>i.cashier_user_id OR r.amount_minor<>i.paid_minor OR r.refund_branch_id IS NULL OR
  (SELECT count(*) FROM public.refund_records WHERE shop_id=p_shop AND invoice_id=p_invoice)<>1
 THEN RAISE EXCEPTION 'G16_IMMEDIATE_REFUND_HEADER_INVALID' USING ERRCODE='23514'; END IF;
 PERFORM public.g16_lock_active_branch(p_shop,r.refund_branch_id,p_actor,'OWNER');
 IF (r.method='CASH' AND (p_shift IS NULL OR NOT EXISTS(SELECT 1 FROM public.cash_shifts sh WHERE sh.shop_id=p_shop AND sh.id=p_shift AND sh.status='OPEN' AND sh.branch_id=r.refund_branch_id))) OR (r.method<>'CASH' AND p_shift IS NOT NULL)
 THEN RAISE EXCEPTION 'G16_IMMEDIATE_REFUND_SHIFT_INVALID' USING ERRCODE='23514'; END IF;
 IF (SELECT COALESCE(sum(amount_minor),0) FROM public.invoice_payments WHERE shop_id=p_shop AND invoice_id=p_invoice)<>i.paid_minor
 OR EXISTS(SELECT 1 FROM public.invoice_payments WHERE shop_id=p_shop AND invoice_id=p_invoice AND collected_branch_id IS NULL)
 OR (SELECT COALESCE(sum(total_minor),0) FROM public.invoice_lines WHERE shop_id=p_shop AND invoice_id=p_invoice)-i.discount_minor<>i.total_minor
 OR EXISTS(SELECT 1 FROM public.invoice_handovers WHERE shop_id=p_shop AND invoice_id=p_invoice)
 OR EXISTS(SELECT 1 FROM public.invoice_order_returns WHERE shop_id=p_shop AND invoice_id=p_invoice)
 OR EXISTS(SELECT 1 FROM public.invoice_order_partial_returns WHERE shop_id=p_shop AND invoice_id=p_invoice)
 OR jsonb_typeof(p_received) IS DISTINCT FROM 'array' OR jsonb_array_length(p_received)>50
 OR (SELECT count(DISTINCT x->>'invoiceLineId') FROM jsonb_array_elements(p_received) x)<>jsonb_array_length(p_received)
 THEN RAISE EXCEPTION 'G16_IMMEDIATE_REFUND_HISTORY_INVALID' USING ERRCODE='23514'; END IF;
 FOR l IN SELECT * FROM public.invoice_lines WHERE shop_id=p_shop AND invoice_id=p_invoice ORDER BY product_id,id FOR UPDATE LOOP
  IF l.product_id IS NULL OR l.source_location_id IS NULL OR l.unit_code<>'PCS' OR l.bundle_base_factor IS NOT NULL OR l.scale_base_units IS NOT NULL OR l.reserved_pieces<>0
  THEN RAISE EXCEPTION 'G16_IMMEDIATE_REFUND_LINE_UNSUPPORTED' USING ERRCODE='23514'; END IF;
  SELECT * INTO p FROM public.catalog_products WHERE shop_id=p_shop AND id=l.product_id FOR UPDATE;
  IF NOT FOUND OR NOT p.active OR NOT p.track_stock OR p.unit_code<>'PCS'
   OR EXISTS(SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=p_shop AND product_id=p.id)
   OR EXISTS(SELECT 1 FROM public.product_pack_allocations WHERE shop_id=p_shop AND product_id=p.id)
  THEN RAISE EXCEPTION 'G16_IMMEDIATE_REFUND_PRODUCT_UNSUPPORTED' USING ERRCODE='23514'; END IF;
  v_pieces:=l.quantity*COALESCE(l.selling_factor,1);
  IF v_pieces NOT BETWEEN 1 AND 1000000000 OR v_pieces<>l.quantity*COALESCE(l.selling_factor,1)
   OR (l.selling_unit_id IS NOT NULL AND l.base_stock_units IS DISTINCT FROM v_pieces)
  THEN RAISE EXCEPTION 'G16_IMMEDIATE_REFUND_FACTOR_INVALID' USING ERRCODE='23514'; END IF;
  SELECT * INTO sale FROM public.stock_movements WHERE shop_id=p_shop AND invoice_line_id=l.id AND kind='SALE' AND handover_line_id IS NULL;
  IF NOT FOUND OR sale.delta_pieces<>-v_pieces OR sale.product_id<>p.id OR sale.location_id IS DISTINCT FROM l.source_location_id OR sale.actor_user_id<>i.cashier_user_id
   OR (SELECT count(*) FROM public.stock_movements WHERE shop_id=p_shop AND invoice_line_id=l.id)<>1
   OR NOT EXISTS(SELECT 1 FROM public.location_stock_events e WHERE e.shop_id=p_shop AND e.source_kind='SALE' AND e.source_id=l.id AND e.product_id=p.id AND e.location_id=l.source_location_id AND e.delta_physical_base=sale.delta_pieces AND e.delta_reserved_base=0 AND e.actor_user_id=sale.actor_user_id)
  THEN RAISE EXCEPTION 'G16_IMMEDIATE_REFUND_ORIGINAL_SALE_INVALID' USING ERRCODE='23514'; END IF;
  SELECT branch_id INTO v_branch FROM public.inventory_locations WHERE shop_id=p_shop AND id=l.source_location_id AND kind='SALEABLE' AND active FOR SHARE;
  IF NOT FOUND OR v_branch IS DISTINCT FROM i.issue_branch_id THEN RAISE EXCEPTION 'G16_IMMEDIATE_REFUND_LOCATION_INVALID' USING ERRCODE='23514'; END IF;
  PERFORM public.g16_lock_active_branch(p_shop,v_branch,p_actor,'OWNER');
  SELECT * INTO s FROM public.location_stock WHERE shop_id=p_shop AND location_id=l.source_location_id AND product_id=p.id FOR UPDATE;
  IF NOT FOUND OR p.stock_on_hand+v_pieces>1000000000 THEN RAISE EXCEPTION 'G16_IMMEDIATE_REFUND_STOCK_INVALID' USING ERRCODE='23514'; END IF;
  SELECT COALESCE(sum(physical_base),0),COALESCE(sum(reserved_base),0) INTO v_physical,v_reserved FROM public.location_stock WHERE shop_id=p_shop AND product_id=p.id;
  SELECT COALESCE(sum(dispatched_base-accepted_base-quarantined_base-lost_base-return_received_base),0) INTO v_transit FROM public.branch_transfer_lines WHERE shop_id=p_shop AND product_id=p.id;
  SELECT COALESCE(sum(reserved_base),0) INTO v_claimed FROM public.line_location_reservations WHERE shop_id=p_shop AND product_id=p.id;
  IF v_transit<0 OR v_physical+v_transit<>p.stock_on_hand OR v_reserved<>p.reserved_pieces OR v_claimed<>p.reserved_pieces THEN RAISE EXCEPTION 'G16_IMMEDIATE_REFUND_CONSERVATION_INVALID' USING ERRCODE='23514'; END IF;
  v_serial:=EXISTS(SELECT 1 FROM public.electronics_product_profiles WHERE shop_id=p_shop AND product_id=p.id AND serial_tracking_enabled);
  IF NOT v_serial AND EXISTS(SELECT 1 FROM public.electronics_serial_units WHERE shop_id=p_shop AND product_id=p.id) THEN RAISE EXCEPTION 'G16_IMMEDIATE_REFUND_PROFILE_MISMATCH' USING ERRCODE='23514'; END IF;
  SELECT x INTO item FROM jsonb_array_elements(p_received) x WHERE x->>'invoiceLineId'=l.id::text;
  v_units:='{}'; v_keys:='{}'; v_damaged_units:='{}'; v_damaged:=false; v_mixed:=false; v_restore:=v_pieces;
  IF item IS NULL OR item->'inspected' IS DISTINCT FROM 'true'::jsonb OR item->>'returnLocationId' IS DISTINCT FROM l.source_location_id::text THEN RAISE EXCEPTION 'G16_IMMEDIATE_REFUND_INSPECTION_REQUIRED' USING ERRCODE='23514'; END IF;
  v_damaged:=item ? 'damagedPackSerialNumbers';
   v_mixed:=v_damaged AND item->'intactSealsInspected' IS NOT DISTINCT FROM 'true'::jsonb;
  v_selected:=v_selected+1;
  IF v_serial THEN
   PERFORM public.g16_serial_assert_custody_conservation(p_shop,p.id);
   IF EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups WHERE shop_id=p_shop AND invoice_line_id=l.id) THEN
    IF item ? 'serialNumbers' OR (NOT v_damaged AND item->'intactSealsInspected' IS DISTINCT FROM 'true'::jsonb)
    OR (v_damaged AND (NOT v_mixed AND item ? 'intactSealsInspected' OR jsonb_typeof(item->'damagedPackSerialNumbers') IS DISTINCT FROM 'array'))
    THEN RAISE EXCEPTION 'G16_IMMEDIATE_REFUND_SEAL_REQUIRED' USING ERRCODE='23514'; END IF;
    IF v_damaged THEN
      SELECT coalesce(array_agg(upper(btrim(x)) ORDER BY upper(btrim(x))),'{}') INTO v_keys FROM jsonb_array_elements_text(item->'damagedPackSerialNumbers') x;
      IF (NOT v_mixed AND cardinality(v_keys)<>v_pieces) OR (v_mixed AND cardinality(v_keys) NOT BETWEEN 1 AND v_pieces-1) OR cardinality(v_keys)>500 OR cardinality(v_keys)<>(SELECT count(DISTINCT x) FROM unnest(v_keys) x)
      THEN RAISE EXCEPTION 'G16_IMMEDIATE_REFUND_DAMAGED_EXACT_SERIALS_REQUIRED' USING ERRCODE='23514'; END IF;
    END IF;
    SELECT COALESCE(array_agg(x::uuid ORDER BY x::uuid),'{}') INTO v_groups FROM jsonb_array_elements_text(COALESCE(item->'physicalPackIds','[]')) x;
    SELECT array_agg(container_id ORDER BY container_id) INTO v_expected FROM public.electronics_serial_pack_invoice_groups WHERE shop_id=p_shop AND invoice_line_id=l.id;
    IF v_groups IS DISTINCT FROM v_expected OR cardinality(v_groups)<>l.quantity THEN RAISE EXCEPTION 'G16_IMMEDIATE_REFUND_EXACT_PACKS_REQUIRED' USING ERRCODE='23514'; END IF;
    FOR g IN SELECT * FROM public.electronics_serial_pack_invoice_groups WHERE shop_id=p_shop AND invoice_line_id=l.id ORDER BY container_id LOOP
     IF g.source_kind<>'SALE' OR g.product_id<>p.id OR g.location_id<>l.source_location_id OR g.selling_factor<>l.selling_factor OR g.unit_ids&&v_units
      OR NOT EXISTS(SELECT 1 FROM public.electronics_serial_pack_containers c WHERE c.shop_id=p_shop AND c.id=g.container_id AND c.state='SEALED' AND c.parent_carton_id IS NULL)
      OR (SELECT count(*) FROM public.electronics_serial_units u JOIN public.electronics_serial_pack_memberships m ON m.shop_id=u.shop_id AND m.unit_id=u.id AND m.product_id=u.product_id AND m.receipt_line_id=u.receipt_line_id
       WHERE u.shop_id=p_shop AND u.id=ANY(g.unit_ids) AND u.invoice_line_id=l.id AND u.state='DELIVERED' AND u.handover_line_id IS NULL AND u.custody_phase IN ('ORIGIN','AT_LOCATION') AND coalesce(u.custody_location_id,m.location_id)=l.source_location_id AND m.location_id=l.source_location_id AND m.box_id=ANY(g.box_ids))<>g.selling_factor
     THEN RAISE EXCEPTION 'G16_IMMEDIATE_REFUND_PACK_CUSTODY_INVALID' USING ERRCODE='23514'; END IF;
     IF v_damaged THEN
       IF g.serial_keys <@ v_keys THEN v_damaged_units:=v_damaged_units||g.unit_ids;
       ELSIF NOT v_mixed OR g.serial_keys&&v_keys THEN RAISE EXCEPTION 'G16_IMMEDIATE_REFUND_DAMAGED_EXACT_SERIALS_REQUIRED' USING ERRCODE='23514'; END IF;
      END IF;
     v_units:=v_units||g.unit_ids;
    END LOOP;
    IF v_damaged AND cardinality(v_damaged_units)<>cardinality(v_keys) THEN RAISE EXCEPTION 'G16_IMMEDIATE_REFUND_DAMAGED_EXACT_SERIALS_REQUIRED' USING ERRCODE='23514'; END IF;
   ELSE
    IF item ?| ARRAY['physicalPackIds','intactSealsInspected','damagedPackSerialNumbers'] OR COALESCE(l.selling_factor,1)<>1 THEN RAISE EXCEPTION 'G16_IMMEDIATE_REFUND_LOOSE_ONLY' USING ERRCODE='23514'; END IF;
    SELECT COALESCE(array_agg(upper(btrim(x))),'{}') INTO v_keys FROM jsonb_array_elements_text(COALESCE(item->'serialNumbers','[]')) x;
    SELECT COALESCE(array_agg(u.id ORDER BY u.id),'{}') INTO v_units FROM public.electronics_serial_units u JOIN public.electronics_serial_pack_memberships m ON m.shop_id=u.shop_id AND m.unit_id=u.id AND m.product_id=u.product_id AND m.receipt_line_id=u.receipt_line_id
    WHERE u.shop_id=p_shop AND u.invoice_line_id=l.id AND u.product_id=p.id AND u.serial_key=ANY(v_keys) AND u.state='DELIVERED' AND u.handover_line_id IS NULL AND m.box_id IS NULL AND u.custody_phase IN('ORIGIN','AT_LOCATION') AND COALESCE(u.custody_location_id,m.location_id)=l.source_location_id;
    IF cardinality(v_keys)<>v_pieces THEN RAISE EXCEPTION 'G16_IMMEDIATE_REFUND_EXACT_SERIALS_REQUIRED' USING ERRCODE='23514'; END IF;
   END IF;
   IF cardinality(v_units)<>v_pieces OR (SELECT count(*) FROM public.electronics_serial_units WHERE shop_id=p_shop AND invoice_line_id=l.id)<>v_pieces
    OR EXISTS(SELECT 1 FROM unnest(v_units) x WHERE NOT EXISTS(SELECT 1 FROM public.electronics_serial_events ev WHERE ev.shop_id=p_shop AND ev.unit_id=x AND ev.invoice_line_id=l.id AND ev.event_type='DELIVERED' AND ev.handover_line_id IS NULL AND ev.actor_user_id=i.cashier_user_id))
   THEN RAISE EXCEPTION 'G16_IMMEDIATE_REFUND_ORIGINAL_SERIALS_INVALID' USING ERRCODE='23514'; END IF;
   PERFORM 1 FROM public.electronics_serial_units WHERE shop_id=p_shop AND id=ANY(v_units) ORDER BY id FOR UPDATE;
  ELSIF item ?| ARRAY['physicalPackIds','intactSealsInspected','serialNumbers','damagedPackSerialNumbers'] THEN RAISE EXCEPTION 'G16_IMMEDIATE_REFUND_UNTRACKED_EVIDENCE' USING ERRCODE='23514';
  END IF;
  IF v_damaged AND NOT v_mixed THEN
   INSERT INTO public.g16_immediate_refund_lines(shop_id,refund_id,invoice_line_id,sale_movement_id,reversal_movement_id,actor_user_id,location_id,serial_unit_ids,damaged_serial_keys)
    VALUES(p_shop,p_refund,l.id,sale.id,NULL,p_actor,l.source_location_id,v_units,v_keys);
   FOR v_unit IN SELECT id FROM public.electronics_serial_units WHERE shop_id=p_shop AND id=ANY(v_units) ORDER BY id LOOP
    UPDATE public.electronics_serial_units SET state='RETURN_NONSTOCK' WHERE shop_id=p_shop AND id=v_unit.id AND invoice_line_id=l.id AND state='DELIVERED';
    IF NOT FOUND THEN RAISE EXCEPTION 'G16_IMMEDIATE_REFUND_SERIAL_RACE' USING ERRCODE='23514'; END IF;
    INSERT INTO public.electronics_serial_events(shop_id,unit_id,event_type,invoice_line_id,actor_user_id,note)
    VALUES(p_shop,v_unit.id,'RETURNED',l.id,p_actor,'Original immediate damaged pack witnessed nonstock receipt');
   END LOOP;
   PERFORM public.g16_serial_assert_custody_conservation(p_shop,p.id);
   v_count:=v_count+1;
   CONTINUE;
  END IF;
  IF v_mixed THEN
   SELECT array_agg(x ORDER BY x) INTO v_units FROM unnest(v_units) x WHERE NOT x=ANY(v_damaged_units);
   v_restore:=cardinality(v_units);
   IF v_restore IS NULL OR v_restore<1 OR v_restore+cardinality(v_damaged_units)<>v_pieces THEN RAISE EXCEPTION 'G16_IMMEDIATE_MIXED_REFUND_PARTITION_INVALID' USING ERRCODE='23514'; END IF;
  END IF;
  UPDATE public.location_stock SET physical_base=physical_base+v_restore,revision=revision+1 WHERE shop_id=p_shop AND product_id=p.id AND location_id=l.source_location_id;
  UPDATE public.catalog_products SET stock_on_hand=stock_on_hand+v_restore,updated_at=now() WHERE shop_id=p_shop AND id=p.id;
  INSERT INTO public.stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason,invoice_line_id,reverses_id,location_id)
   VALUES(p_shop,p.id,p_actor,'REFUND',v_restore,p.stock_on_hand,p.stock_on_hand+v_restore,'Inspected original immediate sale refund',l.id,sale.id,l.source_location_id) RETURNING id INTO v_move;
  INSERT INTO public.g16_immediate_refund_lines(shop_id,refund_id,invoice_line_id,sale_movement_id,reversal_movement_id,actor_user_id,location_id,serial_unit_ids,damaged_serial_keys,damaged_unit_ids)
   VALUES(p_shop,p_refund,l.id,sale.id,v_move,p_actor,l.source_location_id,v_units,CASE WHEN v_mixed THEN v_keys END,CASE WHEN v_mixed THEN v_damaged_units END);
  INSERT INTO public.location_stock_events(shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id)
   VALUES(p_shop,l.source_location_id,p.id,'RETURN',v_move,s.physical_base,v_restore,s.physical_base+v_restore,s.reserved_base,0,s.reserved_base,p_actor);
  IF v_serial THEN
   FOR v_unit IN SELECT id FROM public.electronics_serial_units WHERE shop_id=p_shop AND id=ANY(v_units) ORDER BY id LOOP
    UPDATE public.electronics_serial_units SET state='RETURN_QUARANTINE' WHERE shop_id=p_shop AND id=v_unit.id AND invoice_line_id=l.id AND state='DELIVERED';
    IF NOT FOUND THEN RAISE EXCEPTION 'G16_IMMEDIATE_REFUND_SERIAL_RACE' USING ERRCODE='23514'; END IF;
    INSERT INTO public.electronics_serial_events(shop_id,unit_id,event_type,invoice_line_id,actor_user_id,note) VALUES(p_shop,v_unit.id,'RETURNED',l.id,p_actor,'Original immediate refund inspection');
    UPDATE public.electronics_serial_units SET state='AVAILABLE',invoice_line_id=NULL,handover_line_id=NULL WHERE shop_id=p_shop AND id=v_unit.id AND state='RETURN_QUARANTINE' AND invoice_line_id=l.id;
    IF NOT FOUND THEN RAISE EXCEPTION 'G16_IMMEDIATE_REFUND_SERIAL_RACE' USING ERRCODE='23514'; END IF;
    INSERT INTO public.electronics_serial_events(shop_id,unit_id,event_type,invoice_line_id,actor_user_id,note) VALUES(p_shop,v_unit.id,'RESTOCKED',l.id,p_actor,'Original immediate refund restock');
   END LOOP;
   IF v_mixed THEN
    FOR v_unit IN SELECT id FROM public.electronics_serial_units WHERE shop_id=p_shop AND id=ANY(v_damaged_units) ORDER BY id LOOP
     UPDATE public.electronics_serial_units SET state='RETURN_NONSTOCK' WHERE shop_id=p_shop AND id=v_unit.id AND invoice_line_id=l.id AND state='DELIVERED';
     IF NOT FOUND THEN RAISE EXCEPTION 'G16_IMMEDIATE_REFUND_SERIAL_RACE' USING ERRCODE='23514'; END IF;
     INSERT INTO public.electronics_serial_events(shop_id,unit_id,event_type,invoice_line_id,actor_user_id,note)
      VALUES(p_shop,v_unit.id,'RETURNED',l.id,p_actor,'Original immediate mixed damaged pack witnessed nonstock receipt');
    END LOOP;
   END IF;
   PERFORM public.g16_serial_assert_custody_conservation(p_shop,p.id);
  END IF;
  v_count:=v_count+1;
 END LOOP;
 IF v_count=0 OR v_selected<>jsonb_array_length(p_received) THEN RAISE EXCEPTION 'G16_IMMEDIATE_REFUND_LINES_INVALID' USING ERRCODE='23514'; END IF;
 RETURN v_count;
END $refund$;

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
 WHERE q.shop_id=NEW.shop_id AND q.unit_id=NEW.id AND q.invoice_line_id=OLD.invoice_line_id AND q.handover_line_id=OLD.handover_line_id AND q.action='RECEIVED' AND q.actor_user_id=r.actor_user_id AND NEW.id=ANY(pgp.unit_ids) AND l.inspected AND NOT l.restockable AND l.restocked_pieces=0 AND q.xmin::text=pg_current_xact_id()::text AND l.xmin::text=pg_current_xact_id()::text AND r.xmin::text=pg_current_xact_id()::text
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

CREATE OR REPLACE FUNCTION public.g16_immediate_refund_complete() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $complete$
BEGIN
 IF EXISTS(SELECT 1 FROM public.g16_shop_authority WHERE shop_id=NEW.shop_id AND mode='ACTIVE') AND EXISTS(SELECT 1 FROM public.invoices i WHERE i.shop_id=NEW.shop_id AND i.id=NEW.invoice_id AND NOT i.tracked_order)
 AND (NOT EXISTS(SELECT 1 FROM public.invoices i WHERE i.shop_id=NEW.shop_id AND i.id=NEW.invoice_id AND i.status='REFUNDED' AND i.paid_minor=i.total_minor AND i.total_minor=NEW.amount_minor)
 OR NOT EXISTS(SELECT 1 FROM public.g16_immediate_refund_lines q WHERE q.shop_id=NEW.shop_id AND q.refund_id=NEW.id)
 OR EXISTS(SELECT 1 FROM public.invoice_lines l WHERE l.shop_id=NEW.shop_id AND l.invoice_id=NEW.invoice_id AND NOT EXISTS(SELECT 1 FROM public.g16_immediate_refund_lines q JOIN public.stock_movements m ON m.shop_id=q.shop_id AND m.id=q.reversal_movement_id JOIN public.location_stock_events e ON e.shop_id=m.shop_id AND e.source_kind='RETURN' AND e.source_id=m.id AND e.location_id=q.location_id WHERE q.shop_id=l.shop_id AND q.refund_id=NEW.id AND q.invoice_line_id=l.id AND q.actor_user_id=NEW.actor_user_id AND q.xmin::text=pg_current_xact_id()::text AND m.reverses_id=q.sale_movement_id AND m.kind='REFUND' AND m.actor_user_id=NEW.actor_user_id AND e.actor_user_id=NEW.actor_user_id AND e.delta_physical_base=m.delta_pieces)
 AND NOT EXISTS(SELECT 1 FROM public.g16_immediate_refund_lines q JOIN public.stock_movements sale ON sale.shop_id=q.shop_id AND sale.id=q.sale_movement_id
 WHERE q.shop_id=l.shop_id AND q.refund_id=NEW.id AND q.invoice_line_id=l.id AND q.actor_user_id=NEW.actor_user_id
 AND q.xmin::text=pg_current_xact_id()::text AND q.reversal_movement_id IS NULL AND q.damaged_serial_keys IS NOT NULL
 AND sale.kind='SALE' AND sale.invoice_line_id=l.id AND sale.product_id=l.product_id AND sale.location_id=l.source_location_id
 AND cardinality(q.serial_unit_ids)=-sale.delta_pieces
 AND NOT EXISTS(SELECT 1 FROM public.stock_movements sm WHERE sm.shop_id=q.shop_id AND sm.reverses_id=sale.id)
 AND cardinality(q.serial_unit_ids)=(SELECT count(*) FROM public.electronics_serial_units u JOIN public.electronics_serial_events ev ON ev.shop_id=u.shop_id AND ev.unit_id=u.id
 WHERE u.shop_id=q.shop_id AND u.id=ANY(q.serial_unit_ids) AND u.invoice_line_id=l.id AND u.state='RETURN_NONSTOCK' AND u.handover_line_id IS NULL
 AND ev.event_type='RETURNED' AND ev.invoice_line_id=l.id AND ev.handover_line_id IS NULL AND ev.actor_user_id=q.actor_user_id AND ev.xmin::text=pg_current_xact_id()::text))))
 THEN RAISE EXCEPTION 'G16_IMMEDIATE_REFUND_INCOMPLETE' USING ERRCODE='23514'; END IF;
 -- Mixed receipts must prove the exact damaged partition in addition to the
 -- existing same-transaction positive stock restoration evidence.
 IF EXISTS(SELECT 1 FROM public.g16_immediate_refund_lines q
   JOIN public.stock_movements sale ON sale.shop_id=q.shop_id AND sale.id=q.sale_movement_id
   JOIN public.stock_movements restock ON restock.shop_id=q.shop_id AND restock.id=q.reversal_movement_id
   WHERE q.shop_id=NEW.shop_id AND q.refund_id=NEW.id AND q.damaged_unit_ids IS NOT NULL
   AND (q.actor_user_id<>NEW.actor_user_id OR q.xmin::text<>pg_current_xact_id()::text
    OR sale.kind<>'SALE' OR sale.invoice_line_id<>q.invoice_line_id
    OR restock.kind<>'REFUND' OR restock.reverses_id<>sale.id OR restock.invoice_line_id<>q.invoice_line_id
    OR restock.delta_pieces<>cardinality(q.serial_unit_ids)
    OR sale.delta_pieces<>-cardinality(q.serial_unit_ids)-cardinality(q.damaged_unit_ids)
    OR (SELECT count(DISTINCT u.id) FROM public.electronics_serial_units u
       JOIN public.electronics_serial_events ev ON ev.shop_id=u.shop_id AND ev.unit_id=u.id
       WHERE u.shop_id=q.shop_id AND u.id=ANY(q.damaged_unit_ids)
       AND u.state='RETURN_NONSTOCK' AND u.invoice_line_id=q.invoice_line_id AND u.handover_line_id IS NULL
       AND ev.event_type='RETURNED' AND ev.invoice_line_id=q.invoice_line_id AND ev.handover_line_id IS NULL
       AND ev.actor_user_id=q.actor_user_id AND ev.xmin::text=pg_current_xact_id()::text
       AND u.serial_key=ANY(q.damaged_serial_keys)
       AND EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups g
         WHERE g.shop_id=q.shop_id AND g.invoice_line_id=q.invoice_line_id AND g.source_kind='SALE'
         AND u.id=ANY(g.unit_ids) AND g.unit_ids<@q.damaged_unit_ids AND g.serial_keys<@q.damaged_serial_keys
         AND g.product_id=sale.product_id AND g.location_id=q.location_id))<>cardinality(q.damaged_unit_ids)))
 THEN RAISE EXCEPTION 'G16_IMMEDIATE_MIXED_REFUND_INCOMPLETE' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $complete$;

CREATE OR REPLACE FUNCTION public.g16_serial_nonstock_event_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $g$
BEGIN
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
    AND u.invoice_line_id=e.invoice_line_id AND NOT l.restockable AND l.restocked_pieces=0
    AND EXISTS(SELECT 1 FROM public.electronics_serial_partial_return_units q WHERE q.shop_id=e.shop_id AND q.partial_return_id=e.order_partial_return_id AND q.invoice_line_id=e.invoice_line_id AND q.unit_id=e.unit_id AND q.action='RECEIVED' AND (q.container_id IS NULL OR EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups g WHERE g.shop_id=q.shop_id AND g.invoice_line_id=q.invoice_line_id AND g.container_id=q.container_id AND q.unit_id=ANY(g.unit_ids))) AND q.actor_user_id=e.actor_user_id)))
 THEN RAISE EXCEPTION 'G16_SERIAL_NONSTOCK_EVIDENCE_DENIED' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $g$;

CREATE OR REPLACE FUNCTION public.g16_serial_nonstock_disposition(p_shop uuid,p_unit uuid,p_origin uuid,p_location uuid,p_actor uuid,p_session text,p_epoch bigint,p_action text,p_serial text,p_reference text,p_note text,p_confirmed boolean)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE u record; orig record; loc record; hold record; eid uuid; product uuid;
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 OR p_action NOT IN('HOLD','DISPOSE') OR p_confirmed IS DISTINCT FROM true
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
  AND e.event_type='RETURNED' AND NOT l.restockable AND l.restocked_pieces=0 AND EXISTS(SELECT 1 FROM public.electronics_serial_partial_return_units q WHERE q.shop_id=e.shop_id AND q.partial_return_id=e.order_partial_return_id AND q.invoice_line_id=e.invoice_line_id AND q.unit_id=e.unit_id AND q.action='RECEIVED' AND (q.container_id IS NULL OR EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups g WHERE g.shop_id=q.shop_id AND g.invoice_line_id=q.invoice_line_id AND g.container_id=q.container_id AND q.unit_id=ANY(g.unit_ids))) AND q.actor_user_id=e.actor_user_id);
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
 IF (p_action='HOLD' AND hold.id IS NOT NULL) OR (p_action='DISPOSE' AND (hold.id IS NULL OR hold.nonstock_location_id IS DISTINCT FROM p_location))
 THEN RAISE EXCEPTION 'G16_SERIAL_NONSTOCK_HOLD_MISMATCH' USING ERRCODE='23514'; END IF;
 PERFORM public.g16_serial_assert_custody_conservation(p_shop,product);
 INSERT INTO public.electronics_serial_events(shop_id,unit_id,event_type,invoice_line_id,handover_line_id,actor_user_id,note,nonstock_origin_event_id,nonstock_location_id,nonstock_reference)
 VALUES(p_shop,p_unit,CASE p_action WHEN 'HOLD' THEN 'NONSTOCK_HELD' ELSE 'NONSTOCK_DISPOSED' END,u.invoice_line_id,u.handover_line_id,p_actor,btrim(p_note),p_origin,p_location,btrim(p_reference))
 RETURNING id INTO eid;
 RETURN eid;
END $f$;
