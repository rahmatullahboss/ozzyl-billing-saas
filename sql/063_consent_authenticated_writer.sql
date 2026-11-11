-- 063: independent, authenticated Consent Writer role. No LOGIN or secret here.
-- All immutable 054/059/060 checksums stay untouched. No outbound marketing.
DO $role$
DECLARE r record;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ozzyl_consent_writer') THEN
    CREATE ROLE ozzyl_consent_writer NOLOGIN NOINHERIT NOSUPERUSER
      NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  END IF;
  SELECT rolcanlogin,rolsuper,rolcreatedb,rolcreaterole,rolreplication,
    rolbypassrls INTO r FROM pg_roles WHERE rolname='ozzyl_consent_writer';
  IF r.rolcanlogin OR r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR
     r.rolreplication OR r.rolbypassrls OR
     pg_has_role('ozzyl_app','ozzyl_consent_writer','MEMBER') OR
     pg_has_role('ozzyl_auth_session_writer','ozzyl_consent_writer','MEMBER') OR
     pg_has_role('ozzyl_auth_control_writer','ozzyl_consent_writer','MEMBER')
  THEN RAISE EXCEPTION '063_CONSENT_ROLE_UNSAFE' USING ERRCODE='42501'; END IF;
END $role$;
GRANT USAGE ON SCHEMA public TO ozzyl_consent_writer;
GRANT SELECT ON public.users,public.memberships,public.sessions,
  public.customers,public.marketing_consent_events TO ozzyl_consent_writer;
-- Row-lock rights (FOR SHARE/FOR UPDATE) are intentionally narrow. Neither
-- UPDATE privilege is used to mutate identity, session or customer records.
GRANT UPDATE(expires_at) ON public.sessions TO ozzyl_consent_writer;
GRANT UPDATE(active) ON public.customers TO ozzyl_consent_writer;
GRANT INSERT ON public.marketing_consent_events TO ozzyl_consent_writer;
GRANT EXECUTE ON FUNCTION
  public.marketing_consent_lock_authority(uuid,uuid,uuid)
  TO ozzyl_consent_writer;

DO $privileges$
BEGIN
  IF has_table_privilege('ozzyl_app','public.marketing_consent_events','INSERT')
    OR has_any_column_privilege('ozzyl_app','public.marketing_consent_events','INSERT')
    OR has_function_privilege('ozzyl_app',
      'public.marketing_consent_lock_authority(uuid,uuid,uuid)','EXECUTE')
    OR pg_has_role('ozzyl_app','ozzyl_consent_writer','MEMBER')
    OR NOT has_table_privilege('ozzyl_consent_writer',
      'public.marketing_consent_events','INSERT')
    OR NOT has_function_privilege('ozzyl_consent_writer',
      'public.marketing_consent_lock_authority(uuid,uuid,uuid)','EXECUTE')
  THEN RAISE EXCEPTION '063_CONSENT_PRIVILEGE_BOUNDARY_FAILED'
    USING ERRCODE='42501';
  END IF;
END $privileges$;
