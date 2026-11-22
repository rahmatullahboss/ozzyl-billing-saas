-- QA-only: explicit owner-witnessed sealed root shortage at original receipt.
ALTER TABLE public.electronics_serial_pack_events
 DROP CONSTRAINT electronics_serial_pack_events_kind_check,
 ADD CONSTRAINT electronics_serial_pack_events_kind_check CHECK(kind IN('GRN','OPEN_CARTON','OPEN_BOX','REPACK_BOX','REPACK_CARTON','TRANSFER_ACCEPT','TRANSFER_RETURN','TRANSFER_QUARANTINE','QUARANTINE_OPEN','QUARANTINE_RELEASE','HISTORICAL_RELEASE_RECONCILED','TRANSFER_LOSS','TRANSFER_SHORTAGE_OPEN')),
 DROP CONSTRAINT serial_pack_transfer_event_kind,
 ADD CONSTRAINT serial_pack_transfer_event_kind CHECK((transfer_event_id IS NOT NULL)=(kind IN('TRANSFER_ACCEPT','TRANSFER_RETURN','TRANSFER_QUARANTINE','TRANSFER_LOSS','TRANSFER_SHORTAGE_OPEN')));

-- Private proof: every original member must still be in the same dispatched
-- line; exactly partition it into physically witnessed quarantine and loss.
CREATE FUNCTION public.g16_pack_shortage_partition(p_shop uuid,p_event uuid,p_root uuid)
 RETURNS jsonb LANGUAGE plpgsql SET search_path=pg_catalog,public AS $partition$
DECLARE e record; c record; units uuid[]; containers uuid[]; q uuid[]; lost uuid[]; line uuid;
BEGIN
 IF current_user<>'ozzyl_g16_bill_poster' OR NOT pg_has_role(session_user,'ozzyl_g16_executor','USAGE')
 OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid THEN RAISE EXCEPTION 'G16_PACK_SHORTAGE_PRINCIPAL_DENIED' USING ERRCODE='42501'; END IF;
 SELECT ev.*,t.source_location_id INTO e FROM public.branch_transfer_events ev JOIN public.branch_transfers t ON t.shop_id=ev.shop_id AND t.id=ev.transfer_id
 WHERE ev.shop_id=p_shop AND ev.id=p_event AND ev.action='RECEIVE' AND ev.xmin::text=pg_current_xact_id()::text;
 IF NOT FOUND OR length(btrim(coalesce(e.event_detail->>'inspectionEvidence','')))<12
 OR NOT coalesce(e.event_detail->'damagedShortageRootIds' ? p_root::text,false)
 THEN RAISE EXCEPTION 'G16_PACK_SHORTAGE_EXPLICIT_EVIDENCE_REQUIRED' USING ERRCODE='23514'; END IF;
 SELECT * INTO c FROM public.electronics_serial_pack_containers WHERE shop_id=p_shop AND id=p_root AND parent_carton_id IS NULL AND state='SEALED' AND location_id=e.source_location_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_PACK_SHORTAGE_ROOT_INVALID' USING ERRCODE='23514'; END IF;
 units:=public.g16_sealed_transfer_group_units(p_shop,c.product_id,p_root);
 SELECT array_agg(id ORDER BY id) INTO containers FROM public.electronics_serial_pack_containers WHERE shop_id=p_shop AND (id=p_root OR parent_carton_id=p_root);
 SELECT u.custody_transfer_line_id INTO line FROM public.electronics_serial_units u WHERE u.shop_id=p_shop AND u.id=units[1];
 IF line IS NULL OR cardinality(units)<>(SELECT count(*) FROM public.electronics_serial_units u WHERE u.shop_id=p_shop AND u.product_id=c.product_id AND u.id=ANY(units) AND u.state='AVAILABLE' AND u.custody_phase='FORWARD_TRANSIT' AND u.custody_transfer_line_id=line)
 THEN RAISE EXCEPTION 'G16_PACK_SHORTAGE_ORIGINAL_TRANSIT_REQUIRED' USING ERRCODE='23514'; END IF;
 SELECT coalesce(array_agg(x ORDER BY x),'{}') INTO q FROM public.g16_serial_transfer_lanes(p_shop,p_event) k CROSS JOIN LATERAL unnest(k.ids) x WHERE k.line_id=line AND k.product_id=c.product_id AND k.lane='QUARANTINE' AND x=ANY(units);
 SELECT coalesce(array_agg(x ORDER BY x),'{}') INTO lost FROM public.g16_serial_transfer_lanes(p_shop,p_event) k CROSS JOIN LATERAL unnest(k.ids) x WHERE k.line_id=line AND k.product_id=c.product_id AND k.lane='LOSS' AND x=ANY(units);
 IF cardinality(q)=0 OR cardinality(lost)=0 OR q&&lost OR NOT units<@(q||lost)
 OR NOT EXISTS(SELECT 1 FROM public.inventory_locations i WHERE i.shop_id=p_shop AND i.id=(e.event_detail->>'quarantineLocationId')::uuid AND i.active AND i.kind='QUARANTINE')
 THEN RAISE EXCEPTION 'G16_PACK_SHORTAGE_EXACT_PARTITION_REQUIRED' USING ERRCODE='23514'; END IF;
 RETURN jsonb_build_object('rootId',p_root,'lineId',line,'productId',c.product_id,'receiptLineId',c.receipt_line_id,'sourceLocationId',c.location_id,'quarantineLocationId',e.event_detail->>'quarantineLocationId','unitIds',units,'containerIds',containers,'quarantinedUnitIds',q,'lostUnitIds',lost);
END $partition$;
ALTER FUNCTION public.g16_pack_shortage_partition(uuid,uuid,uuid) OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.g16_pack_shortage_partition(uuid,uuid,uuid) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor,ozzyl_g16_expiry_executor;

CREATE FUNCTION public.g16_open_shortage_root(p_shop uuid,p_event uuid,p_root uuid,p_actor uuid)
 RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog,public AS $root$
DECLARE proof jsonb; eid uuid:=gen_random_uuid(); k text; units uuid[]; containers uuid[];
BEGIN
 proof:=public.g16_pack_shortage_partition(p_shop,p_event,p_root);
 SELECT array_agg(x::uuid ORDER BY x::uuid) INTO units FROM jsonb_array_elements_text(proof->'unitIds') x;
 SELECT array_agg(x::uuid ORDER BY x::uuid) INTO containers FROM jsonb_array_elements_text(proof->'containerIds') x;
 k:='G16SHORTAGE:'||p_event::text||':'||p_root::text;
 INSERT INTO public.electronics_serial_pack_events(shop_id,id,product_id,actor_user_id,kind,idempotency_key,request_hash,receipt_line_id,before_state,after_state,affected_container_ids,affected_unit_ids,transfer_event_id)
 VALUES(p_shop,eid,(proof->>'productId')::uuid,p_actor,'TRANSFER_SHORTAGE_OPEN',k,encode(sha256(convert_to(k,'UTF8')),'hex'),(proof->>'receiptLineId')::uuid,proof,proof||jsonb_build_object('state','OPEN'),containers,units,p_event);
 -- Container identities are witnessed at the quarantine destination; only
 -- present members are subsequently moved there by original receipt lanes.
 UPDATE public.electronics_serial_pack_containers SET state='OPEN',parent_carton_id=NULL,origin_location_id=coalesce(origin_location_id,location_id),location_id=(proof->>'quarantineLocationId')::uuid,last_event_id=eid WHERE shop_id=p_shop AND id=ANY(containers);
 UPDATE public.electronics_serial_pack_memberships SET box_id=NULL,last_event_id=eid WHERE shop_id=p_shop AND unit_id=ANY(units);
END $root$;
ALTER FUNCTION public.g16_open_shortage_root(uuid,uuid,uuid,uuid) OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.g16_open_shortage_root(uuid,uuid,uuid,uuid) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor,ozzyl_g16_expiry_executor;

CREATE OR REPLACE FUNCTION public.g16_pack_transfer_event_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $guard$
BEGIN
 IF NEW.transfer_event_id IS NULL THEN RETURN NEW; END IF;
 IF NEW.kind='TRANSFER_SHORTAGE_OPEN' THEN
   IF NEW.before_state IS DISTINCT FROM public.g16_pack_shortage_partition(NEW.shop_id,NEW.transfer_event_id,(NEW.before_state->>'rootId')::uuid)
    OR NEW.after_state IS DISTINCT FROM NEW.before_state||jsonb_build_object('state','OPEN')
    OR NEW.product_id IS DISTINCT FROM (NEW.before_state->>'productId')::uuid
    OR NEW.receipt_line_id IS DISTINCT FROM (NEW.before_state->>'receiptLineId')::uuid
    OR to_jsonb(NEW.affected_unit_ids) IS DISTINCT FROM NEW.before_state->'unitIds'
    OR to_jsonb(NEW.affected_container_ids) IS DISTINCT FROM NEW.before_state->'containerIds'
    OR NOT EXISTS(SELECT 1 FROM public.branch_transfer_events e WHERE e.shop_id=NEW.shop_id AND e.id=NEW.transfer_event_id AND e.actor_user_id=NEW.actor_user_id)
   THEN RAISE EXCEPTION 'G16_PACK_SHORTAGE_EVENT_DENIED' USING ERRCODE='42501'; END IF;
   RETURN NEW;
 END IF;
 IF NEW.kind='TRANSFER_LOSS' THEN
   IF current_user<>'ozzyl_g16_bill_poster' OR NOT pg_has_role(session_user,'ozzyl_g16_executor','USAGE')
    OR NEW.shop_id IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
    OR NOT coalesce(public.g16_whole_pack_loss_receipt_proven(NEW.shop_id,NEW.transfer_event_id,NEW.product_id,
      (NEW.before_state->>'rootId')::uuid,NEW.actor_user_id,(NEW.before_state->>'transferLineId')::uuid,
      NEW.receipt_line_id,NEW.affected_container_ids,NEW.affected_unit_ids),false)
    OR NEW.after_state->>'custodyPhase' IS DISTINCT FROM 'LOST'
    OR (NEW.before_state->>'rootId') IS DISTINCT FROM (NEW.after_state->>'rootId')
   THEN RAISE EXCEPTION 'G16_WHOLE_PACK_LOSS_EVENT_DENIED' USING ERRCODE='42501'; END IF;
   RETURN NEW;
 END IF;
 IF current_user<>'ozzyl_g16_bill_poster' OR NOT pg_has_role(session_user,'ozzyl_g16_executor','USAGE') OR NOT EXISTS(
   SELECT 1 FROM public.branch_transfer_events e JOIN public.branch_transfers t ON t.shop_id=e.shop_id AND t.id=e.transfer_id
   WHERE e.shop_id=NEW.shop_id AND e.id=NEW.transfer_event_id AND e.actor_user_id=NEW.actor_user_id
    AND e.xmin::text=pg_current_xact_id()::text
    AND (NEW.before_state->>'locationId')::uuid=t.source_location_id
    AND ((NEW.kind='TRANSFER_ACCEPT' AND e.action='RECEIVE' AND (NEW.after_state->>'locationId')::uuid=t.destination_location_id)
      OR (NEW.kind='TRANSFER_QUARANTINE' AND e.action='RECEIVE' AND (NEW.after_state->>'locationId')::uuid=(e.event_detail->>'quarantineLocationId')::uuid)
      OR (NEW.kind='TRANSFER_RETURN' AND e.action='RETURN_RECEIVE' AND (NEW.after_state->>'locationId')::uuid=t.source_location_id)))
 THEN RAISE EXCEPTION 'SERIAL_TRANSFER_PACK_EVENT_FORBIDDEN' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $guard$;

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
  IF TG_OP='UPDATE' AND ev.kind='TRANSFER_SHORTAGE_OPEN' THEN
    IF current_user<>'ozzyl_g16_bill_poster' OR NOT pg_has_role(session_user,'ozzyl_g16_executor','USAGE')
      OR ev.event_xid<>pg_current_xact_id()::text OR ev.receipt_line_id IS DISTINCT FROM NEW.receipt_line_id
      OR OLD.location_id IS DISTINCT FROM (ev.before_state->>'sourceLocationId')::uuid
    THEN RAISE EXCEPTION 'G16_PACK_SHORTAGE_METADATA_DENIED' USING ERRCODE='42501'; END IF;
    IF TG_TABLE_NAME='electronics_serial_pack_containers' THEN
      IF NOT NEW.id=ANY(ev.affected_container_ids) OR OLD.state<>'SEALED' OR NEW.state<>'OPEN' OR NEW.parent_carton_id IS NOT NULL
       OR NEW.location_id IS DISTINCT FROM (ev.before_state->>'quarantineLocationId')::uuid
       OR NEW.origin_location_id IS DISTINCT FROM coalesce(OLD.origin_location_id,OLD.location_id)
       OR (NEW.id,NEW.kind,NEW.capacity) IS DISTINCT FROM (OLD.id,OLD.kind,OLD.capacity)
      THEN RAISE EXCEPTION 'G16_PACK_SHORTAGE_CONTAINER_DENIED' USING ERRCODE='23514'; END IF;
    ELSE
      IF NOT NEW.unit_id=ANY(ev.affected_unit_ids) OR OLD.box_id IS NULL OR NEW.box_id IS NOT NULL OR NEW.unit_id IS DISTINCT FROM OLD.unit_id
       OR (NEW.location_id,NEW.origin_location_id) IS DISTINCT FROM (OLD.location_id,OLD.origin_location_id)
      THEN RAISE EXCEPTION 'G16_PACK_SHORTAGE_MEMBER_DENIED' USING ERRCODE='23514'; END IF;
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP='UPDATE' AND (NEW.location_id,NEW.origin_location_id) IS DISTINCT FROM (OLD.location_id,OLD.origin_location_id) THEN
    IF ev.kind='HISTORICAL_RELEASE_RECONCILED' THEN
      IF TG_TABLE_NAME<>'electronics_serial_pack_memberships' THEN
        RAISE EXCEPTION 'G16_HISTORICAL_PACK_MEMBER_ONLY' USING ERRCODE='42501'; END IF;
      IF current_user<>'ozzyl_g16_bill_poster' OR session_user<>'ozzyl_app'
       OR ev.inspection_event_id IS NULL OR ev.event_xid<>pg_current_xact_id()::text
       OR ev.receipt_line_id IS DISTINCT FROM NEW.receipt_line_id OR OLD.box_id IS NOT NULL OR NEW.box_id IS NOT NULL
       OR ev.affected_unit_ids IS DISTINCT FROM ARRAY[NEW.unit_id] OR cardinality(ev.affected_container_ids)<>0
       OR NEW.origin_location_id IS DISTINCT FROM coalesce(OLD.origin_location_id,OLD.location_id)
       OR OLD.last_event_id IS DISTINCT FROM (ev.before_state->>'priorEventId')::uuid
       OR OLD.location_id IS DISTINCT FROM (ev.before_state->>'locationId')::uuid
       OR NEW.location_id IS DISTINCT FROM (ev.after_state->>'locationId')::uuid
      THEN RAISE EXCEPTION 'G16_HISTORICAL_PACK_MOVE_DENIED' USING ERRCODE='42501'; END IF;
    ELSIF ev.kind='QUARANTINE_RELEASE' THEN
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
 IF NOT FOUND OR (m.origin_location_id IS NULL AND m.prior_kind NOT IN('OPEN_BOX','QUARANTINE_OPEN','TRANSFER_SHORTAGE_OPEN')) THEN RETURN; END IF;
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
DECLARE e record; p record; loc record; v_id uuid; v_count integer:=0; v_updated integer; roots uuid[]; root uuid; shortage uuid[];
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
 IF e.event_detail ? 'damagedShortageRootIds' THEN
  IF p_role<>'OWNER' OR e.action<>'RECEIVE' OR jsonb_typeof(e.event_detail->'damagedShortageRootIds') IS DISTINCT FROM 'array'
  THEN RAISE EXCEPTION 'G16_PACK_SHORTAGE_OWNER_REQUIRED' USING ERRCODE='42501'; END IF;
  SELECT coalesce(array_agg(x::uuid ORDER BY x::uuid),'{}') INTO shortage FROM jsonb_array_elements_text(e.event_detail->'damagedShortageRootIds') x;
  IF cardinality(shortage) NOT BETWEEN 1 AND 100 OR cardinality(shortage)<>(SELECT count(DISTINCT x) FROM unnest(shortage) x)
  THEN RAISE EXCEPTION 'G16_PACK_SHORTAGE_ROOTS_INVALID' USING ERRCODE='23514'; END IF;
  -- Lock all affected products in the same sorted order before opening roots.
  PERFORM 1 FROM public.catalog_products WHERE shop_id=p_shop AND id IN(SELECT product_id FROM public.g16_serial_transfer_lanes(p_shop,p_event)) ORDER BY id FOR UPDATE;
  FOREACH root IN ARRAY shortage LOOP
    PERFORM public.g16_open_shortage_root(p_shop,p_event,root,p_actor);
  END LOOP;
 END IF;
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
    IF p.lane='LOSS' THEN
      FOREACH root IN ARRAY roots LOOP
        PERFORM public.g16_record_whole_pack_loss(p_shop,p_event,p.product_id,root,p_actor,p.line_id);
      END LOOP;
    END IF;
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
    IF p.lane='LOSS' THEN
      FOREACH root IN ARRAY roots LOOP
       IF NOT EXISTS(SELECT 1 FROM public.electronics_serial_pack_events e WHERE e.shop_id=NEW.shop_id AND e.product_id=p.product_id
        AND e.kind='TRANSFER_LOSS' AND e.transfer_event_id=NEW.id AND e.actor_user_id=NEW.actor_user_id
        AND (e.before_state->>'rootId')::uuid=root AND e.affected_container_ids @> ARRAY[root]
        AND e.affected_unit_ids=public.g16_sealed_transfer_group_units(NEW.shop_id,p.product_id,root)
        AND e.xmin::text=pg_current_xact_id()::text)
       THEN RAISE EXCEPTION 'G16_WHOLE_PACK_LOSS_RECEIPT_REQUIRED' USING ERRCODE='23514'; END IF;
      END LOOP;
    END IF;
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
 IF NEW.event_detail ? 'damagedShortageRootIds' AND EXISTS(
  SELECT 1 FROM jsonb_array_elements_text(NEW.event_detail->'damagedShortageRootIds') root_id
  WHERE NOT EXISTS(SELECT 1 FROM public.electronics_serial_pack_events e
   WHERE e.shop_id=NEW.shop_id AND e.transfer_event_id=NEW.id AND e.kind='TRANSFER_SHORTAGE_OPEN'
   AND e.before_state->>'rootId'=root_id AND e.actor_user_id=NEW.actor_user_id AND e.xmin::text=pg_current_xact_id()::text
   AND NOT EXISTS(SELECT 1 FROM public.electronics_serial_pack_containers c WHERE c.shop_id=e.shop_id AND c.id=ANY(e.affected_container_ids)
     AND (c.state<>'OPEN' OR c.parent_carton_id IS NOT NULL OR c.location_id IS DISTINCT FROM (e.before_state->>'quarantineLocationId')::uuid))
   AND NOT EXISTS(SELECT 1 FROM public.electronics_serial_units u JOIN public.electronics_serial_pack_memberships m ON m.shop_id=u.shop_id AND m.unit_id=u.id
      WHERE u.shop_id=e.shop_id AND u.id=ANY(e.affected_unit_ids)
      AND (m.box_id IS NOT NULL OR u.custody_event_id IS DISTINCT FROM NEW.id
       OR (e.before_state->'lostUnitIds' ? u.id::text AND (u.state<>'TRANSFER_LOST' OR u.custody_phase<>'LOST'))
       OR (e.before_state->'quarantinedUnitIds' ? u.id::text AND (u.state<>'AVAILABLE' OR u.custody_phase<>'AT_LOCATION' OR m.location_id IS DISTINCT FROM (e.before_state->>'quarantineLocationId')::uuid))))
 ))
 THEN RAISE EXCEPTION 'G16_PACK_SHORTAGE_RECEIPT_REQUIRED' USING ERRCODE='23514'; END IF;
 IF total<>(SELECT count(*) FROM public.electronics_serial_events
   WHERE shop_id=NEW.shop_id AND transfer_event_id=NEW.id)
 THEN RAISE EXCEPTION 'SERIAL_TRANSFER_UNEXPECTED_CUSTODY_EVENT' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $verify$;
