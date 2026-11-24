-- AGENT6 REVIEW CANDIDATE ONLY — NOT ADMITTED, NOT NUMBERED, NO LIVE SQL.
-- Append strictly AFTER five current Agent4 Pharmacy candidates (and A00 ACL).
-- Retain canonical stock event / invoice / batch / location / money writers.
-- Remove the bill-poster role's discretionary direct INSERT into batch attribution.
-- A NOLOGIN child role inherits the needed existing bill-poster read/lock powers,
-- but the bill-poster itself cannot become that child role or obtain INSERT.
DO $d$
BEGIN
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ozzyl_g16_pharmacy_claim_writer') THEN
    RAISE EXCEPTION 'PHARMACY_G16_CLAIM_WRITER_ROLE_COLLISION' USING ERRCODE='42710';
  END IF;
  CREATE ROLE ozzyl_g16_pharmacy_claim_writer
    NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB NOREPLICATION INHERIT;
END $d$;

GRANT ozzyl_g16_bill_poster TO ozzyl_g16_pharmacy_claim_writer
  WITH INHERIT TRUE, SET FALSE, ADMIN FALSE;

GRANT INSERT ON public.pharmacy_g16_reservation_evidence
  TO ozzyl_g16_pharmacy_claim_writer;
REVOKE INSERT ON public.pharmacy_g16_reservation_evidence
  FROM ozzyl_g16_bill_poster;
ALTER FUNCTION public.pharmacy_g16_attribute_original_claim()
  OWNER TO ozzyl_g16_pharmacy_claim_writer;
REVOKE ALL ON FUNCTION public.pharmacy_g16_attribute_original_claim()
  FROM PUBLIC,ozzyl_app,ozzyl_g16_executor,ozzyl_g16_bill_poster;
