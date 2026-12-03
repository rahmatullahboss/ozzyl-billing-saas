-- QA-only successor: opened pack membership follows original transfer quarantine and inspected release.
ALTER TABLE public.electronics_serial_pack_events
 DROP CONSTRAINT electronics_serial_pack_events_kind_check,
 ADD CONSTRAINT electronics_serial_pack_events_kind_check CHECK(kind IN ('GRN','OPEN_CARTON','OPEN_BOX','REPACK_BOX','REPACK_CARTON','TRANSFER_ACCEPT','TRANSFER_RETURN','TRANSFER_QUARANTINE','QUARANTINE_OPEN','QUARANTINE_RELEASE')),
 ADD COLUMN inspection_event_id uuid,
 ADD FOREIGN KEY(shop_id,inspection_event_id) REFERENCES public.electronics_serial_events(shop_id,id),
 ADD CONSTRAINT serial_pack_inspection_event_kind CHECK((inspection_event_id IS NOT NULL)=(kind='QUARANTINE_RELEASE'));
CREATE UNIQUE INDEX serial_pack_inspection_receipt_once ON public.electronics_serial_pack_events(shop_id,inspection_event_id) WHERE inspection_event_id IS NOT NULL;

CREATE FUNCTION public.g16_pack_release_proven(p_shop uuid,p_event uuid,p_product uuid,p_unit uuid,p_src uuid,p_dst uuid,p_actor uuid)
 RETURNS boolean LANGUAGE sql SET search_path=pg_catalog,public AS $proof$
 SELECT EXISTS(SELECT 1 FROM public.electronics_serial_events e JOIN public.electronics_serial_units u ON u.shop_id=e.shop_id AND u.id=e.unit_id
 JOIN public.location_stock_events f ON f.shop_id=e.shop_id AND f.source_id=e.id AND f.source_kind='QUARANTINE_RELEASE' AND f.location_id=p_src AND f.delta_physical_base=-1
 JOIN public.location_stock_events t ON t.shop_id=e.shop_id AND t.source_id=e.id AND t.source_kind='QUARANTINE_RELEASE' AND t.location_id=p_dst AND t.delta_physical_base=1
 WHERE e.shop_id=p_shop AND e.id=p_event AND e.unit_id=p_unit AND e.event_type='QUARANTINE_RELEASED'
 AND e.inspection_source_id=p_src AND e.inspection_destination_id=p_dst AND e.actor_user_id=p_actor
 AND e.xmin::text=pg_current_xact_id()::text AND f.xmin::text=pg_current_xact_id()::text AND t.xmin::text=pg_current_xact_id()::text
 AND f.product_id=p_product AND t.product_id=p_product AND u.product_id=p_product
 AND f.actor_user_id=p_actor AND t.actor_user_id=p_actor AND f.delta_reserved_base=0 AND t.delta_reserved_base=0
 AND u.custody_inspection_id=e.id AND u.custody_location_id=p_dst AND u.state='AVAILABLE')
$proof$;
ALTER FUNCTION public.g16_pack_release_proven(uuid,uuid,uuid,uuid,uuid,uuid,uuid) OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.g16_pack_release_proven(uuid,uuid,uuid,uuid,uuid,uuid,uuid) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor,ozzyl_g16_expiry_executor;

CREATE FUNCTION public.g16_pack_inspection_event_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $guard$
BEGIN
 IF NEW.kind='QUARANTINE_RELEASE' THEN
  IF current_user<>'ozzyl_g16_bill_poster' OR session_user<>'ozzyl_app'
   OR NEW.shop_id IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
   OR cardinality(NEW.affected_unit_ids)<>1 OR cardinality(NEW.affected_container_ids)<>0
   OR NOT public.g16_pack_release_proven(NEW.shop_id,NEW.inspection_event_id,NEW.product_id,NEW.affected_unit_ids[1],
      (NEW.before_state->>'locationId')::uuid,(NEW.after_state->>'locationId')::uuid,NEW.actor_user_id)
  THEN RAISE EXCEPTION 'G16_PACK_INSPECTION_EVENT_DENIED' USING ERRCODE='42501'; END IF;
 END IF;
 RETURN NEW;
END $guard$;
REVOKE ALL ON FUNCTION public.g16_pack_inspection_event_guard() FROM PUBLIC,ozzyl_app,ozzyl_g16_executor,ozzyl_g16_expiry_executor;
CREATE TRIGGER g16_pack_inspection_event_guard BEFORE INSERT ON public.electronics_serial_pack_events FOR EACH ROW EXECUTE FUNCTION public.g16_pack_inspection_event_guard();

CREATE FUNCTION public.g16_move_released_open_loose(p_shop uuid,p_event uuid,p_product uuid,p_unit uuid,p_src uuid,p_dst uuid,p_actor uuid)
 RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog,public AS $move$
DECLARE m record; k text; eid uuid:=gen_random_uuid();
BEGIN
 IF current_user<>'ozzyl_g16_bill_poster' OR session_user<>'ozzyl_app'
 OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 THEN RAISE EXCEPTION 'G16_PACK_INSPECTION_WRITER_REQUIRED' USING ERRCODE='42501'; END IF;
 SELECT pm.*,h.kind AS prior_kind INTO m FROM public.electronics_serial_pack_memberships pm
 JOIN public.electronics_serial_pack_events h ON h.shop_id=pm.shop_id AND h.id=pm.last_event_id
 WHERE pm.shop_id=p_shop AND pm.product_id=p_product AND pm.unit_id=p_unit AND pm.box_id IS NULL FOR UPDATE OF pm;
 IF NOT FOUND OR (m.origin_location_id IS NULL AND m.prior_kind NOT IN ('OPEN_BOX','QUARANTINE_OPEN')) THEN RETURN; END IF;
 IF m.location_id IS DISTINCT FROM p_src OR NOT public.g16_pack_release_proven(p_shop,p_event,p_product,p_unit,p_src,p_dst,p_actor)
 THEN RAISE EXCEPTION 'G16_PACK_INSPECTION_SOURCE_RECONCILIATION_REQUIRED' USING ERRCODE='23514'; END IF;
 k:='G16INSPECT:'||p_event::text||':'||p_unit::text;
 INSERT INTO public.electronics_serial_pack_events(shop_id,id,product_id,actor_user_id,kind,idempotency_key,request_hash,receipt_line_id,before_state,after_state,affected_container_ids,affected_unit_ids,inspection_event_id)
 VALUES(p_shop,eid,p_product,p_actor,'QUARANTINE_RELEASE',k,encode(sha256(convert_to(k,'UTF8')),'hex'),m.receipt_line_id,
 jsonb_build_object('locationId',p_src,'unitId',p_unit),jsonb_build_object('locationId',p_dst,'unitId',p_unit),'{}',ARRAY[p_unit],p_event);
 UPDATE public.electronics_serial_pack_memberships SET origin_location_id=coalesce(origin_location_id,location_id),location_id=p_dst,last_event_id=eid
 WHERE shop_id=p_shop AND unit_id=p_unit AND box_id IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_PACK_INSPECTION_MEMBERSHIP_RACE' USING ERRCODE='23514'; END IF;
END $move$;
ALTER FUNCTION public.g16_move_released_open_loose(uuid,uuid,uuid,uuid,uuid,uuid,uuid) OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.g16_move_released_open_loose(uuid,uuid,uuid,uuid,uuid,uuid,uuid) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor,ozzyl_g16_expiry_executor;

CREATE OR REPLACE FUNCTION public.electronics_pack_metadata_guard() RETURNS trigger
LANGUAGE plpgsql AS $guard$
DECLARE ev record;
BEGIN
  IF TG_OP='DELETE' THEN
    RAISE EXCEPTION 'SERIAL_PACK_DELETE_FORBIDDEN' USING ERRCODE='23514';
  END IF;
  SELECT e.*,e.xmin::text AS event_xid INTO ev
    FROM public.electronics_serial_pack_events e
   WHERE e.shop_id=NEW.shop_id AND e.id=NEW.last_event_id;
  IF NOT FOUND OR ev.product_id IS DISTINCT FROM NEW.product_id THEN
    RAISE EXCEPTION 'SERIAL_PACK_EVENT_SCOPE_MISMATCH' USING ERRCODE='23514';
  END IF;
  IF TG_OP='INSERT' THEN
    IF ev.kind <> 'GRN' OR ev.receipt_line_id IS DISTINCT FROM NEW.receipt_line_id OR NEW.origin_location_id IS NOT NULL THEN
      RAISE EXCEPTION 'SERIAL_PACK_ORIGINAL_GRN_REQUIRED' USING ERRCODE='23514';
    END IF;
  ELSIF (
    NEW.shop_id,NEW.product_id,NEW.receipt_line_id,
    NEW.batch_key,NEW.expiry_date,NEW.created_at
  ) IS DISTINCT FROM (
    OLD.shop_id,OLD.product_id,OLD.receipt_line_id,
    OLD.batch_key,OLD.expiry_date,OLD.created_at
  ) THEN
    -- Original location custody cannot be moved until original G16 transfer
    -- source can atomically authorize a location change.
    RAISE EXCEPTION 'SERIAL_PACK_PROVENANCE_IMMUTABLE' USING ERRCODE='23514';
  ELSIF NEW.last_event_id IS NOT DISTINCT FROM OLD.last_event_id OR ev.kind='GRN' THEN
    RAISE EXCEPTION 'SERIAL_PACK_NEW_EVENT_REQUIRED' USING ERRCODE='23514';
  END IF;
  IF TG_OP='UPDATE' AND (NEW.location_id,NEW.origin_location_id) IS DISTINCT FROM (OLD.location_id,OLD.origin_location_id) THEN
    IF ev.kind='QUARANTINE_RELEASE' THEN
      IF TG_TABLE_NAME<>'electronics_serial_pack_memberships' THEN
        RAISE EXCEPTION 'SERIAL_PACK_INSPECTION_MEMBER_ONLY' USING ERRCODE='42501'; END IF;
      IF current_user<>'ozzyl_g16_bill_poster' OR session_user<>'ozzyl_app'
       OR ev.inspection_event_id IS NULL OR ev.event_xid<>pg_current_xact_id()::text
       OR ev.receipt_line_id IS DISTINCT FROM NEW.receipt_line_id OR OLD.box_id IS NOT NULL OR NEW.box_id IS NOT NULL
       OR ev.affected_unit_ids IS DISTINCT FROM ARRAY[NEW.unit_id] OR cardinality(ev.affected_container_ids)<>0
       OR NEW.origin_location_id IS DISTINCT FROM coalesce(OLD.origin_location_id,OLD.location_id)
       OR OLD.location_id IS DISTINCT FROM (ev.before_state->>'locationId')::uuid
       OR NEW.location_id IS DISTINCT FROM (ev.after_state->>'locationId')::uuid
       OR NOT public.g16_pack_release_proven(NEW.shop_id,ev.inspection_event_id,NEW.product_id,NEW.unit_id,OLD.location_id,NEW.location_id,ev.actor_user_id)
      THEN RAISE EXCEPTION 'SERIAL_PACK_INSPECTION_MOVE_FORBIDDEN' USING ERRCODE='42501'; END IF;
    ELSE
    IF current_user<>'ozzyl_g16_bill_poster' OR NOT pg_has_role(session_user,'ozzyl_g16_executor','USAGE')
       OR ev.transfer_event_id IS NULL OR ev.event_xid<>pg_current_xact_id()::text
       OR ev.receipt_line_id IS DISTINCT FROM NEW.receipt_line_id
       OR NEW.origin_location_id IS DISTINCT FROM coalesce(OLD.origin_location_id,OLD.location_id)
       OR NEW.location_id IS DISTINCT FROM (ev.after_state->>'locationId')::uuid
       OR OLD.location_id IS DISTINCT FROM (ev.before_state->>'locationId')::uuid
    THEN RAISE EXCEPTION 'SERIAL_PACK_LOCATION_MOVE_FORBIDDEN' USING ERRCODE='42501'; END IF;
    END IF;
    IF TG_TABLE_NAME='electronics_serial_pack_containers' THEN
      IF NOT NEW.id=ANY(ev.affected_container_ids) OR (NEW.state,NEW.parent_carton_id) IS DISTINCT FROM (OLD.state,OLD.parent_carton_id)
      THEN RAISE EXCEPTION 'SERIAL_PACK_CONTAINER_MOVE_SCOPE' USING ERRCODE='23514'; END IF;
    ELSE
      IF NOT NEW.unit_id=ANY(ev.affected_unit_ids) OR NEW.box_id IS DISTINCT FROM OLD.box_id
      THEN RAISE EXCEPTION 'SERIAL_PACK_MEMBER_MOVE_SCOPE' USING ERRCODE='23514'; END IF;
    END IF;
  END IF;
  IF TG_TABLE_NAME='electronics_serial_pack_containers' THEN
    IF TG_OP='UPDATE' AND (
      NEW.id,NEW.kind,NEW.capacity
    ) IS DISTINCT FROM (
      OLD.id,OLD.kind,OLD.capacity
    ) THEN
      RAISE EXCEPTION 'SERIAL_PACK_CONTAINER_IMMUTABLE' USING ERRCODE='23514';
    END IF;
  ELSE
    IF TG_OP='UPDATE' AND NEW.unit_id IS DISTINCT FROM OLD.unit_id THEN
      RAISE EXCEPTION 'SERIAL_PACK_UNIT_IMMUTABLE' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END $guard$;

CREATE OR REPLACE FUNCTION public.g16_move_received_open_loose(p_shop uuid,p_event uuid,p_product uuid,p_unit uuid,p_location uuid)
 RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog,public AS $move$
DECLARE m record; e record; k text; eid uuid:=gen_random_uuid(); lane text; event_kind text;
BEGIN
 IF current_user<>'ozzyl_g16_bill_poster' OR NOT pg_has_role(session_user,'ozzyl_g16_executor','USAGE')
 OR p_shop IS NULL OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 THEN RAISE EXCEPTION 'SERIAL_TRANSFER_OPEN_LOOSE_EXECUTOR_REQUIRED' USING ERRCODE='42501'; END IF;
 SELECT pm.*,h.kind AS prior_kind INTO m FROM public.electronics_serial_pack_memberships pm
 JOIN public.electronics_serial_pack_events h ON h.shop_id=pm.shop_id AND h.id=pm.last_event_id
 WHERE pm.shop_id=p_shop AND pm.product_id=p_product AND pm.unit_id=p_unit AND pm.box_id IS NULL
 FOR UPDATE OF pm;
 IF NOT FOUND OR (m.origin_location_id IS NULL AND m.prior_kind NOT IN('OPEN_BOX','QUARANTINE_OPEN')) THEN RETURN; END IF;
 SELECT ev.*,t.source_location_id,t.destination_location_id INTO e FROM public.branch_transfer_events ev
 JOIN public.branch_transfers t ON t.shop_id=ev.shop_id AND t.id=ev.transfer_id
 WHERE ev.shop_id=p_shop AND ev.id=p_event AND ev.action='RECEIVE'
 AND ev.xmin::text=pg_current_xact_id()::text;
 IF NOT FOUND THEN RAISE EXCEPTION 'SERIAL_TRANSFER_OPEN_LOOSE_ORIGINAL_RECEIPT_REQUIRED' USING ERRCODE='23514'; END IF;
 lane:=CASE WHEN e.destination_location_id=p_location THEN 'TRANSFER_ACCEPTED'
 WHEN (e.event_detail->>'quarantineLocationId')::uuid=p_location THEN 'TRANSFER_QUARANTINED' END;
 event_kind:=CASE lane WHEN 'TRANSFER_ACCEPTED' THEN 'TRANSFER_ACCEPT' WHEN 'TRANSFER_QUARANTINED' THEN 'TRANSFER_QUARANTINE' END;
 IF lane IS NULL OR e.source_location_id IS DISTINCT FROM m.location_id OR e.source_location_id=p_location
 THEN RAISE EXCEPTION 'SERIAL_TRANSFER_OPEN_LOOSE_SOURCE_RECONCILIATION_REQUIRED' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.electronics_serial_units u
 JOIN public.electronics_serial_events h ON h.shop_id=u.shop_id AND h.unit_id=u.id
 WHERE u.shop_id=p_shop AND u.id=p_unit AND u.product_id=p_product AND u.receipt_line_id=m.receipt_line_id
 AND u.state='AVAILABLE' AND u.custody_phase='AT_LOCATION' AND u.custody_location_id=p_location
 AND u.custody_event_id=p_event AND h.transfer_event_id=p_event AND h.event_type=lane
 AND h.actor_user_id=e.actor_user_id AND h.xmin::text=pg_current_xact_id()::text)
 THEN RAISE EXCEPTION 'SERIAL_TRANSFER_OPEN_LOOSE_EXACT_EVENT_REQUIRED' USING ERRCODE='23514'; END IF;
 k:='G16LOOSE:'||p_event::text||':'||p_unit::text;
 INSERT INTO public.electronics_serial_pack_events(shop_id,id,product_id,actor_user_id,kind,idempotency_key,request_hash,receipt_line_id,
 before_state,after_state,affected_container_ids,affected_unit_ids,transfer_event_id)
 VALUES(p_shop,eid,p_product,e.actor_user_id,event_kind,k,encode(sha256(convert_to(k,'UTF8')),'hex'),m.receipt_line_id,
 jsonb_build_object('locationId',m.location_id,'unitId',p_unit),jsonb_build_object('locationId',p_location,'unitId',p_unit),'{}',ARRAY[p_unit],p_event);
 UPDATE public.electronics_serial_pack_memberships SET origin_location_id=coalesce(origin_location_id,location_id),
 location_id=p_location,last_event_id=eid WHERE shop_id=p_shop AND unit_id=p_unit AND box_id IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'SERIAL_TRANSFER_OPEN_LOOSE_MEMBERSHIP_RACE' USING ERRCODE='23514'; END IF;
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
     IF p.lane IN ('ACCEPT','QUARANTINE') THEN
       PERFORM public.g16_move_received_open_loose(p_shop,p_event,p.product_id,v_id,p.location_id);
     END IF;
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
    IF p.lane IN ('ACCEPT','QUARANTINE') AND EXISTS(
      SELECT 1 FROM public.electronics_serial_pack_memberships m
      JOIN public.electronics_serial_pack_events prior ON prior.shop_id=m.shop_id AND prior.id=m.last_event_id
      WHERE m.shop_id=NEW.shop_id AND m.product_id=p.product_id AND m.unit_id=ANY(p.ids) AND m.box_id IS NULL
      AND (m.origin_location_id IS NOT NULL OR prior.kind='OPEN_BOX')
      AND (m.location_id IS DISTINCT FROM p.location_id OR prior.transfer_event_id IS DISTINCT FROM NEW.id
        OR prior.kind IS DISTINCT FROM CASE p.lane WHEN 'ACCEPT' THEN 'TRANSFER_ACCEPT' ELSE 'TRANSFER_QUARANTINE' END OR prior.affected_unit_ids IS DISTINCT FROM ARRAY[m.unit_id]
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

CREATE OR REPLACE FUNCTION public.g16_serial_release_quarantine(p_shop uuid,p_unit uuid,p_source uuid,p_dest uuid,p_actor uuid,p_session text,p_epoch bigint,p_expected_transfer uuid,p_note text)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE u record; p uuid; loc record; src record; dst record; eid uuid;
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM NULLIF(current_setting('app.shop_id',true),'')::uuid
  OR p_source=p_dest OR p_expected_transfer IS NULL OR length(btrim(COALESCE(p_note,''))) NOT BETWEEN 12 AND 400
 THEN RAISE EXCEPTION 'G16_SERIAL_INSPECTION_PRINCIPAL_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,'OWNER',true);
 PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' AND epoch=p_epoch FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_SERIAL_INSPECTION_EPOCH_CHANGED' USING ERRCODE='42501'; END IF;
 FOR loc IN SELECT * FROM public.inventory_locations WHERE shop_id=p_shop AND id IN(p_source,p_dest) ORDER BY id FOR SHARE LOOP
  IF NOT loc.active OR (loc.id=p_source AND loc.kind<>'QUARANTINE') OR (loc.id=p_dest AND loc.kind NOT IN('SALEABLE','WAREHOUSE'))
  THEN RAISE EXCEPTION 'G16_SERIAL_INSPECTION_LOCATION_INVALID' USING ERRCODE='23514'; END IF;
  IF loc.branch_id IS NOT NULL THEN PERFORM public.g16_lock_active_branch(p_shop,loc.branch_id,p_actor,'OWNER'); END IF;
 END LOOP;
 IF (SELECT count(*) FROM public.inventory_locations WHERE shop_id=p_shop AND id IN(p_source,p_dest))<>2
 THEN RAISE EXCEPTION 'G16_SERIAL_INSPECTION_LOCATION_INVALID' USING ERRCODE='23514'; END IF;
 -- Same branch only; another branch requires its original transfer after release.
 IF (SELECT branch_id FROM public.inventory_locations WHERE shop_id=p_shop AND id=p_source)
   IS DISTINCT FROM (SELECT branch_id FROM public.inventory_locations WHERE shop_id=p_shop AND id=p_dest)
 THEN RAISE EXCEPTION 'G16_SERIAL_INSPECTION_SAME_BRANCH_REQUIRED' USING ERRCODE='23514'; END IF;
 SELECT product_id INTO p FROM public.electronics_serial_units WHERE shop_id=p_shop AND id=p_unit;
 PERFORM 1 FROM public.catalog_products WHERE shop_id=p_shop AND id=p AND active AND track_stock AND unit_code='PCS' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_SERIAL_INSPECTION_PRODUCT_INVALID' USING ERRCODE='23514'; END IF;
 SELECT id,state,invoice_line_id,handover_line_id,custody_phase,custody_location_id,custody_event_id,receipt_line_id
 INTO u FROM public.electronics_serial_units WHERE shop_id=p_shop AND id=p_unit FOR UPDATE;
 IF NOT FOUND OR u.state<>'AVAILABLE' OR u.custody_phase<>'AT_LOCATION' OR u.custody_location_id IS DISTINCT FROM p_source
  OR u.custody_event_id IS DISTINCT FROM p_expected_transfer OR u.invoice_line_id IS NOT NULL OR u.handover_line_id IS NOT NULL
  OR NOT EXISTS(SELECT 1 FROM public.electronics_serial_pack_memberships m WHERE m.shop_id=p_shop AND m.unit_id=p_unit AND m.product_id=p AND m.receipt_line_id=u.receipt_line_id AND m.box_id IS NULL)
  OR NOT EXISTS(SELECT 1 FROM public.electronics_serial_events e JOIN public.branch_transfer_events t
    ON t.shop_id=e.shop_id AND t.id=e.transfer_event_id AND t.action='RECEIVE'
    JOIN public.location_stock_events l ON l.shop_id=t.shop_id AND l.source_id=t.id AND l.source_kind='TRANSFER_QUARANTINE'
      AND l.location_id=p_source AND l.product_id=p AND l.actor_user_id=t.actor_user_id
    WHERE e.shop_id=p_shop AND e.unit_id=p_unit AND e.transfer_event_id=p_expected_transfer AND e.event_type='TRANSFER_QUARANTINED')
 THEN RAISE EXCEPTION 'G16_SERIAL_INSPECTION_ORIGINAL_QUARANTINE_REQUIRED' USING ERRCODE='23514'; END IF;
 PERFORM public.g16_serial_assert_custody_conservation(p_shop,p);
 INSERT INTO public.location_stock(shop_id,location_id,product_id) VALUES(p_shop,p_dest,p) ON CONFLICT DO NOTHING;
 PERFORM 1 FROM public.location_stock WHERE shop_id=p_shop AND product_id=p AND location_id IN(p_source,p_dest) ORDER BY location_id FOR UPDATE;
 SELECT physical_base,reserved_base,revision INTO src FROM public.location_stock WHERE shop_id=p_shop AND product_id=p AND location_id=p_source;
 SELECT physical_base,reserved_base,revision INTO dst FROM public.location_stock WHERE shop_id=p_shop AND product_id=p AND location_id=p_dest;
 IF src.physical_base IS NULL OR src.physical_base<1 OR src.reserved_base<>0 OR dst.physical_base IS NULL OR dst.physical_base>=1000000000
 THEN RAISE EXCEPTION 'G16_SERIAL_INSPECTION_STOCK_MISMATCH' USING ERRCODE='23514'; END IF;
 INSERT INTO public.electronics_serial_events(shop_id,unit_id,event_type,actor_user_id,note,inspection_source_id,inspection_destination_id,inspection_transfer_id)
 VALUES(p_shop,p_unit,'QUARANTINE_RELEASED',p_actor,btrim(p_note),p_source,p_dest,p_expected_transfer) RETURNING id INTO eid;
 UPDATE public.location_stock SET physical_base=physical_base-1,revision=revision+1 WHERE shop_id=p_shop AND product_id=p AND location_id=p_source AND revision=src.revision;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_SERIAL_INSPECTION_STOCK_RACE' USING ERRCODE='23514'; END IF;
 UPDATE public.location_stock SET physical_base=physical_base+1,revision=revision+1 WHERE shop_id=p_shop AND product_id=p AND location_id=p_dest AND revision=dst.revision;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_SERIAL_INSPECTION_STOCK_RACE' USING ERRCODE='23514'; END IF;
 UPDATE public.electronics_serial_units SET custody_location_id=p_dest,custody_inspection_id=eid WHERE shop_id=p_shop AND id=p_unit AND custody_location_id=p_source;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_SERIAL_INSPECTION_UNIT_RACE' USING ERRCODE='23514'; END IF;
 INSERT INTO public.location_stock_events(shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id)
 VALUES(p_shop,p_source,p,'QUARANTINE_RELEASE',eid,src.physical_base,-1,src.physical_base-1,0,0,0,p_actor),
 (p_shop,p_dest,p,'QUARANTINE_RELEASE',eid,dst.physical_base,1,dst.physical_base+1,dst.reserved_base,0,dst.reserved_base,p_actor);
 PERFORM public.g16_move_released_open_loose(p_shop,eid,p,p_unit,p_source,p_dest,p_actor);
 PERFORM public.g16_serial_assert_custody_conservation(p_shop,p);
 RETURN eid;
END $f$;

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
     IF EXISTS(SELECT 1 FROM public.electronics_serial_events e
       JOIN public.electronics_serial_pack_memberships m ON m.shop_id=e.shop_id AND m.unit_id=e.unit_id
       JOIN public.electronics_serial_pack_events h ON h.shop_id=m.shop_id AND h.id=m.last_event_id
       WHERE e.shop_id=NEW.shop_id AND e.id=NEW.source_id AND m.box_id IS NULL
       AND (m.origin_location_id IS NOT NULL OR h.kind IN ('OPEN_BOX','QUARANTINE_OPEN'))
       AND (m.location_id IS DISTINCT FROM e.inspection_destination_id OR h.inspection_event_id IS DISTINCT FROM e.id
        OR h.kind<>'QUARANTINE_RELEASE' OR h.affected_unit_ids IS DISTINCT FROM ARRAY[m.unit_id]
        OR h.xmin::text<>v_xid))
     THEN RAISE EXCEPTION 'G16_PACK_INSPECTION_RECEIPT_REQUIRED' USING ERRCODE='23514'; END IF;
    PERFORM public.g16_serial_assert_custody_conservation(NEW.shop_id,NEW.product_id);
    RETURN NULL;
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.g16_shop_authority a
      WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE')
    OR NOT EXISTS(SELECT 1 FROM public.electronics_product_profiles p
      WHERE p.shop_id=NEW.shop_id AND p.product_id=NEW.product_id
        AND p.serial_tracking_enabled) THEN RETURN NULL; END IF;
  IF NEW.source_kind='ADJUST' AND NEW.delta_physical_base=-1 AND NEW.delta_reserved_base=0 AND EXISTS(
    SELECT 1 FROM public.g16_pcs_quarantine_events q JOIN public.electronics_serial_events e ON e.shop_id=q.shop_id AND e.stock_disposal_id=q.id AND e.unit_id=q.serial_unit_id
    JOIN public.electronics_serial_units u ON u.shop_id=q.shop_id AND u.id=q.serial_unit_id
    WHERE q.shop_id=NEW.shop_id AND q.id=NEW.source_id AND q.product_id=NEW.product_id AND q.source_location_id=NEW.location_id AND q.actor_user_id=NEW.actor_user_id
    AND u.state='STOCK_DISPOSED' AND q.xmin::text=v_xid AND e.xmin::text=v_xid)
   THEN PERFORM public.g16_serial_assert_custody_conservation(NEW.shop_id,NEW.product_id);RETURN NULL; END IF;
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
       AND (m.box_id IS NULL OR public.g16_supplier_pack_member(r.shop_id,r.id,u.id)) AND m.location_id=NEW.location_id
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
