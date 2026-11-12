-- ARCHITECTURE CANDIDATE ONLY. NOT an executable canonical migration.
-- Never run on production or add to manifest until A00 reserves a forward-only
-- namespace AFTER the pending G11 coupon 065. For disposable PostgreSQL QA only.
-- Scope: global NON-PHI HMS medicine identity, read-only to ordinary POS app.
BEGIN;
CREATE TABLE medicine_reference_catalog (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source TEXT NOT NULL CHECK (source IN ('HMS','DGDA','MEDEX')),
  source_key TEXT NOT NULL CHECK (length(btrim(source_key)) BETWEEN 1 AND 160),
  brand_name TEXT NOT NULL CHECK (length(btrim(brand_name)) BETWEEN 1 AND 160),
  generic_name TEXT NOT NULL CHECK (length(btrim(generic_name)) BETWEEN 1 AND 160),
  strength TEXT NOT NULL CHECK (length(btrim(strength)) BETWEEN 1 AND 120),
  dosage_form TEXT NOT NULL CHECK (length(btrim(dosage_form)) BETWEEN 1 AND 120),
  manufacturer TEXT NOT NULL CHECK (length(btrim(manufacturer)) BETWEEN 1 AND 160),
  pack_size TEXT CHECK (pack_size IS NULL OR length(btrim(pack_size)) BETWEEN 1 AND 160),
  registration_no TEXT CHECK (registration_no IS NULL OR length(btrim(registration_no)) BETWEEN 1 AND 160),
  mrp_minor BIGINT CHECK (mrp_minor IS NULL OR mrp_minor BETWEEN 0 AND 10000000000),
  source_verified BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(source,source_key)
);
CREATE INDEX medicine_reference_brand_prefix
  ON medicine_reference_catalog(lower(brand_name) text_pattern_ops,id);
CREATE INDEX medicine_reference_generic_prefix
  ON medicine_reference_catalog(lower(generic_name) text_pattern_ops,id);
REVOKE ALL ON medicine_reference_catalog FROM PUBLIC;
-- Non-PHI global reference data: users may only SELECT with the authenticated
-- shop-scoped HTTP endpoint. No generic INSERT, UPDATE, DELETE, TRUNCATE.
ALTER TABLE medicine_reference_catalog ENABLE ROW LEVEL SECURITY;
CREATE POLICY medicine_reference_read ON medicine_reference_catalog
  FOR SELECT USING (true);
GRANT SELECT ON medicine_reference_catalog TO ozzyl_app;
COMMIT;
