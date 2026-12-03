-- A00 QA_ONLY / NOT_ADMITTED security successor. Never edit pinned 110 candidates.
-- Close independently reproduced same-tenant, valid-FK batch-claim forgery:
-- the original bill poster is not an authority to INSERT arbitrary evidence.
-- A private NOLOGIN role (never granted to any login or bill-poster) owns ONLY
-- the existing original event trigger's SECURITY DEFINER function.
DO $roles$
BEGIN
 IF to_regprocedure('public.pharmacy_g16_attribute_original_claim()') IS NULL
    OR to_regclass('public.pharmacy_g16_reservation_evidence') IS NULL
 THEN RAISE EXCEPTION 'A00_PHARMACY_ORIGINAL_CLAIM_SOURCE_REQUIRED'; END IF;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ozzyl_g16_pharmacy_claim_attr_writer')
 THEN RAISE EXCEPTION 'A00_PHARMACY_PRIVATE_ROLE_ALREADY_EXISTS'; END IF;
 CREATE ROLE ozzyl_g16_pharmacy_claim_attr_writer
   NOLOGIN INHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
END $roles$;
GRANT USAGE ON SCHEMA public TO ozzyl_g16_pharmacy_claim_attr_writer;
-- The private trigger owner inherits the original bill-poster's existing,
-- necessary source reads. Do NOT grant the private role back to bill-poster.
GRANT ozzyl_g16_bill_poster TO ozzyl_g16_pharmacy_claim_attr_writer
  WITH INHERIT TRUE, SET FALSE, ADMIN FALSE;
REVOKE INSERT ON public.pharmacy_g16_reservation_evidence FROM ozzyl_g16_bill_poster;
GRANT INSERT ON public.pharmacy_g16_reservation_evidence TO ozzyl_g16_pharmacy_claim_attr_writer;
ALTER FUNCTION public.pharmacy_g16_attribute_original_claim()
  OWNER TO ozzyl_g16_pharmacy_claim_attr_writer;
-- Never permit direct triggering as an API/function. The original stock
-- event INSERT trigger is the sole entry point.
REVOKE ALL ON FUNCTION public.pharmacy_g16_attribute_original_claim()
  FROM PUBLIC,ozzyl_app,ozzyl_g16_executor,ozzyl_g16_bill_poster;
DO $proof$
BEGIN
 IF pg_has_role('ozzyl_app','ozzyl_g16_pharmacy_claim_attr_writer','MEMBER')
    OR pg_has_role('ozzyl_g16_bill_poster','ozzyl_g16_pharmacy_claim_attr_writer','MEMBER')
    OR EXISTS(SELECT 1 FROM pg_auth_members
      WHERE roleid='ozzyl_g16_pharmacy_claim_attr_writer'::regrole)
    OR NOT EXISTS(SELECT 1 FROM pg_auth_members
      WHERE roleid='ozzyl_g16_bill_poster'::regrole
        AND member='ozzyl_g16_pharmacy_claim_attr_writer'::regrole
        AND inherit_option AND NOT set_option AND NOT admin_option)
    OR NOT EXISTS(SELECT 1 FROM pg_trigger
      WHERE tgrelid='public.location_stock_events'::regclass
        AND tgfoid='public.pharmacy_g16_attribute_original_claim()'::regprocedure
        AND tgname='zz_pharmacy_g16_claim_delta' AND tgenabled IN('O','A'))
    OR NOT EXISTS(SELECT 1 FROM pg_proc
      WHERE oid='public.pharmacy_g16_attribute_original_claim()'::regprocedure
        AND prosecdef)
    OR has_table_privilege('ozzyl_g16_bill_poster',
       'public.pharmacy_g16_reservation_evidence','INSERT')
    OR NOT has_table_privilege('ozzyl_g16_pharmacy_claim_attr_writer',
       'public.pharmacy_g16_reservation_evidence','INSERT')
    OR (SELECT rolcanlogin OR rolbypassrls OR rolsuper
       FROM pg_roles WHERE rolname='ozzyl_g16_pharmacy_claim_attr_writer')
    OR (SELECT p.proowner<>'ozzyl_g16_pharmacy_claim_attr_writer'::regrole
       FROM pg_proc p WHERE p.oid='public.pharmacy_g16_attribute_original_claim()'::regprocedure)
 THEN RAISE EXCEPTION 'A00_PHARMACY_PRIVATE_CLAIM_WRITER_AUTHORITY_UNSAFE'; END IF;
END $proof$;
