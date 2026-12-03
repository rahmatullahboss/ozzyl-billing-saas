-- QA-only. Recover a single proven historical inspected release omitted from pack metadata.
-- No stock, serial state, original evidence, money or financial history is changed.
ALTER TABLE public.electronics_serial_pack_events
 DROP CONSTRAINT electronics_serial_pack_events_kind_check,
 ADD CONSTRAINT electronics_serial_pack_events_kind_check CHECK(kind IN('GRN','OPEN_CARTON','OPEN_BOX','REPACK_BOX','REPACK_CARTON','TRANSFER_ACCEPT','TRANSFER_RETURN','TRANSFER_QUARANTINE','QUARANTINE_OPEN','QUARANTINE_RELEASE','HISTORICAL_RELEASE_RECONCILED')),
 DROP CONSTRAINT serial_pack_inspection_event_kind,
 ADD CONSTRAINT serial_pack_inspection_event_kind CHECK((inspection_event_id IS NOT NULL)=(kind IN('QUARANTINE_RELEASE','HISTORICAL_RELEASE_RECONCILED')));

-- Prior metadata must describe the exact open member at the actual quarantine
-- source. The latest immutable unit event and original +/-1 location entries,
-- original transfer receipt and immutable GRN all have to agree.
CREATE FUNCTION public.g16_historical_pack_release_proven(p_shop uuid,p_unit uuid,p_product uuid,p_prior uuid,p_release uuid,p_src uuid,p_dst uuid)
 RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,public AS $proof$
 SELECT EXISTS(
  SELECT 1 FROM public.electronics_serial_units u
  JOIN public.electronics_serial_pack_memberships m ON m.shop_id=u.shop_id AND m.unit_id=u.id AND m.product_id=u.product_id AND m.receipt_line_id=u.receipt_line_id
  JOIN public.electronics_serial_pack_events prior ON prior.shop_id=m.shop_id AND prior.id=m.last_event_id AND prior.product_id=m.product_id AND prior.receipt_line_id=m.receipt_line_id
  JOIN public.electronics_serial_pack_events grn ON grn.shop_id=m.shop_id AND grn.product_id=m.product_id AND grn.receipt_line_id=m.receipt_line_id AND grn.kind='GRN' AND u.id=ANY(grn.affected_unit_ids)
  JOIN public.electronics_serial_events e ON e.shop_id=u.shop_id AND e.id=u.custody_inspection_id AND e.unit_id=u.id
  JOIN public.electronics_serial_events qe ON qe.shop_id=u.shop_id AND qe.unit_id=u.id AND qe.transfer_event_id=e.inspection_transfer_id AND qe.event_type='TRANSFER_QUARANTINED'
  JOIN public.branch_transfer_events be ON be.shop_id=qe.shop_id AND be.id=qe.transfer_event_id AND be.actor_user_id=qe.actor_user_id AND be.action='RECEIVE'
  JOIN public.location_stock_events ql ON ql.shop_id=be.shop_id AND ql.source_id=be.id AND ql.source_kind='TRANSFER_QUARANTINE' AND ql.location_id=p_src AND ql.product_id=p_product AND ql.actor_user_id=be.actor_user_id AND ql.delta_physical_base>0 AND ql.delta_reserved_base=0
  JOIN public.location_stock_events f ON f.shop_id=e.shop_id AND f.source_id=e.id AND f.source_kind='QUARANTINE_RELEASE' AND f.location_id=p_src AND f.product_id=p_product AND f.actor_user_id=e.actor_user_id AND f.delta_physical_base=-1 AND f.delta_reserved_base=0
  JOIN public.location_stock_events t ON t.shop_id=e.shop_id AND t.source_id=e.id AND t.source_kind='QUARANTINE_RELEASE' AND t.location_id=p_dst AND t.product_id=p_product AND t.actor_user_id=e.actor_user_id AND t.delta_physical_base=1 AND t.delta_reserved_base=0
  WHERE u.shop_id=p_shop AND u.id=p_unit AND u.product_id=p_product AND u.state='AVAILABLE' AND u.custody_phase='AT_LOCATION'
  AND u.custody_location_id=p_dst AND u.custody_event_id=e.inspection_transfer_id AND u.invoice_line_id IS NULL AND u.handover_line_id IS NULL
  AND m.box_id IS NULL AND m.location_id=p_src AND m.last_event_id=p_prior AND p_src<>p_dst
  AND coalesce(m.origin_location_id,m.location_id)=(grn.after_state->>'locationId')::uuid
  AND prior.kind IN('QUARANTINE_OPEN','TRANSFER_QUARANTINE') AND u.id=ANY(prior.affected_unit_ids)
  AND (prior.after_state->>'locationId')::uuid=p_src
  AND coalesce(prior.transfer_event_id,(prior.after_state->>'originalTransferId')::uuid)=e.inspection_transfer_id
  AND prior.recorded_at<=e.recorded_at AND qe.recorded_at<=e.recorded_at
  AND e.id=p_release AND e.event_type='QUARANTINE_RELEASED' AND e.inspection_source_id=p_src AND e.inspection_destination_id=p_dst
  AND NOT EXISTS(SELECT 1 FROM public.electronics_serial_events later WHERE later.shop_id=u.shop_id AND later.unit_id=u.id AND later.id<>e.id AND later.recorded_at>=e.recorded_at)
  AND NOT EXISTS(SELECT 1 FROM public.electronics_serial_pack_events later WHERE later.shop_id=m.shop_id AND later.id<>prior.id AND later.product_id=m.product_id AND u.id=ANY(later.affected_unit_ids) AND later.recorded_at>=prior.recorded_at)
  AND NOT EXISTS(SELECT 1 FROM public.electronics_serial_pack_events used WHERE used.shop_id=u.shop_id AND used.inspection_event_id=e.id)
 )
 $proof$;
ALTER FUNCTION public.g16_historical_pack_release_proven(uuid,uuid,uuid,uuid,uuid,uuid,uuid) OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.g16_historical_pack_release_proven(uuid,uuid,uuid,uuid,uuid,uuid,uuid) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor,ozzyl_g16_expiry_executor;

CREATE FUNCTION public.g16_historical_pack_event_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $guard$
BEGIN
 IF NEW.kind='HISTORICAL_RELEASE_RECONCILED' AND (
   current_user<>'ozzyl_g16_bill_poster' OR session_user<>'ozzyl_app'
   OR NEW.shop_id IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
   OR cardinality(NEW.affected_unit_ids)<>1 OR cardinality(NEW.affected_container_ids)<>0
   OR NOT public.g16_historical_pack_release_proven(NEW.shop_id,NEW.affected_unit_ids[1],NEW.product_id,
      (NEW.before_state->>'priorEventId')::uuid,NEW.inspection_event_id,(NEW.before_state->>'locationId')::uuid,(NEW.after_state->>'locationId')::uuid))
 THEN RAISE EXCEPTION 'G16_HISTORICAL_PACK_EVENT_DENIED' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $guard$;
REVOKE ALL ON FUNCTION public.g16_historical_pack_event_guard() FROM PUBLIC,ozzyl_app,ozzyl_g16_executor,ozzyl_g16_expiry_executor;
CREATE TRIGGER g16_historical_pack_event_guard BEFORE INSERT ON public.electronics_serial_pack_events FOR EACH ROW EXECUTE FUNCTION public.g16_historical_pack_event_guard();

CREATE FUNCTION public.g16_reconcile_historical_pack_release(p_shop uuid,p_unit uuid,p_product uuid,p_src uuid,p_dst uuid,p_prior uuid,p_release uuid,p_actor uuid,p_session text,p_epoch bigint,p_key text,p_note text,p_serial text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $reconcile$
DECLARE m record; r record; l record; u record; eid uuid:=gen_random_uuid(); digest text;
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 OR p_key IS NULL OR p_key !~ '^[a-zA-Z0-9_-]{16,100}$' OR length(btrim(coalesce(p_note,''))) NOT BETWEEN 12 AND 400
 THEN RAISE EXCEPTION 'G16_HISTORICAL_PACK_PRINCIPAL_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,'OWNER',true);
 PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' AND epoch=p_epoch FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_HISTORICAL_PACK_EPOCH_CHANGED' USING ERRCODE='42501'; END IF;
 FOR l IN SELECT * FROM public.inventory_locations WHERE shop_id=p_shop AND id IN(p_src,p_dst) ORDER BY id FOR SHARE LOOP
  IF NOT l.active OR (l.id=p_src AND l.kind<>'QUARANTINE') OR (l.id=p_dst AND l.kind NOT IN('SALEABLE','WAREHOUSE'))
  THEN RAISE EXCEPTION 'G16_HISTORICAL_PACK_LOCATION_DENIED' USING ERRCODE='23514'; END IF;
  IF l.branch_id IS NOT NULL THEN PERFORM public.g16_lock_active_branch(p_shop,l.branch_id,p_actor,'OWNER'); END IF;
 END LOOP;
 IF p_src=p_dst OR (SELECT count(*) FROM public.inventory_locations WHERE shop_id=p_shop AND id IN(p_src,p_dst))<>2
 OR (SELECT branch_id FROM public.inventory_locations WHERE shop_id=p_shop AND id=p_src) IS DISTINCT FROM (SELECT branch_id FROM public.inventory_locations WHERE shop_id=p_shop AND id=p_dst)
 THEN RAISE EXCEPTION 'G16_HISTORICAL_PACK_LOCATION_DENIED' USING ERRCODE='23514'; END IF;
 PERFORM 1 FROM public.catalog_products WHERE shop_id=p_shop AND id=p_product AND track_stock AND unit_code='PCS' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_HISTORICAL_PACK_PRODUCT_DENIED' USING ERRCODE='23514'; END IF;
 SELECT id,serial_key INTO u FROM public.electronics_serial_units WHERE shop_id=p_shop AND id=p_unit AND product_id=p_product FOR UPDATE;
 IF NOT FOUND OR u.serial_key IS DISTINCT FROM upper(btrim(p_serial)) THEN RAISE EXCEPTION 'G16_HISTORICAL_PACK_SERIAL_MISMATCH' USING ERRCODE='23514'; END IF;
 digest:=encode(sha256(convert_to(jsonb_build_array(p_shop,p_unit,p_product,p_src,p_dst,p_prior,p_release,p_actor,btrim(p_note),upper(btrim(p_serial)))::text,'UTF8')),'hex');
 SELECT * INTO r FROM public.electronics_serial_pack_events WHERE shop_id=p_shop AND idempotency_key=p_key;
 IF FOUND THEN
  IF r.kind<>'HISTORICAL_RELEASE_RECONCILED' OR r.request_hash<>digest OR r.inspection_event_id<>p_release OR r.actor_user_id<>p_actor
  THEN RAISE EXCEPTION 'G16_HISTORICAL_PACK_IDEMPOTENCY_MISMATCH' USING ERRCODE='23514'; END IF;
  RETURN jsonb_build_object('eventId',r.id,'unitId',p_unit,'locationId',p_dst,'stockChanged',false,'moneyPosted',false,'replayed',true);
 END IF;
 SELECT * INTO m FROM public.electronics_serial_pack_memberships WHERE shop_id=p_shop AND unit_id=p_unit AND product_id=p_product FOR UPDATE;
 IF NOT FOUND OR NOT public.g16_historical_pack_release_proven(p_shop,p_unit,p_product,p_prior,p_release,p_src,p_dst)
 THEN RAISE EXCEPTION 'G16_HISTORICAL_PACK_EVIDENCE_REQUIRED' USING ERRCODE='23514'; END IF;
 PERFORM public.g16_serial_assert_custody_conservation(p_shop,p_product);
 INSERT INTO public.electronics_serial_pack_events(shop_id,id,product_id,actor_user_id,kind,idempotency_key,request_hash,receipt_line_id,before_state,after_state,affected_container_ids,affected_unit_ids,inspection_event_id)
 VALUES(p_shop,eid,p_product,p_actor,'HISTORICAL_RELEASE_RECONCILED',p_key,digest,m.receipt_line_id,
  jsonb_build_object('locationId',p_src,'priorEventId',p_prior,'unitId',p_unit),
  jsonb_build_object('locationId',p_dst,'unitId',p_unit,'originalInspectionEventId',p_release,'ownerWitness',btrim(p_note)), '{}',ARRAY[p_unit],p_release);
 UPDATE public.electronics_serial_pack_memberships SET origin_location_id=coalesce(origin_location_id,location_id),location_id=p_dst,last_event_id=eid
 WHERE shop_id=p_shop AND unit_id=p_unit AND last_event_id=p_prior AND location_id=p_src AND box_id IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_HISTORICAL_PACK_MEMBERSHIP_RACE' USING ERRCODE='23514'; END IF;
 PERFORM public.g16_serial_assert_custody_conservation(p_shop,p_product);
 RETURN jsonb_build_object('eventId',eid,'unitId',p_unit,'locationId',p_dst,'stockChanged',false,'moneyPosted',false,'replayed',false);
END $reconcile$;
ALTER FUNCTION public.g16_reconcile_historical_pack_release(uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,bigint,text,text,text) OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.g16_reconcile_historical_pack_release(uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,bigint,text,text,text) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor,ozzyl_g16_expiry_executor;
GRANT EXECUTE ON FUNCTION public.g16_reconcile_historical_pack_release(uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,bigint,text,text,text) TO ozzyl_app;

-- Preserve the latest live movement guard; allow only the exact historical correction receipt inserted in this transaction.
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
