-- QA-only successor: independent read-only tenant-scoped verifier, no writer grants.
GRANT SELECT(shop_id,stock_movement_id,kind,product_id,physical_base) ON public.cogs_stock_events TO ozzyl_g16_pharmacy_verifier;
CREATE OR REPLACE FUNCTION public.g16_pharmacy_supplier_return_complete() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $verify$
BEGIN
 IF NEW.shop_id IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid THEN RAISE EXCEPTION 'PHARMACY_SUPPLIER_RETURN_SCOPE_MISMATCH' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.pharmacy_product_controls c WHERE c.shop_id=NEW.shop_id AND c.product_id=NEW.product_id)
 OR NOT EXISTS(SELECT 1 FROM public.g16_shop_authority a WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE') THEN RETURN NULL; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.pharmacy_supplier_lot_return_evidence r JOIN public.stock_movements m ON m.shop_id=r.shop_id AND m.id=r.stock_movement_id
 JOIN public.location_stock_events e ON e.shop_id=m.shop_id AND e.source_id=r.supplier_return_id AND e.product_id=m.product_id AND e.location_id=m.location_id
 JOIN public.cogs_stock_events c ON c.shop_id=m.shop_id AND c.stock_movement_id=m.id
 WHERE r.shop_id=NEW.shop_id AND r.supplier_return_id=NEW.id AND r.product_id=NEW.product_id AND r.purchase_receipt_line_id=NEW.purchase_receipt_line_id
 AND r.returned_pieces=NEW.returned_base_units AND r.credit_minor=NEW.credit_minor AND m.kind='SUPPLIER_RETURN' AND m.actor_user_id=NEW.recorded_by
 AND m.delta_pieces=-r.returned_pieces AND e.source_kind='RETURN' AND e.delta_physical_base=m.delta_pieces AND e.delta_reserved_base=0 AND e.actor_user_id=m.actor_user_id
 AND c.kind='SUPPLIER_RETURN' AND c.product_id=m.product_id AND c.physical_base=m.delta_pieces
 AND m.xmin::text=pg_current_xact_id()::text AND e.xmin::text=pg_current_xact_id()::text AND r.xmin::text=pg_current_xact_id()::text)
 THEN RAISE EXCEPTION 'PHARMACY_SUPPLIER_RETURN_ORIGINAL_POST_MISSING' USING ERRCODE='23514'; END IF;
 PERFORM public.g16_pharmacy_verify_product(NEW.shop_id,NEW.product_id);
 RETURN NULL;
END $verify$;
ALTER FUNCTION public.g16_pharmacy_supplier_return_complete() OWNER TO ozzyl_g16_pharmacy_verifier;
REVOKE ALL ON FUNCTION public.g16_pharmacy_supplier_return_complete() FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
