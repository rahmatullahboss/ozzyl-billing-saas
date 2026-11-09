-- 030: Supplier and purchase DRAFT foundation only.
-- Deliberately NO goods receipt, AP, stock, invoices, expense or cash mutation.
CREATE TABLE retail_suppliers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id),
  name TEXT NOT NULL CHECK(name=btrim(name) AND char_length(name) BETWEEN 2 AND 160),
  phone TEXT CHECK(phone IS NULL OR char_length(phone) BETWEEN 5 AND 45),
  contact TEXT CHECK(contact IS NULL OR char_length(contact)<=120),
  address TEXT CHECK(address IS NULL OR char_length(address)<=260),
  active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(shop_id,id)
);
-- Name identity stays reserved when inactive to prevent historical ambiguity.
CREATE UNIQUE INDEX retail_suppliers_shop_name_unique ON retail_suppliers(shop_id,lower(btrim(name)));
CREATE INDEX retail_suppliers_shop_active ON retail_suppliers(shop_id,active,name,id);

CREATE TABLE purchase_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id),
  supplier_id UUID NOT NULL,
  status TEXT NOT NULL DEFAULT 'DRAFT'
    CHECK(status IN ('DRAFT','ORDERED','PART_RECEIVED','RECEIVED','CANCELLED')),
  reference TEXT CHECK(reference IS NULL OR char_length(reference)<=80),
  note TEXT CHECK(note IS NULL OR char_length(note)<=300),
  total_minor BIGINT NOT NULL DEFAULT 0 CHECK(total_minor BETWEEN 0 AND 9007199254740991),
  created_by UUID NOT NULL REFERENCES users(id),
  confirmed_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  confirmed_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY(shop_id,supplier_id) REFERENCES retail_suppliers(shop_id,id),
  CHECK((confirmed_at IS NULL)=(confirmed_by IS NULL)),
  CHECK(status IN ('DRAFT','CANCELLED') OR confirmed_at IS NOT NULL),
  UNIQUE(shop_id,id)
);
CREATE INDEX purchase_orders_shop_status ON purchase_orders(shop_id,status,created_at DESC,id);
CREATE INDEX purchase_orders_shop_supplier ON purchase_orders(shop_id,supplier_id,created_at DESC,id);

CREATE TABLE purchase_order_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL,
  purchase_order_id UUID NOT NULL,
  product_id UUID NOT NULL,
  line_no INTEGER NOT NULL CHECK(line_no BETWEEN 1 AND 100),
  product_name TEXT NOT NULL CHECK(char_length(btrim(product_name)) BETWEEN 1 AND 160),
  sale_unit_code TEXT NOT NULL CHECK(sale_unit_code IN ('PCS','KG','G','L','ML','M','CM')),
  package_label TEXT NOT NULL CHECK(char_length(btrim(package_label)) BETWEEN 1 AND 80),
  base_units_per_pack BIGINT NOT NULL CHECK(base_units_per_pack BETWEEN 1 AND 1000000000),
  pack_quantity NUMERIC(12,3) NOT NULL CHECK(pack_quantity>0 AND pack_quantity<=1000000),
  ordered_base_units BIGINT NOT NULL CHECK(ordered_base_units BETWEEN 1 AND 1000000000),
  unit_cost_minor BIGINT NOT NULL CHECK(unit_cost_minor BETWEEN 0 AND 10000000000),
  line_total_minor BIGINT NOT NULL CHECK(line_total_minor BETWEEN 0 AND 9007199254740991),
  CHECK(ordered_base_units=base_units_per_pack*pack_quantity),
  CHECK(line_total_minor=ROUND(unit_cost_minor*pack_quantity)),
  FOREIGN KEY(shop_id,purchase_order_id) REFERENCES purchase_orders(shop_id,id),
  FOREIGN KEY(shop_id,product_id) REFERENCES catalog_products(shop_id,id),
  UNIQUE(shop_id,purchase_order_id,line_no),
  UNIQUE(shop_id,purchase_order_id,product_id),
  UNIQUE(shop_id,id)
);
CREATE INDEX purchase_order_lines_shop_order ON purchase_order_lines(shop_id,purchase_order_id,line_no);

ALTER TABLE retail_suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE retail_suppliers FORCE ROW LEVEL SECURITY;
CREATE POLICY retail_suppliers_shop_scope ON retail_suppliers FOR ALL
  USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
ALTER TABLE purchase_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_orders FORCE ROW LEVEL SECURITY;
CREATE POLICY purchase_orders_shop_scope ON purchase_orders FOR ALL
  USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
ALTER TABLE purchase_order_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_order_lines FORCE ROW LEVEL SECURITY;
CREATE POLICY purchase_order_lines_shop_scope ON purchase_order_lines FOR ALL
  USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);

REVOKE ALL ON retail_suppliers,purchase_orders,purchase_order_lines FROM PUBLIC,ozzyl_app;
GRANT SELECT,INSERT ON retail_suppliers,purchase_orders,purchase_order_lines TO ozzyl_app;
GRANT UPDATE(name,phone,contact,address,active,updated_at) ON retail_suppliers TO ozzyl_app;
GRANT UPDATE(status,confirmed_by,confirmed_at,updated_at) ON purchase_orders TO ozzyl_app;
-- No purchase_order_lines UPDATE/DELETE and no financial or stock table grants here.
