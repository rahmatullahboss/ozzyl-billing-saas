-- Agent D / A00 admission candidate only; NOT in migration manifest.
-- Passing disposable QA is NOT permission to enable the production cutover.
-- Shared transaction fences serialize relevant original mutations against
-- the exclusive opening proof/cutover fence, but permit concurrent writers.
CREATE FUNCTION public.g16_lock_original_stock_mutation()
RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $opening_fence$
DECLARE v_shop uuid; v_active boolean;
BEGIN
  IF TG_OP='DELETE' THEN v_shop:=OLD.shop_id; ELSE v_shop:=NEW.shop_id; END IF;
  IF TG_OP='UPDATE' AND OLD.shop_id IS DISTINCT FROM NEW.shop_id THEN
    RAISE EXCEPTION 'G16_STOCK_TENANT_REWRITE_DENIED' USING ERRCODE='42501';
  END IF;
  PERFORM pg_advisory_xact_lock_shared(hashtextextended('g16-opening:'||v_shop::text,0));
  -- Guard the two original mutation paths not covered by the original
  -- catalog UPDATE-only stock fence: initial stock & direct movement INSERT.
  IF TG_TABLE_NAME IN ('catalog_products','stock_movements') THEN
    SELECT EXISTS(SELECT 1 FROM public.g16_shop_authority a
      WHERE a.shop_id=v_shop AND a.mode='ACTIVE') INTO v_active;
    IF v_active THEN
      IF TG_TABLE_NAME='catalog_products' THEN
        IF TG_OP='INSERT' THEN
          IF NEW.stock_on_hand<>0 OR NEW.reserved_pieces<>0 THEN
            RAISE EXCEPTION 'G16_ACTIVE_INITIAL_STOCK_REQUIRES_LOCATION' USING ERRCODE='42501';
          END IF;
        ELSIF TG_OP='UPDATE' THEN
          IF NEW.track_stock IS DISTINCT FROM OLD.track_stock
            OR (NEW.unit_code IS DISTINCT FROM OLD.unit_code AND (NEW.track_stock OR OLD.track_stock)) THEN
            RAISE EXCEPTION 'G16_ACTIVE_STOCK_IDENTITY_CHANGE_DENIED' USING ERRCODE='42501';
          END IF;
        ELSE
          IF OLD.track_stock THEN RAISE EXCEPTION 'G16_ACTIVE_TRACKED_PRODUCT_DELETE_DENIED' USING ERRCODE='42501'; END IF;
        END IF;
      ELSIF TG_OP='INSERT' AND session_user='ozzyl_app' AND current_user='ozzyl_app' THEN
        RAISE EXCEPTION 'G16_ACTIVE_ORIGINAL_MOVEMENT_REQUIRES_CANONICAL_WRITER' USING ERRCODE='42501';
      END IF;
    END IF;
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $opening_fence$;
-- Trigger functions require no direct EXECUTE grant for runtime table writers.
REVOKE ALL ON FUNCTION public.g16_lock_original_stock_mutation() FROM PUBLIC;
DO $install_fence$
DECLARE n text;
BEGIN
  FOREACH n IN ARRAY ARRAY['catalog_products','stock_movements','invoice_lines',
    'invoices','location_stock','location_stock_events','line_location_reservations',
    'branch_transfers','branch_transfer_lines','electronics_product_profiles',
    'catalog_product_variants','pharmacy_product_controls','product_pack_allocations',
    'product_selling_units','product_bundle_components']
  LOOP
    EXECUTE format('CREATE TRIGGER g16_certified_opening_fence BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.g16_lock_original_stock_mutation()',n);
  END LOOP;
END $install_fence$;
-- Read only the classification needed to fail closed for delegated custody.
GRANT SELECT(shop_id,product_id) ON public.pharmacy_product_controls TO ozzyl_g16_executor;
GRANT SELECT(shop_id,product_id,enabled) ON public.product_pack_allocations TO ozzyl_g16_executor;
GRANT SELECT(shop_id,product_id,base_units_per_unit) ON public.product_selling_units TO ozzyl_g16_executor;
GRANT SELECT(shop_id,product_id) ON public.product_bundle_components TO ozzyl_g16_executor;
-- No new generic app-role or executor DML privilege; no writer activation.
