-- QA-only successor to A00 canonical 36-candidate sequence e845609e.
-- Retains B quarantine-release and supplier proof, D multi-location authority and C partial writer.
-- Replaces only the original single-location full-return entry point with per-line exact custody.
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

CREATE FUNCTION public.g16_restore_original_mixed_full_return(
 p_shop uuid,p_invoice uuid,p_return uuid,p_actor uuid,p_session text,p_epoch bigint,p_shift uuid,p_location uuid,p_received jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE i record; r record; l record; p record; s record; c record; v_branch uuid; v_refund record;
 v_physical bigint; v_reserved bigint; v_transit bigint; v_claimed bigint; v_qty bigint; v_restore bigint; v_total bigint; v_handed numeric; v_move uuid; v_result jsonb; v_restocks jsonb; v_effects jsonb; v_refund_branch uuid;
 v_serial boolean; v_packed boolean; v_serials text[]; v_chosen jsonb; v_unit record;
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 OR p_session IS NULL OR length(p_session)<16 THEN RAISE EXCEPTION 'G16_FULL_RETURN_PRINCIPAL_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,'OWNER',true);
 PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' AND epoch=p_epoch FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_FULL_RETURN_EPOCH_CHANGED' USING ERRCODE='42501'; END IF;
 SELECT * INTO i FROM public.invoices WHERE shop_id=p_shop AND id=p_invoice FOR UPDATE;
 IF NOT FOUND OR NOT i.tracked_order OR i.status<>'POSTED' OR i.delivery_stage NOT IN('PARTIAL','FULFILLED')
 OR i.total_minor<=0 OR i.paid_minor<0 OR i.paid_minor>i.total_minor OR i.issue_branch_id IS NULL
 THEN RAISE EXCEPTION 'G16_FULL_RETURN_ORDER_INVALID' USING ERRCODE='23514'; END IF;
 SELECT *,xmin::text AS row_xid INTO r FROM public.invoice_order_returns WHERE shop_id=p_shop AND invoice_id=p_invoice AND id=p_return;
 IF NOT FOUND OR r.actor_user_id<>p_actor OR r.row_xid<>pg_current_xact_id()::text
 OR r.scope<>'FULL_RETURN' OR r.credit_minor<>i.total_minor OR r.refund_minor<>i.paid_minor

 THEN RAISE EXCEPTION 'G16_FULL_RETURN_EVENT_UNPROVEN' USING ERRCODE='23514'; END IF;
 IF i.paid_minor>0 THEN
 SELECT *,xmin::text AS row_xid INTO v_refund FROM public.refund_records WHERE shop_id=p_shop AND invoice_id=p_invoice AND partial_return_id IS NULL;
 IF NOT FOUND OR v_refund.row_xid<>pg_current_xact_id()::text OR v_refund.actor_user_id<>p_actor
 OR v_refund.original_cashier_user_id<>i.cashier_user_id OR v_refund.amount_minor<>i.paid_minor
 OR v_refund.refund_branch_id IS NULL OR v_refund.method NOT IN('CASH','MANUAL_MOBILE','MANUAL_BANK')
 THEN RAISE EXCEPTION 'G16_FULL_RETURN_REFUND_UNPROVEN' USING ERRCODE='23514'; END IF;
 v_refund_branch:=v_refund.refund_branch_id;
 PERFORM public.g16_lock_active_branch(p_shop,v_refund.refund_branch_id,p_actor,'OWNER');
 IF (v_refund.method='CASH' AND (p_shift IS NULL OR NOT EXISTS(SELECT 1 FROM public.cash_shifts sh WHERE sh.shop_id=p_shop AND sh.id=p_shift AND sh.branch_id=v_refund.refund_branch_id AND sh.status='OPEN')))
 OR (v_refund.method<>'CASH' AND p_shift IS NOT NULL) THEN RAISE EXCEPTION 'G16_FULL_RETURN_SHIFT_SOURCE_INVALID' USING ERRCODE='23514'; END IF;
 ELSE
 IF p_shift IS NOT NULL THEN RAISE EXCEPTION 'G16_FULL_RETURN_SHIFT_SOURCE_INVALID' USING ERRCODE='23514'; END IF;
 END IF;
 IF (SELECT count(*) FROM public.refund_records WHERE shop_id=p_shop AND invoice_id=p_invoice)<>(CASE WHEN i.paid_minor>0 THEN 1 ELSE 0 END)
 OR (SELECT COALESCE(sum(amount_minor),0) FROM public.invoice_payments WHERE shop_id=p_shop AND invoice_id=p_invoice)<>i.paid_minor
 OR EXISTS(SELECT 1 FROM public.invoice_payments WHERE shop_id=p_shop AND invoice_id=p_invoice AND collected_branch_id IS NULL)

 OR EXISTS(SELECT 1 FROM public.invoice_order_partial_returns WHERE shop_id=p_shop AND invoice_id=p_invoice)
 OR EXISTS(SELECT 1 FROM public.stock_movements m JOIN public.invoice_lines x ON x.shop_id=m.shop_id AND x.id=m.invoice_line_id WHERE x.shop_id=p_shop AND x.invoice_id=p_invoice AND m.kind<>'SALE')
 OR (SELECT COALESCE(sum(total_minor),0) FROM public.invoice_lines WHERE shop_id=p_shop AND invoice_id=p_invoice)-i.discount_minor<>i.total_minor
 THEN RAISE EXCEPTION 'G16_FULL_RETURN_HISTORY_MISMATCH' USING ERRCODE='23514'; END IF;
 IF p_location IS NULL OR p_received IS NULL OR jsonb_typeof(p_received)<>'array' OR jsonb_array_length(p_received)<1 OR jsonb_array_length(p_received)>50
 OR (SELECT count(*) FROM jsonb_array_elements(p_received) e)<>(SELECT count(DISTINCT e->>'invoiceLineId') FROM jsonb_array_elements(p_received) e)
 OR EXISTS(SELECT 1 FROM public.invoice_order_return_lines WHERE shop_id=p_shop AND return_id=p_return)
 OR (SELECT count(*) FROM public.invoice_lines WHERE shop_id=p_shop AND invoice_id=p_invoice AND delivered_quantity>0)<>jsonb_array_length(p_received)
 THEN RAISE EXCEPTION 'G16_FULL_RETURN_LINES_UNPROVEN' USING ERRCODE='23514'; END IF;
 FOR l IN SELECT * FROM public.invoice_lines WHERE shop_id=p_shop AND invoice_id=p_invoice ORDER BY product_id,id FOR UPDATE LOOP
  IF l.requires_delivery IS DISTINCT FROM true OR l.unit_code<>'PCS' OR l.product_id IS NULL OR l.source_location_id IS DISTINCT FROM p_location
  OR l.bundle_base_factor IS NOT NULL OR l.scale_base_units IS NOT NULL
  OR (l.selling_unit_id IS NULL)<>(l.selling_factor IS NULL)
  OR (l.selling_unit_id IS NULL)<>(l.base_stock_units IS NULL)
  OR l.delivered_quantity<0 OR l.delivered_quantity>l.quantity
  OR (l.quantity*COALESCE(l.selling_factor,1))<>trunc(l.quantity*COALESCE(l.selling_factor,1))
  OR (l.delivered_quantity*COALESCE(l.selling_factor,1))<>trunc(l.delivered_quantity*COALESCE(l.selling_factor,1))
  OR l.quantity*COALESCE(l.selling_factor,1) NOT BETWEEN 1 AND 1000000000
  OR (l.selling_unit_id IS NOT NULL AND l.base_stock_units IS DISTINCT FROM l.quantity*COALESCE(l.selling_factor,1))
  THEN RAISE EXCEPTION 'G16_FULL_RETURN_LINE_MISMATCH' USING ERRCODE='23514'; END IF;
  v_total:=l.quantity*COALESCE(l.selling_factor,1);
  v_restore:=l.delivered_quantity*COALESCE(l.selling_factor,1);
  v_qty:=l.reserved_pieces;
  IF v_qty<0 OR v_qty+v_restore<>v_total
  OR (v_restore>0 AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(p_received) e WHERE e->>'invoiceLineId'=l.id::text AND e->'inspected'='true'::jsonb AND (e->>'quantity')::numeric=l.delivered_quantity ))
  THEN RAISE EXCEPTION 'G16_FULL_RETURN_RECEIPT_MISMATCH' USING ERRCODE='23514'; END IF;
  SELECT COALESCE(sum(h.quantity),0) INTO v_handed FROM public.invoice_handover_lines h WHERE h.shop_id=p_shop AND h.invoice_id=p_invoice AND h.invoice_line_id=l.id;
  IF v_handed<>l.delivered_quantity OR (SELECT COALESCE(sum(-m.delta_pieces),0) FROM public.stock_movements m WHERE m.shop_id=p_shop AND m.invoice_line_id=l.id AND m.kind='SALE')<>v_restore
  OR EXISTS(SELECT 1 FROM public.invoice_handover_lines hl
    LEFT JOIN public.invoice_handovers h ON h.shop_id=hl.shop_id AND h.id=hl.handover_id AND h.invoice_id=p_invoice
    LEFT JOIN public.stock_movements m ON m.shop_id=hl.shop_id AND m.handover_line_id=hl.id AND m.invoice_line_id=l.id AND m.kind='SALE'
    LEFT JOIN public.location_stock_events e ON e.shop_id=hl.shop_id AND e.source_kind='HANDOVER' AND e.source_id=hl.id AND e.location_id=p_location AND e.product_id=l.product_id
    WHERE hl.shop_id=p_shop AND hl.invoice_id=p_invoice AND hl.invoice_line_id=l.id
      AND (h.id IS NULL OR h.handover_branch_id IS DISTINCT FROM i.issue_branch_id OR m.id IS NULL OR m.product_id IS DISTINCT FROM l.product_id OR m.location_id IS DISTINCT FROM p_location
      OR m.delta_pieces IS DISTINCT FROM -(hl.quantity*COALESCE(l.selling_factor,1)) OR e.id IS NULL
      OR e.actor_user_id IS DISTINCT FROM h.actor_user_id OR m.actor_user_id IS DISTINCT FROM h.actor_user_id
      OR e.delta_physical_base IS DISTINCT FROM m.delta_pieces OR e.delta_reserved_base IS DISTINCT FROM m.delta_pieces))
  OR EXISTS(SELECT 1 FROM public.stock_movements m WHERE m.shop_id=p_shop AND m.invoice_line_id=l.id AND m.kind='SALE'
    AND NOT EXISTS(SELECT 1 FROM public.invoice_handover_lines hl WHERE hl.shop_id=p_shop AND hl.invoice_id=p_invoice AND hl.invoice_line_id=l.id AND hl.id=m.handover_line_id))
  THEN RAISE EXCEPTION 'G16_FULL_RETURN_ORIGINAL_SALE_MISMATCH' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM public.location_stock_events e WHERE e.shop_id=p_shop AND e.product_id=l.product_id AND e.location_id=p_location AND e.source_kind='RELEASE' AND e.source_id=l.id)
  OR NOT EXISTS(SELECT 1 FROM public.location_stock_events e WHERE e.shop_id=p_shop AND e.product_id=l.product_id AND e.location_id=p_location AND e.source_kind='RESERVE' AND e.source_id=l.id AND e.delta_reserved_base=v_total)
  THEN RAISE EXCEPTION 'G16_FULL_RETURN_RESERVATION_HISTORY_MISMATCH' USING ERRCODE='23514'; END IF;
  SELECT id,active,track_stock,unit_code,stock_on_hand,reserved_pieces INTO p FROM public.catalog_products WHERE shop_id=p_shop AND id=l.product_id FOR UPDATE;
  IF NOT FOUND OR NOT p.active OR NOT p.track_stock OR p.unit_code<>'PCS' OR p.reserved_pieces<v_qty
  THEN RAISE EXCEPTION 'G16_FULL_RETURN_PRODUCT_INVALID' USING ERRCODE='23514'; END IF;
  v_serial:=EXISTS(SELECT 1 FROM public.electronics_product_profiles WHERE shop_id=p_shop AND product_id=p.id AND serial_tracking_enabled);
  IF (NOT v_serial AND EXISTS(SELECT 1 FROM public.electronics_serial_units WHERE shop_id=p_shop AND product_id=p.id))
  OR EXISTS(SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=p_shop AND product_id=p.id)
  OR EXISTS(SELECT 1 FROM public.product_pack_allocations WHERE shop_id=p_shop AND product_id=p.id)
  THEN RAISE EXCEPTION 'G16_FULL_RETURN_SPECIAL_CUSTODY_REQUIRED' USING ERRCODE='23514'; END IF;
  SELECT e INTO v_chosen FROM jsonb_array_elements(p_received) e WHERE e->>'invoiceLineId'=l.id::text;
  v_packed:=EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups g WHERE g.shop_id=p_shop AND g.invoice_line_id=l.id);
  IF v_serial THEN
    IF v_packed THEN
      PERFORM public.g16_pin_inspected_sealed_return(p_shop,p_invoice,p_return,l.id,p_actor,p_location,p_received,v_restore,v_qty);
      SELECT COALESCE(array_agg(u.serial_key ORDER BY u.serial_key),ARRAY[]::text[]) INTO v_serials
      FROM public.electronics_serial_pack_return_inspections pi JOIN public.electronics_serial_pack_invoice_groups g ON g.shop_id=pi.shop_id AND g.invoice_line_id=pi.invoice_line_id AND g.container_id=pi.container_id
      JOIN public.electronics_serial_units u ON u.shop_id=g.shop_id AND u.id=ANY(g.unit_ids) AND u.product_id=g.product_id
      WHERE pi.shop_id=p_shop AND pi.return_id=p_return AND pi.invoice_line_id=l.id;
    ELSE
    IF COALESCE(v_chosen,'{}'::jsonb) ?| ARRAY['physicalPackIds','intactSealsInspected'] THEN RAISE EXCEPTION 'SERIAL_PACK_RETURN_UNTRACKED_LINE' USING ERRCODE='23514'; END IF;
    IF COALESCE(l.selling_factor,1)<>1 OR v_total>500 OR (v_restore>0 AND (
        NOT (COALESCE(v_chosen,'{}'::jsonb) ? 'serialNumbers') OR jsonb_typeof(v_chosen->'serialNumbers') IS DISTINCT FROM 'array'))
    THEN RAISE EXCEPTION 'G16_SERIAL_FULL_RETURN_EXACT_IDENTITIES_REQUIRED' USING ERRCODE='23514'; END IF;
    SELECT COALESCE(array_agg(upper(btrim(x)) ORDER BY upper(btrim(x))),ARRAY[]::text[])
      INTO v_serials FROM jsonb_array_elements_text(COALESCE(v_chosen->'serialNumbers','[]'::jsonb)) x;
    END IF;
    IF cardinality(v_serials)<>v_restore OR cardinality(v_serials)<>(SELECT count(DISTINCT x) FROM unnest(v_serials) x)
      OR (SELECT count(*) FROM public.electronics_serial_units u WHERE u.shop_id=p_shop
          AND u.product_id=p.id AND u.invoice_line_id=l.id AND u.state='DELIVERED')<>v_restore
      OR (SELECT count(*) FROM public.electronics_serial_units u WHERE u.shop_id=p_shop
          AND u.product_id=p.id AND u.invoice_line_id=l.id AND u.state='ALLOCATED')<>v_qty
      OR (SELECT count(*) FROM public.electronics_serial_units u JOIN public.electronics_serial_pack_memberships m
          ON m.shop_id=u.shop_id AND m.unit_id=u.id AND m.product_id=u.product_id AND m.receipt_line_id=u.receipt_line_id
          WHERE u.shop_id=p_shop AND u.product_id=p.id AND u.invoice_line_id=l.id
            AND ((u.state='DELIVERED' AND u.serial_key=ANY(v_serials)
              AND EXISTS(SELECT 1 FROM public.invoice_handover_lines h WHERE h.shop_id=p_shop AND h.invoice_line_id=l.id
                AND h.invoice_id=p_invoice AND h.id=u.handover_line_id)
              AND EXISTS(SELECT 1 FROM public.electronics_serial_events ev WHERE ev.shop_id=u.shop_id AND ev.unit_id=u.id
                AND ev.invoice_line_id=l.id AND ev.handover_line_id=u.handover_line_id AND ev.event_type='DELIVERED'))
              OR (u.state='ALLOCATED' AND u.handover_line_id IS NULL))
            AND ((NOT v_packed AND m.box_id IS NULL) OR (v_packed AND u.custody_phase='ORIGIN' AND EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups g WHERE g.shop_id=m.shop_id AND g.invoice_line_id=l.id AND g.product_id=m.product_id AND g.location_id=m.location_id AND m.unit_id=ANY(g.unit_ids) AND m.box_id=ANY(g.box_ids)))) AND u.custody_phase IN('ORIGIN','AT_LOCATION')
            AND COALESCE(u.custody_location_id,m.location_id)=p_location)<>v_total
    THEN RAISE EXCEPTION 'G16_SERIAL_FULL_RETURN_EXACT_IDENTITIES_MISMATCH' USING ERRCODE='23514'; END IF;
    PERFORM public.g16_serial_assert_custody_conservation(p_shop,p.id);
  ELSIF v_packed OR COALESCE(v_chosen,'{}'::jsonb) ?| ARRAY['serialNumbers','physicalPackIds','intactSealsInspected'] THEN
    RAISE EXCEPTION 'G16_SERIAL_FULL_RETURN_UNTRACKED_IDENTITIES' USING ERRCODE='23514';
  END IF;
  SELECT branch_id INTO v_branch FROM public.inventory_locations WHERE shop_id=p_shop AND id=l.source_location_id AND active AND kind='SALEABLE' FOR SHARE;
  IF NOT FOUND OR v_branch IS DISTINCT FROM i.issue_branch_id THEN RAISE EXCEPTION 'G16_FULL_RETURN_LOCATION_INVALID' USING ERRCODE='23514'; END IF;
  PERFORM public.g16_lock_active_branch(p_shop,v_branch,p_actor,'OWNER');
  SELECT physical_base,reserved_base,revision INTO s FROM public.location_stock WHERE shop_id=p_shop AND product_id=p.id AND location_id=l.source_location_id FOR UPDATE;
  IF NOT FOUND OR s.reserved_base<v_qty THEN RAISE EXCEPTION 'G16_FULL_RETURN_STOCK_UNPROVEN' USING ERRCODE='23514'; END IF;
  SELECT * INTO c FROM public.line_location_reservations WHERE shop_id=p_shop AND invoice_line_id=l.id FOR UPDATE;
  IF (v_qty>0 AND (NOT FOUND OR c.invoice_id<>p_invoice OR c.product_id<>p.id OR c.source_location_id<>p_location OR c.reserved_base<>v_qty))
    OR (v_qty=0 AND FOUND)
  THEN RAISE EXCEPTION 'G16_FULL_RETURN_CLAIM_MISMATCH' USING ERRCODE='23514'; END IF;
  SELECT COALESCE(sum(physical_base),0),COALESCE(sum(reserved_base),0) INTO v_physical,v_reserved FROM public.location_stock WHERE shop_id=p_shop AND product_id=p.id;
  SELECT COALESCE(sum(dispatched_base-accepted_base-quarantined_base-lost_base-return_received_base),0) INTO v_transit FROM public.branch_transfer_lines WHERE shop_id=p_shop AND product_id=p.id;
  SELECT COALESCE(sum(reserved_base),0) INTO v_claimed FROM public.line_location_reservations WHERE shop_id=p_shop AND product_id=p.id;
  IF v_transit<0 OR v_physical+v_transit<>p.stock_on_hand OR v_reserved<>p.reserved_pieces OR v_claimed<>p.reserved_pieces
  THEN RAISE EXCEPTION 'G16_FULL_RETURN_CONSERVATION_MISMATCH' USING ERRCODE='23514'; END IF;
  IF p.stock_on_hand+v_restore>1000000000 THEN RAISE EXCEPTION 'G16_FULL_RETURN_STOCK_OVERFLOW' USING ERRCODE='23514'; END IF;
  INSERT INTO public.invoice_order_return_lines(shop_id,return_id,invoice_id,invoice_line_id,quantity,released_pieces,physical_restocked_pieces)
    VALUES(p_shop,p_return,p_invoice,l.id,l.quantity,v_qty,v_restore);
  UPDATE public.location_stock SET reserved_base=reserved_base-v_qty,physical_base=physical_base+v_restore,revision=revision+1 WHERE shop_id=p_shop AND product_id=p.id AND location_id=p_location AND revision=s.revision;
  IF NOT FOUND THEN RAISE EXCEPTION 'G16_FULL_RETURN_LOCATION_RACE' USING ERRCODE='23514'; END IF;
  UPDATE public.catalog_products SET reserved_pieces=reserved_pieces-v_qty,stock_on_hand=stock_on_hand+v_restore,updated_at=now() WHERE shop_id=p_shop AND id=p.id AND reserved_pieces=p.reserved_pieces;
  IF NOT FOUND THEN RAISE EXCEPTION 'G16_FULL_RETURN_GLOBAL_RACE' USING ERRCODE='23514'; END IF;
  IF v_qty>0 THEN
    UPDATE public.invoice_lines SET reserved_pieces=0 WHERE shop_id=p_shop AND id=l.id AND reserved_pieces=v_qty;
    IF NOT FOUND THEN RAISE EXCEPTION 'G16_FULL_RETURN_LINE_RACE' USING ERRCODE='23514'; END IF;
    DELETE FROM public.line_location_reservations WHERE shop_id=p_shop AND invoice_line_id=l.id AND reserved_base=v_qty;
    IF NOT FOUND THEN RAISE EXCEPTION 'G16_FULL_RETURN_CLAIM_RACE' USING ERRCODE='23514'; END IF;
    INSERT INTO public.location_stock_events(shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id)
    VALUES(p_shop,p_location,p.id,'RELEASE',l.id,s.physical_base,0,s.physical_base,s.reserved_base,-v_qty,s.reserved_base-v_qty,p_actor);
  END IF;
  IF v_restore>0 THEN
    INSERT INTO public.stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason,invoice_line_id,order_return_id,location_id)
      VALUES(p_shop,p.id,p_actor,'RETURN',v_restore,p.stock_on_hand,p.stock_on_hand+v_restore,'Original inspected tracked return',l.id,p_return,p_location) RETURNING id INTO v_move;
    INSERT INTO public.location_stock_events(shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id)
      VALUES(p_shop,p_location,p.id,'RETURN',v_move,s.physical_base,v_restore,s.physical_base+v_restore,s.reserved_base-v_qty,0,s.reserved_base-v_qty,p_actor);
  END IF;
  IF v_serial THEN
   FOR v_unit IN SELECT id,state,handover_line_id FROM public.electronics_serial_units
       WHERE shop_id=p_shop AND product_id=p.id AND invoice_line_id=l.id AND state IN('AVAILABLE','ALLOCATED','DELIVERED')
       ORDER BY id FOR UPDATE LOOP
    IF v_unit.state='ALLOCATED' THEN
     UPDATE public.electronics_serial_units SET state='AVAILABLE',invoice_line_id=NULL,handover_line_id=NULL
      WHERE shop_id=p_shop AND id=v_unit.id AND state='ALLOCATED' AND invoice_line_id=l.id;
     IF NOT FOUND THEN RAISE EXCEPTION 'G16_SERIAL_FULL_RETURN_RELEASE_RACE' USING ERRCODE='23514'; END IF;
     INSERT INTO public.electronics_serial_events(shop_id,unit_id,event_type,invoice_line_id,actor_user_id,note,order_return_id)
      VALUES(p_shop,v_unit.id,'RELEASED',l.id,p_actor,'Original full order reservation release',p_return);
    ELSIF v_unit.state='DELIVERED' THEN
     UPDATE public.electronics_serial_units SET state='RETURN_QUARANTINE'
      WHERE shop_id=p_shop AND id=v_unit.id AND state='DELIVERED' AND invoice_line_id=l.id AND serial_key=ANY(v_serials);
     IF NOT FOUND THEN RAISE EXCEPTION 'G16_SERIAL_FULL_RETURN_RECEIPT_RACE' USING ERRCODE='23514'; END IF;
     INSERT INTO public.electronics_serial_events(shop_id,unit_id,event_type,invoice_line_id,handover_line_id,actor_user_id,note,order_return_id)
      VALUES(p_shop,v_unit.id,'RETURNED',l.id,v_unit.handover_line_id,p_actor,'Exact inspected original full return receipt',p_return);
     UPDATE public.electronics_serial_units SET state='AVAILABLE',invoice_line_id=NULL,handover_line_id=NULL
      WHERE shop_id=p_shop AND id=v_unit.id AND state='RETURN_QUARANTINE' AND invoice_line_id=l.id;
     IF NOT FOUND THEN RAISE EXCEPTION 'G16_SERIAL_FULL_RETURN_RESTOCK_RACE' USING ERRCODE='23514'; END IF;
     INSERT INTO public.electronics_serial_events(shop_id,unit_id,event_type,invoice_line_id,actor_user_id,note,order_return_id)
      VALUES(p_shop,v_unit.id,'RESTOCKED',l.id,p_actor,'Original receiving shelf inspected saleable',p_return);
    ELSE RAISE EXCEPTION 'G16_SERIAL_FULL_RETURN_INVALID_STATE' USING ERRCODE='23514';
    END IF;
   END LOOP;
   PERFORM public.g16_serial_assert_custody_conservation(p_shop,p.id);
  END IF;
 END LOOP;
 UPDATE public.invoices SET status='REFUNDED',delivery_stage='CANCELLED',updated_at=now() WHERE shop_id=p_shop AND id=p_invoice AND status='POSTED';
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_FULL_RETURN_ORDER_RACE' USING ERRCODE='23514'; END IF;
 SELECT COALESCE(jsonb_agg(jsonb_build_object('productId',product_id,'pieces',released) ORDER BY product_id) FILTER(WHERE released>0),'[]'::jsonb),
        COALESCE(jsonb_agg(jsonb_build_object('productId',product_id,'pieces',restored) ORDER BY product_id) FILTER(WHERE restored>0),'[]'::jsonb)
 INTO v_result,v_restocks FROM (SELECT x.product_id,sum(t.released_pieces)::bigint released,sum(t.physical_restocked_pieces)::bigint restored FROM public.invoice_order_return_lines t JOIN public.invoice_lines x ON x.shop_id=t.shop_id AND x.id=t.invoice_line_id
 WHERE t.shop_id=p_shop AND t.return_id=p_return GROUP BY x.product_id) grouped;
 SELECT jsonb_agg(jsonb_build_object('invoiceLineId',invoice_line_id,'releasedPieces',released_pieces,'restockedPieces',physical_restocked_pieces) ORDER BY invoice_line_id)
 INTO v_effects FROM public.invoice_order_return_lines WHERE shop_id=p_shop AND return_id=p_return;
 RETURN jsonb_build_object('releasedByProduct',v_result,'restockedByProduct',v_restocks,'effects',v_effects,'refundBranchId',v_refund_branch,'returnLocationId',p_location);
END $f$;
ALTER FUNCTION public.g16_restore_original_mixed_full_return(uuid,uuid,uuid,uuid,text,bigint,uuid,uuid,jsonb) OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.g16_restore_original_mixed_full_return(uuid,uuid,uuid,uuid,text,bigint,uuid,uuid,jsonb) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
CREATE OR REPLACE FUNCTION public.g16_restore_original_full_tracked_return(
 p_shop uuid,p_invoice uuid,p_return uuid,p_actor uuid,p_session text,p_epoch bigint,p_shift uuid,p_location uuid,p_received jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $dispatch$
BEGIN
 RETURN public.g16_restore_original_mixed_full_return(p_shop,p_invoice,p_return,p_actor,p_session,p_epoch,p_shift,p_location,p_received);
END $dispatch$;
REVOKE ALL ON FUNCTION public.g16_restore_original_full_tracked_return(uuid,uuid,uuid,uuid,text,bigint,uuid,uuid,jsonb) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
ALTER FUNCTION public.g16_restore_original_full_tracked_return(uuid,uuid,uuid,uuid,text,bigint,uuid,uuid,jsonb) OWNER TO ozzyl_g16_bill_poster;
GRANT EXECUTE ON FUNCTION public.g16_restore_original_full_tracked_return(uuid,uuid,uuid,uuid,text,bigint,uuid,uuid,jsonb) TO ozzyl_app;

CREATE OR REPLACE FUNCTION public.electronics_pack_sale_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $sale$
BEGIN
 IF OLD.state IS DISTINCT FROM NEW.state AND EXISTS(
    SELECT 1 FROM public.electronics_serial_pack_memberships m
      WHERE m.shop_id=OLD.shop_id AND m.unit_id=OLD.id AND m.box_id IS NOT NULL)
 THEN
   IF current_user='ozzyl_g16_bill_poster' AND ((OLD.state='DELIVERED' AND NEW.state='RETURN_QUARANTINE'
         AND (NEW.invoice_line_id,NEW.handover_line_id) IS NOT DISTINCT FROM (OLD.invoice_line_id,OLD.handover_line_id))
       OR (OLD.state='RETURN_QUARANTINE' AND NEW.state='AVAILABLE' AND NEW.invoice_line_id IS NULL AND NEW.handover_line_id IS NULL)) AND EXISTS(SELECT 1 FROM public.electronics_serial_pack_return_inspections r
      JOIN public.electronics_serial_pack_invoice_groups g ON g.shop_id=r.shop_id AND g.invoice_line_id=r.invoice_line_id AND g.container_id=r.container_id
      JOIN public.stock_movements s ON s.shop_id=r.shop_id AND s.order_return_id=r.return_id AND s.invoice_line_id=r.invoice_line_id AND s.kind='RETURN'
      JOIN public.location_stock_events e ON e.shop_id=s.shop_id AND e.source_kind='RETURN' AND e.source_id=s.id AND e.product_id=g.product_id AND e.location_id=g.location_id
      WHERE r.shop_id=NEW.shop_id AND r.invoice_line_id=OLD.invoice_line_id AND NEW.id=ANY(g.unit_ids)
        AND g.product_id=NEW.product_id AND r.actor_user_id=e.actor_user_id AND s.actor_user_id=r.actor_user_id
        AND r.xmin::text=pg_current_xact_id()::text AND s.xmin::text=pg_current_xact_id()::text AND e.xmin::text=pg_current_xact_id()::text) THEN RETURN NEW; END IF;
   IF NOT EXISTS(SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE')
      OR NOT ((OLD.state='AVAILABLE' AND NEW.state IN ('ALLOCATED','DELIVERED') AND NEW.invoice_line_id IS NOT NULL)
           OR (OLD.state='ALLOCATED' AND NEW.state='DELIVERED' AND NEW.invoice_line_id=OLD.invoice_line_id)
           OR (OLD.state='ALLOCATED' AND NEW.state='AVAILABLE' AND NEW.invoice_line_id IS NULL))
      OR NOT EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups g
         JOIN public.electronics_serial_pack_memberships m ON m.shop_id=g.shop_id
           AND m.product_id=g.product_id AND m.location_id=g.location_id
           AND m.unit_id=NEW.id AND m.box_id=ANY(g.box_ids)
         WHERE g.shop_id=NEW.shop_id AND g.invoice_line_id=COALESCE(NEW.invoice_line_id,OLD.invoice_line_id)
           AND g.product_id=NEW.product_id AND NEW.id=ANY(g.unit_ids)
           AND (OLD.state<>'AVAILABLE' OR g.xmin::text=pg_current_xact_id()::text))
   THEN RAISE EXCEPTION 'SERIAL_SEALED_PIECE_NOT_SALEABLE' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $sale$;

-- QA only. After combined sealed/loose full return derivative. No new external functions.
CREATE OR REPLACE FUNCTION public.g16_serial_full_return_history_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $guard$
BEGIN
 IF NEW.order_return_id IS NOT NULL AND (
  session_user<>'ozzyl_app' OR current_user<>'ozzyl_g16_bill_poster' OR NOT EXISTS(
   SELECT 1 FROM public.invoice_order_return_lines l
   JOIN public.invoice_order_returns r ON r.shop_id=l.shop_id AND r.id=l.return_id AND r.invoice_id=l.invoice_id
   WHERE l.shop_id=NEW.shop_id AND l.return_id=NEW.order_return_id AND l.invoice_line_id=NEW.invoice_line_id
     AND (r.scope='FULL_RETURN' OR (r.scope='FULL_UNDELIVERED' AND NEW.event_type='RELEASED' AND l.physical_restocked_pieces=0 AND l.released_pieces>0)) AND r.actor_user_id=NEW.actor_user_id
     AND l.xmin::text=pg_current_xact_id()::text AND r.xmin::text=pg_current_xact_id()::text))
 THEN RAISE EXCEPTION 'G16_SERIAL_RETURN_HISTORY_RESTRICTED' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $guard$;
REVOKE ALL ON FUNCTION public.g16_serial_full_return_history_guard() FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
CREATE OR REPLACE FUNCTION public.g16_release_original_paid_unhanded_return(
 p_shop uuid,p_invoice uuid,p_return uuid,p_actor uuid,p_session text,p_epoch bigint,p_shift uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE i record; r record; l record; p record; s record; c record; v_branch uuid; v_refund record;
 v_physical bigint; v_reserved bigint; v_transit bigint; v_claimed bigint; v_qty bigint; v_result jsonb; v_serial boolean; v_packed boolean; v_unit record; v_released bigint;
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 OR p_session IS NULL OR length(p_session)<16 THEN RAISE EXCEPTION 'G16_PAID_RETURN_PRINCIPAL_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,'OWNER',true);
 PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' AND epoch=p_epoch FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_PAID_RETURN_EPOCH_CHANGED' USING ERRCODE='42501'; END IF;
 SELECT * INTO i FROM public.invoices WHERE shop_id=p_shop AND id=p_invoice FOR UPDATE;
 IF NOT FOUND OR NOT i.tracked_order OR i.status<>'POSTED' OR i.delivery_stage NOT IN('PENDING','READY')
 OR i.total_minor<=0 OR i.paid_minor<=0 OR i.paid_minor>i.total_minor OR i.issue_branch_id IS NULL
 THEN RAISE EXCEPTION 'G16_PAID_RETURN_ORDER_INVALID' USING ERRCODE='23514'; END IF;
 SELECT *,xmin::text AS row_xid INTO r FROM public.invoice_order_returns WHERE shop_id=p_shop AND invoice_id=p_invoice AND id=p_return;
 IF NOT FOUND OR r.actor_user_id<>p_actor OR r.row_xid<>pg_current_xact_id()::text
 OR r.scope NOT IN('FULL_UNDELIVERED','FULL_RETURN') OR r.credit_minor<>i.total_minor OR r.refund_minor<>i.paid_minor
 OR (r.scope='FULL_UNDELIVERED' AND i.paid_minor<>i.total_minor)
 THEN RAISE EXCEPTION 'G16_PAID_RETURN_EVENT_UNPROVEN' USING ERRCODE='23514'; END IF;
 SELECT *,xmin::text AS row_xid INTO v_refund FROM public.refund_records WHERE shop_id=p_shop AND invoice_id=p_invoice AND partial_return_id IS NULL;
 IF NOT FOUND OR v_refund.row_xid<>pg_current_xact_id()::text OR v_refund.actor_user_id<>p_actor
 OR v_refund.original_cashier_user_id<>i.cashier_user_id OR v_refund.amount_minor<>i.paid_minor
 OR v_refund.refund_branch_id IS NULL OR v_refund.method NOT IN('CASH','MANUAL_MOBILE','MANUAL_BANK')
 THEN RAISE EXCEPTION 'G16_PAID_RETURN_REFUND_UNPROVEN' USING ERRCODE='23514'; END IF;
 PERFORM public.g16_lock_active_branch(p_shop,v_refund.refund_branch_id,p_actor,'OWNER');
 IF (v_refund.method='CASH' AND (p_shift IS NULL OR NOT EXISTS(SELECT 1 FROM public.cash_shifts sh WHERE sh.shop_id=p_shop AND sh.id=p_shift AND sh.branch_id=v_refund.refund_branch_id AND sh.status='OPEN')))
 OR (v_refund.method<>'CASH' AND p_shift IS NOT NULL) THEN RAISE EXCEPTION 'G16_PAID_RETURN_SHIFT_SOURCE_INVALID' USING ERRCODE='23514'; END IF;
 IF (SELECT count(*) FROM public.refund_records WHERE shop_id=p_shop AND invoice_id=p_invoice)<>1
 OR (SELECT COALESCE(sum(amount_minor),0) FROM public.invoice_payments WHERE shop_id=p_shop AND invoice_id=p_invoice)<>i.paid_minor
 OR EXISTS(SELECT 1 FROM public.invoice_payments WHERE shop_id=p_shop AND invoice_id=p_invoice AND collected_branch_id IS NULL)
 OR EXISTS(SELECT 1 FROM public.invoice_handovers WHERE shop_id=p_shop AND invoice_id=p_invoice)
 OR EXISTS(SELECT 1 FROM public.invoice_order_partial_returns WHERE shop_id=p_shop AND invoice_id=p_invoice)
 OR EXISTS(SELECT 1 FROM public.stock_movements m JOIN public.invoice_lines x ON x.shop_id=m.shop_id AND x.id=m.invoice_line_id WHERE x.shop_id=p_shop AND x.invoice_id=p_invoice)
 OR (SELECT COALESCE(sum(total_minor),0) FROM public.invoice_lines WHERE shop_id=p_shop AND invoice_id=p_invoice)-i.discount_minor<>i.total_minor
 THEN RAISE EXCEPTION 'G16_PAID_RETURN_HISTORY_MISMATCH' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.invoice_lines WHERE shop_id=p_shop AND invoice_id=p_invoice)
 OR (SELECT count(*) FROM public.invoice_lines WHERE shop_id=p_shop AND invoice_id=p_invoice)<>(SELECT count(*) FROM public.invoice_order_return_lines WHERE shop_id=p_shop AND return_id=p_return)
 THEN RAISE EXCEPTION 'G16_PAID_RETURN_LINES_UNPROVEN' USING ERRCODE='23514'; END IF;
 FOR l IN SELECT * FROM public.invoice_lines WHERE shop_id=p_shop AND invoice_id=p_invoice ORDER BY product_id,id FOR UPDATE LOOP
  IF NOT l.requires_delivery OR l.delivered_quantity<>0 OR l.unit_code<>'PCS' OR l.product_id IS NULL OR l.source_location_id IS NULL
  OR l.bundle_base_factor IS NOT NULL OR l.scale_base_units IS NOT NULL
  OR l.reserved_pieces<=0 OR l.quantity*COALESCE(l.selling_factor,1)<>l.reserved_pieces
  OR NOT EXISTS(SELECT 1 FROM public.invoice_order_return_lines x WHERE x.shop_id=p_shop AND x.return_id=p_return AND x.invoice_line_id=l.id
     AND x.quantity=l.quantity AND x.released_pieces=l.reserved_pieces AND x.physical_restocked_pieces=0 AND x.xmin::text=pg_current_xact_id()::text)
  THEN RAISE EXCEPTION 'G16_PAID_RETURN_LINE_MISMATCH' USING ERRCODE='23514'; END IF;
  v_qty:=l.reserved_pieces;
  SELECT id,active,track_stock,unit_code,stock_on_hand,reserved_pieces INTO p FROM public.catalog_products WHERE shop_id=p_shop AND id=l.product_id FOR UPDATE;
  IF NOT FOUND OR NOT p.active OR NOT p.track_stock OR p.unit_code<>'PCS' OR p.reserved_pieces<v_qty
  THEN RAISE EXCEPTION 'G16_PAID_RETURN_PRODUCT_INVALID' USING ERRCODE='23514'; END IF;
  v_serial:=EXISTS(SELECT 1 FROM public.electronics_product_profiles WHERE shop_id=p_shop AND product_id=p.id AND serial_tracking_enabled);
  v_packed:=EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups g WHERE g.shop_id=p_shop AND g.invoice_line_id=l.id);
  IF NOT v_serial AND (v_packed OR EXISTS(SELECT 1 FROM public.electronics_serial_units WHERE shop_id=p_shop AND product_id=p.id))
  THEN RAISE EXCEPTION 'SERIAL_PAID_RETURN_PROFILE_MISMATCH' USING ERRCODE='23514'; END IF;
  IF v_serial THEN
    IF v_packed THEN
      PERFORM public.g16_pin_inspected_sealed_return(p_shop,p_invoice,p_return,l.id,p_actor,l.source_location_id,'[]'::jsonb,0,v_qty);
    ELSE
      IF COALESCE(l.selling_factor,1)<>1 OR v_qty>500 OR
       (SELECT count(*) FROM public.electronics_serial_units u JOIN public.electronics_serial_pack_memberships m
         ON m.shop_id=u.shop_id AND m.unit_id=u.id AND m.product_id=u.product_id AND m.receipt_line_id=u.receipt_line_id
         WHERE u.shop_id=p_shop AND u.product_id=p.id AND u.invoice_line_id=l.id AND u.state='ALLOCATED' AND u.handover_line_id IS NULL
          AND m.box_id IS NULL AND u.custody_phase IN('ORIGIN','AT_LOCATION') AND COALESCE(u.custody_location_id,m.location_id)=l.source_location_id)<>v_qty
       OR (SELECT count(*) FROM public.electronics_serial_units u WHERE u.shop_id=p_shop AND u.invoice_line_id=l.id)<>v_qty
      THEN RAISE EXCEPTION 'SERIAL_PAID_RETURN_EXACT_RESERVATION_REQUIRED' USING ERRCODE='23514'; END IF;
    END IF;
    PERFORM public.g16_serial_assert_custody_conservation(p_shop,p.id);
  END IF;
  IF EXISTS(SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=p_shop AND product_id=p.id)
  OR EXISTS(SELECT 1 FROM public.product_pack_allocations WHERE shop_id=p_shop AND product_id=p.id)
  THEN RAISE EXCEPTION 'G16_PAID_RETURN_SPECIAL_CUSTODY_REQUIRED' USING ERRCODE='23514'; END IF;
  SELECT branch_id INTO v_branch FROM public.inventory_locations WHERE shop_id=p_shop AND id=l.source_location_id AND active AND kind='SALEABLE' FOR SHARE;
  IF NOT FOUND OR v_branch IS DISTINCT FROM i.issue_branch_id THEN RAISE EXCEPTION 'G16_PAID_RETURN_LOCATION_INVALID' USING ERRCODE='23514'; END IF;
  PERFORM public.g16_lock_active_branch(p_shop,v_branch,p_actor,'OWNER');
  SELECT physical_base,reserved_base,revision INTO s FROM public.location_stock WHERE shop_id=p_shop AND product_id=p.id AND location_id=l.source_location_id FOR UPDATE;
  IF NOT FOUND OR s.reserved_base<v_qty THEN RAISE EXCEPTION 'G16_PAID_RETURN_STOCK_UNPROVEN' USING ERRCODE='23514'; END IF;
  SELECT * INTO c FROM public.line_location_reservations WHERE shop_id=p_shop AND invoice_line_id=l.id FOR UPDATE;
  IF NOT FOUND OR c.invoice_id<>p_invoice OR c.product_id<>p.id OR c.source_location_id<>l.source_location_id OR c.reserved_base<>v_qty
  OR NOT EXISTS(SELECT 1 FROM public.location_stock_events e WHERE e.shop_id=p_shop AND e.product_id=p.id AND e.location_id=l.source_location_id AND e.source_kind='RESERVE' AND e.source_id=l.id AND e.delta_reserved_base=v_qty)
  THEN RAISE EXCEPTION 'G16_PAID_RETURN_CLAIM_MISMATCH' USING ERRCODE='23514'; END IF;
  SELECT COALESCE(sum(physical_base),0),COALESCE(sum(reserved_base),0) INTO v_physical,v_reserved FROM public.location_stock WHERE shop_id=p_shop AND product_id=p.id;
  SELECT COALESCE(sum(dispatched_base-accepted_base-quarantined_base-lost_base-return_received_base),0) INTO v_transit FROM public.branch_transfer_lines WHERE shop_id=p_shop AND product_id=p.id;
  SELECT COALESCE(sum(reserved_base),0) INTO v_claimed FROM public.line_location_reservations WHERE shop_id=p_shop AND product_id=p.id;
  IF v_transit<0 OR v_physical+v_transit<>p.stock_on_hand OR v_reserved<>p.reserved_pieces OR v_claimed<>p.reserved_pieces
  THEN RAISE EXCEPTION 'G16_PAID_RETURN_CONSERVATION_MISMATCH' USING ERRCODE='23514'; END IF;
  UPDATE public.location_stock SET reserved_base=reserved_base-v_qty,revision=revision+1 WHERE shop_id=p_shop AND product_id=p.id AND location_id=l.source_location_id AND revision=s.revision;
  IF NOT FOUND THEN RAISE EXCEPTION 'G16_PAID_RETURN_LOCATION_RACE' USING ERRCODE='23514'; END IF;
  UPDATE public.catalog_products SET reserved_pieces=reserved_pieces-v_qty,updated_at=now() WHERE shop_id=p_shop AND id=p.id AND reserved_pieces=p.reserved_pieces;
  IF NOT FOUND THEN RAISE EXCEPTION 'G16_PAID_RETURN_GLOBAL_RACE' USING ERRCODE='23514'; END IF;
  UPDATE public.invoice_lines SET reserved_pieces=0 WHERE shop_id=p_shop AND id=l.id AND reserved_pieces=v_qty;
  IF NOT FOUND THEN RAISE EXCEPTION 'G16_PAID_RETURN_LINE_RACE' USING ERRCODE='23514'; END IF;
  DELETE FROM public.line_location_reservations WHERE shop_id=p_shop AND invoice_line_id=l.id AND reserved_base=v_qty;
  IF NOT FOUND THEN RAISE EXCEPTION 'G16_PAID_RETURN_CLAIM_RACE' USING ERRCODE='23514'; END IF;
  INSERT INTO public.location_stock_events(shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id)
  VALUES(p_shop,l.source_location_id,p.id,'RELEASE',l.id,s.physical_base,0,s.physical_base,s.reserved_base,-v_qty,s.reserved_base-v_qty,p_actor);
  IF v_serial THEN
    v_released:=0;
    FOR v_unit IN SELECT id FROM public.electronics_serial_units
      WHERE shop_id=p_shop AND product_id=p.id AND invoice_line_id=l.id AND state='ALLOCATED'
      AND handover_line_id IS NULL ORDER BY id FOR UPDATE LOOP
      UPDATE public.electronics_serial_units SET state='AVAILABLE',invoice_line_id=NULL,handover_line_id=NULL
       WHERE shop_id=p_shop AND id=v_unit.id AND state='ALLOCATED' AND invoice_line_id=l.id;
      IF NOT FOUND THEN RAISE EXCEPTION 'SERIAL_PAID_RETURN_RELEASE_RACE' USING ERRCODE='23514'; END IF;
      INSERT INTO public.electronics_serial_events(shop_id,unit_id,event_type,invoice_line_id,actor_user_id,note,order_return_id)
       VALUES(p_shop,v_unit.id,'RELEASED',l.id,p_actor,'Original paid unhanded return release',p_return);
      v_released:=v_released+1;
    END LOOP;
    IF v_released<>v_qty THEN RAISE EXCEPTION 'SERIAL_PAID_RETURN_RELEASE_COUNT' USING ERRCODE='23514'; END IF;
    PERFORM public.g16_serial_assert_custody_conservation(p_shop,p.id);
  END IF;
 END LOOP;
 UPDATE public.invoices SET status='REFUNDED',delivery_stage='CANCELLED',updated_at=now() WHERE shop_id=p_shop AND id=p_invoice AND status='POSTED';
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_PAID_RETURN_ORDER_RACE' USING ERRCODE='23514'; END IF;
 SELECT jsonb_agg(jsonb_build_object('productId',product_id,'pieces',pieces) ORDER BY product_id) INTO v_result
 FROM (SELECT x.product_id,sum(t.released_pieces)::bigint pieces FROM public.invoice_order_return_lines t JOIN public.invoice_lines x ON x.shop_id=t.shop_id AND x.id=t.invoice_line_id
 WHERE t.shop_id=p_shop AND t.return_id=p_return GROUP BY x.product_id) grouped;
 RETURN jsonb_build_object('releasedByProduct',v_result,'refundBranchId',v_refund.refund_branch_id);
END $f$;
CREATE OR REPLACE FUNCTION public.electronics_pack_apply_operation(
 p_shop uuid,p_product uuid,p_location uuid,p_actor uuid,p_session text,p_epoch bigint,
 p_kind text,p_container uuid,p_selected uuid[],p_key text,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $op$
DECLARE
 v_branch uuid; v_target public.electronics_serial_pack_containers%ROWTYPE;
 v_event uuid:=gen_random_uuid(); v_prior public.electronics_serial_pack_events%ROWTYPE;
 v_hash text; v_before jsonb; v_after jsonb;
 v_children uuid[]:='{}'; v_units uuid[]:='{}'; v_affected uuid[];
 v_selected uuid[]; v_n bigint; v_physical bigint; v_reserved bigint; v_exact_physical bigint; v_exact_reserved bigint;
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM NULLIF(current_setting('app.shop_id',true),'')::uuid
 OR p_shop IS NULL OR p_actor IS NULL OR p_session IS NULL OR p_epoch IS NULL OR p_product IS NULL OR p_location IS NULL
 OR p_kind IS NULL OR p_kind NOT IN ('OPEN_CARTON','OPEN_BOX','REPACK_BOX','REPACK_CARTON')
 OR p_container IS NULL OR p_key IS NULL OR p_key !~ '^[a-zA-Z0-9:_-]{16,100}$'
 OR p_reason IS NULL OR length(trim(p_reason)) NOT BETWEEN 8 AND 240
 OR p_selected IS NULL OR cardinality(p_selected)>500
 OR (SELECT count(DISTINCT x) FROM unnest(p_selected) x)<>cardinality(p_selected)
 THEN RAISE EXCEPTION 'SERIAL_PACK_COMMAND_INVALID' USING ERRCODE='23514'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,'OWNER',true);
 -- Same product lock as original GRN and original stock/serial writers.
 PERFORM 1 FROM public.catalog_products WHERE shop_id=p_shop AND id=p_product
   AND active AND track_stock AND unit_code='PCS' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'SERIAL_PACK_PRODUCT_INVALID' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.electronics_product_profiles WHERE shop_id=p_shop AND product_id=p_product AND serial_tracking_enabled) THEN RAISE EXCEPTION 'SERIAL_PACK_SERIAL_TRACKING_REQUIRED' USING ERRCODE='23514'; END IF;
 PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' AND epoch=p_epoch FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'SERIAL_PACK_AUTHORITY_STALE' USING ERRCODE='42501'; END IF;
 SELECT branch_id INTO v_branch FROM public.inventory_locations WHERE shop_id=p_shop AND id=p_location
  AND active AND kind IN ('SALEABLE','WAREHOUSE') FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'SERIAL_PACK_LOCATION_INVALID' USING ERRCODE='42501'; END IF;
 IF v_branch IS NOT NULL THEN PERFORM public.g16_lock_active_branch(p_shop,v_branch,p_actor,'OWNER'); END IF;
 -- Legacy aggregate allocation cannot coexist without exact MUS reconciliation.
 IF EXISTS(SELECT 1 FROM public.product_pack_allocations WHERE shop_id=p_shop AND product_id=p_product AND enabled)
 THEN RAISE EXCEPTION 'SERIAL_PACK_LEGACY_ALLOCATION_REQUIRES_RECONCILIATION' USING ERRCODE='23514'; END IF;
 SELECT COALESCE(array_agg(x ORDER BY x),'{}') INTO v_selected FROM unnest(p_selected) x;
 v_hash:=encode(sha256(convert_to(jsonb_build_array(p_shop,p_product,p_location,p_actor,p_kind,p_container,v_selected,trim(p_reason))::text,'UTF8')),'hex');
 SELECT * INTO v_prior FROM public.electronics_serial_pack_events WHERE shop_id=p_shop AND idempotency_key=p_key;
 IF FOUND THEN
   IF v_prior.request_hash<>v_hash THEN RAISE EXCEPTION 'SERIAL_PACK_IDEMPOTENCY_MISMATCH' USING ERRCODE='23514'; END IF;
   RETURN jsonb_build_object('eventId',v_prior.id,'replayed',true,'plan',jsonb_build_object(
    'kind',p_kind,'containerId',p_container,'before',v_prior.before_state,'after',v_prior.after_state,
    'affectedContainerIds',v_prior.affected_container_ids,'affectedUnitIds',v_prior.affected_unit_ids,'canonicalStockDelta','0'));
 END IF;
 -- Until Agent B admits original location-changing serial custody, do not accept
 -- count-only or inferred source identity from historical/moved inventory.
 IF EXISTS(SELECT 1 FROM public.location_stock_events e WHERE e.shop_id=p_shop AND e.product_id=p_product
   AND e.source_kind IN ('TRANSFER_DISPATCH','TRANSFER_ACCEPT','TRANSFER_QUARANTINE','TRANSFER_RETURN','ADJUST','RETURN','CUTOVER')
   AND e.delta_physical_base<>0 AND NOT (e.source_kind='RETURN' AND EXISTS(
     SELECT 1 FROM public.stock_movements s JOIN public.invoice_order_returns r ON r.shop_id=s.shop_id AND r.id=s.order_return_id
       WHERE s.shop_id=e.shop_id AND s.id=e.source_id AND s.kind='RETURN' AND s.product_id=e.product_id
       AND s.location_id=e.location_id AND s.actor_user_id=e.actor_user_id AND r.actor_user_id=e.actor_user_id
       AND s.delta_pieces=e.delta_physical_base
       AND e.delta_physical_base>0 AND r.scope='FULL_RETURN'
        AND e.delta_physical_base=(SELECT count(DISTINCT ev.unit_id)
         FROM public.electronics_serial_events ev JOIN public.electronics_serial_units u
          ON u.shop_id=ev.shop_id AND u.id=ev.unit_id AND u.product_id=e.product_id
         WHERE ev.shop_id=s.shop_id AND ev.order_return_id=s.order_return_id AND ev.invoice_line_id=s.invoice_line_id
          AND ev.event_type='RESTOCKED' AND ev.actor_user_id=e.actor_user_id
          AND EXISTS(SELECT 1 FROM public.electronics_serial_events before_ev WHERE before_ev.shop_id=ev.shop_id AND before_ev.unit_id=ev.unit_id
           AND before_ev.order_return_id=ev.order_return_id AND before_ev.invoice_line_id=ev.invoice_line_id
           AND before_ev.event_type='RETURNED' AND before_ev.actor_user_id=ev.actor_user_id)))))
 THEN RAISE EXCEPTION 'SERIAL_PACK_LOCATION_CUSTODY_RECONCILIATION_REQUIRED' USING ERRCODE='23514'; END IF;
 SELECT physical_base,reserved_base INTO v_physical,v_reserved FROM public.location_stock
   WHERE shop_id=p_shop AND location_id=p_location AND product_id=p_product FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'SERIAL_PACK_LOCATION_STOCK_REQUIRED' USING ERRCODE='23514'; END IF;
 SELECT count(*) FILTER(WHERE u.state IN ('AVAILABLE','ALLOCATED')),count(*) FILTER(WHERE u.state='ALLOCATED')
 INTO v_exact_physical,v_exact_reserved
 FROM public.electronics_serial_pack_memberships m JOIN public.electronics_serial_units u
   ON u.shop_id=m.shop_id AND u.id=m.unit_id
 WHERE m.shop_id=p_shop AND m.product_id=p_product AND m.location_id=p_location;
 IF v_physical<>v_exact_physical OR v_reserved<>v_exact_reserved THEN
   RAISE EXCEPTION 'SERIAL_PACK_LOCATION_STOCK_PARITY_REQUIRED' USING ERRCODE='23514'; END IF;
 SELECT * INTO v_target FROM public.electronics_serial_pack_containers WHERE shop_id=p_shop AND product_id=p_product
   AND location_id=p_location AND id=p_container FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'SERIAL_PACK_CONTAINER_MISSING' USING ERRCODE='23514'; END IF;
 IF p_kind='OPEN_CARTON' THEN
   IF v_target.kind<>'CARTON' OR v_target.state<>'SEALED' OR cardinality(v_selected)<>0
   THEN RAISE EXCEPTION 'SERIAL_PACK_CARTON_NOT_SEALED' USING ERRCODE='23514'; END IF;
   SELECT COALESCE(array_agg(id ORDER BY id),'{}') INTO v_children FROM public.electronics_serial_pack_containers
    WHERE shop_id=p_shop AND product_id=p_product AND location_id=p_location AND parent_carton_id=p_container
      AND kind='BOX' AND state='SEALED' AND receipt_line_id=v_target.receipt_line_id
      AND batch_key=v_target.batch_key AND expiry_date IS NOT DISTINCT FROM v_target.expiry_date;
   IF cardinality(v_children)<>v_target.capacity THEN RAISE EXCEPTION 'SERIAL_PACK_CARTON_CONTENTS' USING ERRCODE='23514'; END IF;
 ELSIF p_kind='OPEN_BOX' THEN
   IF v_target.kind<>'BOX' OR v_target.state<>'SEALED' OR v_target.parent_carton_id IS NOT NULL OR cardinality(v_selected)<>0
   THEN RAISE EXCEPTION 'SERIAL_PACK_BOX_NOT_ACCESSIBLE' USING ERRCODE='23514'; END IF;
   SELECT COALESCE(array_agg(m.unit_id ORDER BY m.unit_id),'{}') INTO v_units FROM public.electronics_serial_pack_memberships m
    JOIN public.electronics_serial_units u ON u.shop_id=m.shop_id AND u.id=m.unit_id
    WHERE m.shop_id=p_shop AND m.product_id=p_product AND m.location_id=p_location AND m.box_id=p_container
    AND m.receipt_line_id=v_target.receipt_line_id AND m.batch_key=v_target.batch_key
    AND m.expiry_date IS NOT DISTINCT FROM v_target.expiry_date AND u.state='AVAILABLE';
   IF cardinality(v_units)<>v_target.capacity THEN RAISE EXCEPTION 'SERIAL_PACK_BOX_CONTENTS' USING ERRCODE='23514'; END IF;
 ELSIF p_kind='REPACK_BOX' THEN
   IF v_target.kind<>'BOX' OR v_target.state<>'OPEN' OR v_target.parent_carton_id IS NOT NULL OR cardinality(v_selected)<>v_target.capacity
   THEN RAISE EXCEPTION 'SERIAL_PACK_REPACK_BOX_INVALID' USING ERRCODE='23514'; END IF;
   SELECT COALESCE(array_agg(m.unit_id ORDER BY m.unit_id),'{}') INTO v_units FROM public.electronics_serial_pack_memberships m
    JOIN public.electronics_serial_units u ON u.shop_id=m.shop_id AND u.id=m.unit_id
    WHERE m.shop_id=p_shop AND m.product_id=p_product AND m.location_id=p_location AND m.unit_id=ANY(v_selected)
      AND m.box_id IS NULL AND m.receipt_line_id=v_target.receipt_line_id AND m.batch_key=v_target.batch_key
      AND m.expiry_date IS NOT DISTINCT FROM v_target.expiry_date AND u.state='AVAILABLE';
   IF v_units<>v_selected THEN RAISE EXCEPTION 'SERIAL_PACK_REPACK_SOURCE_MISMATCH' USING ERRCODE='23514'; END IF;
 ELSE
   IF v_target.kind<>'CARTON' OR v_target.state<>'OPEN' OR cardinality(v_selected)<>v_target.capacity
   THEN RAISE EXCEPTION 'SERIAL_PACK_REPACK_CARTON_INVALID' USING ERRCODE='23514'; END IF;
   SELECT COALESCE(array_agg(id ORDER BY id),'{}') INTO v_children FROM public.electronics_serial_pack_containers
    WHERE shop_id=p_shop AND product_id=p_product AND location_id=p_location AND id=ANY(v_selected)
     AND kind='BOX' AND state='SEALED' AND parent_carton_id IS NULL AND receipt_line_id=v_target.receipt_line_id
     AND batch_key=v_target.batch_key AND expiry_date IS NOT DISTINCT FROM v_target.expiry_date;
   IF v_children<>v_selected THEN RAISE EXCEPTION 'SERIAL_PACK_REPACK_SOURCE_MISMATCH' USING ERRCODE='23514'; END IF;
 END IF;
 IF p_kind IN ('OPEN_CARTON','REPACK_CARTON') THEN
   SELECT COALESCE(array_agg(m.unit_id ORDER BY m.unit_id),'{}') INTO v_units FROM public.electronics_serial_pack_memberships m
    WHERE m.shop_id=p_shop AND m.product_id=p_product AND m.location_id=p_location AND m.box_id=ANY(v_children);
 END IF;
 -- Lock original serial rows against simultaneous custody transition.
 PERFORM 1 FROM public.electronics_serial_units WHERE shop_id=p_shop AND product_id=p_product AND id=ANY(v_units)
  AND state='AVAILABLE' ORDER BY id FOR SHARE;
 GET DIAGNOSTICS v_n=ROW_COUNT;
 IF v_n<>cardinality(v_units) THEN RAISE EXCEPTION 'SERIAL_PACK_SERIAL_NOT_AVAILABLE' USING ERRCODE='23514'; END IF;
 SELECT array_agg(x ORDER BY x) INTO v_affected FROM unnest(array_append(v_children,p_container)) x;
 v_before:=public.electronics_pack_location_snapshot(p_shop,p_product,p_location);
 -- Derive expected after state solely from locked persisted membership, not client snapshots.
 v_after:=jsonb_set(v_before,'{containers}',(
   SELECT COALESCE(jsonb_agg(CASE WHEN (c->>'id')::uuid=p_container
      THEN jsonb_set(c,'{state}',to_jsonb(CASE WHEN p_kind LIKE 'OPEN_%' THEN 'OPEN' ELSE 'SEALED' END))
      WHEN (c->>'id')::uuid=ANY(v_children)
      THEN jsonb_set(c,'{parentCartonId}',CASE WHEN p_kind='OPEN_CARTON' THEN 'null'::jsonb ELSE to_jsonb(p_container) END)
      ELSE c END ORDER BY c->>'id'),'[]'::jsonb)
   FROM jsonb_array_elements(v_before->'containers') c));
 IF p_kind IN ('OPEN_BOX','REPACK_BOX') THEN
   v_after:=jsonb_set(v_after,'{pieces}',(
    SELECT COALESCE(jsonb_agg(CASE WHEN (m->>'unitId')::uuid=ANY(v_units)
     THEN jsonb_set(m,'{boxId}',CASE WHEN p_kind='OPEN_BOX' THEN 'null'::jsonb ELSE to_jsonb(p_container) END)
     ELSE m END ORDER BY m->>'unitId'),'[]'::jsonb) FROM jsonb_array_elements(v_before->'pieces') m));
 END IF;
 INSERT INTO public.electronics_serial_pack_events(shop_id,id,product_id,actor_user_id,kind,idempotency_key,request_hash,
    receipt_line_id,before_state,after_state,affected_container_ids,affected_unit_ids)
 VALUES(p_shop,v_event,p_product,p_actor,p_kind,p_key,v_hash,v_target.receipt_line_id,v_before,v_after,v_affected,v_units);
 UPDATE public.electronics_serial_pack_containers SET state=CASE WHEN p_kind LIKE 'OPEN_%' THEN 'OPEN' ELSE 'SEALED' END,
    last_event_id=v_event WHERE shop_id=p_shop AND id=p_container;
 IF cardinality(v_children)>0 THEN
   UPDATE public.electronics_serial_pack_containers SET parent_carton_id=CASE WHEN p_kind='OPEN_CARTON' THEN NULL ELSE p_container END,
     last_event_id=v_event WHERE shop_id=p_shop AND id=ANY(v_children);
 END IF;
 IF p_kind IN ('OPEN_BOX','REPACK_BOX') THEN
   UPDATE public.electronics_serial_pack_memberships SET box_id=CASE WHEN p_kind='OPEN_BOX' THEN NULL ELSE p_container END,
     last_event_id=v_event WHERE shop_id=p_shop AND unit_id=ANY(v_units);
 END IF;
 IF public.electronics_pack_location_snapshot(p_shop,p_product,p_location) IS DISTINCT FROM v_after
 THEN RAISE EXCEPTION 'SERIAL_PACK_AFTER_STATE_DRIFT' USING ERRCODE='23514'; END IF;
 RETURN jsonb_build_object('eventId',v_event,'replayed',false,'plan',jsonb_build_object(
   'kind',p_kind,'containerId',p_container,'before',v_before,'after',v_after,
   'affectedContainerIds',v_affected,'affectedUnitIds',v_units,'canonicalStockDelta','0'));
END $op$;
