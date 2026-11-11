-- 060 (CANDIDATE / SECURITY HOLD): contain 054/059 consent actor forgery.
-- Original 054/059 checksums remain immutable. This migration deliberately
-- disables ALL generic POS SQL consent writes, including owner OPT_IN and
-- REVOKE, pending a separate server-only authenticated writer design.
--
-- An existing ozzyl_app session can SET LOCAL app.shop_id and claim an
-- unrelated active Owner UUID; 054/059 membership locks are not identity proof.
-- No direct write should be enabled while this privilege remains.
REVOKE INSERT ON TABLE public.marketing_consent_events FROM PUBLIC,ozzyl_app;
-- PostgreSQL column-level INSERT rights survive a table-level REVOKE.
-- Revoke the entire explicit 054 event column set as defense in depth.
REVOKE INSERT (
  id,shop_id,customer_id,channel,purpose,revision,command_id,
  request_fingerprint,decision,actor_kind,actor_id,verification_ref,
  source,notice_version,notice_text,recorded_at
) ON TABLE public.marketing_consent_events FROM PUBLIC,ozzyl_app;
-- The 059 SECURITY DEFINER lock helper accepts a caller-settable tenant
-- context and supplied UUID. Until a trusted command boundary exists it
-- must not be executable by the generic POS credential either.
REVOKE EXECUTE ON FUNCTION
  public.marketing_consent_lock_authority(uuid,uuid,uuid) FROM PUBLIC,ozzyl_app;

DO $consent060$
BEGIN
  IF has_table_privilege('ozzyl_app',
       'public.marketing_consent_events','INSERT')
    OR has_any_column_privilege('ozzyl_app',
       'public.marketing_consent_events','INSERT')
    OR has_function_privilege('ozzyl_app',
       'public.marketing_consent_lock_authority(uuid,uuid,uuid)','EXECUTE')
  THEN
    RAISE EXCEPTION '060_CONSENT_GENERIC_WRITER_STILL_EXPOSED'
      USING ERRCODE='42501';
  END IF;
END $consent060$;
-- Keep tenant-scoped SELECT for read-only history, keep FORCE RLS and the
-- existing append-only trigger. No privilege is granted to a new writer.
-- No public marketing sender is enabled by this migration.
