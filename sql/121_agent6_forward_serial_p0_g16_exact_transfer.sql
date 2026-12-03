-- SERIAL-P0: exact loose-unit transfer. Forward-only, unnumbered, A00 admission required.
-- The original GRN membership/location and invoice identity remain immutable.
-- Current custody lives on the original serial unit; existing transfer and serial
-- events are the append-only evidence. No second inventory or quantity ledger.
ALTER TABLE public.electronics_serial_units
 ADD COLUMN custody_phase text NOT NULL DEFAULT 'ORIGIN',
 ADD COLUMN custody_location_id uuid,
 ADD COLUMN custody_transfer_line_id uuid,
 ADD COLUMN custody_event_id uuid,
 ADD CONSTRAINT serial_custody_location_fk FOREIGN KEY(shop_id,custody_location_id)
   REFERENCES public.inventory_locations(shop_id,id),
 ADD CONSTRAINT serial_custody_transfer_line_fk FOREIGN KEY(shop_id,custody_transfer_line_id)
   REFERENCES public.branch_transfer_lines(shop_id,id),
 ADD CONSTRAINT serial_custody_event_fk FOREIGN KEY(shop_id,custody_event_id)
   REFERENCES public.branch_transfer_events(shop_id,id),
 ADD CONSTRAINT serial_custody_phase_check CHECK (
   (custody_phase='ORIGIN' AND custody_location_id IS NULL AND custody_transfer_line_id IS NULL AND custody_event_id IS NULL)
   OR (custody_phase='AT_LOCATION' AND custody_location_id IS NOT NULL AND custody_transfer_line_id IS NULL AND custody_event_id IS NOT NULL)
   OR (custody_phase IN ('FORWARD_TRANSIT','REVERSE_TRANSIT') AND custody_location_id IS NULL AND custody_transfer_line_id IS NOT NULL AND custody_event_id IS NOT NULL AND state='AVAILABLE')
   OR (custody_phase='LOST' AND custody_location_id IS NULL AND custody_transfer_line_id IS NOT NULL AND custody_event_id IS NOT NULL AND state='TRANSFER_LOST'));
ALTER TABLE public.electronics_serial_units
 DROP CONSTRAINT electronics_serial_units_state_check,
 DROP CONSTRAINT electronics_serial_units_check,
 ADD CONSTRAINT electronics_serial_units_state_check CHECK(state IN
 ('AVAILABLE','ALLOCATED','DELIVERED','RETURN_QUARANTINE','RETURN_NONSTOCK','SUPPLIER_RETURNED','TRANSFER_LOST')),
 ADD CONSTRAINT electronics_serial_units_check CHECK(
   (state='AVAILABLE' AND invoice_line_id IS NULL AND handover_line_id IS NULL)
   OR (state='SUPPLIER_RETURNED' AND invoice_line_id IS NULL)
   OR (state='ALLOCATED' AND invoice_line_id IS NOT NULL AND handover_line_id IS NULL)
   OR (state IN('DELIVERED','RETURN_QUARANTINE','RETURN_NONSTOCK') AND invoice_line_id IS NOT NULL)
   OR (state='TRANSFER_LOST' AND invoice_line_id IS NULL AND handover_line_id IS NULL AND custody_phase='LOST'));
CREATE INDEX serial_current_transfer_line ON public.electronics_serial_units(shop_id,custody_transfer_line_id,custody_phase)
 WHERE custody_transfer_line_id IS NOT NULL;
CREATE INDEX serial_current_location ON public.electronics_serial_units(shop_id,product_id,custody_location_id,state)
 WHERE custody_location_id IS NOT NULL;

ALTER TABLE public.electronics_serial_events
 ADD COLUMN transfer_event_id uuid,
 ADD CONSTRAINT serial_event_transfer_fk FOREIGN KEY(shop_id,transfer_event_id)
   REFERENCES public.branch_transfer_events(shop_id,id),
 DROP CONSTRAINT electronics_serial_events_event_type_check,
 ADD CONSTRAINT electronics_serial_events_event_type_check CHECK(event_type IN
 ('RECEIVED','ALLOCATED','DELIVERED','RELEASED','RETURNED','RESTOCKED','SUPPLIER_RETURNED','REPLACED',
  'TRANSFER_DISPATCHED','TRANSFER_ACCEPTED','TRANSFER_QUARANTINED','TRANSFER_REVERSE_STARTED','TRANSFER_RETURN_RECEIVED','TRANSFER_LOST')),
 ADD CONSTRAINT serial_event_transfer_type_check CHECK(
   (transfer_event_id IS NOT NULL)=(event_type LIKE 'TRANSFER_%'));
CREATE UNIQUE INDEX serial_transfer_event_once ON public.electronics_serial_events(shop_id,transfer_event_id,unit_id)
 WHERE transfer_event_id IS NOT NULL;

-- Only the existing NOLOGIN restricted poster can apply custody, after the
-- original authenticated executor has posted the original transfer event.
GRANT SELECT ON public.branch_transfers,public.branch_transfer_events,public.branch_transfer_lines,
 public.location_stock_events TO ozzyl_g16_bill_poster;
GRANT SELECT(shop_id,id,product_id,receipt_line_id,state,invoice_line_id,handover_line_id,
 custody_phase,custody_location_id,custody_transfer_line_id,custody_event_id)
 ON public.electronics_serial_units TO ozzyl_g16_bill_poster;
GRANT UPDATE(state,custody_phase,custody_location_id,custody_transfer_line_id,custody_event_id,changed_at)
 ON public.electronics_serial_units TO ozzyl_g16_bill_poster;
GRANT INSERT ON public.electronics_serial_events TO ozzyl_g16_bill_poster;
-- Existing dedicated executor gets no direct custody DML; ordinary app gets
-- no new metadata DML or execute permission.
CREATE FUNCTION public.g16_serial_transfer_custody_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $guard$
BEGIN
 IF TG_OP='INSERT' THEN
   IF NEW.custody_phase<>'ORIGIN' OR NEW.custody_location_id IS NOT NULL OR
      NEW.custody_transfer_line_id IS NOT NULL OR NEW.custody_event_id IS NOT NULL
   THEN RAISE EXCEPTION 'SERIAL_CUSTODY_ORIGINAL_INTAKE_REQUIRED' USING ERRCODE='23514'; END IF;
   RETURN NEW;
 END IF;
 IF (NEW.custody_phase,NEW.custody_location_id,NEW.custody_transfer_line_id,NEW.custody_event_id)
 IS NOT DISTINCT FROM
 (OLD.custody_phase,OLD.custody_location_id,OLD.custody_transfer_line_id,OLD.custody_event_id)
 THEN RETURN NEW; END IF;
 IF current_user<>'ozzyl_g16_bill_poster' OR NOT pg_has_role(session_user,'ozzyl_g16_executor','USAGE')
  OR NEW.custody_event_id IS NULL OR NEW.custody_event_id IS NOT DISTINCT FROM OLD.custody_event_id
  OR NEW.custody_phase='ORIGIN'
  OR (NEW.invoice_line_id,NEW.handover_line_id) IS DISTINCT FROM (OLD.invoice_line_id,OLD.handover_line_id)
  OR OLD.state<>'AVAILABLE'
  OR (NEW.state<>'AVAILABLE' AND NOT (NEW.state='TRANSFER_LOST' AND NEW.custody_phase='LOST'))
  OR NOT EXISTS(SELECT 1 FROM public.branch_transfer_events e
    WHERE e.shop_id=NEW.shop_id AND e.id=NEW.custody_event_id
      AND e.action IN ('DISPATCH','RECEIVE','RETURN_RECEIVE')
      AND e.xmin::text=pg_current_xact_id()::text)
 THEN RAISE EXCEPTION 'SERIAL_CUSTODY_RESTRICTED_ORIGINAL_TRANSFER_ONLY' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $guard$;
REVOKE ALL ON FUNCTION public.g16_serial_transfer_custody_guard() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER g16_serial_transfer_custody_guard BEFORE INSERT OR UPDATE ON public.electronics_serial_units
 FOR EACH ROW EXECUTE FUNCTION public.g16_serial_transfer_custody_guard();

CREATE FUNCTION public.g16_serial_transfer_history_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $guard$
BEGIN
 IF NEW.transfer_event_id IS NOT NULL AND
 (current_user<>'ozzyl_g16_bill_poster' OR NOT pg_has_role(session_user,'ozzyl_g16_executor','USAGE')
  OR NOT EXISTS(SELECT 1 FROM public.branch_transfer_events e WHERE e.shop_id=NEW.shop_id
    AND e.id=NEW.transfer_event_id AND e.actor_user_id=NEW.actor_user_id
    AND e.xmin::text=pg_current_xact_id()::text)
  OR NEW.invoice_line_id IS NOT NULL OR NEW.handover_line_id IS NOT NULL)
 THEN RAISE EXCEPTION 'SERIAL_TRANSFER_HISTORY_RESTRICTED' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $guard$;
REVOKE ALL ON FUNCTION public.g16_serial_transfer_history_guard() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER g16_serial_transfer_history_guard BEFORE INSERT ON public.electronics_serial_events
 FOR EACH ROW EXECUTE FUNCTION public.g16_serial_transfer_history_guard();

-- The original immutable GRN fields and permissible commercial transitions
-- are retained below. Only the new restricted custody transition is added.
CREATE OR REPLACE FUNCTION public.electronics_serial_provenance_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $guard$
BEGIN
 IF ROW(NEW.id,NEW.shop_id,NEW.product_id,NEW.receipt_line_id,NEW.serial_number,NEW.acquired_at)
 IS DISTINCT FROM ROW(OLD.id,OLD.shop_id,OLD.product_id,OLD.receipt_line_id,OLD.serial_number,OLD.acquired_at)
 THEN RAISE EXCEPTION 'SERIAL_PROVENANCE_IMMUTABLE' USING ERRCODE='23514'; END IF;
 IF NEW.custody_event_id IS DISTINCT FROM OLD.custody_event_id
 AND current_user='ozzyl_g16_bill_poster' AND pg_has_role(session_user,'ozzyl_g16_executor','USAGE')
 AND OLD.state='AVAILABLE' AND NEW.state IN('AVAILABLE','TRANSFER_LOST')
 AND (NEW.invoice_line_id,NEW.handover_line_id) IS NOT DISTINCT FROM (OLD.invoice_line_id,OLD.handover_line_id)
 THEN NEW.changed_at=clock_timestamp(); RETURN NEW; END IF;
 IF NOT (
   (OLD.state='AVAILABLE' AND NEW.state IN ('ALLOCATED','DELIVERED','SUPPLIER_RETURNED'))
   OR (OLD.state='ALLOCATED' AND NEW.state IN ('AVAILABLE','DELIVERED'))
   OR (OLD.state='DELIVERED' AND NEW.state IN('RETURN_QUARANTINE','RETURN_NONSTOCK'))
   OR (OLD.state='RETURN_QUARANTINE' AND NEW.state='AVAILABLE')
 ) THEN RAISE EXCEPTION 'SERIAL_INVALID_TRANSITION' USING ERRCODE='23514'; END IF;
 NEW.changed_at=clock_timestamp();
 RETURN NEW;
END $guard$;
CREATE OR REPLACE FUNCTION public.electronics_serial_event_required() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $serial_event_guard$
DECLARE required_event TEXT;
BEGIN
 IF NEW.shop_id IS DISTINCT FROM NULLIF(current_setting('app.shop_id',true),'')::uuid THEN RAISE EXCEPTION 'SERIAL_EVENT_SCOPE_REQUIRED' USING ERRCODE='42501'; END IF;
 IF TG_OP='UPDATE' AND NEW.custody_event_id IS DISTINCT FROM OLD.custody_event_id THEN
   IF NOT EXISTS(SELECT 1 FROM public.electronics_serial_events e
     WHERE e.shop_id=NEW.shop_id AND e.unit_id=NEW.id AND e.transfer_event_id=NEW.custody_event_id
       AND e.recorded_at>=NEW.changed_at AND e.xmin::text=pg_current_xact_id()::text)
   THEN RAISE EXCEPTION 'SERIAL_TRANSFER_EVENT_REQUIRED' USING ERRCODE='23514'; END IF;
   RETURN NULL;
 END IF;
 IF TG_OP='INSERT' THEN required_event:='RECEIVED';
 ELSIF OLD.state='AVAILABLE' AND NEW.state='ALLOCATED' THEN required_event:='ALLOCATED';
 ELSIF OLD.state='AVAILABLE' AND NEW.state='DELIVERED' THEN required_event:='DELIVERED';
 ELSIF OLD.state='ALLOCATED' AND NEW.state='DELIVERED' THEN required_event:='DELIVERED';
 ELSIF OLD.state='ALLOCATED' AND NEW.state='AVAILABLE' THEN required_event:='RELEASED';
 ELSIF OLD.state='DELIVERED' AND NEW.state IN('RETURN_QUARANTINE','RETURN_NONSTOCK') THEN required_event:='RETURNED';
 ELSIF OLD.state='RETURN_QUARANTINE' AND NEW.state='AVAILABLE' THEN required_event:='RESTOCKED';
 ELSIF NEW.state='SUPPLIER_RETURNED' THEN required_event:='SUPPLIER_RETURNED';
 ELSE RAISE EXCEPTION 'SERIAL_EVENT_INVALID_TRANSITION' USING ERRCODE='23514';
 END IF;
 IF NOT EXISTS (SELECT 1 FROM public.electronics_serial_events e
   WHERE e.shop_id=NEW.shop_id AND e.unit_id=NEW.id
     AND e.event_type=required_event AND e.recorded_at>=NEW.changed_at) THEN
   RAISE EXCEPTION 'SERIAL_EVENT_REQUIRED' USING ERRCODE='23514';
 END IF;
 RETURN NULL;
END $serial_event_guard$;
ALTER FUNCTION public.electronics_serial_event_required() OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.electronics_serial_event_required() FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;

-- All lane quantities and exact identity sets are taken from the original
-- immutable branch_transfer_events row, not a second request or ledger.
CREATE FUNCTION public.g16_serial_transfer_lanes(p_shop uuid,p_event uuid)
RETURNS TABLE(line_id uuid,product_id uuid,lane text,quantity bigint,ids uuid[],location_id uuid,
 next_phase text,history_kind text,movement_kind text,delta bigint)
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $lanes$
DECLARE e record; item jsonb; l record; spec record; seen uuid[]; raw_ids jsonb; tracked boolean;
BEGIN
 SELECT ev.*,t.source_location_id,t.destination_location_id INTO e
 FROM public.branch_transfer_events ev JOIN public.branch_transfers t
 ON t.shop_id=ev.shop_id AND t.id=ev.transfer_id
 WHERE ev.shop_id=p_shop AND ev.id=p_event;
 IF NOT FOUND OR e.action NOT IN ('DISPATCH','RECEIVE','RETURN_RECEIVE') THEN
   RAISE EXCEPTION 'SERIAL_TRANSFER_EVENT_MISSING' USING ERRCODE='23514';
 END IF;
 IF jsonb_typeof(e.event_detail->'lines') IS DISTINCT FROM 'array'
 OR jsonb_array_length(e.event_detail->'lines') NOT BETWEEN 1 AND 100
 THEN RAISE EXCEPTION 'SERIAL_TRANSFER_LINES_INVALID' USING ERRCODE='23514'; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(e.event_detail->'lines') LOOP
   SELECT b.id,b.product_id,b.unit_code_snapshot INTO l FROM public.branch_transfer_lines b
    WHERE b.shop_id=p_shop AND b.transfer_id=e.transfer_id AND b.id=(item->>'lineId')::uuid;
   IF NOT FOUND THEN RAISE EXCEPTION 'SERIAL_TRANSFER_LINE_MISSING' USING ERRCODE='23514'; END IF;
   SELECT EXISTS(SELECT 1 FROM public.electronics_product_profiles p
     WHERE p.shop_id=p_shop AND p.product_id=l.product_id AND p.serial_tracking_enabled) INTO tracked;
   seen:='{}';
   FOR spec IN SELECT * FROM (VALUES
     ('DISPATCH','dispatchBase','dispatchSerialIds','DISPATCH',e.source_location_id,'FORWARD_TRANSIT','TRANSFER_DISPATCHED','TRANSFER_DISPATCH',-1),
     ('RECEIVE','acceptedBase','acceptedSerialIds','ACCEPT',e.destination_location_id,'AT_LOCATION','TRANSFER_ACCEPTED','TRANSFER_ACCEPT',1),
     ('RECEIVE','quarantinedBase','quarantinedSerialIds','QUARANTINE',(e.event_detail->>'quarantineLocationId')::uuid,'AT_LOCATION','TRANSFER_QUARANTINED','TRANSFER_QUARANTINE',1),
     ('RECEIVE','lostBase','lostSerialIds','LOSS',NULL::uuid,'LOST','TRANSFER_LOST',NULL::text,0),
     ('RECEIVE','returnedBase','returnedSerialIds','RETURN_START',NULL::uuid,'REVERSE_TRANSIT','TRANSFER_REVERSE_STARTED',NULL::text,0),
     ('RETURN_RECEIVE','receivedBackBase','receivedBackSerialIds','RETURN_RECEIVE',e.source_location_id,'AT_LOCATION','TRANSFER_RETURN_RECEIVED','TRANSFER_RETURN',1)
   ) s(action,qty_key,ids_key,lane,loc,phase,history,movement,sign) WHERE s.action=e.action LOOP
     quantity:=(item->>spec.qty_key)::bigint;
     raw_ids:=COALESCE(item->spec.ids_key,'[]'::jsonb);
     IF quantity IS NULL OR quantity NOT BETWEEN 0 AND 1000000000 OR jsonb_typeof(raw_ids)<>'array'
       OR jsonb_array_length(raw_ids)>500 THEN
       RAISE EXCEPTION 'SERIAL_TRANSFER_QUANTITY_INVALID' USING ERRCODE='23514';
     END IF;
     SELECT COALESCE(array_agg(x::uuid ORDER BY x::uuid),'{}') INTO ids
       FROM jsonb_array_elements_text(raw_ids) x;
     IF NOT tracked THEN
       IF cardinality(ids)>0 THEN RAISE EXCEPTION 'SERIAL_TRANSFER_NOT_TRACKED' USING ERRCODE='23514'; END IF;
       CONTINUE;
     END IF;
     IF l.unit_code_snapshot<>'PCS' OR quantity<>cardinality(ids)
       OR (SELECT count(DISTINCT x) FROM unnest(ids) x)<>quantity
       OR ids && seen OR cardinality(seen)+cardinality(ids)>500
     THEN RAISE EXCEPTION 'SERIAL_TRANSFER_EXACT_IDENTITIES_REQUIRED' USING ERRCODE='23514'; END IF;
     seen:=seen||ids;
     IF quantity=0 THEN CONTINUE; END IF;
     line_id:=l.id;product_id:=l.product_id;lane:=spec.lane;location_id:=spec.loc;
     next_phase:=spec.phase;history_kind:=spec.history;movement_kind:=spec.movement;
     delta:=quantity*spec.sign;
     IF movement_kind IS NOT NULL AND location_id IS NULL THEN
       RAISE EXCEPTION 'SERIAL_TRANSFER_LOCATION_REQUIRED' USING ERRCODE='23514';
     END IF;
     RETURN NEXT;
   END LOOP;
 END LOOP;
END $lanes$;
ALTER FUNCTION public.g16_serial_transfer_lanes(uuid,uuid) OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.g16_serial_transfer_lanes(uuid,uuid) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;

CREATE FUNCTION public.g16_serial_apply_exact_transfer(p_shop uuid,p_event uuid,p_actor uuid,p_session text,p_role text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $apply$
DECLARE e record; p record; loc record; v_id uuid; v_count integer:=0; v_updated integer;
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
       AND m.box_id IS NULL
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
 END LOOP;
 RETURN v_count;
END $apply$;
ALTER FUNCTION public.g16_serial_apply_exact_transfer(uuid,uuid,uuid,text,text) OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.g16_serial_apply_exact_transfer(uuid,uuid,uuid,text,text) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.g16_serial_apply_exact_transfer(uuid,uuid,uuid,text,text) TO ozzyl_g16_executor;

-- Independently prove *all* exact physical, transit and reservation counts
-- from the original serial units, immutable membership and existing balances.
CREATE FUNCTION public.g16_serial_assert_custody_conservation(p_shop uuid,p_product uuid) RETURNS void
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
     AND ((u.custody_phase IN ('ORIGIN','AT_LOCATION') AND EXISTS(
      SELECT 1 FROM public.location_stock l WHERE l.shop_id=u.shop_id AND l.product_id=u.product_id
      AND l.location_id=COALESCE(u.custody_location_id,m.location_id)))
      OR (u.custody_phase IN ('FORWARD_TRANSIT','REVERSE_TRANSIT') AND m.box_id IS NULL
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
  AND (m.box_id IS NOT NULL OR u.custody_phase NOT IN ('ORIGIN','AT_LOCATION') OR NOT EXISTS(
    SELECT 1 FROM public.line_location_reservations r WHERE r.shop_id=u.shop_id AND r.product_id=u.product_id
    AND r.invoice_line_id=u.invoice_line_id AND r.source_location_id=COALESCE(u.custody_location_id,m.location_id)))
 ) OR EXISTS(
  SELECT 1 FROM public.line_location_reservations r WHERE r.shop_id=p_shop AND r.product_id=p_product
   AND r.reserved_base<>(SELECT count(*) FROM public.electronics_serial_units u
    JOIN public.electronics_serial_pack_memberships m ON m.shop_id=u.shop_id AND m.unit_id=u.id
    WHERE u.shop_id=r.shop_id AND u.product_id=r.product_id AND u.invoice_line_id=r.invoice_line_id
    AND u.state='ALLOCATED' AND u.custody_phase IN ('ORIGIN','AT_LOCATION')
    AND COALESCE(u.custody_location_id,m.location_id)=r.source_location_id AND m.box_id IS NULL)
 ) THEN RAISE EXCEPTION 'G16_SERIAL_LOCATION_CONSERVATION_UNPROVEN' USING ERRCODE='23514'; END IF;
END $verify$;
ALTER FUNCTION public.g16_serial_assert_custody_conservation(uuid,uuid) OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.g16_serial_assert_custody_conservation(uuid,uuid) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;

-- Even if an application forgets the adapter, commit fails if the exact
-- original transfer/stock evidence and identity transitions don't match.
CREATE FUNCTION public.g16_serial_verify_original_transfer_event() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $verify$
DECLARE p record; v_count bigint; total bigint:=0;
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
   total:=total+p.quantity;
   PERFORM public.g16_serial_assert_custody_conservation(NEW.shop_id,p.product_id);
 END LOOP;
 IF total<>(SELECT count(*) FROM public.electronics_serial_events
   WHERE shop_id=NEW.shop_id AND transfer_event_id=NEW.id)
 THEN RAISE EXCEPTION 'SERIAL_TRANSFER_UNEXPECTED_CUSTODY_EVENT' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $verify$;
ALTER FUNCTION public.g16_serial_verify_original_transfer_event() OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.g16_serial_verify_original_transfer_event() FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
CREATE CONSTRAINT TRIGGER g16_serial_exact_original_transfer
 AFTER INSERT ON public.branch_transfer_events DEFERRABLE INITIALLY DEFERRED
 FOR EACH ROW EXECUTE FUNCTION public.g16_serial_verify_original_transfer_event();


-- Keep original commercial and GRN guards; admit exact transfer evidence only.
CREATE OR REPLACE FUNCTION public.g16_serial_location_event_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $guard$
BEGIN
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
        AND m.unit_id=NEW.id AND m.receipt_line_id=NEW.receipt_line_id AND m.box_id IS NULL
        AND l.unit_code='PCS' AND l.bundle_base_factor IS NULL AND l.scale_base_units IS NULL
        AND (l.selling_unit_id IS NULL OR (l.selling_factor=1
             AND upper(l.selling_unit_code) IN ('PCS','PIECE')))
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
        AND m.receipt_line_id=NEW.receipt_line_id AND m.box_id IS NULL
        AND i.tracked_order AND l.requires_delivery AND l.unit_code='PCS'
        AND l.bundle_base_factor IS NULL AND l.scale_base_units IS NULL
        AND (l.selling_unit_id IS NULL OR (l.selling_factor=1
             AND upper(l.selling_unit_code) IN ('PCS','PIECE')))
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
        AND m.receipt_line_id=NEW.receipt_line_id AND m.box_id IS NULL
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
        AND m.receipt_line_id=NEW.receipt_line_id AND m.box_id IS NULL
        AND l.xmin::text=v_xid AND e.xmin::text=v_xid
    ) THEN RAISE EXCEPTION 'G16_SERIAL_LOOSE_RELEASE_SOURCE_MISMATCH' USING ERRCODE='23514'; END IF;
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
  ELSIF NEW.source_kind='SALE' THEN
    v_expected:=-NEW.delta_physical_base;
    SELECT count(*) INTO v_count FROM public.electronics_serial_units u
    JOIN public.electronics_serial_pack_memberships m ON m.shop_id=u.shop_id
      AND m.unit_id=u.id AND m.product_id=u.product_id AND m.receipt_line_id=u.receipt_line_id
    WHERE u.shop_id=NEW.shop_id AND u.product_id=NEW.product_id
      AND u.invoice_line_id=NEW.source_id AND u.state='DELIVERED'
      AND COALESCE(u.custody_location_id,m.location_id)=NEW.location_id AND u.custody_phase IN('ORIGIN','AT_LOCATION') AND m.box_id IS NULL;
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
        AND COALESCE(u.custody_location_id,m.location_id)=NEW.location_id AND u.custody_phase IN('ORIGIN','AT_LOCATION') AND m.box_id IS NULL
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
