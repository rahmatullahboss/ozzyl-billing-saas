-- Apply after UNNUMBERED_PHARMACY_G16_GRN_FEFO.sql; forward-only candidate.
-- Single immutable lot per original transfer line; partial dispatch/accept and
-- rejection/reverse receipt supported. Loss, quarantine receipt, reservation and
-- historical opening remain fail-closed. No new stock table or balance writer.
-- The existing branch_transfer_events JSON carries exact batch identity;
-- quantities are projected from immutable canonical location_stock_events.
CREATE VIEW public.pharmacy_g16_transfer_evidence WITH (security_invoker=true) AS
 SELECT t.shop_id,t.id AS event_id,t.transfer_id,t.actor_user_id,t.action,
        ln.id AS line_id,ln.product_id,b.id AS batch_id,j.item
 FROM public.branch_transfer_events t
 CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(t.event_detail->'lines')='array'
   THEN t.event_detail->'lines' ELSE '[]'::jsonb END) j(item)
 JOIN public.branch_transfer_lines ln ON ln.shop_id=t.shop_id AND ln.transfer_id=t.transfer_id
    AND ln.id::text=j.item->>'lineId'
 JOIN public.pharmacy_batches b ON b.shop_id=ln.shop_id AND b.product_id=ln.product_id
    AND b.id::text=j.item->>'pharmacyBatchId'
 WHERE t.action IN('DISPATCH','RECEIVE','RETURN_RECEIVE');
REVOKE ALL ON public.pharmacy_g16_transfer_evidence FROM PUBLIC,ozzyl_app;
GRANT SELECT ON public.pharmacy_g16_transfer_evidence TO ozzyl_app;

CREATE VIEW public.pharmacy_g16_lot_locations WITH (security_invoker=true) AS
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
   WHERE e.source_kind IN('TRANSFER_DISPATCH','TRANSFER_ACCEPT','TRANSFER_RETURN')
 ) movements GROUP BY shop_id,product_id,batch_id,location_id;
REVOKE ALL ON public.pharmacy_g16_lot_locations FROM PUBLIC,ozzyl_app;
GRANT SELECT ON public.pharmacy_g16_lot_locations TO ozzyl_app;

-- Validate the source event before the original executor posts physical stock.
CREATE FUNCTION public.pharmacy_g16_transfer_event_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
DECLARE j jsonb; ln record; b record; h record; selected uuid; prior uuid; qty bigint;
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
       OR (j->>'quarantinedBase') IS DISTINCT FROM '0' OR (j->>'lostBase') IS DISTINCT FROM '0'
       OR (j->>'acceptedBase')::bigint<0 OR (j->>'returnedBase')::bigint<0
       OR (j->>'acceptedBase')::bigint+(j->>'returnedBase')::bigint NOT BETWEEN 1 AND
          ln.dispatched_base-ln.accepted_base-ln.quarantined_base-ln.lost_base-ln.returned_base
     THEN RAISE EXCEPTION 'PHARMACY_G16_TRANSFER_RECEIPT_DISPOSITION_UNSUPPORTED' USING ERRCODE='23514'; END IF;
     IF (j->>'acceptedBase')::bigint>0 AND (b.recalled OR b.quarantined_pieces<>0
       OR b.expires_on<=(transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date)
     THEN RAISE EXCEPTION 'PHARMACY_G16_TRANSFER_ACCEPT_HELD' USING ERRCODE='23514'; END IF;
   ELSE
     qty:=(j->>'receivedBackBase')::bigint;
     IF qty IS NULL OR qty NOT BETWEEN 1 AND ln.returned_base-ln.return_received_base
     THEN RAISE EXCEPTION 'PHARMACY_G16_TRANSFER_REVERSE_OVERFLOW' USING ERRCODE='23514'; END IF;
   END IF;
 END LOOP;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION public.pharmacy_g16_transfer_event_guard() FROM PUBLIC;
CREATE TRIGGER pharmacy_g16_transfer_event_guard BEFORE INSERT ON public.branch_transfer_events
 FOR EACH ROW EXECUTE FUNCTION public.pharmacy_g16_transfer_event_guard();

-- Every location event must agree with its immutable transfer action, exact
-- product, batch, source/destination, actor and quantity.
CREATE OR REPLACE FUNCTION public.pharmacy_g16_location_event_gate() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls
   WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id) THEN RETURN NEW; END IF;
 IF NEW.source_kind NOT IN('GRN','SALE','TRANSFER_DISPATCH','TRANSFER_ACCEPT','TRANSFER_RETURN')
   OR NEW.delta_reserved_base<>0
   OR (NEW.source_kind IN('GRN','TRANSFER_ACCEPT','TRANSFER_RETURN') AND NEW.delta_physical_base<=0)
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
         WHEN 'RECEIVE' THEN -(v.item->>'acceptedBase')::bigint ELSE -(v.item->>'receivedBackBase')::bigint END)
        FROM public.pharmacy_g16_transfer_evidence v WHERE v.shop_id=b.shop_id AND v.batch_id=b.id),0)))
 OR EXISTS(SELECT 1 FROM public.pharmacy_g16_lot_locations v WHERE v.shop_id=p_shop AND v.product_id=p_product AND
       (v.physical_base<0 OR (v.physical_base>0 AND NOT EXISTS(SELECT 1 FROM public.location_stock l
         WHERE l.shop_id=v.shop_id AND l.product_id=v.product_id AND l.location_id=v.location_id))))
 OR EXISTS(SELECT 1 FROM public.location_stock l WHERE l.shop_id=p_shop AND l.product_id=p_product
    AND (l.reserved_base<>0 OR l.physical_base<>COALESCE((SELECT sum(v.physical_base)
      FROM public.pharmacy_g16_lot_locations v WHERE v.shop_id=l.shop_id AND v.product_id=l.product_id AND v.location_id=l.location_id),0)))
 OR EXISTS(SELECT 1 FROM public.catalog_products p WHERE p.shop_id=p_shop AND p.id=p_product AND
    (p.reserved_pieces<>0 OR p.stock_on_hand<>COALESCE((SELECT sum(l.physical_base) FROM public.location_stock l
      WHERE l.shop_id=p.shop_id AND l.product_id=p.id),0)+COALESCE((SELECT sum(l.dispatched_base-l.accepted_base-l.return_received_base)
      FROM public.branch_transfer_lines l WHERE l.shop_id=p.shop_id AND l.product_id=p.id),0)))
 OR EXISTS(SELECT 1 FROM public.branch_transfer_lines l WHERE l.shop_id=p_shop AND l.product_id=p_product
    AND (l.quarantined_base<>0 OR l.lost_base<>0
      OR (SELECT count(DISTINCT v.batch_id) FROM public.pharmacy_g16_transfer_evidence v WHERE v.shop_id=l.shop_id AND v.line_id=l.id)>1
      OR EXISTS(SELECT 1 FROM public.pharmacy_g16_transfer_evidence v
         WHERE v.shop_id=l.shop_id AND v.line_id=l.id
         HAVING ROW(l.dispatched_base,l.accepted_base,l.returned_base,l.return_received_base) IS DISTINCT FROM ROW(
           COALESCE(sum((v.item->>'dispatchBase')::bigint) FILTER(WHERE v.action='DISPATCH'),0)::bigint,
           COALESCE(sum((v.item->>'acceptedBase')::bigint) FILTER(WHERE v.action='RECEIVE'),0)::bigint,
           COALESCE(sum((v.item->>'returnedBase')::bigint) FILTER(WHERE v.action='RECEIVE'),0)::bigint,
           COALESCE(sum((v.item->>'receivedBackBase')::bigint) FILTER(WHERE v.action='RETURN_RECEIVE'),0)::bigint))))
 THEN RAISE EXCEPTION 'PHARMACY_G16_BATCH_LOCATION_DRIFT' USING ERRCODE='23514'; END IF;
END $fn$;

-- The inverse proof also covers a receipt consisting entirely of rejected
-- (reverse-transit) stock, which has no physical location posting yet.
CREATE FUNCTION public.pharmacy_g16_verify_transfer_event() RETURNS trigger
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
  PERFORM public.pharmacy_g16_assert_partition(v.shop_id,v.product_id);
 END LOOP;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION public.pharmacy_g16_verify_transfer_event() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER pharmacy_g16_verify_transfer_event AFTER INSERT ON public.branch_transfer_events
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.pharmacy_g16_verify_transfer_event();
CREATE CONSTRAINT TRIGGER pharmacy_g16_transfer_line_partition AFTER INSERT OR UPDATE OR DELETE ON public.branch_transfer_lines
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.pharmacy_g16_verify_balance_change();

CREATE OR REPLACE FUNCTION public.pharmacy_g16_verify_partition_event() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id)
 THEN RETURN NEW; END IF;
 IF NEW.source_kind NOT LIKE 'TRANSFER_%' AND NOT EXISTS(SELECT 1 FROM public.stock_movements m
   WHERE m.shop_id=NEW.shop_id AND m.product_id=NEW.product_id AND m.location_id=NEW.location_id
    AND m.actor_user_id=NEW.actor_user_id AND m.delta_pieces=NEW.delta_physical_base
    AND ((NEW.source_kind='GRN' AND m.kind='PURCHASE' AND m.purchase_receipt_line_id=NEW.source_id)
      OR (NEW.source_kind='SALE' AND m.kind='SALE' AND m.invoice_line_id=NEW.source_id)))
 THEN RAISE EXCEPTION 'PHARMACY_G16_ORIGINAL_MOVEMENT_MISSING' USING ERRCODE='23514'; END IF;
 PERFORM public.pharmacy_g16_assert_partition(NEW.shop_id,NEW.product_id);
 RETURN NEW;
END $fn$;

CREATE OR REPLACE FUNCTION pharmacy092_apply_canonical_movement() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $func$
DECLARE ctrl record; prod record; b record; s record;
  stock_needed bigint; cut bigint; used bigint; returned bigint;
  receipt_batch uuid; source_movement uuid; origin_count integer;
  current_day date; global_ok boolean;
BEGIN
  SELECT * INTO ctrl FROM pharmacy_product_controls
   WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id FOR SHARE;
  IF ctrl.product_id IS NULL THEN RETURN NEW; END IF;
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
  -- In G16 mode, the original GRN event is the only certified location.
  -- Transfers/reservations are fenced by the location event guard below.
  IF NEW.kind='SALE' AND NEW.location_id IS NOT NULL AND NOT EXISTS(
    SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE')
  THEN RAISE EXCEPTION 'PHARMACY_LOCATION_AUTHORITY_REQUIRED' USING ERRCODE='23514'; END IF;
  current_day=(transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date;
  stock_needed=abs(NEW.delta_pieces);
  IF NEW.kind='SALE' THEN
    IF NEW.delta_pieces>=0 OR NEW.invoice_line_id IS NULL THEN
      RAISE EXCEPTION 'PHARMACY_SALE_IDENTITY_INVALID' USING ERRCODE='23514';
    END IF;
    FOR b IN SELECT pb.id,pb.saleable_pieces,pb.expires_on,
       CASE WHEN NEW.location_id IS NULL THEN pb.saleable_pieces
            ELSE COALESCE((SELECT v.physical_base FROM public.pharmacy_g16_lot_locations v
             WHERE v.shop_id=pb.shop_id AND v.batch_id=pb.id AND v.location_id=NEW.location_id),0) END AS local_pieces
       FROM pharmacy_batches pb
       WHERE pb.shop_id=NEW.shop_id AND pb.product_id=NEW.product_id
        AND NOT pb.recalled AND pb.expires_on>current_day AND pb.saleable_pieces>0
        AND (NEW.location_id IS NULL OR (pb.quarantined_pieces=0 AND EXISTS(
          SELECT 1 FROM public.pharmacy_g16_lot_locations v
          WHERE v.shop_id=pb.shop_id AND v.batch_id=pb.id
            AND v.location_id=NEW.location_id AND v.physical_base>0)))
       ORDER BY pb.expires_on,pb.id FOR UPDATE OF pb
    LOOP
      EXIT WHEN stock_needed=0;
      cut=LEAST(stock_needed,b.saleable_pieces,b.local_pieces);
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
REVOKE ALL ON FUNCTION pharmacy092_apply_canonical_movement() FROM PUBLIC;

CREATE OR REPLACE FUNCTION pharmacy_post094_guard_stock_movement()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $func$
DECLARE v_action pharmacy_lot_custody_actions%ROWTYPE; v_return record;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM pharmacy_product_controls
      WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id)
    THEN RETURN NEW; END IF;
  IF NEW.kind='IN' THEN
    RAISE EXCEPTION 'PHARMACY_UNPROVENANCED_IN_FORBIDDEN' USING ERRCODE='23514';
  ELSIF NEW.kind='PURCHASE' THEN
    IF NEW.purchase_receipt_line_id IS NULL OR NOT EXISTS(
      SELECT 1 FROM pharmacy_batches b WHERE b.shop_id=NEW.shop_id
       AND b.product_id=NEW.product_id
       AND b.purchase_receipt_line_id=NEW.purchase_receipt_line_id)
    THEN RAISE EXCEPTION 'PHARMACY_PURCHASE_ORIGINAL_LOT_MISSING' USING ERRCODE='23514';
    END IF;
  ELSIF NEW.kind='SALE' THEN
    IF NOT EXISTS(
      SELECT 1 FROM pharmacy_operator_verification_requests v
      WHERE v.shop_id=NEW.shop_id AND v.operator_user_id=NEW.actor_user_id
        AND v.status='VERIFIED' AND v.verified_by IS NOT NULL
        AND v.verified_by<>v.operator_user_id AND v.verified_by<>v.requested_by
        AND NOT EXISTS(
          SELECT 1 FROM pharmacy_operator_verification_requests later
          WHERE later.shop_id=v.shop_id AND later.operator_user_id=v.operator_user_id
            AND (later.requested_at,later.id)>(v.requested_at,v.id))
    ) THEN RAISE EXCEPTION 'PHARMACY_OPERATOR_CURRENT_VERIFICATION_REQUIRED'
         USING ERRCODE='23514'; END IF;
    IF EXISTS(
      SELECT 1 FROM pharmacy_batches b WHERE b.shop_id=NEW.shop_id
      AND b.product_id=NEW.product_id AND b.saleable_pieces>0 AND
      (NEW.location_id IS NULL OR EXISTS(
        SELECT 1 FROM public.pharmacy_g16_lot_locations v
        WHERE v.shop_id=b.shop_id AND v.batch_id=b.id AND v.location_id=NEW.location_id AND v.physical_base>0))
      AND (b.purchase_receipt_line_id IS NULL OR b.recalled OR
        b.expires_on <= (transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date)
    ) THEN RAISE EXCEPTION 'PHARMACY_UNSAFE_LOT_REQUIRES_HOLD' USING ERRCODE='23514';
    END IF;
  ELSIF NEW.kind='DAMAGE' THEN
    SELECT * INTO v_action FROM pharmacy_lot_custody_actions a
     WHERE a.shop_id=NEW.shop_id AND a.stock_movement_id=NEW.id
       AND a.product_id=NEW.product_id AND a.kind='DISPOSE';
    IF v_action.id IS NULL OR v_action.physical_delta<>NEW.delta_pieces
      OR NEW.delta_pieces>=0 OR NEW.invoice_line_id IS NOT NULL
    THEN RAISE EXCEPTION 'PHARMACY_APPROVED_LOT_DISPOSAL_REQUIRED' USING ERRCODE='23514';
    END IF;
  ELSIF NEW.kind='SUPPLIER_RETURN' THEN
    SELECT * INTO v_return FROM purchase_supplier_returns r
     WHERE r.shop_id=NEW.shop_id AND r.id=NEW.purchase_supplier_return_id
       AND r.product_id=NEW.product_id;
    IF v_return.id IS NULL OR NEW.delta_pieces>=0 OR
       v_return.returned_base_units<>-NEW.delta_pieces OR
       v_return.stock_before<>NEW.before_pieces OR
       v_return.stock_after<>NEW.after_pieces OR NOT EXISTS(
        SELECT 1 FROM pharmacy_batches b WHERE b.shop_id=NEW.shop_id
          AND b.product_id=NEW.product_id
          AND b.purchase_receipt_line_id=v_return.purchase_receipt_line_id
       )
      THEN RAISE EXCEPTION 'PHARMACY_EXACT_GRN_SUPPLIER_RETURN_REQUIRED' USING ERRCODE='23514';
    END IF;
  ELSIF NEW.kind NOT IN ('RETURN','VOID','REFUND') THEN
    RAISE EXCEPTION 'PHARMACY_UNDOCUMENTED_STOCK_CORRECTION_FORBIDDEN' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $func$;
REVOKE ALL ON FUNCTION pharmacy_post094_guard_stock_movement() FROM PUBLIC;

