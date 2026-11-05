-- Saved product/service shortcuts only; no inventory, stock or purchase tracking.
CREATE TABLE IF NOT EXISTS catalog_products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id),
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 160),
  sku TEXT,
  unit_price_minor BIGINT NOT NULL CHECK (unit_price_minor >= 0 AND unit_price_minor <= 10000000000),
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(shop_id,id)
);
CREATE UNIQUE INDEX IF NOT EXISTS catalog_products_shop_name_key ON catalog_products(shop_id,lower(name));
CREATE INDEX IF NOT EXISTS catalog_products_shop_active ON catalog_products(shop_id,active,name);
ALTER TABLE catalog_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE catalog_products FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS catalog_products_shop_scope ON catalog_products;
CREATE POLICY catalog_products_shop_scope ON catalog_products FOR ALL
  USING(shop_id = NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK(shop_id = NULLIF(current_setting('app.shop_id',true),'')::uuid);

ALTER TABLE shops ADD COLUMN IF NOT EXISTS receipt_address TEXT NOT NULL DEFAULT '';
ALTER TABLE shops ADD COLUMN IF NOT EXISTS receipt_phone TEXT NOT NULL DEFAULT '';
ALTER TABLE shops ADD COLUMN IF NOT EXISTS receipt_footer TEXT NOT NULL DEFAULT 'ধন্যবাদ, আবার আসবেন।';
ALTER TABLE shops ADD COLUMN IF NOT EXISTS receipt_logo_data_url TEXT;
ALTER TABLE shops ADD COLUMN IF NOT EXISTS default_paper TEXT NOT NULL DEFAULT 'POS80';

GRANT SELECT,INSERT ON catalog_products TO ozzyl_app;
GRANT UPDATE(name,sku,unit_price_minor,active,updated_at) ON catalog_products TO ozzyl_app;
GRANT UPDATE(name,receipt_address,receipt_phone,receipt_footer,receipt_logo_data_url,default_paper) ON shops TO ozzyl_app;
