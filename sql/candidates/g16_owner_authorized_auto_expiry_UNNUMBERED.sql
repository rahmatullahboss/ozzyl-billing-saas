-- QA-only original invoice-specific owner delegation; no login/credentials or production activation.
DO $role$ DECLARE r record; BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ozzyl_g16_expiry_executor') THEN
  CREATE ROLE ozzyl_g16_expiry_executor NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
 END IF;
 SELECT * INTO r FROM pg_roles WHERE rolname='ozzyl_g16_expiry_executor';
 IF r.rolcanlogin OR r.rolinherit OR r.rolsuper OR r.rolbypassrls OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication
 OR EXISTS(SELECT 1 FROM pg_auth_members WHERE roleid=r.oid OR member=r.oid)
 OR has_schema_privilege(r.oid,'public','CREATE')
 THEN RAISE EXCEPTION 'G16_EXPIRY_EXECUTOR_UNSAFE' USING ERRCODE='42501'; END IF;
END $role$;
GRANT USAGE ON SCHEMA public TO ozzyl_g16_expiry_executor;
ALTER TABLE public.invoices ADD COLUMN reservation_auto_release_by uuid REFERENCES public.users(id);
ALTER TABLE public.invoices ADD CONSTRAINT g16_auto_expiry_original_owner CHECK(reservation_auto_release_by IS NULL OR (reservation_expires_on IS NOT NULL AND reservation_auto_release_by=cashier_user_id));
CREATE INDEX g16_auto_expiry_due_idx ON public.invoices(shop_id,reservation_expires_on,id)
 WHERE reservation_auto_release_by IS NOT NULL AND status='POSTED';
GRANT UPDATE(reservation_auto_release_by,status,delivery_stage,voided_at,voided_by,void_reason,void_branch_id,updated_at) ON public.invoices TO ozzyl_g16_bill_poster;
GRANT INSERT ON public.audit_events TO ozzyl_g16_bill_poster;
GRANT SELECT ON public.invoice_order_returns,public.refund_records TO ozzyl_g16_bill_poster;
GRANT SELECT(shop_id,product_id) ON public.product_pack_allocations,public.product_bundle_components TO ozzyl_g16_bill_poster;
GRANT SELECT(shop_id,product_id,base_units_per_unit) ON public.product_selling_units TO ozzyl_g16_bill_poster;

CREATE FUNCTION public.g16_guard_auto_expiry_delegation() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $guard$
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.reservation_auto_release_by IS NOT NULL THEN RAISE EXCEPTION 'G16_AUTO_EXPIRY_ORIGINAL_WRITER_REQUIRED' USING ERRCODE='42501'; END IF;
 ELSIF NEW.reservation_auto_release_by IS DISTINCT FROM OLD.reservation_auto_release_by AND
  (OLD.reservation_auto_release_by IS NOT NULL OR current_user<>'ozzyl_g16_bill_poster') THEN
  RAISE EXCEPTION 'G16_AUTO_EXPIRY_DELEGATION_IMMUTABLE' USING ERRCODE='42501';
 END IF;
 RETURN NEW;
END $guard$;
CREATE TRIGGER g16_auto_expiry_delegation_guard BEFORE INSERT OR UPDATE OF reservation_auto_release_by ON public.invoices
 FOR EACH ROW EXECUTE FUNCTION public.g16_guard_auto_expiry_delegation();
REVOKE ALL ON FUNCTION public.g16_guard_auto_expiry_delegation() FROM PUBLIC,ozzyl_app,ozzyl_g16_executor,ozzyl_g16_expiry_executor;

CREATE FUNCTION public.g16_expiry_ordinary_line(p_shop uuid,p_line uuid) RETURNS boolean LANGUAGE sql SET search_path=pg_catalog,public AS $line$
 SELECT EXISTS(SELECT 1 FROM public.invoice_lines l JOIN public.catalog_products p ON p.shop_id=l.shop_id AND p.id=l.product_id
 WHERE l.shop_id=p_shop AND l.id=p_line AND l.requires_delivery AND l.delivered_quantity=0 AND l.reserved_pieces>0
 AND l.source_location_id IS NOT NULL AND l.unit_code='PCS' AND l.selling_factor IS NULL AND l.selling_unit_id IS NULL
 AND l.bundle_base_factor IS NULL AND l.scale_base_units IS NULL AND p.active AND p.track_stock AND p.unit_code='PCS'
 AND NOT EXISTS(SELECT 1 FROM public.electronics_product_profiles e WHERE e.shop_id=l.shop_id AND e.product_id=l.product_id AND e.serial_tracking_enabled)
 AND NOT EXISTS(SELECT 1 FROM public.electronics_serial_units e WHERE e.shop_id=l.shop_id AND e.product_id=l.product_id)
 AND NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls e WHERE e.shop_id=l.shop_id AND e.product_id=l.product_id)
 AND NOT EXISTS(SELECT 1 FROM public.product_pack_allocations e WHERE e.shop_id=l.shop_id AND e.product_id=l.product_id)
 AND NOT EXISTS(SELECT 1 FROM public.catalog_product_variants e WHERE e.shop_id=l.shop_id AND e.product_id=l.product_id)
 AND NOT EXISTS(SELECT 1 FROM public.product_bundle_components e WHERE e.shop_id=l.shop_id AND e.product_id=l.product_id)
 AND NOT EXISTS(SELECT 1 FROM public.product_selling_units e WHERE e.shop_id=l.shop_id AND e.product_id=l.product_id AND e.base_units_per_unit<>1))
$line$;
REVOKE ALL ON FUNCTION public.g16_expiry_ordinary_line(uuid,uuid) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor,ozzyl_g16_expiry_executor;
ALTER FUNCTION public.g16_expiry_ordinary_line(uuid,uuid) OWNER TO ozzyl_g16_bill_poster;

CREATE FUNCTION public.g16_assert_expiry_delegation(p_shop uuid,p_owner uuid,p_branch uuid) RETURNS boolean
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
BEGIN
 IF NOT pg_has_role(session_user,'ozzyl_g16_expiry_executor','USAGE') OR p_shop IS NULL
 OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 THEN RAISE EXCEPTION 'G16_AUTO_EXPIRY_EXECUTOR_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM public.memberships m JOIN public.shops s ON s.id=m.shop_id
 WHERE m.shop_id=p_shop AND m.user_id=p_owner AND m.role='OWNER' AND m.active AND m.invite_revoked_at IS NULL
 AND s.subscription_disabled_at IS NULL AND (s.subscription_mode='ONGOING' OR s.active_until>clock_timestamp()) FOR SHARE OF m,s;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_AUTO_EXPIRY_DELEGATION_REVOKED' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM public.branches b WHERE b.shop_id=p_shop AND b.id=p_branch AND b.active FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_BRANCH_INACTIVE' USING ERRCODE='42501'; END IF;
 RETURN true;
END $f$;
REVOKE ALL ON FUNCTION public.g16_assert_expiry_delegation(uuid,uuid,uuid) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor,ozzyl_g16_expiry_executor;
ALTER FUNCTION public.g16_assert_expiry_delegation(uuid,uuid,uuid) OWNER TO ozzyl_g16_authority_reader;
GRANT EXECUTE ON FUNCTION public.g16_assert_expiry_delegation(uuid,uuid,uuid) TO ozzyl_g16_bill_poster;

CREATE FUNCTION public.g16_authorize_original_auto_expiry(p_shop uuid,p_invoice uuid,p_actor uuid,p_session text)
 RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE i record;
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS NULL OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 THEN RAISE EXCEPTION 'G16_AUTO_EXPIRY_OWNER_REQUIRED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,'OWNER',true);
 PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_AUTO_EXPIRY_NOT_ACTIVE' USING ERRCODE='42501'; END IF;
 SELECT *,xmin::text AS source_xid INTO i FROM public.invoices WHERE shop_id=p_shop AND id=p_invoice FOR UPDATE;
 IF NOT FOUND OR i.source_xid<>pg_current_xact_id()::text OR i.cashier_user_id<>p_actor
 OR NOT i.tracked_order OR i.status<>'POSTED' OR i.delivery_stage<>'PENDING' OR i.paid_minor<>0
 OR i.reservation_expires_on IS NULL OR i.reservation_auto_release_by IS NOT NULL
 OR EXISTS(SELECT 1 FROM public.invoice_payments WHERE shop_id=p_shop AND invoice_id=p_invoice)
 OR EXISTS(SELECT 1 FROM public.invoice_handovers WHERE shop_id=p_shop AND invoice_id=p_invoice)
 OR NOT EXISTS(SELECT 1 FROM public.invoice_lines WHERE shop_id=p_shop AND invoice_id=p_invoice)
 OR EXISTS(SELECT 1 FROM public.invoice_lines l WHERE l.shop_id=p_shop AND l.invoice_id=p_invoice
  AND (NOT public.g16_expiry_ordinary_line(p_shop,l.id) OR NOT EXISTS(SELECT 1 FROM public.line_location_reservations r
   WHERE r.shop_id=l.shop_id AND r.invoice_id=p_invoice AND r.invoice_line_id=l.id AND r.source_location_id=l.source_location_id
   AND r.product_id=l.product_id AND r.reserved_base=l.reserved_pieces AND r.xmin::text=pg_current_xact_id()::text)))
 THEN RAISE EXCEPTION 'G16_AUTO_EXPIRY_ORIGINAL_PCS_REQUIRED' USING ERRCODE='23514'; END IF;
 PERFORM public.g16_lock_active_branch(p_shop,i.issue_branch_id,p_actor,'OWNER');
 UPDATE public.invoices SET reservation_auto_release_by=p_actor WHERE shop_id=p_shop AND id=p_invoice;
 RETURN FOUND;
END $f$;
REVOKE ALL ON FUNCTION public.g16_authorize_original_auto_expiry(uuid,uuid,uuid,text) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor,ozzyl_g16_expiry_executor;
ALTER FUNCTION public.g16_authorize_original_auto_expiry(uuid,uuid,uuid,text) OWNER TO ozzyl_g16_bill_poster;
GRANT EXECUTE ON FUNCTION public.g16_authorize_original_auto_expiry(uuid,uuid,uuid,text) TO ozzyl_app;

CREATE OR REPLACE FUNCTION public.g16_fence_legacy_stock()
RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $g16billfence$
BEGIN
  IF (NEW.stock_on_hand,NEW.reserved_pieces)
       IS DISTINCT FROM (OLD.stock_on_hand,OLD.reserved_pieces)
     AND EXISTS(SELECT 1 FROM public.g16_shop_authority a
       WHERE a.shop_id=OLD.shop_id AND a.mode='ACTIVE')
     AND NOT pg_has_role(session_user,'ozzyl_g16_executor','USAGE')
     AND NOT (current_user='ozzyl_g16_bill_poster' AND (session_user='ozzyl_app'
         OR (pg_has_role(session_user,'ozzyl_g16_expiry_executor','USAGE')
             AND NEW.stock_on_hand=OLD.stock_on_hand AND NEW.reserved_pieces<OLD.reserved_pieces)))
  THEN RAISE EXCEPTION 'G16_LEGACY_STOCK_WRITER_FENCED' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END $g16billfence$;
CREATE OR REPLACE FUNCTION public.g16_apply_original_tracked_order_line(
  p_shop uuid,p_invoice uuid,p_line uuid,p_location uuid,
  p_actor uuid,p_session_hash text,p_role text,p_epoch bigint,
  p_action text,p_handover uuid DEFAULT NULL,p_quantity text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public AS $g16_order$
DECLARE
  v_invoice record;
  v_line record;
  v_product record;
  v_location record;
  v_stock record;
  v_claim record;
  v_pieces bigint;
  v_required numeric;
  v_handover_line uuid;
  v_total_physical bigint;
  v_total_reserved bigint;
  v_in_transit bigint;
  v_claimed bigint;
  v_unhanded numeric;
  v_after_physical bigint;
  v_after_reserved bigint;
  v_worker boolean:=pg_has_role(session_user,'ozzyl_g16_expiry_executor','USAGE');
BEGIN
  IF p_shop IS NULL OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
     OR p_role IS NULL OR p_role NOT IN('OWNER','CASHIER') OR p_action IS NULL OR p_action NOT IN('RESERVE','HANDOVER','RELEASE')
     OR (v_worker AND (p_action<>'RELEASE' OR p_role<>'OWNER' OR p_session_hash IS NOT NULL OR p_handover IS NOT NULL OR p_quantity IS NOT NULL))
     OR (NOT v_worker AND (session_user<>'ozzyl_app' OR length(COALESCE(p_session_hash,''))<16))
  THEN RAISE EXCEPTION 'G16_ORDER_PRINCIPAL_DENIED' USING ERRCODE='42501'; END IF;
  IF NOT v_worker THEN PERFORM public.g16_assert_actor(p_shop,p_actor,p_session_hash,p_role,false); END IF;
  IF NOT EXISTS(
    SELECT 1 FROM public.g16_shop_authority
    WHERE shop_id=p_shop AND mode='ACTIVE' AND epoch=p_epoch FOR SHARE
  ) THEN RAISE EXCEPTION 'G16_ORDER_AUTHORITY_CHANGED' USING ERRCODE='42501'; END IF;

  -- Same canonical row-lock sequence as the original stock engine:
  -- invoice -> invoice line -> product -> source location.
  SELECT id,status,tracked_order,paid_minor,issue_branch_id,cashier_user_id,
         xmin::text AS original_xid INTO v_invoice
    FROM public.invoices WHERE shop_id=p_shop AND id=p_invoice FOR UPDATE;
  IF NOT FOUND OR v_invoice.tracked_order IS DISTINCT FROM true
     OR v_invoice.status<>'POSTED'
  THEN RAISE EXCEPTION 'G16_ORDER_NOT_POSTED' USING ERRCODE='23514'; END IF;
  IF p_action='RESERVE' AND (
     v_invoice.cashier_user_id IS DISTINCT FROM p_actor
     OR v_invoice.original_xid<>pg_current_xact_id()::text)
  THEN RAISE EXCEPTION 'G16_ORDER_NEW_SOURCE_REQUIRED' USING ERRCODE='42501'; END IF;

  SELECT id,invoice_id,product_id,description,quantity,unit_code,
         selling_factor,selling_unit_id,base_stock_units,
         bundle_base_factor,scale_base_units,requires_delivery,
         delivered_quantity,reserved_pieces,source_location_id,
         xmin::text AS original_xid
    INTO v_line FROM public.invoice_lines
    WHERE shop_id=p_shop AND invoice_id=p_invoice AND id=p_line FOR UPDATE;
  IF NOT FOUND OR v_line.product_id IS NULL OR v_line.requires_delivery IS DISTINCT FROM true
     OR v_line.unit_code IS DISTINCT FROM 'PCS'
     OR v_line.bundle_base_factor IS NOT NULL OR v_line.scale_base_units IS NOT NULL
     OR (v_line.selling_unit_id IS NULL)<>(v_line.selling_factor IS NULL)
     OR (v_line.selling_unit_id IS NULL)<>(v_line.base_stock_units IS NULL)
  THEN RAISE EXCEPTION 'G16_ORDER_UNSUPPORTED_SOURCE_LINE' USING ERRCODE='23514'; END IF;

  v_required:=v_line.quantity*COALESCE(v_line.selling_factor,1);
  IF v_required IS NULL OR v_required<1 OR v_required>1000000000
     OR v_required<>trunc(v_required)
     OR (v_line.selling_unit_id IS NOT NULL AND v_line.base_stock_units IS DISTINCT FROM v_required)
  THEN RAISE EXCEPTION 'G16_ORDER_NON_PCS_QUANTITY' USING ERRCODE='23514'; END IF;

  SELECT id,name,active,track_stock,unit_code,stock_on_hand,reserved_pieces
    INTO v_product FROM public.catalog_products
    WHERE shop_id=p_shop AND id=v_line.product_id FOR UPDATE;
  IF NOT FOUND OR v_product.active IS DISTINCT FROM true
     OR v_product.track_stock IS DISTINCT FROM true
     OR v_product.unit_code IS DISTINCT FROM 'PCS'
     OR v_product.name IS DISTINCT FROM v_line.description
  THEN RAISE EXCEPTION 'G16_ORDER_PRODUCT_IDENTITY_INVALID' USING ERRCODE='23514'; END IF;
  -- A00 integration interface: original serial allocation is still performed
  -- by the original Electronics adapter in the SAME caller transaction.
  -- The independently reviewed SERIAL-P0 trigger must be installed before
  -- admitting a tracked serial product. Never grant a second stock writer.
  IF EXISTS(SELECT 1 FROM public.electronics_product_profiles e
      WHERE e.shop_id=p_shop AND e.product_id=v_product.id
        AND e.serial_tracking_enabled=true)
    AND (to_regprocedure('public.g16_serial_unit_custody_guard()') IS NULL
      OR to_regprocedure('public.g16_serial_verify_location_event()') IS NULL)
  THEN RAISE EXCEPTION 'G16_ORDER_SERIAL_CUSTODY_NOT_CERTIFIED'
    USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM public.pharmacy_product_controls c
      WHERE c.shop_id=p_shop AND c.product_id=v_product.id)
  THEN RAISE EXCEPTION 'G16_ORDER_BATCH_CUSTODY_NOT_CERTIFIED'
    USING ERRCODE='23514'; END IF;
  SELECT id,branch_id,kind,active INTO v_location FROM public.inventory_locations
    WHERE shop_id=p_shop AND id=p_location FOR SHARE;
  IF NOT FOUND OR v_location.kind<>'SALEABLE' OR v_location.active IS DISTINCT FROM true
     OR v_location.branch_id IS NULL
     OR v_invoice.issue_branch_id IS DISTINCT FROM v_location.branch_id
  THEN RAISE EXCEPTION 'G16_ORDER_SOURCE_LOCATION_INVALID' USING ERRCODE='42501'; END IF;
  IF v_worker THEN
    PERFORM public.g16_assert_expiry_delegation(p_shop,p_actor,v_location.branch_id);
    IF NOT EXISTS(SELECT 1 FROM public.invoices i WHERE i.shop_id=p_shop AND i.id=p_invoice
     AND i.reservation_auto_release_by=p_actor AND i.reservation_expires_on<(clock_timestamp() AT TIME ZONE 'Asia/Dhaka')::date
     AND i.paid_minor=0 AND i.delivery_stage IN ('PENDING','READY'))
     OR EXISTS(SELECT 1 FROM public.invoice_payments WHERE shop_id=p_shop AND invoice_id=p_invoice)
     OR EXISTS(SELECT 1 FROM public.invoice_handovers WHERE shop_id=p_shop AND invoice_id=p_invoice)
     OR EXISTS(SELECT 1 FROM public.invoice_order_returns WHERE shop_id=p_shop AND invoice_id=p_invoice)
     OR NOT public.g16_expiry_ordinary_line(p_shop,p_line)
    THEN RAISE EXCEPTION 'G16_AUTO_EXPIRY_SOURCE_DENIED' USING ERRCODE='42501'; END IF;
  ELSE PERFORM public.g16_lock_active_branch(p_shop,v_location.branch_id,p_actor,p_role); END IF;

  -- Prior to every mutation, all physical and active reservation sources must
  -- reconcile to the ONE original global catalog stock.
  SELECT COALESCE(SUM(physical_base),0)::bigint,
         COALESCE(SUM(reserved_base),0)::bigint
    INTO v_total_physical,v_total_reserved FROM public.location_stock
    WHERE shop_id=p_shop AND product_id=v_product.id;
  SELECT COALESCE(SUM(
      dispatched_base-accepted_base-quarantined_base-lost_base-return_received_base
    ),0)::bigint INTO v_in_transit FROM public.branch_transfer_lines
    WHERE shop_id=p_shop AND product_id=v_product.id;
  SELECT COALESCE(SUM(reserved_base),0)::bigint INTO v_claimed
    FROM public.line_location_reservations
    WHERE shop_id=p_shop AND product_id=v_product.id;
  IF v_total_physical+v_in_transit<>v_product.stock_on_hand
     OR v_total_reserved<>v_product.reserved_pieces
     OR v_claimed<>v_product.reserved_pieces
  THEN RAISE EXCEPTION 'G16_ORDER_OPENING_OR_RESERVATION_UNPROVEN'
     USING ERRCODE='23514'; END IF;
  SELECT physical_base,reserved_base,revision INTO v_stock
    FROM public.location_stock
    WHERE shop_id=p_shop AND location_id=p_location AND product_id=v_product.id
    FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'G16_ORDER_LOCATION_STOCK_UNPROVEN'
    USING ERRCODE='23514'; END IF;
  -- A matching total alone does not prove original opening/GRN custody.
  -- Every source shelf must have an independently committed original
  -- cutover/receiving/transfer receipt event before a new reservation.
  IF NOT EXISTS(SELECT 1 FROM public.location_stock_events e
      WHERE e.shop_id=p_shop AND e.product_id=v_product.id
        AND e.location_id=p_location
        AND e.source_kind IN('CUTOVER','GRN','TRANSFER_ACCEPT','TRANSFER_RETURN'))
  THEN RAISE EXCEPTION 'G16_ORDER_OPENING_PROVENANCE_MISSING'
    USING ERRCODE='23514'; END IF;
  IF p_action='RESERVE' THEN
    IF v_invoice.paid_minor<>0 OR EXISTS(SELECT 1 FROM public.invoice_payments p
       WHERE p.shop_id=p_shop AND p.invoice_id=p_invoice)
       OR v_line.original_xid<>pg_current_xact_id()::text
       OR v_line.source_location_id IS NOT NULL
       OR v_line.reserved_pieces<>0 OR v_line.delivered_quantity<>0
       OR p_handover IS NOT NULL OR p_quantity IS NOT NULL
       OR EXISTS(SELECT 1 FROM public.line_location_reservations
          WHERE shop_id=p_shop AND invoice_line_id=p_line)
    THEN RAISE EXCEPTION 'G16_ORDER_ALREADY_RESERVED_OR_STALE'
      USING ERRCODE='23514'; END IF;
    v_pieces:=v_required::bigint;
    IF v_stock.physical_base-v_stock.reserved_base<v_pieces
       OR v_product.stock_on_hand-v_product.reserved_pieces<v_pieces
    THEN RAISE EXCEPTION 'G16_ORDER_SOURCE_INSUFFICIENT' USING ERRCODE='23514'; END IF;
    UPDATE public.location_stock
      SET reserved_base=reserved_base+v_pieces,revision=revision+1
      WHERE shop_id=p_shop AND location_id=p_location AND product_id=v_product.id
        AND revision=v_stock.revision;
    IF NOT FOUND THEN RAISE EXCEPTION 'G16_ORDER_LOCATION_RACE' USING ERRCODE='23514'; END IF;
    UPDATE public.catalog_products
      SET reserved_pieces=reserved_pieces+v_pieces,updated_at=now()
      WHERE shop_id=p_shop AND id=v_product.id
        AND stock_on_hand-reserved_pieces>=v_pieces;
    IF NOT FOUND THEN RAISE EXCEPTION 'G16_ORDER_GLOBAL_RACE' USING ERRCODE='23514'; END IF;
    UPDATE public.invoice_lines
      SET reserved_pieces=v_pieces,source_location_id=p_location
      WHERE shop_id=p_shop AND invoice_id=p_invoice AND id=p_line
        AND reserved_pieces=0 AND source_location_id IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'G16_ORDER_LINE_RACE' USING ERRCODE='23514'; END IF;
    INSERT INTO public.line_location_reservations(
      shop_id,invoice_line_id,invoice_id,product_id,source_location_id,
      reserved_base,provenance_digest)
    VALUES(p_shop,p_line,p_invoice,v_product.id,p_location,
      v_pieces,md5(p_shop::text||':'||p_invoice::text||':'||p_line::text||':'||p_location::text||':'||v_pieces::text));
    INSERT INTO public.location_stock_events(
      shop_id,location_id,product_id,source_kind,source_id,
      before_physical_base,delta_physical_base,after_physical_base,
      before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id)
    VALUES(p_shop,p_location,v_product.id,'RESERVE',p_line,
      v_stock.physical_base,0,v_stock.physical_base,
      v_stock.reserved_base,v_pieces,v_stock.reserved_base+v_pieces,p_actor);
    RETURN jsonb_build_object('productId',v_product.id,'stockPieces',v_pieces);
  END IF;

  IF v_line.source_location_id IS DISTINCT FROM p_location
  THEN RAISE EXCEPTION 'G16_ORDER_SOURCE_LOCATION_MISMATCH' USING ERRCODE='23514'; END IF;
  SELECT reserved_base,product_id,invoice_id INTO v_claim
    FROM public.line_location_reservations
    WHERE shop_id=p_shop AND invoice_line_id=p_line FOR UPDATE;
  IF NOT FOUND OR v_claim.invoice_id IS DISTINCT FROM p_invoice
     OR v_claim.product_id IS DISTINCT FROM v_product.id
     OR v_claim.reserved_base IS DISTINCT FROM v_line.reserved_pieces
     OR v_stock.reserved_base<v_claim.reserved_base
  THEN RAISE EXCEPTION 'G16_ORDER_RESERVATION_CUSTODY_MISMATCH' USING ERRCODE='23514'; END IF;

  IF p_action='RELEASE' THEN
    IF v_invoice.paid_minor<>0 OR v_line.delivered_quantity<>0
       OR EXISTS(SELECT 1 FROM public.invoice_lines x
         WHERE x.shop_id=p_shop AND x.invoice_id=p_invoice AND x.delivered_quantity>0)
       OR EXISTS(SELECT 1 FROM public.invoice_order_partial_returns r
         WHERE r.shop_id=p_shop AND r.invoice_id=p_invoice)
       OR p_handover IS NOT NULL OR p_quantity IS NOT NULL
    THEN RAISE EXCEPTION 'G16_ORDER_CANCEL_ORIGINAL_SOURCE_REQUIRED'
      USING ERRCODE='23514'; END IF;
    v_pieces:=v_claim.reserved_base;
    UPDATE public.location_stock
      SET reserved_base=reserved_base-v_pieces,revision=revision+1
      WHERE shop_id=p_shop AND location_id=p_location AND product_id=v_product.id
        AND revision=v_stock.revision AND reserved_base>=v_pieces;
    IF NOT FOUND THEN RAISE EXCEPTION 'G16_ORDER_LOCATION_RELEASE_RACE' USING ERRCODE='23514'; END IF;
    UPDATE public.catalog_products
      SET reserved_pieces=reserved_pieces-v_pieces,updated_at=now()
      WHERE shop_id=p_shop AND id=v_product.id AND reserved_pieces>=v_pieces;
    IF NOT FOUND THEN RAISE EXCEPTION 'G16_ORDER_GLOBAL_RELEASE_RACE' USING ERRCODE='23514'; END IF;
    UPDATE public.invoice_lines SET reserved_pieces=0
      WHERE shop_id=p_shop AND id=p_line AND invoice_id=p_invoice AND reserved_pieces=v_pieces;
    IF NOT FOUND THEN RAISE EXCEPTION 'G16_ORDER_LINE_RELEASE_RACE' USING ERRCODE='23514'; END IF;
    DELETE FROM public.line_location_reservations
      WHERE shop_id=p_shop AND invoice_line_id=p_line AND reserved_base=v_pieces;
    IF NOT FOUND THEN RAISE EXCEPTION 'G16_ORDER_RESERVATION_RELEASE_RACE' USING ERRCODE='23514'; END IF;
    INSERT INTO public.location_stock_events(
      shop_id,location_id,product_id,source_kind,source_id,
      before_physical_base,delta_physical_base,after_physical_base,
      before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id)
    VALUES(p_shop,p_location,v_product.id,'RELEASE',p_line,
      v_stock.physical_base,0,v_stock.physical_base,
      v_stock.reserved_base,-v_pieces,v_stock.reserved_base-v_pieces,p_actor);
    RETURN jsonb_build_object('productId',v_product.id,'stockPieces',v_pieces);
  END IF;

  IF p_action='HANDOVER' THEN
    IF p_handover IS NULL OR p_quantity IS NULL
    THEN RAISE EXCEPTION 'G16_ORDER_HANDOVER_SOURCE_REQUIRED' USING ERRCODE='23514'; END IF;
    IF NOT EXISTS(SELECT 1 FROM public.invoice_handovers h
      WHERE h.shop_id=p_shop AND h.invoice_id=p_invoice AND h.id=p_handover
        AND h.handover_branch_id=v_location.branch_id
        AND h.actor_user_id=p_actor
        AND h.xmin::text=pg_current_xact_id()::text)
    THEN RAISE EXCEPTION 'G16_ORDER_NEW_HANDOVER_REQUIRED' USING ERRCODE='23514'; END IF;
    BEGIN
      v_required:=p_quantity::numeric;
    EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN
      RAISE EXCEPTION 'G16_ORDER_BAD_HANDOVER_QUANTITY' USING ERRCODE='23514';
    END;
    v_required:=v_required*COALESCE(v_line.selling_factor,1);
    IF v_required IS NULL OR v_required<1 OR v_required>1000000000
       OR v_required<>trunc(v_required)
    THEN RAISE EXCEPTION 'G16_ORDER_NON_PCS_HANDOVER_QUANTITY' USING ERRCODE='23514'; END IF;
    v_pieces:=v_required::bigint;
    SELECT COALESCE(SUM(unhanded_quantity),0) INTO v_unhanded
      FROM public.invoice_order_partial_return_lines
      WHERE shop_id=p_shop AND invoice_id=p_invoice AND invoice_line_id=p_line;
    IF v_pieces>v_claim.reserved_base OR v_stock.physical_base<v_pieces
       OR v_product.stock_on_hand<v_pieces
       OR v_line.delivered_quantity+p_quantity::numeric+v_unhanded>v_line.quantity
    THEN RAISE EXCEPTION 'G16_ORDER_OVERHANDOVER' USING ERRCODE='23514'; END IF;
    INSERT INTO public.invoice_handover_lines(shop_id,handover_id,invoice_line_id,quantity)
      VALUES(p_shop,p_handover,p_line,p_quantity::numeric) RETURNING id INTO v_handover_line;
    UPDATE public.invoice_lines
      SET delivered_quantity=delivered_quantity+p_quantity::numeric,
          reserved_pieces=reserved_pieces-v_pieces
      WHERE shop_id=p_shop AND invoice_id=p_invoice AND id=p_line
        AND reserved_pieces>=v_pieces;
    IF NOT FOUND THEN RAISE EXCEPTION 'G16_ORDER_LINE_HANDOVER_RACE' USING ERRCODE='23514'; END IF;
    UPDATE public.location_stock
      SET physical_base=physical_base-v_pieces,
          reserved_base=reserved_base-v_pieces,revision=revision+1
      WHERE shop_id=p_shop AND location_id=p_location AND product_id=v_product.id
        AND revision=v_stock.revision AND reserved_base>=v_pieces
        AND physical_base>=v_pieces;
    IF NOT FOUND THEN RAISE EXCEPTION 'G16_ORDER_LOCATION_HANDOVER_RACE' USING ERRCODE='23514'; END IF;
    UPDATE public.catalog_products
      SET stock_on_hand=stock_on_hand-v_pieces,
          reserved_pieces=reserved_pieces-v_pieces,updated_at=now()
      WHERE shop_id=p_shop AND id=v_product.id
        AND reserved_pieces>=v_pieces AND stock_on_hand>=v_pieces;
    IF NOT FOUND THEN RAISE EXCEPTION 'G16_ORDER_GLOBAL_HANDOVER_RACE' USING ERRCODE='23514'; END IF;
    IF v_claim.reserved_base=v_pieces THEN
      DELETE FROM public.line_location_reservations
        WHERE shop_id=p_shop AND invoice_line_id=p_line AND reserved_base=v_pieces;
    ELSE
      UPDATE public.line_location_reservations
        SET reserved_base=reserved_base-v_pieces
        WHERE shop_id=p_shop AND invoice_line_id=p_line AND reserved_base>=v_pieces;
    END IF;
    IF NOT FOUND THEN RAISE EXCEPTION 'G16_ORDER_CLAIM_HANDOVER_RACE' USING ERRCODE='23514'; END IF;
    INSERT INTO public.stock_movements(
      shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,
      after_pieces,reason,invoice_line_id,handover_line_id,location_id)
    VALUES(p_shop,v_product.id,p_actor,'SALE',-v_pieces,
      v_product.stock_on_hand,v_product.stock_on_hand-v_pieces,
      'Original tracked-order G16 handover',p_line,v_handover_line,p_location);
    INSERT INTO public.location_stock_events(
      shop_id,location_id,product_id,source_kind,source_id,
      before_physical_base,delta_physical_base,after_physical_base,
      before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id)
    VALUES(p_shop,p_location,v_product.id,'HANDOVER',v_handover_line,
      v_stock.physical_base,-v_pieces,v_stock.physical_base-v_pieces,
      v_stock.reserved_base,-v_pieces,v_stock.reserved_base-v_pieces,p_actor);
    RETURN jsonb_build_object('productId',v_product.id,'stockPieces',v_pieces,
      'handoverLineId',v_handover_line);
  END IF;
  RAISE EXCEPTION 'G16_ORDER_ACTION_INVALID' USING ERRCODE='23514';
END $g16_order$;

CREATE FUNCTION public.g16_due_auto_expiry_orders(p_shop uuid,p_limit integer)
 RETURNS TABLE(invoice_id uuid) LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
BEGIN
 IF NOT pg_has_role(session_user,'ozzyl_g16_expiry_executor','USAGE') OR p_shop IS NULL
 OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100
 THEN RAISE EXCEPTION 'G16_AUTO_EXPIRY_QUEUE_DENIED' USING ERRCODE='42501'; END IF;
 RETURN QUERY SELECT i.id FROM public.invoices i WHERE i.shop_id=p_shop AND i.tracked_order AND i.status='POSTED'
 AND i.delivery_stage IN ('PENDING','READY') AND i.paid_minor=0 AND i.reservation_auto_release_by IS NOT NULL
 AND i.reservation_expires_on<(clock_timestamp() AT TIME ZONE 'Asia/Dhaka')::date
 AND EXISTS(SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=p_shop AND a.mode='ACTIVE')
 AND NOT EXISTS(SELECT 1 FROM public.invoice_payments p WHERE p.shop_id=p_shop AND p.invoice_id=i.id)
 AND NOT EXISTS(SELECT 1 FROM public.invoice_handovers h WHERE h.shop_id=p_shop AND h.invoice_id=i.id)
 ORDER BY i.reservation_expires_on,i.id LIMIT p_limit;
END $f$;
REVOKE ALL ON FUNCTION public.g16_due_auto_expiry_orders(uuid,integer) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor,ozzyl_g16_expiry_executor;
ALTER FUNCTION public.g16_due_auto_expiry_orders(uuid,integer) OWNER TO ozzyl_g16_bill_poster;
GRANT EXECUTE ON FUNCTION public.g16_due_auto_expiry_orders(uuid,integer) TO ozzyl_g16_expiry_executor;

CREATE FUNCTION public.g16_expire_original_authorized_order(p_shop uuid,p_invoice uuid)
 RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE i record; l record; v_epoch bigint; qty bigint; why constant text:='Owner-authorized reservation deadline elapsed';
BEGIN
 IF NOT pg_has_role(session_user,'ozzyl_g16_expiry_executor','USAGE') OR p_shop IS NULL
 OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 THEN RAISE EXCEPTION 'G16_AUTO_EXPIRY_EXECUTOR_DENIED' USING ERRCODE='42501'; END IF;
 SELECT epoch INTO v_epoch FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' FOR SHARE;
 IF NOT FOUND THEN RETURN 'NOT_ACTIVE'; END IF;
 SELECT * INTO i FROM public.invoices WHERE shop_id=p_shop AND id=p_invoice FOR UPDATE;
 IF NOT FOUND OR i.reservation_auto_release_by IS NULL THEN RETURN 'NOT_AUTHORIZED'; END IF;
 IF i.status<>'POSTED' THEN RETURN 'CLOSED'; END IF;
 IF i.reservation_expires_on>=(clock_timestamp() AT TIME ZONE 'Asia/Dhaka')::date THEN RETURN 'NOT_DUE'; END IF;
 IF NOT i.tracked_order OR i.paid_minor<>0 OR i.delivery_stage NOT IN ('PENDING','READY')
 OR EXISTS(SELECT 1 FROM public.invoice_payments WHERE shop_id=p_shop AND invoice_id=p_invoice)
 OR EXISTS(SELECT 1 FROM public.invoice_handovers WHERE shop_id=p_shop AND invoice_id=p_invoice)
 OR EXISTS(SELECT 1 FROM public.invoice_order_returns WHERE shop_id=p_shop AND invoice_id=p_invoice)
 OR EXISTS(SELECT 1 FROM public.invoice_order_partial_returns WHERE shop_id=p_shop AND invoice_id=p_invoice)
 OR EXISTS(SELECT 1 FROM public.refund_records WHERE shop_id=p_shop AND invoice_id=p_invoice)
 THEN RETURN 'MANUAL_REVIEW'; END IF;
 PERFORM public.g16_assert_expiry_delegation(p_shop,i.reservation_auto_release_by,i.issue_branch_id);
 IF NOT EXISTS(SELECT 1 FROM public.invoice_lines WHERE shop_id=p_shop AND invoice_id=p_invoice)
 OR EXISTS(SELECT 1 FROM public.invoice_lines li WHERE li.shop_id=p_shop AND li.invoice_id=p_invoice AND NOT public.g16_expiry_ordinary_line(p_shop,li.id))
 THEN RETURN 'MANUAL_REVIEW'; END IF;
 FOR l IN SELECT id,product_id,source_location_id,reserved_pieces FROM public.invoice_lines
  WHERE shop_id=p_shop AND invoice_id=p_invoice ORDER BY product_id,id
 LOOP
  SELECT (public.g16_apply_original_tracked_order_line(p_shop,p_invoice,l.id,l.source_location_id,
   i.reservation_auto_release_by,NULL,'OWNER',v_epoch,'RELEASE',NULL,NULL)->>'stockPieces')::bigint INTO qty;
  IF qty IS DISTINCT FROM l.reserved_pieces THEN RAISE EXCEPTION 'G16_AUTO_EXPIRY_RELEASE_MISMATCH' USING ERRCODE='23514'; END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM public.line_location_reservations WHERE shop_id=p_shop AND invoice_id=p_invoice)
 OR EXISTS(SELECT 1 FROM public.invoice_lines WHERE shop_id=p_shop AND invoice_id=p_invoice AND reserved_pieces<>0)
 THEN RAISE EXCEPTION 'G16_AUTO_EXPIRY_RESERVATION_REMAINS' USING ERRCODE='23514'; END IF;
 UPDATE public.invoices SET status='VOIDED',delivery_stage='CANCELLED',voided_at=now(),voided_by=i.reservation_auto_release_by,
 void_reason=why,void_branch_id=i.issue_branch_id,updated_at=now() WHERE shop_id=p_shop AND id=p_invoice AND status='POSTED';
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_AUTO_EXPIRY_ORDER_RACE' USING ERRCODE='23514'; END IF;
 INSERT INTO public.audit_events(shop_id,user_id,action,target_id,detail) VALUES
 (p_shop,i.reservation_auto_release_by,'ORDER_CANCELLED',p_invoice,jsonb_build_object('reason',why,'reservationExpired',true,'expiresOn',i.reservation_expires_on,
 'automatic',true,'authorizedBy',i.reservation_auto_release_by,'executionPrincipal',session_user,'executionRole','ozzyl_g16_expiry_executor'));
 RETURN 'EXPIRED';
END $f$;
REVOKE ALL ON FUNCTION public.g16_expire_original_authorized_order(uuid,uuid) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor,ozzyl_g16_expiry_executor;
ALTER FUNCTION public.g16_expire_original_authorized_order(uuid,uuid) OWNER TO ozzyl_g16_bill_poster;
GRANT EXECUTE ON FUNCTION public.g16_expire_original_authorized_order(uuid,uuid) TO ozzyl_g16_expiry_executor;

DO $acl$ DECLARE r record; BEGIN
 FOR r IN SELECT c.oid,c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','f')
 LOOP
  IF has_table_privilege('ozzyl_g16_expiry_executor',r.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
 OR has_any_column_privilege('ozzyl_g16_expiry_executor',r.oid,'SELECT,INSERT,UPDATE,REFERENCES')
 THEN RAISE EXCEPTION 'G16_EXPIRY_EXECUTOR_RELATION_ACL_UNSAFE %',r.relname USING ERRCODE='42501'; END IF;
 END LOOP;
END $acl$;
