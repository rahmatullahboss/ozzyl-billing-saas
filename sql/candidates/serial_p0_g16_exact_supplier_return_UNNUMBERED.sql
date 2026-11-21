-- SERIAL-P0 exact loose supplier return from original GRN location, after exact full-return candidate.
-- Original purchase_supplier_returns / stock / AP transactions remain authoritative.
ALTER TABLE public.purchase_supplier_returns
 ADD COLUMN serial_keys text[] NOT NULL DEFAULT ARRAY[]::text[],
 ADD CONSTRAINT purchase_return_serial_count_bound CHECK(cardinality(serial_keys)<=500 AND
  (cardinality(serial_keys)=0 OR cardinality(serial_keys)=returned_base_units));
ALTER TABLE public.electronics_serial_events ADD COLUMN supplier_return_id uuid,
 ADD CONSTRAINT serial_event_supplier_return_fk FOREIGN KEY(shop_id,supplier_return_id)
  REFERENCES public.purchase_supplier_returns(shop_id,id),
 ADD CONSTRAINT serial_event_supplier_return_type_check CHECK(supplier_return_id IS NULL OR
   (event_type='SUPPLIER_RETURNED' AND transfer_event_id IS NULL AND order_return_id IS NULL
     AND invoice_line_id IS NULL AND handover_line_id IS NULL));
CREATE UNIQUE INDEX serial_supplier_return_once ON public.electronics_serial_events(shop_id,supplier_return_id,unit_id)
 WHERE supplier_return_id IS NOT NULL;
CREATE FUNCTION public.g16_serial_supplier_return_history_guard() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,public AS $guard$
BEGIN
 IF NEW.supplier_return_id IS NOT NULL AND
 (session_user<>'ozzyl_app' OR current_user<>'ozzyl_g16_bill_poster' OR NOT EXISTS(
   SELECT 1 FROM public.purchase_supplier_returns r
   JOIN public.electronics_serial_units u ON u.shop_id=r.shop_id AND u.product_id=r.product_id
      AND u.receipt_line_id=r.purchase_receipt_line_id AND u.id=NEW.unit_id
   WHERE r.shop_id=NEW.shop_id AND r.id=NEW.supplier_return_id AND r.recorded_by=NEW.actor_user_id
     AND u.serial_key=ANY(r.serial_keys) AND u.state='SUPPLIER_RETURNED'
     AND r.xmin::text=pg_current_xact_id()::text))
 THEN RAISE EXCEPTION 'G16_SERIAL_SUPPLIER_RETURN_HISTORY_RESTRICTED' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $guard$;
REVOKE ALL ON FUNCTION public.g16_serial_supplier_return_history_guard() FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
CREATE TRIGGER g16_serial_supplier_return_history_guard BEFORE INSERT ON public.electronics_serial_events
 FOR EACH ROW EXECUTE FUNCTION public.g16_serial_supplier_return_history_guard();

CREATE OR REPLACE FUNCTION public.g16_serial_location_event_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $guard$
BEGIN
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
        AND m.unit_id=NEW.id AND m.receipt_line_id=NEW.receipt_line_id AND m.box_id IS NULL
        AND l.unit_code='PCS' AND l.bundle_base_factor IS NULL AND l.scale_base_units IS NULL
        AND (l.selling_unit_id IS NULL OR (l.selling_factor=1
             AND upper(l.selling_unit_code) IN ('PCS','PIECE')))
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
        AND m.receipt_line_id=NEW.receipt_line_id AND m.box_id IS NULL
        AND i.tracked_order AND l.requires_delivery AND l.unit_code='PCS'
        AND l.bundle_base_factor IS NULL AND l.scale_base_units IS NULL
        AND (l.selling_unit_id IS NULL OR (l.selling_factor=1
             AND upper(l.selling_unit_code) IN ('PCS','PIECE')))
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
        AND m.receipt_line_id=NEW.receipt_line_id AND m.box_id IS NULL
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
        AND m.receipt_line_id=NEW.receipt_line_id AND m.box_id IS NULL
        AND l.xmin::text=v_xid AND e.xmin::text=v_xid
    ) THEN RAISE EXCEPTION 'G16_SERIAL_LOOSE_RELEASE_SOURCE_MISMATCH' USING ERRCODE='23514'; END IF;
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
      AND COALESCE(u.custody_location_id,m.location_id)=NEW.location_id AND u.custody_phase IN('ORIGIN','AT_LOCATION') AND m.box_id IS NULL;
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
        AND COALESCE(u.custody_location_id,m.location_id)=NEW.location_id AND u.custody_phase IN('ORIGIN','AT_LOCATION') AND m.box_id IS NULL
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

-- Forward-only, unnumbered candidate. Requires original GRN and G16 finance/stock schemas.
-- Only ordinary PCS from exact original receiving location; no serial, pharmacy or pack custody guessing.
GRANT SELECT ON public.purchase_supplier_returns,public.purchase_payables,
 public.purchase_supplier_return_allocations,public.purchase_supplier_refund_receivables,
 public.purchase_supplier_payments,public.pharmacy_product_controls,public.product_pack_allocations
 TO ozzyl_g16_bill_poster;
-- Strictly for locking the original mutable PO serialization anchor, not changing it.
GRANT UPDATE(status) ON public.purchase_orders TO ozzyl_g16_bill_poster;

CREATE OR REPLACE FUNCTION public.g16_post_canonical_supplier_return(
 p_shop uuid,p_return uuid,p_actor uuid,p_session_hash text,p_role text,p_epoch bigint
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public AS $g16supplierreturn$
DECLARE
 v_return record; v_source record; v_location record; v_product record; v_allocation record;
 v_epoch bigint; v_prior bigint; v_expected numeric; v_paid bigint; v_ap_prior bigint;
 v_total_physical bigint; v_total_reserved bigint; v_transit bigint; v_claimed bigint;
 v_qty bigint; v_serial boolean; v_unit record;
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
   OR p_session_hash IS NULL OR length(p_session_hash)<16 OR p_role IS DISTINCT FROM 'OWNER'
 THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_PRINCIPAL_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session_hash,p_role,true);
 SELECT epoch INTO v_epoch FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' FOR SHARE;
 IF NOT FOUND OR v_epoch<>p_epoch THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_EPOCH_CHANGED' USING ERRCODE='42501'; END IF;
 -- Original immutable return and AP allocation must be created in THIS transaction.
 SELECT r.*,r.xmin::text AS row_xid,p.original_amount_minor,p.order_id,rl.received_base_units,rl.received_cost_minor,pl.sale_unit_code
 INTO v_return
 FROM public.purchase_supplier_returns r
 JOIN public.purchase_payables p ON p.shop_id=r.shop_id AND p.id=r.payable_id AND p.receipt_id=r.receipt_id
 JOIN public.purchase_receipt_lines rl ON rl.shop_id=r.shop_id AND rl.id=r.purchase_receipt_line_id AND rl.receipt_id=r.receipt_id AND rl.product_id=r.product_id
 JOIN public.purchase_order_lines pl ON pl.shop_id=rl.shop_id AND pl.id=rl.purchase_order_line_id
 WHERE r.shop_id=p_shop AND r.id=p_return;
 IF NOT FOUND OR v_return.row_xid<>pg_current_xact_id()::text OR v_return.recorded_by IS DISTINCT FROM p_actor
   OR v_return.sale_unit_code IS DISTINCT FROM 'PCS'
 THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_ORIGINAL_UNPROVEN' USING ERRCODE='23514'; END IF;
 PERFORM 1 FROM public.purchase_orders WHERE shop_id=p_shop AND id=v_return.order_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_ORDER_UNPROVEN' USING ERRCODE='23514'; END IF;
 v_qty:=v_return.returned_base_units;
 -- Exact original canonical GRN and local immutable source event, not a default location.
 SELECT m.location_id,l.branch_id,l.kind INTO v_source
 FROM public.stock_movements m
 JOIN public.location_stock_events e ON e.shop_id=m.shop_id AND e.product_id=m.product_id
   AND e.location_id=m.location_id AND e.source_kind='GRN' AND e.source_id=m.purchase_receipt_line_id
 JOIN public.inventory_locations l ON l.shop_id=m.shop_id AND l.id=m.location_id
 WHERE m.shop_id=p_shop AND m.purchase_receipt_line_id=v_return.purchase_receipt_line_id
 AND m.product_id=v_return.product_id AND m.kind='PURCHASE' AND m.delta_pieces=v_return.received_base_units
 AND e.delta_physical_base=v_return.received_base_units AND e.delta_reserved_base=0
 AND l.active AND l.kind IN('SALEABLE','WAREHOUSE')
 FOR SHARE OF l;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_GRN_SOURCE_UNPROVEN' USING ERRCODE='23514'; END IF;
 IF v_source.branch_id IS NOT NULL THEN PERFORM public.g16_lock_active_branch(p_shop,v_source.branch_id,p_actor,p_role); END IF;
 SELECT id,stock_on_hand,reserved_pieces,track_stock,unit_code INTO v_product
 FROM public.catalog_products WHERE shop_id=p_shop AND id=v_return.product_id FOR UPDATE;
 IF NOT FOUND OR NOT v_product.track_stock OR v_product.unit_code<>'PCS'
 OR v_product.stock_on_hand<>v_return.stock_before OR v_return.stock_after<>v_product.stock_on_hand-v_qty
 OR v_product.stock_on_hand-v_product.reserved_pieces<v_qty
 THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_BALANCE_MISMATCH' USING ERRCODE='23514'; END IF;
 v_serial:=EXISTS(SELECT 1 FROM public.electronics_product_profiles WHERE shop_id=p_shop AND product_id=v_product.id AND serial_tracking_enabled);
 IF (NOT v_serial AND EXISTS(SELECT 1 FROM public.electronics_serial_units WHERE shop_id=p_shop AND product_id=v_product.id))
 OR EXISTS(SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=p_shop AND product_id=v_product.id)
 OR EXISTS(SELECT 1 FROM public.product_pack_allocations WHERE shop_id=p_shop AND product_id=v_product.id)
 THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_SPECIAL_CUSTODY_REQUIRED' USING ERRCODE='23514'; END IF;
 IF v_serial THEN
  IF cardinality(v_return.serial_keys)<>v_qty OR cardinality(v_return.serial_keys)>500
  OR cardinality(v_return.serial_keys)<>(SELECT count(DISTINCT x) FROM unnest(v_return.serial_keys) x)
  OR (SELECT count(*) FROM public.electronics_serial_units u
   JOIN public.electronics_serial_pack_memberships m ON m.shop_id=u.shop_id AND m.unit_id=u.id AND m.product_id=u.product_id AND m.receipt_line_id=u.receipt_line_id
   WHERE u.shop_id=p_shop AND u.product_id=v_product.id AND u.receipt_line_id=v_return.purchase_receipt_line_id
    AND u.state='AVAILABLE' AND u.invoice_line_id IS NULL AND u.handover_line_id IS NULL
    AND u.serial_key=ANY(v_return.serial_keys) AND m.box_id IS NULL
    AND u.custody_phase IN('ORIGIN','AT_LOCATION') AND COALESCE(u.custody_location_id,m.location_id)=v_source.location_id)<>v_qty
  THEN RAISE EXCEPTION 'G16_SERIAL_SUPPLIER_RETURN_EXACT_IDENTITIES_MISMATCH' USING ERRCODE='23514'; END IF;
  PERFORM public.g16_serial_assert_custody_conservation(p_shop,v_product.id);
 ELSIF cardinality(v_return.serial_keys)<>0 THEN
  RAISE EXCEPTION 'G16_SERIAL_SUPPLIER_RETURN_UNTRACKED_IDENTITIES' USING ERRCODE='23514';
 END IF;
 IF EXISTS(SELECT 1 FROM public.stock_movements WHERE shop_id=p_shop AND purchase_supplier_return_id=p_return)
 THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_ALREADY_POSTED' USING ERRCODE='23505'; END IF;
 SELECT COALESCE(SUM(returned_base_units),0) INTO v_prior FROM public.purchase_supplier_returns
 WHERE shop_id=p_shop AND purchase_receipt_line_id=v_return.purchase_receipt_line_id AND id<>p_return;
 IF EXISTS(SELECT 1 FROM public.purchase_supplier_returns prior
  LEFT JOIN public.stock_movements m ON m.shop_id=prior.shop_id AND m.purchase_supplier_return_id=prior.id
    AND m.kind='SUPPLIER_RETURN' AND m.product_id=prior.product_id AND m.delta_pieces=-prior.returned_base_units
  WHERE prior.shop_id=p_shop AND prior.purchase_receipt_line_id=v_return.purchase_receipt_line_id AND prior.id<>p_return AND m.id IS NULL)
 THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_PRIOR_SOURCE_UNPROVEN' USING ERRCODE='23514'; END IF;
 IF v_prior+v_qty>v_return.received_base_units THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_OVER_RECEIPT' USING ERRCODE='23514'; END IF;
 v_expected:=floor((2::numeric*v_return.received_cost_minor*(v_prior+v_qty)+v_return.received_base_units)/(2::numeric*v_return.received_base_units))
 -floor((2::numeric*v_return.received_cost_minor*v_prior+v_return.received_base_units)/(2::numeric*v_return.received_base_units));
 SELECT a.*,a.xmin::text AS row_xid INTO v_allocation FROM public.purchase_supplier_return_allocations a
 WHERE shop_id=p_shop AND return_id=p_return AND payable_id=v_return.payable_id;
 IF NOT FOUND OR v_allocation.row_xid<>pg_current_xact_id()::text OR v_allocation.created_by<>p_actor
 OR v_return.credit_minor<>v_expected OR v_allocation.ap_offset_minor+v_allocation.receivable_minor<>v_expected
 THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_ALLOCATION_MISMATCH' USING ERRCODE='23514'; END IF;
 SELECT COALESCE(SUM(amount_minor),0) INTO v_paid FROM public.purchase_supplier_payments WHERE shop_id=p_shop AND payable_id=v_return.payable_id;
 SELECT COALESCE(SUM(ap_offset_minor),0) INTO v_ap_prior FROM public.purchase_supplier_return_allocations
 WHERE shop_id=p_shop AND payable_id=v_return.payable_id AND return_id<>p_return;
 IF v_paid+v_ap_prior>v_return.original_amount_minor
 OR v_allocation.ap_offset_minor<>least(v_expected,v_return.original_amount_minor-v_paid-v_ap_prior)
 OR (v_allocation.receivable_minor>0 AND NOT EXISTS(
 SELECT 1 FROM public.purchase_supplier_refund_receivables c WHERE c.shop_id=p_shop AND c.return_allocation_id=v_allocation.id
 AND c.payable_id=v_return.payable_id AND c.amount_minor=v_allocation.receivable_minor AND c.created_by=p_actor
 AND c.xmin::text=pg_current_xact_id()::text))
 OR (v_allocation.receivable_minor=0 AND EXISTS(SELECT 1 FROM public.purchase_supplier_refund_receivables c
 WHERE c.shop_id=p_shop AND c.return_allocation_id=v_allocation.id))
 THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_AP_EVIDENCE_MISMATCH' USING ERRCODE='23514'; END IF;
 SELECT COALESCE(SUM(physical_base),0),COALESCE(SUM(reserved_base),0) INTO v_total_physical,v_total_reserved
 FROM public.location_stock WHERE shop_id=p_shop AND product_id=v_product.id;
 SELECT COALESCE(SUM(dispatched_base-accepted_base-quarantined_base-lost_base-return_received_base),0) INTO v_transit
 FROM public.branch_transfer_lines WHERE shop_id=p_shop AND product_id=v_product.id;
 SELECT COALESCE(SUM(reserved_base),0) INTO v_claimed FROM public.line_location_reservations WHERE shop_id=p_shop AND product_id=v_product.id;
 IF v_transit<0 OR v_total_physical+v_transit<>v_product.stock_on_hand OR
 v_total_reserved<>v_product.reserved_pieces OR v_claimed<>v_product.reserved_pieces
 THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_CONSERVATION_MISMATCH' USING ERRCODE='23514'; END IF;
 SELECT physical_base,reserved_base,revision INTO v_location FROM public.location_stock
 WHERE shop_id=p_shop AND location_id=v_source.location_id AND product_id=v_product.id FOR UPDATE;
 IF NOT FOUND OR v_location.physical_base-v_location.reserved_base<v_qty
 THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_ORIGINAL_LOCATION_INSUFFICIENT' USING ERRCODE='23514'; END IF;
 UPDATE public.location_stock SET physical_base=physical_base-v_qty,revision=revision+1
 WHERE shop_id=p_shop AND location_id=v_source.location_id AND product_id=v_product.id AND revision=v_location.revision;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_LOCATION_RACE' USING ERRCODE='23514'; END IF;

 UPDATE public.catalog_products SET stock_on_hand=stock_on_hand-v_qty,updated_at=now()
 WHERE shop_id=p_shop AND id=v_product.id AND stock_on_hand=v_product.stock_on_hand;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_SUPPLIER_RETURN_GLOBAL_RACE' USING ERRCODE='23514'; END IF;
 INSERT INTO public.stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason,purchase_supplier_return_id,location_id)
 VALUES(p_shop,v_product.id,p_actor,'SUPPLIER_RETURN',-v_qty,v_return.stock_before,v_return.stock_after,
 'G16 original supplier return from verified GRN location',p_return,v_source.location_id);
 INSERT INTO public.location_stock_events(shop_id,location_id,product_id,source_kind,source_id,
 before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id)
 VALUES(p_shop,v_source.location_id,v_product.id,'RETURN',p_return,v_location.physical_base,-v_qty,
 v_location.physical_base-v_qty,v_location.reserved_base,0,v_location.reserved_base,p_actor);
 IF v_serial THEN
  FOR v_unit IN SELECT id FROM public.electronics_serial_units WHERE shop_id=p_shop AND product_id=v_product.id
   AND receipt_line_id=v_return.purchase_receipt_line_id AND serial_key=ANY(v_return.serial_keys)
   ORDER BY id FOR UPDATE LOOP
   UPDATE public.electronics_serial_units SET state='SUPPLIER_RETURNED' WHERE shop_id=p_shop AND id=v_unit.id AND state='AVAILABLE';
   IF NOT FOUND THEN RAISE EXCEPTION 'G16_SERIAL_SUPPLIER_RETURN_RACE' USING ERRCODE='23514'; END IF;
   INSERT INTO public.electronics_serial_events(shop_id,unit_id,event_type,actor_user_id,note,supplier_return_id)
    VALUES(p_shop,v_unit.id,'SUPPLIER_RETURNED',p_actor,'Original GRN exact supplier return',p_return);
  END LOOP;
  PERFORM public.g16_serial_assert_custody_conservation(p_shop,v_product.id);
 END IF;
 RETURN v_source.location_id;
END $g16supplierreturn$;
REVOKE ALL ON FUNCTION public.g16_post_canonical_supplier_return(uuid,uuid,uuid,text,text,bigint)
 FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
ALTER FUNCTION public.g16_post_canonical_supplier_return(uuid,uuid,uuid,text,text,bigint) OWNER TO ozzyl_g16_bill_poster;
GRANT EXECUTE ON FUNCTION public.g16_post_canonical_supplier_return(uuid,uuid,uuid,text,text,bigint) TO ozzyl_app;
