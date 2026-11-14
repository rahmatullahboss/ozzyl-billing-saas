-- Independent GTIN/EAN/UPC alias support. Existing internal Code 128 identities do not change.
-- One GTIN identity may be linked only once within a shop, but across shops is permitted.
CREATE TABLE IF NOT EXISTS product_barcode_aliases (
  shop_id UUID NOT NULL REFERENCES shops(id),
  product_id UUID NOT NULL,
  code TEXT NOT NULL CHECK (code ~ '^[0-9]{8}([0-9]{4}([0-9]{1,2})?)?$'),
  gtin14 TEXT NOT NULL CHECK (gtin14 ~ '^[0-9]{14}$'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (shop_id,gtin14),
  FOREIGN KEY (shop_id,product_id) REFERENCES catalog_products(shop_id,id)
);
CREATE INDEX IF NOT EXISTS product_barcode_aliases_shop_product ON product_barcode_aliases(shop_id,product_id);
ALTER TABLE product_barcode_aliases ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_barcode_aliases FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS product_barcode_aliases_shop_scope ON product_barcode_aliases;
CREATE POLICY product_barcode_aliases_shop_scope ON product_barcode_aliases FOR ALL
  USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON product_barcode_aliases FROM PUBLIC,ozzyl_app;
GRANT SELECT,INSERT,DELETE ON product_barcode_aliases TO ozzyl_app;
