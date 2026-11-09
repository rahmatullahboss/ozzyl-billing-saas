-- 029: One product, one inventory balance. Historical piece products remain PCS unchanged.
-- Measured products store exact integers in the smallest accepted unit:
-- KG/G -> grams, L/ML -> millilitres, M/CM -> millimetres.
-- Sell prices are quoted per configured unit_code; invoice quantities remain NUMERIC(12,3).
-- Existing stock movement integer columns keep their immutable historical meaning.
ALTER TABLE catalog_products
  ADD COLUMN IF NOT EXISTS unit_code TEXT NOT NULL DEFAULT 'PCS';
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='catalog_products'::regclass
    AND conname='catalog_products_unit_code_valid') THEN
    ALTER TABLE catalog_products ADD CONSTRAINT catalog_products_unit_code_valid
      CHECK (unit_code IN ('PCS','KG','G','L','ML','M','CM'));
  END IF;
END $$;
COMMENT ON COLUMN catalog_products.unit_code IS
  'Unit used to price/sell a catalog product. stock_on_hand and reserved_pieces use integer PCS, grams, millilitres or millimetres.';
-- Snapshot the unit on each invoice line. Later catalog edits cannot rewrite a printed historical unit.
ALTER TABLE invoice_lines ADD COLUMN IF NOT EXISTS unit_code TEXT NOT NULL DEFAULT 'PCS';
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='invoice_lines'::regclass
    AND conname='invoice_lines_unit_code_valid') THEN
    ALTER TABLE invoice_lines ADD CONSTRAINT invoice_lines_unit_code_valid
      CHECK(unit_code IN ('PCS','KG','G','L','ML','M','CM'));
  END IF;
END $$;
-- Existing app role already has INSERT on catalog_products, SELECT on products;
-- intentionally do not grant UPDATE(unit_code): converting live historical stock is unsafe.
