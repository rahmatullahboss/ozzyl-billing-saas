-- Proposed QA-only exact serialized partial return extension of original C writer.
-- No independent stock or money owner. Preserve original invoice and handover.
ALTER TABLE public.electronics_serial_events ADD COLUMN order_partial_return_id uuid,
 ADD FOREIGN KEY(shop_id,order_partial_return_id,invoice_line_id) REFERENCES public.invoice_order_partial_return_lines(shop_id,partial_return_id,invoice_line_id),
 ADD CHECK(order_partial_return_id IS NULL OR (invoice_line_id IS NOT NULL AND order_return_id IS NULL AND supplier_return_id IS NULL AND transfer_event_id IS NULL AND event_type IN('RETURNED','RESTOCKED','RELEASED')));
CREATE UNIQUE INDEX serial_partial_return_event_once ON public.electronics_serial_events(shop_id,order_partial_return_id,unit_id,event_type) WHERE order_partial_return_id IS NOT NULL;
CREATE TABLE public.electronics_serial_partial_return_units(
 shop_id uuid NOT NULL, partial_return_id uuid NOT NULL, invoice_line_id uuid NOT NULL,
 unit_id uuid NOT NULL, container_id uuid, handover_line_id uuid,
 action text NOT NULL CHECK(action IN('RECEIVED','RELEASED')), actor_user_id uuid NOT NULL REFERENCES public.users(id),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(shop_id,partial_return_id,unit_id),
 UNIQUE(shop_id,invoice_line_id,unit_id),
 FOREIGN KEY(shop_id,partial_return_id,invoice_line_id) REFERENCES public.invoice_order_partial_return_lines(shop_id,partial_return_id,invoice_line_id),
 FOREIGN KEY(shop_id,invoice_line_id,container_id) REFERENCES public.electronics_serial_pack_invoice_groups(shop_id,invoice_line_id,container_id),
 FOREIGN KEY(shop_id,unit_id) REFERENCES public.electronics_serial_units(shop_id,id),
 CHECK((action='RECEIVED')=(handover_line_id IS NOT NULL))
);
ALTER TABLE public.electronics_serial_partial_return_units ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.electronics_serial_partial_return_units FORCE ROW LEVEL SECURITY;
CREATE POLICY serial_partial_return_tenant ON public.electronics_serial_partial_return_units
 USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON public.electronics_serial_partial_return_units FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
GRANT SELECT ON public.electronics_serial_partial_return_units TO ozzyl_app;
GRANT SELECT,INSERT ON public.electronics_serial_partial_return_units TO ozzyl_g16_bill_poster;
CREATE FUNCTION public.g16_serial_partial_return_evidence_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $guard$
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'SERIAL_PARTIAL_RETURN_IMMUTABLE' USING ERRCODE='42501'; END IF;
 IF current_user<>'ozzyl_g16_bill_poster' OR session_user<>'ozzyl_app' OR NOT EXISTS(
 SELECT 1 FROM public.invoice_order_partial_return_lines l JOIN public.invoice_order_partial_returns r ON r.shop_id=l.shop_id AND r.id=l.partial_return_id AND r.invoice_id=l.invoice_id
 WHERE l.shop_id=NEW.shop_id AND l.partial_return_id=NEW.partial_return_id AND l.invoice_line_id=NEW.invoice_line_id AND r.actor_user_id=NEW.actor_user_id
 AND l.xmin::text=pg_current_xact_id()::text AND r.xmin::text=pg_current_xact_id()::text
 AND ((NEW.action='RECEIVED' AND l.restocked_pieces>0 AND l.inspected AND l.restockable) OR (NEW.action='RELEASED' AND l.released_pieces>0)))
 THEN RAISE EXCEPTION 'SERIAL_PARTIAL_RETURN_ORIGINAL_HEADER_REQUIRED' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $guard$;
REVOKE ALL ON FUNCTION public.g16_serial_partial_return_evidence_guard() FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
CREATE TRIGGER serial_partial_return_evidence_guard BEFORE INSERT OR UPDATE OR DELETE ON public.electronics_serial_partial_return_units FOR EACH ROW EXECUTE FUNCTION public.g16_serial_partial_return_evidence_guard();
CREATE FUNCTION public.g16_serial_partial_return_event_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $guard$
BEGIN
 IF NEW.order_partial_return_id IS NOT NULL AND (current_user<>'ozzyl_g16_bill_poster' OR session_user<>'ozzyl_app' OR NOT EXISTS(
 SELECT 1 FROM public.electronics_serial_partial_return_units q WHERE q.shop_id=NEW.shop_id AND q.partial_return_id=NEW.order_partial_return_id
 AND q.invoice_line_id=NEW.invoice_line_id AND q.unit_id=NEW.unit_id AND q.actor_user_id=NEW.actor_user_id
 AND q.xmin::text=pg_current_xact_id()::text AND ((q.action='RECEIVED' AND NEW.event_type IN('RETURNED','RESTOCKED') AND (NEW.event_type='RESTOCKED' OR q.handover_line_id=NEW.handover_line_id)) OR (q.action='RELEASED' AND NEW.event_type='RELEASED'))))
 THEN RAISE EXCEPTION 'SERIAL_PARTIAL_RETURN_EVENT_UNPROVEN' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $guard$;
REVOKE ALL ON FUNCTION public.g16_serial_partial_return_event_guard() FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
CREATE TRIGGER serial_partial_return_event_guard BEFORE INSERT ON public.electronics_serial_events FOR EACH ROW EXECUTE FUNCTION public.g16_serial_partial_return_event_guard();

-- Called only from original stock writer after immutable partial line and original movement exist.
CREATE FUNCTION public.g16_apply_exact_serial_partial_return(p_shop uuid,p_invoice uuid,p_return uuid,p_line uuid,p_actor uuid,p_item jsonb)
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
 IF NOT FOUND OR l.product_id IS NULL OR l.source_location_id IS NULL OR (t.restocked_pieces+t.released_pieces) NOT BETWEEN 1 AND 500
 OR t.received_quantity<>trunc(t.received_quantity) OR t.unhanded_quantity<>trunc(t.unhanded_quantity)
 THEN RAISE EXCEPTION 'SERIAL_PARTIAL_RETURN_LINE_INVALID' USING ERRCODE='23514'; END IF;
 v_packed:=EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups WHERE shop_id=p_shop AND invoice_line_id=p_line);
 IF v_packed THEN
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
    AND u.custody_phase='ORIGIN' AND m.location_id=l.source_location_id AND m.box_id=ANY(g.box_ids))<>g.selling_factor
   THEN RAISE EXCEPTION 'SERIAL_PARTIAL_RETURN_GROUP_NOT_WHOLE' USING ERRCODE='23514'; END IF;
   INSERT INTO public.electronics_serial_partial_return_units(shop_id,partial_return_id,invoice_line_id,unit_id,container_id,handover_line_id,action,actor_user_id)
    SELECT p_shop,p_return,p_line,u.id,g.container_id,u.handover_line_id,v_action,p_actor FROM public.electronics_serial_units u WHERE u.shop_id=p_shop AND u.id=ANY(g.unit_ids);
   selected:=selected||g.unit_ids;
  END LOOP;
 ELSE
  IF p_item ?| ARRAY['physicalPackIds','releasePhysicalPackIds','intactSealsInspected'] OR COALESCE(l.selling_factor,1)<>1
  THEN RAISE EXCEPTION 'SERIAL_PARTIAL_RETURN_LOOSE_FACTOR_INVALID' USING ERRCODE='23514'; END IF;
  SELECT COALESCE(array_agg(upper(btrim(x))),'{}') INTO recv_keys FROM jsonb_array_elements_text(COALESCE(p_item->'serialNumbers','[]')) x;
  SELECT COALESCE(array_agg(upper(btrim(x))),'{}') INTO rel_keys FROM jsonb_array_elements_text(COALESCE(p_item->'releaseSerialNumbers','[]')) x;
  IF cardinality(recv_keys)<>t.restocked_pieces OR cardinality(rel_keys)<>t.released_pieces OR recv_keys&&rel_keys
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
 IF nrec<>t.restocked_pieces OR nrel<>t.released_pieces THEN RAISE EXCEPTION 'SERIAL_PARTIAL_RETURN_QUANTITY_MISMATCH' USING ERRCODE='23514'; END IF;
 FOR v_unit IN SELECT q.*,s.state FROM public.electronics_serial_partial_return_units q JOIN public.electronics_serial_units s ON s.shop_id=q.shop_id AND s.id=q.unit_id
 WHERE q.shop_id=p_shop AND q.partial_return_id=p_return AND q.invoice_line_id=p_line ORDER BY q.unit_id LOOP
  IF v_unit.action='RECEIVED' THEN
   IF NOT EXISTS(SELECT 1 FROM public.invoice_handover_lines h JOIN public.electronics_serial_events ev ON ev.shop_id=h.shop_id AND ev.invoice_line_id=h.invoice_line_id AND ev.handover_line_id=h.id
      WHERE h.shop_id=p_shop AND h.invoice_id=p_invoice AND h.invoice_line_id=p_line AND h.id=v_unit.handover_line_id AND ev.unit_id=v_unit.unit_id AND ev.event_type='DELIVERED')
   THEN RAISE EXCEPTION 'SERIAL_PARTIAL_RETURN_ORIGINAL_HANDOVER_REQUIRED' USING ERRCODE='23514'; END IF;
   UPDATE public.electronics_serial_units SET state='RETURN_QUARANTINE' WHERE shop_id=p_shop AND id=v_unit.unit_id AND invoice_line_id=p_line AND state='DELIVERED';
   IF NOT FOUND THEN RAISE EXCEPTION 'SERIAL_PARTIAL_RETURN_RACE' USING ERRCODE='23514'; END IF;
   INSERT INTO public.electronics_serial_events(shop_id,unit_id,event_type,invoice_line_id,handover_line_id,actor_user_id,note,order_partial_return_id)
   VALUES(p_shop,v_unit.unit_id,'RETURNED',p_line,v_unit.handover_line_id,p_actor,'Original inspected partial receipt',p_return);
   UPDATE public.electronics_serial_units SET state='AVAILABLE',invoice_line_id=NULL,handover_line_id=NULL WHERE shop_id=p_shop AND id=v_unit.unit_id AND invoice_line_id=p_line AND state='RETURN_QUARANTINE';
   IF NOT FOUND THEN RAISE EXCEPTION 'SERIAL_PARTIAL_RETURN_RACE' USING ERRCODE='23514'; END IF;
   INSERT INTO public.electronics_serial_events(shop_id,unit_id,event_type,invoice_line_id,actor_user_id,note,order_partial_return_id)
   VALUES(p_shop,v_unit.unit_id,'RESTOCKED',p_line,p_actor,'Inspected saleable original partial return',p_return);
  ELSE
   UPDATE public.electronics_serial_units SET state='AVAILABLE',invoice_line_id=NULL,handover_line_id=NULL WHERE shop_id=p_shop AND id=v_unit.unit_id AND invoice_line_id=p_line AND state='ALLOCATED' AND handover_line_id IS NULL;
   IF NOT FOUND THEN RAISE EXCEPTION 'SERIAL_PARTIAL_RELEASE_RACE' USING ERRCODE='23514'; END IF;
   INSERT INTO public.electronics_serial_events(shop_id,unit_id,event_type,invoice_line_id,actor_user_id,note,order_partial_return_id)
   VALUES(p_shop,v_unit.unit_id,'RELEASED',p_line,p_actor,'Original partial reservation release',p_return);
  END IF;
 END LOOP;
 PERFORM public.g16_serial_assert_custody_conservation(p_shop,l.product_id);
END $partial$;
ALTER FUNCTION public.g16_apply_exact_serial_partial_return(uuid,uuid,uuid,uuid,uuid,jsonb) OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.g16_apply_exact_serial_partial_return(uuid,uuid,uuid,uuid,uuid,jsonb) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;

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

CREATE OR REPLACE FUNCTION public.g16_apply_original_partial_return(
 p_shop uuid,p_invoice uuid,p_return uuid,p_actor uuid,p_session text,p_epoch bigint,p_shift uuid,p_items jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE i record; r record; l record; p record; s record; c record; f record; x jsonb;
 old_credit numeric; old_refund numeric; gross numeric; allocated numeric:=0; line_net numeric; line_credit numeric;
 prior_qty numeric; prior_unhanded numeric; prior_received numeric; prior_credit numeric;
 qty numeric; unhanded numeric; received numeric; factor numeric; rel bigint; restore bigint;
 total_credit numeric:=0; remaining numeric:=0; physical bigint; reserved bigint; transit bigint; claimed bigint;
 release_id uuid; move_id uuid; effects jsonb:='[]'; branch uuid; v_serial boolean;
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_PRINCIPAL_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,'OWNER',true);
 PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' AND epoch=p_epoch FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_EPOCH_CHANGED' USING ERRCODE='42501'; END IF;
 SELECT * INTO i FROM public.invoices WHERE shop_id=p_shop AND id=p_invoice FOR UPDATE;
 IF NOT FOUND OR NOT i.tracked_order OR i.status<>'POSTED' OR i.issue_branch_id IS NULL OR i.total_minor<=0
 THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_INVOICE_INVALID' USING ERRCODE='23514'; END IF;
 SELECT *,xmin::text AS xid INTO r FROM public.invoice_order_partial_returns WHERE shop_id=p_shop AND invoice_id=p_invoice AND id=p_return;
 IF NOT FOUND OR r.xid<>pg_current_xact_id()::text OR r.actor_user_id<>p_actor OR
 EXISTS(SELECT 1 FROM public.invoice_order_partial_return_lines WHERE shop_id=p_shop AND partial_return_id=p_return)
 OR jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 50
 OR (SELECT count(DISTINCT e->>'invoiceLineId') FROM jsonb_array_elements(p_items) e)<>jsonb_array_length(p_items)
 THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_EVENT_INVALID' USING ERRCODE='23514'; END IF;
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
   OR (received>0 AND (x->>'returnLocationId' IS DISTINCT FROM l.source_location_id::text OR x->'inspected' IS DISTINCT FROM 'true'::jsonb OR x->'restockable' IS DISTINCT FROM 'true'::jsonb))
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
    PERFORM public.g16_serial_assert_custody_conservation(p_shop,p.id);
   ELSIF x ?| ARRAY['serialNumbers','releaseSerialNumbers','physicalPackIds','releasePhysicalPackIds','intactSealsInspected'] THEN
    RAISE EXCEPTION 'SERIAL_PARTIAL_RETURN_UNTRACKED_EVIDENCE' USING ERRCODE='23514';
   END IF;
   SELECT branch_id INTO branch FROM public.inventory_locations WHERE shop_id=p_shop AND id=l.source_location_id AND active AND kind='SALEABLE' FOR SHARE;
  IF NOT FOUND OR branch IS DISTINCT FROM i.issue_branch_id THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_LOCATION_INVALID' USING ERRCODE='23514'; END IF;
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
  rel:=unhanded*factor;restore:=received*factor;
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
  INSERT INTO public.invoice_order_partial_return_lines(shop_id,partial_return_id,invoice_id,invoice_line_id,quantity,unhanded_quantity,received_quantity,released_pieces,restocked_pieces,credit_minor,inspected,restockable)
  VALUES(p_shop,p_return,p_invoice,l.id,qty,unhanded,received,rel,restore,line_credit,received>0,received>0);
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
ALTER FUNCTION public.g16_apply_original_partial_return(uuid,uuid,uuid,uuid,text,bigint,uuid,jsonb) OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.g16_apply_original_partial_return(uuid,uuid,uuid,uuid,text,bigint,uuid,jsonb) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
GRANT EXECUTE ON FUNCTION public.g16_apply_original_partial_return(uuid,uuid,uuid,uuid,text,bigint,uuid,jsonb) TO ozzyl_app;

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

-- QA only. After combined sealed/loose full return derivative. No new external functions.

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
          AND EXISTS(SELECT 1 FROM public.electronics_serial_events prior WHERE prior.shop_id=q.shop_id AND prior.unit_id=q.unit_id AND prior.order_partial_return_id=q.partial_return_id AND prior.invoice_line_id=q.invoice_line_id AND prior.event_type='RETURNED' AND prior.actor_user_id=q.actor_user_id))))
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
