-- 087: tenant-scoped immutable selling-unit identities, price labels and invoice snapshots.
-- One canonical product base-stock count; NO new stock, finance, refund, or COGS writer.
-- Historical 001-086 SQL checksums and all existing invoices remain unchanged.
CREATE TABLE product_sale_units (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id),
  product_id UUID NOT NULL,
  label TEXT NOT NULL CHECK (length(btrim(label)) BETWEEN 2 AND 48),
  base_units_per_unit BIGINT NOT NULL CHECK (base_units_per_unit BETWEEN 1 AND 1000000000),
  unit_price_minor BIGINT NOT NULL CHECK (unit_price_minor BETWEEN 0 AND 10000000000),
  wholesale_price_minor BIGINT CHECK (wholesale_price_minor BETWEEN 0 AND 10000000000),
  barcode_code TEXT NOT NULL DEFAULT
    ('U'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,16)))
    CHECK(barcode_code ~ '^U[0-9A-F]{16}$'),
  active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY(shop_id,product_id) REFERENCES catalog_products(shop_id,id) ON DELETE RESTRICT,
  UNIQUE(shop_id,product_id,id),
  UNIQUE(shop_id,barcode_code)
);
CREATE UNIQUE INDEX product_sale_units_shop_product_label
  ON product_sale_units(shop_id,product_id,lower(btrim(label)));
CREATE INDEX product_sale_units_shop_product_active
  ON product_sale_units(shop_id,product_id,active,label,id);
ALTER TABLE product_sale_units ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_sale_units FORCE ROW LEVEL SECURITY;
CREATE POLICY product_sale_units_tenant_scope ON product_sale_units FOR ALL
  USING (shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK (shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON public.product_sale_units FROM PUBLIC,ozzyl_app;
GRANT SELECT,INSERT ON public.product_sale_units TO ozzyl_app;
GRANT UPDATE(unit_price_minor,wholesale_price_minor,active,updated_at)
  ON public.product_sale_units TO ozzyl_app;
-- Factor and barcode cannot be updated after creation; old invoices never change.
ALTER TABLE invoice_lines
  ADD COLUMN sale_unit_id UUID,
  ADD COLUMN sale_unit_label TEXT,
  ADD COLUMN sale_unit_factor BIGINT,
  ADD COLUMN sale_base_units BIGINT,
  ADD COLUMN sale_unit_price_mode TEXT;
ALTER TABLE invoice_lines ADD CONSTRAINT invoice_line_sale_unit_snapshot_valid CHECK(
  (sale_unit_id IS NULL AND sale_unit_label IS NULL
    AND sale_unit_factor IS NULL AND sale_base_units IS NULL AND sale_unit_price_mode IS NULL)
  OR
  (sale_unit_id IS NOT NULL AND sale_unit_label IS NOT NULL
    AND length(btrim(sale_unit_label)) BETWEEN 2 AND 48
    AND sale_unit_factor BETWEEN 1 AND 1000000000
    AND sale_base_units BETWEEN 1 AND 1000000000
    AND sale_unit_price_mode IN ('RETAIL','WHOLESALE'))
);
ALTER TABLE invoice_lines ADD CONSTRAINT invoice_line_sale_unit_catalog_fk
  FOREIGN KEY(shop_id,product_id,sale_unit_id)
  REFERENCES product_sale_units(shop_id,product_id,id);
CREATE INDEX invoice_lines_sale_unit_lookup
  ON invoice_lines(shop_id,sale_unit_id) WHERE sale_unit_id IS NOT NULL;
