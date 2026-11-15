-- 086: forward-only privileged Auth Control session DELETE containment.
-- All existing 001–085 historical migration filenames and checksums unchanged.
-- 070 and 079 remain reserved; never reuse or renumber them.
-- Prerequisite: production Auth Session and Auth Control independent DB URLs
-- plus real effective LOGIN separation have been verified before application.
-- No authentication LOGIN, password, role membership, global token or session
-- data mutation. Existing sessions are retained. No new feature activation.
-- This migration must run atomically; any failed role/ACL guard rolls it back.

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
