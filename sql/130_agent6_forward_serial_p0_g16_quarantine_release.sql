-- Exact release of a transfer-quarantined loose serial, original custody and original location ledger only.
-- Requires exact supplier return candidate; no new stock ledger or money mutation.
ALTER TABLE public.location_stock_events DROP CONSTRAINT location_stock_events_source_kind_check,
 ADD CONSTRAINT location_stock_events_source_kind_check CHECK(source_kind IN
 ('CUTOVER','TRANSFER_DISPATCH','TRANSFER_ACCEPT','TRANSFER_QUARANTINE','TRANSFER_RETURN','SALE','GRN','RESERVE','RELEASE','HANDOVER','RETURN','ADJUST','QUARANTINE_RELEASE'));
ALTER TABLE public.electronics_serial_events ADD COLUMN inspection_source_id uuid,
 ADD COLUMN inspection_destination_id uuid, ADD COLUMN inspection_transfer_id uuid,
 ADD CONSTRAINT serial_inspection_source_fk FOREIGN KEY(shop_id,inspection_source_id) REFERENCES public.inventory_locations(shop_id,id),
 ADD CONSTRAINT serial_inspection_destination_fk FOREIGN KEY(shop_id,inspection_destination_id) REFERENCES public.inventory_locations(shop_id,id),
 ADD CONSTRAINT serial_inspection_transfer_fk FOREIGN KEY(shop_id,inspection_transfer_id) REFERENCES public.branch_transfer_events(shop_id,id),
 ADD CONSTRAINT serial_inspection_evidence_check CHECK(
  (event_type='QUARANTINE_RELEASED' AND inspection_source_id IS NOT NULL AND inspection_destination_id IS NOT NULL
   AND inspection_source_id<>inspection_destination_id AND inspection_transfer_id IS NOT NULL
   AND transfer_event_id IS NULL AND order_return_id IS NULL AND supplier_return_id IS NULL
   AND invoice_line_id IS NULL AND handover_line_id IS NULL AND length(btrim(note))>=12)
  OR (event_type<>'QUARANTINE_RELEASED' AND inspection_source_id IS NULL AND inspection_destination_id IS NULL AND inspection_transfer_id IS NULL)),
 DROP CONSTRAINT electronics_serial_events_event_type_check,
 ADD CONSTRAINT electronics_serial_events_event_type_check CHECK(event_type IN
 ('RECEIVED','ALLOCATED','DELIVERED','RELEASED','RETURNED','RESTOCKED','SUPPLIER_RETURNED','REPLACED',
 'TRANSFER_DISPATCHED','TRANSFER_ACCEPTED','TRANSFER_QUARANTINED','TRANSFER_REVERSE_STARTED','TRANSFER_RETURN_RECEIVED','TRANSFER_LOST','QUARANTINE_RELEASED')),
 ADD CONSTRAINT serial_event_tenant_id UNIQUE(shop_id,id);
ALTER TABLE public.electronics_serial_units ADD COLUMN custody_inspection_id uuid,
 ADD CONSTRAINT serial_inspection_event_fk FOREIGN KEY(shop_id,custody_inspection_id) REFERENCES public.electronics_serial_events(shop_id,id);
CREATE UNIQUE INDEX serial_quarantine_release_once ON public.electronics_serial_events(shop_id,unit_id,inspection_transfer_id)
 WHERE event_type='QUARANTINE_RELEASED';
GRANT SELECT(custody_inspection_id) ON public.electronics_serial_units TO ozzyl_g16_bill_poster;
GRANT UPDATE(custody_inspection_id) ON public.electronics_serial_units TO ozzyl_g16_bill_poster;
GRANT INSERT(shop_id,location_id,product_id) ON public.location_stock TO ozzyl_g16_bill_poster;
CREATE FUNCTION public.g16_serial_inspection_history_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $g$
BEGIN
 IF NEW.event_type='QUARANTINE_RELEASED' AND (session_user<>'ozzyl_app' OR current_user<>'ozzyl_g16_bill_poster')
 THEN RAISE EXCEPTION 'G16_SERIAL_INSPECTION_HISTORY_DENIED' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $g$;
REVOKE ALL ON FUNCTION public.g16_serial_inspection_history_guard() FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
CREATE TRIGGER g16_serial_inspection_history_guard BEFORE INSERT ON public.electronics_serial_events
 FOR EACH ROW EXECUTE FUNCTION public.g16_serial_inspection_history_guard();

CREATE OR REPLACE FUNCTION public.g16_serial_transfer_custody_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $guard$
BEGIN
  IF TG_OP='UPDATE' AND NEW.custody_inspection_id IS DISTINCT FROM OLD.custody_inspection_id THEN
    IF current_user<>'ozzyl_g16_bill_poster' OR session_user<>'ozzyl_app' OR
       OLD.state<>'AVAILABLE' OR NEW.state<>'AVAILABLE' OR OLD.custody_phase<>'AT_LOCATION'
       OR NEW.custody_phase<>'AT_LOCATION' OR NEW.custody_transfer_line_id IS NOT NULL
       OR NEW.custody_event_id IS DISTINCT FROM OLD.custody_event_id
       OR (NEW.invoice_line_id,NEW.handover_line_id) IS DISTINCT FROM (OLD.invoice_line_id,OLD.handover_line_id)
       OR NOT EXISTS(SELECT 1 FROM public.electronics_serial_events e
        WHERE e.shop_id=NEW.shop_id AND e.id=NEW.custody_inspection_id AND e.unit_id=NEW.id
        AND e.event_type='QUARANTINE_RELEASED' AND e.inspection_source_id=OLD.custody_location_id
        AND e.inspection_destination_id=NEW.custody_location_id AND e.inspection_transfer_id=OLD.custody_event_id
        AND e.xmin::text=pg_current_xact_id()::text)
    THEN RAISE EXCEPTION 'G16_SERIAL_INSPECTION_CUSTODY_DENIED' USING ERRCODE='42501'; END IF;
    RETURN NEW;
  END IF;
 IF TG_OP='INSERT' THEN
   IF NEW.custody_phase<>'ORIGIN' OR NEW.custody_location_id IS NOT NULL OR
      NEW.custody_transfer_line_id IS NOT NULL OR NEW.custody_event_id IS NOT NULL OR NEW.custody_inspection_id IS NOT NULL
   THEN RAISE EXCEPTION 'SERIAL_CUSTODY_ORIGINAL_INTAKE_REQUIRED' USING ERRCODE='23514'; END IF;
   RETURN NEW;
 END IF;
 IF (NEW.custody_phase,NEW.custody_location_id,NEW.custody_transfer_line_id,NEW.custody_event_id)
 IS NOT DISTINCT FROM
 (OLD.custody_phase,OLD.custody_location_id,OLD.custody_transfer_line_id,OLD.custody_event_id)
 THEN RETURN NEW; END IF;
 IF current_user<>'ozzyl_g16_bill_poster' OR NOT pg_has_role(session_user,'ozzyl_g16_executor','USAGE')
  OR NEW.custody_event_id IS NULL OR NEW.custody_event_id IS NOT DISTINCT FROM OLD.custody_event_id
  OR NEW.custody_phase='ORIGIN'
  OR (NEW.invoice_line_id,NEW.handover_line_id) IS DISTINCT FROM (OLD.invoice_line_id,OLD.handover_line_id)
  OR OLD.state<>'AVAILABLE'
  OR (NEW.state<>'AVAILABLE' AND NOT (NEW.state='TRANSFER_LOST' AND NEW.custody_phase='LOST'))
  OR NOT EXISTS(SELECT 1 FROM public.branch_transfer_events e
    WHERE e.shop_id=NEW.shop_id AND e.id=NEW.custody_event_id
      AND e.action IN ('DISPATCH','RECEIVE','RETURN_RECEIVE')
      AND e.xmin::text=pg_current_xact_id()::text)
 THEN RAISE EXCEPTION 'SERIAL_CUSTODY_RESTRICTED_ORIGINAL_TRANSFER_ONLY' USING ERRCODE='42501'; END IF;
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



CREATE FUNCTION public.g16_serial_release_quarantine(p_shop uuid,p_unit uuid,p_source uuid,p_dest uuid,p_actor uuid,p_session text,p_epoch bigint,p_expected_transfer uuid,p_note text)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE u record; p uuid; loc record; src record; dst record; eid uuid;
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM NULLIF(current_setting('app.shop_id',true),'')::uuid
  OR p_source=p_dest OR p_expected_transfer IS NULL OR length(btrim(COALESCE(p_note,''))) NOT BETWEEN 12 AND 400
 THEN RAISE EXCEPTION 'G16_SERIAL_INSPECTION_PRINCIPAL_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,'OWNER',true);
 PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' AND epoch=p_epoch FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_SERIAL_INSPECTION_EPOCH_CHANGED' USING ERRCODE='42501'; END IF;
 FOR loc IN SELECT * FROM public.inventory_locations WHERE shop_id=p_shop AND id IN(p_source,p_dest) ORDER BY id FOR SHARE LOOP
  IF NOT loc.active OR (loc.id=p_source AND loc.kind<>'QUARANTINE') OR (loc.id=p_dest AND loc.kind NOT IN('SALEABLE','WAREHOUSE'))
  THEN RAISE EXCEPTION 'G16_SERIAL_INSPECTION_LOCATION_INVALID' USING ERRCODE='23514'; END IF;
  IF loc.branch_id IS NOT NULL THEN PERFORM public.g16_lock_active_branch(p_shop,loc.branch_id,p_actor,'OWNER'); END IF;
 END LOOP;
 IF (SELECT count(*) FROM public.inventory_locations WHERE shop_id=p_shop AND id IN(p_source,p_dest))<>2
 THEN RAISE EXCEPTION 'G16_SERIAL_INSPECTION_LOCATION_INVALID' USING ERRCODE='23514'; END IF;
 -- Same branch only; another branch requires its original transfer after release.
 IF (SELECT branch_id FROM public.inventory_locations WHERE shop_id=p_shop AND id=p_source)
   IS DISTINCT FROM (SELECT branch_id FROM public.inventory_locations WHERE shop_id=p_shop AND id=p_dest)
 THEN RAISE EXCEPTION 'G16_SERIAL_INSPECTION_SAME_BRANCH_REQUIRED' USING ERRCODE='23514'; END IF;
 SELECT product_id INTO p FROM public.electronics_serial_units WHERE shop_id=p_shop AND id=p_unit;
 PERFORM 1 FROM public.catalog_products WHERE shop_id=p_shop AND id=p AND active AND track_stock AND unit_code='PCS' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_SERIAL_INSPECTION_PRODUCT_INVALID' USING ERRCODE='23514'; END IF;
 SELECT id,state,invoice_line_id,handover_line_id,custody_phase,custody_location_id,custody_event_id,receipt_line_id
 INTO u FROM public.electronics_serial_units WHERE shop_id=p_shop AND id=p_unit FOR UPDATE;
 IF NOT FOUND OR u.state<>'AVAILABLE' OR u.custody_phase<>'AT_LOCATION' OR u.custody_location_id IS DISTINCT FROM p_source
  OR u.custody_event_id IS DISTINCT FROM p_expected_transfer OR u.invoice_line_id IS NOT NULL OR u.handover_line_id IS NOT NULL
  OR NOT EXISTS(SELECT 1 FROM public.electronics_serial_pack_memberships m WHERE m.shop_id=p_shop AND m.unit_id=p_unit AND m.product_id=p AND m.receipt_line_id=u.receipt_line_id AND m.box_id IS NULL)
  OR NOT EXISTS(SELECT 1 FROM public.electronics_serial_events e JOIN public.branch_transfer_events t
    ON t.shop_id=e.shop_id AND t.id=e.transfer_event_id AND t.action='RECEIVE'
    JOIN public.location_stock_events l ON l.shop_id=t.shop_id AND l.source_id=t.id AND l.source_kind='TRANSFER_QUARANTINE'
      AND l.location_id=p_source AND l.product_id=p AND l.actor_user_id=t.actor_user_id
    WHERE e.shop_id=p_shop AND e.unit_id=p_unit AND e.transfer_event_id=p_expected_transfer AND e.event_type='TRANSFER_QUARANTINED')
 THEN RAISE EXCEPTION 'G16_SERIAL_INSPECTION_ORIGINAL_QUARANTINE_REQUIRED' USING ERRCODE='23514'; END IF;
 PERFORM public.g16_serial_assert_custody_conservation(p_shop,p);
 INSERT INTO public.location_stock(shop_id,location_id,product_id) VALUES(p_shop,p_dest,p) ON CONFLICT DO NOTHING;
 PERFORM 1 FROM public.location_stock WHERE shop_id=p_shop AND product_id=p AND location_id IN(p_source,p_dest) ORDER BY location_id FOR UPDATE;
 SELECT physical_base,reserved_base,revision INTO src FROM public.location_stock WHERE shop_id=p_shop AND product_id=p AND location_id=p_source;
 SELECT physical_base,reserved_base,revision INTO dst FROM public.location_stock WHERE shop_id=p_shop AND product_id=p AND location_id=p_dest;
 IF src.physical_base IS NULL OR src.physical_base<1 OR src.reserved_base<>0 OR dst.physical_base IS NULL OR dst.physical_base>=1000000000
 THEN RAISE EXCEPTION 'G16_SERIAL_INSPECTION_STOCK_MISMATCH' USING ERRCODE='23514'; END IF;
 INSERT INTO public.electronics_serial_events(shop_id,unit_id,event_type,actor_user_id,note,inspection_source_id,inspection_destination_id,inspection_transfer_id)
 VALUES(p_shop,p_unit,'QUARANTINE_RELEASED',p_actor,btrim(p_note),p_source,p_dest,p_expected_transfer) RETURNING id INTO eid;
 UPDATE public.location_stock SET physical_base=physical_base-1,revision=revision+1 WHERE shop_id=p_shop AND product_id=p AND location_id=p_source AND revision=src.revision;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_SERIAL_INSPECTION_STOCK_RACE' USING ERRCODE='23514'; END IF;
 UPDATE public.location_stock SET physical_base=physical_base+1,revision=revision+1 WHERE shop_id=p_shop AND product_id=p AND location_id=p_dest AND revision=dst.revision;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_SERIAL_INSPECTION_STOCK_RACE' USING ERRCODE='23514'; END IF;
 UPDATE public.electronics_serial_units SET custody_location_id=p_dest,custody_inspection_id=eid WHERE shop_id=p_shop AND id=p_unit AND custody_location_id=p_source;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_SERIAL_INSPECTION_UNIT_RACE' USING ERRCODE='23514'; END IF;
 INSERT INTO public.location_stock_events(shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id)
 VALUES(p_shop,p_source,p,'QUARANTINE_RELEASE',eid,src.physical_base,-1,src.physical_base-1,0,0,0,p_actor),
 (p_shop,p_dest,p,'QUARANTINE_RELEASE',eid,dst.physical_base,1,dst.physical_base+1,dst.reserved_base,0,dst.reserved_base,p_actor);
 PERFORM public.g16_serial_assert_custody_conservation(p_shop,p);
 RETURN eid;
END $f$;
ALTER FUNCTION public.g16_serial_release_quarantine(uuid,uuid,uuid,uuid,uuid,text,bigint,uuid,text) OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.g16_serial_release_quarantine(uuid,uuid,uuid,uuid,uuid,text,bigint,uuid,text) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
GRANT EXECUTE ON FUNCTION public.g16_serial_release_quarantine(uuid,uuid,uuid,uuid,uuid,text,bigint,uuid,text) TO ozzyl_app;
