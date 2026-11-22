-- After original partial tracked-return owner and pharmacy reservation.
-- Existing partial writer reads original immutable money history; no financial write grant.
GRANT SELECT ON public.invoice_order_returns,public.refund_records TO ozzyl_g16_bill_poster;

CREATE OR REPLACE VIEW public.pharmacy_g16_lot_locations WITH (security_invoker=true) AS
 SELECT shop_id,product_id,batch_id,location_id,sum(delta)::bigint AS physical_base
 FROM (
   SELECT e.shop_id,e.product_id,e.batch_id,m.location_id,
      (e.saleable_delta+e.quarantine_delta)::bigint AS delta
   FROM public.pharmacy_batch_events e JOIN public.stock_movements m
     ON m.shop_id=e.shop_id AND m.id=e.stock_movement_id AND m.product_id=e.product_id
   WHERE m.location_id IS NOT NULL AND e.kind IN('RECEIVE','SALE','QUARANTINE_RETURN')
   UNION ALL
   SELECT v.shop_id,v.product_id,v.batch_id,e.location_id,e.delta_physical_base
   FROM public.pharmacy_g16_transfer_evidence v JOIN public.location_stock_events e
     ON e.shop_id=v.shop_id AND e.source_id=v.event_id AND e.product_id=v.product_id
   WHERE e.source_kind IN('TRANSFER_DISPATCH','TRANSFER_ACCEPT','TRANSFER_RETURN','TRANSFER_QUARANTINE')
   UNION ALL
   SELECT a.shop_id,a.product_id,a.batch_id,m.location_id,a.physical_delta
   FROM public.pharmacy_lot_custody_actions a JOIN public.stock_movements m
    ON m.shop_id=a.shop_id AND m.id=a.stock_movement_id AND m.product_id=a.product_id
   WHERE a.kind='DISPOSE' AND m.kind='DAMAGE' AND m.location_id IS NOT NULL
   UNION ALL
   SELECT a.shop_id,a.product_id,a.batch_id,m.location_id,m.delta_pieces
   FROM public.pharmacy_supplier_lot_return_evidence a JOIN public.stock_movements m
    ON m.shop_id=a.shop_id AND m.id=a.stock_movement_id AND m.product_id=a.product_id
   WHERE m.kind='SUPPLIER_RETURN' AND m.location_id IS NOT NULL
 ) movements GROUP BY shop_id,product_id,batch_id,location_id;

CREATE OR REPLACE FUNCTION public.pharmacy_g16_attribute_reservation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
DECLARE ln record; b record; wanted bigint; take_qty bigint; line_id uuid; partial_release boolean:=false;
BEGIN
 IF NEW.source_kind NOT IN('RESERVE','HANDOVER','RELEASE') OR NOT EXISTS(
 SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id) THEN RETURN NEW; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.g16_shop_authority WHERE shop_id=NEW.shop_id AND mode='ACTIVE')
 THEN RAISE EXCEPTION 'PHARMACY_LOCATION_AUTHORITY_REQUIRED' USING ERRCODE='23514'; END IF;
 PERFORM 1 FROM public.catalog_products WHERE shop_id=NEW.shop_id AND id=NEW.product_id FOR UPDATE;
 IF NEW.source_kind='HANDOVER' THEN
   SELECT h.invoice_line_id INTO line_id FROM public.invoice_handover_lines h JOIN public.invoice_handovers hd ON hd.shop_id=h.shop_id AND hd.id=h.handover_id
    WHERE h.shop_id=NEW.shop_id AND h.id=NEW.source_id AND hd.actor_user_id=NEW.actor_user_id AND h.xmin::text=pg_current_xact_id()::text;
 ELSIF NEW.source_kind='RELEASE' THEN
   SELECT a.invoice_line_id INTO line_id FROM public.invoice_order_partial_return_lines a
    JOIN public.invoice_order_partial_returns r ON r.shop_id=a.shop_id AND r.id=a.partial_return_id
    WHERE a.shop_id=NEW.shop_id AND md5(a.partial_return_id::text||':'||a.invoice_line_id::text)::uuid=NEW.source_id
      AND a.released_pieces=-NEW.delta_reserved_base AND r.actor_user_id=NEW.actor_user_id
      AND r.xmin::text=pg_current_xact_id()::text AND a.xmin::text=pg_current_xact_id()::text;
   partial_release:=FOUND;
   IF NOT partial_release THEN line_id:=NEW.source_id; END IF;
 ELSE line_id:=NEW.source_id; END IF;
 SELECT l.*,i.status,i.tracked_order,i.cashier_user_id INTO ln FROM public.invoice_lines l
 JOIN public.invoices i ON i.shop_id=l.shop_id AND i.id=l.invoice_id
 WHERE l.shop_id=NEW.shop_id AND l.id=line_id AND l.product_id=NEW.product_id AND l.source_location_id=NEW.location_id;
 IF NOT FOUND OR NOT ln.tracked_order OR ln.status<>'POSTED'
 THEN RAISE EXCEPTION 'PHARMACY_G16_EXACT_CUSTODY_REQUIRED' USING ERRCODE='23514'; END IF;
 wanted:=abs(NEW.delta_reserved_base);
 IF wanted<1 THEN RAISE EXCEPTION 'PHARMACY_G16_BATCH_CLAIM_INVALID' USING ERRCODE='23514'; END IF;
 IF NEW.source_kind='RESERVE' THEN
   IF NEW.delta_reserved_base<=0 OR NEW.delta_physical_base<>0 OR ln.cashier_user_id<>NEW.actor_user_id OR ln.reserved_pieces<>wanted
    OR NOT EXISTS(SELECT 1 FROM public.line_location_reservations c WHERE c.shop_id=NEW.shop_id AND c.invoice_line_id=line_id
      AND c.source_location_id=NEW.location_id AND c.reserved_base=wanted AND c.xmin::text=pg_current_xact_id()::text)
    OR EXISTS(SELECT 1 FROM public.pharmacy_g16_reservation_evidence r WHERE r.shop_id=NEW.shop_id AND r.invoice_line_id=line_id)
   THEN RAISE EXCEPTION 'PHARMACY_G16_BATCH_CLAIM_INVALID' USING ERRCODE='23514'; END IF;
   IF NOT EXISTS(SELECT 1 FROM public.pharmacy_operator_approvals a JOIN public.memberships m ON m.shop_id=a.shop_id AND m.user_id=a.user_id
     JOIN public.pharmacy_product_controls c ON c.shop_id=a.shop_id AND c.product_id=NEW.product_id
     JOIN public.pharmacy_global_authority g ON g.singleton_id=1
     WHERE a.shop_id=NEW.shop_id AND a.user_id=NEW.actor_user_id AND a.active AND m.active AND m.invite_revoked_at IS NULL
       AND m.role IN('OWNER','CASHIER') AND c.enabled AND c.legal_class='OTC' AND c.regulatory_verified_at IS NOT NULL AND c.approved_at IS NOT NULL AND g.approved
       AND EXISTS(SELECT 1 FROM public.pharmacy_operator_verification_requests r WHERE r.shop_id=m.shop_id AND r.operator_user_id=m.user_id
         AND r.status='VERIFIED' AND r.verified_by IS NOT NULL AND r.verified_by<>r.operator_user_id AND r.verified_by<>r.requested_by
         AND NOT EXISTS(SELECT 1 FROM public.pharmacy_operator_verification_requests later WHERE later.shop_id=r.shop_id AND later.operator_user_id=r.operator_user_id AND (later.requested_at,later.id)>(r.requested_at,r.id))))
    THEN RAISE EXCEPTION 'PHARMACY_OPERATOR_CURRENT_VERIFICATION_REQUIRED' USING ERRCODE='23514'; END IF;
   FOR b IN SELECT p.id,LEAST(p.saleable_pieces,v.physical_base)-COALESCE((
       SELECT sum(c.reserved_base) FROM public.pharmacy_g16_batch_claims c WHERE c.shop_id=p.shop_id AND c.batch_id=p.id AND c.location_id=NEW.location_id),0) AS available
     FROM public.pharmacy_batches p JOIN public.pharmacy_g16_lot_locations v ON v.shop_id=p.shop_id AND v.batch_id=p.id AND v.location_id=NEW.location_id
     WHERE p.shop_id=NEW.shop_id AND p.product_id=NEW.product_id AND p.saleable_pieces>0 AND p.quarantined_pieces=0 AND NOT p.recalled
       AND p.expires_on>(transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date
     ORDER BY p.expires_on,p.id FOR UPDATE OF p LOOP
     EXIT WHEN wanted=0;take_qty:=LEAST(wanted,GREATEST(b.available,0));IF take_qty=0 THEN CONTINUE; END IF;
     INSERT INTO public.pharmacy_g16_reservation_evidence VALUES(NEW.shop_id,NEW.id,line_id,NEW.product_id,b.id,NEW.location_id,take_qty);
     wanted:=wanted-take_qty;
   END LOOP;
 ELSIF NEW.source_kind='HANDOVER' THEN
   IF NEW.delta_reserved_base>=0 OR NEW.delta_physical_base<>NEW.delta_reserved_base
    THEN RAISE EXCEPTION 'PHARMACY_G16_BATCH_HANDOVER_INVALID' USING ERRCODE='23514'; END IF;
   FOR b IN SELECT e.batch_id AS id,e.pieces AS consumed FROM public.pharmacy_batch_events e JOIN public.stock_movements m ON m.shop_id=e.shop_id AND m.id=e.stock_movement_id
    WHERE e.shop_id=NEW.shop_id AND e.kind='SALE' AND m.handover_line_id=NEW.source_id AND m.invoice_line_id=line_id AND m.location_id=NEW.location_id
      AND m.actor_user_id=NEW.actor_user_id AND m.xmin::text=pg_current_xact_id()::text LOOP
     IF b.consumed>wanted OR b.consumed>COALESCE((SELECT c.reserved_base FROM public.pharmacy_g16_batch_claims c
       WHERE c.shop_id=NEW.shop_id AND c.invoice_line_id=line_id AND c.batch_id=b.id AND c.location_id=NEW.location_id),0)
     THEN RAISE EXCEPTION 'PHARMACY_G16_BATCH_HANDOVER_INVALID' USING ERRCODE='23514'; END IF;
     INSERT INTO public.pharmacy_g16_reservation_evidence VALUES(NEW.shop_id,NEW.id,line_id,NEW.product_id,b.id,NEW.location_id,-b.consumed);
     wanted:=wanted-b.consumed;
   END LOOP;
 ELSE
   IF NEW.delta_reserved_base>=0 OR NEW.delta_physical_base<>0 OR (NOT partial_release AND (ln.reserved_pieces<>0
    OR EXISTS(SELECT 1 FROM public.line_location_reservations c WHERE c.shop_id=NEW.shop_id AND c.invoice_line_id=line_id)))
    THEN RAISE EXCEPTION 'PHARMACY_G16_BATCH_RELEASE_INVALID' USING ERRCODE='23514'; END IF;
   FOR b IN SELECT c.batch_id AS id,c.reserved_base FROM public.pharmacy_g16_batch_claims c
    WHERE c.shop_id=NEW.shop_id AND c.invoice_line_id=line_id AND c.location_id=NEW.location_id ORDER BY c.batch_id LOOP
     EXIT WHEN wanted=0;
     IF b.reserved_base<=0 OR (NOT partial_release AND b.reserved_base>wanted) THEN RAISE EXCEPTION 'PHARMACY_G16_BATCH_RELEASE_INVALID' USING ERRCODE='23514'; END IF;
     take_qty:=LEAST(wanted,b.reserved_base);
     INSERT INTO public.pharmacy_g16_reservation_evidence VALUES(NEW.shop_id,NEW.id,line_id,NEW.product_id,b.id,NEW.location_id,-take_qty);
     wanted:=wanted-take_qty;
   END LOOP;
 END IF;
 IF wanted<>0 THEN RAISE EXCEPTION 'PHARMACY_G16_BATCH_CLAIM_SHORTFALL' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $fn$;

CREATE OR REPLACE FUNCTION public.pharmacy_g16_location_event_gate() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls
   WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id) THEN RETURN NEW; END IF;
 IF NEW.source_kind IN('RESERVE','RELEASE','HANDOVER') THEN
   IF NEW.delta_reserved_base=0 THEN RAISE EXCEPTION 'PHARMACY_G16_BATCH_CLAIM_INVALID' USING ERRCODE='23514'; END IF;
   RETURN NEW;
 END IF;
 IF NEW.source_kind='RETURN' AND NEW.delta_physical_base>0 THEN
    IF NEW.delta_reserved_base<>0 OR NOT EXISTS(
       SELECT 1 FROM public.stock_movements m JOIN public.pharmacy_batch_events e ON e.shop_id=m.shop_id AND e.stock_movement_id=m.id
       WHERE m.shop_id=NEW.shop_id AND m.id=NEW.source_id AND m.product_id=NEW.product_id AND m.location_id=NEW.location_id
         AND m.actor_user_id=NEW.actor_user_id AND m.kind='RETURN' AND m.delta_pieces=NEW.delta_physical_base
         AND m.xmin::text=pg_current_xact_id()::text AND e.kind='QUARANTINE_RETURN' AND e.pieces=m.delta_pieces
         AND e.original_sale_event_id=m.pharmacy_original_batch_sale_event_id)
    THEN RAISE EXCEPTION 'PHARMACY_G16_CUSTOMER_RETURN_LOCATION_REQUIRED' USING ERRCODE='23514'; END IF;
    RETURN NEW;
 END IF;
 IF NEW.source_kind='RETURN' AND NEW.delta_physical_base<0 THEN
   IF NEW.delta_reserved_base<>0 OR NOT EXISTS(
     SELECT 1 FROM public.purchase_supplier_returns r JOIN public.pharmacy_original_grn_locations g
      ON g.shop_id=r.shop_id AND g.product_id=r.product_id AND g.purchase_receipt_line_id=r.purchase_receipt_line_id
     WHERE r.shop_id=NEW.shop_id AND r.id=NEW.source_id AND r.product_id=NEW.product_id
      AND r.recorded_by=NEW.actor_user_id AND r.returned_base_units=-NEW.delta_physical_base
      AND g.location_id=NEW.location_id AND r.xmin::text=pg_current_xact_id()::text
      AND EXISTS(SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=r.shop_id AND a.mode='ACTIVE'))
    THEN RAISE EXCEPTION 'PHARMACY_G16_SUPPLIER_RETURN_LOCATION_EVIDENCE_REQUIRED' USING ERRCODE='23514'; END IF;
    RETURN NEW;
 END IF;
 IF NEW.source_kind='ADJUST' THEN
   IF NEW.delta_physical_base>=0 OR NEW.delta_reserved_base<>0 OR NOT EXISTS(
     SELECT 1 FROM public.pharmacy_lot_custody_actions a
     WHERE a.shop_id=NEW.shop_id AND a.id=NEW.source_id AND a.product_id=NEW.product_id
       AND a.kind='DISPOSE' AND a.actor_user_id=NEW.actor_user_id AND a.physical_delta=NEW.delta_physical_base
       AND a.location_id=NEW.location_id AND a.xmin::text=pg_current_xact_id()::text)
   THEN RAISE EXCEPTION 'PHARMACY_G16_DISPOSAL_LOCATION_EVIDENCE_REQUIRED' USING ERRCODE='23514'; END IF;
   RETURN NEW;
 END IF;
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

-- Validate original partial return line, sale handover, batch and owner before
-- the existing stock trigger records returned pieces as held. Whole lot is held
-- to avoid mixing returned medicine with saleable siblings.
CREATE FUNCTION public.pharmacy_g16_validate_customer_return(p_move public.stock_movements) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
DECLARE v_batch record;
BEGIN
 IF p_move.delta_pieces<=0 OR p_move.pharmacy_original_batch_sale_event_id IS NULL OR p_move.pharmacy_original_sale_movement_id IS NULL
 OR NOT EXISTS(SELECT 1 FROM public.invoice_order_partial_returns r JOIN public.invoice_order_partial_return_lines a
      ON a.shop_id=r.shop_id AND a.partial_return_id=r.id AND a.invoice_id=r.invoice_id
    WHERE r.shop_id=p_move.shop_id AND r.id=p_move.order_partial_return_id AND r.actor_user_id=p_move.actor_user_id
    AND r.xmin::text=pg_current_xact_id()::text AND a.invoice_line_id=p_move.invoice_line_id AND a.restocked_pieces=p_move.delta_pieces
    AND a.inspected AND a.restockable AND a.xmin::text=pg_current_xact_id()::text)
 THEN RAISE EXCEPTION 'PHARMACY_G16_CUSTOMER_RETURN_ORIGINAL_EVENT_REQUIRED' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.memberships m JOIN public.pharmacy_operator_approvals a ON a.shop_id=m.shop_id AND a.user_id=m.user_id
   WHERE m.shop_id=p_move.shop_id AND m.user_id=p_move.actor_user_id AND m.role='OWNER' AND m.active AND m.invite_revoked_at IS NULL AND a.active
    AND EXISTS(SELECT 1 FROM public.pharmacy_operator_verification_requests r WHERE r.shop_id=m.shop_id AND r.operator_user_id=m.user_id
      AND r.status='VERIFIED' AND r.verified_by IS NOT NULL AND r.verified_by<>r.operator_user_id AND r.verified_by<>r.requested_by
      AND NOT EXISTS(SELECT 1 FROM public.pharmacy_operator_verification_requests later WHERE later.shop_id=r.shop_id AND later.operator_user_id=r.operator_user_id AND (later.requested_at,later.id)>(r.requested_at,r.id)))
   FOR SHARE OF m,a)
 THEN RAISE EXCEPTION 'PHARMACY_VERIFIED_OPERATOR_REQUIRED' USING ERRCODE='42501'; END IF;
 SELECT b.id,b.saleable_pieces INTO v_batch FROM public.pharmacy_batch_events e JOIN public.stock_movements m
   ON m.shop_id=e.shop_id AND m.id=e.stock_movement_id AND m.product_id=e.product_id
   JOIN public.pharmacy_batches b ON b.shop_id=e.shop_id AND b.id=e.batch_id AND b.product_id=e.product_id
   WHERE e.shop_id=p_move.shop_id AND e.id=p_move.pharmacy_original_batch_sale_event_id AND e.kind='SALE'
     AND m.kind='SALE' AND m.id=p_move.pharmacy_original_sale_movement_id AND m.invoice_line_id=p_move.invoice_line_id
     AND m.product_id=p_move.product_id AND m.location_id=p_move.location_id AND m.handover_line_id IS NOT NULL
     AND e.pieces-COALESCE((SELECT sum(r.pieces) FROM public.pharmacy_batch_events r WHERE r.shop_id=e.shop_id AND r.original_sale_event_id=e.id),0)>=p_move.delta_pieces
     AND EXISTS(SELECT 1 FROM public.pharmacy_original_grn_cost_evidence c WHERE c.shop_id=b.shop_id AND c.batch_id=b.id)
   FOR UPDATE OF b;
 IF NOT FOUND THEN RAISE EXCEPTION 'PHARMACY_G16_CUSTOMER_RETURN_EXACT_SALE_REQUIRED' USING ERRCODE='23514'; END IF;
 IF v_batch.saleable_pieces>0 THEN
   PERFORM public.pharmacy_post094_hold_lot(p_move.shop_id,v_batch.id,'QUARANTINE','Customer return: conservative whole-lot hold','Original partial return '||p_move.order_partial_return_id,p_move.actor_user_id);
 END IF;
END $fn$;
REVOKE ALL ON FUNCTION public.pharmacy_g16_validate_customer_return(public.stock_movements) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;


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
 IF v_active AND NEW.kind='RETURN' AND NEW.location_id IS NOT NULL THEN
    PERFORM public.pharmacy_g16_validate_customer_return(NEW);
    RETURN NEW;
 END IF;
 IF v_active AND NEW.kind='SUPPLIER_RETURN' AND NEW.location_id IS NOT NULL THEN
   IF NOT EXISTS(SELECT 1 FROM public.purchase_supplier_returns r JOIN public.pharmacy_original_grn_locations g
       ON g.shop_id=r.shop_id AND g.product_id=r.product_id AND g.purchase_receipt_line_id=r.purchase_receipt_line_id
       WHERE r.shop_id=NEW.shop_id AND r.id=NEW.purchase_supplier_return_id AND r.product_id=NEW.product_id
        AND r.recorded_by=NEW.actor_user_id AND r.returned_base_units=-NEW.delta_pieces
        AND g.location_id=NEW.location_id AND r.xmin::text=pg_current_xact_id()::text
        AND NEW.delta_pieces<0 AND NEW.invoice_line_id IS NULL)
   THEN RAISE EXCEPTION 'PHARMACY_G16_SUPPLIER_RETURN_ORIGINAL_GRN_REQUIRED' USING ERRCODE='23514'; END IF;
   RETURN NEW;
 END IF;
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
 IF v_active AND NEW.kind='SALE' AND NEW.handover_line_id IS NOT NULL AND NEW.location_id IS NOT NULL THEN
   IF NOT EXISTS(SELECT 1 FROM public.invoice_handover_lines h JOIN public.invoice_handovers hd ON hd.shop_id=h.shop_id AND hd.id=h.handover_id
      WHERE h.shop_id=NEW.shop_id AND h.id=NEW.handover_line_id AND h.invoice_line_id=NEW.invoice_line_id
        AND hd.actor_user_id=NEW.actor_user_id AND h.xmin::text=pg_current_xact_id()::text)
   THEN RAISE EXCEPTION 'PHARMACY_G16_BATCH_HANDOVER_INVALID' USING ERRCODE='23514'; END IF;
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

CREATE OR REPLACE FUNCTION public.pharmacy_g16_verify_partition_event() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id)
 THEN RETURN NEW; END IF;
 IF NEW.source_kind IN('RESERVE','HANDOVER','RELEASE') THEN
   IF COALESCE((SELECT sum(r.delta_reserved_base) FROM public.pharmacy_g16_reservation_evidence r WHERE r.shop_id=NEW.shop_id AND r.location_event_id=NEW.id),0)<>NEW.delta_reserved_base
    THEN RAISE EXCEPTION 'PHARMACY_G16_BATCH_CLAIM_EVIDENCE_MISSING' USING ERRCODE='23514'; END IF;
   PERFORM public.pharmacy_g16_assert_partition(NEW.shop_id,NEW.product_id);
   RETURN NEW;
 END IF;
 IF NEW.source_kind NOT LIKE 'TRANSFER_%' AND NOT EXISTS(SELECT 1 FROM public.stock_movements m
   WHERE m.shop_id=NEW.shop_id AND m.product_id=NEW.product_id AND m.location_id=NEW.location_id
    AND m.actor_user_id=NEW.actor_user_id AND m.delta_pieces=NEW.delta_physical_base
    AND ((NEW.source_kind='GRN' AND m.kind='PURCHASE' AND m.purchase_receipt_line_id=NEW.source_id)
      OR (NEW.source_kind='SALE' AND m.kind='SALE' AND m.invoice_line_id=NEW.source_id)
       OR (NEW.source_kind='RETURN' AND m.kind='RETURN' AND m.id=NEW.source_id AND EXISTS(
         SELECT 1 FROM public.pharmacy_batch_events b JOIN public.cogs_stock_events c ON c.shop_id=b.shop_id AND c.stock_movement_id=b.stock_movement_id AND c.product_id=b.product_id
          WHERE b.shop_id=m.shop_id AND b.stock_movement_id=m.id AND b.kind='QUARANTINE_RETURN'
           AND b.pieces=m.delta_pieces AND b.original_sale_event_id=m.pharmacy_original_batch_sale_event_id
           AND c.physical_base=m.delta_pieces AND c.on_hand_after=m.after_pieces))
       OR (NEW.source_kind='RETURN' AND m.kind='SUPPLIER_RETURN' AND m.purchase_supplier_return_id=NEW.source_id AND EXISTS(
          SELECT 1 FROM public.pharmacy_supplier_lot_return_evidence r JOIN public.cogs_stock_events c
          ON c.shop_id=r.shop_id AND c.stock_movement_id=r.stock_movement_id AND c.product_id=r.product_id
          WHERE r.shop_id=m.shop_id AND r.stock_movement_id=m.id AND r.supplier_return_id=NEW.source_id
           AND r.returned_pieces=-NEW.delta_physical_base AND c.physical_base=m.delta_pieces AND c.on_hand_after=m.after_pieces))
       OR (NEW.source_kind='ADJUST' AND m.kind='DAMAGE' AND EXISTS(
         SELECT 1 FROM public.pharmacy_lot_custody_actions a WHERE a.shop_id=m.shop_id AND a.stock_movement_id=m.id
          AND a.id=NEW.source_id AND a.location_id=NEW.location_id AND a.kind='DISPOSE'))))
 THEN RAISE EXCEPTION 'PHARMACY_G16_ORIGINAL_MOVEMENT_MISSING' USING ERRCODE='23514'; END IF;
 PERFORM public.pharmacy_g16_assert_partition(NEW.shop_id,NEW.product_id);
 RETURN NEW;
END $fn$;

-- Inverse proof for every newly posted physical return: no movement without its
-- exact location event and original batch proof. No new money writer.
CREATE FUNCTION public.pharmacy_g16_verify_customer_return() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
BEGIN
 IF NEW.kind<>'RETURN' OR NEW.location_id IS NULL OR NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls c WHERE c.shop_id=NEW.shop_id AND c.product_id=NEW.product_id)
 THEN RETURN NEW; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.location_stock_events e JOIN public.pharmacy_batch_events b
    ON b.shop_id=e.shop_id AND b.stock_movement_id=e.source_id AND b.product_id=e.product_id
    WHERE e.shop_id=NEW.shop_id AND e.source_kind='RETURN' AND e.source_id=NEW.id AND e.location_id=NEW.location_id
     AND e.product_id=NEW.product_id AND e.actor_user_id=NEW.actor_user_id AND e.delta_physical_base=NEW.delta_pieces AND e.delta_reserved_base=0
     AND b.kind='QUARANTINE_RETURN' AND b.pieces=NEW.delta_pieces AND b.original_sale_event_id=NEW.pharmacy_original_batch_sale_event_id)
 THEN RAISE EXCEPTION 'PHARMACY_G16_CUSTOMER_RETURN_POST_MISSING' USING ERRCODE='23514'; END IF;
 PERFORM public.pharmacy_g16_assert_partition(NEW.shop_id,NEW.product_id);
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION public.pharmacy_g16_verify_customer_return() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER pharmacy_g16_verify_customer_return AFTER INSERT ON public.stock_movements
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.pharmacy_g16_verify_customer_return();


-- A00: reconcile this narrow patch with the final combined return owner.
-- Never overwrite unrelated serial, pack or finance changes; fail if anchors differ.
DO $patch$
DECLARE f text; needle text; replacement text;
BEGIN
 SELECT pg_get_functiondef('public.g16_apply_original_partial_return(uuid,uuid,uuid,uuid,text,bigint,uuid,jsonb)'::regprocedure) INTO f;
 needle:=$old$release_id uuid; move_id uuid; effects$old$; replacement:=$new$release_id uuid; move_id uuid; pharmacy boolean; effects$new$;
 IF (length(f)-length(replace(f,needle,'')))/length(needle)<>1 THEN RAISE EXCEPTION 'PHARMACY_G16_PARTIAL_RETURN_OWNER_RECONCILIATION_REQUIRED'; END IF;
 f:=replace(f,needle,replacement);
 needle:=$old$   OR x->>'originalSaleMovementId' IS NOT NULL$old$; replacement:='';
 IF (length(f)-length(replace(f,needle,'')))/length(needle)<>1 THEN RAISE EXCEPTION 'PHARMACY_G16_PARTIAL_RETURN_OWNER_RECONCILIATION_REQUIRED'; END IF;
 f:=replace(f,needle,replacement);
 needle:=$old$    OR EXISTS(SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=p_shop AND product_id=p.id)
$old$; replacement:='';
 IF (length(f)-length(replace(f,needle,'')))/length(needle)<>1 THEN RAISE EXCEPTION 'PHARMACY_G16_PARTIAL_RETURN_OWNER_RECONCILIATION_REQUIRED'; END IF;
 f:=replace(f,needle,replacement);
 needle:=$old$  SELECT branch_id INTO branch FROM public.inventory_locations$old$; replacement:=$new$  pharmacy:=EXISTS(SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=p_shop AND product_id=p.id);
  IF (pharmacy AND received>0 AND (x->>'originalSaleMovementId' IS NULL OR x->>'originalBatchSaleEventId' IS NULL))
    OR ((NOT pharmacy OR received=0) AND (x->>'originalSaleMovementId' IS NOT NULL OR x->>'originalBatchSaleEventId' IS NOT NULL))
  THEN RAISE EXCEPTION 'PHARMACY_G16_CUSTOMER_RETURN_EXACT_SALE_REQUIRED' USING ERRCODE='23514'; END IF;
  SELECT branch_id INTO branch FROM public.inventory_locations$new$;
 IF (length(f)-length(replace(f,needle,'')))/length(needle)<>1 THEN RAISE EXCEPTION 'PHARMACY_G16_PARTIAL_RETURN_OWNER_RECONCILIATION_REQUIRED'; END IF;
 f:=replace(f,needle,replacement);
 needle:=$old$reason,invoice_line_id,order_partial_return_id,location_id)
   VALUES(p_shop,p.id,p_actor,'RETURN',restore,p.stock_on_hand,p.stock_on_hand+restore,'Original inspected partial return',l.id,p_return,l.source_location_id)$old$; replacement:=$new$reason,invoice_line_id,order_partial_return_id,location_id,pharmacy_original_sale_movement_id,pharmacy_original_batch_sale_event_id)
   VALUES(p_shop,p.id,p_actor,'RETURN',restore,p.stock_on_hand,p.stock_on_hand+restore,'Original inspected partial return',l.id,p_return,l.source_location_id,
     (x->>'originalSaleMovementId')::uuid,(x->>'originalBatchSaleEventId')::uuid)$new$;
 IF (length(f)-length(replace(f,needle,'')))/length(needle)<>1 THEN RAISE EXCEPTION 'PHARMACY_G16_PARTIAL_RETURN_OWNER_RECONCILIATION_REQUIRED'; END IF;
 f:=replace(f,needle,replacement);
 EXECUTE f;
END $patch$;
