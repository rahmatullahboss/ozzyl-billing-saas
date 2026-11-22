-- Forward candidate after transit loss and original G16 supplier return owner.
-- Reuse original AP / receivable allocation and canonical supplier return writer.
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
CREATE OR REPLACE FUNCTION public.pharmacy_g16_location_event_gate() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls
   WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id) THEN RETURN NEW; END IF;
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
 IF NEW.source_kind NOT LIKE 'TRANSFER_%' AND NOT EXISTS(SELECT 1 FROM public.stock_movements m
   WHERE m.shop_id=NEW.shop_id AND m.product_id=NEW.product_id AND m.location_id=NEW.location_id
    AND m.actor_user_id=NEW.actor_user_id AND m.delta_pieces=NEW.delta_physical_base
    AND ((NEW.source_kind='GRN' AND m.kind='PURCHASE' AND m.purchase_receipt_line_id=NEW.source_id)
      OR (NEW.source_kind='SALE' AND m.kind='SALE' AND m.invoice_line_id=NEW.source_id)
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
CREATE OR REPLACE FUNCTION pharmacy_post094_apply_supplier_lot_return()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $func$
DECLARE v_return record; v_batch pharmacy_batches%ROWTYPE;
 v_split record; v_take_hold bigint; v_take_sale bigint; v_pieces bigint;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM pharmacy_product_controls
     WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id)
    THEN RETURN NEW; END IF;
  SELECT * INTO v_return FROM purchase_supplier_returns
   WHERE shop_id=NEW.shop_id AND id=NEW.purchase_supplier_return_id
     AND product_id=NEW.product_id FOR SHARE;
  IF v_return.id IS NULL THEN
    RAISE EXCEPTION 'PHARMACY_SUPPLIER_RETURN_MISSING' USING ERRCODE='23514';
  END IF;
  SELECT * INTO v_split FROM purchase_supplier_return_allocations
    WHERE shop_id=NEW.shop_id AND return_id=v_return.id
       AND payable_id=v_return.payable_id FOR SHARE;
  IF v_split.id IS NULL OR
    v_split.ap_offset_minor+v_split.receivable_minor<>v_return.credit_minor THEN
    RAISE EXCEPTION 'PHARMACY_SUPPLIER_AP_CREDIT_DRIFT' USING ERRCODE='23514';
  END IF;
  SELECT * INTO v_batch FROM pharmacy_batches b
    WHERE b.shop_id=NEW.shop_id AND b.product_id=NEW.product_id
      AND b.purchase_receipt_line_id=v_return.purchase_receipt_line_id FOR UPDATE;
  v_pieces=-NEW.delta_pieces;
  IF v_batch.id IS NULL OR v_pieces<=0 OR
    v_batch.saleable_pieces+v_batch.quarantined_pieces<v_pieces
    THEN RAISE EXCEPTION 'PHARMACY_EXACT_LOT_SUPPLIER_SHORTFALL' USING ERRCODE='23514';
  END IF;
  IF NEW.location_id IS NOT NULL THEN
    IF NOT EXISTS(SELECT 1 FROM public.pharmacy_original_grn_locations g WHERE g.shop_id=NEW.shop_id
       AND g.batch_id=v_batch.id AND g.location_id=NEW.location_id)
      OR NOT EXISTS(SELECT 1 FROM public.pharmacy_original_grn_cost_evidence c WHERE c.shop_id=NEW.shop_id AND c.batch_id=v_batch.id)
      OR (v_batch.saleable_pieces>0 AND v_batch.quarantined_pieces>0)
      OR v_pieces>COALESCE((SELECT v.physical_base FROM public.pharmacy_g16_lot_locations v
          WHERE v.shop_id=NEW.shop_id AND v.batch_id=v_batch.id AND v.location_id=NEW.location_id),0)
    THEN RAISE EXCEPTION 'PHARMACY_G16_SUPPLIER_RETURN_LOCAL_LOT_REQUIRED' USING ERRCODE='23514'; END IF;
    IF NOT EXISTS(SELECT 1 FROM public.memberships m JOIN public.pharmacy_operator_approvals a
      ON a.shop_id=m.shop_id AND a.user_id=m.user_id
      WHERE m.shop_id=NEW.shop_id AND m.user_id=NEW.actor_user_id AND m.role='OWNER' AND m.active AND m.invite_revoked_at IS NULL AND a.active
        AND EXISTS(SELECT 1 FROM public.pharmacy_operator_verification_requests r WHERE r.shop_id=m.shop_id AND r.operator_user_id=m.user_id
          AND r.status='VERIFIED' AND r.verified_by IS NOT NULL AND r.verified_by<>r.operator_user_id AND r.verified_by<>r.requested_by
          AND NOT EXISTS(SELECT 1 FROM public.pharmacy_operator_verification_requests later
            WHERE later.shop_id=r.shop_id AND later.operator_user_id=r.operator_user_id AND (later.requested_at,later.id)>(r.requested_at,r.id)))
      FOR SHARE OF m,a)
    THEN RAISE EXCEPTION 'PHARMACY_VERIFIED_OPERATOR_REQUIRED' USING ERRCODE='42501'; END IF;
  END IF;
  v_take_hold=LEAST(v_batch.quarantined_pieces,v_pieces);
  v_take_sale=v_pieces-v_take_hold;
  UPDATE pharmacy_batches
    SET saleable_pieces=saleable_pieces-v_take_sale,
      quarantined_pieces=quarantined_pieces-v_take_hold
    WHERE shop_id=NEW.shop_id AND id=v_batch.id;
  INSERT INTO pharmacy_supplier_lot_return_evidence(
      shop_id,supplier_return_id,product_id,batch_id,purchase_receipt_line_id,
      stock_movement_id,returned_pieces,from_saleable,from_quarantine,credit_minor)
    VALUES(NEW.shop_id,v_return.id,NEW.product_id,v_batch.id,
      v_return.purchase_receipt_line_id,NEW.id,v_pieces,v_take_sale,
      v_take_hold,v_return.credit_minor);
  RETURN NEW;
END $func$;
-- Deferred inverse proof also protects missing local return event even if other
-- stock balances are manipulated in the same transaction.
CREATE FUNCTION public.pharmacy_g16_verify_supplier_return() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls c WHERE c.shop_id=NEW.shop_id AND c.product_id=NEW.product_id)
 OR NOT EXISTS(SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE') THEN RETURN NEW; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.stock_movements m JOIN public.location_stock_events e
   ON e.shop_id=m.shop_id AND e.product_id=m.product_id AND e.location_id=m.location_id
   AND e.source_kind='RETURN' AND e.source_id=m.purchase_supplier_return_id
   AND e.delta_physical_base=m.delta_pieces AND e.delta_reserved_base=0 AND e.actor_user_id=m.actor_user_id
   JOIN public.pharmacy_supplier_lot_return_evidence r ON r.shop_id=m.shop_id AND r.stock_movement_id=m.id AND r.supplier_return_id=NEW.id
   WHERE m.shop_id=NEW.shop_id AND m.purchase_supplier_return_id=NEW.id AND m.kind='SUPPLIER_RETURN'
   AND m.delta_pieces=-NEW.returned_base_units AND m.actor_user_id=NEW.recorded_by AND r.returned_pieces=NEW.returned_base_units)
 THEN RAISE EXCEPTION 'PHARMACY_G16_SUPPLIER_RETURN_POST_MISSING' USING ERRCODE='23514'; END IF;
 PERFORM public.pharmacy_g16_assert_partition(NEW.shop_id,NEW.product_id);
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION public.pharmacy_g16_verify_supplier_return() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER pharmacy_g16_verify_supplier_return AFTER INSERT ON public.purchase_supplier_returns
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.pharmacy_g16_verify_supplier_return();

-- A00 admission: adjust only the existing owner's pharmacy exclusion. Preserve
-- all other serial/pack/GRN/AP logic from whichever admitted owner is present.
-- Require a unique exact gate and fail closed rather than overwrite an unknown function.
DO $patch$
DECLARE f text; needle text:='OR EXISTS(SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=p_shop AND product_id=v_product.id)';
BEGIN
 SELECT pg_get_functiondef('public.g16_post_canonical_supplier_return(uuid,uuid,uuid,text,text,bigint)'::regprocedure) INTO f;
 IF (length(f)-length(replace(f,needle,'')))/length(needle)<>1 THEN RAISE EXCEPTION 'PHARMACY_G16_SUPPLIER_RETURN_OWNER_RECONCILIATION_REQUIRED'; END IF;
 EXECUTE replace(f,needle,'OR (EXISTS(SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=p_shop AND product_id=v_product.id) AND NOT EXISTS(SELECT 1 FROM public.pharmacy_original_grn_locations g WHERE g.shop_id=p_shop AND g.product_id=v_product.id AND g.purchase_receipt_line_id=v_return.purchase_receipt_line_id AND g.location_id=v_source.location_id))');
END $patch$;
GRANT SELECT ON public.pharmacy_original_grn_locations,public.pharmacy_batches,public.pharmacy_batch_events,public.location_stock_events TO ozzyl_g16_bill_poster;
