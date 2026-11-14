-- Agent 12 candidate only: pending explicit A00 migration number/approval.
-- Source baseline: c1325657a2c19eda6fd2d2e9543dfd5a701862fb (canonical through 069).
-- G12's provisional 070 namespace is RESERVED. Do not renumber/replay 061-069.
-- Run only after the trusted Auth Control logout + reset + staff revocation
-- runtime and isolated Control LOGIN are installed and verified.
-- No authentication LOGIN, password, new group, public signup or release toggle.
-- PRECONDITIONS: retained historical sessions; no role expansion to ozzyl_app.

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
