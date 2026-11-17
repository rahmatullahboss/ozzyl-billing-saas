-- 090: immutable mixed-bundle recipes and actual invoice component snapshots.
-- One canonical invoice/stock balance. Never create a parallel bundle stock ledger.
CREATE TABLE IF NOT EXISTS product_bundle_recipes(
  shop_id UUID NOT NULL REFERENCES shops(id),
  id UUID NOT NULL DEFAULT gen_random_uuid(),
  version INTEGER NOT NULL DEFAULT 1 CHECK(version BETWEEN 1 AND 2147483647),
  name TEXT NOT NULL CHECK(length(btrim(name)) BETWEEN 2 AND 120),
  kind TEXT NOT NULL CHECK(kind IN('FIXED','DYNAMIC')),
  unit_price_minor BIGINT NOT NULL CHECK(unit_price_minor BETWEEN 0 AND 10000000000),
  component_count INTEGER NOT NULL CHECK(component_count BETWEEN 1 AND 50),
  active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(shop_id,id,version)
);
CREATE INDEX IF NOT EXISTS bundle_recipes_shop_active
 ON product_bundle_recipes(shop_id,active,name,id);

CREATE TABLE IF NOT EXISTS product_bundle_components(
  shop_id UUID NOT NULL,
  recipe_id UUID NOT NULL,
  recipe_version INTEGER NOT NULL,
  component_position INTEGER NOT NULL CHECK(component_position BETWEEN 0 AND 49),
  id UUID NOT NULL DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL,
  selling_unit_id UUID NOT NULL,
  selling_unit_version INTEGER NOT NULL CHECK(selling_unit_version BETWEEN 1 AND 2147483647),
  selling_unit_code TEXT NOT NULL CHECK(length(selling_unit_code) BETWEEN 1 AND 20),
  quantity_per_bundle NUMERIC(12,3) NOT NULL CHECK(quantity_per_bundle>0 AND quantity_per_bundle<=1000000),
  base_units_per_selling_unit BIGINT NOT NULL CHECK(base_units_per_selling_unit BETWEEN 1 AND 1000000000),
  allocated_price_minor_per_bundle BIGINT NOT NULL CHECK(allocated_price_minor_per_bundle BETWEEN 0 AND 10000000000),
  PRIMARY KEY(shop_id,recipe_id,recipe_version,component_position),
  UNIQUE(shop_id,recipe_id,recipe_version,id),
  FOREIGN KEY(shop_id,recipe_id,recipe_version)
    REFERENCES product_bundle_recipes(shop_id,id,version) ON UPDATE RESTRICT ON DELETE RESTRICT,
  FOREIGN KEY(shop_id,product_id,selling_unit_id)
    REFERENCES product_selling_units(shop_id,product_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS bundle_invoice_groups(
  id UUID NOT NULL DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL,
  invoice_id UUID NOT NULL,
  recipe_id UUID NOT NULL,
  recipe_version INTEGER NOT NULL,
  bundle_quantity BIGINT NOT NULL CHECK(bundle_quantity BETWEEN 1 AND 1000000),
  bundle_unit_price_minor BIGINT NOT NULL CHECK(bundle_unit_price_minor BETWEEN 0 AND 10000000000),
  bundle_total_minor BIGINT NOT NULL CHECK(bundle_total_minor BETWEEN 0 AND 10000000000),
  snapshot_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(id),
  UNIQUE(shop_id,id),
  UNIQUE(shop_id,invoice_id,id),
  FOREIGN KEY(shop_id,invoice_id) REFERENCES invoices(shop_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(shop_id,recipe_id,recipe_version)
    REFERENCES product_bundle_recipes(shop_id,id,version) ON DELETE RESTRICT,
  CHECK(bundle_total_minor=bundle_quantity*bundle_unit_price_minor)
);
CREATE INDEX IF NOT EXISTS bundle_invoice_groups_invoice
 ON bundle_invoice_groups(shop_id,invoice_id);

ALTER TABLE invoice_lines
 ADD COLUMN IF NOT EXISTS bundle_group_id UUID,
 ADD COLUMN IF NOT EXISTS bundle_component_index INTEGER,
 ADD COLUMN IF NOT EXISTS bundle_unit_id UUID,
 ADD COLUMN IF NOT EXISTS bundle_base_factor BIGINT,
 ADD COLUMN IF NOT EXISTS bundle_base_units BIGINT;

DO $mus090$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='invoice_lines'::regclass
               AND conname='mus090_bundle_snapshot_complete') THEN
   ALTER TABLE invoice_lines ADD CONSTRAINT mus090_bundle_snapshot_complete CHECK(
     (bundle_group_id IS NULL AND bundle_component_index IS NULL AND bundle_unit_id IS NULL
      AND bundle_base_factor IS NULL AND bundle_base_units IS NULL)
     OR
     (bundle_group_id IS NOT NULL AND bundle_component_index BETWEEN 0 AND 49
      AND bundle_unit_id IS NOT NULL AND bundle_base_factor BETWEEN 1 AND 1000000000
      AND bundle_base_units BETWEEN 1 AND 1000000000
      AND selling_unit_id IS NULL AND product_id IS NOT NULL
      AND bundle_base_units=quantity*bundle_base_factor)
   );
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='invoice_lines'::regclass
               AND conname='mus090_invoice_group_fk') THEN
   ALTER TABLE invoice_lines ADD CONSTRAINT mus090_invoice_group_fk
    FOREIGN KEY(shop_id,invoice_id,bundle_group_id)
    REFERENCES bundle_invoice_groups(shop_id,invoice_id,id)
    ON UPDATE RESTRICT ON DELETE RESTRICT;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='invoice_lines'::regclass
               AND conname='mus090_component_unit_fk') THEN
   ALTER TABLE invoice_lines ADD CONSTRAINT mus090_component_unit_fk
    FOREIGN KEY(shop_id,product_id,bundle_unit_id)
    REFERENCES product_selling_units(shop_id,product_id,id)
    ON UPDATE RESTRICT ON DELETE RESTRICT;
 END IF;
END
$mus090$;

CREATE UNIQUE INDEX IF NOT EXISTS mus090_component_position_once
 ON invoice_lines(shop_id,invoice_id,bundle_group_id,bundle_component_index)
 WHERE bundle_group_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS mus090_component_group
 ON invoice_lines(shop_id,invoice_id,bundle_group_id)
 WHERE bundle_group_id IS NOT NULL;

CREATE OR REPLACE FUNCTION mus090_immutable_recipe() RETURNS trigger
LANGUAGE plpgsql AS $mus090_immut$
BEGIN
 RAISE EXCEPTION 'MUS090_IMMUTABLE_RECIPE_OR_INVOICE' USING ERRCODE='23514';
END
$mus090_immut$;
DROP TRIGGER IF EXISTS mus090_components_immutable ON product_bundle_components;
CREATE TRIGGER mus090_components_immutable BEFORE UPDATE OR DELETE ON product_bundle_components
 FOR EACH ROW EXECUTE FUNCTION mus090_immutable_recipe();
DROP TRIGGER IF EXISTS mus090_groups_immutable ON bundle_invoice_groups;
CREATE TRIGGER mus090_groups_immutable BEFORE UPDATE OR DELETE ON bundle_invoice_groups
 FOR EACH ROW EXECUTE FUNCTION mus090_immutable_recipe();
DROP TRIGGER IF EXISTS mus090_invoice_snapshot_immutable ON invoice_lines;
CREATE TRIGGER mus090_invoice_snapshot_immutable
 BEFORE UPDATE OF bundle_group_id,bundle_component_index,bundle_unit_id,
   bundle_base_factor,bundle_base_units ON invoice_lines
 FOR EACH ROW EXECUTE FUNCTION mus090_immutable_recipe();

CREATE OR REPLACE FUNCTION mus090_recipe_update_guard() RETURNS trigger
LANGUAGE plpgsql AS $mus090_recipe$
BEGIN
 IF ROW(NEW.shop_id,NEW.id,NEW.version,NEW.name,NEW.kind,NEW.unit_price_minor,
        NEW.component_count,NEW.created_by,NEW.created_at)
    IS DISTINCT FROM
    ROW(OLD.shop_id,OLD.id,OLD.version,OLD.name,OLD.kind,OLD.unit_price_minor,
        OLD.component_count,OLD.created_by,OLD.created_at)
     OR (NOT OLD.active AND NEW.active) THEN
   RAISE EXCEPTION 'MUS090_RECIPE_IMMUTABLE' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END
$mus090_recipe$;
DROP TRIGGER IF EXISTS mus090_recipe_guard ON product_bundle_recipes;
CREATE TRIGGER mus090_recipe_guard BEFORE UPDATE OR DELETE ON product_bundle_recipes
 FOR EACH ROW EXECUTE FUNCTION mus090_recipe_update_guard();

ALTER TABLE product_bundle_recipes ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_bundle_recipes FORCE ROW LEVEL SECURITY;
CREATE POLICY mus090_recipe_tenant ON product_bundle_recipes FOR ALL
  USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
ALTER TABLE product_bundle_components ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_bundle_components FORCE ROW LEVEL SECURITY;
CREATE POLICY mus090_component_tenant ON product_bundle_components FOR ALL
  USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
ALTER TABLE bundle_invoice_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE bundle_invoice_groups FORCE ROW LEVEL SECURITY;
CREATE POLICY mus090_invoice_tenant ON bundle_invoice_groups FOR ALL
  USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);

REVOKE ALL ON product_bundle_recipes,product_bundle_components,bundle_invoice_groups
 FROM PUBLIC,ozzyl_app;
GRANT SELECT,INSERT ON product_bundle_recipes,product_bundle_components,bundle_invoice_groups
 TO ozzyl_app;
GRANT UPDATE(active) ON product_bundle_recipes TO ozzyl_app;
GRANT SELECT(bundle_group_id,bundle_component_index,bundle_unit_id,bundle_base_factor,bundle_base_units)
 ON invoice_lines TO ozzyl_app;
-- Invoice line insertion remains authenticated through the existing bill writer.
-- No app UPDATE privileges on bundle snapshots; original posted facts cannot change.
