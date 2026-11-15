-- 091: tenant-bound EAN13 scale/PLU identity and immutable weigh-sale evidence.
-- No parallel stock writer and no client-provided pricing authority.
CREATE TABLE IF NOT EXISTS shop_scale_barcode_formats(
  shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE RESTRICT,
  prefix TEXT NOT NULL CHECK(prefix ~ '^[0-9]{2,4}$'),
  plu_digits INTEGER NOT NULL CHECK(plu_digits BETWEEN 3 AND 7),
  value_digits INTEGER NOT NULL CHECK(value_digits BETWEEN 3 AND 7),
  value_kind TEXT NOT NULL CHECK(value_kind IN ('WEIGHT','PRICE')),
  value_decimals INTEGER NOT NULL CHECK(value_decimals BETWEEN 0 AND 3),
  unit_code TEXT,
  max_base_units BIGINT NOT NULL DEFAULT 1000000000
    CHECK(max_base_units BETWEEN 1 AND 1000000000),
  active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(shop_id,prefix),
  CHECK(length(prefix)+plu_digits+value_digits=12),
  CHECK((value_kind='WEIGHT' AND unit_code IN ('KG','G','L','ML','M','CM'))
     OR (value_kind='PRICE' AND unit_code IS NULL))
);

CREATE TABLE IF NOT EXISTS shop_scale_plu_bindings(
  shop_id UUID NOT NULL,
  format_prefix TEXT NOT NULL,
  plu TEXT NOT NULL CHECK(plu ~ '^[0-9]{3,7}$'),
  product_id UUID NOT NULL,
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(shop_id,format_prefix,plu),
  UNIQUE(shop_id,format_prefix,product_id),
  FOREIGN KEY(shop_id,format_prefix)
    REFERENCES shop_scale_barcode_formats(shop_id,prefix) ON DELETE RESTRICT,
  FOREIGN KEY(shop_id,product_id)
    REFERENCES catalog_products(shop_id,id) ON DELETE RESTRICT
);

ALTER TABLE invoice_lines
  ADD COLUMN IF NOT EXISTS scale_barcode_hash TEXT,
  ADD COLUMN IF NOT EXISTS scale_format_prefix TEXT,
  ADD COLUMN IF NOT EXISTS scale_plu TEXT,
  ADD COLUMN IF NOT EXISTS scale_base_units BIGINT;

DO $mus091$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_constraint
    WHERE conrelid='invoice_lines'::regclass AND conname='mus091_weight_evidence') THEN
    ALTER TABLE invoice_lines ADD CONSTRAINT mus091_weight_evidence CHECK(
      (scale_barcode_hash IS NULL AND scale_format_prefix IS NULL
       AND scale_plu IS NULL AND scale_base_units IS NULL)
      OR
      (scale_barcode_hash ~ '^[a-f0-9]{64}$'
       AND scale_format_prefix ~ '^[0-9]{2,4}$'
       AND scale_plu ~ '^[0-9]{3,7}$'
       AND scale_base_units BETWEEN 1 AND 1000000000
       AND product_id IS NOT NULL AND selling_unit_id IS NULL AND bundle_group_id IS NULL
       AND unit_code IN ('KG','G','L','ML','M','CM')
       AND scale_base_units = quantity *
         CASE unit_code WHEN 'KG' THEN 1000 WHEN 'L' THEN 1000 WHEN 'M' THEN 1000
           WHEN 'CM' THEN 10 ELSE 1 END)
    );
  END IF;
END
$mus091$;

CREATE OR REPLACE FUNCTION mus091_immutable_scale_invoice() RETURNS trigger
LANGUAGE plpgsql AS $mus091_immut$
BEGIN
  RAISE EXCEPTION 'MUS091_SCALE_RECEIPT_IMMUTABLE' USING ERRCODE='23514';
END
$mus091_immut$;
DROP TRIGGER IF EXISTS mus091_scale_invoice_immutability ON invoice_lines;
CREATE TRIGGER mus091_scale_invoice_immutability BEFORE UPDATE OF
  scale_barcode_hash,scale_format_prefix,scale_plu,scale_base_units ON invoice_lines
  FOR EACH ROW EXECUTE FUNCTION mus091_immutable_scale_invoice();

CREATE OR REPLACE FUNCTION mus091_identity_guard() RETURNS trigger
LANGUAGE plpgsql AS $mus091_identity$
BEGIN
  IF TG_OP='DELETE' THEN
    RAISE EXCEPTION 'MUS091_CONFIG_DELETE_FORBIDDEN' USING ERRCODE='23514';
  END IF;
  IF TG_TABLE_NAME='shop_scale_barcode_formats' THEN
    IF ROW(NEW.shop_id,NEW.prefix,NEW.plu_digits,NEW.value_digits,
         NEW.value_kind,NEW.value_decimals,NEW.unit_code,
         NEW.max_base_units,NEW.created_by,NEW.created_at)
      IS DISTINCT FROM
       ROW(OLD.shop_id,OLD.prefix,OLD.plu_digits,OLD.value_digits,
         OLD.value_kind,OLD.value_decimals,OLD.unit_code,
         OLD.max_base_units,OLD.created_by,OLD.created_at)
       OR (NOT OLD.active AND NEW.active) THEN
      RAISE EXCEPTION 'MUS091_FORMAT_IDENTITY_LOCKED' USING ERRCODE='23514';
    END IF;
  ELSE
    RAISE EXCEPTION 'MUS091_PLU_IDENTITY_LOCKED' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END
$mus091_identity$;
DROP TRIGGER IF EXISTS mus091_format_identity_guard ON shop_scale_barcode_formats;
CREATE TRIGGER mus091_format_identity_guard BEFORE UPDATE OR DELETE ON shop_scale_barcode_formats
  FOR EACH ROW EXECUTE FUNCTION mus091_identity_guard();
DROP TRIGGER IF EXISTS mus091_plu_identity_guard ON shop_scale_plu_bindings;
CREATE TRIGGER mus091_plu_identity_guard BEFORE UPDATE OR DELETE ON shop_scale_plu_bindings
  FOR EACH ROW EXECUTE FUNCTION mus091_identity_guard();

ALTER TABLE shop_scale_barcode_formats ENABLE ROW LEVEL SECURITY;
ALTER TABLE shop_scale_barcode_formats FORCE ROW LEVEL SECURITY;
CREATE POLICY mus091_shop_format ON shop_scale_barcode_formats FOR ALL
 USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
ALTER TABLE shop_scale_plu_bindings ENABLE ROW LEVEL SECURITY;
ALTER TABLE shop_scale_plu_bindings FORCE ROW LEVEL SECURITY;
CREATE POLICY mus091_shop_plu ON shop_scale_plu_bindings FOR ALL
 USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);

REVOKE ALL ON shop_scale_barcode_formats,shop_scale_plu_bindings FROM PUBLIC,ozzyl_app;
GRANT SELECT,INSERT ON shop_scale_barcode_formats,shop_scale_plu_bindings TO ozzyl_app;
GRANT UPDATE(active) ON shop_scale_barcode_formats TO ozzyl_app;
GRANT SELECT(scale_barcode_hash,scale_format_prefix,scale_plu,scale_base_units)
  ON invoice_lines TO ozzyl_app;
