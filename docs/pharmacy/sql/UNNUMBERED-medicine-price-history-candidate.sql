-- ARCHITECTURE CANDIDATE ONLY. Disposable PostgreSQL QA only.
-- Requires existing medicine_reference_catalog candidate; A00 must allocate
-- canonical forward migration(s) and coordinate platform writer admission.
BEGIN;
CREATE TABLE public.medicine_reference_price_publications (
 id uuid PRIMARY KEY,
 input_sha256 text NOT NULL CHECK(input_sha256 ~ '^[0-9a-f]{64}$'),
 preview_sha256 text NOT NULL CHECK(preview_sha256 ~ '^[0-9a-f]{64}$'),
 evidence_reference text NOT NULL CHECK(length(btrim(evidence_reference)) BETWEEN 8 AND 240),
 operator_reference text NOT NULL CHECK(length(btrim(operator_reference)) BETWEEN 3 AND 160),
 proposed_count integer NOT NULL CHECK(proposed_count BETWEEN 1 AND 100000),
 changed_count integer NOT NULL CHECK(changed_count BETWEEN 1 AND proposed_count),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(input_sha256,preview_sha256)
);
CREATE TABLE public.medicine_reference_price_revisions (
 publication_id uuid NOT NULL REFERENCES public.medicine_reference_price_publications(id) ON DELETE RESTRICT,
 reference_id uuid NOT NULL REFERENCES public.medicine_reference_catalog(id) ON DELETE RESTRICT,
 previous_mrp_minor bigint CHECK(previous_mrp_minor BETWEEN 0 AND 10000000000),
 new_mrp_minor bigint NOT NULL CHECK(new_mrp_minor BETWEEN 1 AND 10000000000),
 reference_digest text NOT NULL CHECK(reference_digest ~ '^[0-9a-f]{64}$'),
 PRIMARY KEY(publication_id,reference_id),
 CHECK(previous_mrp_minor IS DISTINCT FROM new_mrp_minor)
);
CREATE INDEX medicine_reference_price_revision_lookup
 ON public.medicine_reference_price_revisions(reference_id,publication_id);
CREATE FUNCTION public.medicine_reference_price_history_immutable() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog AS $$
 BEGIN RAISE EXCEPTION 'MEDICINE_PRICE_HISTORY_IMMUTABLE' USING ERRCODE='23514'; END;
 $$;
CREATE TRIGGER medicine_reference_price_publication_immutable BEFORE UPDATE OR DELETE OR TRUNCATE
 ON public.medicine_reference_price_publications FOR EACH STATEMENT
 EXECUTE FUNCTION public.medicine_reference_price_history_immutable();
CREATE TRIGGER medicine_reference_price_revision_immutable BEFORE UPDATE OR DELETE OR TRUNCATE
 ON public.medicine_reference_price_revisions FOR EACH STATEMENT
 EXECUTE FUNCTION public.medicine_reference_price_history_immutable();
REVOKE ALL ON public.medicine_reference_price_publications,public.medicine_reference_price_revisions FROM PUBLIC,ozzyl_app;
REVOKE ALL ON FUNCTION public.medicine_reference_price_history_immutable() FROM PUBLIC,ozzyl_app;
COMMIT;
