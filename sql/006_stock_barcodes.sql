-- Ozzyl Billing: additive stock, permanent internal Code-128 identity and label preferences.
-- Existing catalog products remain UNTRACKED and zero pieces. No synthetic stock is created.
CREATE SEQUENCE IF NOT EXISTS catalog_barcode_seq START WITH 100001;
ALTER TABLE catalog_products
  ADD COLUMN IF NOT EXISTS track_stock BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS stock_on_hand BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS barcode_code TEXT NOT NULL DEFAULT ('O' || lpad(nextval('catalog_barcode_seq')::text,6,'0'));
CREATE UNIQUE INDEX IF NOT EXISTS catalog_barcode_global_unique ON catalog_products(barcode_code);
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='catalog_stock_nonnegative') THEN
    ALTER TABLE catalog_products ADD CONSTRAINT catalog_stock_nonnegative CHECK(stock_on_hand BETWEEN 0 AND 1000000000);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='catalog_barcode_shape') THEN
    ALTER TABLE catalog_products ADD CONSTRAINT catalog_barcode_shape CHECK(barcode_code ~ '^O[0-9]{6,12}$');
  END IF;
END $$;
-- Preserve permanent product linkage without changing historical pricing.
ALTER TABLE invoice_lines ADD COLUMN IF NOT EXISTS product_id UUID;
CREATE UNIQUE INDEX IF NOT EXISTS invoice_lines_shop_id_unique ON invoice_lines(shop_id,id);
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='invoice_line_catalog_identity') THEN
    ALTER TABLE invoice_lines ADD CONSTRAINT invoice_line_catalog_identity
      FOREIGN KEY(shop_id,product_id) REFERENCES catalog_products(shop_id,id);
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS invoice_lines_by_product ON invoice_lines(shop_id,product_id) WHERE product_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS stock_movements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id),
  product_id UUID NOT NULL,
  actor_user_id UUID NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK(kind IN ('INITIAL','IN','OUT','CORRECTION','SALE','VOID')),
  delta_pieces BIGINT NOT NULL CHECK(delta_pieces BETWEEN -1000000000 AND 1000000000 AND delta_pieces<>0),
  before_pieces BIGINT NOT NULL CHECK(before_pieces BETWEEN 0 AND 1000000000),
  after_pieces BIGINT NOT NULL CHECK(after_pieces BETWEEN 0 AND 1000000000),
  reason TEXT NOT NULL CHECK(length(trim(reason)) BETWEEN 2 AND 300),
  invoice_line_id UUID,
  reverses_id UUID UNIQUE REFERENCES stock_movements(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY(shop_id,product_id) REFERENCES catalog_products(shop_id,id),
  FOREIGN KEY(shop_id,invoice_line_id) REFERENCES invoice_lines(shop_id,id),
  CHECK(after_pieces = before_pieces + delta_pieces),
  CHECK((kind IN ('SALE','VOID')) = (invoice_line_id IS NOT NULL)),
  CHECK((kind='VOID') = (reverses_id IS NOT NULL)),
  UNIQUE(shop_id,invoice_line_id,kind)
);
CREATE INDEX IF NOT EXISTS stock_movements_shop_product ON stock_movements(shop_id,product_id,created_at DESC);
ALTER TABLE stock_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_movements FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS stock_movements_tenant_scope ON stock_movements;
CREATE POLICY stock_movements_tenant_scope ON stock_movements FOR ALL
  USING(shop_id = NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK(shop_id = NULLIF(current_setting('app.shop_id',true),'')::uuid);

ALTER TABLE shops ADD COLUMN IF NOT EXISTS label_width_mm NUMERIC(6,2) NOT NULL DEFAULT 38;
ALTER TABLE shops ADD COLUMN IF NOT EXISTS label_height_mm NUMERIC(6,2) NOT NULL DEFAULT 25;
ALTER TABLE shops ADD COLUMN IF NOT EXISTS label_gap_mm NUMERIC(5,2) NOT NULL DEFAULT 2;
ALTER TABLE shops ADD COLUMN IF NOT EXISTS label_margin_mm NUMERIC(5,2) NOT NULL DEFAULT 1;
ALTER TABLE shops ADD COLUMN IF NOT EXISTS label_columns INT NOT NULL DEFAULT 1;
ALTER TABLE shops ADD COLUMN IF NOT EXISTS label_page_format TEXT NOT NULL DEFAULT 'ROLL';
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='shops_label_preference_bounds') THEN
    ALTER TABLE shops ADD CONSTRAINT shops_label_preference_bounds CHECK(
      label_width_mm BETWEEN 20 AND 150 AND label_height_mm BETWEEN 15 AND 150
      AND label_gap_mm BETWEEN 0 AND 15 AND label_margin_mm BETWEEN 0 AND 12
      AND label_columns BETWEEN 1 AND 8 AND label_page_format IN ('ROLL','A4','A5')
    );
  END IF;
END $$;
-- Never grant delete/update on the immutable audit ledger.
GRANT USAGE,SELECT ON SEQUENCE catalog_barcode_seq TO ozzyl_app;
GRANT SELECT,INSERT ON stock_movements TO ozzyl_app;
GRANT UPDATE(track_stock,stock_on_hand) ON catalog_products TO ozzyl_app;
GRANT UPDATE(product_id) ON invoice_lines TO ozzyl_app;
GRANT UPDATE(label_width_mm,label_height_mm,label_gap_mm,label_margin_mm,label_columns,label_page_format) ON shops TO ozzyl_app;
