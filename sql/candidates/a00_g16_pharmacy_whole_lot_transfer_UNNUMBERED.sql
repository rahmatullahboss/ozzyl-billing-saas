-- QA-only: exact whole remaining original pharmacy lot travel. The canonical
-- branch event, stock event and pharmacy batch balances remain authoritative.
-- Append only attribution evidence; no independently mutable physical ledger.
CREATE TABLE public.g16_pharmacy_transfer_lot_receipts(
 shop_id uuid NOT NULL, transfer_event_id uuid NOT NULL, transfer_line_id uuid NOT NULL,
 product_id uuid NOT NULL,batch_id uuid NOT NULL, lane text NOT NULL CHECK(lane IN('DISPATCH','ACCEPT','RETURN_START','RETURN_RECEIVE')),
 pieces bigint NOT NULL CHECK(pieces BETWEEN 1 AND 1000000000),location_id uuid,
 PRIMARY KEY(shop_id,transfer_event_id,batch_id),
 FOREIGN KEY(shop_id,transfer_event_id) REFERENCES public.branch_transfer_events(shop_id,id),
 FOREIGN KEY(shop_id,transfer_line_id) REFERENCES public.branch_transfer_lines(shop_id,id),
 FOREIGN KEY(shop_id,product_id,batch_id) REFERENCES public.pharmacy_batches(shop_id,product_id,id),
 FOREIGN KEY(shop_id,location_id) REFERENCES public.inventory_locations(shop_id,id),
 CHECK((lane='RETURN_START')=(location_id IS NULL))
);
ALTER TABLE public.g16_pharmacy_transfer_lot_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.g16_pharmacy_transfer_lot_receipts FORCE ROW LEVEL SECURITY;
CREATE POLICY g16_pharmacy_transfer_lot_scope ON public.g16_pharmacy_transfer_lot_receipts
 USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON public.g16_pharmacy_transfer_lot_receipts FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
GRANT SELECT ON public.g16_pharmacy_transfer_lot_receipts TO ozzyl_app,ozzyl_g16_bill_poster;
GRANT INSERT ON public.g16_pharmacy_transfer_lot_receipts TO ozzyl_g16_bill_poster;
CREATE INDEX g16_pharmacy_lot_transfer_history ON public.g16_pharmacy_transfer_lot_receipts(shop_id,batch_id);
CREATE INDEX g16_pharmacy_lot_transfer_line ON public.g16_pharmacy_transfer_lot_receipts(shop_id,transfer_line_id);
CREATE TRIGGER g16_pharmacy_transfer_lot_immutable BEFORE UPDATE OR DELETE ON public.g16_pharmacy_transfer_lot_receipts
 FOR EACH ROW EXECUTE FUNCTION public.pharmacy092_events_immutable();
GRANT SELECT ON public.pharmacy_batches,public.pharmacy_batch_events,public.g16_pharmacy_lot_location TO ozzyl_g16_bill_poster;


CREATE OR REPLACE VIEW public.g16_pharmacy_lot_location WITH (security_invoker=true,security_barrier=true) AS
 SELECT b.shop_id,b.product_id,b.id AS batch_id,
  CASE WHEN grn.n=1 AND h.valid AND loc.id IS NOT NULL AND pos.bad=0 AND pos.total=b.saleable_pieces AND pos.positive=CASE WHEN b.saleable_pieces>0 THEN 1 ELSE 0 END AND b.quarantined_pieces=0 THEN CASE WHEN b.saleable_pieces=0 THEN grn.location_id ELSE pos.location_id END END AS source_location_id,
  CASE WHEN grn.n=1 AND h.valid AND loc.id IS NOT NULL AND pos.bad=0 AND pos.total=b.saleable_pieces AND pos.positive=CASE WHEN b.saleable_pieces>0 THEN 1 ELSE 0 END AND b.quarantined_pieces=0 THEN CASE WHEN b.saleable_pieces=0 THEN loc.name ELSE current_loc.name END END AS location_name,
  (grn.n=1 AND h.valid AND loc.id IS NOT NULL AND pos.bad=0 AND pos.total=b.saleable_pieces AND pos.positive=CASE WHEN b.saleable_pieces>0 THEN 1 ELSE 0 END AND b.quarantined_pieces=0) AS location_proven,
  b.saleable_pieces,b.quarantined_pieces,
  CASE WHEN grn.n=1 AND h.valid AND loc.id IS NOT NULL AND pos.bad=0 AND pos.total=b.saleable_pieces AND pos.positive=CASE WHEN b.saleable_pieces>0 THEN 1 ELSE 0 END AND b.quarantined_pieces=0 THEN pos.line_id END AS transit_line_id,
  CASE WHEN grn.n=1 AND h.valid AND loc.id IS NOT NULL AND pos.bad=0 AND pos.total=b.saleable_pieces AND pos.positive=CASE WHEN b.saleable_pieces>0 THEN 1 ELSE 0 END AND b.quarantined_pieces=0 THEN pos.phase END AS transit_phase,
  CASE WHEN grn.n=1 AND h.valid AND loc.id IS NOT NULL AND pos.bad=0 AND pos.total=b.saleable_pieces AND pos.positive=CASE WHEN b.saleable_pieces>0 THEN 1 ELSE 0 END AND b.quarantined_pieces=0 AND pos.line_id IS NOT NULL THEN pos.total ELSE 0::numeric END AS transit_pieces,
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
  SELECT COALESCE(sum(a.saleable_delta),0)=b.saleable_pieces
   AND COALESCE(sum(a.quarantine_delta),0)=b.quarantined_pieces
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
     FROM public.g16_pharmacy_transfer_lot_receipts r WHERE r.shop_id=b.shop_id AND r.batch_id=b.id AND r.lane IN('DISPATCH','ACCEPT','RETURN_START')
    UNION ALL
    SELECT NULL::uuid,r.transfer_line_id,'REVERSE',CASE WHEN r.lane='RETURN_START' THEN r.pieces ELSE -r.pieces END
     FROM public.g16_pharmacy_transfer_lot_receipts r WHERE r.shop_id=b.shop_id AND r.batch_id=b.id AND r.lane IN('RETURN_START','RETURN_RECEIVE')
   ) d GROUP BY d.location_id,d.line_id,d.phase
  ) q
 ) pos
 LEFT JOIN public.inventory_locations current_loc ON current_loc.shop_id=b.shop_id AND current_loc.id=pos.location_id
 WHERE b.shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid;


CREATE FUNCTION public.g16_pharmacy_transfer_lanes(p_shop uuid,p_event uuid)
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
   ('RECEIVE','quarantinedBase','quarantinedBatchIds','QUARANTINE',NULL::uuid,NULL::text,0),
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
    OR (quantity>0 AND spec.lane IN('QUARANTINE','LOSS'))
   THEN RAISE EXCEPTION 'G16_PHARMACY_EXACT_WHOLE_BATCH_REQUIRED' USING ERRCODE='23514'; END IF;
   IF quantity=0 THEN CONTINUE; END IF;
   seen:=seen||ids;
   line_id:=l.id;product_id:=l.product_id;lane:=spec.lane;location_id:=spec.loc;movement_kind:=spec.movement;delta:=quantity*spec.sign;
   RETURN NEXT;
  END LOOP;
 END LOOP;
 END $lanes$;
ALTER FUNCTION public.g16_pharmacy_transfer_lanes(uuid,uuid) OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.g16_pharmacy_transfer_lanes(uuid,uuid) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;


CREATE FUNCTION public.g16_pharmacy_apply_exact_transfer(p_shop uuid,p_event uuid,p_actor uuid,p_session text,p_role text)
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
  PERFORM 1 FROM public.catalog_products WHERE shop_id=p_shop AND id=p.product_id AND active AND track_stock AND unit_code='PCS' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'G16_PHARMACY_TRANSFER_PRODUCT_DENIED' USING ERRCODE='23514'; END IF;
  total:=0;
  FOREACH bid IN ARRAY p.ids LOOP
   SELECT q.*,b.recalled,b.expires_on INTO v FROM public.g16_pharmacy_lot_location q JOIN public.pharmacy_batches b ON b.shop_id=q.shop_id AND b.id=q.batch_id AND b.product_id=q.product_id
    WHERE q.shop_id=p_shop AND q.batch_id=bid AND q.product_id=p.product_id AND q.location_proven AND q.saleable_pieces>0 AND q.quarantined_pieces=0;
   IF NOT FOUND OR
    (p.lane='DISPATCH' AND (v.source_location_id IS DISTINCT FROM e.source_location_id OR v.transit_line_id IS NOT NULL))
    OR (p.lane IN('ACCEPT','RETURN_START') AND (v.transit_line_id IS DISTINCT FROM p.line_id OR v.transit_phase IS DISTINCT FROM 'FORWARD'))
    OR (p.lane='RETURN_RECEIVE' AND (v.transit_line_id IS DISTINCT FROM p.line_id OR v.transit_phase IS DISTINCT FROM 'REVERSE'))
    OR (p.lane IN('DISPATCH','ACCEPT') AND (v.recalled OR v.expires_on<=(transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date))
   THEN RAISE EXCEPTION 'G16_PHARMACY_BATCH_CUSTODY_MISMATCH' USING ERRCODE='23514'; END IF;
   total:=total+v.saleable_pieces;
   INSERT INTO public.g16_pharmacy_transfer_lot_receipts(shop_id,transfer_event_id,transfer_line_id,product_id,batch_id,lane,pieces,location_id)
    VALUES(p_shop,p_event,p.line_id,p.product_id,bid,p.lane,v.saleable_pieces,p.location_id);
   count_batches:=count_batches+1;
  END LOOP;
  IF total<>p.quantity THEN RAISE EXCEPTION 'G16_PHARMACY_WHOLE_LOT_QUANTITY_MISMATCH' USING ERRCODE='23514'; END IF;
 END LOOP;
 RETURN count_batches;
 END $apply$;
ALTER FUNCTION public.g16_pharmacy_apply_exact_transfer(uuid,uuid,uuid,text,text) OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.g16_pharmacy_apply_exact_transfer(uuid,uuid,uuid,text,text) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
GRANT EXECUTE ON FUNCTION public.g16_pharmacy_apply_exact_transfer(uuid,uuid,uuid,text,text) TO ozzyl_g16_executor;


CREATE FUNCTION public.g16_pharmacy_verify_product(p_shop uuid,p_product uuid)
 RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog,public AS $conserve$
 BEGIN
 IF EXISTS(SELECT 1 FROM public.g16_pharmacy_lot_location v WHERE v.shop_id=p_shop AND v.product_id=p_product AND (NOT v.location_proven OR v.quarantined_pieces<>0))
 OR EXISTS(SELECT 1 FROM public.location_stock s WHERE s.shop_id=p_shop AND s.product_id=p_product
  AND (s.reserved_base<>0 OR s.physical_base<>(SELECT coalesce(sum(v.saleable_pieces),0) FROM public.g16_pharmacy_lot_location v
   WHERE v.shop_id=s.shop_id AND v.product_id=s.product_id AND v.source_location_id=s.location_id AND v.transit_line_id IS NULL)))
 OR EXISTS(SELECT 1 FROM public.g16_pharmacy_lot_location v WHERE v.shop_id=p_shop AND v.product_id=p_product AND v.saleable_pieces>0
  AND v.transit_line_id IS NULL AND NOT EXISTS(SELECT 1 FROM public.location_stock s WHERE s.shop_id=v.shop_id AND s.product_id=v.product_id AND s.location_id=v.source_location_id))
 OR EXISTS(SELECT 1 FROM public.branch_transfer_lines l WHERE l.shop_id=p_shop AND l.product_id=p_product
  AND (l.quarantined_base<>0 OR l.lost_base<>0
   OR l.dispatched_base<>(SELECT coalesce(sum(r.pieces),0) FROM public.g16_pharmacy_transfer_lot_receipts r WHERE r.shop_id=l.shop_id AND r.transfer_line_id=l.id AND r.product_id=l.product_id AND r.lane='DISPATCH')
   OR l.accepted_base<>(SELECT coalesce(sum(r.pieces),0) FROM public.g16_pharmacy_transfer_lot_receipts r WHERE r.shop_id=l.shop_id AND r.transfer_line_id=l.id AND r.product_id=l.product_id AND r.lane='ACCEPT')
   OR l.returned_base<>(SELECT coalesce(sum(r.pieces),0) FROM public.g16_pharmacy_transfer_lot_receipts r WHERE r.shop_id=l.shop_id AND r.transfer_line_id=l.id AND r.product_id=l.product_id AND r.lane='RETURN_START')
   OR l.return_received_base<>(SELECT coalesce(sum(r.pieces),0) FROM public.g16_pharmacy_transfer_lot_receipts r WHERE r.shop_id=l.shop_id AND r.transfer_line_id=l.id AND r.product_id=l.product_id AND r.lane='RETURN_RECEIVE')
   OR l.dispatched_base-l.accepted_base-l.returned_base<>(SELECT coalesce(sum(v.transit_pieces),0) FROM public.g16_pharmacy_lot_location v WHERE v.shop_id=l.shop_id AND v.product_id=l.product_id AND v.transit_line_id=l.id AND v.transit_phase='FORWARD')
   OR l.returned_base-l.return_received_base<>(SELECT coalesce(sum(v.transit_pieces),0) FROM public.g16_pharmacy_lot_location v WHERE v.shop_id=l.shop_id AND v.product_id=l.product_id AND v.transit_line_id=l.id AND v.transit_phase='REVERSE')))
 OR NOT EXISTS(SELECT 1 FROM public.catalog_products p WHERE p.shop_id=p_shop AND p.id=p_product
  AND p.reserved_pieces=0 AND p.stock_on_hand=(SELECT coalesce(sum(v.saleable_pieces),0) FROM public.g16_pharmacy_lot_location v WHERE v.shop_id=p.shop_id AND v.product_id=p.id))
 THEN RAISE EXCEPTION 'G16_PHARMACY_LOCATION_CONSERVATION_REQUIRED' USING ERRCODE='23514'; END IF;
 END $conserve$;
REVOKE ALL ON FUNCTION public.g16_pharmacy_verify_product(uuid,uuid) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;


CREATE OR REPLACE FUNCTION public.g16_pharmacy_location_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $guard$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE')
 OR NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls p WHERE p.shop_id=NEW.shop_id AND p.product_id=NEW.product_id) THEN RETURN NEW; END IF;
 IF NEW.delta_reserved_base<>0 THEN RAISE EXCEPTION 'G16_PHARMACY_RESERVED_CUSTODY_PENDING' USING ERRCODE='23514'; END IF;
 IF session_user='ozzyl_app' AND ((NEW.source_kind='GRN' AND NEW.delta_physical_base>0) OR (NEW.source_kind='SALE' AND NEW.delta_physical_base<0)) THEN RETURN NEW; END IF;
 IF pg_has_role(session_user,'ozzyl_g16_executor','USAGE') AND NEW.source_kind IN('TRANSFER_DISPATCH','TRANSFER_ACCEPT','TRANSFER_RETURN')
 AND EXISTS(SELECT 1 FROM public.branch_transfer_events e WHERE e.shop_id=NEW.shop_id AND e.id=NEW.source_id AND e.actor_user_id=NEW.actor_user_id AND e.xmin::text=pg_current_xact_id()::text)
 AND NEW.delta_physical_base=(SELECT coalesce(sum(CASE WHEN r.lane='DISPATCH' THEN -r.pieces ELSE r.pieces END),0)
  FROM public.g16_pharmacy_transfer_lot_receipts r WHERE r.shop_id=NEW.shop_id AND r.transfer_event_id=NEW.source_id AND r.product_id=NEW.product_id
    AND r.location_id=NEW.location_id AND r.lane=CASE NEW.source_kind WHEN 'TRANSFER_DISPATCH' THEN 'DISPATCH' WHEN 'TRANSFER_ACCEPT' THEN 'ACCEPT' ELSE 'RETURN_RECEIVE' END
    AND r.xmin::text=pg_current_xact_id()::text)
 THEN RETURN NEW; END IF;
 RAISE EXCEPTION 'G16_PHARMACY_LOCATION_OPERATION_NOT_CERTIFIED' USING ERRCODE='23514';
END $guard$;


CREATE OR REPLACE FUNCTION public.g16_pharmacy_location_complete() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $complete$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE')
 OR NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls p WHERE p.shop_id=NEW.shop_id AND p.product_id=NEW.product_id)
 THEN RETURN NULL; END IF;
 IF NEW.shop_id IS DISTINCT FROM NULLIF(current_setting('app.shop_id',true),'')::uuid
 THEN RAISE EXCEPTION 'PHARMACY_LOCATION_SCOPE_REQUIRED' USING ERRCODE='42501'; END IF;
 IF NEW.source_kind IN('GRN','SALE') AND NOT EXISTS(SELECT 1 FROM public.stock_movements m WHERE m.shop_id=NEW.shop_id AND m.product_id=NEW.product_id
   AND m.location_id=NEW.location_id AND m.delta_pieces=NEW.delta_physical_base AND m.actor_user_id=NEW.actor_user_id
   AND m.xmin::text=pg_current_xact_id()::text
   AND ((NEW.source_kind='GRN' AND m.kind='PURCHASE' AND m.purchase_receipt_line_id=NEW.source_id)
     OR (NEW.source_kind='SALE' AND m.kind='SALE' AND m.invoice_line_id=NEW.source_id AND m.handover_line_id IS NULL))
   AND abs(m.delta_pieces)=(SELECT coalesce(sum(b.pieces),0) FROM public.pharmacy_batch_events b
      JOIN public.g16_pharmacy_lot_location v ON v.shop_id=b.shop_id AND v.batch_id=b.batch_id AND v.product_id=b.product_id
      WHERE b.shop_id=m.shop_id AND b.product_id=m.product_id AND b.stock_movement_id=m.id
       AND b.kind=CASE WHEN m.kind='PURCHASE' THEN 'RECEIVE' ELSE 'SALE' END
       AND v.location_proven AND (v.source_location_id=m.location_id OR (m.kind='SALE' AND v.saleable_pieces=0)) AND b.xmin::text=pg_current_xact_id()::text))
 THEN RAISE EXCEPTION 'G16_PHARMACY_ORIGINAL_BATCH_MOVEMENT_REQUIRED' USING ERRCODE='23514'; END IF;
 PERFORM public.g16_pharmacy_verify_product(NEW.shop_id,NEW.product_id);
 RETURN NULL;
END $complete$;


CREATE FUNCTION public.g16_pharmacy_verify_transfer_event() RETURNS trigger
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
  total:=total+cardinality(p.ids);
  PERFORM public.g16_pharmacy_verify_product(NEW.shop_id,p.product_id);
 END LOOP;
 IF total<>(SELECT count(*) FROM public.g16_pharmacy_transfer_lot_receipts r WHERE r.shop_id=NEW.shop_id AND r.transfer_event_id=NEW.id)
 THEN RAISE EXCEPTION 'G16_PHARMACY_TRANSFER_UNEXPECTED_RECEIPTS' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $verify$;
REVOKE ALL ON FUNCTION public.g16_pharmacy_verify_transfer_event() FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
CREATE CONSTRAINT TRIGGER g16_pharmacy_original_transfer_exact AFTER INSERT ON public.branch_transfer_events
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.g16_pharmacy_verify_transfer_event();
