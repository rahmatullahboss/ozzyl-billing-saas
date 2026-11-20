-- SERIAL-P0 Agent B, loose G16 GRN, immediate sale and original unpaid tracked orders.
-- UNNUMBERED / UNREGISTERED; A00 must review alongside Agent A and STOCK/FIN.
-- No new stock or serial ledger and no changes to app metadata DML grants.
-- Install after G16 original GRN, immediate sale, tracked order and restricted loose membership.
GRANT SELECT(shop_id,id,product_id,receipt_line_id,state,invoice_line_id,handover_line_id)
  ON public.electronics_serial_units TO ozzyl_g16_bill_poster;
GRANT SELECT ON public.electronics_serial_pack_memberships,public.electronics_serial_events,
  public.invoice_handovers,public.invoice_handover_lines TO ozzyl_g16_bill_poster;

-- Before ORIGINAL location-event insertion: do not let transfer,
-- adjustment or return silently change a serial-tracked balance
-- until the corresponding exact serial operation has been certified.
CREATE FUNCTION public.g16_serial_location_event_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $guard$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.g16_shop_authority a
      WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE')
    OR NOT EXISTS(SELECT 1 FROM public.electronics_product_profiles p
      WHERE p.shop_id=NEW.shop_id AND p.product_id=NEW.product_id
        AND p.serial_tracking_enabled) THEN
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
REVOKE ALL ON FUNCTION public.g16_serial_location_event_guard() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER g16_serial_location_event_guard
  BEFORE INSERT ON public.location_stock_events FOR EACH ROW
  EXECUTE FUNCTION public.g16_serial_location_event_guard();

-- Original serial identity/state remains in electronics_serial_units. A new
-- location-backed serial or delivery must share the transaction of genuine
-- restricted stock evidence. No permission to change pack membership here.
CREATE FUNCTION public.g16_serial_unit_custody_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $guard$
DECLARE v_xid text:=pg_current_xact_id()::text;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.g16_shop_authority a
    WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE') THEN RETURN NEW; END IF;
  IF TG_OP='UPDATE' AND
     (OLD.state,OLD.invoice_line_id,OLD.handover_line_id) IS NOT DISTINCT FROM
     (NEW.state,NEW.invoice_line_id,NEW.handover_line_id) THEN RETURN NEW; END IF;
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
        AND l.source_location_id=m.location_id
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
        AND l.product_id=m.product_id AND l.source_location_id=m.location_id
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
        AND l.product_id=m.product_id AND l.source_location_id=m.location_id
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
        AND l.product_id=m.product_id AND l.source_location_id=m.location_id
      JOIN public.location_stock_events e ON e.shop_id=l.shop_id AND e.product_id=l.product_id
        AND e.location_id=l.source_location_id AND e.source_id=l.id AND e.source_kind='RELEASE'
      WHERE m.shop_id=NEW.shop_id AND m.product_id=NEW.product_id AND m.unit_id=NEW.id
        AND m.receipt_line_id=NEW.receipt_line_id AND m.box_id IS NULL
        AND l.xmin::text=v_xid AND e.xmin::text=v_xid
    ) THEN RAISE EXCEPTION 'G16_SERIAL_LOOSE_RELEASE_SOURCE_MISMATCH' USING ERRCODE='23514'; END IF;
  ELSE
    RAISE EXCEPTION 'G16_SERIAL_CUSTODY_TRANSITION_NOT_CERTIFIED' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $guard$;
REVOKE ALL ON FUNCTION public.g16_serial_unit_custody_guard() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER g16_serial_unit_custody_guard
  BEFORE INSERT OR UPDATE OF state,invoice_line_id,handover_line_id
  ON public.electronics_serial_units FOR EACH ROW
  EXECUTE FUNCTION public.g16_serial_unit_custody_guard();

-- Deferred verification catches an original stock command that omitted the
-- serial adapter, partial selection, wrong membership or phantom intake.
-- It also rejects unresolved historical location/reservation/transit instead
-- of silently inferring a physical serial at a location.
CREATE FUNCTION public.g16_serial_verify_location_event() RETURNS trigger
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
      AND m.location_id=NEW.location_id AND m.box_id IS NULL;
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
        AND m.location_id=NEW.location_id AND m.box_id IS NULL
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
  SELECT stock_on_hand,reserved_pieces INTO v_global,v_reserved
    FROM public.catalog_products WHERE shop_id=NEW.shop_id AND id=NEW.product_id;
  SELECT count(*),count(*) FILTER(WHERE u.state='ALLOCATED') INTO v_count,v_exact_reserved
    FROM public.electronics_serial_units u
    JOIN public.electronics_serial_pack_memberships m ON m.shop_id=u.shop_id
      AND m.unit_id=u.id AND m.product_id=u.product_id AND m.receipt_line_id=u.receipt_line_id
    JOIN public.location_stock l ON l.shop_id=m.shop_id
      AND l.location_id=m.location_id AND l.product_id=m.product_id
    WHERE u.shop_id=NEW.shop_id AND u.product_id=NEW.product_id AND u.state IN ('AVAILABLE','ALLOCATED');
  IF v_reserved<>v_exact_reserved OR v_global<>v_count OR EXISTS(
    SELECT 1 FROM public.location_stock l
    CROSS JOIN LATERAL (
      SELECT count(*) AS physical,count(*) FILTER(WHERE u.state='ALLOCATED') AS reserved
      FROM public.electronics_serial_units u
      JOIN public.electronics_serial_pack_memberships m ON m.shop_id=u.shop_id
        AND m.unit_id=u.id AND m.product_id=u.product_id AND m.receipt_line_id=u.receipt_line_id
      WHERE u.shop_id=l.shop_id AND u.product_id=l.product_id AND m.location_id=l.location_id
        AND u.state IN ('AVAILABLE','ALLOCATED')
    ) c WHERE l.shop_id=NEW.shop_id AND l.product_id=NEW.product_id
      AND (l.physical_base,l.reserved_base) IS DISTINCT FROM (c.physical,c.reserved)
    ) OR EXISTS(
    SELECT 1 FROM public.electronics_serial_units u WHERE u.shop_id=NEW.shop_id
      AND u.product_id=NEW.product_id AND u.state='RETURN_QUARANTINE'
    ) OR EXISTS(
    SELECT 1 FROM public.electronics_serial_units u WHERE u.shop_id=NEW.shop_id
      AND u.product_id=NEW.product_id AND u.state IN ('AVAILABLE','ALLOCATED') AND NOT EXISTS(
        SELECT 1 FROM public.electronics_serial_pack_memberships m
         WHERE m.shop_id=u.shop_id AND m.unit_id=u.id AND m.product_id=u.product_id
           AND m.receipt_line_id=u.receipt_line_id)
    ) OR EXISTS(
    SELECT 1 FROM public.electronics_serial_units u
      JOIN public.electronics_serial_pack_memberships m ON m.shop_id=u.shop_id AND m.unit_id=u.id
      WHERE u.shop_id=NEW.shop_id AND u.product_id=NEW.product_id AND u.state='ALLOCATED'
        AND (m.box_id IS NOT NULL OR NOT EXISTS(
          SELECT 1 FROM public.line_location_reservations r
          WHERE r.shop_id=u.shop_id AND r.product_id=u.product_id
            AND r.invoice_line_id=u.invoice_line_id AND r.source_location_id=m.location_id))
    ) OR EXISTS(
    SELECT 1 FROM public.line_location_reservations r
      WHERE r.shop_id=NEW.shop_id AND r.product_id=NEW.product_id AND r.reserved_base<>(
        SELECT count(*) FROM public.electronics_serial_units u
        JOIN public.electronics_serial_pack_memberships m ON m.shop_id=u.shop_id AND m.unit_id=u.id
        WHERE u.shop_id=r.shop_id AND u.product_id=r.product_id AND u.invoice_line_id=r.invoice_line_id
          AND u.state='ALLOCATED' AND m.location_id=r.source_location_id AND m.box_id IS NULL)
    ) THEN
    RAISE EXCEPTION 'G16_SERIAL_LOCATION_CONSERVATION_UNPROVEN' USING ERRCODE='23514';
  END IF;
  RETURN NULL;
END $verify$;
ALTER FUNCTION public.g16_serial_verify_location_event() OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.g16_serial_verify_location_event() FROM PUBLIC,ozzyl_app;
CREATE CONSTRAINT TRIGGER g16_serial_exact_location_event
  AFTER INSERT ON public.location_stock_events DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.g16_serial_verify_location_event();
