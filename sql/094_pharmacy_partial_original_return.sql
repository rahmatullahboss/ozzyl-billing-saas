-- 094: explicit original handover/sale for repeated pharmacy partial returns.
-- Original 092/093 migration files remain byte-for-byte immutable.
ALTER TABLE stock_movements
 ADD COLUMN pharmacy_original_sale_movement_id UUID;
ALTER TABLE stock_movements
 ADD CONSTRAINT pharmacy094_original_sale_movement_fk
 FOREIGN KEY(shop_id,pharmacy_original_sale_movement_id)
 REFERENCES stock_movements(shop_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT;
ALTER TABLE stock_movements
 ADD CONSTRAINT pharmacy094_original_return_shape CHECK(
   pharmacy_original_sale_movement_id IS NULL OR
   (kind='RETURN' AND order_partial_return_id IS NOT NULL
    AND invoice_line_id IS NOT NULL AND delta_pieces>0)
 );

-- The app can provide a source reference only at the initial immutable stock
-- event INSERT. No UPDATE/DELETE right on stock_movements is added.
CREATE OR REPLACE FUNCTION pharmacy094_original_lot_return() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $func$
DECLARE ctrl record; product record; sale record; original record;
  expected bigint; previously bigint; qty bigint;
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
  expected=NEW.delta_pieces;
  FOR original IN
    SELECT e.id,e.batch_id,e.pieces FROM pharmacy_batch_events e
      JOIN pharmacy_batches b ON b.shop_id=e.shop_id AND b.id=e.batch_id
     WHERE e.shop_id=NEW.shop_id AND e.stock_movement_id=sale.id
       AND e.kind='SALE' AND e.product_id=NEW.product_id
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

-- Disjoint trigger predicates: no duplicate batch events.
DROP TRIGGER pharmacy092_stock_movement ON stock_movements;
CREATE TRIGGER pharmacy092_stock_movement AFTER INSERT ON stock_movements
 FOR EACH ROW WHEN (NEW.kind<>'PURCHASE' AND
    (NEW.kind<>'RETURN' OR NEW.pharmacy_original_sale_movement_id IS NULL))
 EXECUTE FUNCTION pharmacy092_apply_canonical_movement();
CREATE TRIGGER pharmacy094_original_lot_return AFTER INSERT ON stock_movements
 FOR EACH ROW WHEN (NEW.kind='RETURN'
    AND NEW.pharmacy_original_sale_movement_id IS NOT NULL)
 EXECUTE FUNCTION pharmacy094_original_lot_return();
