-- QA only. Preserve original writer signatures, ACL, owner, verifier and search_path.
-- Original RETURN_RECEIVE is source-only physical receipt; destination grant
-- is no longer necessary once the original return-to-origin disposition exists.
-- DISPATCH/RECEIVE still require both sides. All exact custody lanes, quantities,
-- tenant/actor/epoch/original event checks and deferred stock proof unchanged.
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
  AND (e.action<>'RETURN_RECEIVE' OR id=e.source_location_id)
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

CREATE OR REPLACE FUNCTION public.g16_pharmacy_apply_exact_transfer(p_shop uuid,p_event uuid,p_actor uuid,p_session text,p_role text)
 RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $apply$
 DECLARE e record; p record; loc record; v record; bid uuid; total bigint; count_batches bigint:=0;
 BEGIN
 IF NOT pg_has_role(session_user,'ozzyl_g16_executor','USAGE') OR session_user='ozzyl_app'
 OR p_shop IS DISTINCT FROM NULLIF(current_setting('app.shop_id',true),'')::uuid
 THEN RAISE EXCEPTION 'G16_PHARMACY_TRANSFER_EXECUTOR_REQUIRED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,p_role,false);
 SELECT ev.*,t.source_location_id,t.destination_location_id,t.status,t.approved_by INTO e
 FROM public.branch_transfer_events ev JOIN public.branch_transfers t ON t.shop_id=ev.shop_id AND t.id=ev.transfer_id
 WHERE ev.shop_id=p_shop AND ev.id=p_event AND ev.actor_user_id=p_actor AND ev.xmin::text=pg_current_xact_id()::text;
 IF NOT FOUND OR e.action NOT IN('DISPATCH','RECEIVE','RETURN_RECEIVE') THEN RAISE EXCEPTION 'G16_PHARMACY_ORIGINAL_TRANSFER_REQUIRED' USING ERRCODE='23514'; END IF;
 PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_PHARMACY_TRANSFER_ACTIVE_REQUIRED' USING ERRCODE='42501'; END IF;
 FOR p IN SELECT * FROM public.g16_pharmacy_transfer_lanes(p_shop,p_event) ORDER BY product_id,lane LOOP
  IF e.approved_by IS NULL OR e.status NOT IN('APPROVED','DISPATCHED','PARTIALLY_RECEIVED')
    OR (e.action<>'DISPATCH' AND e.status='APPROVED') THEN RAISE EXCEPTION 'G16_PHARMACY_TRANSFER_APPROVAL_REQUIRED' USING ERRCODE='23514'; END IF;
  FOR loc IN SELECT * FROM public.inventory_locations WHERE shop_id=p_shop AND id IN(e.source_location_id,e.destination_location_id) AND (e.action<>'RETURN_RECEIVE' OR id=e.source_location_id) ORDER BY id FOR SHARE LOOP
   IF NOT loc.active OR loc.kind='QUARANTINE' OR (loc.branch_id IS NULL AND p_role<>'OWNER') THEN RAISE EXCEPTION 'G16_PHARMACY_TRANSFER_LOCATION_DENIED' USING ERRCODE='42501'; END IF;
   IF loc.branch_id IS NOT NULL THEN PERFORM public.g16_lock_active_branch(p_shop,loc.branch_id,p_actor,p_role); END IF;
  END LOOP;
  IF p.lane IN('QUARANTINE','LOSS') THEN
    IF p_role<>'OWNER' OR length(btrim(COALESCE(e.event_detail->>'inspectionEvidence',''))) NOT BETWEEN 12 AND 1000
   THEN RAISE EXCEPTION 'G16_PHARMACY_QUARANTINE_OWNER_INSPECTION_REQUIRED' USING ERRCODE='42501'; END IF;
   IF p.lane='QUARANTINE' THEN
    SELECT q.* INTO loc FROM public.inventory_locations q
    JOIN public.inventory_locations d ON d.shop_id=q.shop_id AND d.id=e.destination_location_id
    WHERE q.shop_id=p_shop AND q.id=p.location_id AND q.active AND q.kind='QUARANTINE'
     AND q.branch_id IS NOT DISTINCT FROM d.branch_id AND q.id NOT IN(e.source_location_id,e.destination_location_id)
    FOR SHARE OF q,d;
   IF NOT FOUND THEN RAISE EXCEPTION 'G16_PHARMACY_QUARANTINE_LOCATION_INVALID' USING ERRCODE='23514'; END IF;
   IF loc.branch_id IS NOT NULL THEN PERFORM public.g16_lock_active_branch(p_shop,loc.branch_id,p_actor,p_role); END IF;
    END IF;
   END IF;
   PERFORM 1 FROM public.catalog_products WHERE shop_id=p_shop AND id=p.product_id AND active AND track_stock AND unit_code='PCS' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'G16_PHARMACY_TRANSFER_PRODUCT_DENIED' USING ERRCODE='23514'; END IF;
  total:=0;
  FOREACH bid IN ARRAY p.ids LOOP
   SELECT q.*,b.recalled,b.expires_on INTO v FROM public.g16_pharmacy_lot_location q JOIN public.pharmacy_batches b ON b.shop_id=q.shop_id AND b.id=q.batch_id AND b.product_id=q.product_id
    WHERE q.shop_id=p_shop AND q.batch_id=bid AND q.product_id=p.product_id AND q.location_proven AND q.saleable_pieces>0 AND q.quarantined_pieces=0;
   IF NOT FOUND OR
    (p.lane='DISPATCH' AND (v.source_location_id IS DISTINCT FROM e.source_location_id OR v.transit_line_id IS NOT NULL))
    OR (p.lane IN('ACCEPT','RETURN_START','QUARANTINE','LOSS') AND (v.transit_line_id IS DISTINCT FROM p.line_id OR v.transit_phase IS DISTINCT FROM 'FORWARD'))
    OR (p.lane='RETURN_RECEIVE' AND (v.transit_line_id IS DISTINCT FROM p.line_id OR v.transit_phase IS DISTINCT FROM 'REVERSE'))
    OR (p.lane IN('DISPATCH','ACCEPT') AND (v.recalled OR v.expires_on<=(transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date))
   THEN RAISE EXCEPTION 'G16_PHARMACY_BATCH_CUSTODY_MISMATCH' USING ERRCODE='23514'; END IF;
   total:=total+v.saleable_pieces;
   INSERT INTO public.g16_pharmacy_transfer_lot_receipts(shop_id,transfer_event_id,transfer_line_id,product_id,batch_id,lane,pieces,location_id)
    VALUES(p_shop,p_event,p.line_id,p.product_id,bid,p.lane,v.saleable_pieces,p.location_id);
   IF p.lane='LOSS' THEN
     UPDATE public.pharmacy_batches SET saleable_pieces=0 WHERE shop_id=p_shop AND product_id=p.product_id AND id=bid AND saleable_pieces=v.saleable_pieces AND quarantined_pieces=0;
     IF NOT FOUND THEN RAISE EXCEPTION 'G16_PHARMACY_LOSS_BALANCE_CHANGED' USING ERRCODE='23514'; END IF;
    ELSIF p.lane='QUARANTINE' THEN
     UPDATE public.pharmacy_batches SET saleable_pieces=0,quarantined_pieces=v.saleable_pieces
     WHERE shop_id=p_shop AND product_id=p.product_id AND id=bid AND saleable_pieces=v.saleable_pieces AND quarantined_pieces=0;
    IF NOT FOUND THEN RAISE EXCEPTION 'G16_PHARMACY_QUARANTINE_BALANCE_CHANGED' USING ERRCODE='23514'; END IF;
   END IF;
   count_batches:=count_batches+1;
  END LOOP;
  IF total<>p.quantity THEN RAISE EXCEPTION 'G16_PHARMACY_WHOLE_LOT_QUANTITY_MISMATCH' USING ERRCODE='23514'; END IF;
 END LOOP;
 RETURN count_batches;
 END $apply$;

CREATE FUNCTION public.g16_reverse_origin_custody_ready() RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,public AS $ready$ SELECT true $ready$;
REVOKE ALL ON FUNCTION public.g16_reverse_origin_custody_ready() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.g16_reverse_origin_custody_ready() TO ozzyl_app;
