-- #52: exact whole sealed-pack transfer; no extra stock or monetary writer.
-- Physical pack membership and original GRN identity remain stable. Only the
-- current location of a received sealed group may change, under original event.
ALTER TABLE public.electronics_serial_pack_containers ADD COLUMN origin_location_id uuid,
 ADD FOREIGN KEY(shop_id,origin_location_id) REFERENCES public.inventory_locations(shop_id,id);
ALTER TABLE public.electronics_serial_pack_memberships ADD COLUMN origin_location_id uuid,
 ADD FOREIGN KEY(shop_id,origin_location_id) REFERENCES public.inventory_locations(shop_id,id);
ALTER TABLE public.electronics_serial_pack_events DROP CONSTRAINT electronics_serial_pack_events_kind_check,
 ADD CONSTRAINT electronics_serial_pack_events_kind_check CHECK(kind IN ('GRN','OPEN_CARTON','OPEN_BOX','REPACK_BOX','REPACK_CARTON','TRANSFER_ACCEPT','TRANSFER_RETURN','TRANSFER_QUARANTINE')),
 ADD COLUMN transfer_event_id uuid,
 ADD FOREIGN KEY(shop_id,transfer_event_id) REFERENCES public.branch_transfer_events(shop_id,id),
 ADD CONSTRAINT serial_pack_transfer_event_kind CHECK((transfer_event_id IS NOT NULL)=(kind IN('TRANSFER_ACCEPT','TRANSFER_RETURN','TRANSFER_QUARANTINE')));
-- Each immutable original transfer event can move a particular root only once.
CREATE UNIQUE INDEX serial_pack_transfer_receipt_once ON public.electronics_serial_pack_events(shop_id,transfer_event_id,idempotency_key) WHERE transfer_event_id IS NOT NULL;
GRANT UPDATE(location_id,origin_location_id) ON public.electronics_serial_pack_containers,public.electronics_serial_pack_memberships TO ozzyl_g16_bill_poster;

CREATE FUNCTION public.g16_sealed_transfer_group_units(p_shop uuid,p_product uuid,p_root uuid)
 RETURNS uuid[] LANGUAGE plpgsql STABLE SET search_path=pg_catalog,public AS $group$
DECLARE root record; boxes uuid[]; units uuid[];
BEGIN
 SELECT * INTO root FROM public.electronics_serial_pack_containers
 WHERE shop_id=p_shop AND id=p_root AND product_id=p_product AND parent_carton_id IS NULL AND state='SEALED';
 IF NOT FOUND THEN RAISE EXCEPTION 'SERIAL_TRANSFER_PACK_ROOT_INVALID' USING ERRCODE='23514'; END IF;
 IF root.kind='BOX' THEN boxes:=ARRAY[root.id];
 ELSE
   SELECT coalesce(array_agg(b.id ORDER BY b.id),'{}') INTO boxes FROM public.electronics_serial_pack_containers b
    WHERE b.shop_id=p_shop AND b.parent_carton_id=p_root AND b.product_id=p_product AND b.kind='BOX' AND b.state='SEALED'
      AND b.receipt_line_id=root.receipt_line_id AND b.location_id=root.location_id AND b.batch_key=root.batch_key AND b.expiry_date IS NOT DISTINCT FROM root.expiry_date;
   IF cardinality(boxes)<>root.capacity THEN RAISE EXCEPTION 'SERIAL_TRANSFER_PACK_CONTENTS_INVALID' USING ERRCODE='23514'; END IF;
 END IF;
 SELECT coalesce(array_agg(m.unit_id ORDER BY m.unit_id),'{}') INTO units FROM public.electronics_serial_pack_memberships m
 WHERE m.shop_id=p_shop AND m.product_id=p_product AND m.box_id=ANY(boxes) AND m.receipt_line_id=root.receipt_line_id
   AND m.location_id=root.location_id AND m.batch_key=root.batch_key AND m.expiry_date IS NOT DISTINCT FROM root.expiry_date;
 IF cardinality(units) NOT BETWEEN 1 AND 500 OR EXISTS(SELECT 1 FROM public.electronics_serial_pack_containers b
   WHERE b.shop_id=p_shop AND b.id=ANY(boxes) AND b.capacity<>(SELECT count(*) FROM public.electronics_serial_pack_memberships m
      WHERE m.shop_id=p_shop AND m.box_id=b.id AND m.unit_id=ANY(units)))
 THEN RAISE EXCEPTION 'SERIAL_TRANSFER_PACK_CONTENTS_INVALID' USING ERRCODE='23514'; END IF;
 RETURN units;
END $group$;
ALTER FUNCTION public.g16_sealed_transfer_group_units(uuid,uuid,uuid) OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.g16_sealed_transfer_group_units(uuid,uuid,uuid) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;

-- This helper is invoker-only and inaccessible to the app/executor. The
-- authenticated original restricted serial-transfer function calls it after
-- moving the exact per-unit custody, before original stock posting/deferred proof.
CREATE FUNCTION public.g16_move_received_sealed_pack(p_shop uuid,p_event uuid,p_product uuid,p_root uuid,p_location uuid)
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
 AND EXISTS(SELECT 1 FROM public.electronics_serial_events h WHERE h.shop_id=u.shop_id AND h.unit_id=u.id AND h.transfer_event_id=p_event AND h.event_type IN('TRANSFER_ACCEPTED','TRANSFER_RETURN_RECEIVED') AND h.xmin::text=pg_current_xact_id()::text))<>cardinality(units)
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
ALTER FUNCTION public.g16_move_received_sealed_pack(uuid,uuid,uuid,uuid,uuid) OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.g16_move_received_sealed_pack(uuid,uuid,uuid,uuid,uuid) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;

-- Guard new transfer metadata against forged same-role direct inserts.
CREATE FUNCTION public.g16_pack_transfer_event_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $guard$
BEGIN
 IF NEW.transfer_event_id IS NULL THEN RETURN NEW; END IF;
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
REVOKE ALL ON FUNCTION public.g16_pack_transfer_event_guard() FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
CREATE TRIGGER g16_pack_transfer_event_guard BEFORE INSERT ON public.electronics_serial_pack_events
 FOR EACH ROW EXECUTE FUNCTION public.g16_pack_transfer_event_guard();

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
    IF current_user<>'ozzyl_g16_bill_poster' OR NOT pg_has_role(session_user,'ozzyl_g16_executor','USAGE')
       OR ev.transfer_event_id IS NULL OR ev.event_xid<>pg_current_xact_id()::text
       OR ev.receipt_line_id IS DISTINCT FROM NEW.receipt_line_id
       OR NEW.origin_location_id IS DISTINCT FROM coalesce(OLD.origin_location_id,OLD.location_id)
       OR NEW.location_id IS DISTINCT FROM (ev.after_state->>'locationId')::uuid
       OR OLD.location_id IS DISTINCT FROM (ev.before_state->>'locationId')::uuid
    THEN RAISE EXCEPTION 'SERIAL_PACK_LOCATION_MOVE_FORBIDDEN' USING ERRCODE='42501'; END IF;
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

CREATE FUNCTION public.g16_exact_sealed_transfer_roots(p_shop uuid,p_product uuid,p_ids uuid[],p_lane text)
 RETURNS uuid[] LANGUAGE plpgsql STABLE SET search_path=pg_catalog,public AS $roots$
DECLARE roots uuid[]; r uuid; members uuid[];
BEGIN
 SELECT coalesce(array_agg(DISTINCT coalesce(b.parent_carton_id,b.id)),'{}') INTO roots
 FROM public.electronics_serial_pack_memberships m JOIN public.electronics_serial_pack_containers b
 ON b.shop_id=m.shop_id AND b.id=m.box_id
 WHERE m.shop_id=p_shop AND m.product_id=p_product AND m.unit_id=ANY(p_ids);
 IF cardinality(roots)>0 AND p_lane NOT IN ('DISPATCH','ACCEPT','RETURN_START','RETURN_RECEIVE')
 THEN RAISE EXCEPTION 'SERIAL_TRANSFER_DAMAGED_PACK_REQUIRES_REVIEW' USING ERRCODE='23514'; END IF;
 FOREACH r IN ARRAY roots LOOP
  members:=public.g16_sealed_transfer_group_units(p_shop,p_product,r);
  IF NOT members <@ p_ids THEN RAISE EXCEPTION 'SERIAL_TRANSFER_WHOLE_PACK_REQUIRED' USING ERRCODE='23514'; END IF;
 END LOOP;
 RETURN roots;
END $roots$;
ALTER FUNCTION public.g16_exact_sealed_transfer_roots(uuid,uuid,uuid[],text) OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.g16_exact_sealed_transfer_roots(uuid,uuid,uuid[],text) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;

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
    IF p.lane IN ('ACCEPT','RETURN_RECEIVE') THEN
      FOREACH root IN ARRAY roots LOOP
       PERFORM public.g16_move_received_sealed_pack(p_shop,p_event,p.product_id,root,p.location_id);
      END LOOP;
    END IF;
  END LOOP;
  RETURN v_count;
END $apply$;

CREATE OR REPLACE FUNCTION public.g16_serial_assert_custody_conservation(p_shop uuid,p_product uuid) RETURNS void
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $verify$
DECLARE g bigint;r bigint;c bigint;cr bigint;
BEGIN
 SELECT stock_on_hand,reserved_pieces INTO g,r FROM public.catalog_products
 WHERE shop_id=p_shop AND id=p_product;
 SELECT count(*),count(*) FILTER(WHERE state='ALLOCATED') INTO c,cr
 FROM public.electronics_serial_units WHERE shop_id=p_shop AND product_id=p_product
 AND state IN ('AVAILABLE','ALLOCATED');
 IF g IS DISTINCT FROM c OR r IS DISTINCT FROM cr OR EXISTS(
  SELECT 1 FROM public.electronics_serial_units u
  WHERE u.shop_id=p_shop AND u.product_id=p_product AND
   (u.state='RETURN_QUARANTINE' OR (u.state IN('AVAILABLE','ALLOCATED') AND NOT EXISTS(
    SELECT 1 FROM public.electronics_serial_pack_memberships m
    WHERE m.shop_id=u.shop_id AND m.unit_id=u.id AND m.product_id=u.product_id AND m.receipt_line_id=u.receipt_line_id
     AND ((u.custody_phase IN ('ORIGIN','AT_LOCATION') AND (m.box_id IS NULL OR u.custody_location_id IS NULL OR u.custody_location_id=m.location_id) AND EXISTS(
      SELECT 1 FROM public.location_stock l WHERE l.shop_id=u.shop_id AND l.product_id=u.product_id
      AND l.location_id=COALESCE(u.custody_location_id,m.location_id)))
      OR (u.custody_phase IN ('FORWARD_TRANSIT','REVERSE_TRANSIT')
       AND EXISTS(SELECT 1 FROM public.branch_transfer_lines b WHERE b.shop_id=u.shop_id
         AND b.id=u.custody_transfer_line_id AND b.product_id=u.product_id))))))
 ) OR EXISTS(
  SELECT 1 FROM public.location_stock l CROSS JOIN LATERAL(
   SELECT count(*) AS physical,count(*) FILTER(WHERE u.state='ALLOCATED') AS reserved
   FROM public.electronics_serial_units u JOIN public.electronics_serial_pack_memberships m
    ON m.shop_id=u.shop_id AND m.unit_id=u.id AND m.product_id=u.product_id AND m.receipt_line_id=u.receipt_line_id
   WHERE u.shop_id=l.shop_id AND u.product_id=l.product_id AND u.state IN ('AVAILABLE','ALLOCATED')
    AND u.custody_phase IN ('ORIGIN','AT_LOCATION') AND COALESCE(u.custody_location_id,m.location_id)=l.location_id
  ) x WHERE l.shop_id=p_shop AND l.product_id=p_product AND
     (l.physical_base,l.reserved_base) IS DISTINCT FROM (x.physical,x.reserved)
 ) OR EXISTS(
  SELECT 1 FROM public.branch_transfer_lines b CROSS JOIN LATERAL(
    SELECT count(*) FILTER(WHERE u.custody_phase='FORWARD_TRANSIT') AS forward,
           count(*) FILTER(WHERE u.custody_phase='REVERSE_TRANSIT') AS reverse
    FROM public.electronics_serial_units u WHERE u.shop_id=b.shop_id AND u.product_id=b.product_id
    AND u.custody_transfer_line_id=b.id
  ) x WHERE b.shop_id=p_shop AND b.product_id=p_product AND
    (b.dispatched_base-b.accepted_base-b.quarantined_base-b.lost_base-b.returned_base,
     b.returned_base-b.return_received_base) IS DISTINCT FROM (x.forward,x.reverse)
 ) OR EXISTS(
  SELECT 1 FROM public.electronics_serial_units u JOIN public.electronics_serial_pack_memberships m
   ON m.shop_id=u.shop_id AND m.unit_id=u.id
  WHERE u.shop_id=p_shop AND u.product_id=p_product AND u.state='ALLOCATED'
  AND ((m.box_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups g WHERE g.shop_id=m.shop_id AND g.invoice_line_id=u.invoice_line_id AND g.product_id=m.product_id AND g.location_id=m.location_id AND m.unit_id=ANY(g.unit_ids) AND m.box_id=ANY(g.box_ids))) OR u.custody_phase NOT IN ('ORIGIN','AT_LOCATION') OR NOT EXISTS(
    SELECT 1 FROM public.line_location_reservations r WHERE r.shop_id=u.shop_id AND r.product_id=u.product_id
    AND r.invoice_line_id=u.invoice_line_id AND r.source_location_id=COALESCE(u.custody_location_id,m.location_id)))
 ) OR EXISTS(
  SELECT 1 FROM public.line_location_reservations r WHERE r.shop_id=p_shop AND r.product_id=p_product
   AND r.reserved_base<>(SELECT count(*) FROM public.electronics_serial_units u
    JOIN public.electronics_serial_pack_memberships m ON m.shop_id=u.shop_id AND m.unit_id=u.id
    WHERE u.shop_id=r.shop_id AND u.product_id=r.product_id AND u.invoice_line_id=r.invoice_line_id
    AND u.state='ALLOCATED' AND u.custody_phase IN ('ORIGIN','AT_LOCATION')
    AND COALESCE(u.custody_location_id,m.location_id)=r.source_location_id AND (m.box_id IS NULL OR EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups g WHERE g.shop_id=m.shop_id AND g.invoice_line_id=r.invoice_line_id AND g.product_id=m.product_id AND g.location_id=m.location_id AND m.unit_id=ANY(g.unit_ids) AND m.box_id=ANY(g.box_ids))))
 ) THEN RAISE EXCEPTION 'G16_SERIAL_LOCATION_CONSERVATION_UNPROVEN' USING ERRCODE='23514'; END IF;
END $verify$;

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
    total:=total+p.quantity;
   PERFORM public.g16_serial_assert_custody_conservation(NEW.shop_id,p.product_id);
 END LOOP;
 IF total<>(SELECT count(*) FROM public.electronics_serial_events
   WHERE shop_id=NEW.shop_id AND transfer_event_id=NEW.id)
 THEN RAISE EXCEPTION 'SERIAL_TRANSFER_UNEXPECTED_CUSTODY_EVENT' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $verify$;

CREATE OR REPLACE FUNCTION public.electronics_pack_pin_original_invoice(
 p_shop uuid,p_line uuid,p_actor uuid,p_session text,p_role text,p_epoch bigint,p_containers uuid[]
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $pin$
DECLARE
 l record; e record; c public.electronics_serial_pack_containers%ROWTYPE;
 v_id uuid; v_boxes uuid[]; v_units uuid[]; v_keys text[];
 v_factor integer; v_kind text; v_source text; v_count bigint; v_total bigint;
 v_seen uuid[]:='{}'; v_xid text:=pg_current_xact_id()::text;
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS NULL OR p_shop IS DISTINCT FROM
    NULLIF(current_setting('app.shop_id',true),'')::uuid
    OR p_line IS NULL OR p_actor IS NULL OR p_session IS NULL OR p_role IS NULL
    OR p_epoch IS NULL OR p_containers IS NULL
    OR cardinality(p_containers) NOT BETWEEN 1 AND 500
    OR (SELECT count(DISTINCT x) FROM unnest(p_containers) x)<>cardinality(p_containers)
 THEN RAISE EXCEPTION 'SERIAL_PACK_INVOICE_COMMAND_INVALID' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,p_role,false);
 SELECT il.*,i.cashier_user_id,i.issue_branch_id,i.tracked_order,i.status,
   il.xmin::text AS line_xid,i.xmin::text AS invoice_xid
 INTO l FROM public.invoice_lines il JOIN public.invoices i ON i.shop_id=il.shop_id AND i.id=il.invoice_id
 WHERE il.shop_id=p_shop AND il.id=p_line FOR SHARE OF il,i;
 IF NOT FOUND OR l.cashier_user_id IS DISTINCT FROM p_actor OR l.status<>'POSTED'
    OR l.line_xid<>v_xid OR l.invoice_xid<>v_xid OR l.source_location_id IS NULL
 THEN RAISE EXCEPTION 'SERIAL_PACK_INVOICE_ORIGINAL_REQUIRED' USING ERRCODE='42501'; END IF;
 IF l.product_id IS NULL OR l.unit_code<>'PCS' OR l.selling_unit_id IS NULL
    OR l.bundle_base_factor IS NOT NULL OR l.scale_base_units IS NOT NULL
    OR l.quantity IS NULL OR l.quantity<>trunc(l.quantity) OR l.quantity<>cardinality(p_containers)
    OR l.selling_factor IS NULL OR l.selling_factor<>trunc(l.selling_factor)
    OR l.selling_factor NOT BETWEEN 1 AND 500
    OR l.base_stock_units IS DISTINCT FROM l.quantity*l.selling_factor
    OR l.base_stock_units>500 OR upper(l.selling_unit_code) NOT IN ('BOX','CARTON')
    OR upper(l.selling_unit_code) IS NULL
 THEN RAISE EXCEPTION 'SERIAL_PACK_INVOICE_FACTOR_INVALID' USING ERRCODE='23514'; END IF;
 v_factor:=l.selling_factor::int; v_kind:=upper(l.selling_unit_code);
 v_source:=CASE WHEN l.tracked_order THEN 'RESERVE' ELSE 'SALE' END;
 IF l.tracked_order AND l.requires_delivery IS DISTINCT FROM true THEN
   RAISE EXCEPTION 'SERIAL_PACK_INVOICE_DELIVERY_REQUIRED' USING ERRCODE='23514'; END IF;
 PERFORM 1 FROM public.catalog_products WHERE shop_id=p_shop AND id=l.product_id
   AND active AND track_stock AND unit_code='PCS' FOR UPDATE;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.electronics_product_profiles
   WHERE shop_id=p_shop AND product_id=l.product_id AND serial_tracking_enabled)
 THEN RAISE EXCEPTION 'SERIAL_PACK_INVOICE_PRODUCT_INVALID' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.product_selling_units su WHERE su.shop_id=p_shop
    AND su.product_id=l.product_id AND su.id=l.selling_unit_id AND su.active
    AND su.code=v_kind AND su.base_units_per_unit=v_factor AND su.version=l.selling_unit_version)
 THEN RAISE EXCEPTION 'SERIAL_PACK_INVOICE_SELLING_UNIT_MISMATCH' USING ERRCODE='23514'; END IF;
 PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' AND epoch=p_epoch FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'SERIAL_PACK_INVOICE_EPOCH_STALE' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM public.inventory_locations WHERE shop_id=p_shop AND id=l.source_location_id
   AND branch_id=l.issue_branch_id AND kind='SALEABLE' AND active FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'SERIAL_PACK_INVOICE_LOCATION_INVALID' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_lock_active_branch(p_shop,l.issue_branch_id,p_actor,p_role);
 SELECT * INTO e FROM public.location_stock_events WHERE shop_id=p_shop AND product_id=l.product_id
    AND location_id=l.source_location_id AND source_kind=v_source AND source_id=p_line
    AND actor_user_id=p_actor AND xmin::text=v_xid;
 IF NOT FOUND OR (v_source='SALE' AND (e.delta_physical_base<>-l.base_stock_units OR e.delta_reserved_base<>0))
    OR (v_source='RESERVE' AND (e.delta_physical_base<>0 OR e.delta_reserved_base<>l.base_stock_units))
 THEN RAISE EXCEPTION 'SERIAL_PACK_INVOICE_STOCK_SOURCE_REQUIRED' USING ERRCODE='23514'; END IF;
 IF v_source='SALE' AND NOT EXISTS(SELECT 1 FROM public.stock_movements s WHERE
    s.shop_id=p_shop AND s.product_id=l.product_id AND s.location_id=l.source_location_id
    AND s.invoice_line_id=p_line AND s.kind='SALE' AND s.actor_user_id=p_actor
    AND s.delta_pieces=e.delta_physical_base AND s.xmin::text=v_xid)
 THEN RAISE EXCEPTION 'SERIAL_PACK_INVOICE_STOCK_SOURCE_REQUIRED' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups
    WHERE shop_id=p_shop AND invoice_line_id=p_line)
 THEN RAISE EXCEPTION 'SERIAL_PACK_INVOICE_GROUPS_ALREADY_PINNED' USING ERRCODE='23505'; END IF;
 -- Existing aggregate pack allocations cannot silently conflict with serial
 -- membership. Do not infer physical pack identities from old aggregate rows.
 IF EXISTS(SELECT 1 FROM public.product_pack_allocations WHERE shop_id=p_shop AND product_id=l.product_id AND enabled)
 THEN RAISE EXCEPTION 'SERIAL_PACK_LEGACY_ALLOCATION_REQUIRES_RECONCILIATION' USING ERRCODE='23514'; END IF;
 FOR v_id IN SELECT x FROM unnest(p_containers) x ORDER BY x LOOP
   SELECT * INTO c FROM public.electronics_serial_pack_containers WHERE shop_id=p_shop
     AND id=v_id AND product_id=l.product_id AND location_id=l.source_location_id
     AND kind=v_kind AND state='SEALED' AND parent_carton_id IS NULL FOR SHARE;
   IF NOT FOUND THEN RAISE EXCEPTION 'SERIAL_PACK_INVOICE_CONTAINER_UNAVAILABLE' USING ERRCODE='23514'; END IF;
   IF c.kind='BOX' THEN v_boxes:=ARRAY[c.id];
   ELSE
     SELECT coalesce(array_agg(b.id ORDER BY b.id),'{}') INTO v_boxes
     FROM public.electronics_serial_pack_containers b WHERE b.shop_id=p_shop
       AND b.product_id=c.product_id AND b.location_id=c.location_id
       AND b.parent_carton_id=c.id AND b.kind='BOX' AND b.state='SEALED'
       AND b.receipt_line_id=c.receipt_line_id AND b.batch_key=c.batch_key
       AND b.expiry_date IS NOT DISTINCT FROM c.expiry_date;
     IF cardinality(v_boxes)<>c.capacity THEN RAISE EXCEPTION 'SERIAL_PACK_INVOICE_CARTON_CONTENTS' USING ERRCODE='23514'; END IF;
   END IF;
   PERFORM 1 FROM public.electronics_serial_pack_containers WHERE shop_id=p_shop AND id=ANY(v_boxes) ORDER BY id FOR SHARE;
   SELECT coalesce(array_agg(m.unit_id ORDER BY m.unit_id),'{}'),
          coalesce(array_agg(u.serial_key ORDER BY m.unit_id),'{}')
     INTO v_units,v_keys FROM public.electronics_serial_pack_memberships m
     JOIN public.electronics_serial_units u ON u.shop_id=m.shop_id AND u.id=m.unit_id
       AND u.product_id=m.product_id AND u.receipt_line_id=m.receipt_line_id
     WHERE m.shop_id=p_shop AND m.product_id=c.product_id AND m.location_id=c.location_id
       AND m.box_id=ANY(v_boxes) AND m.receipt_line_id=c.receipt_line_id AND m.batch_key=c.batch_key
       AND m.expiry_date IS NOT DISTINCT FROM c.expiry_date AND u.state='AVAILABLE'
       AND u.invoice_line_id IS NULL AND u.handover_line_id IS NULL
        AND u.custody_phase IN ('ORIGIN','AT_LOCATION') AND coalesce(u.custody_location_id,m.location_id)=l.source_location_id;
   IF cardinality(v_units)<>v_factor OR v_units&&v_seen OR EXISTS(
       SELECT 1 FROM public.electronics_serial_pack_containers b WHERE b.shop_id=p_shop AND b.id=ANY(v_boxes)
       AND b.capacity<>(SELECT count(*) FROM public.electronics_serial_pack_memberships m
         WHERE m.shop_id=p_shop AND m.box_id=b.id AND m.unit_id=ANY(v_units)))
   THEN RAISE EXCEPTION 'SERIAL_PACK_INVOICE_EXACT_CONTENTS_REQUIRED' USING ERRCODE='23514'; END IF;
   PERFORM 1 FROM public.electronics_serial_units WHERE shop_id=p_shop AND product_id=c.product_id
     AND id=ANY(v_units) AND state='AVAILABLE' ORDER BY id FOR SHARE;
   GET DIAGNOSTICS v_count=ROW_COUNT;
   IF v_count<>v_factor THEN RAISE EXCEPTION 'SERIAL_PACK_INVOICE_SERIAL_UNAVAILABLE' USING ERRCODE='23514'; END IF;
   IF EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups prior
     WHERE prior.shop_id=p_shop AND prior.xmin::text=v_xid AND prior.unit_ids&&v_units)
   THEN RAISE EXCEPTION 'SERIAL_PACK_INVOICE_DUPLICATE_UNIT' USING ERRCODE='23514'; END IF;
   INSERT INTO public.electronics_serial_pack_invoice_groups
     (shop_id,invoice_line_id,container_id,product_id,location_id,receipt_line_id,kind,selling_factor,
      box_ids,unit_ids,serial_keys,batch_key,expiry_date,actor_user_id,source_kind)
   VALUES(p_shop,p_line,c.id,c.product_id,c.location_id,c.receipt_line_id,c.kind,v_factor,
      v_boxes,v_units,v_keys,c.batch_key,c.expiry_date,p_actor,v_source);
   v_seen:=v_seen||v_units;
 END LOOP;
 SELECT count(*) INTO v_total FROM public.electronics_serial_pack_invoice_groups WHERE shop_id=p_shop AND invoice_line_id=p_line;
 IF v_total<>cardinality(p_containers) OR cardinality(v_seen)<>l.base_stock_units
 THEN RAISE EXCEPTION 'SERIAL_PACK_INVOICE_GROUP_COUNT_MISMATCH' USING ERRCODE='23514'; END IF;
 RETURN (SELECT jsonb_agg(jsonb_build_object('physicalId',container_id,'boxIds',box_ids,
    'unitIds',unit_ids,'serialKeys',serial_keys,'kind',kind,'factor',selling_factor,
    'receiptLineId',receipt_line_id,'locationId',location_id) ORDER BY container_id)
   FROM public.electronics_serial_pack_invoice_groups WHERE shop_id=p_shop AND invoice_line_id=p_line);
END $pin$;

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
    OR (q.action='RECEIVED' AND OLD.state IN('DELIVERED','RETURN_QUARANTINE') AND q.handover_line_id=OLD.handover_line_id AND EXISTS(SELECT 1 FROM public.stock_movements s
      JOIN public.location_stock_events e ON e.shop_id=s.shop_id AND e.source_kind='RETURN' AND e.source_id=s.id
      WHERE s.shop_id=l.shop_id AND s.order_partial_return_id=q.partial_return_id AND s.invoice_line_id=l.id AND s.product_id=l.product_id AND s.location_id=l.source_location_id
      AND s.kind='RETURN' AND s.delta_pieces=a.restocked_pieces AND e.delta_physical_base=s.delta_pieces AND s.actor_user_id=r.actor_user_id AND e.actor_user_id=r.actor_user_id
      AND s.xmin::text=pg_current_xact_id()::text AND e.xmin::text=pg_current_xact_id()::text))))
  THEN RETURN NEW; END IF;
  IF TG_OP='UPDATE' AND OLD.state='DELIVERED' AND NEW.state='RETURN_NONSTOCK'
   AND current_user='ozzyl_g16_bill_poster' AND NEW.invoice_line_id=OLD.invoice_line_id AND NEW.handover_line_id IS NOT DISTINCT FROM OLD.handover_line_id
   AND EXISTS(SELECT 1 FROM public.electronics_serial_partial_return_units q
    JOIN public.invoice_order_partial_return_lines a ON a.shop_id=q.shop_id AND a.partial_return_id=q.partial_return_id AND a.invoice_line_id=q.invoice_line_id
    JOIN public.invoice_order_partial_returns r ON r.shop_id=a.shop_id AND r.id=a.partial_return_id AND r.invoice_id=a.invoice_id
    JOIN public.invoice_lines l ON l.shop_id=a.shop_id AND l.id=a.invoice_line_id AND l.invoice_id=r.invoice_id
    JOIN public.electronics_serial_pack_memberships m ON m.shop_id=NEW.shop_id AND m.unit_id=NEW.id AND m.product_id=NEW.product_id AND m.receipt_line_id=NEW.receipt_line_id
    JOIN public.invoice_handover_lines h ON h.shop_id=l.shop_id AND h.id=q.handover_line_id AND h.invoice_line_id=l.id AND h.invoice_id=r.invoice_id
    WHERE q.shop_id=NEW.shop_id AND q.unit_id=NEW.id AND q.invoice_line_id=OLD.invoice_line_id AND q.handover_line_id=OLD.handover_line_id
     AND q.action='RECEIVED' AND q.container_id IS NULL AND m.box_id IS NULL AND l.product_id=NEW.product_id
     AND l.source_location_id=COALESCE(NEW.custody_location_id,m.location_id) AND COALESCE(l.selling_factor,1)=1
     AND a.inspected AND NOT a.restockable AND a.restocked_pieces=0 AND a.received_quantity>0 AND q.actor_user_id=r.actor_user_id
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
     AND u.custody_phase IN ('ORIGIN','AT_LOCATION') AND coalesce(u.custody_location_id,m.location_id)=p_location AND m.location_id=p_location AND m.box_id=ANY(g.box_ids);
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

CREATE OR REPLACE FUNCTION public.g16_restore_original_mixed_full_return(
 p_shop uuid,p_invoice uuid,p_return uuid,p_actor uuid,p_session text,p_epoch bigint,p_shift uuid,p_location uuid,p_received jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE i record; r record; l record; p record; s record; c record; v_branch uuid; v_refund record;
 v_physical bigint; v_reserved bigint; v_transit bigint; v_claimed bigint; v_qty bigint; v_restore bigint; v_total bigint; v_handed numeric; v_move uuid; v_result jsonb; v_restocks jsonb; v_effects jsonb; v_refund_branch uuid;
 v_serial boolean; v_packed boolean; v_serials text[]; v_chosen jsonb; v_unit record;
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
 IF p_location IS NULL OR p_received IS NULL OR jsonb_typeof(p_received)<>'array' OR jsonb_array_length(p_received)<1 OR jsonb_array_length(p_received)>50
 OR (SELECT count(*) FROM jsonb_array_elements(p_received) e)<>(SELECT count(DISTINCT e->>'invoiceLineId') FROM jsonb_array_elements(p_received) e)
 OR EXISTS(SELECT 1 FROM public.invoice_order_return_lines WHERE shop_id=p_shop AND return_id=p_return)
 OR (SELECT count(*) FROM public.invoice_lines WHERE shop_id=p_shop AND invoice_id=p_invoice AND delivered_quantity>0)<>jsonb_array_length(p_received)
 THEN RAISE EXCEPTION 'G16_FULL_RETURN_LINES_UNPROVEN' USING ERRCODE='23514'; END IF;
 FOR l IN SELECT * FROM public.invoice_lines WHERE shop_id=p_shop AND invoice_id=p_invoice ORDER BY product_id,id FOR UPDATE LOOP
  IF l.requires_delivery IS DISTINCT FROM true OR l.unit_code<>'PCS' OR l.product_id IS NULL OR l.source_location_id IS DISTINCT FROM p_location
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
  OR (v_restore>0 AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(p_received) e WHERE e->>'invoiceLineId'=l.id::text AND e->'inspected'='true'::jsonb AND (e->>'quantity')::numeric=l.delivered_quantity ))
  THEN RAISE EXCEPTION 'G16_FULL_RETURN_RECEIPT_MISMATCH' USING ERRCODE='23514'; END IF;
  SELECT COALESCE(sum(h.quantity),0) INTO v_handed FROM public.invoice_handover_lines h WHERE h.shop_id=p_shop AND h.invoice_id=p_invoice AND h.invoice_line_id=l.id;
  IF v_handed<>l.delivered_quantity OR (SELECT COALESCE(sum(-m.delta_pieces),0) FROM public.stock_movements m WHERE m.shop_id=p_shop AND m.invoice_line_id=l.id AND m.kind='SALE')<>v_restore
  OR EXISTS(SELECT 1 FROM public.invoice_handover_lines hl
    LEFT JOIN public.invoice_handovers h ON h.shop_id=hl.shop_id AND h.id=hl.handover_id AND h.invoice_id=p_invoice
    LEFT JOIN public.stock_movements m ON m.shop_id=hl.shop_id AND m.handover_line_id=hl.id AND m.invoice_line_id=l.id AND m.kind='SALE'
    LEFT JOIN public.location_stock_events e ON e.shop_id=hl.shop_id AND e.source_kind='HANDOVER' AND e.source_id=hl.id AND e.location_id=p_location AND e.product_id=l.product_id
    WHERE hl.shop_id=p_shop AND hl.invoice_id=p_invoice AND hl.invoice_line_id=l.id
      AND (h.id IS NULL OR h.handover_branch_id IS DISTINCT FROM i.issue_branch_id OR m.id IS NULL OR m.product_id IS DISTINCT FROM l.product_id OR m.location_id IS DISTINCT FROM p_location
      OR m.delta_pieces IS DISTINCT FROM -(hl.quantity*COALESCE(l.selling_factor,1)) OR e.id IS NULL
      OR e.actor_user_id IS DISTINCT FROM h.actor_user_id OR m.actor_user_id IS DISTINCT FROM h.actor_user_id
      OR e.delta_physical_base IS DISTINCT FROM m.delta_pieces OR e.delta_reserved_base IS DISTINCT FROM m.delta_pieces))
  OR EXISTS(SELECT 1 FROM public.stock_movements m WHERE m.shop_id=p_shop AND m.invoice_line_id=l.id AND m.kind='SALE'
    AND NOT EXISTS(SELECT 1 FROM public.invoice_handover_lines hl WHERE hl.shop_id=p_shop AND hl.invoice_id=p_invoice AND hl.invoice_line_id=l.id AND hl.id=m.handover_line_id))
  THEN RAISE EXCEPTION 'G16_FULL_RETURN_ORIGINAL_SALE_MISMATCH' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM public.location_stock_events e WHERE e.shop_id=p_shop AND e.product_id=l.product_id AND e.location_id=p_location AND e.source_kind='RELEASE' AND e.source_id=l.id)
  OR NOT EXISTS(SELECT 1 FROM public.location_stock_events e WHERE e.shop_id=p_shop AND e.product_id=l.product_id AND e.location_id=p_location AND e.source_kind='RESERVE' AND e.source_id=l.id AND e.delta_reserved_base=v_total)
  THEN RAISE EXCEPTION 'G16_FULL_RETURN_RESERVATION_HISTORY_MISMATCH' USING ERRCODE='23514'; END IF;
  SELECT id,active,track_stock,unit_code,stock_on_hand,reserved_pieces INTO p FROM public.catalog_products WHERE shop_id=p_shop AND id=l.product_id FOR UPDATE;
  IF NOT FOUND OR NOT p.active OR NOT p.track_stock OR p.unit_code<>'PCS' OR p.reserved_pieces<v_qty
  THEN RAISE EXCEPTION 'G16_FULL_RETURN_PRODUCT_INVALID' USING ERRCODE='23514'; END IF;
  v_serial:=EXISTS(SELECT 1 FROM public.electronics_product_profiles WHERE shop_id=p_shop AND product_id=p.id AND serial_tracking_enabled);
  IF (NOT v_serial AND EXISTS(SELECT 1 FROM public.electronics_serial_units WHERE shop_id=p_shop AND product_id=p.id))
  OR EXISTS(SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=p_shop AND product_id=p.id)
  OR EXISTS(SELECT 1 FROM public.product_pack_allocations WHERE shop_id=p_shop AND product_id=p.id)
  THEN RAISE EXCEPTION 'G16_FULL_RETURN_SPECIAL_CUSTODY_REQUIRED' USING ERRCODE='23514'; END IF;
  SELECT e INTO v_chosen FROM jsonb_array_elements(p_received) e WHERE e->>'invoiceLineId'=l.id::text;
  v_packed:=EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups g WHERE g.shop_id=p_shop AND g.invoice_line_id=l.id);
  IF v_serial THEN
    IF v_packed THEN
      PERFORM public.g16_pin_inspected_sealed_return(p_shop,p_invoice,p_return,l.id,p_actor,p_location,p_received,v_restore,v_qty);
      SELECT COALESCE(array_agg(u.serial_key ORDER BY u.serial_key),ARRAY[]::text[]) INTO v_serials
      FROM public.electronics_serial_pack_return_inspections pi JOIN public.electronics_serial_pack_invoice_groups g ON g.shop_id=pi.shop_id AND g.invoice_line_id=pi.invoice_line_id AND g.container_id=pi.container_id
      JOIN public.electronics_serial_units u ON u.shop_id=g.shop_id AND u.id=ANY(g.unit_ids) AND u.product_id=g.product_id
      WHERE pi.shop_id=p_shop AND pi.return_id=p_return AND pi.invoice_line_id=l.id;
    ELSE
    IF COALESCE(v_chosen,'{}'::jsonb) ?| ARRAY['physicalPackIds','intactSealsInspected'] THEN RAISE EXCEPTION 'SERIAL_PACK_RETURN_UNTRACKED_LINE' USING ERRCODE='23514'; END IF;
    IF COALESCE(l.selling_factor,1)<>1 OR v_total>500 OR (v_restore>0 AND (
        NOT (COALESCE(v_chosen,'{}'::jsonb) ? 'serialNumbers') OR jsonb_typeof(v_chosen->'serialNumbers') IS DISTINCT FROM 'array'))
    THEN RAISE EXCEPTION 'G16_SERIAL_FULL_RETURN_EXACT_IDENTITIES_REQUIRED' USING ERRCODE='23514'; END IF;
    SELECT COALESCE(array_agg(upper(btrim(x)) ORDER BY upper(btrim(x))),ARRAY[]::text[])
      INTO v_serials FROM jsonb_array_elements_text(COALESCE(v_chosen->'serialNumbers','[]'::jsonb)) x;
    END IF;
    IF cardinality(v_serials)<>v_restore OR cardinality(v_serials)<>(SELECT count(DISTINCT x) FROM unnest(v_serials) x)
      OR (SELECT count(*) FROM public.electronics_serial_units u WHERE u.shop_id=p_shop
          AND u.product_id=p.id AND u.invoice_line_id=l.id AND u.state='DELIVERED')<>v_restore
      OR (SELECT count(*) FROM public.electronics_serial_units u WHERE u.shop_id=p_shop
          AND u.product_id=p.id AND u.invoice_line_id=l.id AND u.state='ALLOCATED')<>v_qty
      OR (SELECT count(*) FROM public.electronics_serial_units u JOIN public.electronics_serial_pack_memberships m
          ON m.shop_id=u.shop_id AND m.unit_id=u.id AND m.product_id=u.product_id AND m.receipt_line_id=u.receipt_line_id
          WHERE u.shop_id=p_shop AND u.product_id=p.id AND u.invoice_line_id=l.id
            AND ((u.state='DELIVERED' AND u.serial_key=ANY(v_serials)
              AND EXISTS(SELECT 1 FROM public.invoice_handover_lines h WHERE h.shop_id=p_shop AND h.invoice_line_id=l.id
                AND h.invoice_id=p_invoice AND h.id=u.handover_line_id)
              AND EXISTS(SELECT 1 FROM public.electronics_serial_events ev WHERE ev.shop_id=u.shop_id AND ev.unit_id=u.id
                AND ev.invoice_line_id=l.id AND ev.handover_line_id=u.handover_line_id AND ev.event_type='DELIVERED'))
              OR (u.state='ALLOCATED' AND u.handover_line_id IS NULL))
            AND ((NOT v_packed AND m.box_id IS NULL) OR (v_packed AND u.custody_phase IN ('ORIGIN','AT_LOCATION') AND coalesce(u.custody_location_id,m.location_id)=m.location_id AND EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups g WHERE g.shop_id=m.shop_id AND g.invoice_line_id=l.id AND g.product_id=m.product_id AND g.location_id=m.location_id AND m.unit_id=ANY(g.unit_ids) AND m.box_id=ANY(g.box_ids)))) AND u.custody_phase IN('ORIGIN','AT_LOCATION')
            AND COALESCE(u.custody_location_id,m.location_id)=p_location)<>v_total
    THEN RAISE EXCEPTION 'G16_SERIAL_FULL_RETURN_EXACT_IDENTITIES_MISMATCH' USING ERRCODE='23514'; END IF;
    PERFORM public.g16_serial_assert_custody_conservation(p_shop,p.id);
  ELSIF v_packed OR COALESCE(v_chosen,'{}'::jsonb) ?| ARRAY['serialNumbers','physicalPackIds','intactSealsInspected'] THEN
    RAISE EXCEPTION 'G16_SERIAL_FULL_RETURN_UNTRACKED_IDENTITIES' USING ERRCODE='23514';
  END IF;
  SELECT branch_id INTO v_branch FROM public.inventory_locations WHERE shop_id=p_shop AND id=l.source_location_id AND active AND kind='SALEABLE' FOR SHARE;
  IF NOT FOUND OR v_branch IS DISTINCT FROM i.issue_branch_id THEN RAISE EXCEPTION 'G16_FULL_RETURN_LOCATION_INVALID' USING ERRCODE='23514'; END IF;
  PERFORM public.g16_lock_active_branch(p_shop,v_branch,p_actor,'OWNER');
  SELECT physical_base,reserved_base,revision INTO s FROM public.location_stock WHERE shop_id=p_shop AND product_id=p.id AND location_id=l.source_location_id FOR UPDATE;
  IF NOT FOUND OR s.reserved_base<v_qty THEN RAISE EXCEPTION 'G16_FULL_RETURN_STOCK_UNPROVEN' USING ERRCODE='23514'; END IF;
  SELECT * INTO c FROM public.line_location_reservations WHERE shop_id=p_shop AND invoice_line_id=l.id FOR UPDATE;
  IF (v_qty>0 AND (NOT FOUND OR c.invoice_id<>p_invoice OR c.product_id<>p.id OR c.source_location_id<>p_location OR c.reserved_base<>v_qty))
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
  UPDATE public.location_stock SET reserved_base=reserved_base-v_qty,physical_base=physical_base+v_restore,revision=revision+1 WHERE shop_id=p_shop AND product_id=p.id AND location_id=p_location AND revision=s.revision;
  IF NOT FOUND THEN RAISE EXCEPTION 'G16_FULL_RETURN_LOCATION_RACE' USING ERRCODE='23514'; END IF;
  UPDATE public.catalog_products SET reserved_pieces=reserved_pieces-v_qty,stock_on_hand=stock_on_hand+v_restore,updated_at=now() WHERE shop_id=p_shop AND id=p.id AND reserved_pieces=p.reserved_pieces;
  IF NOT FOUND THEN RAISE EXCEPTION 'G16_FULL_RETURN_GLOBAL_RACE' USING ERRCODE='23514'; END IF;
  IF v_qty>0 THEN
    UPDATE public.invoice_lines SET reserved_pieces=0 WHERE shop_id=p_shop AND id=l.id AND reserved_pieces=v_qty;
    IF NOT FOUND THEN RAISE EXCEPTION 'G16_FULL_RETURN_LINE_RACE' USING ERRCODE='23514'; END IF;
    DELETE FROM public.line_location_reservations WHERE shop_id=p_shop AND invoice_line_id=l.id AND reserved_base=v_qty;
    IF NOT FOUND THEN RAISE EXCEPTION 'G16_FULL_RETURN_CLAIM_RACE' USING ERRCODE='23514'; END IF;
    INSERT INTO public.location_stock_events(shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id)
    VALUES(p_shop,p_location,p.id,'RELEASE',l.id,s.physical_base,0,s.physical_base,s.reserved_base,-v_qty,s.reserved_base-v_qty,p_actor);
  END IF;
  IF v_restore>0 THEN
    INSERT INTO public.stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason,invoice_line_id,order_return_id,location_id)
      VALUES(p_shop,p.id,p_actor,'RETURN',v_restore,p.stock_on_hand,p.stock_on_hand+v_restore,'Original inspected tracked return',l.id,p_return,p_location) RETURNING id INTO v_move;
    INSERT INTO public.location_stock_events(shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id)
      VALUES(p_shop,p_location,p.id,'RETURN',v_move,s.physical_base,v_restore,s.physical_base+v_restore,s.reserved_base-v_qty,0,s.reserved_base-v_qty,p_actor);
  END IF;
  IF v_serial THEN
   FOR v_unit IN SELECT id,state,handover_line_id FROM public.electronics_serial_units
       WHERE shop_id=p_shop AND product_id=p.id AND invoice_line_id=l.id AND state IN('AVAILABLE','ALLOCATED','DELIVERED')
       ORDER BY id FOR UPDATE LOOP
    IF v_unit.state='ALLOCATED' THEN
     UPDATE public.electronics_serial_units SET state='AVAILABLE',invoice_line_id=NULL,handover_line_id=NULL
      WHERE shop_id=p_shop AND id=v_unit.id AND state='ALLOCATED' AND invoice_line_id=l.id;
     IF NOT FOUND THEN RAISE EXCEPTION 'G16_SERIAL_FULL_RETURN_RELEASE_RACE' USING ERRCODE='23514'; END IF;
     INSERT INTO public.electronics_serial_events(shop_id,unit_id,event_type,invoice_line_id,actor_user_id,note,order_return_id)
      VALUES(p_shop,v_unit.id,'RELEASED',l.id,p_actor,'Original full order reservation release',p_return);
    ELSIF v_unit.state='DELIVERED' THEN
     UPDATE public.electronics_serial_units SET state='RETURN_QUARANTINE'
      WHERE shop_id=p_shop AND id=v_unit.id AND state='DELIVERED' AND invoice_line_id=l.id AND serial_key=ANY(v_serials);
     IF NOT FOUND THEN RAISE EXCEPTION 'G16_SERIAL_FULL_RETURN_RECEIPT_RACE' USING ERRCODE='23514'; END IF;
     INSERT INTO public.electronics_serial_events(shop_id,unit_id,event_type,invoice_line_id,handover_line_id,actor_user_id,note,order_return_id)
      VALUES(p_shop,v_unit.id,'RETURNED',l.id,v_unit.handover_line_id,p_actor,'Exact inspected original full return receipt',p_return);
     UPDATE public.electronics_serial_units SET state='AVAILABLE',invoice_line_id=NULL,handover_line_id=NULL
      WHERE shop_id=p_shop AND id=v_unit.id AND state='RETURN_QUARANTINE' AND invoice_line_id=l.id;
     IF NOT FOUND THEN RAISE EXCEPTION 'G16_SERIAL_FULL_RETURN_RESTOCK_RACE' USING ERRCODE='23514'; END IF;
     INSERT INTO public.electronics_serial_events(shop_id,unit_id,event_type,invoice_line_id,actor_user_id,note,order_return_id)
      VALUES(p_shop,v_unit.id,'RESTOCKED',l.id,p_actor,'Original receiving shelf inspected saleable',p_return);
    ELSE RAISE EXCEPTION 'G16_SERIAL_FULL_RETURN_INVALID_STATE' USING ERRCODE='23514';
    END IF;
   END LOOP;
   PERFORM public.g16_serial_assert_custody_conservation(p_shop,p.id);
  END IF;
 END LOOP;
 UPDATE public.invoices SET status='REFUNDED',delivery_stage='CANCELLED',updated_at=now() WHERE shop_id=p_shop AND id=p_invoice AND status='POSTED';
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_FULL_RETURN_ORDER_RACE' USING ERRCODE='23514'; END IF;
 SELECT COALESCE(jsonb_agg(jsonb_build_object('productId',product_id,'pieces',released) ORDER BY product_id) FILTER(WHERE released>0),'[]'::jsonb),
        COALESCE(jsonb_agg(jsonb_build_object('productId',product_id,'pieces',restored) ORDER BY product_id) FILTER(WHERE restored>0),'[]'::jsonb)
 INTO v_result,v_restocks FROM (SELECT x.product_id,sum(t.released_pieces)::bigint released,sum(t.physical_restocked_pieces)::bigint restored FROM public.invoice_order_return_lines t JOIN public.invoice_lines x ON x.shop_id=t.shop_id AND x.id=t.invoice_line_id
 WHERE t.shop_id=p_shop AND t.return_id=p_return GROUP BY x.product_id) grouped;
 SELECT jsonb_agg(jsonb_build_object('invoiceLineId',invoice_line_id,'releasedPieces',released_pieces,'restockedPieces',physical_restocked_pieces) ORDER BY invoice_line_id)
 INTO v_effects FROM public.invoice_order_return_lines WHERE shop_id=p_shop AND return_id=p_return;
 RETURN jsonb_build_object('releasedByProduct',v_result,'restockedByProduct',v_restocks,'effects',v_effects,'refundBranchId',v_refund_branch,'returnLocationId',p_location);
END $f$;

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
  IF t.received_quantity>0 AND NOT t.restockable THEN RAISE EXCEPTION 'SERIAL_PARTIAL_RETURN_DAMAGED_PACK_NOT_CERTIFIED' USING ERRCODE='23514'; END IF;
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
  END LOOP;
 ELSE
  IF p_item ?| ARRAY['physicalPackIds','releasePhysicalPackIds','intactSealsInspected'] OR COALESCE(l.selling_factor,1)<>1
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
 FOR v_unit IN SELECT q.*,s.state FROM public.electronics_serial_partial_return_units q JOIN public.electronics_serial_units s ON s.shop_id=q.shop_id AND s.id=q.unit_id
 WHERE q.shop_id=p_shop AND q.partial_return_id=p_return AND q.invoice_line_id=p_line ORDER BY q.unit_id LOOP
  IF v_unit.action='RECEIVED' THEN
   IF NOT EXISTS(SELECT 1 FROM public.invoice_handover_lines h JOIN public.electronics_serial_events ev ON ev.shop_id=h.shop_id AND ev.invoice_line_id=h.invoice_line_id AND ev.handover_line_id=h.id
      WHERE h.shop_id=p_shop AND h.invoice_id=p_invoice AND h.invoice_line_id=p_line AND h.id=v_unit.handover_line_id AND ev.unit_id=v_unit.unit_id AND ev.event_type='DELIVERED')
   THEN RAISE EXCEPTION 'SERIAL_PARTIAL_RETURN_ORIGINAL_HANDOVER_REQUIRED' USING ERRCODE='23514'; END IF;
   UPDATE public.electronics_serial_units SET state=CASE WHEN t.restockable THEN 'RETURN_QUARANTINE' ELSE 'RETURN_NONSTOCK' END WHERE shop_id=p_shop AND id=v_unit.unit_id AND invoice_line_id=p_line AND state='DELIVERED';
   IF NOT FOUND THEN RAISE EXCEPTION 'SERIAL_PARTIAL_RETURN_RACE' USING ERRCODE='23514'; END IF;
   INSERT INTO public.electronics_serial_events(shop_id,unit_id,event_type,invoice_line_id,handover_line_id,actor_user_id,note,order_partial_return_id)
   VALUES(p_shop,v_unit.unit_id,'RETURNED',p_line,v_unit.handover_line_id,p_actor,'Original inspected partial receipt',p_return);
   IF t.restockable THEN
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

CREATE OR REPLACE FUNCTION public.g16_restore_original_immediate_refund(p_shop uuid,p_invoice uuid,p_refund uuid,p_actor uuid,p_session text,p_epoch bigint,p_shift uuid,p_received jsonb)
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
       WHERE u.shop_id=p_shop AND u.id=ANY(g.unit_ids) AND u.invoice_line_id=l.id AND u.state='DELIVERED' AND u.handover_line_id IS NULL AND u.custody_phase IN ('ORIGIN','AT_LOCATION') AND coalesce(u.custody_location_id,m.location_id)=l.source_location_id AND m.location_id=l.source_location_id AND m.box_id=ANY(g.box_ids))<>g.selling_factor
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
  IF EXISTS(SELECT 1 FROM public.electronics_serial_units u JOIN public.electronics_serial_pack_memberships m
   ON m.shop_id=u.shop_id AND m.unit_id=u.id WHERE u.shop_id=p_shop AND u.product_id=p_product AND u.state IN ('AVAILABLE','ALLOCATED')
    AND (u.custody_phase IN ('FORWARD_TRANSIT','REVERSE_TRANSIT') OR (u.custody_phase='AT_LOCATION' AND u.custody_location_id<>m.location_id)))
  THEN RAISE EXCEPTION 'SERIAL_PACK_LOCATION_CUSTODY_RECONCILIATION_REQUIRED' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM public.location_stock_events e WHERE e.shop_id=p_shop AND e.product_id=p_product
   AND e.source_kind IN ('TRANSFER_DISPATCH','TRANSFER_ACCEPT','TRANSFER_QUARANTINE','TRANSFER_RETURN','ADJUST','RETURN','CUTOVER')
   AND e.delta_physical_base<>0
   AND NOT (e.source_kind IN ('TRANSFER_DISPATCH','TRANSFER_ACCEPT','TRANSFER_RETURN') AND abs(e.delta_physical_base)=(
    SELECT count(DISTINCT ev.unit_id) FROM public.electronics_serial_events ev JOIN public.electronics_serial_units u ON u.shop_id=ev.shop_id AND u.id=ev.unit_id
    WHERE ev.shop_id=e.shop_id AND ev.transfer_event_id=e.source_id AND u.product_id=e.product_id AND ev.actor_user_id=e.actor_user_id
      AND ev.event_type=CASE e.source_kind WHEN 'TRANSFER_DISPATCH' THEN 'TRANSFER_DISPATCHED' WHEN 'TRANSFER_ACCEPT' THEN 'TRANSFER_ACCEPTED' ELSE 'TRANSFER_RETURN_RECEIVED' END))
   AND NOT (e.source_kind='RETURN' AND EXISTS(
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
      WHERE e.source_kind='RETURN' AND e.delta_physical_base>0 AND q.shop_id=e.shop_id AND q.reversal_movement_id=e.source_id AND q.location_id=e.location_id AND s.product_id=e.product_id AND s.delta_pieces=e.delta_physical_base AND cardinality(q.serial_unit_ids)=s.delta_pieces AND r.actor_user_id=e.actor_user_id AND q.actor_user_id=e.actor_user_id AND s.actor_user_id=e.actor_user_id) AND NOT EXISTS(SELECT 1 FROM public.purchase_supplier_returns r JOIN public.stock_movements s ON s.shop_id=r.shop_id AND s.purchase_supplier_return_id=r.id AND s.kind='SUPPLIER_RETURN'
 WHERE e.source_kind='RETURN' AND e.delta_physical_base<0 AND r.shop_id=e.shop_id AND r.id=e.source_id AND r.product_id=e.product_id AND s.location_id=e.location_id AND s.delta_pieces=e.delta_physical_base AND r.recorded_by=e.actor_user_id AND s.actor_user_id=e.actor_user_id AND cardinality(r.serial_keys)=r.returned_base_units AND r.returned_base_units=-e.delta_physical_base
 AND r.returned_base_units=(SELECT count(DISTINCT ev.unit_id) FROM public.electronics_serial_events ev WHERE ev.shop_id=r.shop_id AND ev.supplier_return_id=r.id AND ev.event_type='SUPPLIER_RETURNED' AND ev.actor_user_id=r.recorded_by)))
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

CREATE OR REPLACE FUNCTION public.g16_post_canonical_supplier_return(
 p_shop uuid,p_return uuid,p_actor uuid,p_session_hash text,p_role text,p_epoch bigint
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public AS $g16supplierreturn$
DECLARE
 v_return record; v_source record; v_location record; v_product record; v_allocation record;
 v_epoch bigint; v_prior bigint; v_expected numeric; v_paid bigint; v_ap_prior bigint;
 v_total_physical bigint; v_total_reserved bigint; v_transit bigint; v_claimed bigint;
 v_qty bigint; v_serial boolean; v_unit record; v_pack record; v_members bigint;
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
   OR p_session_hash IS NULL OR length(p_session_hash)<16 OR p_role IS DISTINCT FROM 'OWNER'
 THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_PRINCIPAL_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session_hash,p_role,true);
 SELECT epoch INTO v_epoch FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' FOR SHARE;
 IF NOT FOUND OR v_epoch<>p_epoch THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_EPOCH_CHANGED' USING ERRCODE='42501'; END IF;
 -- Original immutable return and AP allocation must be created in THIS transaction.
 SELECT r.*,r.xmin::text AS row_xid,p.original_amount_minor,p.order_id,rl.received_base_units,rl.received_cost_minor,pl.sale_unit_code
 INTO v_return
 FROM public.purchase_supplier_returns r
 JOIN public.purchase_payables p ON p.shop_id=r.shop_id AND p.id=r.payable_id AND p.receipt_id=r.receipt_id
 JOIN public.purchase_receipt_lines rl ON rl.shop_id=r.shop_id AND rl.id=r.purchase_receipt_line_id AND rl.receipt_id=r.receipt_id AND rl.product_id=r.product_id
 JOIN public.purchase_order_lines pl ON pl.shop_id=rl.shop_id AND pl.id=rl.purchase_order_line_id
 WHERE r.shop_id=p_shop AND r.id=p_return;
 IF NOT FOUND OR v_return.row_xid<>pg_current_xact_id()::text OR v_return.recorded_by IS DISTINCT FROM p_actor
   OR v_return.sale_unit_code IS DISTINCT FROM 'PCS'
 THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_ORIGINAL_UNPROVEN' USING ERRCODE='23514'; END IF;
 PERFORM 1 FROM public.purchase_orders WHERE shop_id=p_shop AND id=v_return.order_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_ORDER_UNPROVEN' USING ERRCODE='23514'; END IF;
 v_qty:=v_return.returned_base_units;
 -- Exact original canonical GRN and local immutable source event, not a default location.
 SELECT m.location_id,l.branch_id,l.kind INTO v_source
 FROM public.stock_movements m
 JOIN public.location_stock_events e ON e.shop_id=m.shop_id AND e.product_id=m.product_id
   AND e.location_id=m.location_id AND e.source_kind='GRN' AND e.source_id=m.purchase_receipt_line_id
 JOIN public.inventory_locations l ON l.shop_id=m.shop_id AND l.id=m.location_id
 WHERE m.shop_id=p_shop AND m.purchase_receipt_line_id=v_return.purchase_receipt_line_id
 AND m.product_id=v_return.product_id AND m.kind='PURCHASE' AND m.delta_pieces=v_return.received_base_units
 AND e.delta_physical_base=v_return.received_base_units AND e.delta_reserved_base=0
 AND l.active AND l.kind IN('SALEABLE','WAREHOUSE')
 FOR SHARE OF l;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_GRN_SOURCE_UNPROVEN' USING ERRCODE='23514'; END IF;
 IF v_source.branch_id IS NOT NULL THEN PERFORM public.g16_lock_active_branch(p_shop,v_source.branch_id,p_actor,p_role); END IF;
 SELECT id,stock_on_hand,reserved_pieces,track_stock,unit_code INTO v_product
 FROM public.catalog_products WHERE shop_id=p_shop AND id=v_return.product_id FOR UPDATE;
 IF NOT FOUND OR NOT v_product.track_stock OR v_product.unit_code<>'PCS'
 OR v_product.stock_on_hand<>v_return.stock_before OR v_return.stock_after<>v_product.stock_on_hand-v_qty
 OR v_product.stock_on_hand-v_product.reserved_pieces<v_qty
 THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_BALANCE_MISMATCH' USING ERRCODE='23514'; END IF;
 v_serial:=EXISTS(SELECT 1 FROM public.electronics_product_profiles WHERE shop_id=p_shop AND product_id=v_product.id AND serial_tracking_enabled);
 IF (NOT v_serial AND EXISTS(SELECT 1 FROM public.electronics_serial_units WHERE shop_id=p_shop AND product_id=v_product.id))
 OR EXISTS(SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=p_shop AND product_id=v_product.id)
 OR EXISTS(SELECT 1 FROM public.product_pack_allocations WHERE shop_id=p_shop AND product_id=v_product.id)
 THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_SPECIAL_CUSTODY_REQUIRED' USING ERRCODE='23514'; END IF;
 IF v_serial THEN
  IF cardinality(v_return.physical_pack_ids)<>(SELECT count(DISTINCT x) FROM unnest(v_return.physical_pack_ids) x)
 OR (SELECT count(*) FROM public.electronics_serial_pack_containers WHERE shop_id=p_shop AND id=ANY(v_return.physical_pack_ids))<>cardinality(v_return.physical_pack_ids)
 THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_PACK_IDS_INVALID' USING ERRCODE='23514'; END IF;
 FOR v_pack IN SELECT * FROM public.electronics_serial_pack_containers WHERE shop_id=p_shop AND id=ANY(v_return.physical_pack_ids) ORDER BY id LOOP
  IF v_pack.product_id<>v_product.id OR v_pack.receipt_line_id<>v_return.purchase_receipt_line_id OR v_pack.location_id<>v_source.location_id OR v_pack.state<>'SEALED' OR v_pack.parent_carton_id IS NOT NULL
  THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_PACK_SOURCE_INVALID' USING ERRCODE='23514'; END IF;
  IF v_pack.kind='CARTON' AND (SELECT count(*) FROM public.electronics_serial_pack_containers WHERE shop_id=p_shop AND parent_carton_id=v_pack.id AND state='SEALED' AND kind='BOX')<>v_pack.capacity
  THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_CARTON_INCOMPLETE' USING ERRCODE='23514'; END IF;
  FOR v_unit IN SELECT id,capacity FROM public.electronics_serial_pack_containers WHERE shop_id=p_shop AND kind='BOX' AND (id=v_pack.id OR parent_carton_id=v_pack.id) LOOP
   SELECT count(*) INTO v_members FROM public.electronics_serial_pack_memberships m JOIN public.electronics_serial_units u ON u.shop_id=m.shop_id AND u.id=m.unit_id
   WHERE m.shop_id=p_shop AND m.box_id=v_unit.id AND m.location_id=v_source.location_id AND u.product_id=v_product.id AND u.receipt_line_id=v_return.purchase_receipt_line_id AND u.state='AVAILABLE' AND u.invoice_line_id IS NULL AND u.handover_line_id IS NULL AND u.custody_phase IN ('ORIGIN','AT_LOCATION') AND coalesce(u.custody_location_id,m.location_id)=v_source.location_id AND u.serial_key=ANY(v_return.serial_keys);
   IF v_members<>v_unit.capacity THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_PACK_INCOMPLETE' USING ERRCODE='23514'; END IF;
  END LOOP;
 END LOOP;
 IF cardinality(v_return.serial_keys)<>v_qty OR cardinality(v_return.serial_keys)>500
  OR cardinality(v_return.serial_keys)<>(SELECT count(DISTINCT x) FROM unnest(v_return.serial_keys) x)
  OR (SELECT count(*) FROM public.electronics_serial_units u
   JOIN public.electronics_serial_pack_memberships m ON m.shop_id=u.shop_id AND m.unit_id=u.id AND m.product_id=u.product_id AND m.receipt_line_id=u.receipt_line_id
   WHERE u.shop_id=p_shop AND u.product_id=v_product.id AND u.receipt_line_id=v_return.purchase_receipt_line_id
    AND u.state='AVAILABLE' AND u.invoice_line_id IS NULL AND u.handover_line_id IS NULL
    AND u.serial_key=ANY(v_return.serial_keys) AND (m.box_id IS NULL OR public.g16_supplier_pack_member(p_shop,p_return,u.id))
    AND u.custody_phase IN('ORIGIN','AT_LOCATION') AND COALESCE(u.custody_location_id,m.location_id)=v_source.location_id)<>v_qty
  THEN RAISE EXCEPTION 'G16_SERIAL_SUPPLIER_RETURN_EXACT_IDENTITIES_MISMATCH' USING ERRCODE='23514'; END IF;
  PERFORM public.g16_serial_assert_custody_conservation(p_shop,v_product.id);
 ELSIF cardinality(v_return.serial_keys)<>0 OR cardinality(v_return.physical_pack_ids)<>0 THEN
  RAISE EXCEPTION 'G16_SERIAL_SUPPLIER_RETURN_UNTRACKED_IDENTITIES' USING ERRCODE='23514';
 END IF;
 IF EXISTS(SELECT 1 FROM public.stock_movements WHERE shop_id=p_shop AND purchase_supplier_return_id=p_return)
 THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_ALREADY_POSTED' USING ERRCODE='23505'; END IF;
 SELECT COALESCE(SUM(returned_base_units),0) INTO v_prior FROM public.purchase_supplier_returns
 WHERE shop_id=p_shop AND purchase_receipt_line_id=v_return.purchase_receipt_line_id AND id<>p_return;
 IF EXISTS(SELECT 1 FROM public.purchase_supplier_returns prior
  LEFT JOIN public.stock_movements m ON m.shop_id=prior.shop_id AND m.purchase_supplier_return_id=prior.id
    AND m.kind='SUPPLIER_RETURN' AND m.product_id=prior.product_id AND m.delta_pieces=-prior.returned_base_units
  WHERE prior.shop_id=p_shop AND prior.purchase_receipt_line_id=v_return.purchase_receipt_line_id AND prior.id<>p_return AND m.id IS NULL)
 THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_PRIOR_SOURCE_UNPROVEN' USING ERRCODE='23514'; END IF;
 IF v_prior+v_qty>v_return.received_base_units THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_OVER_RECEIPT' USING ERRCODE='23514'; END IF;
 v_expected:=floor((2::numeric*v_return.received_cost_minor*(v_prior+v_qty)+v_return.received_base_units)/(2::numeric*v_return.received_base_units))
 -floor((2::numeric*v_return.received_cost_minor*v_prior+v_return.received_base_units)/(2::numeric*v_return.received_base_units));
 SELECT a.*,a.xmin::text AS row_xid INTO v_allocation FROM public.purchase_supplier_return_allocations a
 WHERE shop_id=p_shop AND return_id=p_return AND payable_id=v_return.payable_id;
 IF NOT FOUND OR v_allocation.row_xid<>pg_current_xact_id()::text OR v_allocation.created_by<>p_actor
 OR v_return.credit_minor<>v_expected OR v_allocation.ap_offset_minor+v_allocation.receivable_minor<>v_expected
 THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_ALLOCATION_MISMATCH' USING ERRCODE='23514'; END IF;
 SELECT COALESCE(SUM(amount_minor),0) INTO v_paid FROM public.purchase_supplier_payments WHERE shop_id=p_shop AND payable_id=v_return.payable_id;
 SELECT COALESCE(SUM(ap_offset_minor),0) INTO v_ap_prior FROM public.purchase_supplier_return_allocations
 WHERE shop_id=p_shop AND payable_id=v_return.payable_id AND return_id<>p_return;
 IF v_paid+v_ap_prior>v_return.original_amount_minor
 OR v_allocation.ap_offset_minor<>least(v_expected,v_return.original_amount_minor-v_paid-v_ap_prior)
 OR (v_allocation.receivable_minor>0 AND NOT EXISTS(
 SELECT 1 FROM public.purchase_supplier_refund_receivables c WHERE c.shop_id=p_shop AND c.return_allocation_id=v_allocation.id
 AND c.payable_id=v_return.payable_id AND c.amount_minor=v_allocation.receivable_minor AND c.created_by=p_actor
 AND c.xmin::text=pg_current_xact_id()::text))
 OR (v_allocation.receivable_minor=0 AND EXISTS(SELECT 1 FROM public.purchase_supplier_refund_receivables c
 WHERE c.shop_id=p_shop AND c.return_allocation_id=v_allocation.id))
 THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_AP_EVIDENCE_MISMATCH' USING ERRCODE='23514'; END IF;
 SELECT COALESCE(SUM(physical_base),0),COALESCE(SUM(reserved_base),0) INTO v_total_physical,v_total_reserved
 FROM public.location_stock WHERE shop_id=p_shop AND product_id=v_product.id;
 SELECT COALESCE(SUM(dispatched_base-accepted_base-quarantined_base-lost_base-return_received_base),0) INTO v_transit
 FROM public.branch_transfer_lines WHERE shop_id=p_shop AND product_id=v_product.id;
 SELECT COALESCE(SUM(reserved_base),0) INTO v_claimed FROM public.line_location_reservations WHERE shop_id=p_shop AND product_id=v_product.id;
 IF v_transit<0 OR v_total_physical+v_transit<>v_product.stock_on_hand OR
 v_total_reserved<>v_product.reserved_pieces OR v_claimed<>v_product.reserved_pieces
 THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_CONSERVATION_MISMATCH' USING ERRCODE='23514'; END IF;
 SELECT physical_base,reserved_base,revision INTO v_location FROM public.location_stock
 WHERE shop_id=p_shop AND location_id=v_source.location_id AND product_id=v_product.id FOR UPDATE;
 IF NOT FOUND OR v_location.physical_base-v_location.reserved_base<v_qty
 THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_ORIGINAL_LOCATION_INSUFFICIENT' USING ERRCODE='23514'; END IF;
 UPDATE public.location_stock SET physical_base=physical_base-v_qty,revision=revision+1
 WHERE shop_id=p_shop AND location_id=v_source.location_id AND product_id=v_product.id AND revision=v_location.revision;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_LOCATION_RACE' USING ERRCODE='23514'; END IF;

 UPDATE public.catalog_products SET stock_on_hand=stock_on_hand-v_qty,updated_at=now()
 WHERE shop_id=p_shop AND id=v_product.id AND stock_on_hand=v_product.stock_on_hand;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_GLOBAL_RACE' USING ERRCODE='23514'; END IF;
 INSERT INTO public.stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason,purchase_supplier_return_id,location_id)
 VALUES(p_shop,v_product.id,p_actor,'SUPPLIER_RETURN',-v_qty,v_return.stock_before,v_return.stock_after,
 'G16 original supplier return from verified GRN location',p_return,v_source.location_id);
 INSERT INTO public.location_stock_events(shop_id,location_id,product_id,source_kind,source_id,
 before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id)
 VALUES(p_shop,v_source.location_id,v_product.id,'RETURN',p_return,v_location.physical_base,-v_qty,
 v_location.physical_base-v_qty,v_location.reserved_base,0,v_location.reserved_base,p_actor);
 IF v_serial THEN
  FOR v_unit IN SELECT id FROM public.electronics_serial_units WHERE shop_id=p_shop AND product_id=v_product.id
   AND receipt_line_id=v_return.purchase_receipt_line_id AND serial_key=ANY(v_return.serial_keys)
   ORDER BY id FOR UPDATE LOOP
   UPDATE public.electronics_serial_units SET state='SUPPLIER_RETURNED' WHERE shop_id=p_shop AND id=v_unit.id AND state='AVAILABLE';
   IF NOT FOUND THEN RAISE EXCEPTION 'G16_SERIAL_SUPPLIER_RETURN_RACE' USING ERRCODE='23514'; END IF;
   INSERT INTO public.electronics_serial_events(shop_id,unit_id,event_type,actor_user_id,note,supplier_return_id)
    VALUES(p_shop,v_unit.id,'SUPPLIER_RETURNED',p_actor,'Original GRN exact supplier return',p_return);
  END LOOP;
  PERFORM public.g16_serial_assert_custody_conservation(p_shop,v_product.id);
 END IF;
 RETURN v_source.location_id;
END $g16supplierreturn$;
