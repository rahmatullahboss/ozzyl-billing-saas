-- MUS-01 UNNUMBERED candidate. A00 reserves migration number and manifest slot.
-- Forward-only, additive. NEVER rewrite posted invoice_lines, stock or historical migrations.
-- Requires current catalog_products, product_barcode_aliases, memberships and ozzyl_app role.

CREATE TABLE IF NOT EXISTS product_selling_units (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id),
  product_id UUID NOT NULL,
  code TEXT NOT NULL CHECK (code ~ '^[A-Z][A-Z0-9_-]{0,19}$'),
  label TEXT NOT NULL CHECK (length(btrim(label)) BETWEEN 1 AND 60),
  base_units_per_unit BIGINT NOT NULL CHECK (base_units_per_unit BETWEEN 1 AND 1000000000),
  parent_unit_id UUID,
  retail_price_minor BIGINT NOT NULL CHECK (retail_price_minor BETWEEN 0 AND 10000000000),
  wholesale_price_minor BIGINT CHECK (wholesale_price_minor BETWEEN 0 AND 10000000000),
  wholesale_min_quantity NUMERIC(12,3) CHECK
    (wholesale_min_quantity > 0 AND wholesale_min_quantity <= 1000000),
  barcode_code TEXT CHECK
    (length(barcode_code) BETWEEN 1 AND 128 AND barcode_code !~ '[[:cntrl:]]'),
  is_default BOOLEAN NOT NULL DEFAULT false,
  active BOOLEAN NOT NULL DEFAULT true,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version BETWEEN 1 AND 2147483647),
  change_reason TEXT NOT NULL DEFAULT 'INITIAL_UNIT' CHECK(length(btrim(change_reason)) BETWEEN 3 AND 240),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(shop_id,product_id,id),
  UNIQUE(shop_id,product_id,code),
  FOREIGN KEY(shop_id,product_id) REFERENCES catalog_products(shop_id,id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  FOREIGN KEY(shop_id,product_id,parent_unit_id)
    REFERENCES product_selling_units(shop_id,product_id,id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CHECK(parent_unit_id IS NULL OR parent_unit_id<>id),
  CHECK ((wholesale_price_minor IS NULL)=(wholesale_min_quantity IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS product_selling_units_default_one
  ON product_selling_units(shop_id,product_id) WHERE is_default;
CREATE UNIQUE INDEX IF NOT EXISTS product_selling_units_barcode_shop
  ON product_selling_units(shop_id,barcode_code) WHERE barcode_code IS NOT NULL;
-- Numeric GTIN aliases also have a single canonical 14-digit identity. An 8/12/13
-- digit representation cannot shadow another unit's zero-padded form.
CREATE UNIQUE INDEX IF NOT EXISTS product_selling_units_gtin14_shop
  ON product_selling_units(shop_id,lpad(barcode_code,14,'0'))
  WHERE barcode_code ~ '^[0-9]{8}([0-9]{4}([0-9]{1,2})?)?
CREATE INDEX IF NOT EXISTS product_selling_units_product
  ON product_selling_units(shop_id,product_id,active,code);

CREATE TABLE IF NOT EXISTS product_selling_unit_versions (
  shop_id UUID NOT NULL,
  product_id UUID NOT NULL,
  unit_id UUID NOT NULL,
  version INTEGER NOT NULL CHECK(version>0),
  previous_snapshot JSONB,
  new_snapshot JSONB NOT NULL,
  reason TEXT NOT NULL,
  actor_user_id UUID,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(shop_id,product_id,unit_id,version),
  FOREIGN KEY(shop_id,product_id,unit_id)
    REFERENCES product_selling_units(shop_id,product_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(actor_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE TABLE IF NOT EXISTS product_selling_unit_price_events (
  shop_id UUID NOT NULL,
  product_id UUID NOT NULL,
  unit_id UUID NOT NULL,
  unit_version INTEGER NOT NULL,
  old_retail_price_minor BIGINT,
  new_retail_price_minor BIGINT NOT NULL,
  old_wholesale_price_minor BIGINT,
  new_wholesale_price_minor BIGINT,
  old_min_quantity NUMERIC(12,3),
  new_min_quantity NUMERIC(12,3),
  actor_user_id UUID,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(shop_id,product_id,unit_id,unit_version),
  FOREIGN KEY(shop_id,product_id,unit_id,unit_version)
    REFERENCES product_selling_unit_versions(shop_id,product_id,unit_id,version),
  FOREIGN KEY(actor_user_id) REFERENCES users(id) ON DELETE RESTRICT
);

-- Protect the archival evidence even against accidental privileged application UPDATE/DELETE.
CREATE OR REPLACE FUNCTION mus01_reject_immutable_edit() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'MUS01_IMMUTABLE_HISTORY' USING ERRCODE='23514';
END;
$$;
DROP TRIGGER IF EXISTS mus01_versions_immutable ON product_selling_unit_versions;
CREATE TRIGGER mus01_versions_immutable BEFORE UPDATE OR DELETE
  ON product_selling_unit_versions FOR EACH ROW EXECUTE FUNCTION mus01_reject_immutable_edit();
DROP TRIGGER IF EXISTS mus01_prices_immutable ON product_selling_unit_price_events;
CREATE TRIGGER mus01_prices_immutable BEFORE UPDATE OR DELETE
  ON product_selling_unit_price_events FOR EACH ROW EXECUTE FUNCTION mus01_reject_immutable_edit();

CREATE OR REPLACE FUNCTION mus01_validate_unit() RETURNS trigger
  LANGUAGE plpgsql AS $$
DECLARE parent_factor BIGINT;
BEGIN
  IF TG_OP='UPDATE' THEN
    IF NEW.id<>OLD.id OR NEW.shop_id<>OLD.shop_id OR NEW.product_id<>OLD.product_id
       OR NEW.code<>OLD.code OR NEW.is_default<>OLD.is_default
       OR NEW.created_at<>OLD.created_at THEN
      RAISE EXCEPTION 'MUS01_UNIT_IDENTITY_IMMUTABLE' USING ERRCODE='23514';
    END IF;
    IF OLD.is_default AND
      (NEW.base_units_per_unit<>OLD.base_units_per_unit OR
       NEW.parent_unit_id IS DISTINCT FROM OLD.parent_unit_id OR
       NEW.barcode_code IS DISTINCT FROM OLD.barcode_code OR
       NEW.wholesale_price_minor IS DISTINCT FROM OLD.wholesale_price_minor OR
       NEW.wholesale_min_quantity IS DISTINCT FROM OLD.wholesale_min_quantity) THEN
      RAISE EXCEPTION 'MUS01_DEFAULT_UNIT_LOCKED' USING ERRCODE='23514';
    END IF;
    IF OLD.version=2147483647 THEN
      RAISE EXCEPTION 'MUS01_UNIT_VERSION_EXHAUSTED' USING ERRCODE='23514';
    END IF;
    NEW.version:=OLD.version+1;
    NEW.updated_at:=now();
  END IF;
  IF NEW.parent_unit_id IS NOT NULL THEN
    SELECT base_units_per_unit INTO parent_factor FROM product_selling_units
      WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id
      AND id=NEW.parent_unit_id FOR SHARE;
    IF parent_factor IS NULL OR NEW.base_units_per_unit<=parent_factor
       OR NEW.base_units_per_unit%parent_factor<>0 THEN
      RAISE EXCEPTION 'MUS01_INVALID_PARENT_FACTOR' USING ERRCODE='23514';
    END IF;
  END IF;
  IF TG_OP='UPDATE' AND EXISTS(
    SELECT 1 FROM product_selling_units child WHERE child.shop_id=NEW.shop_id
    AND child.product_id=NEW.product_id AND child.parent_unit_id=NEW.id AND
      (NEW.base_units_per_unit>=child.base_units_per_unit OR
       child.base_units_per_unit%NEW.base_units_per_unit<>0 OR
       (child.active AND NOT NEW.active))
  ) THEN
    RAISE EXCEPTION 'MUS01_CHILD_UNIT_INCOMPATIBLE' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS mus01_validate_unit_write ON product_selling_units;
CREATE TRIGGER mus01_validate_unit_write BEFORE INSERT OR UPDATE
  ON product_selling_units FOR EACH ROW EXECUTE FUNCTION mus01_validate_unit();

-- Per-shop code advisory locks make unit vs alias inserts concurrency-safe.
CREATE OR REPLACE FUNCTION mus01_unit_barcode_check() RETURNS trigger
  LANGUAGE plpgsql AS $$
DECLARE canonical TEXT;
BEGIN
  IF NEW.barcode_code IS NULL THEN RETURN NEW; END IF;
  canonical:=CASE WHEN NEW.barcode_code ~ '^[0-9]{8}([0-9]{4}([0-9]{1,2})?)?$'
    THEN lpad(NEW.barcode_code,14,'0') ELSE NEW.barcode_code END;
  PERFORM pg_advisory_xact_lock(hashtextextended(
    NEW.shop_id::text||':'||canonical, 31987));
  IF EXISTS(SELECT 1 FROM catalog_products p
    WHERE p.shop_id=NEW.shop_id AND p.barcode_code=NEW.barcode_code) THEN
    RAISE EXCEPTION 'MUS01_PRODUCT_BARCODE_COLLISION' USING ERRCODE='23505';
  END IF;
  IF EXISTS(SELECT 1 FROM product_barcode_aliases a WHERE a.shop_id=NEW.shop_id AND
    (a.code=NEW.barcode_code OR
     (canonical ~ '^[0-9]{14}$' AND a.gtin14=canonical))) THEN
    RAISE EXCEPTION 'MUS01_ALIAS_BARCODE_COLLISION' USING ERRCODE='23505';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS mus01_unit_barcode_on_write ON product_selling_units;
CREATE TRIGGER mus01_unit_barcode_on_write BEFORE INSERT OR UPDATE OF barcode_code
  ON product_selling_units FOR EACH ROW EXECUTE FUNCTION mus01_unit_barcode_check();

CREATE OR REPLACE FUNCTION mus01_alias_barcode_check() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(
    NEW.shop_id::text||':'||NEW.gtin14,31987));
  IF EXISTS(SELECT 1 FROM product_selling_units u WHERE u.shop_id=NEW.shop_id AND
    (u.barcode_code=NEW.code OR
     (u.barcode_code ~ '^[0-9]{8}([0-9]{4}([0-9]{1,2})?)?$'
       AND lpad(u.barcode_code,14,'0')=NEW.gtin14))) THEN
    RAISE EXCEPTION 'MUS01_ALIAS_UNIT_COLLISION' USING ERRCODE='23505';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS mus01_alias_barcode_on_write ON product_barcode_aliases;
CREATE TRIGGER mus01_alias_barcode_on_write BEFORE INSERT OR UPDATE OF code,gtin14
  ON product_barcode_aliases FOR EACH ROW EXECUTE FUNCTION mus01_alias_barcode_check();

CREATE OR REPLACE FUNCTION mus01_record_unit_version() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE before_row JSONB; actor_id UUID;
BEGIN
  before_row:=CASE WHEN TG_OP='INSERT' THEN NULL ELSE to_jsonb(OLD) END;
  actor_id:=NULLIF(current_setting('app.actor_id',true),'')::uuid;
  INSERT INTO product_selling_unit_versions
    (shop_id,product_id,unit_id,version,previous_snapshot,new_snapshot,reason,actor_user_id)
  VALUES(NEW.shop_id,NEW.product_id,NEW.id,NEW.version,before_row,to_jsonb(NEW),
    NEW.change_reason,actor_id);
  IF TG_OP='INSERT' OR OLD.retail_price_minor IS DISTINCT FROM NEW.retail_price_minor
    OR OLD.wholesale_price_minor IS DISTINCT FROM NEW.wholesale_price_minor
    OR OLD.wholesale_min_quantity IS DISTINCT FROM NEW.wholesale_min_quantity THEN
    INSERT INTO product_selling_unit_price_events
      (shop_id,product_id,unit_id,unit_version,old_retail_price_minor,
       new_retail_price_minor,old_wholesale_price_minor,new_wholesale_price_minor,
       old_min_quantity,new_min_quantity,actor_user_id)
    VALUES(NEW.shop_id,NEW.product_id,NEW.id,NEW.version,
      CASE WHEN TG_OP='INSERT' THEN NULL ELSE OLD.retail_price_minor END,
      NEW.retail_price_minor,
      CASE WHEN TG_OP='INSERT' THEN NULL ELSE OLD.wholesale_price_minor END,
      NEW.wholesale_price_minor,
      CASE WHEN TG_OP='INSERT' THEN NULL ELSE OLD.wholesale_min_quantity END,
      NEW.wholesale_min_quantity,actor_id);
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION mus01_record_unit_version() FROM PUBLIC;
DROP TRIGGER IF EXISTS mus01_record_unit_version_on_write ON product_selling_units;
CREATE TRIGGER mus01_record_unit_version_on_write AFTER INSERT OR UPDATE
  ON product_selling_units FOR EACH ROW EXECUTE FUNCTION mus01_record_unit_version();

-- Populated-data backfill happens before FORCE RLS. Existing prices/stock are untouched.
INSERT INTO product_selling_units
  (shop_id,product_id,code,label,base_units_per_unit,retail_price_minor,
   active,is_default,change_reason)
SELECT p.shop_id,p.id,p.unit_code,p.unit_code,
 CASE p.unit_code WHEN 'KG' THEN 1000 WHEN 'L' THEN 1000 WHEN 'M' THEN 1000
  WHEN 'CM' THEN 10 ELSE 1 END,
 p.unit_price_minor,(p.active AND NOT p.variant_parent),true,'LEGACY_BACKFILL'
FROM catalog_products p
ON CONFLICT (shop_id,product_id,code) DO NOTHING;

CREATE OR REPLACE FUNCTION mus01_sync_legacy_product() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE base_factor BIGINT;
BEGIN
  IF TG_OP='UPDATE' AND NEW.unit_code<>OLD.unit_code THEN
    RAISE EXCEPTION 'MUS01_LEGACY_UNIT_CODE_LOCKED' USING ERRCODE='23514';
  END IF;
  base_factor:=CASE NEW.unit_code WHEN 'KG' THEN 1000 WHEN 'L' THEN 1000
    WHEN 'M' THEN 1000 WHEN 'CM' THEN 10 ELSE 1 END;
  INSERT INTO product_selling_units
    (shop_id,product_id,code,label,base_units_per_unit,retail_price_minor,
     active,is_default,change_reason)
  VALUES(NEW.shop_id,NEW.id,NEW.unit_code,NEW.unit_code,base_factor,
     NEW.unit_price_minor,(NEW.active AND NOT NEW.variant_parent),true,'LEGACY_PRODUCT_CREATED')
  ON CONFLICT (shop_id,product_id,code) DO NOTHING;
  IF TG_OP='UPDATE' THEN
    UPDATE product_selling_units SET retail_price_minor=NEW.unit_price_minor,
      active=(NEW.active AND NOT NEW.variant_parent),change_reason='LEGACY_PRODUCT_PRICE_SYNC'
      WHERE shop_id=NEW.shop_id AND product_id=NEW.id AND is_default AND
        (retail_price_minor IS DISTINCT FROM NEW.unit_price_minor OR
         active IS DISTINCT FROM (NEW.active AND NOT NEW.variant_parent));
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION mus01_sync_legacy_product() FROM PUBLIC;
DROP TRIGGER IF EXISTS mus01_product_legacy_sync ON catalog_products;
CREATE TRIGGER mus01_product_legacy_sync
  AFTER INSERT OR UPDATE OF unit_code,unit_price_minor,active,variant_parent
  ON catalog_products FOR EACH ROW EXECUTE FUNCTION mus01_sync_legacy_product();

-- Tenant-bound rows; their history remains immutable even if the product is archived.
ALTER TABLE product_selling_units ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_selling_units FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS mus01_units_tenant ON product_selling_units;
CREATE POLICY mus01_units_tenant ON product_selling_units FOR ALL
  USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
ALTER TABLE product_selling_unit_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_selling_unit_versions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS mus01_versions_tenant ON product_selling_unit_versions;
CREATE POLICY mus01_versions_tenant ON product_selling_unit_versions FOR ALL
  USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
ALTER TABLE product_selling_unit_price_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_selling_unit_price_events FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS mus01_prices_tenant ON product_selling_unit_price_events;
CREATE POLICY mus01_prices_tenant ON product_selling_unit_price_events FOR ALL
  USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);

-- Shared app credential can mutate catalog profiles only through authenticated
-- owner routes. DB still enforces tenant RLS. Historical evidence is read-only.
REVOKE ALL ON product_selling_units,product_selling_unit_versions,
  product_selling_unit_price_events FROM PUBLIC,ozzyl_app;
GRANT SELECT,INSERT ON product_selling_units TO ozzyl_app;
GRANT UPDATE(label,base_units_per_unit,parent_unit_id,retail_price_minor,
 wholesale_price_minor,wholesale_min_quantity,barcode_code,active,change_reason)
 ON product_selling_units TO ozzyl_app;
GRANT SELECT ON product_selling_unit_versions,product_selling_unit_price_events TO ozzyl_app;
-- No direct DELETE of profile rows. Archive by active=false, preserve immutable versions.
;
CREATE INDEX IF NOT EXISTS product_selling_units_product
  ON product_selling_units(shop_id,product_id,active,code);

CREATE TABLE IF NOT EXISTS product_selling_unit_versions (
  shop_id UUID NOT NULL,
  product_id UUID NOT NULL,
  unit_id UUID NOT NULL,
  version INTEGER NOT NULL CHECK(version>0),
  previous_snapshot JSONB,
  new_snapshot JSONB NOT NULL,
  reason TEXT NOT NULL,
  actor_user_id UUID,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(shop_id,product_id,unit_id,version),
  FOREIGN KEY(shop_id,product_id,unit_id)
    REFERENCES product_selling_units(shop_id,product_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(actor_user_id) REFERENCES users(id) ON DELETE RESTRICT
);
CREATE TABLE IF NOT EXISTS product_selling_unit_price_events (
  shop_id UUID NOT NULL,
  product_id UUID NOT NULL,
  unit_id UUID NOT NULL,
  unit_version INTEGER NOT NULL,
  old_retail_price_minor BIGINT,
  new_retail_price_minor BIGINT NOT NULL,
  old_wholesale_price_minor BIGINT,
  new_wholesale_price_minor BIGINT,
  old_min_quantity NUMERIC(12,3),
  new_min_quantity NUMERIC(12,3),
  actor_user_id UUID,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(shop_id,product_id,unit_id,unit_version),
  FOREIGN KEY(shop_id,product_id,unit_id,unit_version)
    REFERENCES product_selling_unit_versions(shop_id,product_id,unit_id,version),
  FOREIGN KEY(actor_user_id) REFERENCES users(id) ON DELETE RESTRICT
);

-- Protect the archival evidence even against accidental privileged application UPDATE/DELETE.
CREATE OR REPLACE FUNCTION mus01_reject_immutable_edit() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'MUS01_IMMUTABLE_HISTORY' USING ERRCODE='23514';
END;
$$;
DROP TRIGGER IF EXISTS mus01_versions_immutable ON product_selling_unit_versions;
CREATE TRIGGER mus01_versions_immutable BEFORE UPDATE OR DELETE
  ON product_selling_unit_versions FOR EACH ROW EXECUTE FUNCTION mus01_reject_immutable_edit();
DROP TRIGGER IF EXISTS mus01_prices_immutable ON product_selling_unit_price_events;
CREATE TRIGGER mus01_prices_immutable BEFORE UPDATE OR DELETE
  ON product_selling_unit_price_events FOR EACH ROW EXECUTE FUNCTION mus01_reject_immutable_edit();

CREATE OR REPLACE FUNCTION mus01_validate_unit() RETURNS trigger
  LANGUAGE plpgsql AS $$
DECLARE parent_factor BIGINT;
BEGIN
  IF TG_OP='UPDATE' THEN
    IF NEW.id<>OLD.id OR NEW.shop_id<>OLD.shop_id OR NEW.product_id<>OLD.product_id
       OR NEW.code<>OLD.code OR NEW.is_default<>OLD.is_default
       OR NEW.created_at<>OLD.created_at THEN
      RAISE EXCEPTION 'MUS01_UNIT_IDENTITY_IMMUTABLE' USING ERRCODE='23514';
    END IF;
    IF OLD.is_default AND
      (NEW.base_units_per_unit<>OLD.base_units_per_unit OR
       NEW.parent_unit_id IS DISTINCT FROM OLD.parent_unit_id OR
       NEW.barcode_code IS DISTINCT FROM OLD.barcode_code OR
       NEW.wholesale_price_minor IS DISTINCT FROM OLD.wholesale_price_minor OR
       NEW.wholesale_min_quantity IS DISTINCT FROM OLD.wholesale_min_quantity) THEN
      RAISE EXCEPTION 'MUS01_DEFAULT_UNIT_LOCKED' USING ERRCODE='23514';
    END IF;
    IF OLD.version=2147483647 THEN
      RAISE EXCEPTION 'MUS01_UNIT_VERSION_EXHAUSTED' USING ERRCODE='23514';
    END IF;
    NEW.version:=OLD.version+1;
    NEW.updated_at:=now();
  END IF;
  IF NEW.parent_unit_id IS NOT NULL THEN
    SELECT base_units_per_unit INTO parent_factor FROM product_selling_units
      WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id
      AND id=NEW.parent_unit_id FOR SHARE;
    IF parent_factor IS NULL OR NEW.base_units_per_unit<=parent_factor
       OR NEW.base_units_per_unit%parent_factor<>0 THEN
      RAISE EXCEPTION 'MUS01_INVALID_PARENT_FACTOR' USING ERRCODE='23514';
    END IF;
  END IF;
  IF TG_OP='UPDATE' AND EXISTS(
    SELECT 1 FROM product_selling_units child WHERE child.shop_id=NEW.shop_id
    AND child.product_id=NEW.product_id AND child.parent_unit_id=NEW.id AND
      (NEW.base_units_per_unit>=child.base_units_per_unit OR
       child.base_units_per_unit%NEW.base_units_per_unit<>0 OR
       (child.active AND NOT NEW.active))
  ) THEN
    RAISE EXCEPTION 'MUS01_CHILD_UNIT_INCOMPATIBLE' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS mus01_validate_unit_write ON product_selling_units;
CREATE TRIGGER mus01_validate_unit_write BEFORE INSERT OR UPDATE
  ON product_selling_units FOR EACH ROW EXECUTE FUNCTION mus01_validate_unit();

-- Per-shop code advisory locks make unit vs alias inserts concurrency-safe.
CREATE OR REPLACE FUNCTION mus01_unit_barcode_check() RETURNS trigger
  LANGUAGE plpgsql AS $$
DECLARE canonical TEXT;
BEGIN
  IF NEW.barcode_code IS NULL THEN RETURN NEW; END IF;
  canonical:=CASE WHEN NEW.barcode_code ~ '^[0-9]{8}([0-9]{4}([0-9]{1,2})?)?$'
    THEN lpad(NEW.barcode_code,14,'0') ELSE NEW.barcode_code END;
  PERFORM pg_advisory_xact_lock(hashtextextended(
    NEW.shop_id::text||':'||canonical, 31987));
  IF EXISTS(SELECT 1 FROM catalog_products p
    WHERE p.shop_id=NEW.shop_id AND p.barcode_code=NEW.barcode_code) THEN
    RAISE EXCEPTION 'MUS01_PRODUCT_BARCODE_COLLISION' USING ERRCODE='23505';
  END IF;
  IF EXISTS(SELECT 1 FROM product_barcode_aliases a WHERE a.shop_id=NEW.shop_id AND
    (a.code=NEW.barcode_code OR
     (canonical ~ '^[0-9]{14}$' AND a.gtin14=canonical))) THEN
    RAISE EXCEPTION 'MUS01_ALIAS_BARCODE_COLLISION' USING ERRCODE='23505';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS mus01_unit_barcode_on_write ON product_selling_units;
CREATE TRIGGER mus01_unit_barcode_on_write BEFORE INSERT OR UPDATE OF barcode_code
  ON product_selling_units FOR EACH ROW EXECUTE FUNCTION mus01_unit_barcode_check();

CREATE OR REPLACE FUNCTION mus01_alias_barcode_check() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(
    NEW.shop_id::text||':'||NEW.gtin14,31987));
  IF EXISTS(SELECT 1 FROM product_selling_units u WHERE u.shop_id=NEW.shop_id AND
    (u.barcode_code=NEW.code OR
     (u.barcode_code ~ '^[0-9]{8}([0-9]{4}([0-9]{1,2})?)?$'
       AND lpad(u.barcode_code,14,'0')=NEW.gtin14))) THEN
    RAISE EXCEPTION 'MUS01_ALIAS_UNIT_COLLISION' USING ERRCODE='23505';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS mus01_alias_barcode_on_write ON product_barcode_aliases;
CREATE TRIGGER mus01_alias_barcode_on_write BEFORE INSERT OR UPDATE OF code,gtin14
  ON product_barcode_aliases FOR EACH ROW EXECUTE FUNCTION mus01_alias_barcode_check();

CREATE OR REPLACE FUNCTION mus01_record_unit_version() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE before_row JSONB; actor_id UUID;
BEGIN
  before_row:=CASE WHEN TG_OP='INSERT' THEN NULL ELSE to_jsonb(OLD) END;
  actor_id:=NULLIF(current_setting('app.actor_id',true),'')::uuid;
  INSERT INTO product_selling_unit_versions
    (shop_id,product_id,unit_id,version,previous_snapshot,new_snapshot,reason,actor_user_id)
  VALUES(NEW.shop_id,NEW.product_id,NEW.id,NEW.version,before_row,to_jsonb(NEW),
    NEW.change_reason,actor_id);
  IF TG_OP='INSERT' OR OLD.retail_price_minor IS DISTINCT FROM NEW.retail_price_minor
    OR OLD.wholesale_price_minor IS DISTINCT FROM NEW.wholesale_price_minor
    OR OLD.wholesale_min_quantity IS DISTINCT FROM NEW.wholesale_min_quantity THEN
    INSERT INTO product_selling_unit_price_events
      (shop_id,product_id,unit_id,unit_version,old_retail_price_minor,
       new_retail_price_minor,old_wholesale_price_minor,new_wholesale_price_minor,
       old_min_quantity,new_min_quantity,actor_user_id)
    VALUES(NEW.shop_id,NEW.product_id,NEW.id,NEW.version,
      CASE WHEN TG_OP='INSERT' THEN NULL ELSE OLD.retail_price_minor END,
      NEW.retail_price_minor,
      CASE WHEN TG_OP='INSERT' THEN NULL ELSE OLD.wholesale_price_minor END,
      NEW.wholesale_price_minor,
      CASE WHEN TG_OP='INSERT' THEN NULL ELSE OLD.wholesale_min_quantity END,
      NEW.wholesale_min_quantity,actor_id);
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION mus01_record_unit_version() FROM PUBLIC;
DROP TRIGGER IF EXISTS mus01_record_unit_version_on_write ON product_selling_units;
CREATE TRIGGER mus01_record_unit_version_on_write AFTER INSERT OR UPDATE
  ON product_selling_units FOR EACH ROW EXECUTE FUNCTION mus01_record_unit_version();

-- Populated-data backfill happens before FORCE RLS. Existing prices/stock are untouched.
INSERT INTO product_selling_units
  (shop_id,product_id,code,label,base_units_per_unit,retail_price_minor,
   active,is_default,change_reason)
SELECT p.shop_id,p.id,p.unit_code,p.unit_code,
 CASE p.unit_code WHEN 'KG' THEN 1000 WHEN 'L' THEN 1000 WHEN 'M' THEN 1000
  WHEN 'CM' THEN 10 ELSE 1 END,
 p.unit_price_minor,(p.active AND NOT p.variant_parent),true,'LEGACY_BACKFILL'
FROM catalog_products p
ON CONFLICT (shop_id,product_id,code) DO NOTHING;

CREATE OR REPLACE FUNCTION mus01_sync_legacy_product() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE base_factor BIGINT;
BEGIN
  IF TG_OP='UPDATE' AND NEW.unit_code<>OLD.unit_code THEN
    RAISE EXCEPTION 'MUS01_LEGACY_UNIT_CODE_LOCKED' USING ERRCODE='23514';
  END IF;
  base_factor:=CASE NEW.unit_code WHEN 'KG' THEN 1000 WHEN 'L' THEN 1000
    WHEN 'M' THEN 1000 WHEN 'CM' THEN 10 ELSE 1 END;
  INSERT INTO product_selling_units
    (shop_id,product_id,code,label,base_units_per_unit,retail_price_minor,
     active,is_default,change_reason)
  VALUES(NEW.shop_id,NEW.id,NEW.unit_code,NEW.unit_code,base_factor,
     NEW.unit_price_minor,(NEW.active AND NOT NEW.variant_parent),true,'LEGACY_PRODUCT_CREATED')
  ON CONFLICT (shop_id,product_id,code) DO NOTHING;
  IF TG_OP='UPDATE' THEN
    UPDATE product_selling_units SET retail_price_minor=NEW.unit_price_minor,
      active=(NEW.active AND NOT NEW.variant_parent),change_reason='LEGACY_PRODUCT_PRICE_SYNC'
      WHERE shop_id=NEW.shop_id AND product_id=NEW.id AND is_default AND
        (retail_price_minor IS DISTINCT FROM NEW.unit_price_minor OR
         active IS DISTINCT FROM (NEW.active AND NOT NEW.variant_parent));
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION mus01_sync_legacy_product() FROM PUBLIC;
DROP TRIGGER IF EXISTS mus01_product_legacy_sync ON catalog_products;
CREATE TRIGGER mus01_product_legacy_sync
  AFTER INSERT OR UPDATE OF unit_code,unit_price_minor,active,variant_parent
  ON catalog_products FOR EACH ROW EXECUTE FUNCTION mus01_sync_legacy_product();

-- Tenant-bound rows; their history remains immutable even if the product is archived.
ALTER TABLE product_selling_units ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_selling_units FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS mus01_units_tenant ON product_selling_units;
CREATE POLICY mus01_units_tenant ON product_selling_units FOR ALL
  USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
ALTER TABLE product_selling_unit_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_selling_unit_versions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS mus01_versions_tenant ON product_selling_unit_versions;
CREATE POLICY mus01_versions_tenant ON product_selling_unit_versions FOR ALL
  USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
ALTER TABLE product_selling_unit_price_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_selling_unit_price_events FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS mus01_prices_tenant ON product_selling_unit_price_events;
CREATE POLICY mus01_prices_tenant ON product_selling_unit_price_events FOR ALL
  USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);

-- Shared app credential can mutate catalog profiles only through authenticated
-- owner routes. DB still enforces tenant RLS. Historical evidence is read-only.
REVOKE ALL ON product_selling_units,product_selling_unit_versions,
  product_selling_unit_price_events FROM PUBLIC,ozzyl_app;
GRANT SELECT,INSERT ON product_selling_units TO ozzyl_app;
GRANT UPDATE(label,base_units_per_unit,parent_unit_id,retail_price_minor,
 wholesale_price_minor,wholesale_min_quantity,barcode_code,active,change_reason)
 ON product_selling_units TO ozzyl_app;
GRANT SELECT ON product_selling_unit_versions,product_selling_unit_price_events TO ozzyl_app;
-- No direct DELETE of profile rows. Archive by active=false, preserve immutable versions.
