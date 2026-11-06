-- R03: additive threshold flags and audited DAMAGE on the existing immutable ledger.
-- No historical row is updated; existing stock totals remain the only balance.
ALTER TABLE catalog_products
  ADD COLUMN IF NOT EXISTS min_stock_pieces BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS low_stock_enabled BOOLEAN NOT NULL DEFAULT false;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='catalog_products'::regclass AND conname='catalog_min_stock_pieces_bounds') THEN
    ALTER TABLE catalog_products ADD CONSTRAINT catalog_min_stock_pieces_bounds
      CHECK (min_stock_pieces BETWEEN 0 AND 1000000000);
  END IF;
END $$;

-- Extend the original kind CHECK only once; repeat runs never revalidate the ledger.
DO $stock_intelligence$
DECLARE definition TEXT;
BEGIN
  SELECT pg_get_constraintdef(oid) INTO definition
  FROM pg_constraint WHERE conrelid='stock_movements'::regclass AND conname='stock_movements_kind_check';
  IF definition IS NULL THEN
    -- R08 migration 015 upgrades the original constraint to the final
    -- REFUND-aware name. Reapplying 013 after 015 must remain idempotent.
    SELECT pg_get_constraintdef(oid) INTO definition
    FROM pg_constraint WHERE conrelid='stock_movements'::regclass
      AND conname='stock_movements_refund_kind_check';
    IF definition IS NULL OR position('DAMAGE' IN definition)=0
      OR position('REFUND' IN definition)=0 THEN
      RAISE EXCEPTION 'Expected a DAMAGE+REFUND-aware stock movement constraint';
    END IF;
  ELSIF position('DAMAGE' IN definition)=0 THEN
    ALTER TABLE stock_movements DROP CONSTRAINT stock_movements_kind_check;
    ALTER TABLE stock_movements ADD CONSTRAINT stock_movements_kind_check
      CHECK (kind IN ('INITIAL','IN','OUT','CORRECTION','SALE','VOID','DAMAGE'));
  END IF;
END $stock_intelligence$;

CREATE INDEX IF NOT EXISTS catalog_products_low_stock_scan
  ON catalog_products(shop_id,stock_on_hand,id)
  WHERE track_stock=true AND low_stock_enabled=true;

-- Only the new threshold columns may be updated; ledger remains SELECT+INSERT only.
GRANT UPDATE(min_stock_pieces,low_stock_enabled) ON catalog_products TO ozzyl_app;
REVOKE UPDATE,DELETE ON stock_movements FROM ozzyl_app;
