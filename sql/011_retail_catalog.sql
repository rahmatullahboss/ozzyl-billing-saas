-- R01: additive, backward-compatible category + optional cost extension.
-- Existing invoice_lines, stock_movements, barcodes and historical prices are untouched.
CREATE TABLE IF NOT EXISTS catalog_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id),
  name TEXT NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 100 AND name = btrim(name)),
  archived_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(shop_id,id)
);
-- Reserved even after archive: stale historical links are never silently reused.
CREATE UNIQUE INDEX IF NOT EXISTS catalog_categories_shop_normalized_name
  ON catalog_categories(shop_id, lower(btrim(name)));
CREATE INDEX IF NOT EXISTS catalog_categories_shop_active_name
  ON catalog_categories(shop_id, archived_at, name, id);
ALTER TABLE catalog_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE catalog_categories FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS catalog_categories_shop_scope ON catalog_categories;
CREATE POLICY catalog_categories_shop_scope ON catalog_categories FOR ALL
  USING (shop_id = NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK (shop_id = NULLIF(current_setting('app.shop_id',true),'')::uuid);

ALTER TABLE catalog_products ADD COLUMN IF NOT EXISTS category_id UUID;
ALTER TABLE catalog_products ADD COLUMN IF NOT EXISTS cost_price_minor BIGINT;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid='catalog_products'::regclass
      AND conname='catalog_products_shop_category_fk'
  ) THEN
    ALTER TABLE catalog_products ADD CONSTRAINT catalog_products_shop_category_fk
      FOREIGN KEY(shop_id,category_id)
      REFERENCES catalog_categories(shop_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid='catalog_products'::regclass
      AND conname='catalog_products_cost_minor_bounds'
  ) THEN
    ALTER TABLE catalog_products ADD CONSTRAINT catalog_products_cost_minor_bounds
      CHECK(cost_price_minor IS NULL OR cost_price_minor BETWEEN 0 AND 10000000000);
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS catalog_products_shop_category
  ON catalog_products(shop_id,category_id,id);
-- Database grants are narrow for mutations. API OWNER authorization protects cost read/write;
-- ozzyl_app is one shared application role, never a direct cashier database credential.
GRANT SELECT,INSERT ON catalog_categories TO ozzyl_app;
GRANT UPDATE(name,archived_at,updated_at) ON catalog_categories TO ozzyl_app;
GRANT UPDATE(category_id,cost_price_minor) ON catalog_products TO ozzyl_app;
-- Original catalog_products SELECT grant intentionally preserved for existing catalog/stock flows.
