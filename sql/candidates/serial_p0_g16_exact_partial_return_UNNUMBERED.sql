-- Additive exact loose serialized partial-return support after canonical 36-candidate stack.
-- Existing original partial-return function owns all money, reservation and stock posting.
-- Nonstock receipt records physical identity, but does not create saleable stock or COGS recovery.
ALTER TABLE public.invoice_order_partial_return_lines
 ADD COLUMN serial_return_keys text[] NOT NULL DEFAULT '{}',
 ADD COLUMN serial_release_keys text[] NOT NULL DEFAULT '{}',
 ADD CONSTRAINT partial_serial_identity_bounds CHECK(
 cardinality(serial_return_keys)<=500 AND cardinality(serial_release_keys)<=500
 AND (cardinality(serial_return_keys)=0 OR cardinality(serial_return_keys)=received_quantity)
 AND (cardinality(serial_release_keys)=0 OR cardinality(serial_release_keys)=released_pieces));
ALTER TABLE public.electronics_serial_events ADD COLUMN partial_return_id uuid,
 ADD CONSTRAINT partial_serial_event_line_fk FOREIGN KEY(shop_id,partial_return_id,invoice_line_id)
 REFERENCES public.invoice_order_partial_return_lines(shop_id,partial_return_id,invoice_line_id),
 ADD CONSTRAINT partial_serial_event_type CHECK(partial_return_id IS NULL OR
 (invoice_line_id IS NOT NULL AND event_type IN('RETURNED','RESTOCKED','RELEASED') AND order_return_id IS NULL
  AND supplier_return_id IS NULL AND transfer_event_id IS NULL));
CREATE UNIQUE INDEX partial_serial_event_once ON public.electronics_serial_events(shop_id,partial_return_id,unit_id,event_type)
 WHERE partial_return_id IS NOT NULL;
GRANT SELECT ON public.invoice_order_partial_returns,public.invoice_order_partial_return_lines TO ozzyl_g16_bill_poster;
CREATE FUNCTION public.g16_serial_partial_return_history_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $g$
BEGIN
 IF NEW.partial_return_id IS NOT NULL AND (
  session_user<>'ozzyl_app' OR current_user<>'ozzyl_g16_bill_poster' OR NOT EXISTS(
  SELECT 1 FROM public.invoice_order_partial_return_lines l JOIN public.invoice_order_partial_returns r
   ON r.shop_id=l.shop_id AND r.id=l.partial_return_id AND r.invoice_id=l.invoice_id
   JOIN public.electronics_serial_units u ON u.shop_id=l.shop_id AND u.id=NEW.unit_id
  WHERE l.shop_id=NEW.shop_id AND l.partial_return_id=NEW.partial_return_id AND l.invoice_line_id=NEW.invoice_line_id
   AND r.actor_user_id=NEW.actor_user_id AND l.xmin::text=pg_current_xact_id()::text AND r.xmin::text=pg_current_xact_id()::text
   AND ((NEW.event_type='RELEASED' AND u.state='AVAILABLE' AND u.serial_key=ANY(l.serial_release_keys))
     OR (NEW.event_type='RETURNED' AND u.state IN('RETURN_QUARANTINE','RETURN_NONSTOCK') AND u.serial_key=ANY(l.serial_return_keys))
     OR (NEW.event_type='RESTOCKED' AND l.restockable AND u.state='AVAILABLE' AND u.serial_key=ANY(l.serial_return_keys)))))
 THEN RAISE EXCEPTION 'G16_SERIAL_PARTIAL_HISTORY_DENIED' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $g$;
REVOKE ALL ON FUNCTION public.g16_serial_partial_return_history_guard() FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
CREATE TRIGGER g16_serial_partial_return_history_guard BEFORE INSERT ON public.electronics_serial_events
 FOR EACH ROW EXECUTE FUNCTION public.g16_serial_partial_return_history_guard();
CREATE FUNCTION public.g16_serial_partial_line_complete() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $g$
DECLARE ret_count int; rel_count int; restock_count int;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.g16_shop_authority WHERE shop_id=NEW.shop_id AND mode='ACTIVE') THEN RETURN NULL; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.invoice_lines l JOIN public.electronics_product_profiles p
  ON p.shop_id=l.shop_id AND p.product_id=l.product_id AND p.serial_tracking_enabled
  WHERE l.shop_id=NEW.shop_id AND l.id=NEW.invoice_line_id) THEN RETURN NULL; END IF;
 SELECT count(*) FILTER(WHERE event_type='RETURNED'),count(*) FILTER(WHERE event_type='RELEASED'),count(*) FILTER(WHERE event_type='RESTOCKED')
 INTO ret_count,rel_count,restock_count FROM public.electronics_serial_events
 WHERE shop_id=NEW.shop_id AND partial_return_id=NEW.partial_return_id AND invoice_line_id=NEW.invoice_line_id AND xmin::text=pg_current_xact_id()::text;
 IF ret_count<>NEW.received_quantity OR rel_count<>NEW.released_pieces OR restock_count<>NEW.restocked_pieces
 OR ret_count<>cardinality(NEW.serial_return_keys) OR rel_count<>cardinality(NEW.serial_release_keys)
 THEN RAISE EXCEPTION 'G16_SERIAL_PARTIAL_EXACT_EVENTS_REQUIRED' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $g$;
ALTER FUNCTION public.g16_serial_partial_line_complete() OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.g16_serial_partial_line_complete() FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
CREATE CONSTRAINT TRIGGER g16_serial_partial_line_complete AFTER INSERT ON public.invoice_order_partial_return_lines
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.g16_serial_partial_line_complete();

CREATE OR REPLACE FUNCTION public.g16_serial_location_event_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $guard$
BEGIN
 IF NEW.source_kind='QUARANTINE_RELEASE' THEN
   IF current_user<>'ozzyl_g16_bill_poster' OR session_user<>'ozzyl_app'
    OR NEW.delta_reserved_base<>0 OR abs(NEW.delta_physical_base)<>1
    OR NOT EXISTS(SELECT 1 FROM public.electronics_serial_events e JOIN public.electronics_serial_units u
      ON u.shop_id=e.shop_id AND u.id=e.unit_id
      WHERE e.shop_id=NEW.shop_id AND e.id=NEW.source_id AND e.event_type='QUARANTINE_RELEASED'
      AND e.actor_user_id=NEW.actor_user_id AND e.xmin::text=pg_current_xact_id()::text AND u.product_id=NEW.product_id
      AND ((NEW.delta_physical_base=-1 AND NEW.location_id=e.inspection_source_id)
       OR (NEW.delta_physical_base=1 AND NEW.location_id=e.inspection_destination_id)))
   THEN RAISE EXCEPTION 'G16_SERIAL_INSPECTION_LOCATION_EVENT_DENIED' USING ERRCODE='42501'; END IF;
   RETURN NEW;
 END IF;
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
  IF NEW.source_kind='RETURN' AND NEW.delta_physical_base<0 THEN
   IF session_user<>'ozzyl_app' OR current_user<>'ozzyl_g16_bill_poster' OR NEW.delta_reserved_base<>0
    OR NOT EXISTS(SELECT 1 FROM public.purchase_supplier_returns r JOIN public.stock_movements s
     ON s.shop_id=r.shop_id AND s.purchase_supplier_return_id=r.id AND s.product_id=r.product_id AND s.kind='SUPPLIER_RETURN'
     WHERE r.shop_id=NEW.shop_id AND r.id=NEW.source_id AND r.product_id=NEW.product_id
      AND r.recorded_by=NEW.actor_user_id AND s.actor_user_id=NEW.actor_user_id AND s.location_id=NEW.location_id
      AND s.delta_pieces=NEW.delta_physical_base AND r.returned_base_units=-NEW.delta_physical_base
      AND cardinality(r.serial_keys)=r.returned_base_units
      AND r.xmin::text=pg_current_xact_id()::text AND s.xmin::text=pg_current_xact_id()::text)
   THEN RAISE EXCEPTION 'G16_SERIAL_SUPPLIER_RETURN_ORIGINAL_EVENT_REQUIRED' USING ERRCODE='23514'; END IF;
   RETURN NEW;
  END IF;
  IF NEW.source_kind='RETURN' AND NEW.delta_physical_base>0 AND EXISTS(SELECT 1 FROM public.stock_movements sm JOIN public.electronics_serial_pack_return_inspections pi ON pi.shop_id=sm.shop_id AND pi.return_id=sm.order_return_id AND pi.invoice_line_id=sm.invoice_line_id WHERE sm.shop_id=NEW.shop_id AND sm.id=NEW.source_id AND sm.kind='RETURN') THEN
    IF session_user<>'ozzyl_app' OR current_user<>'ozzyl_g16_bill_poster'
      OR NEW.delta_physical_base<=0 OR NEW.delta_reserved_base<>0
      OR NOT EXISTS(SELECT 1 FROM public.stock_movements s
        JOIN public.electronics_serial_pack_return_inspections r ON r.shop_id=s.shop_id AND r.return_id=s.order_return_id AND r.invoice_line_id=s.invoice_line_id
        WHERE s.shop_id=NEW.shop_id AND s.id=NEW.source_id AND s.product_id=NEW.product_id AND s.location_id=NEW.location_id
          AND s.kind='RETURN' AND s.delta_pieces=NEW.delta_physical_base AND s.actor_user_id=NEW.actor_user_id
          AND r.actor_user_id=NEW.actor_user_id AND r.xmin::text=pg_current_xact_id()::text AND s.xmin::text=pg_current_xact_id()::text)
    THEN RAISE EXCEPTION 'SERIAL_PACK_RETURN_ORIGINAL_MOVEMENT_REQUIRED' USING ERRCODE='23514'; END IF;
    RETURN NEW;
  END IF;
  IF NEW.source_kind='RETURN' AND EXISTS(SELECT 1 FROM public.stock_movements s WHERE s.shop_id=NEW.shop_id AND s.id=NEW.source_id AND s.order_partial_return_id IS NOT NULL) THEN
   IF session_user<>'ozzyl_app' OR current_user<>'ozzyl_g16_bill_poster' OR NEW.delta_physical_base<=0 OR NEW.delta_reserved_base<>0
    OR NOT EXISTS(SELECT 1 FROM public.stock_movements s JOIN public.invoice_order_partial_return_lines l
      ON l.shop_id=s.shop_id AND l.partial_return_id=s.order_partial_return_id AND l.invoice_line_id=s.invoice_line_id
      JOIN public.invoice_order_partial_returns r ON r.shop_id=l.shop_id AND r.id=l.partial_return_id AND r.invoice_id=l.invoice_id
      WHERE s.shop_id=NEW.shop_id AND s.id=NEW.source_id AND s.product_id=NEW.product_id AND s.location_id=NEW.location_id AND s.kind='RETURN'
      AND s.delta_pieces=NEW.delta_physical_base AND l.restocked_pieces=s.delta_pieces AND cardinality(l.serial_return_keys)=s.delta_pieces
      AND r.actor_user_id=NEW.actor_user_id AND s.actor_user_id=NEW.actor_user_id
      AND s.xmin::text=pg_current_xact_id()::text AND l.xmin::text=pg_current_xact_id()::text AND r.xmin::text=pg_current_xact_id()::text)
   THEN RAISE EXCEPTION 'G16_SERIAL_PARTIAL_ORIGINAL_MOVEMENT_REQUIRED' USING ERRCODE='23514'; END IF;
   RETURN NEW;
  END IF;
  IF NEW.source_kind='RETURN' THEN
    IF session_user<>'ozzyl_app' OR current_user<>'ozzyl_g16_bill_poster'
       OR NEW.delta_physical_base<=0 OR NEW.delta_reserved_base<>0
       OR NOT EXISTS(SELECT 1 FROM public.stock_movements s
           JOIN public.invoice_order_returns r ON r.shop_id=s.shop_id AND r.id=s.order_return_id
           JOIN public.invoice_order_return_lines l ON l.shop_id=r.shop_id AND l.return_id=r.id AND l.invoice_line_id=s.invoice_line_id
           WHERE s.shop_id=NEW.shop_id AND s.product_id=NEW.product_id AND s.location_id=NEW.location_id
            AND s.id=NEW.source_id AND s.kind='RETURN' AND r.scope='FULL_RETURN'
            AND r.actor_user_id=NEW.actor_user_id AND s.actor_user_id=NEW.actor_user_id
            AND s.delta_pieces=NEW.delta_physical_base AND l.physical_restocked_pieces=s.delta_pieces
            AND r.xmin::text=pg_current_xact_id()::text AND l.xmin::text=pg_current_xact_id()::text
            AND s.xmin::text=pg_current_xact_id()::text)
    THEN RAISE EXCEPTION 'G16_SERIAL_RETURN_ORIGINAL_EVENT_REQUIRED' USING ERRCODE='23514'; END IF;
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
        AND m.unit_id=NEW.id AND m.receipt_line_id=NEW.receipt_line_id
        AND l.unit_code='PCS' AND l.bundle_base_factor IS NULL AND l.scale_base_units IS NULL
        AND ((m.box_id IS NULL AND (l.selling_unit_id IS NULL OR (l.selling_factor=1
             AND upper(l.selling_unit_code) IN ('PCS','PIECE')))) OR (NEW.custody_phase='ORIGIN' AND EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups g WHERE g.shop_id=m.shop_id AND g.invoice_line_id=l.id AND g.product_id=m.product_id AND g.location_id=m.location_id AND m.unit_id=ANY(g.unit_ids) AND m.box_id=ANY(g.box_ids))))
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
        AND m.receipt_line_id=NEW.receipt_line_id
        AND i.tracked_order AND l.requires_delivery AND l.unit_code='PCS'
        AND l.bundle_base_factor IS NULL AND l.scale_base_units IS NULL
        AND ((m.box_id IS NULL AND (l.selling_unit_id IS NULL OR (l.selling_factor=1
             AND upper(l.selling_unit_code) IN ('PCS','PIECE')))) OR (NEW.custody_phase='ORIGIN' AND EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups g WHERE g.shop_id=m.shop_id AND g.invoice_line_id=l.id AND g.product_id=m.product_id AND g.location_id=m.location_id AND m.unit_id=ANY(g.unit_ids) AND m.box_id=ANY(g.box_ids))))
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
        AND m.receipt_line_id=NEW.receipt_line_id AND (m.box_id IS NULL OR (NEW.custody_phase='ORIGIN' AND EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups g WHERE g.shop_id=m.shop_id AND g.invoice_line_id=l.id AND g.product_id=m.product_id AND g.location_id=m.location_id AND m.unit_id=ANY(g.unit_ids) AND m.box_id=ANY(g.box_ids))))
        AND hh.actor_user_id=e.actor_user_id AND s.actor_user_id=e.actor_user_id
        AND s.delta_pieces=e.delta_physical_base
        AND h.xmin::text=v_xid AND e.xmin::text=v_xid AND s.xmin::text=v_xid
    ) THEN RAISE EXCEPTION 'G16_SERIAL_LOOSE_HANDOVER_SOURCE_MISMATCH' USING ERRCODE='23514'; END IF;
  ELSIF current_user='ozzyl_g16_bill_poster' AND EXISTS(
    SELECT 1 FROM public.invoice_order_partial_return_lines t JOIN public.invoice_order_partial_returns r
      ON r.shop_id=t.shop_id AND r.id=t.partial_return_id AND r.invoice_id=t.invoice_id
      JOIN public.invoice_lines l ON l.shop_id=t.shop_id AND l.id=t.invoice_line_id
      JOIN public.electronics_serial_pack_memberships m ON m.shop_id=l.shop_id AND m.product_id=l.product_id AND m.unit_id=NEW.id AND m.receipt_line_id=NEW.receipt_line_id
    WHERE t.shop_id=NEW.shop_id AND t.invoice_line_id=OLD.invoice_line_id AND l.product_id=NEW.product_id
      AND t.xmin::text=v_xid AND r.xmin::text=v_xid AND m.box_id IS NULL
      AND l.source_location_id=COALESCE(NEW.custody_location_id,m.location_id)
      AND ((OLD.state='ALLOCATED' AND NEW.state='AVAILABLE' AND NEW.invoice_line_id IS NULL AND NEW.handover_line_id IS NULL
        AND upper(btrim(NEW.serial_number))=ANY(t.serial_release_keys) AND EXISTS(
         SELECT 1 FROM public.location_stock_events e WHERE e.shop_id=t.shop_id AND e.source_kind='RELEASE'
          AND e.source_id=md5(t.partial_return_id::text||':'||t.invoice_line_id::text)::uuid AND e.location_id=l.source_location_id
          AND e.product_id=l.product_id AND e.actor_user_id=r.actor_user_id AND e.delta_reserved_base=-t.released_pieces AND e.xmin::text=v_xid))
       OR (((OLD.state='DELIVERED' AND NEW.state=CASE WHEN t.restockable THEN 'RETURN_QUARANTINE' ELSE 'RETURN_NONSTOCK' END
          AND (NEW.invoice_line_id,NEW.handover_line_id) IS NOT DISTINCT FROM (OLD.invoice_line_id,OLD.handover_line_id))
        OR (OLD.state='RETURN_QUARANTINE' AND NEW.state='AVAILABLE' AND t.restockable AND NEW.invoice_line_id IS NULL AND NEW.handover_line_id IS NULL))
         AND upper(btrim(NEW.serial_number))=ANY(t.serial_return_keys)
         AND ((NOT t.restockable AND t.restocked_pieces=0) OR EXISTS(
          SELECT 1 FROM public.stock_movements s JOIN public.location_stock_events e ON e.shop_id=s.shop_id AND e.source_kind='RETURN' AND e.source_id=s.id
           WHERE s.shop_id=t.shop_id AND s.order_partial_return_id=t.partial_return_id AND s.invoice_line_id=t.invoice_line_id
            AND s.kind='RETURN' AND s.product_id=l.product_id AND s.location_id=l.source_location_id
            AND s.delta_pieces=t.restocked_pieces AND e.delta_physical_base=s.delta_pieces AND e.actor_user_id=r.actor_user_id
            AND s.xmin::text=v_xid AND e.xmin::text=v_xid))))
  ) THEN RETURN NEW;
  ELSIF OLD.state='ALLOCATED' AND NEW.state='AVAILABLE'
    AND NEW.invoice_line_id IS NULL AND NEW.handover_line_id IS NULL THEN
    IF NOT EXISTS(
      SELECT 1 FROM public.electronics_serial_pack_memberships m
      JOIN public.invoice_lines l ON l.shop_id=m.shop_id AND l.id=OLD.invoice_line_id
        AND l.product_id=m.product_id AND l.source_location_id=COALESCE(NEW.custody_location_id,m.location_id)
      JOIN public.location_stock_events e ON e.shop_id=l.shop_id AND e.product_id=l.product_id
        AND e.location_id=l.source_location_id AND e.source_id=l.id AND e.source_kind='RELEASE'
      WHERE m.shop_id=NEW.shop_id AND m.product_id=NEW.product_id AND m.unit_id=NEW.id
        AND m.receipt_line_id=NEW.receipt_line_id AND (m.box_id IS NULL OR (NEW.custody_phase='ORIGIN' AND EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups g WHERE g.shop_id=m.shop_id AND g.invoice_line_id=l.id AND g.product_id=m.product_id AND g.location_id=m.location_id AND m.unit_id=ANY(g.unit_ids) AND m.box_id=ANY(g.box_ids))))
        AND l.xmin::text=v_xid AND e.xmin::text=v_xid
    ) THEN RAISE EXCEPTION 'G16_SERIAL_LOOSE_RELEASE_SOURCE_MISMATCH' USING ERRCODE='23514'; END IF;
  ELSIF ((OLD.state='DELIVERED' AND NEW.state='RETURN_QUARANTINE'
         AND (NEW.invoice_line_id,NEW.handover_line_id) IS NOT DISTINCT FROM (OLD.invoice_line_id,OLD.handover_line_id))
       OR (OLD.state='RETURN_QUARANTINE' AND NEW.state='AVAILABLE' AND NEW.invoice_line_id IS NULL AND NEW.handover_line_id IS NULL)) AND EXISTS(SELECT 1 FROM public.electronics_serial_pack_memberships m WHERE m.shop_id=NEW.shop_id AND m.unit_id=NEW.id AND m.product_id=NEW.product_id AND m.box_id IS NOT NULL) THEN
    IF NOT EXISTS(SELECT 1 FROM public.electronics_serial_pack_return_inspections r
      JOIN public.electronics_serial_pack_invoice_groups g ON g.shop_id=r.shop_id AND g.invoice_line_id=r.invoice_line_id AND g.container_id=r.container_id
      JOIN public.stock_movements s ON s.shop_id=r.shop_id AND s.order_return_id=r.return_id AND s.invoice_line_id=r.invoice_line_id AND s.kind='RETURN'
      JOIN public.location_stock_events e ON e.shop_id=s.shop_id AND e.source_kind='RETURN' AND e.source_id=s.id AND e.product_id=g.product_id AND e.location_id=g.location_id
      WHERE r.shop_id=NEW.shop_id AND r.invoice_line_id=OLD.invoice_line_id AND NEW.id=ANY(g.unit_ids)
        AND g.product_id=NEW.product_id AND r.actor_user_id=e.actor_user_id AND s.actor_user_id=r.actor_user_id
        AND r.xmin::text=pg_current_xact_id()::text AND s.xmin::text=pg_current_xact_id()::text AND e.xmin::text=pg_current_xact_id()::text) THEN RAISE EXCEPTION 'SERIAL_PACK_RETURN_ORIGINAL_SOURCE_REQUIRED' USING ERRCODE='23514'; END IF;
  ELSIF current_user='ozzyl_g16_bill_poster' AND OLD.state='AVAILABLE' AND NEW.state='SUPPLIER_RETURNED'
    AND NEW.invoice_line_id IS NULL AND NEW.handover_line_id IS NULL THEN
   IF NOT EXISTS(SELECT 1 FROM public.purchase_supplier_returns r
    JOIN public.stock_movements s ON s.shop_id=r.shop_id AND s.purchase_supplier_return_id=r.id AND s.product_id=r.product_id AND s.kind='SUPPLIER_RETURN'
    JOIN public.location_stock_events e ON e.shop_id=s.shop_id AND e.product_id=s.product_id AND e.location_id=s.location_id AND e.source_kind='RETURN' AND e.source_id=r.id
    JOIN public.electronics_serial_pack_memberships m ON m.shop_id=r.shop_id AND m.product_id=r.product_id AND m.receipt_line_id=r.purchase_receipt_line_id
    WHERE r.shop_id=NEW.shop_id AND r.product_id=NEW.product_id AND r.purchase_receipt_line_id=NEW.receipt_line_id
     AND m.unit_id=NEW.id AND m.box_id IS NULL AND m.location_id=s.location_id
     AND COALESCE(NEW.custody_location_id,m.location_id)=s.location_id AND upper(btrim(NEW.serial_number))=ANY(r.serial_keys)
     AND r.recorded_by=e.actor_user_id AND s.actor_user_id=e.actor_user_id AND s.delta_pieces=e.delta_physical_base
     AND r.xmin::text=v_xid AND s.xmin::text=v_xid AND e.xmin::text=v_xid)
    THEN RAISE EXCEPTION 'G16_SERIAL_SUPPLIER_RETURN_ORIGINAL_SOURCE_REQUIRED' USING ERRCODE='23514'; END IF;
  ELSIF current_user='ozzyl_g16_bill_poster' AND
    ((OLD.state='DELIVERED' AND NEW.state='RETURN_QUARANTINE' AND NEW.invoice_line_id=OLD.invoice_line_id
        AND NEW.handover_line_id IS NOT DISTINCT FROM OLD.handover_line_id)
      OR (OLD.state='RETURN_QUARANTINE' AND NEW.state='AVAILABLE' AND NEW.invoice_line_id IS NULL AND NEW.handover_line_id IS NULL))
  THEN
   IF NOT EXISTS(SELECT 1 FROM public.electronics_serial_pack_memberships m
       JOIN public.invoice_lines l ON l.shop_id=m.shop_id AND l.product_id=m.product_id AND l.id=OLD.invoice_line_id
       JOIN public.invoice_order_return_lines t ON t.shop_id=l.shop_id AND t.invoice_line_id=l.id AND t.invoice_id=l.invoice_id
       JOIN public.invoice_order_returns r ON r.shop_id=t.shop_id AND r.id=t.return_id AND r.invoice_id=t.invoice_id
       JOIN public.stock_movements s ON s.shop_id=l.shop_id AND s.invoice_line_id=l.id AND s.order_return_id=r.id
         AND s.product_id=l.product_id AND s.location_id=l.source_location_id AND s.kind='RETURN'
       JOIN public.location_stock_events e ON e.shop_id=s.shop_id AND e.product_id=s.product_id AND e.location_id=s.location_id
         AND e.source_id=s.id AND e.source_kind='RETURN'
       WHERE m.shop_id=NEW.shop_id AND m.unit_id=NEW.id AND m.product_id=NEW.product_id AND m.receipt_line_id=NEW.receipt_line_id
         AND m.box_id IS NULL AND l.source_location_id=COALESCE(NEW.custody_location_id,m.location_id)
         AND r.scope='FULL_RETURN' AND t.physical_restocked_pieces=s.delta_pieces AND s.delta_pieces=e.delta_physical_base
         AND e.actor_user_id=r.actor_user_id AND s.actor_user_id=r.actor_user_id
         AND r.xmin::text=v_xid AND t.xmin::text=v_xid AND s.xmin::text=v_xid AND e.xmin::text=v_xid)
   THEN RAISE EXCEPTION 'G16_SERIAL_FULL_RETURN_ORIGINAL_RECEIPT_REQUIRED' USING ERRCODE='23514'; END IF;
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
  IF NEW.source_kind='QUARANTINE_RELEASE' THEN
    IF NOT EXISTS(SELECT 1 FROM public.electronics_serial_events e JOIN public.electronics_serial_units u
      ON u.shop_id=e.shop_id AND u.id=e.unit_id
      JOIN public.location_stock_events f ON f.shop_id=e.shop_id AND f.source_id=e.id
        AND f.source_kind='QUARANTINE_RELEASE' AND f.location_id=e.inspection_source_id AND f.delta_physical_base=-1
      JOIN public.location_stock_events t ON t.shop_id=e.shop_id AND t.source_id=e.id
        AND t.source_kind='QUARANTINE_RELEASE' AND t.location_id=e.inspection_destination_id AND t.delta_physical_base=1
      WHERE e.shop_id=NEW.shop_id AND e.id=NEW.source_id AND e.event_type='QUARANTINE_RELEASED'
       AND e.xmin::text=v_xid AND f.xmin::text=v_xid AND t.xmin::text=v_xid
       AND e.actor_user_id=f.actor_user_id AND e.actor_user_id=t.actor_user_id
       AND f.product_id=u.product_id AND t.product_id=u.product_id
       AND u.custody_inspection_id=e.id AND u.custody_location_id=e.inspection_destination_id
       AND u.state='AVAILABLE')
    THEN RAISE EXCEPTION 'G16_SERIAL_INSPECTION_CONSERVATION_MISMATCH' USING ERRCODE='23514'; END IF;
    PERFORM public.g16_serial_assert_custody_conservation(NEW.shop_id,NEW.product_id);
    RETURN NULL;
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
      AND COALESCE(u.custody_location_id,m.location_id)=NEW.location_id AND u.custody_phase IN('ORIGIN','AT_LOCATION') AND (m.box_id IS NULL OR EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups g WHERE g.shop_id=m.shop_id AND g.invoice_line_id=NEW.source_id AND g.product_id=m.product_id AND g.location_id=m.location_id AND m.unit_id=ANY(g.unit_ids) AND m.box_id=ANY(g.box_ids)));
  ELSIF NEW.source_kind='RETURN' AND NEW.delta_physical_base<0 THEN
    v_expected:=-NEW.delta_physical_base;
    SELECT count(DISTINCT ev.unit_id) INTO v_count FROM public.purchase_supplier_returns r
      JOIN public.stock_movements s ON s.shop_id=r.shop_id AND s.purchase_supplier_return_id=r.id AND s.product_id=r.product_id AND s.kind='SUPPLIER_RETURN'
      JOIN public.electronics_serial_events ev ON ev.shop_id=r.shop_id AND ev.supplier_return_id=r.id AND ev.event_type='SUPPLIER_RETURNED'
      JOIN public.electronics_serial_units u ON u.shop_id=ev.shop_id AND u.id=ev.unit_id AND u.product_id=r.product_id AND u.receipt_line_id=r.purchase_receipt_line_id
      JOIN public.electronics_serial_pack_memberships m ON m.shop_id=u.shop_id AND m.unit_id=u.id AND m.product_id=u.product_id AND m.receipt_line_id=u.receipt_line_id
      WHERE r.shop_id=NEW.shop_id AND r.id=NEW.source_id AND r.product_id=NEW.product_id AND s.location_id=NEW.location_id
       AND r.returned_base_units=v_expected AND cardinality(r.serial_keys)=v_expected AND s.delta_pieces=-v_expected
       AND r.recorded_by=NEW.actor_user_id AND ev.actor_user_id=NEW.actor_user_id
       AND r.xmin::text=v_xid AND s.xmin::text=v_xid AND ev.xmin::text=v_xid
       AND u.state='SUPPLIER_RETURNED' AND u.serial_key=ANY(r.serial_keys)
       AND m.box_id IS NULL AND m.location_id=NEW.location_id
       AND u.custody_phase IN('ORIGIN','AT_LOCATION') AND COALESCE(u.custody_location_id,m.location_id)=NEW.location_id;
  ELSIF NEW.source_kind='RETURN' AND NEW.delta_physical_base>0 AND EXISTS(SELECT 1 FROM public.stock_movements sm JOIN public.electronics_serial_pack_return_inspections pi ON pi.shop_id=sm.shop_id AND pi.return_id=sm.order_return_id AND pi.invoice_line_id=sm.invoice_line_id WHERE sm.shop_id=NEW.shop_id AND sm.id=NEW.source_id AND sm.kind='RETURN') THEN
    v_expected:=NEW.delta_physical_base;
    SELECT count(DISTINCT u.id) INTO v_count FROM public.stock_movements s
      JOIN public.electronics_serial_pack_return_inspections r ON r.shop_id=s.shop_id AND r.return_id=s.order_return_id AND r.invoice_line_id=s.invoice_line_id
      JOIN public.electronics_serial_pack_invoice_groups g ON g.shop_id=r.shop_id AND g.invoice_line_id=r.invoice_line_id AND g.container_id=r.container_id
      JOIN public.electronics_serial_units u ON u.shop_id=g.shop_id AND u.id=ANY(g.unit_ids) AND u.product_id=g.product_id
      WHERE s.shop_id=NEW.shop_id AND s.id=NEW.source_id AND s.kind='RETURN' AND g.product_id=NEW.product_id AND g.location_id=NEW.location_id
        AND s.actor_user_id=NEW.actor_user_id AND r.actor_user_id=NEW.actor_user_id AND r.xmin::text=v_xid AND s.xmin::text=v_xid
        AND u.state='AVAILABLE' AND u.invoice_line_id IS NULL AND u.handover_line_id IS NULL
        AND EXISTS(SELECT 1 FROM public.electronics_serial_events ev WHERE ev.shop_id=u.shop_id AND ev.unit_id=u.id AND ev.actor_user_id=NEW.actor_user_id AND ev.invoice_line_id=g.invoice_line_id AND ev.event_type='RETURNED' AND ev.xmin::text=v_xid)
        AND EXISTS(SELECT 1 FROM public.electronics_serial_events ev WHERE ev.shop_id=u.shop_id AND ev.unit_id=u.id AND ev.actor_user_id=NEW.actor_user_id AND ev.invoice_line_id=g.invoice_line_id AND ev.event_type='RESTOCKED' AND ev.xmin::text=v_xid);
  ELSIF NEW.source_kind='RETURN' AND EXISTS(SELECT 1 FROM public.stock_movements s WHERE s.shop_id=NEW.shop_id AND s.id=NEW.source_id AND s.order_partial_return_id IS NOT NULL) THEN
    v_expected:=NEW.delta_physical_base;
    SELECT count(DISTINCT ev.unit_id) INTO v_count FROM public.stock_movements s JOIN public.electronics_serial_events ev
      ON ev.shop_id=s.shop_id AND ev.partial_return_id=s.order_partial_return_id AND ev.invoice_line_id=s.invoice_line_id AND ev.event_type='RESTOCKED'
      JOIN public.electronics_serial_units u ON u.shop_id=ev.shop_id AND u.id=ev.unit_id AND u.product_id=s.product_id
      JOIN public.electronics_serial_pack_memberships m ON m.shop_id=u.shop_id AND m.unit_id=u.id AND m.product_id=u.product_id AND m.receipt_line_id=u.receipt_line_id
      WHERE s.shop_id=NEW.shop_id AND s.id=NEW.source_id AND s.product_id=NEW.product_id AND s.location_id=NEW.location_id
       AND s.delta_pieces=v_expected AND s.xmin::text=v_xid AND ev.xmin::text=v_xid AND ev.actor_user_id=NEW.actor_user_id
       AND u.state='AVAILABLE' AND u.invoice_line_id IS NULL AND m.box_id IS NULL
       AND u.custody_phase IN('ORIGIN','AT_LOCATION') AND COALESCE(u.custody_location_id,m.location_id)=NEW.location_id;
  ELSIF NEW.source_kind='RELEASE' AND EXISTS(SELECT 1 FROM public.invoice_order_partial_return_lines l WHERE l.shop_id=NEW.shop_id
      AND md5(l.partial_return_id::text||':'||l.invoice_line_id::text)::uuid=NEW.source_id AND l.xmin::text=v_xid) THEN
    v_expected:=-NEW.delta_reserved_base;
    SELECT count(DISTINCT ev.unit_id) INTO v_count FROM public.invoice_order_partial_return_lines l
      JOIN public.electronics_serial_events ev ON ev.shop_id=l.shop_id AND ev.partial_return_id=l.partial_return_id AND ev.invoice_line_id=l.invoice_line_id AND ev.event_type='RELEASED'
      JOIN public.electronics_serial_units u ON u.shop_id=ev.shop_id AND u.id=ev.unit_id
      JOIN public.electronics_serial_pack_memberships m ON m.shop_id=u.shop_id AND m.unit_id=u.id AND m.receipt_line_id=u.receipt_line_id AND m.product_id=u.product_id
      WHERE l.shop_id=NEW.shop_id AND md5(l.partial_return_id::text||':'||l.invoice_line_id::text)::uuid=NEW.source_id
       AND l.xmin::text=v_xid AND ev.xmin::text=v_xid AND ev.actor_user_id=NEW.actor_user_id AND l.released_pieces=v_expected
       AND u.product_id=NEW.product_id AND u.state='AVAILABLE' AND u.invoice_line_id IS NULL AND m.box_id IS NULL
       AND u.custody_phase IN('ORIGIN','AT_LOCATION') AND COALESCE(u.custody_location_id,m.location_id)=NEW.location_id;
  ELSIF NEW.source_kind='RETURN' THEN
    v_expected:=NEW.delta_physical_base;
    SELECT count(DISTINCT ev.unit_id) INTO v_count
     FROM public.stock_movements s
     JOIN public.invoice_order_returns r ON r.shop_id=s.shop_id AND r.id=s.order_return_id
     JOIN public.electronics_serial_events ev ON ev.shop_id=s.shop_id AND ev.order_return_id=r.id
       AND ev.invoice_line_id=s.invoice_line_id AND ev.event_type='RESTOCKED'
     JOIN public.electronics_serial_units u ON u.shop_id=ev.shop_id AND u.id=ev.unit_id AND u.product_id=s.product_id
     JOIN public.electronics_serial_pack_memberships m ON m.shop_id=u.shop_id AND m.unit_id=u.id AND m.product_id=u.product_id AND m.receipt_line_id=u.receipt_line_id
     WHERE s.shop_id=NEW.shop_id AND s.id=NEW.source_id AND s.product_id=NEW.product_id AND s.location_id=NEW.location_id
      AND s.kind='RETURN' AND s.delta_pieces=v_expected AND r.scope='FULL_RETURN'
      AND ev.actor_user_id=NEW.actor_user_id AND ev.xmin::text=v_xid AND s.xmin::text=v_xid AND r.xmin::text=v_xid
      AND m.box_id IS NULL AND u.state='AVAILABLE' AND u.invoice_line_id IS NULL
      AND u.custody_phase IN('ORIGIN','AT_LOCATION') AND COALESCE(u.custody_location_id,m.location_id)=NEW.location_id
      AND EXISTS(SELECT 1 FROM public.electronics_serial_events prior WHERE prior.shop_id=ev.shop_id AND prior.unit_id=ev.unit_id
         AND prior.order_return_id=ev.order_return_id AND prior.invoice_line_id=ev.invoice_line_id
         AND prior.event_type='RETURNED' AND prior.actor_user_id=ev.actor_user_id AND prior.xmin::text=v_xid);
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
        AND COALESCE(u.custody_location_id,m.location_id)=NEW.location_id AND u.custody_phase IN('ORIGIN','AT_LOCATION') AND (m.box_id IS NULL OR EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups g WHERE g.shop_id=m.shop_id AND g.invoice_line_id=ev.invoice_line_id AND g.product_id=m.product_id AND g.location_id=m.location_id AND m.unit_id=ANY(g.unit_ids) AND m.box_id=ANY(g.box_ids)))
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
CREATE OR REPLACE FUNCTION public.g16_apply_original_partial_return(
 p_shop uuid,p_invoice uuid,p_return uuid,p_actor uuid,p_session text,p_epoch bigint,p_shift uuid,p_items jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE i record; r record; l record; p record; s record; c record; f record; x jsonb;
 old_credit numeric; old_refund numeric; gross numeric; allocated numeric:=0; line_net numeric; line_credit numeric;
 prior_qty numeric; prior_unhanded numeric; prior_received numeric; prior_credit numeric;
 qty numeric; unhanded numeric; received numeric; factor numeric; rel bigint; restore bigint;
 total_credit numeric:=0; remaining numeric:=0; physical bigint; reserved bigint; transit bigint; claimed bigint;
 release_id uuid; move_id uuid; effects jsonb:='[]'; branch uuid;
 tracked boolean; ret_keys text[]; rel_keys text[]; u record;
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_PRINCIPAL_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,'OWNER',true);
 PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' AND epoch=p_epoch FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_EPOCH_CHANGED' USING ERRCODE='42501'; END IF;
 SELECT * INTO i FROM public.invoices WHERE shop_id=p_shop AND id=p_invoice FOR UPDATE;
 IF NOT FOUND OR NOT i.tracked_order OR i.status<>'POSTED' OR i.issue_branch_id IS NULL OR i.total_minor<=0
 THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_INVOICE_INVALID' USING ERRCODE='23514'; END IF;
 SELECT *,xmin::text AS xid INTO r FROM public.invoice_order_partial_returns WHERE shop_id=p_shop AND invoice_id=p_invoice AND id=p_return;
 IF NOT FOUND OR r.xid<>pg_current_xact_id()::text OR r.actor_user_id<>p_actor OR
 EXISTS(SELECT 1 FROM public.invoice_order_partial_return_lines WHERE shop_id=p_shop AND partial_return_id=p_return)
 OR jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 50
 OR (SELECT count(DISTINCT e->>'invoiceLineId') FROM jsonb_array_elements(p_items) e)<>jsonb_array_length(p_items)
 THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_EVENT_INVALID' USING ERRCODE='23514'; END IF;
 SELECT COALESCE(sum(credit_minor),0),COALESCE(sum(refund_minor),0) INTO old_credit,old_refund
 FROM public.invoice_order_partial_returns WHERE shop_id=p_shop AND invoice_id=p_invoice AND id<>p_return;
 IF EXISTS(SELECT 1 FROM public.invoice_order_returns WHERE shop_id=p_shop AND invoice_id=p_invoice)
 OR EXISTS(SELECT 1 FROM public.refund_records WHERE shop_id=p_shop AND invoice_id=p_invoice AND partial_return_id IS NULL)
 OR EXISTS(SELECT 1 FROM public.invoice_payments WHERE shop_id=p_shop AND invoice_id=p_invoice AND collected_branch_id IS NULL)
 OR (SELECT COALESCE(sum(amount_minor),0) FROM public.invoice_payments WHERE shop_id=p_shop AND invoice_id=p_invoice)<>i.paid_minor
 OR (SELECT COALESCE(sum(amount_minor),0) FROM public.refund_records WHERE shop_id=p_shop AND invoice_id=p_invoice AND partial_return_id<>p_return)<>old_refund
 OR (SELECT COALESCE(sum(credit_minor),0) FROM public.invoice_order_partial_return_lines WHERE shop_id=p_shop AND invoice_id=p_invoice)<>old_credit
 OR i.total_minor-old_credit-r.credit_minor< i.paid_minor-old_refund-r.refund_minor
 OR i.paid_minor-old_refund-r.refund_minor<0 OR old_credit+r.credit_minor>i.total_minor
 THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_MONEY_HISTORY_INVALID' USING ERRCODE='23514'; END IF;
 IF r.refund_minor>0 THEN
  SELECT *,xmin::text AS xid INTO f FROM public.refund_records WHERE shop_id=p_shop AND invoice_id=p_invoice AND partial_return_id=p_return;
  IF NOT FOUND OR f.xid<>pg_current_xact_id()::text OR f.actor_user_id<>p_actor OR f.original_cashier_user_id<>i.cashier_user_id
   OR f.amount_minor<>r.refund_minor OR f.refund_branch_id IS NULL OR f.method NOT IN('CASH','MANUAL_BANK','MANUAL_MOBILE')
  THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_REFUND_INVALID' USING ERRCODE='23514'; END IF;
  PERFORM public.g16_lock_active_branch(p_shop,f.refund_branch_id,p_actor,'OWNER');
  IF (f.method='CASH' AND (p_shift IS NULL OR NOT EXISTS(SELECT 1 FROM public.cash_shifts WHERE shop_id=p_shop AND id=p_shift AND branch_id=f.refund_branch_id AND status='OPEN')))
   OR (f.method<>'CASH' AND p_shift IS NOT NULL) THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_SHIFT_INVALID' USING ERRCODE='23514'; END IF;
 ELSIF p_shift IS NOT NULL OR EXISTS(SELECT 1 FROM public.refund_records WHERE shop_id=p_shop AND partial_return_id=p_return)
 THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_REFUND_INVALID' USING ERRCODE='23514'; END IF;
 SELECT COALESCE(sum(total_minor),0) INTO gross FROM public.invoice_lines WHERE shop_id=p_shop AND invoice_id=p_invoice;
 IF gross<=0 OR gross-i.discount_minor<>i.total_minor THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_TOTAL_INVALID' USING ERRCODE='23514'; END IF;
 -- Order and lock all products consistently before any physical mutation.
 PERFORM 1 FROM public.catalog_products WHERE shop_id=p_shop AND id IN (SELECT product_id FROM public.invoice_lines WHERE shop_id=p_shop AND invoice_id=p_invoice) ORDER BY id FOR UPDATE;
 FOR l IN SELECT *,row_number() OVER(ORDER BY line_no,id) AS rn,count(*) OVER() AS n FROM public.invoice_lines WHERE shop_id=p_shop AND invoice_id=p_invoice ORDER BY line_no,id LOOP
  IF NOT l.requires_delivery OR l.unit_code<>'PCS' OR l.product_id IS NULL OR l.source_location_id IS NULL OR l.bundle_base_factor IS NOT NULL OR l.scale_base_units IS NOT NULL
   OR (l.selling_unit_id IS NULL)<>(l.selling_factor IS NULL) OR (l.selling_unit_id IS NULL)<>(l.base_stock_units IS NULL)
   OR l.quantity<=0 THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_LINE_INVALID' USING ERRCODE='23514'; END IF;
  factor:=COALESCE(l.selling_factor,1);
  IF l.quantity*factor<>trunc(l.quantity*factor) OR l.quantity*factor NOT BETWEEN 1 AND 1000000000
   OR (l.selling_unit_id IS NOT NULL AND l.base_stock_units<>l.quantity*factor)
   THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_FACTOR_INVALID' USING ERRCODE='23514'; END IF;
  line_net:=CASE WHEN l.rn=l.n THEN i.total_minor-allocated ELSE floor(l.total_minor::numeric*i.total_minor/gross) END;
  allocated:=allocated+line_net;
  SELECT COALESCE(sum(quantity),0),COALESCE(sum(unhanded_quantity),0),COALESCE(sum(received_quantity),0),COALESCE(sum(credit_minor),0)
  INTO prior_qty,prior_unhanded,prior_received,prior_credit FROM public.invoice_order_partial_return_lines
  WHERE shop_id=p_shop AND invoice_id=p_invoice AND invoice_line_id=l.id;
  IF prior_credit<>floor(line_net*prior_qty/l.quantity) OR prior_qty<>prior_unhanded+prior_received
   OR prior_received>l.delivered_quantity OR prior_unhanded+l.delivered_quantity>l.quantity
   OR l.reserved_pieces<>(l.quantity-l.delivered_quantity-prior_unhanded)*factor
  THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_PRIOR_LINE_INVALID' USING ERRCODE='23514'; END IF;
  SELECT e INTO x FROM jsonb_array_elements(p_items) e WHERE e->>'invoiceLineId'=l.id::text;
  IF NOT FOUND THEN remaining:=remaining+l.quantity-prior_qty; CONTINUE; END IF;
  qty:=(x->>'quantity')::numeric; unhanded:=(x->>'unhandedQuantity')::numeric;received:=(x->>'receivedQuantity')::numeric;
  IF qty IS NULL OR unhanded IS NULL OR received IS NULL OR qty<=0 OR unhanded<0 OR received<0 OR qty<>unhanded+received
   OR prior_qty+qty>l.quantity OR prior_received+received>l.delivered_quantity OR prior_unhanded+unhanded+l.delivered_quantity>l.quantity
   OR unhanded*factor<>trunc(unhanded*factor) OR received*factor<>trunc(received*factor)
   OR (received>0 AND (x->>'returnLocationId' IS DISTINCT FROM l.source_location_id::text OR x->'inspected' IS DISTINCT FROM 'true'::jsonb OR jsonb_typeof(x->'restockable') IS DISTINCT FROM 'boolean'))
   OR (received=0 AND x->'restockable' IS DISTINCT FROM 'false'::jsonb)
   OR x->>'originalSaleMovementId' IS NOT NULL
  THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_RECEIPT_INVALID' USING ERRCODE='23514'; END IF;
  line_credit:=floor(line_net*(prior_qty+qty)/l.quantity)-prior_credit;
  IF line_credit IS DISTINCT FROM (x->>'creditMinor')::numeric THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_CREDIT_INVALID' USING ERRCODE='23514'; END IF;
  SELECT * INTO p FROM public.catalog_products WHERE shop_id=p_shop AND id=l.product_id;
  IF NOT FOUND OR NOT p.active OR NOT p.track_stock OR p.unit_code<>'PCS'
    OR EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups WHERE shop_id=p_shop AND invoice_line_id=l.id)
    OR EXISTS(SELECT 1 FROM public.electronics_serial_units su WHERE su.shop_id=p_shop AND su.product_id=p.id)
       AND NOT EXISTS(SELECT 1 FROM public.electronics_product_profiles WHERE shop_id=p_shop AND product_id=p.id AND serial_tracking_enabled)
    OR EXISTS(SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=p_shop AND product_id=p.id)
    OR EXISTS(SELECT 1 FROM public.product_pack_allocations WHERE shop_id=p_shop AND product_id=p.id)
  THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_SPECIAL_CUSTODY_REQUIRED' USING ERRCODE='23514'; END IF;
  tracked:=EXISTS(SELECT 1 FROM public.electronics_product_profiles WHERE shop_id=p_shop AND product_id=p.id AND serial_tracking_enabled);
  IF received>0 AND NOT tracked AND x->'restockable' IS DISTINCT FROM 'true'::jsonb THEN
    RAISE EXCEPTION 'G16_PARTIAL_RETURN_SPECIAL_CUSTODY_REQUIRED' USING ERRCODE='23514'; END IF;
  IF jsonb_typeof(COALESCE(x->'serialNumbers','[]'::jsonb)) IS DISTINCT FROM 'array'
   OR jsonb_typeof(COALESCE(x->'releaseSerialNumbers','[]'::jsonb)) IS DISTINCT FROM 'array'
   OR jsonb_array_length(COALESCE(x->'serialNumbers','[]'::jsonb))>500
   OR jsonb_array_length(COALESCE(x->'releaseSerialNumbers','[]'::jsonb))>500
  THEN RAISE EXCEPTION 'G16_SERIAL_PARTIAL_IDENTITIES_INVALID' USING ERRCODE='23514'; END IF;
  SELECT COALESCE(array_agg(upper(btrim(v)) ORDER BY upper(btrim(v))),'{}') INTO ret_keys FROM jsonb_array_elements_text(COALESCE(x->'serialNumbers','[]'::jsonb)) v;
  SELECT COALESCE(array_agg(upper(btrim(v)) ORDER BY upper(btrim(v))),'{}') INTO rel_keys FROM jsonb_array_elements_text(COALESCE(x->'releaseSerialNumbers','[]'::jsonb)) v;
  IF tracked THEN
    IF factor<>1 OR l.quantity>500 OR cardinality(ret_keys)<>received OR cardinality(rel_keys)<>unhanded
     OR ret_keys&&rel_keys OR cardinality(ret_keys)<>(SELECT count(DISTINCT v) FROM unnest(ret_keys) v)
     OR cardinality(rel_keys)<>(SELECT count(DISTINCT v) FROM unnest(rel_keys) v)
     OR (SELECT count(*) FROM public.electronics_serial_units su WHERE su.shop_id=p_shop AND su.invoice_line_id=l.id AND su.product_id=p.id AND su.state='DELIVERED')<>l.delivered_quantity-prior_received
     OR (SELECT count(*) FROM public.electronics_serial_units su WHERE su.shop_id=p_shop AND su.invoice_line_id=l.id AND su.product_id=p.id AND su.state='ALLOCATED')<>l.reserved_pieces
     OR (SELECT count(*) FROM public.electronics_serial_units su JOIN public.electronics_serial_pack_memberships m
       ON m.shop_id=su.shop_id AND m.unit_id=su.id AND m.product_id=su.product_id AND m.receipt_line_id=su.receipt_line_id
       WHERE su.shop_id=p_shop AND su.product_id=p.id AND su.invoice_line_id=l.id AND m.box_id IS NULL
        AND su.custody_phase IN('ORIGIN','AT_LOCATION') AND COALESCE(su.custody_location_id,m.location_id)=l.source_location_id
        AND ((su.state='ALLOCATED' AND su.serial_key=ANY(rel_keys) AND su.handover_line_id IS NULL)
         OR (su.state='DELIVERED' AND su.serial_key=ANY(ret_keys) AND EXISTS(
          SELECT 1 FROM public.invoice_handover_lines h JOIN public.electronics_serial_events ev
           ON ev.shop_id=h.shop_id AND ev.handover_line_id=h.id AND ev.invoice_line_id=h.invoice_line_id
           WHERE h.shop_id=su.shop_id AND h.id=su.handover_line_id AND h.invoice_id=p_invoice AND h.invoice_line_id=l.id
             AND ev.unit_id=su.id AND ev.event_type='DELIVERED'))))<>cardinality(ret_keys)+cardinality(rel_keys)
     OR prior_received<>(SELECT count(*) FROM public.electronics_serial_events ev WHERE ev.shop_id=p_shop AND ev.invoice_line_id=l.id AND ev.partial_return_id IS NOT NULL AND ev.event_type='RETURNED')
     OR prior_unhanded<>(SELECT count(*) FROM public.electronics_serial_events ev WHERE ev.shop_id=p_shop AND ev.invoice_line_id=l.id AND ev.partial_return_id IS NOT NULL AND ev.event_type='RELEASED')
    THEN RAISE EXCEPTION 'G16_SERIAL_PARTIAL_EXACT_IDENTITIES_MISMATCH' USING ERRCODE='23514'; END IF;
    PERFORM public.g16_serial_assert_custody_conservation(p_shop,p.id);
  ELSIF cardinality(ret_keys)+cardinality(rel_keys)>0 THEN
    RAISE EXCEPTION 'G16_SERIAL_PARTIAL_UNTRACKED_IDENTITIES' USING ERRCODE='23514';
  END IF;
  SELECT branch_id INTO branch FROM public.inventory_locations WHERE shop_id=p_shop AND id=l.source_location_id AND active AND kind='SALEABLE' FOR SHARE;
  IF NOT FOUND OR branch IS DISTINCT FROM i.issue_branch_id THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_LOCATION_INVALID' USING ERRCODE='23514'; END IF;
  PERFORM public.g16_lock_active_branch(p_shop,branch,p_actor,'OWNER');
  IF (SELECT COALESCE(sum(quantity),0) FROM public.invoice_handover_lines WHERE shop_id=p_shop AND invoice_id=p_invoice AND invoice_line_id=l.id)<>l.delivered_quantity
   OR (SELECT COALESCE(sum(-delta_pieces),0) FROM public.stock_movements WHERE shop_id=p_shop AND invoice_line_id=l.id AND kind='SALE')<>l.delivered_quantity*factor
   OR EXISTS(SELECT 1 FROM public.invoice_handover_lines hl LEFT JOIN public.invoice_handovers h ON h.shop_id=hl.shop_id AND h.id=hl.handover_id
     LEFT JOIN public.stock_movements m ON m.shop_id=hl.shop_id AND m.handover_line_id=hl.id AND m.invoice_line_id=l.id AND m.kind='SALE'
     LEFT JOIN public.location_stock_events e ON e.shop_id=hl.shop_id AND e.source_kind='HANDOVER' AND e.source_id=hl.id AND e.product_id=l.product_id AND e.location_id=l.source_location_id
     WHERE hl.shop_id=p_shop AND hl.invoice_id=p_invoice AND hl.invoice_line_id=l.id AND
     (h.id IS NULL OR h.handover_branch_id IS DISTINCT FROM branch OR m.id IS NULL OR m.product_id IS DISTINCT FROM l.product_id
      OR m.location_id IS DISTINCT FROM l.source_location_id OR m.delta_pieces IS DISTINCT FROM -hl.quantity*factor OR e.id IS NULL
      OR e.delta_physical_base IS DISTINCT FROM m.delta_pieces OR e.delta_reserved_base IS DISTINCT FROM m.delta_pieces OR e.actor_user_id IS DISTINCT FROM h.actor_user_id))
   OR NOT EXISTS(SELECT 1 FROM public.location_stock_events WHERE shop_id=p_shop AND source_kind='RESERVE' AND source_id=l.id AND location_id=l.source_location_id AND product_id=l.product_id AND delta_reserved_base=l.quantity*factor)
  THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_SALE_HISTORY_INVALID' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM public.invoice_order_partial_return_lines a WHERE a.shop_id=p_shop AND a.invoice_line_id=l.id AND
      ((a.released_pieces>0 AND NOT EXISTS(SELECT 1 FROM public.location_stock_events e WHERE e.shop_id=p_shop AND e.source_kind='RELEASE' AND e.source_id=md5(a.partial_return_id::text||':'||l.id::text)::uuid AND e.location_id=l.source_location_id AND e.product_id=l.product_id AND e.delta_reserved_base=-a.released_pieces))
       OR (a.restocked_pieces>0 AND NOT EXISTS(SELECT 1 FROM public.stock_movements m JOIN public.location_stock_events e ON e.shop_id=m.shop_id AND e.source_kind='RETURN' AND e.source_id=m.id WHERE m.shop_id=p_shop AND m.order_partial_return_id=a.partial_return_id AND m.invoice_line_id=l.id AND m.kind='RETURN' AND m.location_id=l.source_location_id AND m.delta_pieces=a.restocked_pieces AND e.delta_physical_base=m.delta_pieces))))
  THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_PRIOR_CUSTODY_INVALID' USING ERRCODE='23514'; END IF;
  rel:=unhanded*factor;restore:=CASE WHEN x->'restockable'='true'::jsonb THEN received*factor ELSE 0 END;
  SELECT * INTO s FROM public.location_stock WHERE shop_id=p_shop AND product_id=p.id AND location_id=l.source_location_id FOR UPDATE;
  IF NOT FOUND OR s.reserved_base<rel OR p.stock_on_hand+restore>1000000000 OR p.reserved_pieces<rel THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_STOCK_INVALID' USING ERRCODE='23514'; END IF;
  SELECT * INTO c FROM public.line_location_reservations WHERE shop_id=p_shop AND invoice_line_id=l.id FOR UPDATE;
  IF (l.reserved_pieces=0 AND FOUND) OR (l.reserved_pieces>0 AND (NOT FOUND OR c.invoice_id<>p_invoice OR c.product_id<>p.id OR c.source_location_id<>l.source_location_id OR c.reserved_base<>l.reserved_pieces))
  THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_CLAIM_INVALID' USING ERRCODE='23514'; END IF;
  SELECT COALESCE(sum(physical_base),0),COALESCE(sum(reserved_base),0) INTO physical,reserved FROM public.location_stock WHERE shop_id=p_shop AND product_id=p.id;
  SELECT COALESCE(sum(dispatched_base-accepted_base-quarantined_base-lost_base-return_received_base),0) INTO transit FROM public.branch_transfer_lines WHERE shop_id=p_shop AND product_id=p.id;
  SELECT COALESCE(sum(reserved_base),0) INTO claimed FROM public.line_location_reservations WHERE shop_id=p_shop AND product_id=p.id;
  IF transit<0 OR physical+transit<>p.stock_on_hand OR reserved<>p.reserved_pieces OR claimed<>p.reserved_pieces
  THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_CONSERVATION_INVALID' USING ERRCODE='23514'; END IF;
  INSERT INTO public.invoice_order_partial_return_lines(shop_id,partial_return_id,invoice_id,invoice_line_id,quantity,unhanded_quantity,received_quantity,released_pieces,restocked_pieces,credit_minor,inspected,restockable,serial_return_keys,serial_release_keys)
  VALUES(p_shop,p_return,p_invoice,l.id,qty,unhanded,received,rel,restore,line_credit,received>0,restore>0,ret_keys,rel_keys);
  UPDATE public.location_stock SET reserved_base=reserved_base-rel,physical_base=physical_base+restore,revision=revision+1 WHERE shop_id=p_shop AND product_id=p.id AND location_id=l.source_location_id;
  UPDATE public.catalog_products SET reserved_pieces=reserved_pieces-rel,stock_on_hand=stock_on_hand+restore,updated_at=now() WHERE shop_id=p_shop AND id=p.id;
  IF rel>0 THEN
   UPDATE public.invoice_lines SET reserved_pieces=reserved_pieces-rel WHERE shop_id=p_shop AND id=l.id;
   IF c.reserved_base=rel THEN DELETE FROM public.line_location_reservations WHERE shop_id=p_shop AND invoice_line_id=l.id;
   ELSE UPDATE public.line_location_reservations SET reserved_base=reserved_base-rel WHERE shop_id=p_shop AND invoice_line_id=l.id; END IF;
   release_id:=md5(p_return::text||':'||l.id::text)::uuid;
   INSERT INTO public.location_stock_events(shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id)
   VALUES(p_shop,l.source_location_id,p.id,'RELEASE',release_id,s.physical_base,0,s.physical_base,s.reserved_base,-rel,s.reserved_base-rel,p_actor);
  END IF;
  IF restore>0 THEN
   INSERT INTO public.stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason,invoice_line_id,order_partial_return_id,location_id)
   VALUES(p_shop,p.id,p_actor,'RETURN',restore,p.stock_on_hand,p.stock_on_hand+restore,'Original inspected partial return',l.id,p_return,l.source_location_id) RETURNING id INTO move_id;
   INSERT INTO public.location_stock_events(shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id)
   VALUES(p_shop,l.source_location_id,p.id,'RETURN',move_id,s.physical_base,restore,s.physical_base+restore,s.reserved_base-rel,0,s.reserved_base-rel,p_actor);
  END IF;
  IF tracked THEN
   FOR u IN SELECT id,state,handover_line_id,serial_key FROM public.electronics_serial_units
     WHERE shop_id=p_shop AND product_id=p.id AND invoice_line_id=l.id
       AND ((state='ALLOCATED' AND serial_key=ANY(rel_keys)) OR (state='DELIVERED' AND serial_key=ANY(ret_keys)))
     ORDER BY id FOR UPDATE LOOP
    IF u.state='ALLOCATED' THEN
     UPDATE public.electronics_serial_units SET state='AVAILABLE',invoice_line_id=NULL,handover_line_id=NULL
       WHERE shop_id=p_shop AND id=u.id AND state='ALLOCATED' AND invoice_line_id=l.id;
     IF NOT FOUND THEN RAISE EXCEPTION 'G16_SERIAL_PARTIAL_RELEASE_RACE' USING ERRCODE='23514'; END IF;
     INSERT INTO public.electronics_serial_events(shop_id,unit_id,event_type,invoice_line_id,actor_user_id,note,partial_return_id)
       VALUES(p_shop,u.id,'RELEASED',l.id,p_actor,'Exact original partial cancellation',p_return);
    ELSE
     UPDATE public.electronics_serial_units SET state=CASE WHEN restore>0 THEN 'RETURN_QUARANTINE' ELSE 'RETURN_NONSTOCK' END
       WHERE shop_id=p_shop AND id=u.id AND state='DELIVERED' AND invoice_line_id=l.id;
     IF NOT FOUND THEN RAISE EXCEPTION 'G16_SERIAL_PARTIAL_RETURN_RACE' USING ERRCODE='23514'; END IF;
     INSERT INTO public.electronics_serial_events(shop_id,unit_id,event_type,invoice_line_id,handover_line_id,actor_user_id,note,partial_return_id)
       VALUES(p_shop,u.id,'RETURNED',l.id,u.handover_line_id,p_actor,CASE WHEN restore>0 THEN 'Exact inspected saleable receipt' ELSE 'Exact inspected nonstock receipt' END,p_return);
     IF restore>0 THEN
      UPDATE public.electronics_serial_units SET state='AVAILABLE',invoice_line_id=NULL,handover_line_id=NULL
        WHERE shop_id=p_shop AND id=u.id AND state='RETURN_QUARANTINE' AND invoice_line_id=l.id;
      IF NOT FOUND THEN RAISE EXCEPTION 'G16_SERIAL_PARTIAL_RESTOCK_RACE' USING ERRCODE='23514'; END IF;
      INSERT INTO public.electronics_serial_events(shop_id,unit_id,event_type,invoice_line_id,actor_user_id,note,partial_return_id)
       VALUES(p_shop,u.id,'RESTOCKED',l.id,p_actor,'Exact inspected saleable receipt',p_return);
     END IF;
    END IF;
   END LOOP;
   PERFORM public.g16_serial_assert_custody_conservation(p_shop,p.id);
  END IF;
  effects:=effects||jsonb_build_array(jsonb_build_object('invoiceLineId',l.id,'releasedPieces',rel,'restockedPieces',restore,'returnedQuantity',x->>'quantity','receivedQuantity',x->>'receivedQuantity','creditMinor',line_credit::text));
  total_credit:=total_credit+line_credit;remaining:=remaining+l.quantity-prior_qty-qty;
 END LOOP;
 IF total_credit<>r.credit_minor OR allocated<>i.total_minor OR jsonb_array_length(effects)<>jsonb_array_length(p_items)
 OR (remaining=0 AND (old_credit+r.credit_minor<>i.total_minor OR old_refund+r.refund_minor<>i.paid_minor))
 THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_RECONCILIATION_INVALID' USING ERRCODE='23514'; END IF;
 RETURN jsonb_build_object('effects',effects,'allReturned',remaining=0);
END $$;
ALTER FUNCTION public.g16_apply_original_partial_return(uuid,uuid,uuid,uuid,text,bigint,uuid,jsonb) OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.g16_apply_original_partial_return(uuid,uuid,uuid,uuid,text,bigint,uuid,jsonb) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
GRANT EXECUTE ON FUNCTION public.g16_apply_original_partial_return(uuid,uuid,uuid,uuid,text,bigint,uuid,jsonb) TO ozzyl_app;
