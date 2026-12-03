-- QA-only physical opening of original customer-returned nonstock packs.
-- No inventory asset or money is restored by opening damaged packaging.
ALTER TABLE public.electronics_serial_pack_events
 DROP CONSTRAINT electronics_serial_pack_events_kind_check,
 ADD CONSTRAINT electronics_serial_pack_events_kind_check CHECK(kind IN('GRN','OPEN_CARTON','OPEN_BOX','REPACK_BOX','REPACK_CARTON','TRANSFER_ACCEPT','TRANSFER_RETURN','TRANSFER_QUARANTINE','QUARANTINE_OPEN','QUARANTINE_RELEASE','HISTORICAL_RELEASE_RECONCILED','TRANSFER_LOSS','TRANSFER_SHORTAGE_OPEN','NONSTOCK_OPEN'));

-- Proof on the original returned group: exact original serial identity + actual
-- physical HOLD in the specified quarantine. Never treat the old sale location as physical evidence.
CREATE FUNCTION public.g16_nonstock_pack_open_proof(p_shop uuid,p_root uuid,p_location uuid,p_members jsonb)
 RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path=pg_catalog,public AS $proof$
DECLARE root record; g record; units uuid[]; containers uuid[]; supplied uuid[]; member_proof jsonb; count_ok bigint;
BEGIN
 IF current_user<>'ozzyl_g16_bill_poster' OR session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 THEN RAISE EXCEPTION 'G16_NONSTOCK_PACK_PRINCIPAL_DENIED' USING ERRCODE='42501'; END IF;
 SELECT * INTO root FROM public.electronics_serial_pack_containers WHERE shop_id=p_shop AND id=p_root AND parent_carton_id IS NULL AND state='SEALED';
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_NONSTOCK_PACK_ROOT_INVALID' USING ERRCODE='23514'; END IF;
 units:=public.g16_sealed_transfer_group_units(p_shop,root.product_id,p_root);
 SELECT array_agg(c.id ORDER BY c.id) INTO containers FROM public.electronics_serial_pack_containers c WHERE c.shop_id=p_shop AND (c.id=p_root OR c.parent_carton_id=p_root);
 SELECT pgp.* INTO g FROM public.electronics_serial_pack_invoice_groups pgp
 WHERE pgp.shop_id=p_shop AND pgp.container_id=p_root AND pgp.product_id=root.product_id AND pgp.unit_ids @> units AND pgp.unit_ids <@ units
 AND pgp.location_id=root.location_id AND pgp.selling_factor=cardinality(units)
 AND NOT EXISTS(SELECT 1 FROM public.electronics_serial_units u WHERE u.shop_id=p_shop AND u.id=ANY(units) AND (u.state<>'RETURN_NONSTOCK' OR u.invoice_line_id IS DISTINCT FROM pgp.invoice_line_id));
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_NONSTOCK_PACK_ORIGINAL_GROUP_REQUIRED' USING ERRCODE='23514'; END IF;
 IF jsonb_typeof(p_members) IS DISTINCT FROM 'array' OR jsonb_array_length(p_members)<>cardinality(units) THEN RAISE EXCEPTION 'G16_NONSTOCK_PACK_EXACT_MEMBERS_REQUIRED' USING ERRCODE='23514'; END IF;
 SELECT array_agg((m->>'unitId')::uuid ORDER BY (m->>'unitId')::uuid) INTO supplied FROM jsonb_array_elements(p_members) m;
 IF supplied IS DISTINCT FROM units THEN RAISE EXCEPTION 'G16_NONSTOCK_PACK_EXACT_MEMBERS_REQUIRED' USING ERRCODE='23514'; END IF;
 SELECT count(*),jsonb_agg(jsonb_build_object('unitId',u.id,'serialNumber',u.serial_key,'originalReturnEventId',e.id,'holdEventId',h.id) ORDER BY u.id)
 INTO count_ok,member_proof
 FROM jsonb_array_elements(p_members) m JOIN public.electronics_serial_units u ON u.shop_id=p_shop AND u.id=(m->>'unitId')::uuid
 JOIN public.electronics_serial_events e ON e.shop_id=u.shop_id AND e.id=(m->>'originalReturnEventId')::uuid AND e.unit_id=u.id AND e.invoice_line_id=g.invoice_line_id AND e.event_type='RETURNED'
 JOIN public.electronics_serial_events h ON h.shop_id=e.shop_id AND h.unit_id=e.unit_id AND h.nonstock_origin_event_id=e.id AND h.event_type='NONSTOCK_HELD' AND h.nonstock_location_id=p_location
 WHERE u.product_id=root.product_id AND u.state='RETURN_NONSTOCK' AND u.invoice_line_id=g.invoice_line_id AND u.serial_key=upper(btrim(m->>'serialNumber'))
 AND NOT EXISTS(SELECT 1 FROM public.electronics_serial_events d WHERE d.shop_id=e.shop_id AND d.unit_id=e.unit_id AND d.nonstock_origin_event_id=e.id AND d.event_type='NONSTOCK_DISPOSED')
 AND ((e.order_partial_return_id IS NOT NULL AND EXISTS(SELECT 1 FROM public.electronics_serial_partial_return_units q JOIN public.invoice_order_partial_return_lines l ON l.shop_id=q.shop_id AND l.partial_return_id=q.partial_return_id AND l.invoice_line_id=q.invoice_line_id
  WHERE q.shop_id=e.shop_id AND q.partial_return_id=e.order_partial_return_id AND q.unit_id=e.unit_id AND q.invoice_line_id=e.invoice_line_id AND q.container_id=p_root AND q.action='RECEIVED' AND q.actor_user_id=e.actor_user_id AND (NOT l.restockable OR e.unit_id=ANY(l.damaged_unit_ids))))
 OR (e.order_partial_return_id IS NULL AND e.handover_line_id IS NULL AND public.g16_immediate_damaged_refund_member(p_shop,g.invoice_line_id,u.id,false)));
 IF count_ok<>cardinality(units) THEN RAISE EXCEPTION 'G16_NONSTOCK_PACK_WITNESS_MISMATCH' USING ERRCODE='23514'; END IF;
 RETURN jsonb_build_object('rootId',p_root,'productId',root.product_id,'receiptLineId',root.receipt_line_id,'invoiceLineId',g.invoice_line_id,'originalLocationId',root.location_id,'quarantineLocationId',p_location,'unitIds',units,'containerIds',containers,'members',member_proof);
END $proof$;
ALTER FUNCTION public.g16_nonstock_pack_open_proof(uuid,uuid,uuid,jsonb) OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.g16_nonstock_pack_open_proof(uuid,uuid,uuid,jsonb) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor,ozzyl_g16_expiry_executor;

CREATE FUNCTION public.g16_nonstock_pack_open_event_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $guard$
BEGIN
 IF NEW.kind='NONSTOCK_OPEN' THEN
   IF current_user<>'ozzyl_g16_bill_poster' OR session_user<>'ozzyl_app'
    OR NEW.before_state IS DISTINCT FROM public.g16_nonstock_pack_open_proof(NEW.shop_id,(NEW.before_state->>'rootId')::uuid,(NEW.before_state->>'quarantineLocationId')::uuid,NEW.before_state->'members')
    OR NEW.after_state- 'inspectionEvidence' IS DISTINCT FROM NEW.before_state||jsonb_build_object('state','OPEN')
    OR length(btrim(coalesce(NEW.after_state->>'inspectionEvidence',''))) NOT BETWEEN 12 AND 400
    OR to_jsonb(NEW.affected_container_ids) IS DISTINCT FROM NEW.before_state->'containerIds'
    OR to_jsonb(NEW.affected_unit_ids) IS DISTINCT FROM NEW.before_state->'unitIds'
    OR NEW.product_id IS DISTINCT FROM (NEW.before_state->>'productId')::uuid
    OR NEW.receipt_line_id IS DISTINCT FROM (NEW.before_state->>'receiptLineId')::uuid
   THEN RAISE EXCEPTION 'G16_NONSTOCK_PACK_OPEN_EVENT_DENIED' USING ERRCODE='42501'; END IF;
 END IF;
 RETURN NEW;
END $guard$;
REVOKE ALL ON FUNCTION public.g16_nonstock_pack_open_event_guard() FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
CREATE TRIGGER g16_nonstock_pack_open_event_guard BEFORE INSERT ON public.electronics_serial_pack_events FOR EACH ROW EXECUTE FUNCTION public.g16_nonstock_pack_open_event_guard();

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
  IF ev.kind='NONSTOCK_OPEN' THEN
    IF TG_OP<>'UPDATE' OR current_user<>'ozzyl_g16_bill_poster' OR session_user<>'ozzyl_app'
      OR ev.event_xid<>pg_current_xact_id()::text OR ev.receipt_line_id IS DISTINCT FROM NEW.receipt_line_id
      OR OLD.location_id IS DISTINCT FROM (ev.before_state->>'originalLocationId')::uuid
    THEN RAISE EXCEPTION 'G16_NONSTOCK_PACK_METADATA_DENIED' USING ERRCODE='42501'; END IF;
    IF TG_TABLE_NAME='electronics_serial_pack_containers' THEN
      IF NOT NEW.id=ANY(ev.affected_container_ids) OR OLD.state<>'SEALED' OR NEW.state<>'OPEN' OR NEW.parent_carton_id IS NOT NULL
        OR NEW.location_id IS DISTINCT FROM (ev.after_state->>'quarantineLocationId')::uuid
        OR NEW.origin_location_id IS DISTINCT FROM coalesce(OLD.origin_location_id,OLD.location_id)
        OR (NEW.id,NEW.kind,NEW.capacity) IS DISTINCT FROM (OLD.id,OLD.kind,OLD.capacity)
      THEN RAISE EXCEPTION 'G16_NONSTOCK_PACK_CONTAINER_DENIED' USING ERRCODE='23514'; END IF;
    ELSE
      IF NOT NEW.unit_id=ANY(ev.affected_unit_ids) OR OLD.box_id IS NULL OR NEW.box_id IS NOT NULL
        OR NEW.unit_id IS DISTINCT FROM OLD.unit_id OR (NEW.location_id,NEW.origin_location_id) IS DISTINCT FROM (OLD.location_id,OLD.origin_location_id)
      THEN RAISE EXCEPTION 'G16_NONSTOCK_PACK_MEMBER_DENIED' USING ERRCODE='23514'; END IF;
    END IF;
    RETURN NEW;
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

CREATE FUNCTION public.g16_open_nonstock_pack(p_shop uuid,p_root uuid,p_location uuid,p_actor uuid,p_session text,p_epoch bigint,p_key text,p_note text,p_members jsonb)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $open$
DECLARE product uuid; proof jsonb; units uuid[]; containers uuid[]; event_id uuid:=gen_random_uuid(); loc record; prior record; digest text;
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
  OR length(btrim(coalesce(p_note,''))) NOT BETWEEN 12 AND 400 OR length(coalesce(p_key,'')) NOT BETWEEN 16 AND 100
 THEN RAISE EXCEPTION 'G16_NONSTOCK_PACK_PRINCIPAL_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,'OWNER',true);
 PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' AND epoch=p_epoch FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_NONSTOCK_PACK_EPOCH_CHANGED' USING ERRCODE='42501'; END IF;
 SELECT branch_id INTO loc FROM public.inventory_locations WHERE shop_id=p_shop AND id=p_location AND kind='QUARANTINE' AND active FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_NONSTOCK_PACK_LOCATION_INVALID' USING ERRCODE='23514'; END IF;
 IF loc.branch_id IS NOT NULL THEN PERFORM public.g16_lock_active_branch(p_shop,loc.branch_id,p_actor,'OWNER'); END IF;
 SELECT product_id INTO product FROM public.electronics_serial_pack_containers WHERE shop_id=p_shop AND id=p_root;
 PERFORM 1 FROM public.catalog_products WHERE shop_id=p_shop AND id=product AND active AND track_stock AND unit_code='PCS' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_NONSTOCK_PACK_PRODUCT_INVALID' USING ERRCODE='23514'; END IF;
 digest:=encode(sha256(convert_to(jsonb_build_array(p_shop,p_root,p_location,p_actor,btrim(p_note),p_members)::text,'UTF8')),'hex');
 SELECT * INTO prior FROM public.electronics_serial_pack_events WHERE shop_id=p_shop AND idempotency_key=p_key;
 IF FOUND THEN
  IF prior.kind<>'NONSTOCK_OPEN' OR prior.request_hash<>digest THEN RAISE EXCEPTION 'G16_NONSTOCK_PACK_IDEMPOTENCY_MISMATCH' USING ERRCODE='23514'; END IF;
  RETURN jsonb_build_object('eventId',prior.id,'rootId',p_root,'locationId',p_location,'unitIds',prior.affected_unit_ids,'stockChanged',false,'moneyPosted',false,'replayed',true);
 END IF;
 PERFORM 1 FROM public.electronics_serial_pack_containers WHERE shop_id=p_shop AND (id=p_root OR parent_carton_id=p_root) ORDER BY id FOR UPDATE;
 proof:=public.g16_nonstock_pack_open_proof(p_shop,p_root,p_location,p_members);
 SELECT array_agg(x::uuid ORDER BY x::uuid) INTO units FROM jsonb_array_elements_text(proof->'unitIds') x;
 SELECT array_agg(x::uuid ORDER BY x::uuid) INTO containers FROM jsonb_array_elements_text(proof->'containerIds') x;
 PERFORM 1 FROM public.electronics_serial_units WHERE shop_id=p_shop AND id=ANY(units) ORDER BY id FOR UPDATE;
 PERFORM public.g16_serial_assert_custody_conservation(p_shop,product);
 INSERT INTO public.electronics_serial_pack_events(shop_id,id,product_id,actor_user_id,kind,idempotency_key,request_hash,receipt_line_id,before_state,after_state,affected_container_ids,affected_unit_ids)
 VALUES(p_shop,event_id,product,p_actor,'NONSTOCK_OPEN',p_key,digest,(proof->>'receiptLineId')::uuid,proof,proof||jsonb_build_object('state','OPEN','inspectionEvidence',btrim(p_note)),containers,units);
 -- Containers are physically present in quarantine; nonstock member location
 -- provenance remains original until a real asset recovery event is posted.
 UPDATE public.electronics_serial_pack_containers SET state='OPEN',parent_carton_id=NULL,origin_location_id=coalesce(origin_location_id,location_id),location_id=p_location,last_event_id=event_id WHERE shop_id=p_shop AND id=ANY(containers);
 UPDATE public.electronics_serial_pack_memberships SET box_id=NULL,last_event_id=event_id WHERE shop_id=p_shop AND unit_id=ANY(units);
 PERFORM public.g16_serial_assert_custody_conservation(p_shop,product);
 RETURN jsonb_build_object('eventId',event_id,'rootId',p_root,'locationId',p_location,'unitIds',units,'stockChanged',false,'moneyPosted',false,'replayed',false);
END $open$;
ALTER FUNCTION public.g16_open_nonstock_pack(uuid,uuid,uuid,uuid,text,bigint,text,text,jsonb) OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.g16_open_nonstock_pack(uuid,uuid,uuid,uuid,text,bigint,text,text,jsonb) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor,ozzyl_g16_expiry_executor;
GRANT EXECUTE ON FUNCTION public.g16_open_nonstock_pack(uuid,uuid,uuid,uuid,text,bigint,text,text,jsonb) TO ozzyl_app;
