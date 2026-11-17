-- 088 immutable selling-unit invoice-line snapshots for canonical billing, delivery and returns.
-- Legacy lines are unchanged (all new fields NULL). Must follow 087 exactly.
ALTER TABLE invoice_lines
  ADD COLUMN IF NOT EXISTS selling_unit_id UUID,
  ADD COLUMN IF NOT EXISTS selling_unit_code TEXT,
  ADD COLUMN IF NOT EXISTS selling_quantity NUMERIC(12,3),
  ADD COLUMN IF NOT EXISTS selling_factor BIGINT,
  ADD COLUMN IF NOT EXISTS selling_unit_price_minor BIGINT,
  ADD COLUMN IF NOT EXISTS selling_price_tier TEXT,
  ADD COLUMN IF NOT EXISTS selling_unit_version INTEGER,
  ADD COLUMN IF NOT EXISTS base_stock_units BIGINT;

DO $mus088$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='invoice_lines'::regclass AND conname='mus088_line_unit_tenant_fk') THEN
    ALTER TABLE invoice_lines ADD CONSTRAINT mus088_line_unit_tenant_fk
      FOREIGN KEY(shop_id,product_id,selling_unit_id)
      REFERENCES product_selling_units(shop_id,product_id,id)
      ON UPDATE RESTRICT ON DELETE RESTRICT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='invoice_lines'::regclass AND conname='mus088_line_snapshot_complete') THEN
    ALTER TABLE invoice_lines ADD CONSTRAINT mus088_line_snapshot_complete CHECK (
      (selling_unit_id IS NULL AND selling_unit_code IS NULL AND selling_quantity IS NULL
       AND selling_factor IS NULL AND selling_unit_price_minor IS NULL AND selling_price_tier IS NULL
       AND selling_unit_version IS NULL AND base_stock_units IS NULL)
      OR
      (selling_unit_id IS NOT NULL AND product_id IS NOT NULL AND selling_unit_code IS NOT NULL
       AND length(btrim(selling_unit_code)) BETWEEN 1 AND 20
       AND selling_quantity IS NOT NULL AND selling_factor IS NOT NULL
       AND selling_unit_price_minor IS NOT NULL AND selling_price_tier IS NOT NULL
       AND selling_unit_version IS NOT NULL AND base_stock_units IS NOT NULL
       AND selling_quantity=quantity
       AND selling_quantity>0
       AND selling_factor BETWEEN 1 AND 1000000000
       AND selling_unit_price_minor=unit_price_minor
       AND selling_unit_price_minor BETWEEN 0 AND 10000000000
       AND selling_price_tier IN ('RETAIL','WHOLESALE')
       AND selling_unit_version BETWEEN 1 AND 2147483647
       AND base_stock_units BETWEEN 1 AND 1000000000
       AND base_stock_units = selling_quantity * selling_factor)
    );
  END IF;
END;
$mus088$;

-- The existing delivery workflow updates delivered_quantity and reserved_pieces ONLY.
-- Never rewrite original unit identity, conversion, amount or basis after posting.
CREATE OR REPLACE FUNCTION mus088_reject_snapshot_rewrite() RETURNS trigger
LANGUAGE plpgsql AS $mus088_immut$
BEGIN
  IF ROW(NEW.selling_unit_id,NEW.selling_unit_code,NEW.selling_quantity,
         NEW.selling_factor,NEW.selling_unit_price_minor,NEW.selling_price_tier,
         NEW.selling_unit_version,NEW.base_stock_units)
    IS DISTINCT FROM
     ROW(OLD.selling_unit_id,OLD.selling_unit_code,OLD.selling_quantity,
         OLD.selling_factor,OLD.selling_unit_price_minor,OLD.selling_price_tier,
         OLD.selling_unit_version,OLD.base_stock_units) THEN
    RAISE EXCEPTION 'MUS088_POSTED_UNIT_SNAPSHOT_IMMUTABLE' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$mus088_immut$;
DROP TRIGGER IF EXISTS mus088_snapshot_immutable ON invoice_lines;
CREATE TRIGGER mus088_snapshot_immutable
  BEFORE UPDATE OF selling_unit_id,selling_unit_code,selling_quantity,selling_factor,
    selling_unit_price_minor,selling_price_tier,selling_unit_version,base_stock_units
  ON invoice_lines FOR EACH ROW EXECUTE FUNCTION mus088_reject_snapshot_rewrite();

-- Original FORCE RLS, SELECT/INSERT and restricted delivery UPDATE grants remain.
REVOKE UPDATE(selling_unit_id,selling_unit_code,selling_quantity,selling_factor,
  selling_unit_price_minor,selling_price_tier,selling_unit_version,base_stock_units)
  ON invoice_lines FROM ozzyl_app;
CREATE INDEX IF NOT EXISTS invoice_lines_mus088_profile_lookup
  ON invoice_lines(shop_id,product_id,selling_unit_id)
  WHERE selling_unit_id IS NOT NULL;
