-- QA-only additive candidate: opened-box units follow exact accepted loose custody.
-- Existing originally loose legacy membership remains unchanged; no historical relocation guessed.
CREATE FUNCTION public.g16_move_received_open_loose(p_shop uuid,p_event uuid,p_product uuid,p_unit uuid,p_location uuid)
 RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog,public AS $move$
DECLARE m record; e record; k text; eid uuid:=gen_random_uuid();
BEGIN
 IF current_user<>'ozzyl_g16_bill_poster' OR NOT pg_has_role(session_user,'ozzyl_g16_executor','USAGE')
 OR p_shop IS NULL OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 THEN RAISE EXCEPTION 'SERIAL_TRANSFER_OPEN_LOOSE_EXECUTOR_REQUIRED' USING ERRCODE='42501'; END IF;
 SELECT pm.*,h.kind AS prior_kind INTO m FROM public.electronics_serial_pack_memberships pm
 JOIN public.electronics_serial_pack_events h ON h.shop_id=pm.shop_id AND h.id=pm.last_event_id
 WHERE pm.shop_id=p_shop AND pm.product_id=p_product AND pm.unit_id=p_unit AND pm.box_id IS NULL
 FOR UPDATE OF pm;
 IF NOT FOUND OR (m.origin_location_id IS NULL AND m.prior_kind<>'OPEN_BOX') THEN RETURN; END IF;
 SELECT ev.*,t.source_location_id,t.destination_location_id INTO e FROM public.branch_transfer_events ev
 JOIN public.branch_transfers t ON t.shop_id=ev.shop_id AND t.id=ev.transfer_id
 WHERE ev.shop_id=p_shop AND ev.id=p_event AND ev.action='RECEIVE'
 AND ev.xmin::text=pg_current_xact_id()::text;
 IF NOT FOUND OR e.destination_location_id IS DISTINCT FROM p_location OR e.source_location_id IS DISTINCT FROM m.location_id
 OR e.source_location_id=e.destination_location_id
 THEN RAISE EXCEPTION 'SERIAL_TRANSFER_OPEN_LOOSE_SOURCE_RECONCILIATION_REQUIRED' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.electronics_serial_units u
 JOIN public.electronics_serial_events h ON h.shop_id=u.shop_id AND h.unit_id=u.id
 WHERE u.shop_id=p_shop AND u.id=p_unit AND u.product_id=p_product AND u.receipt_line_id=m.receipt_line_id
 AND u.state='AVAILABLE' AND u.custody_phase='AT_LOCATION' AND u.custody_location_id=p_location
 AND u.custody_event_id=p_event AND h.transfer_event_id=p_event AND h.event_type='TRANSFER_ACCEPTED'
 AND h.actor_user_id=e.actor_user_id AND h.xmin::text=pg_current_xact_id()::text)
 THEN RAISE EXCEPTION 'SERIAL_TRANSFER_OPEN_LOOSE_EXACT_EVENT_REQUIRED' USING ERRCODE='23514'; END IF;
 k:='G16LOOSE:'||p_event::text||':'||p_unit::text;
 INSERT INTO public.electronics_serial_pack_events(shop_id,id,product_id,actor_user_id,kind,idempotency_key,request_hash,receipt_line_id,
 before_state,after_state,affected_container_ids,affected_unit_ids,transfer_event_id)
 VALUES(p_shop,eid,p_product,e.actor_user_id,'TRANSFER_ACCEPT',k,encode(sha256(convert_to(k,'UTF8')),'hex'),m.receipt_line_id,
 jsonb_build_object('locationId',m.location_id,'unitId',p_unit),jsonb_build_object('locationId',p_location,'unitId',p_unit),'{}',ARRAY[p_unit],p_event);
 UPDATE public.electronics_serial_pack_memberships SET origin_location_id=coalesce(origin_location_id,location_id),
 location_id=p_location,last_event_id=eid WHERE shop_id=p_shop AND unit_id=p_unit AND box_id IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'SERIAL_TRANSFER_OPEN_LOOSE_MEMBERSHIP_RACE' USING ERRCODE='23514'; END IF;
END $move$;
ALTER FUNCTION public.g16_move_received_open_loose(uuid,uuid,uuid,uuid,uuid) OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.g16_move_received_open_loose(uuid,uuid,uuid,uuid,uuid) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor,ozzyl_g16_expiry_executor;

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
    IF p.lane='DISPATCH' AND EXISTS(
      SELECT 1 FROM public.electronics_serial_pack_memberships m
      JOIN public.electronics_serial_pack_events h ON h.shop_id=m.shop_id AND h.id=m.last_event_id
      WHERE m.shop_id=p_shop AND m.product_id=p.product_id AND m.unit_id=ANY(p.ids) AND m.box_id IS NULL
        AND (m.origin_location_id IS NOT NULL OR h.kind='OPEN_BOX')
        AND m.location_id IS DISTINCT FROM e.source_location_id
    ) THEN RAISE EXCEPTION 'SERIAL_TRANSFER_OPEN_LOOSE_SOURCE_RECONCILIATION_REQUIRED' USING ERRCODE='23514'; END IF;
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
     IF p.lane='ACCEPT' THEN
       PERFORM public.g16_move_received_open_loose(p_shop,p_event,p.product_id,v_id,p.location_id);
     END IF;
     v_count:=v_count+1;
    END LOOP;
    IF p.lane IN ('ACCEPT','RETURN_RECEIVE') THEN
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
    IF p.lane IN ('ACCEPT','RETURN_RECEIVE') THEN
      FOREACH root IN ARRAY roots LOOP
        IF NOT EXISTS(SELECT 1 FROM public.electronics_serial_pack_containers c
          WHERE c.shop_id=NEW.shop_id AND c.id=root AND c.location_id=p.location_id)
        OR (p.lane='ACCEPT' AND NOT EXISTS(SELECT 1 FROM public.electronics_serial_pack_events e
          WHERE e.shop_id=NEW.shop_id AND e.transfer_event_id=NEW.id AND e.kind='TRANSFER_ACCEPT'
          AND e.affected_container_ids @> ARRAY[root]
          AND e.affected_unit_ids=public.g16_sealed_transfer_group_units(NEW.shop_id,p.product_id,root)
          AND e.xmin::text=pg_current_xact_id()::text))
        THEN RAISE EXCEPTION 'SERIAL_TRANSFER_PACK_RECEIPT_REQUIRED' USING ERRCODE='23514'; END IF;
      END LOOP;
    END IF;
    IF p.lane='ACCEPT' AND EXISTS(
      SELECT 1 FROM public.electronics_serial_pack_memberships m
      JOIN public.electronics_serial_pack_events prior ON prior.shop_id=m.shop_id AND prior.id=m.last_event_id
      WHERE m.shop_id=NEW.shop_id AND m.product_id=p.product_id AND m.unit_id=ANY(p.ids) AND m.box_id IS NULL
      AND (m.origin_location_id IS NOT NULL OR prior.kind='OPEN_BOX')
      AND (m.location_id IS DISTINCT FROM p.location_id OR prior.transfer_event_id IS DISTINCT FROM NEW.id
        OR prior.kind<>'TRANSFER_ACCEPT' OR prior.affected_unit_ids IS DISTINCT FROM ARRAY[m.unit_id]
        OR cardinality(prior.affected_container_ids)<>0 OR prior.xmin::text<>pg_current_xact_id()::text)
    ) THEN RAISE EXCEPTION 'SERIAL_TRANSFER_OPEN_LOOSE_RECEIPT_REQUIRED' USING ERRCODE='23514'; END IF;
    total:=total+p.quantity;
   PERFORM public.g16_serial_assert_custody_conservation(NEW.shop_id,p.product_id);
 END LOOP;
 IF total<>(SELECT count(*) FROM public.electronics_serial_events
   WHERE shop_id=NEW.shop_id AND transfer_event_id=NEW.id)
 THEN RAISE EXCEPTION 'SERIAL_TRANSFER_UNEXPECTED_CUSTODY_EVENT' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $verify$;
