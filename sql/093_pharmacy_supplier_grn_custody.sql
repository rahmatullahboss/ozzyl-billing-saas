-- 093: bind approved pharmacy goods to their original supplier GRN.
-- Never rewrite the historical 092 checksum or create a second inventory writer.
ALTER TABLE pharmacy_batches
 ADD COLUMN purchase_receipt_line_id UUID;
ALTER TABLE pharmacy_batches
 ADD CONSTRAINT pharmacy093_source_grn_fk
 FOREIGN KEY(shop_id,purchase_receipt_line_id,product_id)
 REFERENCES purchase_receipt_lines(shop_id,id,product_id)
 ON UPDATE RESTRICT ON DELETE RESTRICT;
CREATE UNIQUE INDEX pharmacy093_source_grn_unique
 ON pharmacy_batches(shop_id,purchase_receipt_line_id)
 WHERE purchase_receipt_line_id IS NOT NULL;

-- Historical lot provenance may not be rebound after first receiving.
CREATE OR REPLACE FUNCTION pharmacy093_guard_batch_grn() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $func$
BEGIN
  IF NEW.purchase_receipt_line_id IS DISTINCT FROM OLD.purchase_receipt_line_id THEN
    RAISE EXCEPTION 'PHARMACY_GRN_BATCH_SOURCE_IMMUTABLE' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $func$;
REVOKE ALL ON FUNCTION pharmacy093_guard_batch_grn() FROM PUBLIC;
CREATE TRIGGER pharmacy093_batch_grn_guard
 BEFORE UPDATE ON pharmacy_batches FOR EACH ROW
 EXECUTE FUNCTION pharmacy093_guard_batch_grn();

-- Trigger is invoked in the exact transaction that posted the canonical
-- PURCHASE stock movement and supplier payable. A malformed/unverified lot
-- aborts BOTH inventory and AP instead of leaving a phantom receipt.
CREATE OR REPLACE FUNCTION pharmacy093_apply_purchase_movement() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $func$
DECLARE ctrl record; p record; receipt record; lot record; global_ok boolean;
  today_bd date;
BEGIN
  SELECT * INTO ctrl FROM pharmacy_product_controls
   WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id FOR SHARE;
  IF ctrl.product_id IS NULL THEN RETURN NEW; END IF;
  SELECT approved INTO global_ok FROM pharmacy_global_authority
   WHERE singleton_id=1 FOR SHARE;
  IF NOT ctrl.enabled OR NOT coalesce(global_ok,false) OR ctrl.legal_class<>'OTC'
    OR ctrl.regulatory_verified_at IS NULL OR ctrl.approved_at IS NULL
    THEN RAISE EXCEPTION 'PHARMACY_GRN_APPROVAL_REQUIRED' USING ERRCODE='23514';
  END IF;
  SELECT * INTO p FROM catalog_products WHERE shop_id=NEW.shop_id
    AND id=NEW.product_id FOR UPDATE;
  IF p.id IS NULL OR NOT p.active OR NOT p.track_stock OR p.unit_code<>'PCS'
    THEN RAISE EXCEPTION 'PHARMACY_GRN_PRODUCT_NOT_ELIGIBLE' USING ERRCODE='23514';
  END IF;
  IF NEW.delta_pieces<=0 OR NEW.purchase_receipt_line_id IS NULL
    THEN RAISE EXCEPTION 'PHARMACY_GRN_MOVEMENT_REQUIRED' USING ERRCODE='23514';
  END IF;
  SELECT * INTO receipt FROM purchase_receipt_lines
   WHERE shop_id=NEW.shop_id AND id=NEW.purchase_receipt_line_id
     AND product_id=NEW.product_id FOR SHARE;
  IF receipt.id IS NULL OR receipt.received_base_units<>NEW.delta_pieces
    OR receipt.stock_before<>NEW.before_pieces
    OR receipt.stock_after<>NEW.after_pieces
    THEN RAISE EXCEPTION 'PHARMACY_GRN_STOCK_EVIDENCE_MISMATCH' USING ERRCODE='23514';
  END IF;
  SELECT * INTO lot FROM pharmacy_batches
    WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id
      AND purchase_receipt_line_id=NEW.purchase_receipt_line_id FOR UPDATE;
  today_bd=(transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date;
  IF lot.id IS NULL OR lot.recalled OR lot.expires_on<=today_bd
    OR lot.saleable_pieces<>0 OR lot.quarantined_pieces<>0
    THEN RAISE EXCEPTION 'PHARMACY_GRN_ORIGINAL_LOT_REQUIRED' USING ERRCODE='23514';
  END IF;
  IF NEW.after_pieces<>p.stock_on_hand
    THEN RAISE EXCEPTION 'PHARMACY_GRN_CANONICAL_DRIFT' USING ERRCODE='23514';
  END IF;
  UPDATE pharmacy_batches SET saleable_pieces=NEW.delta_pieces
    WHERE shop_id=NEW.shop_id AND id=lot.id;
  INSERT INTO pharmacy_batch_events
   (shop_id,product_id,batch_id,stock_movement_id,kind,pieces,saleable_delta,quarantine_delta)
   VALUES(NEW.shop_id,NEW.product_id,lot.id,NEW.id,'RECEIVE',NEW.delta_pieces,NEW.delta_pieces,0);
  RETURN NEW;
END $func$;
REVOKE ALL ON FUNCTION pharmacy093_apply_purchase_movement() FROM PUBLIC;

-- Exactly one pharmacy custody handler for each movement. 092 processes all
-- kinds except PURCHASE; the original SQL/function/history remains untouched.
DROP TRIGGER pharmacy092_stock_movement ON stock_movements;
CREATE TRIGGER pharmacy092_stock_movement AFTER INSERT ON stock_movements
 FOR EACH ROW WHEN (NEW.kind<>'PURCHASE')
 EXECUTE FUNCTION pharmacy092_apply_canonical_movement();
CREATE TRIGGER pharmacy093_purchase_movement AFTER INSERT ON stock_movements
 FOR EACH ROW WHEN (NEW.kind='PURCHASE')
 EXECUTE FUNCTION pharmacy093_apply_purchase_movement();

-- Tenant RLS remains FORCE on batches and receiving. Original 092 permissions:
-- generic app can insert original lots but cannot edit lot balances or
-- approve pharmacy legal/dispensing status.
