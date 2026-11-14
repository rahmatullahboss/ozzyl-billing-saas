-- Smart Pack / Loose Selling: forward-only tenant-scoped selection groups.
-- This migration adds NO stock, invoice, price, payment or accounting writer.
-- Source release flag OZZYL_SMART_PACK_ENABLED defaults OFF until production acceptance.
-- Migration 081 is reserved on the reviewed combined source branch; not a live migration.
CREATE TABLE retail_scan_groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id),
  code TEXT NOT NULL DEFAULT ('B'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,16)))
    CHECK(code ~ '^B[0-9A-F]{16}$'),
  kind TEXT NOT NULL CHECK(kind IN ('SINGLE_PACK','MIXED_BOX','SHELF_BIN')),
  label TEXT NOT NULL CHECK(length(btrim(label)) BETWEEN 2 AND 100),
  active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(shop_id,id), UNIQUE(code)
);
CREATE INDEX retail_scan_groups_shop_active ON retail_scan_groups(shop_id,active,created_at DESC,id DESC);
CREATE TABLE retail_scan_group_items (
  shop_id UUID NOT NULL,
  group_id UUID NOT NULL,
  product_id UUID NOT NULL,
  suggested_base_units BIGINT NOT NULL CHECK(suggested_base_units BETWEEN 1 AND 1000000000),
  PRIMARY KEY(shop_id,group_id,product_id),
  FOREIGN KEY(shop_id,group_id) REFERENCES retail_scan_groups(shop_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(shop_id,product_id) REFERENCES catalog_products(shop_id,id) ON DELETE RESTRICT
);
CREATE INDEX retail_scan_group_items_shop_product ON retail_scan_group_items(shop_id,product_id,group_id);

ALTER TABLE retail_scan_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE retail_scan_groups FORCE ROW LEVEL SECURITY;
CREATE POLICY retail_scan_groups_scope ON retail_scan_groups FOR ALL
  USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
ALTER TABLE retail_scan_group_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE retail_scan_group_items FORCE ROW LEVEL SECURITY;
CREATE POLICY retail_scan_group_items_scope ON retail_scan_group_items FOR ALL
  USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON retail_scan_groups,retail_scan_group_items FROM PUBLIC,ozzyl_app;
GRANT SELECT,INSERT ON retail_scan_groups,retail_scan_group_items TO ozzyl_app;
GRANT UPDATE(active,updated_at) ON retail_scan_groups TO ozzyl_app;
-- No runtime UPDATE/DELETE of group contents, group codes or financial evidence.
