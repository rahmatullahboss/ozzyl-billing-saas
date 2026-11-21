-- Joint extension of Agent D's original stock/valuation disposal writer. Exact loose transfer-quarantined unit only.
ALTER TABLE public.g16_pcs_quarantine_events ADD COLUMN serial_unit_id uuid,
 ADD CONSTRAINT g16_disposal_serial_fk FOREIGN KEY(shop_id,serial_unit_id) REFERENCES public.electronics_serial_units(shop_id,id),
 ADD CONSTRAINT g16_disposal_serial_exact CHECK(serial_unit_id IS NULL OR (action='DISPOSE' AND quantity_base=1 AND origin_transfer_event_id IS NOT NULL AND origin_hold_id IS NULL)),
 ADD CONSTRAINT g16_disposal_serial_once UNIQUE(shop_id,serial_unit_id);
ALTER TABLE public.electronics_serial_units DROP CONSTRAINT electronics_serial_units_state_check,
 ADD CONSTRAINT electronics_serial_units_state_check CHECK(state IN('AVAILABLE','ALLOCATED','DELIVERED','RETURN_QUARANTINE','RETURN_NONSTOCK','SUPPLIER_RETURNED','TRANSFER_LOST','STOCK_DISPOSED')),
 DROP CONSTRAINT electronics_serial_units_check,
 ADD CONSTRAINT electronics_serial_units_check CHECK(
 (state='AVAILABLE' AND invoice_line_id IS NULL AND handover_line_id IS NULL)
 OR (state='SUPPLIER_RETURNED' AND invoice_line_id IS NULL)
 OR (state='ALLOCATED' AND invoice_line_id IS NOT NULL AND handover_line_id IS NULL)
 OR (state IN('DELIVERED','RETURN_QUARANTINE','RETURN_NONSTOCK') AND invoice_line_id IS NOT NULL)
 OR (state='TRANSFER_LOST' AND invoice_line_id IS NULL AND handover_line_id IS NULL AND custody_phase='LOST')
 OR (state='STOCK_DISPOSED' AND invoice_line_id IS NULL AND handover_line_id IS NULL AND custody_phase='AT_LOCATION'));
ALTER TABLE public.electronics_serial_events ADD COLUMN stock_disposal_id uuid,
 ADD CONSTRAINT serial_stock_disposal_fk FOREIGN KEY(shop_id,stock_disposal_id) REFERENCES public.g16_pcs_quarantine_events(shop_id,id),
 ADD CONSTRAINT serial_stock_disposal_check CHECK((stock_disposal_id IS NOT NULL)=(event_type='STOCK_DISPOSED')),
 ADD CONSTRAINT serial_stock_disposal_once UNIQUE(shop_id,stock_disposal_id),
 DROP CONSTRAINT electronics_serial_events_event_type_check,
 ADD CONSTRAINT electronics_serial_events_event_type_check CHECK(event_type IN('RECEIVED','ALLOCATED','DELIVERED','RELEASED','RETURNED','RESTOCKED','SUPPLIER_RETURNED','REPLACED','TRANSFER_DISPATCHED','TRANSFER_ACCEPTED','TRANSFER_QUARANTINED','TRANSFER_REVERSE_STARTED','TRANSFER_RETURN_RECEIVED','TRANSFER_LOST','QUARANTINE_RELEASED','WARRANTY_REPAIR_RECEIVED','WARRANTY_REPAIR_HANDED_BACK','NONSTOCK_HELD','NONSTOCK_DISPOSED','STOCK_DISPOSED'));
CREATE FUNCTION public.g16_serial_stock_disposal_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $g$
BEGIN
 IF NEW.stock_disposal_id IS NOT NULL AND (
 current_user<>'ozzyl_g16_bill_poster' OR NOT pg_has_role(session_user,'ozzyl_g16_executor','USAGE') OR NOT EXISTS(
 SELECT 1 FROM public.g16_pcs_quarantine_events q JOIN public.stock_movements s ON s.shop_id=q.shop_id AND s.id=q.stock_movement_id
 JOIN public.electronics_serial_units u ON u.shop_id=q.shop_id AND u.id=q.serial_unit_id
 WHERE q.shop_id=NEW.shop_id AND q.id=NEW.stock_disposal_id AND q.serial_unit_id=NEW.unit_id AND q.action='DISPOSE'
 AND q.actor_user_id=NEW.actor_user_id AND u.state='STOCK_DISPOSED' AND u.custody_location_id=q.source_location_id AND u.custody_event_id=q.origin_transfer_event_id
 AND s.product_id=u.product_id AND s.kind='DAMAGE' AND s.delta_pieces=-1 AND s.location_id=q.source_location_id AND s.actor_user_id=q.actor_user_id
 AND q.xmin::text=pg_current_xact_id()::text AND s.xmin::text=pg_current_xact_id()::text))
 THEN RAISE EXCEPTION 'G16_STOCK_DISPOSAL_SERIAL_EVIDENCE_DENIED' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $g$;
REVOKE ALL ON FUNCTION public.g16_serial_stock_disposal_guard() FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
CREATE TRIGGER g16_serial_stock_disposal_guard BEFORE INSERT ON public.electronics_serial_events FOR EACH ROW EXECUTE FUNCTION public.g16_serial_stock_disposal_guard();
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
  IF TG_OP='UPDATE' AND OLD.state='DELIVERED' AND NEW.state='RETURN_NONSTOCK'
   AND session_user='ozzyl_app' AND current_user='ozzyl_g16_bill_poster'
   AND (NEW.invoice_line_id,NEW.handover_line_id) IS NOT DISTINCT FROM (OLD.invoice_line_id,OLD.handover_line_id)
   AND EXISTS(SELECT 1 FROM public.electronics_serial_partial_return_units q
     JOIN public.invoice_order_partial_return_lines a ON a.shop_id=q.shop_id AND a.partial_return_id=q.partial_return_id AND a.invoice_line_id=q.invoice_line_id
     JOIN public.invoice_order_partial_returns r ON r.shop_id=a.shop_id AND r.id=a.partial_return_id AND r.invoice_id=a.invoice_id
     JOIN public.invoice_lines l ON l.shop_id=a.shop_id AND l.id=a.invoice_line_id
     JOIN public.electronics_serial_pack_memberships m ON m.shop_id=q.shop_id AND m.unit_id=q.unit_id AND m.product_id=l.product_id
     WHERE q.shop_id=NEW.shop_id AND q.unit_id=NEW.id AND q.invoice_line_id=OLD.invoice_line_id AND q.action='RECEIVED' AND q.container_id IS NULL
     AND q.handover_line_id=OLD.handover_line_id AND l.product_id=NEW.product_id AND m.box_id IS NULL
     AND COALESCE(OLD.custody_location_id,m.location_id)=l.source_location_id
     AND a.inspected AND NOT a.restockable AND a.restocked_pieces=0 AND q.actor_user_id=r.actor_user_id
     AND q.xmin::text=v_xid AND a.xmin::text=v_xid AND r.xmin::text=v_xid)
   THEN RETURN NEW; END IF;
  IF TG_OP='UPDATE' AND OLD.state='AVAILABLE' AND NEW.state='STOCK_DISPOSED'
   AND OLD.custody_phase='AT_LOCATION' AND current_user='ozzyl_g16_bill_poster' AND pg_has_role(session_user,'ozzyl_g16_executor','USAGE')
   AND (NEW.invoice_line_id,NEW.handover_line_id,NEW.custody_phase,NEW.custody_location_id,NEW.custody_event_id) IS NOT DISTINCT FROM (OLD.invoice_line_id,OLD.handover_line_id,OLD.custody_phase,OLD.custody_location_id,OLD.custody_event_id)
   AND EXISTS(SELECT 1 FROM public.g16_pcs_quarantine_events q JOIN public.stock_movements s ON s.shop_id=q.shop_id AND s.id=q.stock_movement_id
   JOIN public.electronics_serial_pack_memberships m ON m.shop_id=q.shop_id AND m.unit_id=q.serial_unit_id AND m.product_id=q.product_id
   WHERE q.shop_id=NEW.shop_id AND q.serial_unit_id=NEW.id AND q.action='DISPOSE' AND q.product_id=NEW.product_id
   AND q.source_location_id=OLD.custody_location_id AND q.origin_transfer_event_id=OLD.custody_event_id AND m.box_id IS NULL
   AND s.kind='DAMAGE' AND s.delta_pieces=-1 AND s.location_id=q.source_location_id AND s.actor_user_id=q.actor_user_id
   AND q.xmin::text=pg_current_xact_id()::text AND s.xmin::text=pg_current_xact_id()::text) THEN RETURN NEW; END IF;
  IF session_user<>'ozzyl_app' THEN
    RAISE EXCEPTION 'G16_SERIAL_ORIGINAL_TRANSACTION_REQUIRED' USING ERRCODE='42501';
  END IF;
  IF TG_OP='UPDATE' AND current_user='ozzyl_g16_bill_poster' AND ((OLD.state='DELIVERED' AND NEW.state='RETURN_QUARANTINE' AND NEW.invoice_line_id=OLD.invoice_line_id AND NEW.handover_line_id IS NOT DISTINCT FROM OLD.handover_line_id)
    OR (OLD.state='RETURN_QUARANTINE' AND NEW.state='AVAILABLE' AND NEW.invoice_line_id IS NULL AND NEW.handover_line_id IS NULL)
    OR (OLD.state='ALLOCATED' AND NEW.state='AVAILABLE' AND NEW.invoice_line_id IS NULL AND NEW.handover_line_id IS NULL)) AND EXISTS(SELECT 1 FROM public.electronics_serial_partial_return_units q JOIN public.invoice_lines l ON l.shop_id=q.shop_id AND l.id=q.invoice_line_id
   JOIN public.invoice_order_partial_return_lines a ON a.shop_id=q.shop_id AND a.partial_return_id=q.partial_return_id AND a.invoice_line_id=q.invoice_line_id
   JOIN public.invoice_order_partial_returns r ON r.shop_id=a.shop_id AND r.id=a.partial_return_id AND r.invoice_id=a.invoice_id
   WHERE q.shop_id=NEW.shop_id AND q.unit_id=NEW.id AND q.invoice_line_id=OLD.invoice_line_id AND l.product_id=NEW.product_id
   AND q.actor_user_id=r.actor_user_id AND q.xmin::text=pg_current_xact_id()::text AND a.xmin::text=pg_current_xact_id()::text AND r.xmin::text=pg_current_xact_id()::text
   AND ((q.action='RELEASED' AND OLD.state='ALLOCATED' AND OLD.handover_line_id IS NULL AND EXISTS(SELECT 1 FROM public.location_stock_events e
      WHERE e.shop_id=l.shop_id AND e.source_kind='RELEASE' AND e.source_id=md5(q.partial_return_id::text||':'||l.id::text)::uuid AND e.location_id=l.source_location_id
      AND e.product_id=l.product_id AND e.actor_user_id=r.actor_user_id AND e.delta_reserved_base=-a.released_pieces AND e.xmin::text=pg_current_xact_id()::text))
    OR (q.action='RECEIVED' AND OLD.state IN('DELIVERED','RETURN_QUARANTINE') AND q.handover_line_id=OLD.handover_line_id AND EXISTS(SELECT 1 FROM public.stock_movements s
      JOIN public.location_stock_events e ON e.shop_id=s.shop_id AND e.source_kind='RETURN' AND e.source_id=s.id
      WHERE s.shop_id=l.shop_id AND s.order_partial_return_id=q.partial_return_id AND s.invoice_line_id=l.id AND s.product_id=l.product_id AND s.location_id=l.source_location_id
      AND s.kind='RETURN' AND s.delta_pieces=a.restocked_pieces AND e.delta_physical_base=s.delta_pieces AND s.actor_user_id=r.actor_user_id AND e.actor_user_id=r.actor_user_id
      AND s.xmin::text=pg_current_xact_id()::text AND e.xmin::text=pg_current_xact_id()::text))))
  THEN RETURN NEW; END IF;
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
  ELSIF current_user='ozzyl_g16_bill_poster' AND ((OLD.state='DELIVERED' AND NEW.state='RETURN_QUARANTINE'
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
CREATE OR REPLACE FUNCTION public.electronics_serial_provenance_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $guard$
BEGIN
 IF ROW(NEW.id,NEW.shop_id,NEW.product_id,NEW.receipt_line_id,NEW.serial_number,NEW.acquired_at)
 IS DISTINCT FROM ROW(OLD.id,OLD.shop_id,OLD.product_id,OLD.receipt_line_id,OLD.serial_number,OLD.acquired_at)
 THEN RAISE EXCEPTION 'SERIAL_PROVENANCE_IMMUTABLE' USING ERRCODE='23514'; END IF;
 IF NEW.custody_inspection_id IS DISTINCT FROM OLD.custody_inspection_id
   AND current_user='ozzyl_g16_bill_poster' AND session_user='ozzyl_app'
   AND OLD.state='AVAILABLE' AND NEW.state='AVAILABLE'
 THEN NEW.changed_at=clock_timestamp(); RETURN NEW; END IF;
 IF NEW.custody_event_id IS DISTINCT FROM OLD.custody_event_id
 AND current_user='ozzyl_g16_bill_poster' AND pg_has_role(session_user,'ozzyl_g16_executor','USAGE')
 AND OLD.state='AVAILABLE' AND NEW.state IN('AVAILABLE','TRANSFER_LOST')
 AND (NEW.invoice_line_id,NEW.handover_line_id) IS NOT DISTINCT FROM (OLD.invoice_line_id,OLD.handover_line_id)
 THEN NEW.changed_at=clock_timestamp(); RETURN NEW; END IF;
 IF OLD.state='AVAILABLE' AND NEW.state='STOCK_DISPOSED' AND current_user='ozzyl_g16_bill_poster' AND pg_has_role(session_user,'ozzyl_g16_executor','USAGE')
  AND EXISTS(SELECT 1 FROM public.g16_pcs_quarantine_events q JOIN public.stock_movements s ON s.shop_id=q.shop_id AND s.id=q.stock_movement_id
   JOIN public.electronics_serial_pack_memberships m ON m.shop_id=q.shop_id AND m.unit_id=q.serial_unit_id AND m.product_id=q.product_id
   WHERE q.shop_id=NEW.shop_id AND q.serial_unit_id=NEW.id AND q.action='DISPOSE' AND q.product_id=NEW.product_id
   AND q.source_location_id=OLD.custody_location_id AND q.origin_transfer_event_id=OLD.custody_event_id AND m.box_id IS NULL
   AND s.kind='DAMAGE' AND s.delta_pieces=-1 AND s.location_id=q.source_location_id AND s.actor_user_id=q.actor_user_id
   AND q.xmin::text=pg_current_xact_id()::text AND s.xmin::text=pg_current_xact_id()::text)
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
 IF TG_OP='UPDATE' AND NEW.custody_inspection_id IS DISTINCT FROM OLD.custody_inspection_id THEN
   IF NOT EXISTS(SELECT 1 FROM public.electronics_serial_events e WHERE e.shop_id=NEW.shop_id
      AND e.id=NEW.custody_inspection_id AND e.unit_id=NEW.id AND e.event_type='QUARANTINE_RELEASED'
      AND e.xmin::text=pg_current_xact_id()::text)
   THEN RAISE EXCEPTION 'G16_SERIAL_INSPECTION_EVENT_REQUIRED' USING ERRCODE='23514'; END IF;
   RETURN NULL;
 END IF;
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
 ELSIF NEW.state='STOCK_DISPOSED' THEN required_event:='STOCK_DISPOSED';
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
  IF NEW.source_kind='ADJUST' AND NEW.delta_physical_base=-1 AND NEW.delta_reserved_base=0
    AND current_user='ozzyl_g16_bill_poster' AND pg_has_role(session_user,'ozzyl_g16_executor','USAGE')
    AND EXISTS(SELECT 1 FROM public.g16_pcs_quarantine_events q JOIN public.electronics_serial_events e ON e.shop_id=q.shop_id AND e.stock_disposal_id=q.id AND e.unit_id=q.serial_unit_id
      JOIN public.electronics_serial_units u ON u.shop_id=q.shop_id AND u.id=q.serial_unit_id
      WHERE q.shop_id=NEW.shop_id AND q.id=NEW.source_id AND q.product_id=NEW.product_id AND q.source_location_id=NEW.location_id AND q.actor_user_id=NEW.actor_user_id
      AND u.state='STOCK_DISPOSED' AND q.xmin::text=pg_current_xact_id()::text AND e.xmin::text=pg_current_xact_id()::text)
    THEN RETURN NEW; END IF;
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
  IF NEW.source_kind='RETURN' AND NEW.delta_physical_base>0 AND EXISTS(SELECT 1 FROM public.stock_movements sm WHERE sm.shop_id=NEW.shop_id AND sm.id=NEW.source_id AND sm.order_partial_return_id IS NOT NULL) THEN
   IF session_user<>'ozzyl_app' OR current_user<>'ozzyl_g16_bill_poster' OR NEW.delta_reserved_base<>0 OR NOT EXISTS(
    SELECT 1 FROM public.stock_movements sm JOIN public.invoice_order_partial_return_lines l ON l.shop_id=sm.shop_id AND l.partial_return_id=sm.order_partial_return_id AND l.invoice_line_id=sm.invoice_line_id
    JOIN public.invoice_order_partial_returns r ON r.shop_id=l.shop_id AND r.id=l.partial_return_id AND r.invoice_id=l.invoice_id
    WHERE sm.shop_id=NEW.shop_id AND sm.id=NEW.source_id AND sm.kind='RETURN' AND sm.product_id=NEW.product_id AND sm.location_id=NEW.location_id
     AND sm.delta_pieces=NEW.delta_physical_base AND sm.actor_user_id=NEW.actor_user_id AND r.actor_user_id=NEW.actor_user_id AND l.restocked_pieces=sm.delta_pieces AND l.inspected AND l.restockable
     AND sm.xmin::text=pg_current_xact_id()::text AND l.xmin::text=pg_current_xact_id()::text AND r.xmin::text=pg_current_xact_id()::text)
   THEN RAISE EXCEPTION 'SERIAL_PARTIAL_RETURN_ORIGINAL_MOVEMENT_REQUIRED' USING ERRCODE='23514'; END IF;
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
  IF NEW.source_kind='ADJUST' AND NEW.delta_physical_base=-1 AND NEW.delta_reserved_base=0 AND EXISTS(
    SELECT 1 FROM public.g16_pcs_quarantine_events q JOIN public.electronics_serial_events e ON e.shop_id=q.shop_id AND e.stock_disposal_id=q.id AND e.unit_id=q.serial_unit_id
    JOIN public.electronics_serial_units u ON u.shop_id=q.shop_id AND u.id=q.serial_unit_id
    WHERE q.shop_id=NEW.shop_id AND q.id=NEW.source_id AND q.product_id=NEW.product_id AND q.source_location_id=NEW.location_id AND q.actor_user_id=NEW.actor_user_id
    AND u.state='STOCK_DISPOSED' AND q.xmin::text=v_xid AND e.xmin::text=v_xid)
   THEN PERFORM public.g16_serial_assert_custody_conservation(NEW.shop_id,NEW.product_id);RETURN NULL; END IF;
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
  ELSIF (NEW.source_kind='RETURN' AND NEW.delta_physical_base>0 AND EXISTS(SELECT 1 FROM public.stock_movements s WHERE s.shop_id=NEW.shop_id AND s.id=NEW.source_id AND s.order_partial_return_id IS NOT NULL))
    OR (NEW.source_kind='RELEASE' AND EXISTS(SELECT 1 FROM public.invoice_order_partial_return_lines a WHERE a.shop_id=NEW.shop_id AND md5(a.partial_return_id::text||':'||a.invoice_line_id::text)::uuid=NEW.source_id)) THEN
    v_expected:=CASE WHEN NEW.source_kind='RETURN' THEN NEW.delta_physical_base ELSE -NEW.delta_reserved_base END;
    SELECT count(DISTINCT q.unit_id) INTO v_count FROM public.electronics_serial_partial_return_units q
    JOIN public.invoice_order_partial_return_lines a ON a.shop_id=q.shop_id AND a.partial_return_id=q.partial_return_id AND a.invoice_line_id=q.invoice_line_id
    JOIN public.invoice_order_partial_returns r ON r.shop_id=a.shop_id AND r.id=a.partial_return_id AND r.invoice_id=a.invoice_id
    JOIN public.invoice_lines l ON l.shop_id=a.shop_id AND l.id=a.invoice_line_id
    JOIN public.electronics_serial_units u ON u.shop_id=q.shop_id AND u.id=q.unit_id AND u.product_id=l.product_id
    JOIN public.electronics_serial_events ev ON ev.shop_id=q.shop_id AND ev.unit_id=q.unit_id AND ev.order_partial_return_id=q.partial_return_id AND ev.invoice_line_id=q.invoice_line_id AND ev.actor_user_id=q.actor_user_id
    WHERE q.shop_id=NEW.shop_id AND l.product_id=NEW.product_id AND l.source_location_id=NEW.location_id AND q.actor_user_id=NEW.actor_user_id AND r.actor_user_id=NEW.actor_user_id
    AND q.xmin::text=v_xid AND a.xmin::text=v_xid AND r.xmin::text=v_xid AND ev.xmin::text=v_xid AND u.state='AVAILABLE' AND u.invoice_line_id IS NULL AND u.handover_line_id IS NULL
    AND ((NEW.source_kind='RELEASE' AND q.action='RELEASED' AND ev.event_type='RELEASED' AND a.released_pieces=v_expected AND md5(q.partial_return_id::text||':'||q.invoice_line_id::text)::uuid=NEW.source_id)
     OR (NEW.source_kind='RETURN' AND q.action='RECEIVED' AND ev.event_type='RESTOCKED' AND a.restocked_pieces=v_expected
      AND EXISTS(SELECT 1 FROM public.stock_movements s WHERE s.shop_id=q.shop_id AND s.id=NEW.source_id AND s.order_partial_return_id=q.partial_return_id AND s.invoice_line_id=q.invoice_line_id AND s.delta_pieces=v_expected AND s.kind='RETURN' AND s.xmin::text=v_xid)
      AND EXISTS(SELECT 1 FROM public.electronics_serial_events prior WHERE prior.shop_id=q.shop_id AND prior.unit_id=q.unit_id AND prior.order_partial_return_id=q.partial_return_id AND prior.invoice_line_id=q.invoice_line_id AND prior.event_type='RETURNED' AND prior.actor_user_id=q.actor_user_id AND prior.xmin::text=v_xid)));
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
        AND EXISTS(SELECT 1 FROM public.electronics_serial_events ev WHERE ev.shop_id=u.shop_id AND ev.unit_id=u.id AND ev.actor_user_id=NEW.actor_user_id AND ev.invoice_line_id=g.invoice_line_id AND ev.event_type='RETURNED' AND ev.order_return_id=r.return_id AND ev.xmin::text=v_xid)
        AND EXISTS(SELECT 1 FROM public.electronics_serial_events ev WHERE ev.shop_id=u.shop_id AND ev.unit_id=u.id AND ev.actor_user_id=NEW.actor_user_id AND ev.invoice_line_id=g.invoice_line_id AND ev.event_type='RESTOCKED' AND ev.order_return_id=r.return_id AND ev.xmin::text=v_xid);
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
CREATE FUNCTION public.g16_dispose_original_pcs_quarantine(
 p_shop uuid,p_actor uuid,p_session text,p_product uuid,p_location uuid,p_revision bigint,
 p_qty bigint,p_hold uuid,p_transfer uuid,p_evidence text,p_unit uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE p record; s record; v_branch uuid; v_remaining bigint; v_physical bigint; v_reserved bigint;
 v_transit bigint; v_claims bigint; v_event uuid:=gen_random_uuid(); v_move uuid;
BEGIN
 IF NOT pg_has_role(session_user,'ozzyl_g16_executor','USAGE')
 OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 OR p_session IS NULL OR length(p_session)<16 THEN
  RAISE EXCEPTION 'G16_PCS_DISPOSAL_PRINCIPAL_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,'OWNER',true);
 PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_PCS_DISPOSAL_AUTHORITY_REQUIRED' USING ERRCODE='42501'; END IF;
 IF p_qty IS NULL OR p_qty NOT BETWEEN 1 AND 1000000000 OR p_revision IS NULL OR p_revision<0
 OR num_nonnulls(p_hold,p_transfer)<>1 OR p_evidence IS NULL OR length(btrim(p_evidence)) NOT BETWEEN 12 AND 1000
 THEN RAISE EXCEPTION 'G16_PCS_DISPOSAL_INPUT_INVALID' USING ERRCODE='23514'; END IF;
 SELECT branch_id INTO v_branch FROM public.inventory_locations WHERE shop_id=p_shop AND id=p_location AND active AND kind='QUARANTINE' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_PCS_DISPOSAL_LOCATION_INVALID' USING ERRCODE='23514'; END IF;
 IF v_branch IS NOT NULL THEN PERFORM public.g16_lock_active_branch(p_shop,v_branch,p_actor,'OWNER'); END IF;
 SELECT id,track_stock,active,unit_code,stock_on_hand,reserved_pieces INTO p FROM public.catalog_products
 WHERE shop_id=p_shop AND id=p_product FOR UPDATE;
 IF NOT FOUND OR NOT p.track_stock OR NOT p.active OR p.unit_code<>'PCS'
 OR (p_unit IS NULL AND (EXISTS(SELECT 1 FROM public.electronics_product_profiles WHERE shop_id=p_shop AND product_id=p_product AND serial_tracking_enabled)
 OR EXISTS(SELECT 1 FROM public.electronics_serial_units WHERE shop_id=p_shop AND product_id=p_product)))
 OR EXISTS(SELECT 1 FROM public.catalog_product_variants WHERE shop_id=p_shop AND product_id=p_product)
 OR EXISTS(SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=p_shop AND product_id=p_product)
 OR EXISTS(SELECT 1 FROM public.product_pack_allocations WHERE shop_id=p_shop AND product_id=p_product)
 OR (p_unit IS NULL AND EXISTS(SELECT 1 FROM public.product_selling_units WHERE shop_id=p_shop AND product_id=p_product AND base_units_per_unit<>1))
 OR EXISTS(SELECT 1 FROM public.product_bundle_components WHERE shop_id=p_shop AND product_id=p_product)
 THEN RAISE EXCEPTION 'G16_PCS_DISPOSAL_SPECIAL_CUSTODY_REQUIRED' USING ERRCODE='23514'; END IF;
 IF p_unit IS NOT NULL THEN
  IF p_qty<>1 OR p_hold IS NOT NULL OR p_transfer IS NULL OR NOT EXISTS(SELECT 1 FROM public.electronics_product_profiles WHERE shop_id=p_shop AND product_id=p_product AND serial_tracking_enabled)
   THEN RAISE EXCEPTION 'G16_STOCK_DISPOSAL_EXACT_SERIAL_REQUIRED' USING ERRCODE='23514'; END IF;
  PERFORM 1 FROM public.electronics_serial_units WHERE shop_id=p_shop AND id=p_unit FOR UPDATE;
  IF NOT EXISTS(SELECT 1 FROM public.electronics_serial_units u JOIN public.electronics_serial_pack_memberships m ON m.shop_id=u.shop_id AND m.unit_id=u.id AND m.product_id=u.product_id
    JOIN public.electronics_serial_events e ON e.shop_id=u.shop_id AND e.unit_id=u.id AND e.transfer_event_id=u.custody_event_id AND e.event_type='TRANSFER_QUARANTINED'
    WHERE u.shop_id=p_shop AND u.id=p_unit AND u.product_id=p_product AND u.state='AVAILABLE' AND u.custody_phase='AT_LOCATION'
    AND u.custody_location_id=p_location AND u.custody_event_id=p_transfer AND m.box_id IS NULL)
    THEN RAISE EXCEPTION 'G16_STOCK_DISPOSAL_EXACT_CUSTODY_MISMATCH' USING ERRCODE='23514'; END IF;
  PERFORM public.g16_serial_assert_custody_conservation(p_shop,p_product);
 END IF;
 SELECT physical_base,reserved_base,revision INTO s FROM public.location_stock WHERE shop_id=p_shop AND location_id=p_location AND product_id=p_product FOR UPDATE;
 IF NOT FOUND OR s.revision<>p_revision OR s.reserved_base<>0 OR s.physical_base<p_qty
 OR p.stock_on_hand-p.reserved_pieces<p_qty THEN RAISE EXCEPTION 'G16_PCS_DISPOSAL_STALE_OR_INSUFFICIENT' USING ERRCODE='23514'; END IF;
 SELECT COALESCE(sum(physical_base),0),COALESCE(sum(reserved_base),0) INTO v_physical,v_reserved FROM public.location_stock WHERE shop_id=p_shop AND product_id=p_product;
 SELECT COALESCE(sum(dispatched_base-accepted_base-quarantined_base-lost_base-return_received_base),0) INTO v_transit FROM public.branch_transfer_lines WHERE shop_id=p_shop AND product_id=p_product;
 SELECT COALESCE(sum(reserved_base),0) INTO v_claims FROM public.line_location_reservations WHERE shop_id=p_shop AND product_id=p_product;
 IF v_transit<0 OR v_physical+v_transit<>p.stock_on_hand OR v_reserved<>p.reserved_pieces OR v_claims<>p.reserved_pieces
 THEN RAISE EXCEPTION 'G16_PCS_DISPOSAL_CONSERVATION_MISMATCH' USING ERRCODE='23514'; END IF;
 IF p_hold IS NOT NULL THEN
  SELECT h.quantity_base-COALESCE((SELECT sum(r.quantity_base) FROM public.g16_pcs_quarantine_events r
    WHERE r.shop_id=h.shop_id AND r.origin_hold_id=h.id AND r.action IN('RELEASE','DISPOSE')),0)
  INTO v_remaining FROM public.g16_pcs_quarantine_events h
  WHERE h.shop_id=p_shop AND h.id=p_hold AND h.product_id=p_product AND h.destination_location_id=p_location
   AND h.action IN('HOLD_DAMAGE','HOLD_EXPIRY','HOLD_INSPECTION')
   AND EXISTS(SELECT 1 FROM public.location_stock_events e WHERE e.shop_id=h.shop_id AND e.source_id=h.id
    AND e.source_kind='ADJUST' AND e.location_id=h.destination_location_id AND e.product_id=h.product_id
    AND e.delta_physical_base=h.quantity_base AND e.delta_reserved_base=0 AND e.actor_user_id=h.actor_user_id)
   AND EXISTS(SELECT 1 FROM public.location_stock_events e WHERE e.shop_id=h.shop_id AND e.source_id=h.id
    AND e.source_kind='ADJUST' AND e.location_id=h.source_location_id AND e.product_id=h.product_id
    AND e.delta_physical_base=-h.quantity_base AND e.delta_reserved_base=0 AND e.actor_user_id=h.actor_user_id);
 ELSE
  SELECT e.delta_physical_base-COALESCE((SELECT sum(r.quantity_base) FROM public.g16_pcs_quarantine_events r
    WHERE r.shop_id=e.shop_id AND r.product_id=e.product_id AND r.origin_transfer_event_id=t.id AND r.action IN('RELEASE','DISPOSE')),0)
  INTO v_remaining FROM public.location_stock_events e JOIN public.branch_transfer_events t ON t.shop_id=e.shop_id AND t.id=e.source_id
   JOIN public.branch_transfers h ON h.shop_id=t.shop_id AND h.id=t.transfer_id
   JOIN public.inventory_locations d ON d.shop_id=h.shop_id AND d.id=h.destination_location_id
  WHERE e.shop_id=p_shop AND t.id=p_transfer AND e.product_id=p_product AND e.location_id=p_location
   AND t.action='RECEIVE' AND e.source_kind='TRANSFER_QUARANTINE' AND e.delta_physical_base>0
   AND e.delta_reserved_base=0 AND e.actor_user_id=t.actor_user_id AND t.event_detail->>'quarantineLocationId'=e.location_id::text
   AND d.branch_id IS NOT DISTINCT FROM v_branch;
 END IF;
 IF NOT FOUND OR v_remaining IS NULL OR v_remaining<p_qty
 THEN RAISE EXCEPTION 'G16_PCS_DISPOSAL_ORIGIN_EXHAUSTED' USING ERRCODE='23514'; END IF;
 UPDATE public.location_stock SET physical_base=physical_base-p_qty,revision=revision+1
 WHERE shop_id=p_shop AND location_id=p_location AND product_id=p_product AND revision=s.revision;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_PCS_DISPOSAL_LOCATION_RACE' USING ERRCODE='23514'; END IF;
 UPDATE public.catalog_products SET stock_on_hand=stock_on_hand-p_qty,updated_at=now()
 WHERE shop_id=p_shop AND id=p_product AND stock_on_hand=p.stock_on_hand AND reserved_pieces=p.reserved_pieces;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_PCS_DISPOSAL_GLOBAL_RACE' USING ERRCODE='23514'; END IF;
 INSERT INTO public.stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason,location_id)
 VALUES(p_shop,p_product,p_actor,'DAMAGE',-p_qty,p.stock_on_hand,p.stock_on_hand-p_qty,left('G16 quarantine disposal '||v_event||': '||p_evidence,300),p_location) RETURNING id INTO v_move;
 -- Existing finance sidecar must actually record the reduction. It currently
 -- deliberately marks manual loss unknown; no guessed cost or cash posting.
 IF NOT EXISTS(SELECT 1 FROM public.cogs_stock_events WHERE shop_id=p_shop AND stock_movement_id=v_move
   AND product_id=p_product AND physical_base=-p_qty AND on_hand_after=p.stock_on_hand-p_qty)
 OR NOT EXISTS(SELECT 1 FROM public.cogs_product_valuations WHERE shop_id=p_shop AND product_id=p_product AND on_hand_base=p.stock_on_hand-p_qty)
 THEN RAISE EXCEPTION 'G16_PCS_DISPOSAL_COST_EVIDENCE_REQUIRED' USING ERRCODE='23514'; END IF;
 INSERT INTO public.g16_pcs_quarantine_events(shop_id,id,product_id,source_location_id,destination_location_id,action,quantity_base,origin_hold_id,origin_transfer_event_id,actor_user_id,inspection_evidence,stock_movement_id,serial_unit_id)
 VALUES(p_shop,v_event,p_product,p_location,p_location,'DISPOSE',p_qty,p_hold,p_transfer,p_actor,btrim(p_evidence),v_move,p_unit);
 IF p_unit IS NOT NULL THEN
  UPDATE public.electronics_serial_units SET state='STOCK_DISPOSED' WHERE shop_id=p_shop AND id=p_unit AND state='AVAILABLE';
  IF NOT FOUND THEN RAISE EXCEPTION 'G16_STOCK_DISPOSAL_SERIAL_RACE' USING ERRCODE='23514'; END IF;
  INSERT INTO public.electronics_serial_events(shop_id,unit_id,event_type,actor_user_id,note,stock_disposal_id)
  VALUES(p_shop,p_unit,'STOCK_DISPOSED',p_actor,left(btrim(p_evidence),400),v_event);
  PERFORM public.g16_serial_assert_custody_conservation(p_shop,p_product);
 END IF;
 INSERT INTO public.location_stock_events(shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id)
 VALUES(p_shop,p_location,p_product,'ADJUST',v_event,s.physical_base,-p_qty,s.physical_base-p_qty,0,0,0,p_actor);
 RETURN jsonb_build_object('eventId',v_event,'action','DISPOSE','quantityBase',p_qty,'stockMovementId',v_move,'valuationStatus','REVIEW_REQUIRED','moneyPosted',false,'serialUnitId',p_unit);
END $f$;
ALTER FUNCTION public.g16_dispose_original_pcs_quarantine(uuid,uuid,text,uuid,uuid,bigint,bigint,uuid,uuid,text,uuid) OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.g16_dispose_original_pcs_quarantine(uuid,uuid,text,uuid,uuid,bigint,bigint,uuid,uuid,text,uuid) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
GRANT EXECUTE ON FUNCTION public.g16_dispose_original_pcs_quarantine(uuid,uuid,text,uuid,uuid,bigint,bigint,uuid,uuid,text,uuid) TO ozzyl_g16_executor;
CREATE OR REPLACE FUNCTION public.g16_dispose_original_pcs_quarantine(p_shop uuid,p_actor uuid,p_session text,p_product uuid,p_location uuid,p_revision bigint,p_qty bigint,p_hold uuid,p_transfer uuid,p_evidence text)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public AS $w$
 SELECT public.g16_dispose_original_pcs_quarantine(p_shop,p_actor,p_session,p_product,p_location,p_revision,p_qty,p_hold,p_transfer,p_evidence,NULL::uuid)
$w$;
