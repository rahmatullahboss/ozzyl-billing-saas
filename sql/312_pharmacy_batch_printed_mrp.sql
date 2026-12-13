-- OPS04, renumbered after Main allocated SQL301–303 for Restaurant. 
-- OPS04 original printed batch MRP. Nullable historical/unknown evidence is not inferred.
ALTER TABLE public.pharmacy_batches
 ADD COLUMN printed_mrp_minor bigint,
 ADD COLUMN printed_mrp_base_units bigint,
 ADD CONSTRAINT pharmacy_batch_mrp_pair CHECK (
  (printed_mrp_minor IS NULL AND printed_mrp_base_units IS NULL) OR
  (printed_mrp_minor IS NOT NULL AND printed_mrp_base_units IS NOT NULL
    AND printed_mrp_minor BETWEEN 1 AND 10000000000
    AND printed_mrp_base_units BETWEEN 1 AND 1000000000
    AND purchase_receipt_line_id IS NOT NULL));
CREATE FUNCTION public.pharmacy_batch_printed_mrp_guard() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $fn$
BEGIN
 IF NEW.printed_mrp_minor IS DISTINCT FROM OLD.printed_mrp_minor OR
    NEW.printed_mrp_base_units IS DISTINCT FROM OLD.printed_mrp_base_units THEN
  RAISE EXCEPTION 'PHARMACY_BATCH_MRP_IMMUTABLE' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION public.pharmacy_batch_printed_mrp_guard() FROM PUBLIC;
CREATE TRIGGER pharmacy_batch_printed_mrp_guard BEFORE UPDATE ON public.pharmacy_batches
 FOR EACH ROW EXECUTE FUNCTION public.pharmacy_batch_printed_mrp_guard();

-- Guard the actual canonical FEFO sale event, not a separately calculated allocation.
-- Compare gross selling-unit price to the exact printed-pack rational ceiling.
-- Discounts cannot authorize an above-MRP list price. Old unknown lots retain existing behavior.
CREATE FUNCTION public.pharmacy_batch_mrp_sale_guard() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE b public.pharmacy_batches%ROWTYPE; line record; factor bigint; price bigint;
BEGIN
 IF NEW.kind<>'SALE' THEN RETURN NEW; END IF;
 SELECT * INTO b FROM public.pharmacy_batches
  WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id AND id=NEW.batch_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'PHARMACY_BATCH_MRP_SOURCE_MISSING' USING ERRCODE='23514'; END IF;
 IF b.printed_mrp_minor IS NULL THEN RETURN NEW; END IF;
 SELECT l.unit_code,l.unit_price_minor,l.selling_unit_id,l.selling_factor,l.selling_unit_price_minor,
 l.bundle_group_id,l.scale_base_units,l.quantity,m.delta_pieces,m.handover_line_id
 INTO line FROM public.stock_movements m JOIN public.invoice_lines l
  ON l.shop_id=m.shop_id AND l.id=m.invoice_line_id AND l.product_id=m.product_id
 WHERE m.shop_id=NEW.shop_id AND m.product_id=NEW.product_id AND m.id=NEW.stock_movement_id
 AND m.kind='SALE';
 IF NOT FOUND OR line.unit_code<>'PCS' OR line.bundle_group_id IS NOT NULL OR line.scale_base_units IS NOT NULL
 OR line.quantity IS NULL OR line.quantity<1 OR line.quantity<>trunc(line.quantity)
 THEN RAISE EXCEPTION 'PHARMACY_BATCH_MRP_SALE_UNIT_UNPROVEN' USING ERRCODE='23514'; END IF;
 factor:=CASE WHEN line.selling_unit_id IS NULL THEN 1 ELSE line.selling_factor END;
 price:=CASE WHEN line.selling_unit_id IS NULL THEN line.unit_price_minor ELSE line.selling_unit_price_minor END;
 IF factor IS NULL OR factor<1 OR price IS NULL OR price<0 OR line.unit_price_minor IS DISTINCT FROM price
 OR abs(line.delta_pieces)>line.quantity*factor
 OR (line.handover_line_id IS NULL AND line.quantity*factor<>abs(line.delta_pieces))
 OR abs(line.delta_pieces)%factor<>0 OR NEW.pieces>abs(line.delta_pieces) OR NEW.pieces%factor<>0 THEN
  RAISE EXCEPTION 'PHARMACY_BATCH_MRP_SALE_UNIT_UNPROVEN' USING ERRCODE='23514'; END IF;
 IF price::numeric*b.printed_mrp_base_units>b.printed_mrp_minor::numeric*factor THEN
  RAISE EXCEPTION 'PHARMACY_BATCH_MRP_EXCEEDED' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION public.pharmacy_batch_mrp_sale_guard() FROM PUBLIC;
CREATE TRIGGER pharmacy_batch_mrp_sale_guard BEFORE INSERT ON public.pharmacy_batch_events
 FOR EACH ROW WHEN (NEW.kind='SALE') EXECUTE FUNCTION public.pharmacy_batch_mrp_sale_guard();

-- A tracked order must not reserve an already above-MRP lot and fail only at
-- delivery. Positive original claims are checked; release/consumption never
-- reprice or prevent cancellation of a prior commitment.
CREATE FUNCTION public.pharmacy_batch_mrp_reserve_guard() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE b public.pharmacy_batches%ROWTYPE; line record; factor bigint; price bigint;
BEGIN
 IF NEW.delta_reserved_base<=0 THEN RETURN NEW; END IF;
 SELECT * INTO b FROM public.pharmacy_batches
 WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id AND id=NEW.batch_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'PHARMACY_BATCH_MRP_SOURCE_MISSING' USING ERRCODE='23514'; END IF;
 IF b.printed_mrp_minor IS NULL THEN RETURN NEW; END IF;
 SELECT l.unit_code,l.unit_price_minor,l.selling_unit_id,l.selling_factor,l.selling_unit_price_minor,
 l.bundle_group_id,l.scale_base_units,l.quantity INTO line FROM public.invoice_lines l
 WHERE l.shop_id=NEW.shop_id AND l.product_id=NEW.product_id AND l.id=NEW.invoice_line_id;
 IF NOT FOUND OR line.unit_code<>'PCS' OR line.bundle_group_id IS NOT NULL OR line.scale_base_units IS NOT NULL
 OR line.quantity IS NULL OR line.quantity<1 OR line.quantity<>trunc(line.quantity)
 THEN RAISE EXCEPTION 'PHARMACY_BATCH_MRP_SALE_UNIT_UNPROVEN' USING ERRCODE='23514'; END IF;
 factor:=CASE WHEN line.selling_unit_id IS NULL THEN 1 ELSE line.selling_factor END;
 price:=CASE WHEN line.selling_unit_id IS NULL THEN line.unit_price_minor ELSE line.selling_unit_price_minor END;
 IF factor IS NULL OR factor<1 OR price IS NULL OR price<0 OR line.unit_price_minor IS DISTINCT FROM price
 OR NEW.delta_reserved_base>line.quantity*factor OR NEW.delta_reserved_base%factor<>0 THEN
  RAISE EXCEPTION 'PHARMACY_BATCH_MRP_SALE_UNIT_UNPROVEN' USING ERRCODE='23514'; END IF;
 IF price::numeric*b.printed_mrp_base_units>b.printed_mrp_minor::numeric*factor THEN
  RAISE EXCEPTION 'PHARMACY_BATCH_MRP_EXCEEDED' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION public.pharmacy_batch_mrp_reserve_guard() FROM PUBLIC;
CREATE TRIGGER pharmacy_batch_mrp_reserve_guard BEFORE INSERT ON public.pharmacy_g16_reservation_evidence
 FOR EACH ROW WHEN (NEW.delta_reserved_base>0) EXECUTE FUNCTION public.pharmacy_batch_mrp_reserve_guard();
