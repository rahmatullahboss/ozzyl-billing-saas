-- G16 P0 — isolated, UNNUMBERED atomic invoice/stock/branch integration candidate.
-- This is NOT a numbered migration, not deployed and cannot activate a shop.
-- Only a narrow, audited SECURITY DEFINER function may post into ACTIVE
-- location_stock from the ORIGINAL ozzyl_app invoice transaction.
-- No generic UPDATE grant on location_stock or catalog_products to ozzyl_app.
DO $g16billrole$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='ozzyl_g16_bill_poster') THEN
    CREATE ROLE ozzyl_g16_bill_poster NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS
      NOCREATEDB NOCREATEROLE;
  END IF;
END $g16billrole$;
GRANT USAGE ON SCHEMA public TO ozzyl_g16_bill_poster;
GRANT EXECUTE ON FUNCTION public.g16_assert_actor(uuid,uuid,text,text,boolean)
  TO ozzyl_g16_bill_poster;
GRANT EXECUTE ON FUNCTION public.g16_lock_active_branch(uuid,uuid,uuid,text)
  TO ozzyl_g16_bill_poster;
-- PostgreSQL row-locking SELECT ... FOR SHARE requires UPDATE privilege.
-- This is a NOLOGIN function-owner role (not ozzyl_app); these columns are
-- never updated by either public posting function.
GRANT UPDATE(epoch) ON public.g16_shop_authority TO ozzyl_g16_bill_poster;
GRANT UPDATE(revision) ON public.inventory_locations TO ozzyl_g16_bill_poster;
GRANT SELECT ON public.g16_shop_authority,public.inventory_locations,
  public.location_stock,public.line_location_reservations,public.branch_transfer_lines
  TO ozzyl_g16_bill_poster;
GRANT SELECT ON public.catalog_products,public.invoice_lines,public.invoices,
  public.stock_movements,public.catalog_product_variants
  TO ozzyl_g16_bill_poster;
GRANT SELECT(shop_id,product_id,serial_tracking_enabled)
  ON public.electronics_product_profiles TO ozzyl_g16_bill_poster;
GRANT SELECT(shop_id,product_id,state)
  ON public.electronics_serial_units TO ozzyl_g16_bill_poster;
GRANT UPDATE(physical_base,reserved_base,revision)
  ON public.location_stock TO ozzyl_g16_bill_poster;
GRANT INSERT ON public.location_stock_events TO ozzyl_g16_bill_poster;
GRANT UPDATE(stock_on_hand,updated_at) ON public.catalog_products TO ozzyl_g16_bill_poster;
GRANT INSERT ON public.stock_movements TO ozzyl_g16_bill_poster;
-- The original 055 COGS AFTER stock_movement trigger runs as the current
-- SECURITY DEFINER poster, not as ozzyl_app. Without these tenant-scoped
-- privileges the nonblocking sidecar catches SQLSTATE 42501 and silently
-- loses the valuation/event snapshot for an otherwise valid ACTIVE sale.
-- The poster is NOLOGIN/NOINHERIT; existing derived-valuation and append
-- guards still reject direct top-level writes, and no DELETE is granted.
GRANT SELECT,INSERT,UPDATE(version,on_hand_base,unknown_base,known_asset_minor,updated_at)
  ON public.cogs_product_valuations TO ozzyl_g16_bill_poster;
GRANT SELECT,INSERT ON public.cogs_stock_events TO ozzyl_g16_bill_poster;
GRANT SELECT ON public.cogs_opening_evidence TO ozzyl_g16_bill_poster;
-- Row-locking SELECT ... FOR SHARE OF invoices / invoice_payments needs
-- narrow UPDATE privilege; the no-login poster never actually updates these
-- provenance columns. Finance guards forbid immutable source rewrites.
GRANT UPDATE(issue_branch_id) ON public.invoices TO ozzyl_g16_bill_poster;
GRANT UPDATE(source_location_id) ON public.invoice_lines TO ozzyl_g16_bill_poster;
GRANT UPDATE(collected_branch_id) ON public.invoice_payments TO ozzyl_g16_bill_poster;
GRANT SELECT ON public.invoice_payments TO ozzyl_g16_bill_poster;

-- Original writer fence remains, with one exact no-login definer exception.
-- A caller cannot obtain this role with SET ROLE. Ordinary ozzyl_app UPDATE
-- remains blocked in ACTIVE; a G16 transfer executor retains its own path.
CREATE OR REPLACE FUNCTION public.g16_fence_legacy_stock()
RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $g16billfence$
BEGIN
  IF (NEW.stock_on_hand,NEW.reserved_pieces)
       IS DISTINCT FROM (OLD.stock_on_hand,OLD.reserved_pieces)
     AND EXISTS(SELECT 1 FROM public.g16_shop_authority a
       WHERE a.shop_id=OLD.shop_id AND a.mode='ACTIVE')
     AND NOT pg_has_role(session_user,'ozzyl_g16_executor','USAGE')
     AND NOT (session_user='ozzyl_app'
              AND current_user='ozzyl_g16_bill_poster')
  THEN RAISE EXCEPTION 'G16_LEGACY_STOCK_WRITER_FENCED' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END $g16billfence$;

CREATE OR REPLACE FUNCTION public.g16_post_canonical_immediate_sale(
  p_shop uuid,p_line uuid,p_location uuid,p_actor uuid,
  p_session_hash text,p_role text,p_epoch bigint
) RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public AS $g16post$
DECLARE
  v_epoch bigint;
  v_branch uuid;
  v_line record;
  v_product record;
  v_loc record;
  v_qty numeric;
  v_pieces bigint;
  v_total_physical bigint;
  v_total_reserved bigint;
  v_in_transit bigint;
  v_claimed bigint;
BEGIN
  IF session_user<>'ozzyl_app'
    OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
    OR p_session_hash IS NULL OR length(p_session_hash)<16
    OR p_role NOT IN('OWNER','CASHIER')
  THEN RAISE EXCEPTION 'G16_BILL_PRINCIPAL_DENIED' USING ERRCODE='42501';
  END IF;
  -- The same authoritative session/subscription lock as the G16 routes.
  PERFORM public.g16_assert_actor(p_shop,p_actor,p_session_hash,p_role,false);
  SELECT epoch INTO v_epoch FROM public.g16_shop_authority
    WHERE shop_id=p_shop AND mode='ACTIVE' FOR SHARE;
  IF NOT FOUND OR v_epoch<>p_epoch THEN
    RAISE EXCEPTION 'G16_BILL_AUTHORITY_CHANGED' USING ERRCODE='42501';
  END IF;
  SELECT branch_id INTO v_branch FROM public.inventory_locations
    WHERE shop_id=p_shop AND id=p_location AND kind='SALEABLE'
      AND active=true AND branch_id IS NOT NULL FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'G16_BILL_SALEABLE_LOCATION_REQUIRED' USING ERRCODE='42501';
  END IF;
  PERFORM public.g16_lock_active_branch(p_shop,v_branch,p_actor,p_role);
  -- A posted invoice line must be INSERTED in this SAME canonical checkout
  -- transaction: no reissuing an older settled order through this function.
  SELECT l.id,l.product_id,l.description,l.quantity,l.unit_code,
         l.selling_unit_id,l.selling_factor,l.base_stock_units,
         l.bundle_base_factor,l.scale_base_units,l.source_location_id,
         i.id AS invoice_id,i.cashier_user_id,i.status,
         l.xmin::text AS line_xid,i.xmin::text AS invoice_xid
  INTO v_line
  FROM public.invoice_lines l JOIN public.invoices i
    ON i.shop_id=l.shop_id AND i.id=l.invoice_id
  WHERE l.shop_id=p_shop AND l.id=p_line
  FOR SHARE OF l,i;
  IF NOT FOUND OR v_line.product_id IS NULL
     OR v_line.cashier_user_id IS DISTINCT FROM p_actor
     OR v_line.status<>'POSTED'
     OR v_line.line_xid<>pg_current_xact_id()::text
     OR v_line.invoice_xid<>pg_current_xact_id()::text
     OR v_line.source_location_id IS NOT NULL
  THEN RAISE EXCEPTION 'G16_BILL_SOURCE_INVOICE_UNPROVEN' USING ERRCODE='42501';
  END IF;
  -- Never silently convert scale, mixed bundle or fabricated base-factor
  -- quantities into physical pieces. Those adapters require separate QA.
  IF v_line.unit_code IS DISTINCT FROM 'PCS'
     OR v_line.bundle_base_factor IS NOT NULL
     OR v_line.scale_base_units IS NOT NULL
     OR (v_line.selling_unit_id IS NULL)<>(v_line.selling_factor IS NULL)
     OR (v_line.selling_unit_id IS NULL)<>(v_line.base_stock_units IS NULL)
  THEN RAISE EXCEPTION 'G16_BILL_PCS_SNAPSHOT_REQUIRED' USING ERRCODE='23514';
  END IF;
  v_qty:=v_line.quantity*COALESCE(v_line.selling_factor,1);
  IF v_qty IS NULL OR v_qty<1 OR v_qty>1000000000
     OR v_qty<>trunc(v_qty)
     OR (v_line.selling_unit_id IS NOT NULL
         AND v_line.base_stock_units IS DISTINCT FROM v_qty)
  THEN RAISE EXCEPTION 'G16_BILL_PHYSICAL_QUANTITY_INVALID' USING ERRCODE='23514';
  END IF;
  v_pieces:=v_qty::bigint;
  SELECT id,name,active,track_stock,unit_code,stock_on_hand,reserved_pieces
    INTO v_product FROM public.catalog_products
    WHERE shop_id=p_shop AND id=v_line.product_id FOR UPDATE;
  IF NOT FOUND OR v_product.active IS DISTINCT FROM true
     OR v_product.track_stock IS DISTINCT FROM true
     OR v_product.unit_code IS DISTINCT FROM 'PCS'
     OR v_product.name IS DISTINCT FROM v_line.description
  THEN RAISE EXCEPTION 'G16_BILL_PRODUCT_IDENTITY_INVALID' USING ERRCODE='23514';
  END IF;
  SELECT COALESCE(SUM(physical_base),0)::bigint,
         COALESCE(SUM(reserved_base),0)::bigint
    INTO v_total_physical,v_total_reserved
    FROM public.location_stock
    WHERE shop_id=p_shop AND product_id=v_line.product_id;
  SELECT COALESCE(SUM(
      dispatched_base-accepted_base-quarantined_base-lost_base-return_received_base
    ),0)::bigint INTO v_in_transit
    FROM public.branch_transfer_lines
    WHERE shop_id=p_shop AND product_id=v_line.product_id;
  SELECT COALESCE(SUM(reserved_base),0)::bigint INTO v_claimed
    FROM public.line_location_reservations
    WHERE shop_id=p_shop AND product_id=v_line.product_id;
  IF v_total_physical+v_in_transit<>v_product.stock_on_hand
     OR v_total_reserved<>v_product.reserved_pieces
     OR v_claimed<>v_product.reserved_pieces
  THEN RAISE EXCEPTION 'G16_BILL_OPENING_STOCK_OR_RESERVATION_UNPROVEN'
    USING ERRCODE='23514';
  END IF;
  SELECT physical_base,reserved_base,revision INTO v_loc
    FROM public.location_stock
    WHERE shop_id=p_shop AND location_id=p_location AND product_id=v_product.id
    FOR UPDATE;
  IF NOT FOUND OR v_loc.physical_base-v_loc.reserved_base<v_pieces
     OR v_product.stock_on_hand-v_product.reserved_pieces<v_pieces
  THEN RAISE EXCEPTION 'G16_BILL_LOCATION_INSUFFICIENT' USING ERRCODE='23514';
  END IF;
  IF EXISTS(SELECT 1 FROM public.stock_movements
    WHERE shop_id=p_shop AND invoice_line_id=p_line AND kind='SALE') THEN
    RAISE EXCEPTION 'G16_BILL_DUPLICATE_SALE' USING ERRCODE='23505';
  END IF;
  UPDATE public.location_stock
    SET physical_base=physical_base-v_pieces,revision=revision+1
    WHERE shop_id=p_shop AND location_id=p_location AND product_id=v_product.id
      AND revision=v_loc.revision;
  IF NOT FOUND THEN RAISE EXCEPTION 'G16_BILL_LOCATION_RACE' USING ERRCODE='23514'; END IF;
  INSERT INTO public.location_stock_events(
    shop_id,location_id,product_id,source_kind,source_id,
    before_physical_base,delta_physical_base,after_physical_base,
    before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id)
    VALUES(p_shop,p_location,v_product.id,'SALE',p_line,
      v_loc.physical_base,-v_pieces,v_loc.physical_base-v_pieces,
      v_loc.reserved_base,0,v_loc.reserved_base,p_actor);
  UPDATE public.catalog_products
    SET stock_on_hand=stock_on_hand-v_pieces,updated_at=now()
    WHERE shop_id=p_shop AND id=v_product.id
      AND stock_on_hand-reserved_pieces>=v_pieces;
  IF NOT FOUND THEN RAISE EXCEPTION 'G16_BILL_GLOBAL_STOCK_RACE' USING ERRCODE='23514'; END IF;
  INSERT INTO public.stock_movements(shop_id,product_id,actor_user_id,kind,
    delta_pieces,before_pieces,after_pieces,reason,invoice_line_id,location_id)
    VALUES(p_shop,v_product.id,p_actor,'SALE',-v_pieces,
      v_product.stock_on_hand,v_product.stock_on_hand-v_pieces,
      'G16 canonical original checkout at source location',p_line,p_location);
  UPDATE public.invoice_lines SET source_location_id=p_location
    WHERE shop_id=p_shop AND id=p_line AND source_location_id IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'G16_BILL_LOCATION_BIND_RACE' USING ERRCODE='23514'; END IF;
  PERFORM 1 FROM public.invoices
    WHERE shop_id=p_shop AND id=v_line.invoice_id
      AND issue_branch_id=v_branch;
  IF NOT FOUND THEN RAISE EXCEPTION 'G16_BILL_BRANCH_MISMATCH' USING ERRCODE='23514'; END IF;
  RETURN v_pieces;
END $g16post$;
REVOKE ALL ON FUNCTION public.g16_post_canonical_immediate_sale(
  uuid,uuid,uuid,uuid,text,text,bigint) FROM PUBLIC,ozzyl_g16_executor,ozzyl_app;
ALTER FUNCTION public.g16_post_canonical_immediate_sale(
  uuid,uuid,uuid,uuid,text,text,bigint) OWNER TO ozzyl_g16_bill_poster;
GRANT EXECUTE ON FUNCTION public.g16_post_canonical_immediate_sale(
  uuid,uuid,uuid,uuid,text,text,bigint) TO ozzyl_app;

-- Payment branch attribution follows only the newly created original invoice
-- and newly inserted payment from the same canonical transaction.
CREATE OR REPLACE FUNCTION public.g16_stamp_canonical_invoice_payment(
  p_shop uuid,p_invoice uuid,p_payment uuid,p_actor uuid,
  p_session_hash text,p_role text,p_epoch bigint
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public AS $g16payment$
DECLARE v_branch uuid;v_epoch bigint;v_payment record;
BEGIN
  IF session_user<>'ozzyl_app'
     OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
  THEN RAISE EXCEPTION 'G16_PAYMENT_PRINCIPAL_DENIED' USING ERRCODE='42501'; END IF;
  PERFORM public.g16_assert_actor(p_shop,p_actor,p_session_hash,p_role,false);
  SELECT epoch INTO v_epoch FROM public.g16_shop_authority
    WHERE shop_id=p_shop AND mode='ACTIVE' FOR SHARE;
  IF NOT FOUND OR v_epoch<>p_epoch THEN
    RAISE EXCEPTION 'G16_PAYMENT_AUTHORITY_CHANGED' USING ERRCODE='42501';
  END IF;
  SELECT issue_branch_id INTO v_branch FROM public.invoices
    WHERE shop_id=p_shop AND id=p_invoice AND cashier_user_id=p_actor
      AND status='POSTED' FOR SHARE;
  IF NOT FOUND OR v_branch IS NULL THEN
    RAISE EXCEPTION 'G16_PAYMENT_ORIGINAL_BRANCH_UNPROVEN' USING ERRCODE='23514';
  END IF;
  PERFORM public.g16_lock_active_branch(p_shop,v_branch,p_actor,p_role);
  SELECT collected_branch_id,xmin::text AS payment_xid INTO v_payment
    FROM public.invoice_payments
    WHERE shop_id=p_shop AND id=p_payment AND invoice_id=p_invoice FOR SHARE;
  IF NOT FOUND OR v_payment.collected_branch_id IS DISTINCT FROM v_branch
     OR v_payment.payment_xid<>pg_current_xact_id()::text
  THEN RAISE EXCEPTION 'G16_PAYMENT_SOURCE_MISMATCH' USING ERRCODE='23514'; END IF;
  RETURN v_branch;
END $g16payment$;
REVOKE ALL ON FUNCTION public.g16_stamp_canonical_invoice_payment(
  uuid,uuid,uuid,uuid,text,text,bigint) FROM PUBLIC,ozzyl_g16_executor,ozzyl_app;
ALTER FUNCTION public.g16_stamp_canonical_invoice_payment(
  uuid,uuid,uuid,uuid,text,text,bigint) OWNER TO ozzyl_g16_bill_poster;
GRANT EXECUTE ON FUNCTION public.g16_stamp_canonical_invoice_payment(
  uuid,uuid,uuid,uuid,text,text,bigint) TO ozzyl_app;

-- Deployment blocker: no numbered migration/authority activation. Only one
-- verified immediate PCS sale source; GRN, reservations, handover, return,
-- refund, stock adjustment, scaled/bundle and physical pack writers remain
-- intentionally fenced until their canonical location paths are certified.
