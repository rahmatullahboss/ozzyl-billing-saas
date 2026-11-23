-- QA-only successor to #104. Extend the existing original supplier-return provenance to
-- a physically segregated held lot. No new stock/money writer, no change to approval or return amounts.
DO $patch$
DECLARE f text; needle text:=$needle$EXISTS(SELECT 1 FROM public.g16_pharmacy_transfer_lot_receipts h WHERE h.shop_id=p_shop AND h.batch_id=b.id AND h.product_id=v_product.id AND h.lane='QUARANTINE' AND h.location_id=v_source.location_id)$needle$;
 replacement text:=$replacement$(EXISTS(SELECT 1 FROM public.g16_pharmacy_transfer_lot_receipts h WHERE h.shop_id=p_shop AND h.batch_id=b.id AND h.product_id=v_product.id AND h.lane='QUARANTINE' AND h.location_id=v_source.location_id) OR EXISTS(SELECT 1 FROM public.pharmacy_g16_held_relocations h WHERE h.shop_id=p_shop AND h.batch_id=b.id AND h.product_id=v_product.id AND h.destination_location_id=v_source.location_id))$replacement$;
BEGIN
 SELECT pg_get_functiondef('public.g16_post_canonical_supplier_return(uuid,uuid,uuid,text,text,bigint)'::regprocedure) INTO f;
 IF (length(f)-length(replace(f,needle,'')))/length(needle)<>1 THEN RAISE EXCEPTION 'PHARMACY_HELD_SUPPLIER_PREDECESSOR_MISMATCH'; END IF;
 EXECUTE replace(f,needle,replacement);
END $patch$;
DO $patch$
DECLARE f text; needle text:=$needle$EXISTS(SELECT 1 FROM public.g16_pharmacy_transfer_lot_receipts h WHERE h.shop_id=r.shop_id AND h.batch_id=pb.id AND h.product_id=r.product_id AND h.lane='QUARANTINE' AND h.location_id=NEW.location_id)$needle$;
 replacement text:=$replacement$(EXISTS(SELECT 1 FROM public.g16_pharmacy_transfer_lot_receipts h WHERE h.shop_id=r.shop_id AND h.batch_id=pb.id AND h.product_id=r.product_id AND h.lane='QUARANTINE' AND h.location_id=NEW.location_id) OR EXISTS(SELECT 1 FROM public.pharmacy_g16_held_relocations h WHERE h.shop_id=r.shop_id AND h.batch_id=pb.id AND h.product_id=r.product_id AND h.destination_location_id=NEW.location_id))$replacement$;
BEGIN
 SELECT pg_get_functiondef('public.pharmacy092_apply_canonical_movement()'::regprocedure) INTO f;
 IF (length(f)-length(replace(f,needle,'')))/length(needle)<>1 THEN RAISE EXCEPTION 'PHARMACY_HELD_SUPPLIER_PREDECESSOR_MISMATCH'; END IF;
 EXECUTE replace(f,needle,replacement);
END $patch$;
DO $patch$
DECLARE f text; needle text:=$needle$EXISTS(SELECT 1 FROM public.g16_pharmacy_transfer_lot_receipts h WHERE h.shop_id=r.shop_id AND h.batch_id=b.id AND h.product_id=r.product_id AND h.lane='QUARANTINE' AND h.location_id=NEW.location_id)$needle$;
 replacement text:=$replacement$(EXISTS(SELECT 1 FROM public.g16_pharmacy_transfer_lot_receipts h WHERE h.shop_id=r.shop_id AND h.batch_id=b.id AND h.product_id=r.product_id AND h.lane='QUARANTINE' AND h.location_id=NEW.location_id) OR EXISTS(SELECT 1 FROM public.pharmacy_g16_held_relocations h WHERE h.shop_id=r.shop_id AND h.batch_id=b.id AND h.product_id=r.product_id AND h.destination_location_id=NEW.location_id))$replacement$;
BEGIN
 SELECT pg_get_functiondef('public.cogs_record_stock_movement()'::regprocedure) INTO f;
 IF (length(f)-length(replace(f,needle,'')))/length(needle)<>2 THEN RAISE EXCEPTION 'PHARMACY_HELD_SUPPLIER_PREDECESSOR_MISMATCH'; END IF;
 EXECUTE replace(f,needle,replacement);
END $patch$;
CREATE FUNCTION public.g16_pharmacy_relocated_supplier_return_ready() RETURNS boolean LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog,public AS $ready$ SELECT true $ready$;
REVOKE ALL ON FUNCTION public.g16_pharmacy_relocated_supplier_return_ready() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.g16_pharmacy_relocated_supplier_return_ready() TO ozzyl_app;
