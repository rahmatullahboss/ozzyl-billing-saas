-- Forward-only after exact transfer. Preserve original stock and owner safety authority.
CREATE VIEW public.pharmacy_g16_quarantine_receipts WITH (security_invoker=true) AS
 SELECT v.shop_id,v.event_id,v.transfer_id,v.product_id,v.batch_id,
        e.id AS location_event_id,e.location_id,e.delta_physical_base AS quarantined_base,
        e.actor_user_id,e.recorded_at
 FROM public.pharmacy_g16_transfer_evidence v JOIN public.location_stock_events e
   ON e.shop_id=v.shop_id AND e.source_id=v.event_id AND e.product_id=v.product_id
 WHERE v.action='RECEIVE' AND e.source_kind='TRANSFER_QUARANTINE';
REVOKE ALL ON public.pharmacy_g16_quarantine_receipts FROM PUBLIC,ozzyl_app;
GRANT SELECT ON public.pharmacy_g16_quarantine_receipts TO ozzyl_app;
-- Quarantine receipt uses a conservative whole-lot hold; no automatic release or loss write-off.
CREATE OR REPLACE VIEW public.pharmacy_g16_lot_locations WITH (security_invoker=true) AS
 SELECT shop_id,product_id,batch_id,location_id,sum(delta)::bigint AS physical_base
 FROM (
   SELECT e.shop_id,e.product_id,e.batch_id,m.location_id,
      (e.saleable_delta+e.quarantine_delta)::bigint AS delta
   FROM public.pharmacy_batch_events e JOIN public.stock_movements m
     ON m.shop_id=e.shop_id AND m.id=e.stock_movement_id AND m.product_id=e.product_id
   WHERE m.location_id IS NOT NULL AND e.kind IN('RECEIVE','SALE')
   UNION ALL
   SELECT v.shop_id,v.product_id,v.batch_id,e.location_id,e.delta_physical_base
   FROM public.pharmacy_g16_transfer_evidence v JOIN public.location_stock_events e
     ON e.shop_id=v.shop_id AND e.source_id=v.event_id AND e.product_id=v.product_id
   WHERE e.source_kind IN('TRANSFER_DISPATCH','TRANSFER_ACCEPT','TRANSFER_RETURN','TRANSFER_QUARANTINE')
 ) movements GROUP BY shop_id,product_id,batch_id,location_id;


CREATE OR REPLACE FUNCTION public.pharmacy_g16_transfer_event_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
DECLARE j jsonb; ln record; b record; h record; selected uuid; prior uuid; qty bigint; q bigint; qloc record; evidence text;
BEGIN
 IF NEW.action NOT IN('DISPATCH','RECEIVE','RETURN_RECEIVE') THEN RETURN NEW; END IF;
 SELECT * INTO h FROM public.branch_transfers WHERE shop_id=NEW.shop_id AND id=NEW.transfer_id;
 IF NOT EXISTS(SELECT 1 FROM public.branch_transfer_lines l JOIN public.pharmacy_product_controls c
   ON c.shop_id=l.shop_id AND c.product_id=l.product_id WHERE l.shop_id=NEW.shop_id AND l.transfer_id=NEW.transfer_id)
   AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(COALESCE(NEW.event_detail->'lines','[]'::jsonb)) x
     WHERE x ? 'pharmacyBatchId') THEN RETURN NEW; END IF;
 IF jsonb_typeof(NEW.event_detail->'lines') IS DISTINCT FROM 'array'
 OR (SELECT count(*) FROM jsonb_array_elements(NEW.event_detail->'lines'))<>
    (SELECT count(DISTINCT x->>'lineId') FROM jsonb_array_elements(NEW.event_detail->'lines') x)
 THEN RAISE EXCEPTION 'PHARMACY_G16_EVENT_LINES_INVALID' USING ERRCODE='23514'; END IF;
 FOR j IN SELECT * FROM jsonb_array_elements(NEW.event_detail->'lines') LOOP
   SELECT * INTO ln FROM public.branch_transfer_lines WHERE shop_id=NEW.shop_id
     AND transfer_id=NEW.transfer_id AND id::text=j->>'lineId';
   IF NOT FOUND THEN RAISE EXCEPTION 'PHARMACY_G16_EVENT_LINE_UNKNOWN' USING ERRCODE='23514'; END IF;
   IF NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=ln.shop_id AND product_id=ln.product_id) THEN
     IF j ? 'pharmacyBatchId' THEN RAISE EXCEPTION 'PHARMACY_G16_NONMEDICINE_BATCH' USING ERRCODE='23514'; END IF;
     CONTINUE;
   END IF;
   PERFORM 1 FROM public.catalog_products WHERE shop_id=ln.shop_id AND id=ln.product_id FOR UPDATE;
   IF NOT EXISTS(SELECT 1 FROM public.g16_shop_authority WHERE shop_id=ln.shop_id AND mode='ACTIVE')
     OR NOT (j ? 'pharmacyBatchId')
     OR NOT EXISTS(SELECT 1 FROM public.pharmacy_batches x WHERE x.shop_id=ln.shop_id
         AND x.product_id=ln.product_id AND x.id::text=j->>'pharmacyBatchId')
     OR EXISTS(SELECT 1 FROM public.electronics_serial_units u WHERE u.shop_id=ln.shop_id AND u.product_id=ln.product_id)
     OR EXISTS(SELECT 1 FROM public.product_pack_allocations a WHERE a.shop_id=ln.shop_id AND a.product_id=ln.product_id AND a.enabled)
   THEN RAISE EXCEPTION 'PHARMACY_G16_EXACT_TRANSFER_BATCH_REQUIRED' USING ERRCODE='23514'; END IF;
   selected:=(j->>'pharmacyBatchId')::uuid;
   SELECT * INTO b FROM public.pharmacy_batches WHERE shop_id=ln.shop_id AND product_id=ln.product_id AND id=selected FOR UPDATE;
   IF NOT EXISTS(SELECT 1 FROM public.pharmacy_original_grn_locations v WHERE v.shop_id=b.shop_id AND v.batch_id=b.id)
   THEN RAISE EXCEPTION 'PHARMACY_G16_TRANSFER_GRN_REQUIRED' USING ERRCODE='23514'; END IF;
   SELECT v.batch_id INTO prior FROM public.pharmacy_g16_transfer_evidence v WHERE v.shop_id=ln.shop_id
      AND v.line_id=ln.id AND v.action='DISPATCH' LIMIT 1;
   IF (prior IS NOT NULL AND prior<>selected) OR (NEW.action<>'DISPATCH' AND prior IS NULL)
   THEN RAISE EXCEPTION 'PHARMACY_G16_TRANSFER_BATCH_CHANGED' USING ERRCODE='23514'; END IF;
   IF NEW.action='DISPATCH' THEN
     qty:=(j->>'dispatchBase')::bigint;
     IF qty IS NULL OR qty<1 OR qty>COALESCE((SELECT v.physical_base FROM public.pharmacy_g16_lot_locations v
       WHERE v.shop_id=b.shop_id AND v.batch_id=b.id AND v.location_id=h.source_location_id),0)
       OR qty>b.saleable_pieces OR b.quarantined_pieces<>0 OR b.recalled
       OR b.expires_on<=(transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date
     THEN RAISE EXCEPTION 'PHARMACY_G16_TRANSFER_LOCAL_BATCH_INSUFFICIENT_OR_HELD' USING ERRCODE='23514'; END IF;
   ELSIF NEW.action='RECEIVE' THEN
     IF (j->>'acceptedBase') IS NULL OR (j->>'returnedBase') IS NULL
       OR (j->>'quarantinedBase') IS NULL OR (j->>'lostBase') IS DISTINCT FROM '0'
       OR (j->>'quarantinedBase')::bigint<0
       OR (j->>'acceptedBase')::bigint<0 OR (j->>'returnedBase')::bigint<0
       OR (j->>'acceptedBase')::bigint+(j->>'returnedBase')::bigint+(j->>'quarantinedBase')::bigint NOT BETWEEN 1 AND
          ln.dispatched_base-ln.accepted_base-ln.quarantined_base-ln.lost_base-ln.returned_base
     THEN RAISE EXCEPTION 'PHARMACY_G16_TRANSFER_RECEIPT_DISPOSITION_UNSUPPORTED' USING ERRCODE='23514'; END IF;
     IF (j->>'acceptedBase')::bigint>0 AND (b.recalled OR b.quarantined_pieces<>0
       OR b.expires_on<=(transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date)
     THEN RAISE EXCEPTION 'PHARMACY_G16_TRANSFER_ACCEPT_HELD' USING ERRCODE='23514'; END IF;
     q:=(j->>'quarantinedBase')::bigint;
     IF q>0 THEN
       evidence:=btrim(COALESCE(NEW.event_detail->>'inspectionEvidence',''));
       SELECT l.* INTO qloc FROM public.inventory_locations l
          JOIN public.inventory_locations d ON d.shop_id=l.shop_id AND d.id=h.destination_location_id
          WHERE l.shop_id=NEW.shop_id AND l.id::text=NEW.event_detail->>'quarantineLocationId'
            AND l.active AND l.kind='QUARANTINE' AND l.branch_id IS NOT DISTINCT FROM d.branch_id
            AND l.id<>h.source_location_id AND l.id<>h.destination_location_id;
       IF NOT FOUND OR length(evidence)<12 THEN
         RAISE EXCEPTION 'PHARMACY_G16_QUARANTINE_INSPECTION_REQUIRED' USING ERRCODE='23514';
       END IF;
       -- Existing original owner-only lot hold, not a second physical writer.
       -- A damaged portion is a safety signal for the entire original lot.
       -- Conservative whole-lot hold includes siblings at other locations/transit.
       IF NOT EXISTS(SELECT 1 FROM public.memberships m WHERE m.shop_id=NEW.shop_id
           AND m.user_id=NEW.actor_user_id AND m.active AND m.role='OWNER' AND m.invite_revoked_at IS NULL)
       THEN RAISE EXCEPTION 'PHARMACY_G16_QUARANTINE_OWNER_REQUIRED' USING ERRCODE='42501'; END IF;
       IF b.saleable_pieces>0 THEN
         PERFORM public.pharmacy_post094_hold_lot(NEW.shop_id,b.id,'QUARANTINE',
           'Inspected damaged transfer; conservative whole-lot hold',
           'G16 transfer event '||NEW.id::text ,NEW.actor_user_id);
       END IF;
     END IF;
   ELSE
     qty:=(j->>'receivedBackBase')::bigint;
     IF qty IS NULL OR qty NOT BETWEEN 1 AND ln.returned_base-ln.return_received_base
     THEN RAISE EXCEPTION 'PHARMACY_G16_TRANSFER_REVERSE_OVERFLOW' USING ERRCODE='23514'; END IF;
   END IF;
 END LOOP;
 RETURN NEW;
END $fn$;


CREATE OR REPLACE FUNCTION public.pharmacy_g16_location_event_gate() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls
   WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id) THEN RETURN NEW; END IF;
 IF NEW.source_kind NOT IN('GRN','SALE','TRANSFER_DISPATCH','TRANSFER_ACCEPT','TRANSFER_RETURN','TRANSFER_QUARANTINE')
   OR NEW.delta_reserved_base<>0
   OR (NEW.source_kind IN('GRN','TRANSFER_ACCEPT','TRANSFER_RETURN','TRANSFER_QUARANTINE') AND NEW.delta_physical_base<=0)
   OR (NEW.source_kind IN('SALE','TRANSFER_DISPATCH') AND NEW.delta_physical_base>=0)
 THEN RAISE EXCEPTION 'PHARMACY_G16_EXACT_CUSTODY_REQUIRED' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.g16_shop_authority WHERE shop_id=NEW.shop_id AND mode='ACTIVE')
 THEN RAISE EXCEPTION 'PHARMACY_LOCATION_AUTHORITY_REQUIRED' USING ERRCODE='23514'; END IF;
 IF NEW.source_kind LIKE 'TRANSFER_%' AND NOT EXISTS(
   SELECT 1 FROM public.pharmacy_g16_transfer_evidence v
   JOIN public.branch_transfers t ON t.shop_id=v.shop_id AND t.id=v.transfer_id
   JOIN public.branch_transfer_events ev ON ev.shop_id=v.shop_id AND ev.id=v.event_id
   WHERE v.shop_id=NEW.shop_id AND v.event_id=NEW.source_id AND v.product_id=NEW.product_id
    AND v.actor_user_id=NEW.actor_user_id AND ev.xmin::text=pg_current_xact_id()::text AND
     ((NEW.source_kind='TRANSFER_DISPATCH' AND v.action='DISPATCH' AND NEW.location_id=t.source_location_id
       AND NEW.delta_physical_base=-(v.item->>'dispatchBase')::bigint)
     OR (NEW.source_kind='TRANSFER_ACCEPT' AND v.action='RECEIVE' AND NEW.location_id=t.destination_location_id
       AND NEW.delta_physical_base=(v.item->>'acceptedBase')::bigint)
     OR (NEW.source_kind='TRANSFER_QUARANTINE' AND v.action='RECEIVE'
       AND EXISTS(SELECT 1 FROM public.inventory_locations q JOIN public.inventory_locations d
         ON d.shop_id=q.shop_id AND d.id=t.destination_location_id
         WHERE q.shop_id=NEW.shop_id AND q.id=NEW.location_id AND q.kind='QUARANTINE'
          AND q.active AND q.branch_id IS NOT DISTINCT FROM d.branch_id
          AND q.id::text=ev.event_detail->>'quarantineLocationId')
       AND NEW.delta_physical_base=(v.item->>'quarantinedBase')::bigint)
     OR (NEW.source_kind='TRANSFER_RETURN' AND v.action='RETURN_RECEIVE' AND NEW.location_id=t.source_location_id
       AND NEW.delta_physical_base=(v.item->>'receivedBackBase')::bigint)))
 THEN RAISE EXCEPTION 'PHARMACY_G16_TRANSFER_ORIGINAL_EVENT_REQUIRED' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $fn$;



CREATE OR REPLACE FUNCTION public.pharmacy_g16_assert_partition(p_shop uuid,p_product uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=p_shop AND product_id=p_product)
 OR NOT EXISTS(SELECT 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE')
 THEN RETURN; END IF;
 IF EXISTS(SELECT 1 FROM public.pharmacy_batches b
    WHERE b.shop_id=p_shop AND b.product_id=p_product AND
    (b.saleable_pieces+b.quarantined_pieces>0 AND (SELECT count(*) FROM public.pharmacy_original_grn_locations v
        WHERE v.shop_id=b.shop_id AND v.batch_id=b.id)<>1
      OR b.saleable_pieces+b.quarantined_pieces<>COALESCE((SELECT sum(v.physical_base) FROM public.pharmacy_g16_lot_locations v
        WHERE v.shop_id=b.shop_id AND v.batch_id=b.id),0)+COALESCE((
        SELECT sum(CASE v.action WHEN 'DISPATCH' THEN (v.item->>'dispatchBase')::bigint
         WHEN 'RECEIVE' THEN -(v.item->>'acceptedBase')::bigint-(v.item->>'quarantinedBase')::bigint ELSE -(v.item->>'receivedBackBase')::bigint END)
        FROM public.pharmacy_g16_transfer_evidence v WHERE v.shop_id=b.shop_id AND v.batch_id=b.id),0)))
 OR EXISTS(SELECT 1 FROM public.pharmacy_g16_lot_locations v WHERE v.shop_id=p_shop AND v.product_id=p_product AND
       (v.physical_base<0 OR (v.physical_base>0 AND NOT EXISTS(SELECT 1 FROM public.location_stock l
         WHERE l.shop_id=v.shop_id AND l.product_id=v.product_id AND l.location_id=v.location_id))))
 OR EXISTS(SELECT 1 FROM public.location_stock l WHERE l.shop_id=p_shop AND l.product_id=p_product
    AND (l.reserved_base<>0 OR l.physical_base<>COALESCE((SELECT sum(v.physical_base)
      FROM public.pharmacy_g16_lot_locations v WHERE v.shop_id=l.shop_id AND v.product_id=l.product_id AND v.location_id=l.location_id),0)))
 OR EXISTS(SELECT 1 FROM public.catalog_products p WHERE p.shop_id=p_shop AND p.id=p_product AND
    (p.reserved_pieces<>0 OR p.stock_on_hand<>COALESCE((SELECT sum(l.physical_base) FROM public.location_stock l
      WHERE l.shop_id=p.shop_id AND l.product_id=p.id),0)+COALESCE((SELECT sum(l.dispatched_base-l.accepted_base-l.quarantined_base-l.return_received_base)
      FROM public.branch_transfer_lines l WHERE l.shop_id=p.shop_id AND l.product_id=p.id),0)))
 OR EXISTS(SELECT 1 FROM public.branch_transfer_lines l WHERE l.shop_id=p_shop AND l.product_id=p_product
    AND (l.lost_base<>0
      OR (SELECT count(DISTINCT v.batch_id) FROM public.pharmacy_g16_transfer_evidence v WHERE v.shop_id=l.shop_id AND v.line_id=l.id)>1
      OR EXISTS(SELECT 1 FROM public.pharmacy_g16_transfer_evidence v
         WHERE v.shop_id=l.shop_id AND v.line_id=l.id
         HAVING ROW(l.dispatched_base,l.accepted_base,l.quarantined_base,l.returned_base,l.return_received_base) IS DISTINCT FROM ROW(
           COALESCE(sum((v.item->>'dispatchBase')::bigint) FILTER(WHERE v.action='DISPATCH'),0)::bigint,
           COALESCE(sum((v.item->>'acceptedBase')::bigint) FILTER(WHERE v.action='RECEIVE'),0)::bigint,
           COALESCE(sum((v.item->>'quarantinedBase')::bigint) FILTER(WHERE v.action='RECEIVE'),0)::bigint,
           COALESCE(sum((v.item->>'returnedBase')::bigint) FILTER(WHERE v.action='RECEIVE'),0)::bigint,
           COALESCE(sum((v.item->>'receivedBackBase')::bigint) FILTER(WHERE v.action='RETURN_RECEIVE'),0)::bigint))))
 THEN RAISE EXCEPTION 'PHARMACY_G16_BATCH_LOCATION_DRIFT' USING ERRCODE='23514'; END IF;
END $fn$;



CREATE OR REPLACE FUNCTION public.pharmacy_g16_verify_transfer_event() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
DECLARE v record; wanted bigint; kind text;
BEGIN
 FOR v IN SELECT * FROM public.pharmacy_g16_transfer_evidence WHERE shop_id=NEW.shop_id AND event_id=NEW.id LOOP
  wanted:=CASE v.action WHEN 'DISPATCH' THEN -(v.item->>'dispatchBase')::bigint
    WHEN 'RECEIVE' THEN (v.item->>'acceptedBase')::bigint ELSE (v.item->>'receivedBackBase')::bigint END;
  kind:=CASE v.action WHEN 'DISPATCH' THEN 'TRANSFER_DISPATCH' WHEN 'RECEIVE' THEN 'TRANSFER_ACCEPT' ELSE 'TRANSFER_RETURN' END;
  IF (SELECT COALESCE(sum(e.delta_physical_base),0) FROM public.location_stock_events e WHERE e.shop_id=v.shop_id
      AND e.source_id=v.event_id AND e.product_id=v.product_id AND e.source_kind=kind)<>wanted
  THEN RAISE EXCEPTION 'PHARMACY_G16_TRANSFER_LOCATION_POST_MISSING' USING ERRCODE='23514'; END IF;
  IF v.action='RECEIVE' AND (SELECT COALESCE(sum(e.delta_physical_base),0) FROM public.location_stock_events e
      WHERE e.shop_id=v.shop_id AND e.source_id=v.event_id AND e.product_id=v.product_id
        AND e.source_kind='TRANSFER_QUARANTINE')<>(v.item->>'quarantinedBase')::bigint
  THEN RAISE EXCEPTION 'PHARMACY_G16_QUARANTINE_LOCATION_POST_MISSING' USING ERRCODE='23514'; END IF;
  IF v.action='RECEIVE' AND (v.item->>'quarantinedBase')::bigint>0 AND EXISTS(
    SELECT 1 FROM public.pharmacy_batches b WHERE b.shop_id=v.shop_id AND b.id=v.batch_id AND b.saleable_pieces<>0)
  THEN RAISE EXCEPTION 'PHARMACY_G16_QUARANTINE_HOLD_MISSING' USING ERRCODE='23514'; END IF;
  PERFORM public.pharmacy_g16_assert_partition(v.shop_id,v.product_id);
 END LOOP;
 RETURN NEW;
END $fn$;
