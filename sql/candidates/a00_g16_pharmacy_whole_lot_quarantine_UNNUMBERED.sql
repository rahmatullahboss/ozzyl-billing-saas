-- QA-only successor to original #71 whole-lot transfer receipts; no competing stock ledger.
-- Reclassify only the exact whole remaining lot actually received into the
-- original destination quarantine location. No automatic release, loss or disposal.
ALTER TABLE public.g16_pharmacy_transfer_lot_receipts DROP CONSTRAINT g16_pharmacy_transfer_lot_receipts_lane_check,
 ADD CONSTRAINT g16_pharmacy_transfer_lot_receipts_lane_check CHECK(lane IN('DISPATCH','ACCEPT','RETURN_START','RETURN_RECEIVE','QUARANTINE'));
-- The existing protected posting role, never app/executor, can reclassify the
-- two original batch counters in the original authorized transfer function.
GRANT UPDATE(saleable_pieces,quarantined_pieces) ON public.pharmacy_batches TO ozzyl_g16_bill_poster;
CREATE FUNCTION public.g16_pharmacy_quarantine_admitted() RETURNS boolean
 LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog,public AS $$ SELECT true $$;
REVOKE ALL ON FUNCTION public.g16_pharmacy_quarantine_admitted() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.g16_pharmacy_quarantine_admitted() TO ozzyl_app,ozzyl_g16_executor;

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
  SELECT COALESCE(sum(a.saleable_delta),0)-qhold.pieces=b.saleable_pieces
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
     FROM public.g16_pharmacy_transfer_lot_receipts r WHERE r.shop_id=b.shop_id AND r.batch_id=b.id AND r.lane<>'RETURN_START'
    UNION ALL
    SELECT NULL::uuid,r.transfer_line_id,'FORWARD',CASE WHEN r.lane='DISPATCH' THEN r.pieces ELSE -r.pieces END
     FROM public.g16_pharmacy_transfer_lot_receipts r WHERE r.shop_id=b.shop_id AND r.batch_id=b.id AND r.lane IN('DISPATCH','ACCEPT','RETURN_START','QUARANTINE')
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
    OR (quantity>0 AND (spec.lane='LOSS' OR (spec.lane='QUARANTINE' AND spec.loc IS NULL)))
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
  IF p.lane='QUARANTINE' THEN
   IF p_role<>'OWNER' OR length(btrim(COALESCE(e.event_detail->>'inspectionEvidence',''))) NOT BETWEEN 12 AND 1000
   THEN RAISE EXCEPTION 'G16_PHARMACY_QUARANTINE_OWNER_INSPECTION_REQUIRED' USING ERRCODE='42501'; END IF;
   SELECT q.* INTO loc FROM public.inventory_locations q
    JOIN public.inventory_locations d ON d.shop_id=q.shop_id AND d.id=e.destination_location_id
    WHERE q.shop_id=p_shop AND q.id=p.location_id AND q.active AND q.kind='QUARANTINE'
     AND q.branch_id IS NOT DISTINCT FROM d.branch_id AND q.id NOT IN(e.source_location_id,e.destination_location_id)
    FOR SHARE OF q,d;
   IF NOT FOUND THEN RAISE EXCEPTION 'G16_PHARMACY_QUARANTINE_LOCATION_INVALID' USING ERRCODE='23514'; END IF;
   IF loc.branch_id IS NOT NULL THEN PERFORM public.g16_lock_active_branch(p_shop,loc.branch_id,p_actor,p_role); END IF;
  END IF;
  PERFORM 1 FROM public.catalog_products WHERE shop_id=p_shop AND id=p.product_id AND active AND track_stock AND unit_code='PCS' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'G16_PHARMACY_TRANSFER_PRODUCT_DENIED' USING ERRCODE='23514'; END IF;
  total:=0;
  FOREACH bid IN ARRAY p.ids LOOP
   SELECT q.*,b.recalled,b.expires_on INTO v FROM public.g16_pharmacy_lot_location q JOIN public.pharmacy_batches b ON b.shop_id=q.shop_id AND b.id=q.batch_id AND b.product_id=q.product_id
    WHERE q.shop_id=p_shop AND q.batch_id=bid AND q.product_id=p.product_id AND q.location_proven AND q.saleable_pieces>0 AND q.quarantined_pieces=0;
   IF NOT FOUND OR
    (p.lane='DISPATCH' AND (v.source_location_id IS DISTINCT FROM e.source_location_id OR v.transit_line_id IS NOT NULL))
    OR (p.lane IN('ACCEPT','RETURN_START','QUARANTINE') AND (v.transit_line_id IS DISTINCT FROM p.line_id OR v.transit_phase IS DISTINCT FROM 'FORWARD'))
    OR (p.lane='RETURN_RECEIVE' AND (v.transit_line_id IS DISTINCT FROM p.line_id OR v.transit_phase IS DISTINCT FROM 'REVERSE'))
    OR (p.lane IN('DISPATCH','ACCEPT') AND (v.recalled OR v.expires_on<=(transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date))
   THEN RAISE EXCEPTION 'G16_PHARMACY_BATCH_CUSTODY_MISMATCH' USING ERRCODE='23514'; END IF;
   total:=total+v.saleable_pieces;
   INSERT INTO public.g16_pharmacy_transfer_lot_receipts(shop_id,transfer_event_id,transfer_line_id,product_id,batch_id,lane,pieces,location_id)
    VALUES(p_shop,p_event,p.line_id,p.product_id,bid,p.lane,v.saleable_pieces,p.location_id);
   IF p.lane='QUARANTINE' THEN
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
  AND (l.lost_base<>0
   OR l.quarantined_base<>(SELECT coalesce(sum(r.pieces),0) FROM public.g16_pharmacy_transfer_lot_receipts r WHERE r.shop_id=l.shop_id AND r.transfer_line_id=l.id AND r.product_id=l.product_id AND r.lane='QUARANTINE')
   OR l.dispatched_base<>(SELECT coalesce(sum(r.pieces),0) FROM public.g16_pharmacy_transfer_lot_receipts r WHERE r.shop_id=l.shop_id AND r.transfer_line_id=l.id AND r.product_id=l.product_id AND r.lane='DISPATCH')
   OR l.accepted_base<>(SELECT coalesce(sum(r.pieces),0) FROM public.g16_pharmacy_transfer_lot_receipts r WHERE r.shop_id=l.shop_id AND r.transfer_line_id=l.id AND r.product_id=l.product_id AND r.lane='ACCEPT')
   OR l.returned_base<>(SELECT coalesce(sum(r.pieces),0) FROM public.g16_pharmacy_transfer_lot_receipts r WHERE r.shop_id=l.shop_id AND r.transfer_line_id=l.id AND r.product_id=l.product_id AND r.lane='RETURN_START')
   OR l.return_received_base<>(SELECT coalesce(sum(r.pieces),0) FROM public.g16_pharmacy_transfer_lot_receipts r WHERE r.shop_id=l.shop_id AND r.transfer_line_id=l.id AND r.product_id=l.product_id AND r.lane='RETURN_RECEIVE')
   OR l.dispatched_base-l.accepted_base-l.quarantined_base-l.returned_base<>(SELECT coalesce(sum(v.transit_pieces),0) FROM public.g16_pharmacy_lot_location v WHERE v.shop_id=l.shop_id AND v.product_id=l.product_id AND v.transit_line_id=l.id AND v.transit_phase='FORWARD')
   OR l.returned_base-l.return_received_base<>(SELECT coalesce(sum(v.transit_pieces),0) FROM public.g16_pharmacy_lot_location v WHERE v.shop_id=l.shop_id AND v.product_id=l.product_id AND v.transit_line_id=l.id AND v.transit_phase='REVERSE')))
 OR NOT EXISTS(SELECT 1 FROM public.catalog_products p WHERE p.shop_id=p_shop AND p.id=p_product
  AND p.reserved_pieces=0 AND p.stock_on_hand=(SELECT coalesce(sum(v.saleable_pieces+v.quarantined_pieces),0) FROM public.g16_pharmacy_lot_location v WHERE v.shop_id=p.shop_id AND v.product_id=p.id))
 THEN RAISE EXCEPTION 'G16_PHARMACY_LOCATION_CONSERVATION_REQUIRED' USING ERRCODE='23514'; END IF;
 END $conserve$;

CREATE OR REPLACE FUNCTION public.g16_pharmacy_location_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $guard$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE')
 OR NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls p WHERE p.shop_id=NEW.shop_id AND p.product_id=NEW.product_id) THEN RETURN NEW; END IF;
 IF NEW.delta_reserved_base<>0 THEN RAISE EXCEPTION 'G16_PHARMACY_RESERVED_CUSTODY_PENDING' USING ERRCODE='23514'; END IF;
 IF session_user='ozzyl_app' AND ((NEW.source_kind='GRN' AND NEW.delta_physical_base>0) OR (NEW.source_kind='SALE' AND NEW.delta_physical_base<0)) THEN RETURN NEW; END IF;
 IF pg_has_role(session_user,'ozzyl_g16_executor','USAGE') AND NEW.source_kind IN('TRANSFER_DISPATCH','TRANSFER_ACCEPT','TRANSFER_RETURN','TRANSFER_QUARANTINE')
 AND EXISTS(SELECT 1 FROM public.branch_transfer_events e WHERE e.shop_id=NEW.shop_id AND e.id=NEW.source_id AND e.actor_user_id=NEW.actor_user_id AND e.xmin::text=pg_current_xact_id()::text)
 AND NEW.delta_physical_base=(SELECT coalesce(sum(CASE WHEN r.lane='DISPATCH' THEN -r.pieces ELSE r.pieces END),0)
  FROM public.g16_pharmacy_transfer_lot_receipts r WHERE r.shop_id=NEW.shop_id AND r.transfer_event_id=NEW.source_id AND r.product_id=NEW.product_id
    AND r.location_id=NEW.location_id AND r.lane=CASE NEW.source_kind WHEN 'TRANSFER_DISPATCH' THEN 'DISPATCH' WHEN 'TRANSFER_ACCEPT' THEN 'ACCEPT' WHEN 'TRANSFER_QUARANTINE' THEN 'QUARANTINE' ELSE 'RETURN_RECEIVE' END
    AND r.xmin::text=pg_current_xact_id()::text)
 THEN RETURN NEW; END IF;
 RAISE EXCEPTION 'G16_PHARMACY_LOCATION_OPERATION_NOT_CERTIFIED' USING ERRCODE='23514';
END $guard$;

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
