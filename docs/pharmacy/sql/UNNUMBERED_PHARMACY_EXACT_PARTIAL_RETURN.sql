-- A00 forward-only candidate. Apply after 094 and post094 custody safety.
-- Original migration checksums, canonical stock balance and event ledger unchanged.
ALTER TABLE public.stock_movements ADD COLUMN pharmacy_original_batch_sale_event_id uuid;
ALTER TABLE public.stock_movements ADD CONSTRAINT pharmacy_exact_batch_sale_event_fk
 FOREIGN KEY(shop_id,pharmacy_original_batch_sale_event_id)
 REFERENCES public.pharmacy_batch_events(shop_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT;
ALTER TABLE public.stock_movements ADD CONSTRAINT pharmacy_exact_batch_return_shape CHECK(
 pharmacy_original_batch_sale_event_id IS NULL OR
 (kind='RETURN' AND order_partial_return_id IS NOT NULL AND pharmacy_original_sale_movement_id IS NOT NULL
  AND invoice_line_id IS NOT NULL AND delta_pieces>0));

CREATE OR REPLACE FUNCTION pharmacy094_original_lot_return() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $func$
DECLARE ctrl record; product record; sale record; original record;
  expected bigint; previously bigint; qty bigint;
  open_count bigint; open_pieces bigint;
BEGIN
  SELECT * INTO ctrl FROM pharmacy_product_controls
    WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id FOR SHARE;
  IF ctrl.product_id IS NULL THEN
    RAISE EXCEPTION 'PHARMACY_ORIGINAL_SOURCE_ON_NON_MEDICINE' USING ERRCODE='23514';
  END IF;
  SELECT * INTO product FROM catalog_products
    WHERE shop_id=NEW.shop_id AND id=NEW.product_id FOR UPDATE;
  IF product.id IS NULL OR NOT product.track_stock OR product.unit_code<>'PCS'
    THEN RAISE EXCEPTION 'PHARMACY_RETURN_PRODUCT_UNSAFE' USING ERRCODE='23514';
  END IF;
  IF NEW.kind<>'RETURN' OR NEW.delta_pieces<=0
     OR NEW.pharmacy_original_sale_movement_id IS NULL
    THEN RAISE EXCEPTION 'PHARMACY_ORIGINAL_RETURN_REQUIRED' USING ERRCODE='23514';
  END IF;
  SELECT * INTO sale FROM stock_movements m
   WHERE m.shop_id=NEW.shop_id AND m.id=NEW.pharmacy_original_sale_movement_id
    AND m.product_id=NEW.product_id AND m.invoice_line_id=NEW.invoice_line_id
    AND m.kind='SALE' FOR SHARE;
  IF sale.id IS NULL THEN
    RAISE EXCEPTION 'PHARMACY_ORIGINAL_SALE_MISMATCH' USING ERRCODE='23514';
  END IF;
  -- The product is locked before computing remaining original-lot capacities.
  SELECT count(*) FILTER (WHERE remaining>0),COALESCE(sum(remaining),0)
    INTO open_count,open_pieces FROM (
      SELECT e.pieces-COALESCE((SELECT sum(r.pieces) FROM pharmacy_batch_events r
        WHERE r.shop_id=e.shop_id AND r.original_sale_event_id=e.id),0) AS remaining
      FROM pharmacy_batch_events e WHERE e.shop_id=NEW.shop_id
        AND e.stock_movement_id=sale.id AND e.kind='SALE' AND e.product_id=NEW.product_id
    ) remaining_lots;
  IF NEW.pharmacy_original_batch_sale_event_id IS NULL AND
      open_count>1 AND NEW.delta_pieces<>open_pieces THEN
    RAISE EXCEPTION 'PHARMACY_EXACT_BATCH_REQUIRED' USING ERRCODE='23514';
  END IF;
  expected=NEW.delta_pieces;
  FOR original IN
    SELECT e.id,e.batch_id,e.pieces FROM pharmacy_batch_events e
      JOIN pharmacy_batches b ON b.shop_id=e.shop_id AND b.id=e.batch_id
     WHERE e.shop_id=NEW.shop_id AND e.stock_movement_id=sale.id
       AND e.kind='SALE' AND e.product_id=NEW.product_id
       AND (NEW.pharmacy_original_batch_sale_event_id IS NULL OR e.id=NEW.pharmacy_original_batch_sale_event_id)
     ORDER BY b.expires_on,e.id FOR UPDATE OF e,b
  LOOP
    EXIT WHEN expected=0;
    SELECT COALESCE(SUM(e.pieces),0) INTO previously FROM pharmacy_batch_events e
      WHERE e.shop_id=NEW.shop_id AND e.original_sale_event_id=original.id
        AND e.kind='QUARANTINE_RETURN';
    IF previously>original.pieces
      THEN RAISE EXCEPTION 'PHARMACY_RETURN_HISTORY_DRIFT' USING ERRCODE='23514';
    END IF;
    qty=LEAST(expected,original.pieces-previously);
    IF qty<=0 THEN CONTINUE; END IF;
    UPDATE pharmacy_batches SET quarantined_pieces=quarantined_pieces+qty
      WHERE shop_id=NEW.shop_id AND id=original.batch_id;
    INSERT INTO pharmacy_batch_events
       (shop_id,product_id,batch_id,stock_movement_id,original_sale_event_id,
        kind,pieces,saleable_delta,quarantine_delta)
      VALUES (NEW.shop_id,NEW.product_id,original.batch_id,NEW.id,original.id,
        'QUARANTINE_RETURN',qty,0,qty);
    expected=expected-qty;
  END LOOP;
  IF expected<>0 THEN
    RAISE EXCEPTION 'PHARMACY_RETURN_EXCEEDS_ORIGINAL_HANDOVER'
     USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $func$;
REVOKE ALL ON FUNCTION pharmacy094_original_lot_return() FROM PUBLIC;


-- Reject legacy implicit partial-return allocation before 092 can guess a batch.
CREATE FUNCTION public.pharmacy_exact_partial_return_source_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $fn$
BEGIN
 IF NEW.kind='RETURN' AND NEW.order_partial_return_id IS NOT NULL
   AND NEW.pharmacy_original_sale_movement_id IS NULL
   AND EXISTS(SELECT 1 FROM pharmacy_product_controls
     WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id)
 THEN RAISE EXCEPTION 'PHARMACY_ORIGINAL_RETURN_REQUIRED' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION public.pharmacy_exact_partial_return_source_guard() FROM PUBLIC;
CREATE TRIGGER pharmacy_exact_partial_return_source_guard BEFORE INSERT ON public.stock_movements
 FOR EACH ROW EXECUTE FUNCTION public.pharmacy_exact_partial_return_source_guard();
