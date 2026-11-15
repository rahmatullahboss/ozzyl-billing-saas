-- A00-reserved forward-only AUTH 086 candidate; NOT REGISTERED in MIGRATION_FILES.
-- This SQL is NOT authorized for live apply until independent Auth Session/Control
-- runtime LOGIN credentials, exact live ACL and current DB+private-media recovery
-- evidence are certified. Never weaken or bypass a non-CI operator approval.
-- Canonical 001–085 SQL identities remain immutable; keep G12 070/G10 079 separate.
-- Refer to docs/A00-AUTH-086-CANDIDATE-RELEASE-GATE-20261115-BN.md.

DO $p0_preflight$
DECLARE r record;
BEGIN
  SELECT rolcanlogin,rolsuper,rolbypassrls,rolcreaterole,rolcreatedb,rolreplication
  INTO r FROM pg_roles WHERE rolname='ozzyl_auth_control_writer';
  IF NOT FOUND OR r.rolcanlogin OR r.rolsuper OR r.rolbypassrls
      OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication
      OR pg_has_role('ozzyl_app','ozzyl_auth_control_writer','MEMBER')
      OR pg_has_role('ozzyl_app','ozzyl_auth_session_writer','MEMBER')
      OR pg_has_role('ozzyl_app','ozzyl_consent_writer','MEMBER')
      OR NOT has_table_privilege('ozzyl_auth_control_writer','public.sessions','DELETE')
      OR NOT has_table_privilege('ozzyl_app','public.sessions','SELECT')
  THEN
    RAISE EXCEPTION 'AUTH_P0_UNSAFE_PRECONDITION' USING ERRCODE='42501';
  END IF;
END $p0_preflight$;

REVOKE DELETE ON TABLE public.sessions FROM PUBLIC, ozzyl_app;

DO $p0_acl$
BEGIN
  IF has_table_privilege('ozzyl_app','public.sessions','DELETE')
     OR has_table_privilege('ozzyl_app','public.sessions','INSERT')
     OR has_any_column_privilege('ozzyl_app','public.sessions','INSERT')
     OR has_table_privilege('ozzyl_app','public.sessions','UPDATE')
     OR has_any_column_privilege('ozzyl_app','public.sessions','UPDATE')
     OR has_table_privilege('ozzyl_app','public.sessions','TRUNCATE')
     OR NOT has_table_privilege('ozzyl_app','public.sessions','SELECT')
     OR NOT has_table_privilege('ozzyl_auth_control_writer','public.sessions','DELETE')
     OR NOT has_any_column_privilege('ozzyl_auth_session_writer','public.sessions','INSERT')
     OR pg_has_role('ozzyl_app','ozzyl_auth_control_writer','MEMBER')
     OR pg_has_role('ozzyl_app','ozzyl_auth_session_writer','MEMBER')
     OR pg_has_role('ozzyl_app','ozzyl_consent_writer','MEMBER')
  THEN
    RAISE EXCEPTION 'AUTH_P0_EFFECTIVE_ACL_FAILED' USING ERRCODE='42501';
  END IF;
END $p0_acl$;
