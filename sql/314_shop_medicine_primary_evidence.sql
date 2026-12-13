-- OPS04: one-at-a-time shop-owned primary medicine evidence. Not the global reference catalog,
-- not regulatory verification, and never a pharmacy product, stock or dispensing authorization.
CREATE TABLE public.shop_medicine_primary_evidence (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 shop_id uuid NOT NULL REFERENCES public.shops(id) ON DELETE RESTRICT,
 actor_user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
 brand_name text NOT NULL CHECK(length(btrim(brand_name)) BETWEEN 1 AND 160),
 generic_name text NOT NULL CHECK(length(btrim(generic_name)) BETWEEN 1 AND 160),
 strength text NOT NULL CHECK(length(btrim(strength)) BETWEEN 1 AND 120),
 dosage_form text NOT NULL CHECK(length(btrim(dosage_form)) BETWEEN 1 AND 120),
 manufacturer text NOT NULL CHECK(length(btrim(manufacturer)) BETWEEN 1 AND 160),
 pack_size text NOT NULL CHECK(length(btrim(pack_size)) BETWEEN 1 AND 160),
 registration_no text CHECK(registration_no IS NULL OR length(btrim(registration_no)) BETWEEN 1 AND 160),
 mrp_minor bigint CHECK(mrp_minor IS NULL OR mrp_minor BETWEEN 1 AND 10000000000),
 price_basis text CHECK(price_basis IN ('PACK','UNIT')),
 evidence_kind text NOT NULL CHECK(evidence_kind IN ('PACKAGE_LABEL','MANUFACTURER','AUTHORIZED_SUPPLIER')),
 evidence_reference text NOT NULL CHECK(length(btrim(evidence_reference)) BETWEEN 4 AND 200),
 request_sha256 text NOT NULL CHECK(request_sha256 ~ '^[a-f0-9]{64}$'),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK((mrp_minor IS NULL AND price_basis IS NULL) OR (mrp_minor IS NOT NULL AND price_basis IS NOT NULL))
);
CREATE UNIQUE INDEX shop_medicine_primary_identity ON public.shop_medicine_primary_evidence(
 shop_id,lower(btrim(brand_name)),lower(btrim(generic_name)),lower(btrim(strength)),
 lower(btrim(dosage_form)),lower(btrim(manufacturer)),lower(btrim(pack_size))
);
CREATE INDEX shop_medicine_primary_brand_search ON public.shop_medicine_primary_evidence(shop_id,lower(brand_name) text_pattern_ops,id);
CREATE INDEX shop_medicine_primary_generic_search ON public.shop_medicine_primary_evidence(shop_id,lower(generic_name) text_pattern_ops,id);
ALTER TABLE public.shop_medicine_primary_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shop_medicine_primary_evidence FORCE ROW LEVEL SECURITY;
CREATE POLICY shop_medicine_primary_isolation ON public.shop_medicine_primary_evidence TO ozzyl_app
 USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON public.shop_medicine_primary_evidence FROM PUBLIC,ozzyl_app;
GRANT SELECT,INSERT ON public.shop_medicine_primary_evidence TO ozzyl_app;
CREATE FUNCTION public.shop_medicine_primary_immutable() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog AS $fn$
BEGIN RAISE EXCEPTION 'SHOP_MEDICINE_PRIMARY_EVIDENCE_IMMUTABLE' USING ERRCODE='23514'; END $fn$;
REVOKE ALL ON FUNCTION public.shop_medicine_primary_immutable() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER shop_medicine_primary_immutable BEFORE UPDATE OR DELETE OR TRUNCATE
 ON public.shop_medicine_primary_evidence FOR EACH STATEMENT EXECUTE FUNCTION public.shop_medicine_primary_immutable();
