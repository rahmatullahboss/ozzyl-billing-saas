-- G08 DRAFT ONLY. Deliberately unnumbered / NOT present in migration manifest.
-- A00 must approve a fresh forward-only version after 056-059 reconciliation.
-- Per-variant stock, SKU and barcode live on existing catalog_products child rows.
-- Parent must be a non-sellable, inactive, stockless catalog_products row.
ALTER TABLE catalog_products ADD COLUMN variant_parent BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE catalog_products ADD CONSTRAINT agent05_variant_parent_stockless
  CHECK (NOT variant_parent OR
    (NOT active AND NOT track_stock AND stock_on_hand=0 AND reserved_pieces=0));
CREATE INDEX agent05_variant_parent_list ON catalog_products(shop_id,name,id)
  WHERE variant_parent=true;
CREATE TABLE catalog_product_variants (
  shop_id UUID NOT NULL REFERENCES shops(id),
  parent_product_id UUID NOT NULL,
  product_id UUID NOT NULL,
  size TEXT CHECK (size IS NULL OR (length(size) BETWEEN 1 AND 60 AND size=btrim(size))),
  color TEXT CHECK (color IS NULL OR (length(color) BETWEEN 1 AND 60 AND color=btrim(color))),
  combination_key TEXT NOT NULL CHECK (length(combination_key) BETWEEN 3 AND 260),
  normalized_sku TEXT NOT NULL CHECK (length(normalized_sku) BETWEEN 1 AND 48),
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (shop_id,product_id),
  CONSTRAINT product_variant_parent_fk FOREIGN KEY(shop_id,parent_product_id)
    REFERENCES catalog_products(shop_id,id),
  CONSTRAINT product_variant_child_fk FOREIGN KEY(shop_id,product_id)
    REFERENCES catalog_products(shop_id,id),
  CONSTRAINT product_variant_distinct CHECK(parent_product_id<>product_id),
  CONSTRAINT product_variant_options CHECK(size IS NOT NULL OR color IS NOT NULL),
  CONSTRAINT product_variant_parent_combination UNIQUE(shop_id,parent_product_id,combination_key)
);
-- SQL normalized dimensions are an independent safeguard against stale/forged
-- client-provided combination keys.
CREATE UNIQUE INDEX agent05_variant_normalized_dimensions_unique
  ON catalog_product_variants (
    shop_id,parent_product_id,
    lower(regexp_replace(coalesce(size,''),'[[:space:]]+',' ','g')),
    lower(regexp_replace(coalesce(color,''),'[[:space:]]+',' ','g'))
  );
CREATE INDEX agent05_variants_by_parent ON catalog_product_variants(shop_id,parent_product_id,created_at,product_id);

ALTER TABLE catalog_product_variants ENABLE ROW LEVEL SECURITY;
ALTER TABLE catalog_product_variants FORCE ROW LEVEL SECURITY;
CREATE POLICY catalog_product_variants_scope ON catalog_product_variants
  FOR ALL USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);

CREATE FUNCTION agent05_verify_variant_link() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
DECLARE parent_row RECORD; child_row RECORD;
BEGIN
  SELECT id,active,track_stock,stock_on_hand,reserved_pieces,unit_code,variant_parent INTO parent_row
    FROM catalog_products WHERE shop_id=NEW.shop_id AND id=NEW.parent_product_id FOR UPDATE;
  IF NOT FOUND OR NOT parent_row.variant_parent OR parent_row.active OR parent_row.track_stock
     OR parent_row.stock_on_hand<>0 OR parent_row.reserved_pieces<>0 THEN
    RAISE EXCEPTION 'G08 parent must be inactive, untracked and empty'
      USING ERRCODE='23514';
  END IF;
  IF EXISTS (SELECT 1 FROM catalog_product_variants
      WHERE shop_id=NEW.shop_id AND product_id=NEW.parent_product_id) THEN
    RAISE EXCEPTION 'G08 variant cannot be a variant parent'
      USING ERRCODE='23514';
  END IF;
  SELECT id,active,track_stock,unit_code,sku,variant_parent INTO child_row
    FROM catalog_products WHERE shop_id=NEW.shop_id AND id=NEW.product_id FOR UPDATE;
  IF NOT FOUND OR child_row.variant_parent OR NOT child_row.track_stock
     OR parent_row.unit_code<>child_row.unit_code
     OR lower(btrim(coalesce(child_row.sku,'')))<>NEW.normalized_sku THEN
    RAISE EXCEPTION 'G08 child must be a tracked product with matching unit and SKU'
      USING ERRCODE='23514';
  END IF;
  IF EXISTS (SELECT 1 FROM catalog_product_variants
      WHERE shop_id=NEW.shop_id AND parent_product_id=NEW.product_id) THEN
    RAISE EXCEPTION 'G08 variant child cannot also be a parent' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER agent05_verify_variant_link_trg
  BEFORE INSERT ON catalog_product_variants
  FOR EACH ROW EXECUTE FUNCTION agent05_verify_variant_link();

-- Do not allow the historical parent to resume selling after it becomes a
-- grouping row. Do not rename/re-SKU an identified variant and silently change
-- the meaning of printed labels. Price, active and stock adjustments still use
-- the existing guarded catalog/stock endpoints.
CREATE FUNCTION agent05_guard_variant_catalog_mutations() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS(SELECT 1 FROM catalog_product_variants
     WHERE shop_id=OLD.shop_id AND parent_product_id=OLD.id) THEN
    IF NEW.active OR NEW.track_stock OR NEW.stock_on_hand<>0
       OR NEW.reserved_pieces<>0 OR NEW.name IS DISTINCT FROM OLD.name
       OR NEW.unit_code IS DISTINCT FROM OLD.unit_code THEN
      RAISE EXCEPTION 'G08 parent is a non-sellable grouping product' USING ERRCODE='23514';
    END IF;
  END IF;
  IF EXISTS(SELECT 1 FROM catalog_product_variants
     WHERE shop_id=OLD.shop_id AND product_id=OLD.id) THEN
    IF NEW.name IS DISTINCT FROM OLD.name OR NEW.sku IS DISTINCT FROM OLD.sku
       OR NEW.unit_code IS DISTINCT FROM OLD.unit_code OR NOT NEW.track_stock THEN
      RAISE EXCEPTION 'G08 variant identity and stock tracking are immutable' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER agent05_guard_variant_catalog_mutations_trg
  BEFORE UPDATE ON catalog_products FOR EACH ROW
  EXECUTE FUNCTION agent05_guard_variant_catalog_mutations();

-- Variant identity is immutable; disabling/reactivating child products via
-- existing catalog update routes is allowed, but no variant link is deleted.
GRANT SELECT,INSERT ON catalog_product_variants TO ozzyl_app;
REVOKE UPDATE,DELETE ON catalog_product_variants FROM ozzyl_app;
COMMENT ON TABLE catalog_product_variants IS
  'Agent 05 G08 candidate, A00 migration reservation pending: immutable relation between an inactive catalog parent and independent stock-bearing catalog child.';
