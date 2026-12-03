-- QA-only original retail refund extension; existing refund_records and SALE reversals remain authoritative.
CREATE TABLE public.g16_immediate_refund_lines(
 shop_id uuid NOT NULL, refund_id uuid NOT NULL REFERENCES public.refund_records(id), invoice_line_id uuid NOT NULL,
 sale_movement_id uuid NOT NULL UNIQUE REFERENCES public.stock_movements(id),
 reversal_movement_id uuid NOT NULL UNIQUE REFERENCES public.stock_movements(id),
 actor_user_id uuid NOT NULL REFERENCES public.users(id), location_id uuid NOT NULL,
 serial_unit_ids uuid[] NOT NULL, recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(shop_id,refund_id,invoice_line_id),
 FOREIGN KEY(shop_id,invoice_line_id) REFERENCES public.invoice_lines(shop_id,id),
 FOREIGN KEY(shop_id,location_id) REFERENCES public.inventory_locations(shop_id,id)
);
ALTER TABLE public.g16_immediate_refund_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.g16_immediate_refund_lines FORCE ROW LEVEL SECURITY;
CREATE POLICY g16_immediate_refund_tenant ON public.g16_immediate_refund_lines USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid) WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON public.g16_immediate_refund_lines FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
GRANT SELECT ON public.g16_immediate_refund_lines TO ozzyl_app;
GRANT SELECT,INSERT ON public.g16_immediate_refund_lines TO ozzyl_g16_bill_poster;
CREATE FUNCTION public.g16_restore_original_immediate_refund(p_shop uuid,p_invoice uuid,p_refund uuid,p_actor uuid,p_session text,p_epoch bigint,p_shift uuid,p_received jsonb)
 RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $refund$
DECLARE i record; r record; l record; p record; s record; sale record; g record; v_unit record; item jsonb;
 v_branch uuid; v_move uuid; v_pieces bigint; v_physical bigint; v_reserved bigint; v_transit bigint; v_claimed bigint;
 v_serial boolean; v_groups uuid[]; v_keys text[]; v_units uuid[]; v_expected uuid[]; v_count integer:=0; v_selected integer:=0;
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
  v_units:='{}';
  IF item IS NULL OR item->'inspected' IS DISTINCT FROM 'true'::jsonb OR item->>'returnLocationId' IS DISTINCT FROM l.source_location_id::text THEN RAISE EXCEPTION 'G16_IMMEDIATE_REFUND_INSPECTION_REQUIRED' USING ERRCODE='23514'; END IF;
  v_selected:=v_selected+1;
  IF v_serial THEN
   PERFORM public.g16_serial_assert_custody_conservation(p_shop,p.id);
   IF EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups WHERE shop_id=p_shop AND invoice_line_id=l.id) THEN
    IF item->'intactSealsInspected' IS DISTINCT FROM 'true'::jsonb OR item ? 'serialNumbers' THEN RAISE EXCEPTION 'G16_IMMEDIATE_REFUND_SEAL_REQUIRED' USING ERRCODE='23514'; END IF;
    SELECT COALESCE(array_agg(x::uuid ORDER BY x::uuid),'{}') INTO v_groups FROM jsonb_array_elements_text(COALESCE(item->'physicalPackIds','[]')) x;
    SELECT array_agg(container_id ORDER BY container_id) INTO v_expected FROM public.electronics_serial_pack_invoice_groups WHERE shop_id=p_shop AND invoice_line_id=l.id;
    IF v_groups IS DISTINCT FROM v_expected OR cardinality(v_groups)<>l.quantity THEN RAISE EXCEPTION 'G16_IMMEDIATE_REFUND_EXACT_PACKS_REQUIRED' USING ERRCODE='23514'; END IF;
    FOR g IN SELECT * FROM public.electronics_serial_pack_invoice_groups WHERE shop_id=p_shop AND invoice_line_id=l.id ORDER BY container_id LOOP
     IF g.source_kind<>'SALE' OR g.product_id<>p.id OR g.location_id<>l.source_location_id OR g.selling_factor<>l.selling_factor OR g.unit_ids&&v_units
      OR NOT EXISTS(SELECT 1 FROM public.electronics_serial_pack_containers c WHERE c.shop_id=p_shop AND c.id=g.container_id AND c.state='SEALED' AND c.parent_carton_id IS NULL)
      OR (SELECT count(*) FROM public.electronics_serial_units u JOIN public.electronics_serial_pack_memberships m ON m.shop_id=u.shop_id AND m.unit_id=u.id AND m.product_id=u.product_id AND m.receipt_line_id=u.receipt_line_id
       WHERE u.shop_id=p_shop AND u.id=ANY(g.unit_ids) AND u.invoice_line_id=l.id AND u.state='DELIVERED' AND u.handover_line_id IS NULL AND u.custody_phase='ORIGIN' AND m.location_id=l.source_location_id AND m.box_id=ANY(g.box_ids))<>g.selling_factor
     THEN RAISE EXCEPTION 'G16_IMMEDIATE_REFUND_PACK_CUSTODY_INVALID' USING ERRCODE='23514'; END IF;
     v_units:=v_units||g.unit_ids;
    END LOOP;
   ELSE
    IF item ?| ARRAY['physicalPackIds','intactSealsInspected'] OR COALESCE(l.selling_factor,1)<>1 THEN RAISE EXCEPTION 'G16_IMMEDIATE_REFUND_LOOSE_ONLY' USING ERRCODE='23514'; END IF;
    SELECT COALESCE(array_agg(upper(btrim(x))),'{}') INTO v_keys FROM jsonb_array_elements_text(COALESCE(item->'serialNumbers','[]')) x;
    SELECT COALESCE(array_agg(u.id ORDER BY u.id),'{}') INTO v_units FROM public.electronics_serial_units u JOIN public.electronics_serial_pack_memberships m ON m.shop_id=u.shop_id AND m.unit_id=u.id AND m.product_id=u.product_id AND m.receipt_line_id=u.receipt_line_id
    WHERE u.shop_id=p_shop AND u.invoice_line_id=l.id AND u.product_id=p.id AND u.serial_key=ANY(v_keys) AND u.state='DELIVERED' AND u.handover_line_id IS NULL AND m.box_id IS NULL AND u.custody_phase IN('ORIGIN','AT_LOCATION') AND COALESCE(u.custody_location_id,m.location_id)=l.source_location_id;
    IF cardinality(v_keys)<>v_pieces THEN RAISE EXCEPTION 'G16_IMMEDIATE_REFUND_EXACT_SERIALS_REQUIRED' USING ERRCODE='23514'; END IF;
   END IF;
   IF cardinality(v_units)<>v_pieces OR (SELECT count(*) FROM public.electronics_serial_units WHERE shop_id=p_shop AND invoice_line_id=l.id)<>v_pieces
    OR EXISTS(SELECT 1 FROM unnest(v_units) x WHERE NOT EXISTS(SELECT 1 FROM public.electronics_serial_events ev WHERE ev.shop_id=p_shop AND ev.unit_id=x AND ev.invoice_line_id=l.id AND ev.event_type='DELIVERED' AND ev.handover_line_id IS NULL AND ev.actor_user_id=i.cashier_user_id))
   THEN RAISE EXCEPTION 'G16_IMMEDIATE_REFUND_ORIGINAL_SERIALS_INVALID' USING ERRCODE='23514'; END IF;
   PERFORM 1 FROM public.electronics_serial_units WHERE shop_id=p_shop AND id=ANY(v_units) ORDER BY id FOR UPDATE;
  ELSIF item ?| ARRAY['physicalPackIds','intactSealsInspected','serialNumbers'] THEN RAISE EXCEPTION 'G16_IMMEDIATE_REFUND_UNTRACKED_EVIDENCE' USING ERRCODE='23514';
  END IF;
  UPDATE public.location_stock SET physical_base=physical_base+v_pieces,revision=revision+1 WHERE shop_id=p_shop AND product_id=p.id AND location_id=l.source_location_id;
  UPDATE public.catalog_products SET stock_on_hand=stock_on_hand+v_pieces,updated_at=now() WHERE shop_id=p_shop AND id=p.id;
  INSERT INTO public.stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason,invoice_line_id,reverses_id,location_id)
   VALUES(p_shop,p.id,p_actor,'REFUND',v_pieces,p.stock_on_hand,p.stock_on_hand+v_pieces,'Inspected original immediate sale refund',l.id,sale.id,l.source_location_id) RETURNING id INTO v_move;
  INSERT INTO public.g16_immediate_refund_lines(shop_id,refund_id,invoice_line_id,sale_movement_id,reversal_movement_id,actor_user_id,location_id,serial_unit_ids)
   VALUES(p_shop,p_refund,l.id,sale.id,v_move,p_actor,l.source_location_id,v_units);
  INSERT INTO public.location_stock_events(shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id)
   VALUES(p_shop,l.source_location_id,p.id,'RETURN',v_move,s.physical_base,v_pieces,s.physical_base+v_pieces,s.reserved_base,0,s.reserved_base,p_actor);
  IF v_serial THEN
   FOR v_unit IN SELECT id FROM public.electronics_serial_units WHERE shop_id=p_shop AND id=ANY(v_units) ORDER BY id LOOP
    UPDATE public.electronics_serial_units SET state='RETURN_QUARANTINE' WHERE shop_id=p_shop AND id=v_unit.id AND invoice_line_id=l.id AND state='DELIVERED';
    IF NOT FOUND THEN RAISE EXCEPTION 'G16_IMMEDIATE_REFUND_SERIAL_RACE' USING ERRCODE='23514'; END IF;
    INSERT INTO public.electronics_serial_events(shop_id,unit_id,event_type,invoice_line_id,actor_user_id,note) VALUES(p_shop,v_unit.id,'RETURNED',l.id,p_actor,'Original immediate refund inspection');
    UPDATE public.electronics_serial_units SET state='AVAILABLE',invoice_line_id=NULL,handover_line_id=NULL WHERE shop_id=p_shop AND id=v_unit.id AND state='RETURN_QUARANTINE' AND invoice_line_id=l.id;
    IF NOT FOUND THEN RAISE EXCEPTION 'G16_IMMEDIATE_REFUND_SERIAL_RACE' USING ERRCODE='23514'; END IF;
    INSERT INTO public.electronics_serial_events(shop_id,unit_id,event_type,invoice_line_id,actor_user_id,note) VALUES(p_shop,v_unit.id,'RESTOCKED',l.id,p_actor,'Original immediate refund restock');
   END LOOP;
   PERFORM public.g16_serial_assert_custody_conservation(p_shop,p.id);
  END IF;
  v_count:=v_count+1;
 END LOOP;
 IF v_count=0 OR v_selected<>jsonb_array_length(p_received) THEN RAISE EXCEPTION 'G16_IMMEDIATE_REFUND_LINES_INVALID' USING ERRCODE='23514'; END IF;
 RETURN v_count;
END $refund$;
ALTER FUNCTION public.g16_restore_original_immediate_refund(uuid,uuid,uuid,uuid,text,bigint,uuid,jsonb) OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.g16_restore_original_immediate_refund(uuid,uuid,uuid,uuid,text,bigint,uuid,jsonb) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
GRANT EXECUTE ON FUNCTION public.g16_restore_original_immediate_refund(uuid,uuid,uuid,uuid,text,bigint,uuid,jsonb) TO ozzyl_app;

-- Existing retail money owner inserts the refund row; deferred finality rejects a header-only ACTIVE reversal.
CREATE FUNCTION public.g16_immediate_refund_complete() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $complete$
BEGIN
 IF EXISTS(SELECT 1 FROM public.g16_shop_authority WHERE shop_id=NEW.shop_id AND mode='ACTIVE') AND EXISTS(SELECT 1 FROM public.invoices i WHERE i.shop_id=NEW.shop_id AND i.id=NEW.invoice_id AND NOT i.tracked_order)
 AND (NOT EXISTS(SELECT 1 FROM public.invoices i WHERE i.shop_id=NEW.shop_id AND i.id=NEW.invoice_id AND i.status='REFUNDED' AND i.paid_minor=i.total_minor AND i.total_minor=NEW.amount_minor)
 OR NOT EXISTS(SELECT 1 FROM public.g16_immediate_refund_lines q WHERE q.shop_id=NEW.shop_id AND q.refund_id=NEW.id)
 OR EXISTS(SELECT 1 FROM public.invoice_lines l WHERE l.shop_id=NEW.shop_id AND l.invoice_id=NEW.invoice_id AND NOT EXISTS(SELECT 1 FROM public.g16_immediate_refund_lines q JOIN public.stock_movements m ON m.shop_id=q.shop_id AND m.id=q.reversal_movement_id JOIN public.location_stock_events e ON e.shop_id=m.shop_id AND e.source_kind='RETURN' AND e.source_id=m.id AND e.location_id=q.location_id WHERE q.shop_id=l.shop_id AND q.refund_id=NEW.id AND q.invoice_line_id=l.id AND q.actor_user_id=NEW.actor_user_id AND q.xmin::text=pg_current_xact_id()::text AND m.reverses_id=q.sale_movement_id AND m.kind='REFUND' AND m.actor_user_id=NEW.actor_user_id AND e.actor_user_id=NEW.actor_user_id AND e.delta_physical_base=m.delta_pieces)))
 THEN RAISE EXCEPTION 'G16_IMMEDIATE_REFUND_INCOMPLETE' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $complete$;
CREATE CONSTRAINT TRIGGER g16_immediate_refund_complete AFTER INSERT ON public.refund_records DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.g16_immediate_refund_complete();

CREATE OR REPLACE FUNCTION public.g16_serial_location_event_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $guard$
BEGIN
 IF NEW.source_kind='QUARANTINE_RELEASE' THEN
   IF current_user<>'ozzyl_g16_bill_poster' OR session_user<>'ozzyl_app'
    OR NEW.delta_reserved_base<>0 OR abs(NEW.delta_physical_base)<>1
    OR NOT EXISTS(SELECT 1 FROM public.electronics_serial_events e JOIN public.electronics_serial_units u
      ON u.shop_id=e.shop_id AND u.id=e.unit_id
      WHERE e.shop_id=NEW.shop_id AND e.id=NEW.source_id AND e.event_type='QUARANTINE_RELEASED'
      AND e.actor_user_id=NEW.actor_user_id AND e.xmin::text=pg_current_xact_id()::text AND u.product_id=NEW.product_id
      AND ((NEW.delta_physical_base=-1 AND NEW.location_id=e.inspection_source_id)
       OR (NEW.delta_physical_base=1 AND NEW.location_id=e.inspection_destination_id)))
   THEN RAISE EXCEPTION 'G16_SERIAL_INSPECTION_LOCATION_EVENT_DENIED' USING ERRCODE='42501'; END IF;
   RETURN NEW;
 END IF;
  IF NOT EXISTS(SELECT 1 FROM public.g16_shop_authority a
      WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE')
    OR NOT EXISTS(SELECT 1 FROM public.electronics_product_profiles p
      WHERE p.shop_id=NEW.shop_id AND p.product_id=NEW.product_id
        AND p.serial_tracking_enabled) THEN
    RETURN NEW;
  END IF;
  IF NEW.source_kind IN ('TRANSFER_DISPATCH','TRANSFER_ACCEPT','TRANSFER_QUARANTINE','TRANSFER_RETURN') THEN
    IF NOT pg_has_role(session_user,'ozzyl_g16_executor','USAGE') OR current_user<>session_user
      OR NEW.delta_reserved_base<>0
      OR (NEW.source_kind='TRANSFER_DISPATCH' AND NEW.delta_physical_base>=0)
      OR (NEW.source_kind<>'TRANSFER_DISPATCH' AND NEW.delta_physical_base<=0)
      OR NOT EXISTS(SELECT 1 FROM public.branch_transfer_events ev
       JOIN public.branch_transfer_lines b ON b.shop_id=ev.shop_id AND b.transfer_id=ev.transfer_id
       WHERE ev.shop_id=NEW.shop_id AND ev.id=NEW.source_id AND b.product_id=NEW.product_id
         AND ev.actor_user_id=NEW.actor_user_id AND ev.xmin::text=pg_current_xact_id()::text
         AND ev.action=CASE NEW.source_kind WHEN 'TRANSFER_DISPATCH' THEN 'DISPATCH'
           WHEN 'TRANSFER_RETURN' THEN 'RETURN_RECEIVE' ELSE 'RECEIVE' END)
    THEN RAISE EXCEPTION 'SERIAL_TRANSFER_ORIGINAL_EVENT_REQUIRED' USING ERRCODE='23514'; END IF;
    RETURN NEW;
  END IF;
  IF NEW.source_kind='RETURN' AND NEW.delta_physical_base>0 AND EXISTS(SELECT 1 FROM public.stock_movements sm WHERE sm.shop_id=NEW.shop_id AND sm.id=NEW.source_id AND sm.kind='REFUND') THEN
   IF session_user<>'ozzyl_app' OR current_user<>'ozzyl_g16_bill_poster' OR NEW.delta_reserved_base<>0 OR NOT EXISTS(
     SELECT 1 FROM public.g16_immediate_refund_lines q JOIN public.refund_records r ON r.shop_id=q.shop_id AND r.id=q.refund_id
     JOIN public.stock_movements s ON s.shop_id=q.shop_id AND s.id=q.reversal_movement_id AND s.kind='REFUND' AND s.reverses_id=q.sale_movement_id
     WHERE q.shop_id=NEW.shop_id AND q.reversal_movement_id=NEW.source_id AND s.product_id=NEW.product_id AND q.location_id=NEW.location_id
       AND s.delta_pieces=NEW.delta_physical_base AND cardinality(q.serial_unit_ids)=s.delta_pieces AND q.actor_user_id=NEW.actor_user_id AND r.actor_user_id=NEW.actor_user_id AND s.actor_user_id=NEW.actor_user_id
       AND q.xmin::text=pg_current_xact_id()::text AND r.xmin::text=pg_current_xact_id()::text AND s.xmin::text=pg_current_xact_id()::text)
   THEN RAISE EXCEPTION 'G16_IMMEDIATE_REFUND_LOCATION_EVENT_INVALID' USING ERRCODE='23514'; END IF;
   RETURN NEW;
  END IF;
  IF NEW.source_kind='RETURN' AND NEW.delta_physical_base<0 THEN
   IF session_user<>'ozzyl_app' OR current_user<>'ozzyl_g16_bill_poster' OR NEW.delta_reserved_base<>0
    OR NOT EXISTS(SELECT 1 FROM public.purchase_supplier_returns r JOIN public.stock_movements s
     ON s.shop_id=r.shop_id AND s.purchase_supplier_return_id=r.id AND s.product_id=r.product_id AND s.kind='SUPPLIER_RETURN'
     WHERE r.shop_id=NEW.shop_id AND r.id=NEW.source_id AND r.product_id=NEW.product_id
      AND r.recorded_by=NEW.actor_user_id AND s.actor_user_id=NEW.actor_user_id AND s.location_id=NEW.location_id
      AND s.delta_pieces=NEW.delta_physical_base AND r.returned_base_units=-NEW.delta_physical_base
      AND cardinality(r.serial_keys)=r.returned_base_units
      AND r.xmin::text=pg_current_xact_id()::text AND s.xmin::text=pg_current_xact_id()::text)
   THEN RAISE EXCEPTION 'G16_SERIAL_SUPPLIER_RETURN_ORIGINAL_EVENT_REQUIRED' USING ERRCODE='23514'; END IF;
   RETURN NEW;
  END IF;
  IF NEW.source_kind='RETURN' AND NEW.delta_physical_base>0 AND EXISTS(SELECT 1 FROM public.stock_movements sm WHERE sm.shop_id=NEW.shop_id AND sm.id=NEW.source_id AND sm.order_partial_return_id IS NOT NULL) THEN
   IF session_user<>'ozzyl_app' OR current_user<>'ozzyl_g16_bill_poster' OR NEW.delta_reserved_base<>0 OR NOT EXISTS(
    SELECT 1 FROM public.stock_movements sm JOIN public.invoice_order_partial_return_lines l ON l.shop_id=sm.shop_id AND l.partial_return_id=sm.order_partial_return_id AND l.invoice_line_id=sm.invoice_line_id
    JOIN public.invoice_order_partial_returns r ON r.shop_id=l.shop_id AND r.id=l.partial_return_id AND r.invoice_id=l.invoice_id
    WHERE sm.shop_id=NEW.shop_id AND sm.id=NEW.source_id AND sm.kind='RETURN' AND sm.product_id=NEW.product_id AND sm.location_id=NEW.location_id
     AND sm.delta_pieces=NEW.delta_physical_base AND sm.actor_user_id=NEW.actor_user_id AND r.actor_user_id=NEW.actor_user_id AND l.restocked_pieces=sm.delta_pieces AND l.inspected AND l.restockable
     AND sm.xmin::text=pg_current_xact_id()::text AND l.xmin::text=pg_current_xact_id()::text AND r.xmin::text=pg_current_xact_id()::text)
   THEN RAISE EXCEPTION 'SERIAL_PARTIAL_RETURN_ORIGINAL_MOVEMENT_REQUIRED' USING ERRCODE='23514'; END IF;
   RETURN NEW;
  END IF;
  IF NEW.source_kind='RETURN' AND NEW.delta_physical_base>0 AND EXISTS(SELECT 1 FROM public.stock_movements sm JOIN public.electronics_serial_pack_return_inspections pi ON pi.shop_id=sm.shop_id AND pi.return_id=sm.order_return_id AND pi.invoice_line_id=sm.invoice_line_id WHERE sm.shop_id=NEW.shop_id AND sm.id=NEW.source_id AND sm.kind='RETURN') THEN
    IF session_user<>'ozzyl_app' OR current_user<>'ozzyl_g16_bill_poster'
      OR NEW.delta_physical_base<=0 OR NEW.delta_reserved_base<>0
      OR NOT EXISTS(SELECT 1 FROM public.stock_movements s
        JOIN public.electronics_serial_pack_return_inspections r ON r.shop_id=s.shop_id AND r.return_id=s.order_return_id AND r.invoice_line_id=s.invoice_line_id
        WHERE s.shop_id=NEW.shop_id AND s.id=NEW.source_id AND s.product_id=NEW.product_id AND s.location_id=NEW.location_id
          AND s.kind='RETURN' AND s.delta_pieces=NEW.delta_physical_base AND s.actor_user_id=NEW.actor_user_id
          AND r.actor_user_id=NEW.actor_user_id AND r.xmin::text=pg_current_xact_id()::text AND s.xmin::text=pg_current_xact_id()::text)
    THEN RAISE EXCEPTION 'SERIAL_PACK_RETURN_ORIGINAL_MOVEMENT_REQUIRED' USING ERRCODE='23514'; END IF;
    RETURN NEW;
  END IF;
  IF NEW.source_kind='RETURN' THEN
    IF session_user<>'ozzyl_app' OR current_user<>'ozzyl_g16_bill_poster'
       OR NEW.delta_physical_base<=0 OR NEW.delta_reserved_base<>0
       OR NOT EXISTS(SELECT 1 FROM public.stock_movements s
           JOIN public.invoice_order_returns r ON r.shop_id=s.shop_id AND r.id=s.order_return_id
           JOIN public.invoice_order_return_lines l ON l.shop_id=r.shop_id AND l.return_id=r.id AND l.invoice_line_id=s.invoice_line_id
           WHERE s.shop_id=NEW.shop_id AND s.product_id=NEW.product_id AND s.location_id=NEW.location_id
            AND s.id=NEW.source_id AND s.kind='RETURN' AND r.scope='FULL_RETURN'
            AND r.actor_user_id=NEW.actor_user_id AND s.actor_user_id=NEW.actor_user_id
            AND s.delta_pieces=NEW.delta_physical_base AND l.physical_restocked_pieces=s.delta_pieces
            AND r.xmin::text=pg_current_xact_id()::text AND l.xmin::text=pg_current_xact_id()::text
            AND s.xmin::text=pg_current_xact_id()::text)
    THEN RAISE EXCEPTION 'G16_SERIAL_RETURN_ORIGINAL_EVENT_REQUIRED' USING ERRCODE='23514'; END IF;
    RETURN NEW;
  END IF;
  IF NEW.source_kind NOT IN ('GRN','SALE','RESERVE','HANDOVER','RELEASE')
    OR session_user<>'ozzyl_app' OR current_user<>'ozzyl_g16_bill_poster'
    OR (NEW.source_kind='GRN' AND (NEW.delta_physical_base<=0 OR NEW.delta_reserved_base<>0))
    OR (NEW.source_kind='SALE' AND (NEW.delta_physical_base>=0 OR NEW.delta_reserved_base<>0))
    OR (NEW.source_kind='RESERVE' AND (NEW.delta_physical_base<>0 OR NEW.delta_reserved_base<=0))
    OR (NEW.source_kind='HANDOVER' AND (NEW.delta_physical_base>=0 OR NEW.delta_physical_base<>NEW.delta_reserved_base))
    OR (NEW.source_kind='RELEASE' AND (NEW.delta_physical_base<>0 OR NEW.delta_reserved_base>=0)) THEN
    RAISE EXCEPTION 'G16_SERIAL_LOCATION_OPERATION_NOT_CERTIFIED' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $guard$;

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
    OR (q.action='RECEIVED' AND OLD.state IN('DELIVERED','RETURN_QUARANTINE') AND q.handover_line_id=OLD.handover_line_id AND EXISTS(SELECT 1 FROM public.stock_movements s
      JOIN public.location_stock_events e ON e.shop_id=s.shop_id AND e.source_kind='RETURN' AND e.source_id=s.id
      WHERE s.shop_id=l.shop_id AND s.order_partial_return_id=q.partial_return_id AND s.invoice_line_id=l.id AND s.product_id=l.product_id AND s.location_id=l.source_location_id
      AND s.kind='RETURN' AND s.delta_pieces=a.restocked_pieces AND e.delta_physical_base=s.delta_pieces AND s.actor_user_id=r.actor_user_id AND e.actor_user_id=r.actor_user_id
      AND s.xmin::text=pg_current_xact_id()::text AND e.xmin::text=pg_current_xact_id()::text))))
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
             AND upper(l.selling_unit_code) IN ('PCS','PIECE')))) OR (NEW.custody_phase='ORIGIN' AND EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups g WHERE g.shop_id=m.shop_id AND g.invoice_line_id=l.id AND g.product_id=m.product_id AND g.location_id=m.location_id AND m.unit_id=ANY(g.unit_ids) AND m.box_id=ANY(g.box_ids))))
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
             AND upper(l.selling_unit_code) IN ('PCS','PIECE')))) OR (NEW.custody_phase='ORIGIN' AND EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups g WHERE g.shop_id=m.shop_id AND g.invoice_line_id=l.id AND g.product_id=m.product_id AND g.location_id=m.location_id AND m.unit_id=ANY(g.unit_ids) AND m.box_id=ANY(g.box_ids))))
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
        AND m.receipt_line_id=NEW.receipt_line_id AND (m.box_id IS NULL OR (NEW.custody_phase='ORIGIN' AND EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups g WHERE g.shop_id=m.shop_id AND g.invoice_line_id=l.id AND g.product_id=m.product_id AND g.location_id=m.location_id AND m.unit_id=ANY(g.unit_ids) AND m.box_id=ANY(g.box_ids))))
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
        AND m.receipt_line_id=NEW.receipt_line_id AND (m.box_id IS NULL OR (NEW.custody_phase='ORIGIN' AND EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups g WHERE g.shop_id=m.shop_id AND g.invoice_line_id=l.id AND g.product_id=m.product_id AND g.location_id=m.location_id AND m.unit_id=ANY(g.unit_ids) AND m.box_id=ANY(g.box_ids))))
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
     AND m.unit_id=NEW.id AND m.box_id IS NULL AND m.location_id=s.location_id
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

CREATE OR REPLACE FUNCTION public.g16_serial_verify_location_event() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $verify$
DECLARE v_count bigint; v_expected bigint; v_global bigint; v_reserved bigint;
  v_exact_reserved bigint; v_xid text:=pg_current_xact_id()::text;
BEGIN
  IF NEW.shop_id IS DISTINCT FROM NULLIF(current_setting('app.shop_id',true),'')::uuid THEN
    RAISE EXCEPTION 'G16_SERIAL_TENANT_CONTEXT_REQUIRED' USING ERRCODE='42501';
  END IF;
  IF NEW.source_kind='QUARANTINE_RELEASE' THEN
    IF NOT EXISTS(SELECT 1 FROM public.electronics_serial_events e JOIN public.electronics_serial_units u
      ON u.shop_id=e.shop_id AND u.id=e.unit_id
      JOIN public.location_stock_events f ON f.shop_id=e.shop_id AND f.source_id=e.id
        AND f.source_kind='QUARANTINE_RELEASE' AND f.location_id=e.inspection_source_id AND f.delta_physical_base=-1
      JOIN public.location_stock_events t ON t.shop_id=e.shop_id AND t.source_id=e.id
        AND t.source_kind='QUARANTINE_RELEASE' AND t.location_id=e.inspection_destination_id AND t.delta_physical_base=1
      WHERE e.shop_id=NEW.shop_id AND e.id=NEW.source_id AND e.event_type='QUARANTINE_RELEASED'
       AND e.xmin::text=v_xid AND f.xmin::text=v_xid AND t.xmin::text=v_xid
       AND e.actor_user_id=f.actor_user_id AND e.actor_user_id=t.actor_user_id
       AND f.product_id=u.product_id AND t.product_id=u.product_id
       AND u.custody_inspection_id=e.id AND u.custody_location_id=e.inspection_destination_id
       AND u.state='AVAILABLE')
    THEN RAISE EXCEPTION 'G16_SERIAL_INSPECTION_CONSERVATION_MISMATCH' USING ERRCODE='23514'; END IF;
    PERFORM public.g16_serial_assert_custody_conservation(NEW.shop_id,NEW.product_id);
    RETURN NULL;
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.g16_shop_authority a
      WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE')
    OR NOT EXISTS(SELECT 1 FROM public.electronics_product_profiles p
      WHERE p.shop_id=NEW.shop_id AND p.product_id=NEW.product_id
        AND p.serial_tracking_enabled) THEN RETURN NULL; END IF;
  IF NEW.source_kind IN ('TRANSFER_DISPATCH','TRANSFER_ACCEPT','TRANSFER_QUARANTINE','TRANSFER_RETURN') THEN
    IF NOT EXISTS(SELECT 1 FROM public.g16_serial_transfer_lanes(NEW.shop_id,NEW.source_id) p
      WHERE p.product_id=NEW.product_id AND p.movement_kind=NEW.source_kind
        AND p.location_id=NEW.location_id AND p.delta=NEW.delta_physical_base AND NEW.delta_reserved_base=0)
    THEN RAISE EXCEPTION 'SERIAL_TRANSFER_EXACT_MOVEMENT_REQUIRED' USING ERRCODE='23514'; END IF;
    PERFORM public.g16_serial_assert_custody_conservation(NEW.shop_id,NEW.product_id);
    RETURN NULL;
  END IF;
  IF NEW.source_kind='GRN' THEN
    v_expected:=NEW.delta_physical_base;
    SELECT count(*) INTO v_count FROM public.electronics_serial_units u
    JOIN public.electronics_serial_pack_memberships m ON m.shop_id=u.shop_id
      AND m.unit_id=u.id AND m.product_id=u.product_id AND m.receipt_line_id=u.receipt_line_id
    WHERE u.shop_id=NEW.shop_id AND u.product_id=NEW.product_id
      AND u.receipt_line_id=NEW.source_id AND m.location_id=NEW.location_id;
  ELSIF NEW.source_kind='RETURN' AND NEW.delta_physical_base>0 AND EXISTS(SELECT 1 FROM public.stock_movements sm WHERE sm.shop_id=NEW.shop_id AND sm.id=NEW.source_id AND sm.kind='REFUND') THEN
   v_expected:=NEW.delta_physical_base;
   SELECT count(DISTINCT u.id) INTO v_count FROM public.g16_immediate_refund_lines q
    JOIN public.refund_records r ON r.shop_id=q.shop_id AND r.id=q.refund_id
    JOIN public.stock_movements s ON s.shop_id=q.shop_id AND s.id=q.reversal_movement_id AND s.reverses_id=q.sale_movement_id AND s.kind='REFUND'
    JOIN public.electronics_serial_units u ON u.shop_id=q.shop_id AND u.id=ANY(q.serial_unit_ids) AND u.product_id=s.product_id
    WHERE q.shop_id=NEW.shop_id AND q.reversal_movement_id=NEW.source_id AND q.location_id=NEW.location_id AND s.product_id=NEW.product_id
     AND cardinality(q.serial_unit_ids)=v_expected AND s.delta_pieces=v_expected
     AND q.actor_user_id=NEW.actor_user_id AND r.actor_user_id=NEW.actor_user_id AND s.actor_user_id=NEW.actor_user_id
     AND q.xmin::text=v_xid AND r.xmin::text=v_xid AND s.xmin::text=v_xid AND u.state='AVAILABLE' AND u.invoice_line_id IS NULL AND u.handover_line_id IS NULL
     AND EXISTS(SELECT 1 FROM public.electronics_serial_events ev WHERE ev.shop_id=q.shop_id AND ev.unit_id=u.id AND ev.invoice_line_id=q.invoice_line_id AND ev.actor_user_id=q.actor_user_id AND ev.event_type='RETURNED' AND ev.xmin::text=v_xid)
     AND EXISTS(SELECT 1 FROM public.electronics_serial_events ev WHERE ev.shop_id=q.shop_id AND ev.unit_id=u.id AND ev.invoice_line_id=q.invoice_line_id AND ev.actor_user_id=q.actor_user_id AND ev.event_type='RESTOCKED' AND ev.xmin::text=v_xid);
  ELSIF (NEW.source_kind='RETURN' AND NEW.delta_physical_base>0 AND EXISTS(SELECT 1 FROM public.stock_movements s WHERE s.shop_id=NEW.shop_id AND s.id=NEW.source_id AND s.order_partial_return_id IS NOT NULL))
    OR (NEW.source_kind='RELEASE' AND EXISTS(SELECT 1 FROM public.invoice_order_partial_return_lines a WHERE a.shop_id=NEW.shop_id AND md5(a.partial_return_id::text||':'||a.invoice_line_id::text)::uuid=NEW.source_id)) THEN
    v_expected:=CASE WHEN NEW.source_kind='RETURN' THEN NEW.delta_physical_base ELSE -NEW.delta_reserved_base END;
    SELECT count(DISTINCT q.unit_id) INTO v_count FROM public.electronics_serial_partial_return_units q
    JOIN public.invoice_order_partial_return_lines a ON a.shop_id=q.shop_id AND a.partial_return_id=q.partial_return_id AND a.invoice_line_id=q.invoice_line_id
    JOIN public.invoice_order_partial_returns r ON r.shop_id=a.shop_id AND r.id=a.partial_return_id AND r.invoice_id=a.invoice_id
    JOIN public.invoice_lines l ON l.shop_id=a.shop_id AND l.id=a.invoice_line_id
    JOIN public.electronics_serial_units u ON u.shop_id=q.shop_id AND u.id=q.unit_id AND u.product_id=l.product_id
    JOIN public.electronics_serial_events ev ON ev.shop_id=q.shop_id AND ev.unit_id=q.unit_id AND ev.order_partial_return_id=q.partial_return_id AND ev.invoice_line_id=q.invoice_line_id AND ev.actor_user_id=q.actor_user_id
    WHERE q.shop_id=NEW.shop_id AND l.product_id=NEW.product_id AND l.source_location_id=NEW.location_id AND q.actor_user_id=NEW.actor_user_id AND r.actor_user_id=NEW.actor_user_id
    AND q.xmin::text=v_xid AND a.xmin::text=v_xid AND r.xmin::text=v_xid AND ev.xmin::text=v_xid AND u.state='AVAILABLE' AND u.invoice_line_id IS NULL AND u.handover_line_id IS NULL
    AND ((NEW.source_kind='RELEASE' AND q.action='RELEASED' AND ev.event_type='RELEASED' AND a.released_pieces=v_expected AND md5(q.partial_return_id::text||':'||q.invoice_line_id::text)::uuid=NEW.source_id)
     OR (NEW.source_kind='RETURN' AND q.action='RECEIVED' AND ev.event_type='RESTOCKED' AND a.restocked_pieces=v_expected
      AND EXISTS(SELECT 1 FROM public.stock_movements s WHERE s.shop_id=q.shop_id AND s.id=NEW.source_id AND s.order_partial_return_id=q.partial_return_id AND s.invoice_line_id=q.invoice_line_id AND s.delta_pieces=v_expected AND s.kind='RETURN' AND s.xmin::text=v_xid)
      AND EXISTS(SELECT 1 FROM public.electronics_serial_events prior WHERE prior.shop_id=q.shop_id AND prior.unit_id=q.unit_id AND prior.order_partial_return_id=q.partial_return_id AND prior.invoice_line_id=q.invoice_line_id AND prior.event_type='RETURNED' AND prior.actor_user_id=q.actor_user_id AND prior.xmin::text=v_xid)));
  ELSIF NEW.source_kind='SALE' THEN
    v_expected:=-NEW.delta_physical_base;
    SELECT count(*) INTO v_count FROM public.electronics_serial_units u
    JOIN public.electronics_serial_pack_memberships m ON m.shop_id=u.shop_id
      AND m.unit_id=u.id AND m.product_id=u.product_id AND m.receipt_line_id=u.receipt_line_id
    WHERE u.shop_id=NEW.shop_id AND u.product_id=NEW.product_id
      AND u.invoice_line_id=NEW.source_id AND u.state='DELIVERED'
      AND COALESCE(u.custody_location_id,m.location_id)=NEW.location_id AND u.custody_phase IN('ORIGIN','AT_LOCATION') AND (m.box_id IS NULL OR EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups g WHERE g.shop_id=m.shop_id AND g.invoice_line_id=NEW.source_id AND g.product_id=m.product_id AND g.location_id=m.location_id AND m.unit_id=ANY(g.unit_ids) AND m.box_id=ANY(g.box_ids)));
  ELSIF NEW.source_kind='RETURN' AND NEW.delta_physical_base<0 THEN
    v_expected:=-NEW.delta_physical_base;
    SELECT count(DISTINCT ev.unit_id) INTO v_count FROM public.purchase_supplier_returns r
      JOIN public.stock_movements s ON s.shop_id=r.shop_id AND s.purchase_supplier_return_id=r.id AND s.product_id=r.product_id AND s.kind='SUPPLIER_RETURN'
      JOIN public.electronics_serial_events ev ON ev.shop_id=r.shop_id AND ev.supplier_return_id=r.id AND ev.event_type='SUPPLIER_RETURNED'
      JOIN public.electronics_serial_units u ON u.shop_id=ev.shop_id AND u.id=ev.unit_id AND u.product_id=r.product_id AND u.receipt_line_id=r.purchase_receipt_line_id
      JOIN public.electronics_serial_pack_memberships m ON m.shop_id=u.shop_id AND m.unit_id=u.id AND m.product_id=u.product_id AND m.receipt_line_id=u.receipt_line_id
      WHERE r.shop_id=NEW.shop_id AND r.id=NEW.source_id AND r.product_id=NEW.product_id AND s.location_id=NEW.location_id
       AND r.returned_base_units=v_expected AND cardinality(r.serial_keys)=v_expected AND s.delta_pieces=-v_expected
       AND r.recorded_by=NEW.actor_user_id AND ev.actor_user_id=NEW.actor_user_id
       AND r.xmin::text=v_xid AND s.xmin::text=v_xid AND ev.xmin::text=v_xid
       AND u.state='SUPPLIER_RETURNED' AND u.serial_key=ANY(r.serial_keys)
       AND m.box_id IS NULL AND m.location_id=NEW.location_id
       AND u.custody_phase IN('ORIGIN','AT_LOCATION') AND COALESCE(u.custody_location_id,m.location_id)=NEW.location_id;
  ELSIF NEW.source_kind='RETURN' AND NEW.delta_physical_base>0 AND EXISTS(SELECT 1 FROM public.stock_movements sm JOIN public.electronics_serial_pack_return_inspections pi ON pi.shop_id=sm.shop_id AND pi.return_id=sm.order_return_id AND pi.invoice_line_id=sm.invoice_line_id WHERE sm.shop_id=NEW.shop_id AND sm.id=NEW.source_id AND sm.kind='RETURN') THEN
    v_expected:=NEW.delta_physical_base;
    SELECT count(DISTINCT u.id) INTO v_count FROM public.stock_movements s
      JOIN public.electronics_serial_pack_return_inspections r ON r.shop_id=s.shop_id AND r.return_id=s.order_return_id AND r.invoice_line_id=s.invoice_line_id
      JOIN public.electronics_serial_pack_invoice_groups g ON g.shop_id=r.shop_id AND g.invoice_line_id=r.invoice_line_id AND g.container_id=r.container_id
      JOIN public.electronics_serial_units u ON u.shop_id=g.shop_id AND u.id=ANY(g.unit_ids) AND u.product_id=g.product_id
      WHERE s.shop_id=NEW.shop_id AND s.id=NEW.source_id AND s.kind='RETURN' AND g.product_id=NEW.product_id AND g.location_id=NEW.location_id
        AND s.actor_user_id=NEW.actor_user_id AND r.actor_user_id=NEW.actor_user_id AND r.xmin::text=v_xid AND s.xmin::text=v_xid
        AND u.state='AVAILABLE' AND u.invoice_line_id IS NULL AND u.handover_line_id IS NULL
        AND EXISTS(SELECT 1 FROM public.electronics_serial_events ev WHERE ev.shop_id=u.shop_id AND ev.unit_id=u.id AND ev.actor_user_id=NEW.actor_user_id AND ev.invoice_line_id=g.invoice_line_id AND ev.event_type='RETURNED' AND ev.order_return_id=r.return_id AND ev.xmin::text=v_xid)
        AND EXISTS(SELECT 1 FROM public.electronics_serial_events ev WHERE ev.shop_id=u.shop_id AND ev.unit_id=u.id AND ev.actor_user_id=NEW.actor_user_id AND ev.invoice_line_id=g.invoice_line_id AND ev.event_type='RESTOCKED' AND ev.order_return_id=r.return_id AND ev.xmin::text=v_xid);
  ELSIF NEW.source_kind='RETURN' THEN
    v_expected:=NEW.delta_physical_base;
    SELECT count(DISTINCT ev.unit_id) INTO v_count
     FROM public.stock_movements s
     JOIN public.invoice_order_returns r ON r.shop_id=s.shop_id AND r.id=s.order_return_id
     JOIN public.electronics_serial_events ev ON ev.shop_id=s.shop_id AND ev.order_return_id=r.id
       AND ev.invoice_line_id=s.invoice_line_id AND ev.event_type='RESTOCKED'
     JOIN public.electronics_serial_units u ON u.shop_id=ev.shop_id AND u.id=ev.unit_id AND u.product_id=s.product_id
     JOIN public.electronics_serial_pack_memberships m ON m.shop_id=u.shop_id AND m.unit_id=u.id AND m.product_id=u.product_id AND m.receipt_line_id=u.receipt_line_id
     WHERE s.shop_id=NEW.shop_id AND s.id=NEW.source_id AND s.product_id=NEW.product_id AND s.location_id=NEW.location_id
      AND s.kind='RETURN' AND s.delta_pieces=v_expected AND r.scope='FULL_RETURN'
      AND ev.actor_user_id=NEW.actor_user_id AND ev.xmin::text=v_xid AND s.xmin::text=v_xid AND r.xmin::text=v_xid
      AND m.box_id IS NULL AND u.state='AVAILABLE' AND u.invoice_line_id IS NULL
      AND u.custody_phase IN('ORIGIN','AT_LOCATION') AND COALESCE(u.custody_location_id,m.location_id)=NEW.location_id
      AND EXISTS(SELECT 1 FROM public.electronics_serial_events prior WHERE prior.shop_id=ev.shop_id AND prior.unit_id=ev.unit_id
         AND prior.order_return_id=ev.order_return_id AND prior.invoice_line_id=ev.invoice_line_id
         AND prior.event_type='RETURNED' AND prior.actor_user_id=ev.actor_user_id AND prior.xmin::text=v_xid);
  ELSIF NEW.source_kind IN ('RESERVE','RELEASE','HANDOVER') THEN
    v_expected:=abs(NEW.delta_reserved_base);
    -- Count immutable original serial transition evidence from this exact
    -- transaction. TAKE_NOW may reserve and deliver within the same Tx.
    SELECT count(DISTINCT ev.unit_id) INTO v_count
      FROM public.electronics_serial_events ev
      JOIN public.electronics_serial_units u ON u.shop_id=ev.shop_id AND u.id=ev.unit_id
      JOIN public.electronics_serial_pack_memberships m ON m.shop_id=u.shop_id AND m.unit_id=u.id
        AND m.product_id=u.product_id AND m.receipt_line_id=u.receipt_line_id
      WHERE ev.shop_id=NEW.shop_id AND u.product_id=NEW.product_id
        AND COALESCE(u.custody_location_id,m.location_id)=NEW.location_id AND u.custody_phase IN('ORIGIN','AT_LOCATION') AND (m.box_id IS NULL OR EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups g WHERE g.shop_id=m.shop_id AND g.invoice_line_id=ev.invoice_line_id AND g.product_id=m.product_id AND g.location_id=m.location_id AND m.unit_id=ANY(g.unit_ids) AND m.box_id=ANY(g.box_ids)))
        AND ev.xmin::text=v_xid AND ev.actor_user_id=NEW.actor_user_id
        AND ((NEW.source_kind='RESERVE' AND ev.event_type='ALLOCATED' AND ev.invoice_line_id=NEW.source_id)
          OR (NEW.source_kind='RELEASE' AND ev.event_type='RELEASED' AND ev.invoice_line_id=NEW.source_id
            AND u.state='AVAILABLE' AND u.invoice_line_id IS NULL)
          OR (NEW.source_kind='HANDOVER' AND ev.event_type='DELIVERED' AND ev.handover_line_id=NEW.source_id
            AND u.state='DELIVERED' AND u.handover_line_id=NEW.source_id));
  ELSE
    RAISE EXCEPTION 'G16_SERIAL_LOCATION_OPERATION_NOT_CERTIFIED' USING ERRCODE='23514';
  END IF;
  IF v_count<>v_expected OR v_expected<=0 THEN
    RAISE EXCEPTION 'G16_SERIAL_EXACT_LOCATION_COUNT_REQUIRED' USING ERRCODE='23514';
  END IF;
  PERFORM public.g16_serial_assert_custody_conservation(NEW.shop_id,NEW.product_id);
  RETURN NULL;
END $verify$;

CREATE OR REPLACE FUNCTION public.electronics_pack_sale_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $sale$
BEGIN
 IF OLD.state IS DISTINCT FROM NEW.state AND EXISTS(
    SELECT 1 FROM public.electronics_serial_pack_memberships m
      WHERE m.shop_id=OLD.shop_id AND m.unit_id=OLD.id AND m.box_id IS NOT NULL)
 THEN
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
    OR (q.action='RECEIVED' AND OLD.state IN('DELIVERED','RETURN_QUARANTINE') AND q.handover_line_id=OLD.handover_line_id AND EXISTS(SELECT 1 FROM public.stock_movements s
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

CREATE OR REPLACE FUNCTION public.electronics_pack_apply_operation(
 p_shop uuid,p_product uuid,p_location uuid,p_actor uuid,p_session text,p_epoch bigint,
 p_kind text,p_container uuid,p_selected uuid[],p_key text,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $op$
DECLARE
 v_branch uuid; v_target public.electronics_serial_pack_containers%ROWTYPE;
 v_event uuid:=gen_random_uuid(); v_prior public.electronics_serial_pack_events%ROWTYPE;
 v_hash text; v_before jsonb; v_after jsonb;
 v_children uuid[]:='{}'; v_units uuid[]:='{}'; v_affected uuid[];
 v_selected uuid[]; v_n bigint; v_physical bigint; v_reserved bigint; v_exact_physical bigint; v_exact_reserved bigint;
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM NULLIF(current_setting('app.shop_id',true),'')::uuid
 OR p_shop IS NULL OR p_actor IS NULL OR p_session IS NULL OR p_epoch IS NULL OR p_product IS NULL OR p_location IS NULL
 OR p_kind IS NULL OR p_kind NOT IN ('OPEN_CARTON','OPEN_BOX','REPACK_BOX','REPACK_CARTON')
 OR p_container IS NULL OR p_key IS NULL OR p_key !~ '^[a-zA-Z0-9:_-]{16,100}$'
 OR p_reason IS NULL OR length(trim(p_reason)) NOT BETWEEN 8 AND 240
 OR p_selected IS NULL OR cardinality(p_selected)>500
 OR (SELECT count(DISTINCT x) FROM unnest(p_selected) x)<>cardinality(p_selected)
 THEN RAISE EXCEPTION 'SERIAL_PACK_COMMAND_INVALID' USING ERRCODE='23514'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,'OWNER',true);
 -- Same product lock as original GRN and original stock/serial writers.
 PERFORM 1 FROM public.catalog_products WHERE shop_id=p_shop AND id=p_product
   AND active AND track_stock AND unit_code='PCS' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'SERIAL_PACK_PRODUCT_INVALID' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.electronics_product_profiles WHERE shop_id=p_shop AND product_id=p_product AND serial_tracking_enabled) THEN RAISE EXCEPTION 'SERIAL_PACK_SERIAL_TRACKING_REQUIRED' USING ERRCODE='23514'; END IF;
 PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' AND epoch=p_epoch FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'SERIAL_PACK_AUTHORITY_STALE' USING ERRCODE='42501'; END IF;
 SELECT branch_id INTO v_branch FROM public.inventory_locations WHERE shop_id=p_shop AND id=p_location
  AND active AND kind IN ('SALEABLE','WAREHOUSE') FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'SERIAL_PACK_LOCATION_INVALID' USING ERRCODE='42501'; END IF;
 IF v_branch IS NOT NULL THEN PERFORM public.g16_lock_active_branch(p_shop,v_branch,p_actor,'OWNER'); END IF;
 -- Legacy aggregate allocation cannot coexist without exact MUS reconciliation.
 IF EXISTS(SELECT 1 FROM public.product_pack_allocations WHERE shop_id=p_shop AND product_id=p_product AND enabled)
 THEN RAISE EXCEPTION 'SERIAL_PACK_LEGACY_ALLOCATION_REQUIRES_RECONCILIATION' USING ERRCODE='23514'; END IF;
 SELECT COALESCE(array_agg(x ORDER BY x),'{}') INTO v_selected FROM unnest(p_selected) x;
 v_hash:=encode(sha256(convert_to(jsonb_build_array(p_shop,p_product,p_location,p_actor,p_kind,p_container,v_selected,trim(p_reason))::text,'UTF8')),'hex');
 SELECT * INTO v_prior FROM public.electronics_serial_pack_events WHERE shop_id=p_shop AND idempotency_key=p_key;
 IF FOUND THEN
   IF v_prior.request_hash<>v_hash THEN RAISE EXCEPTION 'SERIAL_PACK_IDEMPOTENCY_MISMATCH' USING ERRCODE='23514'; END IF;
   RETURN jsonb_build_object('eventId',v_prior.id,'replayed',true,'plan',jsonb_build_object(
    'kind',p_kind,'containerId',p_container,'before',v_prior.before_state,'after',v_prior.after_state,
    'affectedContainerIds',v_prior.affected_container_ids,'affectedUnitIds',v_prior.affected_unit_ids,'canonicalStockDelta','0'));
 END IF;
 -- Until Agent B admits original location-changing serial custody, do not accept
 -- count-only or inferred source identity from historical/moved inventory.
 IF EXISTS(SELECT 1 FROM public.location_stock_events e WHERE e.shop_id=p_shop AND e.product_id=p_product
   AND e.source_kind IN ('TRANSFER_DISPATCH','TRANSFER_ACCEPT','TRANSFER_QUARANTINE','TRANSFER_RETURN','ADJUST','RETURN','CUTOVER')
   AND e.delta_physical_base<>0 AND NOT (e.source_kind='RETURN' AND EXISTS(
     SELECT 1 FROM public.stock_movements s JOIN public.invoice_order_returns r ON r.shop_id=s.shop_id AND r.id=s.order_return_id
       WHERE s.shop_id=e.shop_id AND s.id=e.source_id AND s.kind='RETURN' AND s.product_id=e.product_id
       AND s.location_id=e.location_id AND s.actor_user_id=e.actor_user_id AND r.actor_user_id=e.actor_user_id
       AND s.delta_pieces=e.delta_physical_base
       AND e.delta_physical_base>0 AND r.scope='FULL_RETURN'
        AND e.delta_physical_base=(SELECT count(DISTINCT ev.unit_id)
         FROM public.electronics_serial_events ev JOIN public.electronics_serial_units u
          ON u.shop_id=ev.shop_id AND u.id=ev.unit_id AND u.product_id=e.product_id
         WHERE ev.shop_id=s.shop_id AND ev.order_return_id=s.order_return_id AND ev.invoice_line_id=s.invoice_line_id
          AND ev.event_type='RESTOCKED' AND ev.actor_user_id=e.actor_user_id
          AND EXISTS(SELECT 1 FROM public.electronics_serial_events before_ev WHERE before_ev.shop_id=ev.shop_id AND before_ev.unit_id=ev.unit_id
           AND before_ev.order_return_id=ev.order_return_id AND before_ev.invoice_line_id=ev.invoice_line_id
           AND before_ev.event_type='RETURNED' AND before_ev.actor_user_id=ev.actor_user_id))))
    AND NOT EXISTS(SELECT 1 FROM public.stock_movements s
      JOIN public.invoice_order_partial_return_lines a ON a.shop_id=s.shop_id AND a.partial_return_id=s.order_partial_return_id AND a.invoice_line_id=s.invoice_line_id
      JOIN public.invoice_order_partial_returns r ON r.shop_id=a.shop_id AND r.id=a.partial_return_id AND r.invoice_id=a.invoice_id
      WHERE e.source_kind='RETURN' AND e.delta_physical_base>0 AND s.shop_id=e.shop_id AND s.id=e.source_id AND s.kind='RETURN'
       AND s.product_id=e.product_id AND s.location_id=e.location_id AND s.actor_user_id=e.actor_user_id AND r.actor_user_id=e.actor_user_id
       AND s.delta_pieces=e.delta_physical_base AND a.restocked_pieces=s.delta_pieces AND a.inspected AND a.restockable
       AND e.delta_physical_base=(SELECT count(DISTINCT q.unit_id) FROM public.electronics_serial_partial_return_units q
         JOIN public.electronics_serial_events ev ON ev.shop_id=q.shop_id AND ev.unit_id=q.unit_id AND ev.order_partial_return_id=q.partial_return_id AND ev.invoice_line_id=q.invoice_line_id
         WHERE q.shop_id=s.shop_id AND q.partial_return_id=s.order_partial_return_id AND q.invoice_line_id=s.invoice_line_id AND q.action='RECEIVED'
          AND q.actor_user_id=e.actor_user_id AND ev.actor_user_id=e.actor_user_id AND ev.event_type='RESTOCKED'
          AND EXISTS(SELECT 1 FROM public.electronics_serial_events prior WHERE prior.shop_id=q.shop_id AND prior.unit_id=q.unit_id AND prior.order_partial_return_id=q.partial_return_id AND prior.invoice_line_id=q.invoice_line_id AND prior.event_type='RETURNED' AND prior.actor_user_id=q.actor_user_id)))
    AND NOT EXISTS(SELECT 1 FROM public.g16_immediate_refund_lines q JOIN public.refund_records r ON r.shop_id=q.shop_id AND r.id=q.refund_id JOIN public.stock_movements s ON s.shop_id=q.shop_id AND s.id=q.reversal_movement_id AND s.kind='REFUND' AND s.reverses_id=q.sale_movement_id
      WHERE e.source_kind='RETURN' AND e.delta_physical_base>0 AND q.shop_id=e.shop_id AND q.reversal_movement_id=e.source_id AND q.location_id=e.location_id AND s.product_id=e.product_id AND s.delta_pieces=e.delta_physical_base AND cardinality(q.serial_unit_ids)=s.delta_pieces AND r.actor_user_id=e.actor_user_id AND q.actor_user_id=e.actor_user_id AND s.actor_user_id=e.actor_user_id))
 THEN RAISE EXCEPTION 'SERIAL_PACK_LOCATION_CUSTODY_RECONCILIATION_REQUIRED' USING ERRCODE='23514'; END IF;
 SELECT physical_base,reserved_base INTO v_physical,v_reserved FROM public.location_stock
   WHERE shop_id=p_shop AND location_id=p_location AND product_id=p_product FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'SERIAL_PACK_LOCATION_STOCK_REQUIRED' USING ERRCODE='23514'; END IF;
 SELECT count(*) FILTER(WHERE u.state IN ('AVAILABLE','ALLOCATED')),count(*) FILTER(WHERE u.state='ALLOCATED')
 INTO v_exact_physical,v_exact_reserved
 FROM public.electronics_serial_pack_memberships m JOIN public.electronics_serial_units u
   ON u.shop_id=m.shop_id AND u.id=m.unit_id
 WHERE m.shop_id=p_shop AND m.product_id=p_product AND m.location_id=p_location;
 IF v_physical<>v_exact_physical OR v_reserved<>v_exact_reserved THEN
   RAISE EXCEPTION 'SERIAL_PACK_LOCATION_STOCK_PARITY_REQUIRED' USING ERRCODE='23514'; END IF;
 SELECT * INTO v_target FROM public.electronics_serial_pack_containers WHERE shop_id=p_shop AND product_id=p_product
   AND location_id=p_location AND id=p_container FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'SERIAL_PACK_CONTAINER_MISSING' USING ERRCODE='23514'; END IF;
 IF p_kind='OPEN_CARTON' THEN
   IF v_target.kind<>'CARTON' OR v_target.state<>'SEALED' OR cardinality(v_selected)<>0
   THEN RAISE EXCEPTION 'SERIAL_PACK_CARTON_NOT_SEALED' USING ERRCODE='23514'; END IF;
   SELECT COALESCE(array_agg(id ORDER BY id),'{}') INTO v_children FROM public.electronics_serial_pack_containers
    WHERE shop_id=p_shop AND product_id=p_product AND location_id=p_location AND parent_carton_id=p_container
      AND kind='BOX' AND state='SEALED' AND receipt_line_id=v_target.receipt_line_id
      AND batch_key=v_target.batch_key AND expiry_date IS NOT DISTINCT FROM v_target.expiry_date;
   IF cardinality(v_children)<>v_target.capacity THEN RAISE EXCEPTION 'SERIAL_PACK_CARTON_CONTENTS' USING ERRCODE='23514'; END IF;
 ELSIF p_kind='OPEN_BOX' THEN
   IF v_target.kind<>'BOX' OR v_target.state<>'SEALED' OR v_target.parent_carton_id IS NOT NULL OR cardinality(v_selected)<>0
   THEN RAISE EXCEPTION 'SERIAL_PACK_BOX_NOT_ACCESSIBLE' USING ERRCODE='23514'; END IF;
   SELECT COALESCE(array_agg(m.unit_id ORDER BY m.unit_id),'{}') INTO v_units FROM public.electronics_serial_pack_memberships m
    JOIN public.electronics_serial_units u ON u.shop_id=m.shop_id AND u.id=m.unit_id
    WHERE m.shop_id=p_shop AND m.product_id=p_product AND m.location_id=p_location AND m.box_id=p_container
    AND m.receipt_line_id=v_target.receipt_line_id AND m.batch_key=v_target.batch_key
    AND m.expiry_date IS NOT DISTINCT FROM v_target.expiry_date AND u.state='AVAILABLE';
   IF cardinality(v_units)<>v_target.capacity THEN RAISE EXCEPTION 'SERIAL_PACK_BOX_CONTENTS' USING ERRCODE='23514'; END IF;
 ELSIF p_kind='REPACK_BOX' THEN
   IF v_target.kind<>'BOX' OR v_target.state<>'OPEN' OR v_target.parent_carton_id IS NOT NULL OR cardinality(v_selected)<>v_target.capacity
   THEN RAISE EXCEPTION 'SERIAL_PACK_REPACK_BOX_INVALID' USING ERRCODE='23514'; END IF;
   SELECT COALESCE(array_agg(m.unit_id ORDER BY m.unit_id),'{}') INTO v_units FROM public.electronics_serial_pack_memberships m
    JOIN public.electronics_serial_units u ON u.shop_id=m.shop_id AND u.id=m.unit_id
    WHERE m.shop_id=p_shop AND m.product_id=p_product AND m.location_id=p_location AND m.unit_id=ANY(v_selected)
      AND m.box_id IS NULL AND m.receipt_line_id=v_target.receipt_line_id AND m.batch_key=v_target.batch_key
      AND m.expiry_date IS NOT DISTINCT FROM v_target.expiry_date AND u.state='AVAILABLE';
   IF v_units<>v_selected THEN RAISE EXCEPTION 'SERIAL_PACK_REPACK_SOURCE_MISMATCH' USING ERRCODE='23514'; END IF;
 ELSE
   IF v_target.kind<>'CARTON' OR v_target.state<>'OPEN' OR cardinality(v_selected)<>v_target.capacity
   THEN RAISE EXCEPTION 'SERIAL_PACK_REPACK_CARTON_INVALID' USING ERRCODE='23514'; END IF;
   SELECT COALESCE(array_agg(id ORDER BY id),'{}') INTO v_children FROM public.electronics_serial_pack_containers
    WHERE shop_id=p_shop AND product_id=p_product AND location_id=p_location AND id=ANY(v_selected)
     AND kind='BOX' AND state='SEALED' AND parent_carton_id IS NULL AND receipt_line_id=v_target.receipt_line_id
     AND batch_key=v_target.batch_key AND expiry_date IS NOT DISTINCT FROM v_target.expiry_date;
   IF v_children<>v_selected THEN RAISE EXCEPTION 'SERIAL_PACK_REPACK_SOURCE_MISMATCH' USING ERRCODE='23514'; END IF;
 END IF;
 IF p_kind IN ('OPEN_CARTON','REPACK_CARTON') THEN
   SELECT COALESCE(array_agg(m.unit_id ORDER BY m.unit_id),'{}') INTO v_units FROM public.electronics_serial_pack_memberships m
    WHERE m.shop_id=p_shop AND m.product_id=p_product AND m.location_id=p_location AND m.box_id=ANY(v_children);
 END IF;
 -- Lock original serial rows against simultaneous custody transition.
 PERFORM 1 FROM public.electronics_serial_units WHERE shop_id=p_shop AND product_id=p_product AND id=ANY(v_units)
  AND state='AVAILABLE' ORDER BY id FOR SHARE;
 GET DIAGNOSTICS v_n=ROW_COUNT;
 IF v_n<>cardinality(v_units) THEN RAISE EXCEPTION 'SERIAL_PACK_SERIAL_NOT_AVAILABLE' USING ERRCODE='23514'; END IF;
 SELECT array_agg(x ORDER BY x) INTO v_affected FROM unnest(array_append(v_children,p_container)) x;
 v_before:=public.electronics_pack_location_snapshot(p_shop,p_product,p_location);
 -- Derive expected after state solely from locked persisted membership, not client snapshots.
 v_after:=jsonb_set(v_before,'{containers}',(
   SELECT COALESCE(jsonb_agg(CASE WHEN (c->>'id')::uuid=p_container
      THEN jsonb_set(c,'{state}',to_jsonb(CASE WHEN p_kind LIKE 'OPEN_%' THEN 'OPEN' ELSE 'SEALED' END))
      WHEN (c->>'id')::uuid=ANY(v_children)
      THEN jsonb_set(c,'{parentCartonId}',CASE WHEN p_kind='OPEN_CARTON' THEN 'null'::jsonb ELSE to_jsonb(p_container) END)
      ELSE c END ORDER BY c->>'id'),'[]'::jsonb)
   FROM jsonb_array_elements(v_before->'containers') c));
 IF p_kind IN ('OPEN_BOX','REPACK_BOX') THEN
   v_after:=jsonb_set(v_after,'{pieces}',(
    SELECT COALESCE(jsonb_agg(CASE WHEN (m->>'unitId')::uuid=ANY(v_units)
     THEN jsonb_set(m,'{boxId}',CASE WHEN p_kind='OPEN_BOX' THEN 'null'::jsonb ELSE to_jsonb(p_container) END)
     ELSE m END ORDER BY m->>'unitId'),'[]'::jsonb) FROM jsonb_array_elements(v_before->'pieces') m));
 END IF;
 INSERT INTO public.electronics_serial_pack_events(shop_id,id,product_id,actor_user_id,kind,idempotency_key,request_hash,
    receipt_line_id,before_state,after_state,affected_container_ids,affected_unit_ids)
 VALUES(p_shop,v_event,p_product,p_actor,p_kind,p_key,v_hash,v_target.receipt_line_id,v_before,v_after,v_affected,v_units);
 UPDATE public.electronics_serial_pack_containers SET state=CASE WHEN p_kind LIKE 'OPEN_%' THEN 'OPEN' ELSE 'SEALED' END,
    last_event_id=v_event WHERE shop_id=p_shop AND id=p_container;
 IF cardinality(v_children)>0 THEN
   UPDATE public.electronics_serial_pack_containers SET parent_carton_id=CASE WHEN p_kind='OPEN_CARTON' THEN NULL ELSE p_container END,
     last_event_id=v_event WHERE shop_id=p_shop AND id=ANY(v_children);
 END IF;
 IF p_kind IN ('OPEN_BOX','REPACK_BOX') THEN
   UPDATE public.electronics_serial_pack_memberships SET box_id=CASE WHEN p_kind='OPEN_BOX' THEN NULL ELSE p_container END,
     last_event_id=v_event WHERE shop_id=p_shop AND unit_id=ANY(v_units);
 END IF;
 IF public.electronics_pack_location_snapshot(p_shop,p_product,p_location) IS DISTINCT FROM v_after
 THEN RAISE EXCEPTION 'SERIAL_PACK_AFTER_STATE_DRIFT' USING ERRCODE='23514'; END IF;
 RETURN jsonb_build_object('eventId',v_event,'replayed',false,'plan',jsonb_build_object(
   'kind',p_kind,'containerId',p_container,'before',v_before,'after',v_after,
   'affectedContainerIds',v_affected,'affectedUnitIds',v_units,'canonicalStockDelta','0'));
END $op$;
