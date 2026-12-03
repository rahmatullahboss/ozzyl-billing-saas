-- QA-only forward successor after A00 whole-lot quarantine and Agent C original transfer WAC.
-- Reuses original pharmacy lot receipts, original transfer event and canonical stock/COGS writer.
ALTER TABLE public.g16_pharmacy_transfer_lot_receipts DROP CONSTRAINT g16_pharmacy_transfer_lot_receipts_lane_check,
 ADD CONSTRAINT g16_pharmacy_transfer_lot_receipts_lane_check CHECK(lane IN('DISPATCH','ACCEPT','RETURN_START','RETURN_RECEIVE','QUARANTINE','LOSS'));
DO $check$
DECLARE n text;
BEGIN
 SELECT conname INTO STRICT n FROM pg_constraint WHERE conrelid='public.g16_pharmacy_transfer_lot_receipts'::regclass
   AND contype='c' AND pg_get_constraintdef(oid) LIKE '%RETURN_START%location_id IS NULL%';
 EXECUTE format('ALTER TABLE public.g16_pharmacy_transfer_lot_receipts DROP CONSTRAINT %I',n);
END $check$;
ALTER TABLE public.g16_pharmacy_transfer_lot_receipts ADD CONSTRAINT g16_pharmacy_transfer_lot_receipts_location_check
 CHECK((lane IN('RETURN_START','LOSS'))=(location_id IS NULL));
CREATE FUNCTION public.g16_pharmacy_loss_admitted() RETURNS boolean LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog,public AS $$ SELECT true $$;
REVOKE ALL ON FUNCTION public.g16_pharmacy_loss_admitted() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.g16_pharmacy_loss_admitted() TO ozzyl_app,ozzyl_g16_executor;

CREATE OR REPLACE VIEW public.g16_pharmacy_lot_location WITH (security_invoker=true,security_barrier=true) AS
 SELECT b.shop_id,b.product_id,b.id AS batch_id,
  CASE WHEN grn.n=1 AND h.valid AND loc.id IS NOT NULL AND pos.bad=0 AND pos.total=b.saleable_pieces+b.quarantined_pieces AND pos.positive=CASE WHEN b.saleable_pieces+b.quarantined_pieces>0 THEN 1 ELSE 0 END AND (b.saleable_pieces=0 OR b.quarantined_pieces=0) AND (b.quarantined_pieces=0 OR (pos.line_id IS NULL AND pos.location_id IS NOT NULL)) THEN CASE WHEN b.saleable_pieces+b.quarantined_pieces=0 THEN grn.location_id ELSE pos.location_id END END AS source_location_id,
  CASE WHEN grn.n=1 AND h.valid AND loc.id IS NOT NULL AND pos.bad=0 AND pos.total=b.saleable_pieces+b.quarantined_pieces AND pos.positive=CASE WHEN b.saleable_pieces+b.quarantined_pieces>0 THEN 1 ELSE 0 END AND (b.saleable_pieces=0 OR b.quarantined_pieces=0) AND (b.quarantined_pieces=0 OR (pos.line_id IS NULL AND pos.location_id IS NOT NULL)) THEN CASE WHEN b.saleable_pieces+b.quarantined_pieces=0 THEN loc.name ELSE current_loc.name END END AS location_name,
  (grn.n=1 AND h.valid AND loc.id IS NOT NULL AND pos.bad=0 AND pos.total=b.saleable_pieces+b.quarantined_pieces AND pos.positive=CASE WHEN b.saleable_pieces+b.quarantined_pieces>0 THEN 1 ELSE 0 END AND (b.saleable_pieces=0 OR b.quarantined_pieces=0) AND (b.quarantined_pieces=0 OR (pos.line_id IS NULL AND pos.location_id IS NOT NULL))) AS location_proven,
  b.saleable_pieces,b.quarantined_pieces,
  CASE WHEN grn.n=1 AND h.valid AND loc.id IS NOT NULL AND pos.bad=0 AND pos.total=b.saleable_pieces+b.quarantined_pieces AND pos.positive=CASE WHEN b.saleable_pieces+b.quarantined_pieces>0 THEN 1 ELSE 0 END AND (b.saleable_pieces=0 OR b.quarantined_pieces=0) AND (b.quarantined_pieces=0 OR (pos.line_id IS NULL AND pos.location_id IS NOT NULL)) THEN pos.line_id END AS transit_line_id,
  CASE WHEN grn.n=1 AND h.valid AND loc.id IS NOT NULL AND pos.bad=0 AND pos.total=b.saleable_pieces+b.quarantined_pieces AND pos.positive=CASE WHEN b.saleable_pieces+b.quarantined_pieces>0 THEN 1 ELSE 0 END AND (b.saleable_pieces=0 OR b.quarantined_pieces=0) AND (b.quarantined_pieces=0 OR (pos.line_id IS NULL AND pos.location_id IS NOT NULL)) THEN pos.phase END AS transit_phase,
  CASE WHEN grn.n=1 AND h.valid AND loc.id IS NOT NULL AND pos.bad=0 AND pos.total=b.saleable_pieces+b.quarantined_pieces AND pos.positive=CASE WHEN b.saleable_pieces+b.quarantined_pieces>0 THEN 1 ELSE 0 END AND (b.saleable_pieces=0 OR b.quarantined_pieces=0) AND (b.quarantined_pieces=0 OR (pos.line_id IS NULL AND pos.location_id IS NOT NULL)) AND pos.line_id IS NOT NULL THEN pos.total ELSE 0::numeric END AS transit_pieces,
  grn.location_id AS original_grn_location_id
 FROM public.pharmacy_batches b
 LEFT JOIN LATERAL (
  SELECT count(*) n,(array_agg(m.location_id))[1] location_id,(array_agg(m.id))[1] movement_id
  FROM public.stock_movements m
  JOIN public.purchase_receipt_lines r ON r.shop_id=m.shop_id AND r.id=m.purchase_receipt_line_id AND r.product_id=m.product_id
  JOIN public.purchase_receipts pr ON pr.shop_id=r.shop_id AND pr.id=r.receipt_id
  JOIN public.location_stock_events e ON e.shop_id=m.shop_id AND e.product_id=m.product_id AND e.location_id=m.location_id
    AND e.source_id=r.id AND e.source_kind='GRN' AND e.actor_user_id=m.actor_user_id
    AND e.delta_physical_base=m.delta_pieces AND e.delta_reserved_base=0
  WHERE m.shop_id=b.shop_id AND m.product_id=b.product_id AND m.purchase_receipt_line_id=b.purchase_receipt_line_id
    AND m.kind='PURCHASE' AND m.delta_pieces=r.received_base_units AND pr.received_by=m.actor_user_id
    AND m.before_pieces=r.stock_before AND m.after_pieces=r.stock_after
 ) grn ON true
 LEFT JOIN public.inventory_locations loc ON loc.shop_id=b.shop_id AND loc.id=grn.location_id
 CROSS JOIN LATERAL (
  SELECT COALESCE(sum(r.pieces),0) AS pieces FROM public.g16_pharmacy_transfer_lot_receipts r
   WHERE r.shop_id=b.shop_id AND r.product_id=b.product_id AND r.batch_id=b.id AND r.lane='QUARANTINE'
 ) qhold
 CROSS JOIN LATERAL (
  SELECT COALESCE(sum(a.saleable_delta),0)-qhold.pieces-COALESCE((SELECT sum(x.pieces) FROM public.g16_pharmacy_transfer_lot_receipts x WHERE x.shop_id=b.shop_id AND x.batch_id=b.id AND x.lane='LOSS'),0)=b.saleable_pieces
   AND COALESCE(sum(a.quarantine_delta),0)+qhold.pieces=b.quarantined_pieces
   AND count(*) FILTER(WHERE a.kind='RECEIVE')=1
   AND COALESCE(bool_and(
    CASE WHEN a.kind='RECEIVE' THEN a.stock_movement_id=grn.movement_id AND a.pieces=m.delta_pieces
      WHEN a.kind='SALE' THEN m.kind='SALE' AND m.location_id IS NOT NULL AND m.product_id=b.product_id
       AND m.handover_line_id IS NULL AND m.delta_pieces<0 AND a.pieces<=-m.delta_pieces
       AND EXISTS(SELECT 1 FROM public.location_stock_events e
        WHERE e.shop_id=m.shop_id AND e.product_id=m.product_id AND e.location_id=m.location_id
         AND e.source_kind='SALE' AND e.source_id=m.invoice_line_id AND e.actor_user_id=m.actor_user_id
         AND e.delta_physical_base=m.delta_pieces AND e.delta_reserved_base=0)
      ELSE false END),false) AS valid
  FROM public.pharmacy_batch_events a JOIN public.stock_movements m ON m.shop_id=a.shop_id AND m.id=a.stock_movement_id
  WHERE a.shop_id=b.shop_id AND a.product_id=b.product_id AND a.batch_id=b.id
 ) h
 CROSS JOIN LATERAL (
  SELECT COALESCE(sum(q.qty),0) total,count(*) FILTER(WHERE q.qty<0) bad,count(*) FILTER(WHERE q.qty>0) positive,
   (array_agg(q.location_id) FILTER(WHERE q.qty>0))[1] location_id,
   (array_agg(q.line_id) FILTER(WHERE q.qty>0))[1] line_id,
   (array_agg(q.phase) FILTER(WHERE q.qty>0))[1] phase
  FROM (
   SELECT d.location_id,d.line_id,d.phase,sum(d.qty) qty FROM (
    SELECT grn.location_id,NULL::uuid line_id,NULL::text phase,e.pieces qty
     FROM public.pharmacy_batch_events e WHERE e.shop_id=b.shop_id AND e.batch_id=b.id AND e.kind='RECEIVE'
    UNION ALL
    SELECT m.location_id,NULL::uuid,NULL::text,-e.pieces
     FROM public.pharmacy_batch_events e JOIN public.stock_movements m ON m.shop_id=e.shop_id AND m.id=e.stock_movement_id
     WHERE e.shop_id=b.shop_id AND e.batch_id=b.id AND e.kind='SALE'
    UNION ALL
    SELECT r.location_id,NULL::uuid,NULL::text,CASE WHEN r.lane='DISPATCH' THEN -r.pieces ELSE r.pieces END
     FROM public.g16_pharmacy_transfer_lot_receipts r WHERE r.shop_id=b.shop_id AND r.batch_id=b.id AND r.lane NOT IN('RETURN_START','LOSS')
    UNION ALL
    SELECT NULL::uuid,r.transfer_line_id,'FORWARD',CASE WHEN r.lane='DISPATCH' THEN r.pieces ELSE -r.pieces END
     FROM public.g16_pharmacy_transfer_lot_receipts r WHERE r.shop_id=b.shop_id AND r.batch_id=b.id AND r.lane IN('DISPATCH','ACCEPT','RETURN_START','QUARANTINE','LOSS')
    UNION ALL
    SELECT NULL::uuid,r.transfer_line_id,'REVERSE',CASE WHEN r.lane='RETURN_START' THEN r.pieces ELSE -r.pieces END
     FROM public.g16_pharmacy_transfer_lot_receipts r WHERE r.shop_id=b.shop_id AND r.batch_id=b.id AND r.lane IN('RETURN_START','RETURN_RECEIVE')
   ) d GROUP BY d.location_id,d.line_id,d.phase
  ) q
 ) pos
 LEFT JOIN public.inventory_locations current_loc ON current_loc.shop_id=b.shop_id AND current_loc.id=pos.location_id
 WHERE b.shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid;

CREATE OR REPLACE FUNCTION public.g16_pharmacy_transfer_lanes(p_shop uuid,p_event uuid)
 RETURNS TABLE(line_id uuid,product_id uuid,lane text,quantity bigint,ids uuid[],location_id uuid,movement_kind text,delta bigint)
 LANGUAGE plpgsql SET search_path=pg_catalog,public AS $lanes$
 DECLARE e record; item jsonb; l record; spec record; raw_ids jsonb; seen uuid[]; tracked boolean;
 BEGIN
 SELECT ev.*,t.source_location_id,t.destination_location_id INTO e
 FROM public.branch_transfer_events ev JOIN public.branch_transfers t ON t.shop_id=ev.shop_id AND t.id=ev.transfer_id
 WHERE ev.shop_id=p_shop AND ev.id=p_event;
 IF NOT FOUND OR e.action NOT IN('DISPATCH','RECEIVE','RETURN_RECEIVE') THEN RETURN; END IF;
 IF jsonb_typeof(e.event_detail->'lines') IS DISTINCT FROM 'array' OR jsonb_array_length(e.event_detail->'lines') NOT BETWEEN 1 AND 100
 THEN RAISE EXCEPTION 'G16_PHARMACY_TRANSFER_LINES_INVALID' USING ERRCODE='23514'; END IF;
 IF (SELECT count(DISTINCT x->>'lineId') FROM jsonb_array_elements(e.event_detail->'lines') x)<>jsonb_array_length(e.event_detail->'lines')
 THEN RAISE EXCEPTION 'G16_PHARMACY_DUPLICATE_LINE' USING ERRCODE='23514'; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(e.event_detail->'lines') LOOP
  SELECT b.id,b.product_id,b.unit_code_snapshot INTO l FROM public.branch_transfer_lines b
   WHERE b.shop_id=p_shop AND b.transfer_id=e.transfer_id AND b.id=(item->>'lineId')::uuid;
  IF NOT FOUND THEN RAISE EXCEPTION 'G16_PHARMACY_TRANSFER_LINE_UNKNOWN' USING ERRCODE='23514'; END IF;
  SELECT EXISTS(SELECT 1 FROM public.pharmacy_product_controls c WHERE c.shop_id=p_shop AND c.product_id=l.product_id) INTO tracked;
  seen:='{}';
  FOR spec IN SELECT * FROM (VALUES
   ('DISPATCH','dispatchBase','dispatchBatchIds','DISPATCH',e.source_location_id,'TRANSFER_DISPATCH',-1),
   ('RECEIVE','acceptedBase','acceptedBatchIds','ACCEPT',e.destination_location_id,'TRANSFER_ACCEPT',1),
   ('RECEIVE','returnedBase','returnedBatchIds','RETURN_START',NULL::uuid,NULL::text,0),
   ('RECEIVE','quarantinedBase','quarantinedBatchIds','QUARANTINE',(e.event_detail->>'quarantineLocationId')::uuid,'TRANSFER_QUARANTINE',1),
   ('RECEIVE','lostBase','lostBatchIds','LOSS',NULL::uuid,NULL::text,0),
   ('RETURN_RECEIVE','receivedBackBase','receivedBackBatchIds','RETURN_RECEIVE',e.source_location_id,'TRANSFER_RETURN',1)
  ) s(action,qty_key,ids_key,lane,loc,movement,sign) WHERE s.action=e.action LOOP
   quantity:=(item->>spec.qty_key)::bigint;
   raw_ids:=COALESCE(item->spec.ids_key,'[]'::jsonb);
   IF quantity IS NULL OR quantity NOT BETWEEN 0 AND 1000000000 OR jsonb_typeof(raw_ids)<>'array' OR jsonb_array_length(raw_ids)>500
   THEN RAISE EXCEPTION 'G16_PHARMACY_TRANSFER_QUANTITY_INVALID' USING ERRCODE='23514'; END IF;
   SELECT COALESCE(array_agg(x::uuid ORDER BY x::uuid),'{}') INTO ids FROM jsonb_array_elements_text(raw_ids) x;
   IF NOT tracked THEN
    IF cardinality(ids)>0 THEN RAISE EXCEPTION 'G16_PHARMACY_BATCH_NOT_APPLICABLE' USING ERRCODE='23514'; END IF;
    CONTINUE;
   END IF;
   IF l.unit_code_snapshot<>'PCS' OR (quantity=0)<>(cardinality(ids)=0)
    OR (SELECT count(DISTINCT x) FROM unnest(ids) x)<>cardinality(ids)
    OR ids && seen OR cardinality(seen)+cardinality(ids)>500
    OR (quantity>0 AND spec.lane='QUARANTINE' AND spec.loc IS NULL)
   THEN RAISE EXCEPTION 'G16_PHARMACY_EXACT_WHOLE_BATCH_REQUIRED' USING ERRCODE='23514'; END IF;
   IF quantity=0 THEN CONTINUE; END IF;
   seen:=seen||ids;
   line_id:=l.id;product_id:=l.product_id;lane:=spec.lane;location_id:=spec.loc;movement_kind:=spec.movement;delta:=quantity*spec.sign;
   RETURN NEXT;
  END LOOP;
 END LOOP;
 END $lanes$;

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
  FOR loc IN SELECT * FROM public.inventory_locations WHERE shop_id=p_shop AND id IN(e.source_location_id,e.destination_location_id) ORDER BY id FOR SHARE LOOP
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

CREATE OR REPLACE FUNCTION public.g16_pharmacy_verify_product(p_shop uuid,p_product uuid)
 RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog,public AS $conserve$
 BEGIN
 IF EXISTS(SELECT 1 FROM public.g16_pharmacy_lot_location v WHERE v.shop_id=p_shop AND v.product_id=p_product AND NOT v.location_proven)
 OR EXISTS(SELECT 1 FROM public.location_stock s WHERE s.shop_id=p_shop AND s.product_id=p_product
  AND (s.reserved_base<>0 OR s.physical_base<>(SELECT coalesce(sum(v.saleable_pieces+v.quarantined_pieces),0) FROM public.g16_pharmacy_lot_location v
   WHERE v.shop_id=s.shop_id AND v.product_id=s.product_id AND v.source_location_id=s.location_id AND v.transit_line_id IS NULL)))
 OR EXISTS(SELECT 1 FROM public.g16_pharmacy_lot_location v WHERE v.shop_id=p_shop AND v.product_id=p_product AND v.saleable_pieces+v.quarantined_pieces>0
  AND v.transit_line_id IS NULL AND NOT EXISTS(SELECT 1 FROM public.location_stock s WHERE s.shop_id=v.shop_id AND s.product_id=v.product_id AND s.location_id=v.source_location_id))
 OR EXISTS(SELECT 1 FROM public.branch_transfer_lines l WHERE l.shop_id=p_shop AND l.product_id=p_product
  AND (l.lost_base<>(SELECT coalesce(sum(r.pieces),0) FROM public.g16_pharmacy_transfer_lot_receipts r WHERE r.shop_id=l.shop_id AND r.transfer_line_id=l.id AND r.product_id=l.product_id AND r.lane='LOSS')
   OR l.quarantined_base<>(SELECT coalesce(sum(r.pieces),0) FROM public.g16_pharmacy_transfer_lot_receipts r WHERE r.shop_id=l.shop_id AND r.transfer_line_id=l.id AND r.product_id=l.product_id AND r.lane='QUARANTINE')
   OR l.dispatched_base<>(SELECT coalesce(sum(r.pieces),0) FROM public.g16_pharmacy_transfer_lot_receipts r WHERE r.shop_id=l.shop_id AND r.transfer_line_id=l.id AND r.product_id=l.product_id AND r.lane='DISPATCH')
   OR l.accepted_base<>(SELECT coalesce(sum(r.pieces),0) FROM public.g16_pharmacy_transfer_lot_receipts r WHERE r.shop_id=l.shop_id AND r.transfer_line_id=l.id AND r.product_id=l.product_id AND r.lane='ACCEPT')
   OR l.returned_base<>(SELECT coalesce(sum(r.pieces),0) FROM public.g16_pharmacy_transfer_lot_receipts r WHERE r.shop_id=l.shop_id AND r.transfer_line_id=l.id AND r.product_id=l.product_id AND r.lane='RETURN_START')
   OR l.return_received_base<>(SELECT coalesce(sum(r.pieces),0) FROM public.g16_pharmacy_transfer_lot_receipts r WHERE r.shop_id=l.shop_id AND r.transfer_line_id=l.id AND r.product_id=l.product_id AND r.lane='RETURN_RECEIVE')
   OR l.dispatched_base-l.accepted_base-l.quarantined_base-l.returned_base-l.lost_base<>(SELECT coalesce(sum(v.transit_pieces),0) FROM public.g16_pharmacy_lot_location v WHERE v.shop_id=l.shop_id AND v.product_id=l.product_id AND v.transit_line_id=l.id AND v.transit_phase='FORWARD')
   OR l.returned_base-l.return_received_base<>(SELECT coalesce(sum(v.transit_pieces),0) FROM public.g16_pharmacy_lot_location v WHERE v.shop_id=l.shop_id AND v.product_id=l.product_id AND v.transit_line_id=l.id AND v.transit_phase='REVERSE')))
 OR NOT EXISTS(SELECT 1 FROM public.catalog_products p WHERE p.shop_id=p_shop AND p.id=p_product
  AND p.reserved_pieces=0 AND p.stock_on_hand=(SELECT coalesce(sum(v.saleable_pieces+v.quarantined_pieces),0) FROM public.g16_pharmacy_lot_location v WHERE v.shop_id=p.shop_id AND v.product_id=p.id))
 THEN RAISE EXCEPTION 'G16_PHARMACY_LOCATION_CONSERVATION_REQUIRED' USING ERRCODE='23514'; END IF;
 END $conserve$;
CREATE OR REPLACE FUNCTION public.g16_pharmacy_verify_transfer_event() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $verify$
DECLARE p record; total bigint:=0; observed bigint; matched uuid[];
BEGIN
 IF NEW.action NOT IN('DISPATCH','RECEIVE','RETURN_RECEIVE') THEN RETURN NULL; END IF;
 IF NEW.shop_id IS DISTINCT FROM NULLIF(current_setting('app.shop_id',true),'')::uuid THEN RAISE EXCEPTION 'G16_PHARMACY_TRANSFER_SCOPE_REQUIRED' USING ERRCODE='42501'; END IF;
 FOR p IN SELECT * FROM public.g16_pharmacy_transfer_lanes(NEW.shop_id,NEW.id) LOOP
  SELECT coalesce(sum(r.pieces),0),coalesce(array_agg(r.batch_id ORDER BY r.batch_id),'{}') INTO observed,matched
   FROM public.g16_pharmacy_transfer_lot_receipts r WHERE r.shop_id=NEW.shop_id AND r.transfer_event_id=NEW.id AND r.transfer_line_id=p.line_id
    AND r.product_id=p.product_id AND r.lane=p.lane AND r.location_id IS NOT DISTINCT FROM p.location_id AND r.xmin::text=pg_current_xact_id()::text;
  IF observed<>p.quantity OR matched IS DISTINCT FROM p.ids THEN RAISE EXCEPTION 'G16_PHARMACY_TRANSFER_EXACT_RECEIPT_REQUIRED' USING ERRCODE='23514'; END IF;
  IF p.movement_kind IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.location_stock_events s WHERE s.shop_id=NEW.shop_id AND s.source_id=NEW.id AND s.source_kind=p.movement_kind
   AND s.product_id=p.product_id AND s.location_id=p.location_id AND s.actor_user_id=NEW.actor_user_id AND s.delta_physical_base=p.delta AND s.delta_reserved_base=0 AND s.xmin::text=pg_current_xact_id()::text)
  THEN RAISE EXCEPTION 'G16_PHARMACY_TRANSFER_ORIGINAL_LOCATION_MOVEMENT_REQUIRED' USING ERRCODE='23514'; END IF;
  IF p.lane='LOSS' AND NOT EXISTS(SELECT 1 FROM public.stock_movements m
   WHERE m.shop_id=NEW.shop_id AND m.product_id=p.product_id AND m.kind='OUT' AND m.actor_user_id=NEW.actor_user_id
   AND m.location_id IS NULL AND m.delta_pieces=-p.quantity AND m.reason='G16 approved transfer loss '||NEW.id::text
   AND m.xmin::text=pg_current_xact_id()::text)
   THEN RAISE EXCEPTION 'G16_PHARMACY_LOSS_ORIGINAL_STOCK_MOVEMENT_REQUIRED' USING ERRCODE='23514'; END IF;
   total:=total+cardinality(p.ids);
  PERFORM public.g16_pharmacy_verify_product(NEW.shop_id,p.product_id);
 END LOOP;
 IF total<>(SELECT count(*) FROM public.g16_pharmacy_transfer_lot_receipts r WHERE r.shop_id=NEW.shop_id AND r.transfer_event_id=NEW.id)
 THEN RAISE EXCEPTION 'G16_PHARMACY_TRANSFER_UNEXPECTED_RECEIPTS' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $verify$;
CREATE OR REPLACE FUNCTION public.pharmacy092_apply_canonical_movement() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $func$
DECLARE ctrl record; prod record; b record; s record;
  stock_needed bigint; cut bigint; used bigint; returned bigint;
  receipt_batch uuid; source_movement uuid; origin_count integer;
  current_day date; global_ok boolean; v_factor bigint:=1; v_quantity numeric; v_base bigint; v_selling_unit uuid;
BEGIN
  SELECT * INTO ctrl FROM pharmacy_product_controls
   WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id FOR SHARE;
  IF ctrl.product_id IS NULL THEN RETURN NEW; END IF;
   IF NEW.kind='OUT' AND NEW.location_id IS NULL AND NEW.delta_pieces<0
      AND pg_has_role(session_user,'ozzyl_g16_executor','USAGE')
      AND EXISTS(SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE')
      AND EXISTS(SELECT 1 FROM public.branch_transfer_events ev
        WHERE ev.shop_id=NEW.shop_id AND ev.action='RECEIVE' AND ev.actor_user_id=NEW.actor_user_id
        AND ev.xmin::text=pg_current_xact_id()::text AND NEW.reason='G16 approved transfer loss '||ev.id::text
        AND -NEW.delta_pieces=(SELECT coalesce(sum(r.pieces),0) FROM public.g16_pharmacy_transfer_lot_receipts r
          WHERE r.shop_id=ev.shop_id AND r.transfer_event_id=ev.id AND r.product_id=NEW.product_id AND r.lane='LOSS'
            AND r.xmin::text=pg_current_xact_id()::text))
      THEN
       IF NOT EXISTS(SELECT 1 FROM public.pharmacy_operator_approvals a JOIN public.memberships m
        ON m.shop_id=a.shop_id AND m.user_id=a.user_id WHERE a.shop_id=NEW.shop_id AND a.user_id=NEW.actor_user_id
        AND a.active AND m.active AND m.role='OWNER' AND m.invite_revoked_at IS NULL FOR SHARE OF a,m)
        THEN RAISE EXCEPTION 'G16_PHARMACY_LOSS_OPERATOR_REQUIRED' USING ERRCODE='42501'; END IF;
       RETURN NEW;
   END IF;
  IF EXISTS(SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE') THEN
    IF NEW.shop_id IS DISTINCT FROM NULLIF(current_setting('app.shop_id',true),'')::uuid
      OR session_user<>'ozzyl_app' OR NEW.kind<>'SALE' OR NEW.location_id IS NULL OR NEW.handover_line_id IS NOT NULL
      OR NOT EXISTS(SELECT 1 FROM public.location_stock_events e
        WHERE e.shop_id=NEW.shop_id AND e.product_id=NEW.product_id AND e.location_id=NEW.location_id
        AND e.source_kind='SALE' AND e.source_id=NEW.invoice_line_id AND e.actor_user_id=NEW.actor_user_id
        AND e.delta_physical_base=NEW.delta_pieces AND e.delta_reserved_base=0 AND e.xmin::text=pg_current_xact_id()::text)
      OR EXISTS(SELECT 1 FROM public.g16_pharmacy_lot_location v WHERE v.shop_id=NEW.shop_id AND v.product_id=NEW.product_id
        AND NOT v.location_proven)
    THEN RAISE EXCEPTION 'PHARMACY_LOCATION_SALE_SOURCE_REQUIRED' USING ERRCODE='23514'; END IF;
  END IF;

  SELECT approved INTO global_ok FROM pharmacy_global_authority WHERE singleton_id=1 FOR SHARE;
  IF NEW.kind IN('SALE','IN') AND (
    NOT ctrl.enabled OR NOT COALESCE(global_ok,false) OR ctrl.legal_class<>'OTC'
    OR ctrl.regulatory_verified_at IS NULL OR ctrl.approved_at IS NULL)
    THEN RAISE EXCEPTION 'PHARMACY_REGULATORY_APPROVAL_MISSING' USING ERRCODE='23514';
  END IF;
  SELECT * INTO prod FROM catalog_products
   WHERE shop_id=NEW.shop_id AND id=NEW.product_id FOR UPDATE;
  IF (NEW.kind IN('SALE','IN') AND NOT prod.active)
    OR NOT prod.track_stock OR prod.unit_code<>'PCS'
    THEN RAISE EXCEPTION 'PHARMACY_PRODUCT_NOT_STOCK_ELIGIBLE' USING ERRCODE='23514';
  END IF;
  IF NEW.kind='SALE' AND NOT EXISTS(
      SELECT 1 FROM pharmacy_operator_approvals a
      JOIN memberships m ON m.shop_id=a.shop_id AND m.user_id=a.user_id
      WHERE a.shop_id=NEW.shop_id AND a.user_id=NEW.actor_user_id
       AND a.active AND m.active AND m.invite_revoked_at IS NULL
       AND m.role IN ('OWNER','CASHIER') FOR SHARE OF a,m)
    THEN RAISE EXCEPTION 'PHARMACY_DISPENSER_NOT_AUTHORIZED' USING ERRCODE='23514';
  END IF;
  current_day=(transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date;
  stock_needed=abs(NEW.delta_pieces);
  IF NEW.kind='SALE' THEN
    IF NEW.delta_pieces>=0 OR NEW.invoice_line_id IS NULL THEN
      RAISE EXCEPTION 'PHARMACY_SALE_IDENTITY_INVALID' USING ERRCODE='23514';
    END IF;
    -- The original invoice snapshot, not current catalog price or browser input,
    -- defines the indivisible selling increment. Separate complete packs may
    -- use different lots; a single pack must never blend batch identities.
    IF EXISTS(SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE') THEN
      SELECT COALESCE(l.selling_factor,1),l.quantity,l.base_stock_units,l.selling_unit_id
        INTO v_factor,v_quantity,v_base,v_selling_unit FROM public.invoice_lines l
        JOIN public.invoices i ON i.shop_id=l.shop_id AND i.id=l.invoice_id
        WHERE l.shop_id=NEW.shop_id AND l.id=NEW.invoice_line_id AND l.product_id=NEW.product_id
        AND l.unit_code='PCS' AND NOT i.tracked_order AND i.status='POSTED'
        AND l.xmin::text=pg_current_xact_id()::text AND i.xmin::text=pg_current_xact_id()::text
        AND l.bundle_base_factor IS NULL AND l.scale_base_units IS NULL;
      IF NOT FOUND OR v_factor IS NULL OR v_factor<1 OR v_factor>1000000000
       OR v_quantity IS NULL OR v_quantity<1 OR v_quantity<>trunc(v_quantity)
       OR v_quantity*v_factor<>stock_needed
       OR (v_selling_unit IS NOT NULL AND v_base IS DISTINCT FROM stock_needed)
       OR (v_selling_unit IS NULL AND v_factor<>1)
      THEN RAISE EXCEPTION 'PHARMACY_LOCATION_WHOLE_UNIT_REQUIRED' USING ERRCODE='23514'; END IF;
    END IF;
    FOR b IN SELECT id,saleable_pieces,expires_on FROM pharmacy_batches
       WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id
        AND NOT recalled AND expires_on>current_day AND saleable_pieces>0
        AND (NOT EXISTS(SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE') OR quarantined_pieces=0)
        AND (NOT EXISTS(SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE')
          OR EXISTS(SELECT 1 FROM public.g16_pharmacy_lot_location v WHERE v.shop_id=pharmacy_batches.shop_id
            AND v.product_id=pharmacy_batches.product_id AND v.batch_id=pharmacy_batches.id
            AND v.location_proven AND v.source_location_id=NEW.location_id))
       ORDER BY expires_on,id FOR UPDATE
    LOOP
      EXIT WHEN stock_needed=0;
      cut=LEAST(stock_needed,(b.saleable_pieces/v_factor)*v_factor);
      IF cut=0 THEN CONTINUE; END IF;
      UPDATE pharmacy_batches SET saleable_pieces=saleable_pieces-cut
       WHERE shop_id=NEW.shop_id AND id=b.id;
      INSERT INTO pharmacy_batch_events(shop_id,product_id,batch_id,stock_movement_id,
        kind,pieces,saleable_delta,quarantine_delta)
       VALUES(NEW.shop_id,NEW.product_id,b.id,NEW.id,'SALE',cut,-cut,0);
      stock_needed=stock_needed-cut;
    END LOOP;
    IF stock_needed<>0 THEN
      RAISE EXCEPTION 'PHARMACY_FEFO_BATCH_SHORTFALL' USING ERRCODE='23514';
    END IF;
  ELSIF NEW.kind='IN' THEN
    receipt_batch=NULLIF(current_setting('app.pharmacy_receiving_batch',true),'')::uuid;
    IF receipt_batch IS NULL OR NEW.delta_pieces<=0
      THEN RAISE EXCEPTION 'PHARMACY_DOCUMENTED_BATCH_RECEIPT_REQUIRED'
        USING ERRCODE='23514';
    END IF;
    SELECT * INTO b FROM pharmacy_batches
     WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id AND id=receipt_batch
     FOR UPDATE;
    IF b.id IS NULL OR b.recalled OR b.expires_on<=current_day
       OR b.saleable_pieces<>0 OR b.quarantined_pieces<>0
      THEN RAISE EXCEPTION 'PHARMACY_RECEIPT_BATCH_NOT_SALEABLE'
       USING ERRCODE='23514';
    END IF;
    UPDATE pharmacy_batches SET saleable_pieces=stock_needed
     WHERE shop_id=NEW.shop_id AND id=b.id;
    INSERT INTO pharmacy_batch_events(shop_id,product_id,batch_id,stock_movement_id,
       kind,pieces,saleable_delta,quarantine_delta)
       VALUES(NEW.shop_id,NEW.product_id,b.id,NEW.id,'RECEIVE',stock_needed,stock_needed,0);
  ELSIF NEW.kind IN('VOID','REFUND','RETURN') THEN
    IF NEW.delta_pieces<=0 OR NEW.invoice_line_id IS NULL
      THEN RAISE EXCEPTION 'PHARMACY_RETURN_IDENTITY_INVALID' USING ERRCODE='23514';
    END IF;
    source_movement=NEW.reverses_id;
    IF source_movement IS NULL AND NEW.kind='RETURN' THEN
      SELECT count(DISTINCT m.id),min(m.id) INTO origin_count,source_movement
       FROM stock_movements m
       WHERE m.shop_id=NEW.shop_id AND m.product_id=NEW.product_id
         AND m.invoice_line_id=NEW.invoice_line_id AND m.kind='SALE';
      IF origin_count<>1 THEN
        RAISE EXCEPTION 'PHARMACY_EXACT_ORIGINAL_SALE_REQUIRED' USING ERRCODE='23514';
      END IF;
    END IF;
    IF NOT EXISTS(
      SELECT 1 FROM stock_movements m WHERE m.shop_id=NEW.shop_id AND m.id=source_movement
       AND m.product_id=NEW.product_id AND m.invoice_line_id=NEW.invoice_line_id
       AND m.kind='SALE')
      THEN RAISE EXCEPTION 'PHARMACY_ORIGINAL_SALE_IDENTITY_MISSING' USING ERRCODE='23514';
    END IF;
    FOR s IN SELECT e.id,e.batch_id,e.pieces,pb.expires_on
      FROM pharmacy_batch_events e
       JOIN pharmacy_batches pb ON pb.shop_id=e.shop_id AND pb.id=e.batch_id
      WHERE e.shop_id=NEW.shop_id AND e.stock_movement_id=source_movement
       AND e.kind='SALE'
      ORDER BY pb.expires_on,e.id FOR UPDATE OF e,pb
    LOOP
      EXIT WHEN stock_needed=0;
      SELECT COALESCE(SUM(e.pieces),0) INTO returned
       FROM pharmacy_batch_events e
       WHERE e.shop_id=NEW.shop_id AND e.original_sale_event_id=s.id;
      IF returned>s.pieces THEN
        RAISE EXCEPTION 'PHARMACY_BATCH_RETURN_OVERFLOW' USING ERRCODE='23514';
      END IF;
      used=LEAST(stock_needed,s.pieces-returned);
      IF used<=0 THEN CONTINUE; END IF;
      -- Never automatically return medicines to saleable inventory; a separate
      -- verified, lot-bound inspection authorization is required for release.
      UPDATE pharmacy_batches
        SET quarantined_pieces=quarantined_pieces+used
        WHERE shop_id=NEW.shop_id AND id=s.batch_id;
      INSERT INTO pharmacy_batch_events(shop_id,product_id,batch_id,stock_movement_id,
        original_sale_event_id,kind,pieces,saleable_delta,quarantine_delta)
       VALUES(NEW.shop_id,NEW.product_id,s.batch_id,NEW.id,s.id,
        'QUARANTINE_RETURN',used,0,used);
      stock_needed=stock_needed-used;
    END LOOP;
    IF stock_needed<>0 THEN
      RAISE EXCEPTION 'PHARMACY_RETURN_EXCEEDS_ORIGINAL_BATCH_SALE'
       USING ERRCODE='23514';
    END IF;
  ELSE
    RAISE EXCEPTION 'PHARMACY_BATCH_SOURCE_OPERATION_REQUIRED' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $func$;
CREATE OR REPLACE FUNCTION public.cogs_record_stock_movement()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v RECORD; unit TEXT; received_cost BIGINT;
        prior_cost BIGINT; recognized_cost BIGINT; next_asset BIGINT;
        next_unknown BIGINT; reason TEXT; evidence JSONB;
BEGIN
  BEGIN
    SELECT unit_code INTO unit FROM catalog_products
      WHERE shop_id=NEW.shop_id AND id=NEW.product_id;
    INSERT INTO cogs_product_valuations
      (shop_id,product_id,unit_code,on_hand_base,unknown_base,known_asset_minor)
    VALUES(NEW.shop_id,NEW.product_id,unit,NEW.before_pieces,NEW.before_pieces,0)
    ON CONFLICT (shop_id,product_id) DO NOTHING;
    SELECT * INTO v FROM cogs_product_valuations
      WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id FOR UPDATE;

    next_asset:=v.known_asset_minor;
    next_unknown:=v.unknown_base;
    recognized_cost:=NULL;
    reason:='MISSING_COST_EVIDENCE';
    evidence:='[]'::jsonb;
    IF v.on_hand_base<>NEW.before_pieces OR v.unit_code<>unit THEN
      -- Older out-of-band inventory activity: coverage becomes unknown, not 0.
      next_asset:=0;next_unknown:=NEW.after_pieces;
      reason:='STALE_SOURCE_VERSION';
    ELSIF NEW.kind='PURCHASE' THEN
      SELECT l.received_cost_minor INTO received_cost
      FROM purchase_receipt_lines l
      JOIN purchase_receipts r ON r.shop_id=l.shop_id AND r.id=l.receipt_id
      WHERE l.shop_id=NEW.shop_id AND l.id=NEW.purchase_receipt_line_id
        AND l.product_id=NEW.product_id
        AND l.received_base_units=NEW.delta_pieces
        AND l.stock_before=NEW.before_pieces AND l.stock_after=NEW.after_pieces;
      IF NOT FOUND THEN
        next_asset:=0;next_unknown:=NEW.after_pieces;
        reason:='MISSING_RECEIPT_PROVENANCE';
      ELSE
        next_asset:=v.known_asset_minor+received_cost;
        -- A pre-existing unknown opening taints future WAC until owner approval
        -- or all stock is physically exhausted. Never invent historical cost.
        IF v.unknown_base>0 THEN next_unknown:=NEW.after_pieces; END IF;
        reason:='NON_SALE_PURCHASE_ASSET';
        evidence:=jsonb_build_array(jsonb_build_object(
          'kind','VERIFIED_RECEIPT','referenceId',NEW.purchase_receipt_line_id::text,
          'sourceVersion',NEW.id::text));
      END IF;
    ELSIF NEW.kind='SALE' OR (
       NEW.kind='OUT' AND current_user='ozzyl_g16_bill_poster'
       AND pg_has_role(session_user,'ozzyl_g16_executor','USAGE')
       AND NEW.location_id IS NULL AND NEW.invoice_line_id IS NULL AND NEW.purchase_receipt_line_id IS NULL
       AND unit='PCS' AND NEW.delta_pieces<0 AND NEW.before_pieces+NEW.delta_pieces=NEW.after_pieces
       AND EXISTS(SELECT 1 FROM public.g16_shop_authority WHERE shop_id=NEW.shop_id AND mode='ACTIVE')
       AND EXISTS(SELECT 1 FROM public.branch_transfer_events ev JOIN public.branch_transfer_lines l ON l.shop_id=ev.shop_id AND l.transfer_id=ev.transfer_id
         JOIN LATERAL jsonb_array_elements(ev.event_detail->'lines') j ON j->>'lineId'=l.id::text
         WHERE ev.shop_id=NEW.shop_id AND ev.actor_user_id=NEW.actor_user_id AND ev.action='RECEIVE'
         AND ev.xmin::text=pg_current_xact_id()::text AND NEW.reason='G16 approved transfer loss '||ev.id::text
         AND l.product_id=NEW.product_id AND j->>'lostBase'=(-NEW.delta_pieces)::text)
       AND (NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id)
          OR EXISTS(SELECT 1 FROM public.branch_transfer_events ev WHERE ev.shop_id=NEW.shop_id AND ev.action='RECEIVE'
            AND ev.actor_user_id=NEW.actor_user_id AND ev.xmin::text=pg_current_xact_id()::text
            AND NEW.reason='G16 approved transfer loss '||ev.id::text
            AND -NEW.delta_pieces=(SELECT coalesce(sum(r.pieces),0) FROM public.g16_pharmacy_transfer_lot_receipts r
               WHERE r.shop_id=ev.shop_id AND r.transfer_event_id=ev.id AND r.product_id=NEW.product_id
                 AND r.lane='LOSS' AND r.xmin::text=pg_current_xact_id()::text)))
       AND NOT EXISTS(SELECT 1 FROM public.product_pack_allocations WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id)
       AND NOT EXISTS(SELECT 1 FROM public.product_bundle_components WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id)
       AND NOT EXISTS(SELECT 1 FROM public.catalog_product_variants WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id)
     ) OR (
       current_user='ozzyl_g16_bill_poster'
       AND (
         (NEW.kind='DAMAGE' AND pg_has_role(session_user,'ozzyl_g16_executor','USAGE')
          AND EXISTS(SELECT 1 FROM public.inventory_locations WHERE shop_id=NEW.shop_id AND id=NEW.location_id AND active AND kind='QUARANTINE'))
         OR
         (NEW.kind='SUPPLIER_RETURN' AND session_user='ozzyl_app'
          AND EXISTS(SELECT 1 FROM public.purchase_supplier_returns r
            JOIN public.purchase_receipt_lines l ON l.shop_id=r.shop_id AND l.id=r.purchase_receipt_line_id AND l.product_id=r.product_id AND l.receipt_id=r.receipt_id
            JOIN public.purchase_supplier_return_allocations a ON a.shop_id=r.shop_id AND a.return_id=r.id AND a.payable_id=r.payable_id
            WHERE r.shop_id=NEW.shop_id AND r.id=NEW.purchase_supplier_return_id AND r.product_id=NEW.product_id
             AND r.recorded_by=NEW.actor_user_id AND r.returned_base_units=-NEW.delta_pieces
             AND r.stock_before=NEW.before_pieces AND r.stock_after=NEW.after_pieces
             AND r.xmin::text=pg_current_xact_id()::text AND a.xmin::text=pg_current_xact_id()::text
             AND a.ap_offset_minor+a.receivable_minor=r.credit_minor
             AND EXISTS(SELECT 1 FROM public.stock_movements m WHERE m.shop_id=r.shop_id AND m.product_id=r.product_id
               AND m.purchase_receipt_line_id=l.id AND m.kind='PURCHASE'
               AND m.delta_pieces=l.received_base_units
               AND ((r.damaged_quarantine_location_id IS NULL AND m.location_id=NEW.location_id)
                 OR (r.damaged_quarantine_location_id=NEW.location_id AND EXISTS(SELECT 1 FROM public.inventory_locations q
                    WHERE q.shop_id=r.shop_id AND q.id=NEW.location_id AND q.active AND q.kind='QUARANTINE'))))
            ))
       )
       AND NEW.invoice_line_id IS NULL AND NEW.purchase_receipt_line_id IS NULL
       AND NEW.location_id IS NOT NULL AND unit='PCS'
       AND NEW.delta_pieces<0 AND NEW.before_pieces+NEW.delta_pieces=NEW.after_pieces
       AND EXISTS(SELECT 1 FROM public.g16_shop_authority WHERE shop_id=NEW.shop_id AND mode='ACTIVE')
       AND NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id)
       AND NOT EXISTS(SELECT 1 FROM public.product_pack_allocations WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id)
       AND (NOT EXISTS(SELECT 1 FROM public.product_selling_units WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id AND base_units_per_unit<>1)
          OR EXISTS(SELECT 1 FROM public.electronics_product_profiles WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id AND serial_tracking_enabled))
       AND NOT EXISTS(SELECT 1 FROM public.product_bundle_components WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id)
       AND NOT EXISTS(SELECT 1 FROM public.catalog_product_variants WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id)
     ) THEN
      IF v.unknown_base=0 AND v.on_hand_base>0 AND
          v.known_asset_minor>=0 AND NEW.delta_pieces<0 THEN
        recognized_cost:=floor((2::numeric*v.known_asset_minor*
          (-NEW.delta_pieces)+v.on_hand_base)/(2::numeric*v.on_hand_base))::bigint;
        next_asset:=v.known_asset_minor-recognized_cost;
        next_unknown:=0;reason:=NULL;
        -- A sale, qualified disposal or ordinary supplier return consumes the same original shop WAC.
        -- A stock pool may contain BOTH approved opening inventory and
        -- later verified purchases. The cost provenance must not erase either.
        -- If there are too many source records to prove completeness, fail
        -- closed to UNKNOWN, never present a partial provenance as full COGS.
        SELECT COALESCE(jsonb_agg(to_jsonb(s) ORDER BY s."referenceId"),'[]'::jsonb)
          INTO evidence FROM (
          SELECT 'VERIFIED_RECEIPT'::text AS kind,
                 e.source_purchase_receipt_line_id::text AS "referenceId",
                 e.valuation_version::text AS "sourceVersion"
            FROM cogs_stock_events e
            WHERE e.shop_id=NEW.shop_id AND e.product_id=NEW.product_id
              AND e.kind='PURCHASE' AND e.source_purchase_receipt_line_id IS NOT NULL
          UNION ALL
          SELECT 'APPROVED_OPENING'::text AS kind,
                 o.id::text AS "referenceId",
                 o.recorded_at::text AS "sourceVersion"
            FROM cogs_opening_evidence o
            WHERE o.shop_id=NEW.shop_id AND o.product_id=NEW.product_id
          LIMIT 501
          ) s;
        IF jsonb_array_length(evidence)=0 OR jsonb_array_length(evidence)>500 THEN
          evidence:='[]'::jsonb;
          recognized_cost:=NULL;reason:='MISSING_COST_EVIDENCE';
          next_asset:=0;next_unknown:=NEW.after_pieces;
        END IF;
      ELSE
        reason:='MIXED_UNKNOWN_STOCK';next_unknown:=NEW.after_pieces;
      END IF;
    ELSIF NEW.kind='RETURN' THEN
      -- Restore previously recognized physical COGS only for an actual
      -- inspected/received tracked return. Never infer a current catalog cost
      -- or cash refund from the return. Cumulative half-up allocates the
      -- original immutable sale cost across several partial return events.
      IF v.unknown_base=0 AND NEW.invoice_line_id IS NOT NULL
          AND NEW.delta_pieces>0
          AND (NEW.order_return_id IS NOT NULL OR NEW.order_partial_return_id IS NOT NULL)
      THEN
        DECLARE
          sold_base BIGINT; sold_cost BIGINT; sale_count BIGINT; sale_evidence_count BIGINT;
          sale_cost_count BIGINT;
          returned_base BIGINT; returned_cost BIGINT; return_count BIGINT;
          return_evidence_count BIGINT; return_cost_count BIGINT;
          next_cumulative BIGINT; target_recovered BIGINT;
        BEGIN
          SELECT COALESCE(SUM(-m.delta_pieces),0),
                 COALESCE(SUM(e.cost_minor),0),COUNT(*),COUNT(e.id),COUNT(e.cost_minor)
          INTO sold_base,sold_cost,sale_count,sale_evidence_count,sale_cost_count
          FROM stock_movements m
          LEFT JOIN cogs_stock_events e
            ON e.shop_id=m.shop_id AND e.stock_movement_id=m.id
          WHERE m.shop_id=NEW.shop_id AND m.invoice_line_id=NEW.invoice_line_id
            AND m.product_id=NEW.product_id AND m.kind='SALE';

          SELECT COALESCE(SUM(m.delta_pieces),0),
                 COALESCE(SUM(e.cost_minor),0),COUNT(*),COUNT(e.id),COUNT(e.cost_minor)
          INTO returned_base,returned_cost,return_count,return_evidence_count,return_cost_count
          FROM stock_movements m
          LEFT JOIN cogs_stock_events e
            ON e.shop_id=m.shop_id AND e.stock_movement_id=m.id
          WHERE m.shop_id=NEW.shop_id AND m.invoice_line_id=NEW.invoice_line_id
            AND m.product_id=NEW.product_id AND m.kind='RETURN'
            AND m.id<>NEW.id;

          next_cumulative:=returned_base+NEW.delta_pieces;
          IF sold_base>0 AND next_cumulative<=sold_base
            AND sale_count=sale_evidence_count AND sale_count=sale_cost_count AND sale_count>0
            AND return_count=return_evidence_count AND return_count=return_cost_count
            AND returned_cost<=sold_cost
          THEN
            target_recovered:=floor((2::numeric*sold_cost*next_cumulative
                +sold_base)/(2::numeric*sold_base))::bigint;
            recognized_cost:=target_recovered-returned_cost;
            IF recognized_cost>=0 AND recognized_cost<=sold_cost-returned_cost THEN
              next_asset:=v.known_asset_minor+recognized_cost;
              next_unknown:=0;reason:=NULL;
              -- Carry the original verified receipt/opening source identities.
              -- An original SALE movement ID is NOT a purchase receipt.
              SELECT COALESCE(jsonb_agg(DISTINCT src.value),'[]'::jsonb)
              INTO evidence
              FROM stock_movements m JOIN cogs_stock_events e
                ON e.shop_id=m.shop_id AND e.stock_movement_id=m.id
              JOIN LATERAL jsonb_array_elements(e.source_evidence) src(value) ON true
              WHERE m.shop_id=NEW.shop_id AND m.invoice_line_id=NEW.invoice_line_id
                AND m.product_id=NEW.product_id AND m.kind='SALE'
                AND e.cost_minor IS NOT NULL;
              IF jsonb_array_length(evidence)=0 OR jsonb_array_length(evidence)>500 THEN
                recognized_cost:=NULL;reason:='MISSING_COST_EVIDENCE';
                next_asset:=v.known_asset_minor;next_unknown:=NEW.after_pieces;
              END IF;
            END IF;
          END IF;
        END;
      END IF;
      IF recognized_cost IS NULL THEN
        reason:='LEGACY_NO_IMMUTABLE_SNAPSHOT';next_unknown:=NEW.after_pieces;
      END IF;
    ELSIF NEW.kind='REFUND' AND current_user='ozzyl_g16_bill_poster' AND session_user='ozzyl_app'
      AND NEW.location_id IS NOT NULL AND NEW.invoice_line_id IS NOT NULL AND NEW.reverses_id IS NOT NULL
      AND NEW.delta_pieces>0 AND NEW.before_pieces+NEW.delta_pieces=NEW.after_pieces
      AND unit='PCS' AND EXISTS(SELECT 1 FROM public.g16_shop_authority WHERE shop_id=NEW.shop_id AND mode='ACTIVE')
      AND NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id)
      AND NOT EXISTS(SELECT 1 FROM public.product_pack_allocations WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id)
      AND NOT EXISTS(SELECT 1 FROM public.catalog_product_variants WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id)
      AND NOT EXISTS(SELECT 1 FROM public.product_bundle_components WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id)
      THEN
      -- Protected original inspected immediate return writer only. For a mixed
      -- line, the existing deferred guard verifies the exact intact/damaged
      -- partition in the same transaction. Allocate the immutable sale WAC
      -- by the physical restored share; no asset recovery for missing units.
      IF v.unknown_base=0 THEN
        SELECT floor((2::numeric*e.cost_minor*NEW.delta_pieces+(-sale.delta_pieces))/(2::numeric*(-sale.delta_pieces)))::bigint,e.source_evidence INTO prior_cost,evidence
        FROM public.stock_movements sale
        JOIN public.cogs_stock_events e ON e.shop_id=sale.shop_id AND e.stock_movement_id=sale.id
          AND e.product_id=sale.product_id AND e.invoice_line_id=sale.invoice_line_id AND e.kind='SALE'
        JOIN public.invoice_lines l ON l.shop_id=sale.shop_id AND l.id=sale.invoice_line_id
        JOIN public.invoices i ON i.shop_id=l.shop_id AND i.id=l.invoice_id
        JOIN public.refund_records r ON r.shop_id=i.shop_id AND r.invoice_id=i.id
        WHERE sale.shop_id=NEW.shop_id AND sale.id=NEW.reverses_id AND sale.kind='SALE'
          AND sale.product_id=NEW.product_id AND sale.invoice_line_id=NEW.invoice_line_id
          AND sale.location_id=NEW.location_id AND l.source_location_id=NEW.location_id
          AND sale.handover_line_id IS NULL AND sale.delta_pieces<0 AND -sale.delta_pieces>=NEW.delta_pieces
          AND l.product_id=NEW.product_id AND l.bundle_base_factor IS NULL AND l.scale_base_units IS NULL
          AND l.quantity*COALESCE(l.selling_factor,1)=-sale.delta_pieces
          AND (sale.delta_pieces=-NEW.delta_pieces OR EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups g
            WHERE g.shop_id=sale.shop_id AND g.invoice_line_id=sale.invoice_line_id AND g.product_id=sale.product_id AND g.source_kind='SALE' AND g.location_id=sale.location_id))
          AND NOT i.tracked_order AND i.status='POSTED' AND i.paid_minor=i.total_minor
          AND i.cashier_user_id=sale.actor_user_id
          AND r.xmin::text=pg_current_xact_id()::text AND r.actor_user_id=NEW.actor_user_id
          AND r.amount_minor=i.total_minor AND r.partial_return_id IS NULL
          AND e.physical_base=sale.delta_pieces AND e.on_hand_before=sale.before_pieces AND e.on_hand_after=sale.after_pieces
          AND e.unknown_before=0 AND e.unknown_after=0 AND e.unknown_reason IS NULL
          AND e.asset_before-e.asset_after=e.cost_minor AND e.cost_minor IS NOT NULL
          AND jsonb_array_length(e.source_evidence) BETWEEN 1 AND 500
          AND NOT EXISTS(SELECT 1 FROM public.stock_movements x WHERE x.shop_id=sale.shop_id AND x.reverses_id=sale.id AND x.id<>NEW.id);
        IF FOUND AND prior_cost IS NOT NULL AND v.known_asset_minor+prior_cost<=9007199254740991 THEN
          recognized_cost:=prior_cost;reason:=NULL;next_asset:=v.known_asset_minor+prior_cost;
        END IF;
      END IF;
      IF recognized_cost IS NULL THEN
        reason:='LEGACY_NO_IMMUTABLE_SNAPSHOT';next_unknown:=NEW.after_pieces;evidence:='[]'::jsonb;
      END IF;
    ELSIF NEW.kind='VOID' THEN
      SELECT cost_minor INTO prior_cost FROM cogs_stock_events
        WHERE shop_id=NEW.shop_id AND stock_movement_id=NEW.reverses_id AND kind='SALE';
      IF FOUND AND prior_cost IS NOT NULL AND v.unknown_base=0 THEN
        recognized_cost:=prior_cost;reason:=NULL;next_asset:=v.known_asset_minor+prior_cost;
      ELSE
        reason:='LEGACY_NO_IMMUTABLE_SNAPSHOT';next_unknown:=NEW.after_pieces;
      END IF;
    ELSE
      -- Manual IN/OUT/CORRECTION, unqualified DAMAGE, uncertain returns or old stock:
      -- do not fabricate COGS without an authenticated immutable source.
      reason:='MISSING_COST_EVIDENCE';next_unknown:=NEW.after_pieces;
    END IF;
    IF NEW.after_pieces=0 THEN next_asset:=0;next_unknown:=0; END IF;
    IF next_asset<0 OR next_asset>9007199254740991 THEN
      RAISE EXCEPTION 'COGS_ASSET_BOUNDS' USING ERRCODE='23514';
    END IF;
    UPDATE cogs_product_valuations SET
      on_hand_base=NEW.after_pieces,unknown_base=next_unknown,
      known_asset_minor=next_asset,version=version+1,updated_at=now()
      WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id;
    INSERT INTO cogs_stock_events
      (shop_id,product_id,stock_movement_id,invoice_line_id,
       source_purchase_receipt_line_id,kind,physical_base,on_hand_before,on_hand_after,
       valuation_version,asset_before,asset_after,unknown_before,unknown_after,
       cost_minor,unknown_reason,source_evidence)
    VALUES (NEW.shop_id,NEW.product_id,NEW.id,NEW.invoice_line_id,
      NEW.purchase_receipt_line_id,NEW.kind,NEW.delta_pieces,
      NEW.before_pieces,NEW.after_pieces,v.version+1,
      v.known_asset_minor,next_asset,v.unknown_base,next_unknown,
      recognized_cost,reason,evidence);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'COGS_SIDECAR_SKIPPED: SQLSTATE %, event %, cause %',
      SQLSTATE,NEW.id,SQLERRM;
    -- Never prevent the clinical equivalent of a valid billing operation.
  END;
  RETURN NEW;
END $$;
