-- OPS04: append-only revisions to private shop reference price and primary evidence.
-- The original identity and original evidence are immutable. No global or stock writer.
CREATE UNIQUE INDEX shop_medicine_evidence_shop_id_pair ON public.shop_medicine_primary_evidence(shop_id,id);
CREATE TABLE public.shop_medicine_evidence_revisions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 shop_id uuid NOT NULL,
 evidence_id uuid NOT NULL,
 revision_no integer NOT NULL CHECK(revision_no BETWEEN 1 AND 2147483647),
 actor_user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
 registration_no text CHECK(registration_no IS NULL OR length(btrim(registration_no)) BETWEEN 1 AND 160),
 mrp_minor bigint CHECK(mrp_minor IS NULL OR mrp_minor BETWEEN 1 AND 10000000000),
 price_basis text CHECK(price_basis IN ('PACK','UNIT')),
 evidence_kind text NOT NULL CHECK(evidence_kind IN ('PACKAGE_LABEL','MANUFACTURER','AUTHORIZED_SUPPLIER')),
 evidence_reference text NOT NULL CHECK(length(btrim(evidence_reference)) BETWEEN 4 AND 200),
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 4 AND 200),
 request_sha256 text NOT NULL CHECK(request_sha256 ~ '^[a-f0-9]{64}$'),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(shop_id,evidence_id) REFERENCES public.shop_medicine_primary_evidence(shop_id,id) ON DELETE RESTRICT,
 UNIQUE(shop_id,evidence_id,revision_no),
 CHECK((mrp_minor IS NULL AND price_basis IS NULL) OR (mrp_minor IS NOT NULL AND price_basis IS NOT NULL))
);
ALTER TABLE public.shop_medicine_evidence_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shop_medicine_evidence_revisions FORCE ROW LEVEL SECURITY;
CREATE POLICY shop_medicine_revision_isolation ON public.shop_medicine_evidence_revisions TO ozzyl_app
 USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON public.shop_medicine_evidence_revisions FROM PUBLIC,ozzyl_app;
GRANT SELECT,INSERT ON public.shop_medicine_evidence_revisions TO ozzyl_app;
CREATE TRIGGER shop_medicine_revision_immutable BEFORE UPDATE OR DELETE OR TRUNCATE
 ON public.shop_medicine_evidence_revisions FOR EACH STATEMENT EXECUTE FUNCTION public.shop_medicine_primary_immutable();
