-- #54: whole-pack quarantine receipt only; no additional stock or money writer.
CREATE OR REPLACE FUNCTION public.g16_exact_sealed_transfer_roots(p_shop uuid,p_product uuid,p_ids uuid[],p_lane text)
 RETURNS uuid[] LANGUAGE plpgsql STABLE SET search_path=pg_catalog,public AS $roots$
DECLARE roots uuid[]; r uuid; members uuid[];
BEGIN
 SELECT coalesce(array_agg(DISTINCT coalesce(b.parent_carton_id,b.id)),'{}') INTO roots
 FROM public.electronics_serial_pack_memberships m JOIN public.electronics_serial_pack_containers b
 ON b.shop_id=m.shop_id AND b.id=m.box_id
 WHERE m.shop_id=p_shop AND m.product_id=p_product AND m.unit_id=ANY(p_ids);
 IF cardinality(roots)>0 AND p_lane NOT IN ('DISPATCH','ACCEPT','QUARANTINE','RETURN_START','RETURN_RECEIVE')
 THEN RAISE EXCEPTION 'SERIAL_TRANSFER_DAMAGED_PACK_REQUIRES_REVIEW' USING ERRCODE='23514'; END IF;
 FOREACH r IN ARRAY roots LOOP
  members:=public.g16_sealed_transfer_group_units(p_shop,p_product,r);
  IF NOT members <@ p_ids THEN RAISE EXCEPTION 'SERIAL_TRANSFER_WHOLE_PACK_REQUIRED' USING ERRCODE='23514'; END IF;
 END LOOP;
 RETURN roots;
END $roots$;

CREATE OR REPLACE FUNCTION public.g16_move_received_sealed_pack(p_shop uuid,p_event uuid,p_product uuid,p_root uuid,p_location uuid)
 RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog,public AS $move$
DECLARE root record; ev record; units uuid[]; containers uuid[]; moved uuid:=gen_random_uuid(); event_kind text; k text;
BEGIN
 IF current_user<>'ozzyl_g16_bill_poster' OR NOT pg_has_role(session_user,'ozzyl_g16_executor','USAGE')
 OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 THEN RAISE EXCEPTION 'SERIAL_TRANSFER_PACK_EXECUTOR_REQUIRED' USING ERRCODE='42501'; END IF;
 SELECT e.*,t.source_location_id,t.destination_location_id INTO ev FROM public.branch_transfer_events e
 JOIN public.branch_transfers t ON t.shop_id=e.shop_id AND t.id=e.transfer_id
 WHERE e.shop_id=p_shop AND e.id=p_event AND e.xmin::text=pg_current_xact_id()::text;
 IF NOT FOUND THEN RAISE EXCEPTION 'SERIAL_TRANSFER_PACK_EVENT_REQUIRED' USING ERRCODE='23514'; END IF;
 event_kind:=CASE WHEN ev.action='RETURN_RECEIVE' AND p_location=ev.source_location_id THEN 'TRANSFER_RETURN'
  WHEN ev.action='RECEIVE' AND p_location=ev.destination_location_id THEN 'TRANSFER_ACCEPT'
  WHEN ev.action='RECEIVE' AND p_location=(ev.event_detail->>'quarantineLocationId')::uuid THEN 'TRANSFER_QUARANTINE' END;
 IF event_kind IS NULL THEN RAISE EXCEPTION 'SERIAL_TRANSFER_PACK_LOCATION_INVALID' USING ERRCODE='23514'; END IF;
 SELECT * INTO root FROM public.electronics_serial_pack_containers WHERE shop_id=p_shop AND id=p_root AND product_id=p_product FOR UPDATE;
 IF NOT FOUND OR root.location_id<>ev.source_location_id THEN RAISE EXCEPTION 'SERIAL_TRANSFER_PACK_ORIGIN_INVALID' USING ERRCODE='23514'; END IF;
 units:=public.g16_sealed_transfer_group_units(p_shop,p_product,p_root);
 IF (SELECT count(*) FROM public.electronics_serial_units u WHERE u.shop_id=p_shop AND u.id=ANY(units) AND u.product_id=p_product
 AND u.state='AVAILABLE' AND u.custody_event_id=p_event AND u.custody_phase='AT_LOCATION' AND u.custody_location_id=p_location
 AND EXISTS(SELECT 1 FROM public.electronics_serial_events h WHERE h.shop_id=u.shop_id AND h.unit_id=u.id AND h.transfer_event_id=p_event AND h.event_type IN('TRANSFER_ACCEPTED','TRANSFER_RETURN_RECEIVED','TRANSFER_QUARANTINED') AND h.xmin::text=pg_current_xact_id()::text))<>cardinality(units)
 THEN RAISE EXCEPTION 'SERIAL_TRANSFER_PACK_EXACT_CUSTODY_REQUIRED' USING ERRCODE='23514'; END IF;
 SELECT array_agg(c.id ORDER BY c.id) INTO containers FROM public.electronics_serial_pack_containers c
 WHERE c.shop_id=p_shop AND (c.id=p_root OR c.parent_carton_id=p_root);
 -- A reverse receipt leaves the current location unchanged, with original
 -- transfer and per-unit events already providing the immutable history.
 IF root.location_id=p_location THEN RETURN; END IF;
 k:='G16PACK:'||p_event::text||':'||p_root::text;
 INSERT INTO public.electronics_serial_pack_events(shop_id,id,product_id,actor_user_id,kind,idempotency_key,request_hash,receipt_line_id,
   before_state,after_state,affected_container_ids,affected_unit_ids,transfer_event_id)
 VALUES(p_shop,moved,p_product,ev.actor_user_id,event_kind,k,encode(sha256(convert_to(k,'UTF8')),'hex'),root.receipt_line_id,
   jsonb_build_object('locationId',root.location_id,'rootId',p_root),
   jsonb_build_object('locationId',p_location,'rootId',p_root),containers,units,p_event);
 UPDATE public.electronics_serial_pack_containers SET origin_location_id=coalesce(origin_location_id,location_id),
   location_id=p_location,last_event_id=moved WHERE shop_id=p_shop AND id=ANY(containers);
 UPDATE public.electronics_serial_pack_memberships SET origin_location_id=coalesce(origin_location_id,location_id),
   location_id=p_location,last_event_id=moved WHERE shop_id=p_shop AND unit_id=ANY(units);
END $move$;

CREATE OR REPLACE FUNCTION public.g16_serial_apply_exact_transfer(p_shop uuid,p_event uuid,p_actor uuid,p_session text,p_role text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $apply$
DECLARE e record; p record; loc record; v_id uuid; v_count integer:=0; v_updated integer; roots uuid[]; root uuid;
BEGIN
 IF NOT pg_has_role(session_user,'ozzyl_g16_executor','USAGE') OR session_user='ozzyl_app'
 OR p_shop IS DISTINCT FROM NULLIF(current_setting('app.shop_id',true),'')::uuid
 THEN RAISE EXCEPTION 'SERIAL_TRANSFER_EXECUTOR_REQUIRED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,p_role,false);
 SELECT ev.*,t.source_location_id,t.destination_location_id INTO e
 FROM public.branch_transfer_events ev JOIN public.branch_transfers t
 ON t.shop_id=ev.shop_id AND t.id=ev.transfer_id
 WHERE ev.shop_id=p_shop AND ev.id=p_event AND ev.actor_user_id=p_actor
 AND ev.xmin::text=pg_current_xact_id()::text;
 IF NOT FOUND OR e.action NOT IN('DISPATCH','RECEIVE','RETURN_RECEIVE')
 THEN RAISE EXCEPTION 'SERIAL_ORIGINAL_TRANSFER_EVENT_REQUIRED' USING ERRCODE='23514'; END IF;
 PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'SERIAL_TRANSFER_ACTIVE_AUTHORITY_REQUIRED' USING ERRCODE='42501'; END IF;
 -- Recheck authorized source/destination and optional quarantine under the same
 -- locks, rather than trusting an application-supplied physical location.
 FOR loc IN SELECT * FROM public.inventory_locations WHERE shop_id=p_shop AND
  id IN(e.source_location_id,e.destination_location_id,(e.event_detail->>'quarantineLocationId')::uuid)
  ORDER BY id FOR SHARE LOOP
   IF NOT loc.active OR (loc.branch_id IS NULL AND p_role<>'OWNER')
     OR (loc.id IN(e.source_location_id,e.destination_location_id) AND loc.kind='QUARANTINE')
   THEN RAISE EXCEPTION 'SERIAL_TRANSFER_LOCATION_DENIED' USING ERRCODE='42501'; END IF;
   IF loc.branch_id IS NOT NULL THEN PERFORM public.g16_lock_active_branch(p_shop,loc.branch_id,p_actor,p_role); END IF;
 END LOOP;
 FOR p IN SELECT * FROM public.g16_serial_transfer_lanes(p_shop,p_event) ORDER BY product_id,lane LOOP
   PERFORM 1 FROM public.catalog_products WHERE shop_id=p_shop AND id=p.product_id
      AND active AND track_stock AND unit_code='PCS' FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'SERIAL_TRANSFER_PRODUCT_DENIED' USING ERRCODE='23514'; END IF;
   IF p.lane='QUARANTINE' AND NOT EXISTS(SELECT 1 FROM public.inventory_locations i
      WHERE i.shop_id=p_shop AND i.id=p.location_id AND i.active AND i.kind='QUARANTINE')
   THEN RAISE EXCEPTION 'SERIAL_TRANSFER_QUARANTINE_LOCATION_REQUIRED' USING ERRCODE='23514'; END IF;
   IF p.lane='LOSS' AND (p_role<>'OWNER' OR length(trim(COALESCE(e.event_detail->>'inspectionEvidence','')))<12)
   THEN RAISE EXCEPTION 'SERIAL_TRANSFER_LOSS_OWNER_EVIDENCE_REQUIRED' USING ERRCODE='42501'; END IF;
    roots:=public.g16_exact_sealed_transfer_roots(p_shop,p.product_id,p.ids,p.lane);
    FOREACH v_id IN ARRAY p.ids LOOP
     UPDATE public.electronics_serial_units u SET
       custody_phase=p.next_phase,
       custody_location_id=CASE WHEN p.next_phase='AT_LOCATION' THEN p.location_id END,
       custody_transfer_line_id=CASE WHEN p.next_phase<>'AT_LOCATION' THEN p.line_id END,
       custody_event_id=p_event,
       state=CASE WHEN p.next_phase='LOST' THEN 'TRANSFER_LOST' ELSE 'AVAILABLE' END
     FROM public.electronics_serial_pack_memberships m
     WHERE u.shop_id=p_shop AND u.id=v_id AND u.product_id=p.product_id AND u.state='AVAILABLE'
       AND m.shop_id=u.shop_id AND m.unit_id=u.id AND m.product_id=u.product_id AND m.receipt_line_id=u.receipt_line_id
       AND ((p.lane='DISPATCH' AND u.custody_phase IN ('ORIGIN','AT_LOCATION')
           AND COALESCE(u.custody_location_id,m.location_id)=e.source_location_id)
        OR (p.lane IN ('ACCEPT','QUARANTINE','LOSS','RETURN_START')
           AND u.custody_phase='FORWARD_TRANSIT' AND u.custody_transfer_line_id=p.line_id)
        OR (p.lane='RETURN_RECEIVE' AND u.custody_phase='REVERSE_TRANSIT' AND u.custody_transfer_line_id=p.line_id));
     GET DIAGNOSTICS v_updated=ROW_COUNT;
     IF v_updated<>1 THEN RAISE EXCEPTION 'SERIAL_TRANSFER_UNIT_NOT_IN_REQUIRED_CUSTODY' USING ERRCODE='23514'; END IF;
     INSERT INTO public.electronics_serial_events(shop_id,unit_id,event_type,actor_user_id,note,transfer_event_id)
       VALUES(p_shop,v_id,p.history_kind,p_actor,'Original G16 transfer custody',p_event);
     v_count:=v_count+1;
    END LOOP;
    IF p.lane IN ('ACCEPT','QUARANTINE','RETURN_RECEIVE') THEN
      FOREACH root IN ARRAY roots LOOP
       PERFORM public.g16_move_received_sealed_pack(p_shop,p_event,p.product_id,root,p.location_id);
      END LOOP;
    END IF;
  END LOOP;
  RETURN v_count;
END $apply$;

CREATE OR REPLACE FUNCTION public.g16_serial_verify_original_transfer_event() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $verify$
DECLARE p record; v_count bigint; total bigint:=0; roots uuid[]; root uuid;
BEGIN
 IF NEW.action NOT IN('DISPATCH','RECEIVE','RETURN_RECEIVE') THEN RETURN NULL; END IF;
 IF NEW.shop_id IS DISTINCT FROM NULLIF(current_setting('app.shop_id',true),'')::uuid
 THEN RAISE EXCEPTION 'SERIAL_TRANSFER_TENANT_CONTEXT_REQUIRED' USING ERRCODE='42501'; END IF;
 FOR p IN SELECT * FROM public.g16_serial_transfer_lanes(NEW.shop_id,NEW.id) LOOP
   IF p.movement_kind IS NOT NULL AND NOT EXISTS(
    SELECT 1 FROM public.location_stock_events s WHERE s.shop_id=NEW.shop_id AND s.product_id=p.product_id
     AND s.source_id=NEW.id AND s.source_kind=p.movement_kind AND s.actor_user_id=NEW.actor_user_id
     AND s.location_id=p.location_id AND s.delta_physical_base=p.delta AND s.delta_reserved_base=0
     AND s.xmin::text=pg_current_xact_id()::text)
   THEN RAISE EXCEPTION 'SERIAL_TRANSFER_ORIGINAL_LOCATION_MOVEMENT_REQUIRED' USING ERRCODE='23514'; END IF;
   IF p.lane='LOSS' AND NOT EXISTS(
    SELECT 1 FROM public.stock_movements s WHERE s.shop_id=NEW.shop_id AND s.product_id=p.product_id
    AND s.kind='OUT' AND s.actor_user_id=NEW.actor_user_id AND s.delta_pieces=-p.quantity
    AND s.reason='G16 approved transfer loss '||NEW.id::text AND s.xmin::text=pg_current_xact_id()::text)
   THEN RAISE EXCEPTION 'SERIAL_TRANSFER_LOSS_MOVEMENT_REQUIRED' USING ERRCODE='23514'; END IF;
   SELECT count(*) INTO v_count FROM public.electronics_serial_events ev
   JOIN public.electronics_serial_units u ON u.shop_id=ev.shop_id AND u.id=ev.unit_id
   WHERE ev.shop_id=NEW.shop_id AND ev.transfer_event_id=NEW.id AND ev.event_type=p.history_kind
     AND ev.actor_user_id=NEW.actor_user_id AND ev.unit_id=ANY(p.ids)
     AND ev.xmin::text=pg_current_xact_id()::text
     AND u.product_id=p.product_id AND u.custody_event_id=NEW.id AND u.custody_phase=p.next_phase
     AND u.custody_location_id IS NOT DISTINCT FROM CASE WHEN p.next_phase='AT_LOCATION' THEN p.location_id END
     AND u.custody_transfer_line_id IS NOT DISTINCT FROM CASE WHEN p.next_phase<>'AT_LOCATION' THEN p.line_id END;
   IF v_count<>p.quantity THEN RAISE EXCEPTION 'SERIAL_TRANSFER_EXACT_EVENT_COUNT_REQUIRED' USING ERRCODE='23514'; END IF;
    roots:=public.g16_exact_sealed_transfer_roots(NEW.shop_id,p.product_id,p.ids,p.lane);
    IF p.lane IN ('ACCEPT','QUARANTINE','RETURN_RECEIVE') THEN
      FOREACH root IN ARRAY roots LOOP
        IF NOT EXISTS(SELECT 1 FROM public.electronics_serial_pack_containers c
          WHERE c.shop_id=NEW.shop_id AND c.id=root AND c.location_id=p.location_id)
        OR (p.lane IN ('ACCEPT','QUARANTINE') AND NOT EXISTS(SELECT 1 FROM public.electronics_serial_pack_events e
          WHERE e.shop_id=NEW.shop_id AND e.transfer_event_id=NEW.id AND e.kind=CASE p.lane WHEN 'ACCEPT' THEN 'TRANSFER_ACCEPT' ELSE 'TRANSFER_QUARANTINE' END
          AND e.affected_container_ids @> ARRAY[root]
          AND e.affected_unit_ids=public.g16_sealed_transfer_group_units(NEW.shop_id,p.product_id,root)
          AND e.xmin::text=pg_current_xact_id()::text))
        THEN RAISE EXCEPTION 'SERIAL_TRANSFER_PACK_RECEIPT_REQUIRED' USING ERRCODE='23514'; END IF;
      END LOOP;
    END IF;
    total:=total+p.quantity;
   PERFORM public.g16_serial_assert_custody_conservation(NEW.shop_id,p.product_id);
 END LOOP;
 IF total<>(SELECT count(*) FROM public.electronics_serial_events
   WHERE shop_id=NEW.shop_id AND transfer_event_id=NEW.id)
 THEN RAISE EXCEPTION 'SERIAL_TRANSFER_UNEXPECTED_CUSTODY_EVENT' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $verify$;

-- An opened damaged pack is not automatically released or disposed. The owner
-- records exact physical inspection; original per-serial quarantine writers
-- decide subsequent release/disposal. No stock or money movement in this step.
ALTER TABLE public.electronics_serial_pack_events DROP CONSTRAINT electronics_serial_pack_events_kind_check,
 ADD CONSTRAINT electronics_serial_pack_events_kind_check CHECK(kind IN ('GRN','OPEN_CARTON','OPEN_BOX','REPACK_BOX','REPACK_CARTON','TRANSFER_ACCEPT','TRANSFER_RETURN','TRANSFER_QUARANTINE','QUARANTINE_OPEN'));

CREATE FUNCTION public.g16_open_quarantined_sealed_pack(p_shop uuid,p_root uuid,p_product uuid,p_location uuid,p_actor uuid,p_session text,p_epoch bigint,p_transfer uuid,p_key text,p_note text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $open$
DECLARE root record; units uuid[]; containers uuid[]; loc record; prior record; event_id uuid:=gen_random_uuid(); digest text; n bigint;
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 OR p_transfer IS NULL OR length(btrim(coalesce(p_note,''))) NOT BETWEEN 12 AND 400 OR length(coalesce(p_key,'')) NOT BETWEEN 16 AND 100
 THEN RAISE EXCEPTION 'G16_PACK_INSPECTION_PRINCIPAL_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,'OWNER',true);
 PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' AND epoch=p_epoch FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_PACK_INSPECTION_EPOCH_CHANGED' USING ERRCODE='42501'; END IF;
 SELECT branch_id INTO loc FROM public.inventory_locations WHERE shop_id=p_shop AND id=p_location AND kind='QUARANTINE' AND active FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_PACK_INSPECTION_LOCATION_INVALID' USING ERRCODE='23514'; END IF;
 IF loc.branch_id IS NOT NULL THEN PERFORM public.g16_lock_active_branch(p_shop,loc.branch_id,p_actor,'OWNER'); END IF;
 PERFORM 1 FROM public.catalog_products WHERE shop_id=p_shop AND id=p_product AND active AND track_stock AND unit_code='PCS' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_PACK_INSPECTION_PRODUCT_INVALID' USING ERRCODE='23514'; END IF;
 digest:=encode(sha256(convert_to(jsonb_build_array(p_shop,p_root,p_product,p_location,p_actor,p_transfer,btrim(p_note))::text,'UTF8')),'hex');
 SELECT * INTO prior FROM public.electronics_serial_pack_events WHERE shop_id=p_shop AND idempotency_key=p_key;
 IF FOUND THEN
   IF prior.kind<>'QUARANTINE_OPEN' OR prior.request_hash<>digest THEN RAISE EXCEPTION 'G16_PACK_INSPECTION_IDEMPOTENCY_MISMATCH' USING ERRCODE='23514'; END IF;
   RETURN jsonb_build_object('eventId',prior.id,'rootId',p_root,'locationId',p_location,'unitIds',prior.affected_unit_ids,'stockChanged',false,'moneyPosted',false,'replayed',true);
 END IF;
 SELECT * INTO root FROM public.electronics_serial_pack_containers WHERE shop_id=p_shop AND id=p_root AND product_id=p_product AND location_id=p_location FOR UPDATE;
 IF NOT FOUND OR root.state<>'SEALED' OR root.parent_carton_id IS NOT NULL THEN RAISE EXCEPTION 'G16_PACK_INSPECTION_ROOT_INVALID' USING ERRCODE='23514'; END IF;
 units:=public.g16_sealed_transfer_group_units(p_shop,p_product,p_root);
 SELECT array_agg(c.id ORDER BY c.id) INTO containers FROM public.electronics_serial_pack_containers c
 WHERE c.shop_id=p_shop AND (c.id=p_root OR c.parent_carton_id=p_root);
 -- Original immutable pack transfer event and unit custody must all agree.
 IF NOT EXISTS(SELECT 1 FROM public.electronics_serial_pack_events e WHERE e.shop_id=p_shop AND e.product_id=p_product
  AND e.id=root.last_event_id AND e.kind='TRANSFER_QUARANTINE' AND e.transfer_event_id=p_transfer AND e.affected_container_ids=containers
  AND e.affected_unit_ids=units AND e.receipt_line_id=root.receipt_line_id AND (e.after_state->>'locationId')::uuid=p_location)
 THEN RAISE EXCEPTION 'G16_PACK_INSPECTION_ORIGINAL_RECEIPT_REQUIRED' USING ERRCODE='23514'; END IF;
 PERFORM 1 FROM public.electronics_serial_units u WHERE u.shop_id=p_shop AND u.id=ANY(units) AND u.product_id=p_product
 AND u.state='AVAILABLE' AND u.custody_phase='AT_LOCATION' AND u.custody_location_id=p_location AND u.custody_event_id=p_transfer
 AND u.invoice_line_id IS NULL AND u.handover_line_id IS NULL
 AND EXISTS(SELECT 1 FROM public.electronics_serial_events e JOIN public.branch_transfer_events t ON t.shop_id=e.shop_id AND t.id=e.transfer_event_id
 JOIN public.location_stock_events s ON s.shop_id=t.shop_id AND s.source_id=t.id AND s.source_kind='TRANSFER_QUARANTINE' AND s.location_id=p_location AND s.product_id=p_product AND s.actor_user_id=t.actor_user_id
 WHERE e.shop_id=p_shop AND e.unit_id=u.id AND e.transfer_event_id=p_transfer AND e.event_type='TRANSFER_QUARANTINED' AND t.action='RECEIVE')
 ORDER BY u.id FOR UPDATE;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>cardinality(units) THEN RAISE EXCEPTION 'G16_PACK_INSPECTION_EXACT_UNITS_REQUIRED' USING ERRCODE='23514'; END IF;
 PERFORM public.g16_serial_assert_custody_conservation(p_shop,p_product);
 INSERT INTO public.electronics_serial_pack_events(shop_id,id,product_id,actor_user_id,kind,idempotency_key,request_hash,receipt_line_id,before_state,after_state,affected_container_ids,affected_unit_ids)
 VALUES(p_shop,event_id,p_product,p_actor,'QUARANTINE_OPEN',p_key,digest,root.receipt_line_id,
 jsonb_build_object('rootId',p_root,'locationId',p_location,'originalTransferId',p_transfer,'state','SEALED'),
 jsonb_build_object('rootId',p_root,'locationId',p_location,'originalTransferId',p_transfer,'state','OPEN','inspectionEvidence',btrim(p_note)),containers,units);
 UPDATE public.electronics_serial_pack_containers SET state='OPEN',parent_carton_id=NULL,last_event_id=event_id WHERE shop_id=p_shop AND id=ANY(containers);
 UPDATE public.electronics_serial_pack_memberships SET box_id=NULL,last_event_id=event_id WHERE shop_id=p_shop AND unit_id=ANY(units);
 PERFORM public.g16_serial_assert_custody_conservation(p_shop,p_product);
 RETURN jsonb_build_object('eventId',event_id,'rootId',p_root,'locationId',p_location,'unitIds',units,'stockChanged',false,'moneyPosted',false,'replayed',false);
END $open$;
ALTER FUNCTION public.g16_open_quarantined_sealed_pack(uuid,uuid,uuid,uuid,uuid,text,bigint,uuid,text,text) OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.g16_open_quarantined_sealed_pack(uuid,uuid,uuid,uuid,uuid,text,bigint,uuid,text,text) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
GRANT EXECUTE ON FUNCTION public.g16_open_quarantined_sealed_pack(uuid,uuid,uuid,uuid,uuid,text,bigint,uuid,text,text) TO ozzyl_app;

