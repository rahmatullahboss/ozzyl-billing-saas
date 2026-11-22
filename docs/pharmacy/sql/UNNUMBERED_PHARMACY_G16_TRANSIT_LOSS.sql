-- Forward candidate after G16 located disposal. Original transfer event is authoritative.
ALTER TABLE public.stock_movements ADD COLUMN pharmacy_transfer_loss_event_id uuid;
ALTER TABLE public.stock_movements ADD CONSTRAINT pharmacy_transfer_loss_event_fk
 FOREIGN KEY(shop_id,pharmacy_transfer_loss_event_id) REFERENCES public.branch_transfer_events(shop_id,id);
ALTER TABLE public.stock_movements ADD CONSTRAINT pharmacy_transfer_loss_move_kind
 CHECK(pharmacy_transfer_loss_event_id IS NULL OR (kind='OUT' AND location_id IS NULL AND delta_pieces<0 AND invoice_line_id IS NULL));
CREATE UNIQUE INDEX pharmacy_transfer_loss_once ON public.stock_movements(shop_id,product_id,pharmacy_transfer_loss_event_id)
 WHERE pharmacy_transfer_loss_event_id IS NOT NULL;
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
       OR (j->>'quarantinedBase') IS NULL OR (j->>'lostBase') IS NULL OR (j->>'lostBase')::bigint<0
       OR (j->>'quarantinedBase')::bigint<0
       OR (j->>'acceptedBase')::bigint<0 OR (j->>'returnedBase')::bigint<0
       OR (j->>'acceptedBase')::bigint+(j->>'returnedBase')::bigint+(j->>'quarantinedBase')::bigint+(j->>'lostBase')::bigint NOT BETWEEN 1 AND
          ln.dispatched_base-ln.accepted_base-ln.quarantined_base-ln.lost_base-ln.returned_base
     THEN RAISE EXCEPTION 'PHARMACY_G16_TRANSFER_RECEIPT_DISPOSITION_UNSUPPORTED' USING ERRCODE='23514'; END IF;
     IF (j->>'acceptedBase')::bigint>0 AND (b.recalled OR b.quarantined_pieces<>0
       OR b.expires_on<=(transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date)
     THEN RAISE EXCEPTION 'PHARMACY_G16_TRANSFER_ACCEPT_HELD' USING ERRCODE='23514'; END IF;
     IF (j->>'lostBase')::bigint>0 THEN
       IF length(btrim(COALESCE(NEW.event_detail->>'inspectionEvidence','')))<12
       THEN RAISE EXCEPTION 'PHARMACY_G16_LOSS_INSPECTION_REQUIRED' USING ERRCODE='23514'; END IF;
       IF NOT EXISTS(SELECT 1 FROM public.memberships m WHERE m.shop_id=NEW.shop_id AND m.user_id=NEW.actor_user_id
         AND m.active AND m.role='OWNER' AND m.invite_revoked_at IS NULL)
       THEN RAISE EXCEPTION 'PHARMACY_G16_LOSS_OWNER_REQUIRED' USING ERRCODE='42501'; END IF;
     END IF;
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
         WHEN 'RECEIVE' THEN -(v.item->>'acceptedBase')::bigint-(v.item->>'quarantinedBase')::bigint-(v.item->>'lostBase')::bigint ELSE -(v.item->>'receivedBackBase')::bigint END)
        FROM public.pharmacy_g16_transfer_evidence v WHERE v.shop_id=b.shop_id AND v.batch_id=b.id),0)))
 OR EXISTS(SELECT 1 FROM public.pharmacy_g16_lot_locations v WHERE v.shop_id=p_shop AND v.product_id=p_product AND
       (v.physical_base<0 OR (v.physical_base>0 AND NOT EXISTS(SELECT 1 FROM public.location_stock l
         WHERE l.shop_id=v.shop_id AND l.product_id=v.product_id AND l.location_id=v.location_id))))
 OR EXISTS(SELECT 1 FROM public.location_stock l WHERE l.shop_id=p_shop AND l.product_id=p_product
    AND (l.reserved_base<>0 OR l.physical_base<>COALESCE((SELECT sum(v.physical_base)
      FROM public.pharmacy_g16_lot_locations v WHERE v.shop_id=l.shop_id AND v.product_id=l.product_id AND v.location_id=l.location_id),0)))
 OR EXISTS(SELECT 1 FROM public.catalog_products p WHERE p.shop_id=p_shop AND p.id=p_product AND
    (p.reserved_pieces<>0 OR p.stock_on_hand<>COALESCE((SELECT sum(l.physical_base) FROM public.location_stock l
      WHERE l.shop_id=p.shop_id AND l.product_id=p.id),0)+COALESCE((SELECT sum(l.dispatched_base-l.accepted_base-l.quarantined_base-l.lost_base-l.return_received_base)
      FROM public.branch_transfer_lines l WHERE l.shop_id=p.shop_id AND l.product_id=p.id),0)))
 OR EXISTS(SELECT 1 FROM public.branch_transfer_lines l WHERE l.shop_id=p_shop AND l.product_id=p_product
    AND ((SELECT count(DISTINCT v.batch_id) FROM public.pharmacy_g16_transfer_evidence v WHERE v.shop_id=l.shop_id AND v.line_id=l.id)>1
      OR EXISTS(SELECT 1 FROM public.pharmacy_g16_transfer_evidence v
         WHERE v.shop_id=l.shop_id AND v.line_id=l.id
         HAVING ROW(l.dispatched_base,l.accepted_base,l.quarantined_base,l.lost_base,l.returned_base,l.return_received_base) IS DISTINCT FROM ROW(
           COALESCE(sum((v.item->>'dispatchBase')::bigint) FILTER(WHERE v.action='DISPATCH'),0)::bigint,
           COALESCE(sum((v.item->>'acceptedBase')::bigint) FILTER(WHERE v.action='RECEIVE'),0)::bigint,
           COALESCE(sum((v.item->>'quarantinedBase')::bigint) FILTER(WHERE v.action='RECEIVE'),0)::bigint,
           COALESCE(sum((v.item->>'lostBase')::bigint) FILTER(WHERE v.action='RECEIVE'),0)::bigint,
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
  IF v.action='RECEIVE' AND (SELECT COALESCE(sum(-m.delta_pieces),0)
    FROM public.stock_movements m JOIN public.cogs_stock_events c ON c.shop_id=m.shop_id AND c.stock_movement_id=m.id
      AND c.product_id=m.product_id AND c.physical_base=m.delta_pieces AND c.on_hand_after=m.after_pieces
    WHERE m.shop_id=v.shop_id AND m.product_id=v.product_id AND m.pharmacy_transfer_loss_event_id=v.event_id
      AND m.actor_user_id=v.actor_user_id AND m.kind='OUT' AND m.location_id IS NULL)<>(v.item->>'lostBase')::bigint
  THEN RAISE EXCEPTION 'PHARMACY_G16_LOSS_ORIGINAL_MOVEMENT_MISSING' USING ERRCODE='23514'; END IF;
  PERFORM public.pharmacy_g16_assert_partition(v.shop_id,v.product_id);
 END LOOP;
 RETURN NEW;
END $fn$;
CREATE OR REPLACE FUNCTION public.pharmacy_g16_movement_gate() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
DECLARE v_active boolean; v_source uuid; v_kind text;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls
    WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id) THEN RETURN NEW; END IF;
 SELECT EXISTS(SELECT 1 FROM public.g16_shop_authority WHERE shop_id=NEW.shop_id AND mode='ACTIVE')
   INTO v_active;
 IF v_active AND NEW.kind='OUT' AND NEW.pharmacy_transfer_loss_event_id IS NOT NULL AND NEW.location_id IS NULL THEN
   IF NOT EXISTS(SELECT 1 FROM public.pharmacy_g16_transfer_evidence v JOIN public.branch_transfer_events ev
       ON ev.shop_id=v.shop_id AND ev.id=v.event_id
      WHERE v.shop_id=NEW.shop_id AND v.event_id=NEW.pharmacy_transfer_loss_event_id AND v.product_id=NEW.product_id
        AND v.action='RECEIVE' AND v.actor_user_id=NEW.actor_user_id AND (v.item->>'lostBase')::bigint=-NEW.delta_pieces
        AND NEW.delta_pieces<0 AND ev.xmin::text=pg_current_xact_id()::text)
   THEN RAISE EXCEPTION 'PHARMACY_G16_LOSS_ORIGINAL_EVENT_REQUIRED' USING ERRCODE='23514'; END IF;
   RETURN NEW;
 END IF;
 IF NOT v_active AND NEW.location_id IS NULL AND NEW.pharmacy_transfer_loss_event_id IS NULL THEN RETURN NEW; END IF;
 IF v_active AND NEW.kind='DAMAGE' AND NEW.location_id IS NOT NULL THEN
   IF NOT EXISTS(SELECT 1 FROM public.pharmacy_lot_custody_actions a
       JOIN public.location_stock_events e ON e.shop_id=a.shop_id AND e.source_id=a.id AND e.product_id=a.product_id
       WHERE a.shop_id=NEW.shop_id AND a.stock_movement_id=NEW.id AND a.product_id=NEW.product_id
        AND a.kind='DISPOSE' AND a.location_id=NEW.location_id AND a.actor_user_id=NEW.actor_user_id AND a.physical_delta=NEW.delta_pieces
        AND a.xmin::text=pg_current_xact_id()::text AND e.xmin::text=pg_current_xact_id()::text
        AND e.source_kind='ADJUST' AND e.location_id=NEW.location_id AND e.actor_user_id=NEW.actor_user_id
        AND e.delta_physical_base=NEW.delta_pieces AND e.delta_reserved_base=0)
   THEN RAISE EXCEPTION 'PHARMACY_G16_DISPOSAL_ORIGINAL_EVENT_REQUIRED' USING ERRCODE='23514'; END IF;
   RETURN NEW;
 END IF;
 IF NOT v_active OR NEW.location_id IS NULL OR NEW.kind NOT IN('PURCHASE','SALE') OR NEW.handover_line_id IS NOT NULL
 THEN RAISE EXCEPTION 'PHARMACY_G16_EXACT_CUSTODY_REQUIRED' USING ERRCODE='23514'; END IF;
 v_source:=CASE WHEN NEW.kind='PURCHASE' THEN NEW.purchase_receipt_line_id ELSE NEW.invoice_line_id END;
 v_kind:=CASE WHEN NEW.kind='PURCHASE' THEN 'GRN' ELSE 'SALE' END;
 IF NOT EXISTS(SELECT 1 FROM public.location_stock_events e
    WHERE e.shop_id=NEW.shop_id AND e.product_id=NEW.product_id AND e.location_id=NEW.location_id
      AND e.source_kind=v_kind AND e.source_id=v_source AND e.actor_user_id=NEW.actor_user_id
      AND e.delta_physical_base=NEW.delta_pieces AND e.delta_reserved_base=0
      AND e.xmin::text=pg_current_xact_id()::text)
 THEN RAISE EXCEPTION 'PHARMACY_G16_ORIGINAL_LOCATION_EVENT_REQUIRED' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $fn$;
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
  ELSIF NEW.kind='OUT' AND NEW.pharmacy_transfer_loss_event_id IS NOT NULL THEN
    IF NEW.location_id IS NOT NULL OR NEW.delta_pieces>=0 OR NEW.invoice_line_id IS NOT NULL
    THEN RAISE EXCEPTION 'PHARMACY_G16_LOSS_MOVEMENT_INVALID' USING ERRCODE='23514'; END IF;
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
-- Exact batch projection of the existing original OUT movement. Ordinary OUT remains denied.
CREATE FUNCTION public.pharmacy_g16_apply_transfer_loss() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
DECLARE v record; b record; qty bigint; held bigint;
BEGIN
 IF NEW.pharmacy_transfer_loss_event_id IS NULL THEN RETURN NEW; END IF;
 SELECT e.* INTO v FROM public.pharmacy_g16_transfer_evidence e
 WHERE e.shop_id=NEW.shop_id AND e.event_id=NEW.pharmacy_transfer_loss_event_id
 AND e.product_id=NEW.product_id AND e.action='RECEIVE';
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.pharmacy_original_grn_cost_evidence c WHERE c.shop_id=v.shop_id AND c.batch_id=v.batch_id)
 THEN RAISE EXCEPTION 'PHARMACY_G16_LOSS_EXACT_GRN_REQUIRED' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.memberships m JOIN public.pharmacy_operator_approvals a
   ON a.shop_id=m.shop_id AND a.user_id=m.user_id
   WHERE m.shop_id=NEW.shop_id AND m.user_id=NEW.actor_user_id AND m.role='OWNER' AND m.active AND m.invite_revoked_at IS NULL AND a.active
    AND EXISTS(SELECT 1 FROM public.pharmacy_operator_verification_requests r
     WHERE r.shop_id=m.shop_id AND r.operator_user_id=m.user_id AND r.status='VERIFIED'
       AND r.verified_by IS NOT NULL AND r.verified_by<>r.operator_user_id AND r.verified_by<>r.requested_by
       AND NOT EXISTS(SELECT 1 FROM public.pharmacy_operator_verification_requests later
          WHERE later.shop_id=r.shop_id AND later.operator_user_id=r.operator_user_id AND (later.requested_at,later.id)>(r.requested_at,r.id)))
   FOR SHARE OF m,a)
 THEN RAISE EXCEPTION 'PHARMACY_VERIFIED_OPERATOR_REQUIRED' USING ERRCODE='42501'; END IF;
 SELECT * INTO b FROM public.pharmacy_batches WHERE shop_id=v.shop_id AND id=v.batch_id FOR UPDATE;
 qty:=-NEW.delta_pieces;
 IF qty<=0 OR qty>b.saleable_pieces+b.quarantined_pieces OR (b.saleable_pieces>0 AND b.quarantined_pieces>0)
 THEN RAISE EXCEPTION 'PHARMACY_G16_LOSS_BATCH_BALANCE_UNCERTAIN' USING ERRCODE='23514'; END IF;
 held:=CASE WHEN b.saleable_pieces=0 THEN qty ELSE 0 END;
 UPDATE public.pharmacy_batches SET saleable_pieces=saleable_pieces-(qty-held),quarantined_pieces=quarantined_pieces-held
  WHERE shop_id=v.shop_id AND id=v.batch_id;
 INSERT INTO public.audit_events(shop_id,user_id,action,target_id,detail)
 VALUES(v.shop_id,NEW.actor_user_id,'PHARMACY_G16_TRANSIT_LOSS',v.batch_id,
   jsonb_build_object('eventId',v.event_id,'stockMovementId',NEW.id,'pieces',qty,'heldPieces',held));
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION public.pharmacy_g16_apply_transfer_loss() FROM PUBLIC;
CREATE TRIGGER pharmacy_g16_apply_transfer_loss AFTER INSERT ON public.stock_movements
 FOR EACH ROW WHEN (NEW.pharmacy_transfer_loss_event_id IS NOT NULL)
 EXECUTE FUNCTION public.pharmacy_g16_apply_transfer_loss();
DROP TRIGGER pharmacy092_stock_movement ON public.stock_movements;
CREATE TRIGGER pharmacy092_stock_movement AFTER INSERT ON public.stock_movements
 FOR EACH ROW WHEN (NEW.kind NOT IN ('PURCHASE','DAMAGE','SUPPLIER_RETURN')
    AND NEW.pharmacy_transfer_loss_event_id IS NULL
    AND (NEW.kind<>'RETURN' OR NEW.pharmacy_original_sale_movement_id IS NULL))
 EXECUTE FUNCTION public.pharmacy092_apply_canonical_movement();

-- Reuse the existing no-login G16 bill poster to reach the original COGS
-- handler without granting generic financial writes to the transfer executor.
CREATE FUNCTION public.pharmacy_g16_post_transfer_loss(
 p_shop uuid,p_product uuid,p_actor uuid,p_session text,p_qty bigint,p_event uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
DECLARE p record; v_move uuid;
BEGIN
 IF NOT pg_has_role(session_user,'ozzyl_g16_executor','USAGE') OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 THEN RAISE EXCEPTION 'PHARMACY_G16_LOSS_EXECUTOR_REQUIRED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,'OWNER',true);
 PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' FOR SHARE;
 IF NOT FOUND OR p_qty IS NULL OR p_qty NOT BETWEEN 1 AND 1000000000
 THEN RAISE EXCEPTION 'PHARMACY_G16_LOSS_AUTHORITY_OR_QUANTITY_INVALID' USING ERRCODE='23514'; END IF;
 SELECT id,stock_on_hand,reserved_pieces,track_stock,unit_code INTO p FROM public.catalog_products
 WHERE shop_id=p_shop AND id=p_product FOR UPDATE;
 IF NOT FOUND OR p.stock_on_hand-p.reserved_pieces<p_qty OR p.reserved_pieces<>0 OR NOT p.track_stock OR p.unit_code<>'PCS'
 THEN RAISE EXCEPTION 'PHARMACY_G16_LOSS_STOCK_INSUFFICIENT' USING ERRCODE='23514'; END IF;
 UPDATE public.catalog_products SET stock_on_hand=stock_on_hand-p_qty,updated_at=now() WHERE shop_id=p_shop AND id=p_product;
 INSERT INTO public.stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason,pharmacy_transfer_loss_event_id)
 VALUES(p_shop,p_product,p_actor,'OUT',-p_qty,p.stock_on_hand,p.stock_on_hand-p_qty,'G16 approved transfer loss '||p_event,p_event) RETURNING id INTO v_move;
 -- For nonpharmacy forged requests the apply trigger rejects absent exact batch.
 IF NOT EXISTS(SELECT 1 FROM public.cogs_stock_events WHERE shop_id=p_shop AND stock_movement_id=v_move
   AND product_id=p_product AND physical_base=-p_qty AND on_hand_after=p.stock_on_hand-p_qty)
 OR NOT EXISTS(SELECT 1 FROM public.cogs_product_valuations WHERE shop_id=p_shop AND product_id=p_product AND on_hand_base=p.stock_on_hand-p_qty)
 THEN RAISE EXCEPTION 'PHARMACY_G16_LOSS_COST_EVIDENCE_REQUIRED' USING ERRCODE='23514'; END IF;
 RETURN v_move;
END $fn$;
ALTER FUNCTION public.pharmacy_g16_post_transfer_loss(uuid,uuid,uuid,text,bigint,uuid) OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.pharmacy_g16_post_transfer_loss(uuid,uuid,uuid,text,bigint,uuid) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.pharmacy_g16_post_transfer_loss(uuid,uuid,uuid,text,bigint,uuid) TO ozzyl_g16_executor;

CREATE VIEW public.pharmacy_g16_transfer_loss_evidence WITH (security_invoker=true) AS
 SELECT v.shop_id,v.event_id,v.transfer_id,v.line_id,v.product_id,v.batch_id,m.id AS stock_movement_id,-m.delta_pieces AS lost_base,
        m.actor_user_id,m.created_at
 FROM public.pharmacy_g16_transfer_evidence v JOIN public.stock_movements m
 ON m.shop_id=v.shop_id AND m.product_id=v.product_id AND m.pharmacy_transfer_loss_event_id=v.event_id
 WHERE v.action='RECEIVE' AND m.kind='OUT';
REVOKE ALL ON public.pharmacy_g16_transfer_loss_evidence FROM PUBLIC,ozzyl_app;
GRANT SELECT ON public.pharmacy_g16_transfer_loss_evidence TO ozzyl_app;

