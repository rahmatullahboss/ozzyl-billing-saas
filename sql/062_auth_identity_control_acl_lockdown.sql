-- Candidate 062: move all identity and platform-control mutations away from
-- the ordinary POS SQL login. Requires jointly deployed trusted runtime.
-- Do not modify previously applied migration checksums or real credentials.
DO $r$
DECLARE a record;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='ozzyl_auth_control_writer') THEN
    CREATE ROLE ozzyl_auth_control_writer NOLOGIN NOINHERIT NOSUPERUSER
      NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  END IF;
  SELECT rolcanlogin,rolsuper,rolcreatedb,rolcreaterole,rolreplication,
         rolbypassrls INTO a FROM pg_roles WHERE rolname='ozzyl_auth_control_writer';
  IF a.rolcanlogin OR a.rolsuper OR a.rolcreatedb OR a.rolcreaterole OR
     a.rolreplication OR a.rolbypassrls OR
     pg_has_role('ozzyl_app','ozzyl_auth_control_writer','MEMBER') OR
     pg_has_role('ozzyl_auth_session_writer','ozzyl_auth_control_writer','MEMBER')
  THEN
    RAISE EXCEPTION '062_UNSAFE_AUTH_CONTROL_GROUP' USING ERRCODE='42501';
  END IF;
END $r$;

GRANT USAGE ON SCHEMA public TO ozzyl_auth_control_writer;
-- The trusted identity/control executor receives only concrete table
-- privileges; no table ownership, BYPASSRLS, CREATEROLE or SECURITY DEFINER.
GRANT SELECT,INSERT ON public.users,public.shops,public.memberships,
  public.identity_tokens,public.google_identities TO ozzyl_auth_control_writer;
GRANT UPDATE(password_hash,email_verified_at) ON public.users
  TO ozzyl_auth_control_writer;
GRANT UPDATE(active,invite_revoked_at) ON public.memberships
  TO ozzyl_auth_control_writer;
GRANT UPDATE(used_at) ON public.identity_tokens
  TO ozzyl_auth_control_writer;
GRANT SELECT,DELETE ON public.sessions TO ozzyl_auth_control_writer;
GRANT SELECT,INSERT ON public.audit_events TO ozzyl_auth_control_writer;
GRANT SELECT,UPDATE(trial_days,billing_contact_email,google_client_id,
  updated_at,updated_by) ON public.platform_settings
  TO ozzyl_auth_control_writer;
GRANT UPDATE(active_until,subscription_mode,subscription_kind,
  subscription_disabled_at) ON public.shops TO ozzyl_auth_control_writer;
GRANT SELECT,INSERT ON public.platform_settings_audit,
  public.platform_policy_audit,public.platform_subscription_audit,
  public.platform_google_config_audit TO ozzyl_auth_control_writer;

-- Remove both table and column ACLs. The original migration rights on
-- ordinary shop branding and billing remain untouched.
REVOKE INSERT ON TABLE public.users,public.shops,public.memberships,
  public.identity_tokens,public.google_identities FROM PUBLIC,ozzyl_app;
REVOKE UPDATE(password_hash,email_verified_at) ON TABLE public.users
  FROM PUBLIC,ozzyl_app;
REVOKE UPDATE(active,invite_revoked_at) ON TABLE public.memberships
  FROM PUBLIC,ozzyl_app;
REVOKE UPDATE(used_at) ON TABLE public.identity_tokens
  FROM PUBLIC,ozzyl_app;
REVOKE UPDATE(active_until,subscription_mode,subscription_kind,
  subscription_disabled_at) ON TABLE public.shops FROM PUBLIC,ozzyl_app;
REVOKE UPDATE(trial_days,billing_contact_email,google_client_id,
  updated_at,updated_by) ON TABLE public.platform_settings FROM PUBLIC,ozzyl_app;
REVOKE INSERT ON TABLE public.platform_settings_audit,
  public.platform_policy_audit,public.platform_subscription_audit,
  public.platform_google_config_audit FROM PUBLIC,ozzyl_app;
-- Record column-scoped privileges even if previous files were table-level.
REVOKE INSERT(id,email,display_name,password_hash,created_at,
  email_verified_at,last_login_at) ON public.users FROM PUBLIC,ozzyl_app;
REVOKE INSERT(id,slug,name,owner_user_id,active_until,created_at,
  trial_days_granted,subscription_mode,subscription_kind,
  subscription_disabled_at) ON public.shops FROM PUBLIC,ozzyl_app;
-- Table INSERT has been revoked. Existing dynamic shop preference fields
-- never had column INSERT grants; presence is checked fail closed below.

DO $verify$
BEGIN
  IF has_any_column_privilege('ozzyl_app','public.users','INSERT')
    OR has_any_column_privilege('ozzyl_app','public.shops','INSERT')
    OR has_any_column_privilege('ozzyl_app','public.memberships','INSERT')
    OR has_any_column_privilege('ozzyl_app','public.identity_tokens','INSERT')
    OR has_any_column_privilege('ozzyl_app','public.google_identities','INSERT')
    OR has_column_privilege('ozzyl_app','public.users','password_hash','UPDATE')
    OR has_column_privilege('ozzyl_app','public.users','email_verified_at','UPDATE')
    OR has_column_privilege('ozzyl_app','public.memberships','active','UPDATE')
    OR has_column_privilege('ozzyl_app','public.memberships','invite_revoked_at','UPDATE')
    OR has_column_privilege('ozzyl_app','public.identity_tokens','used_at','UPDATE')
    OR has_column_privilege('ozzyl_app','public.shops','active_until','UPDATE')
    OR has_column_privilege('ozzyl_app','public.shops','subscription_mode','UPDATE')
    OR has_column_privilege('ozzyl_app','public.shops','subscription_kind','UPDATE')
    OR has_column_privilege('ozzyl_app','public.shops','subscription_disabled_at','UPDATE')
    OR has_column_privilege('ozzyl_app','public.platform_settings','google_client_id','UPDATE')
    OR has_column_privilege('ozzyl_app','public.platform_settings','trial_days','UPDATE')
    OR has_any_column_privilege('ozzyl_app','public.platform_settings_audit','INSERT')
    OR has_any_column_privilege('ozzyl_app','public.platform_policy_audit','INSERT')
    OR has_any_column_privilege('ozzyl_app','public.platform_subscription_audit','INSERT')
    OR has_any_column_privilege('ozzyl_app','public.platform_google_config_audit','INSERT')
    OR pg_has_role('ozzyl_app','ozzyl_auth_control_writer','MEMBER')
  THEN RAISE EXCEPTION '062_AUTH_CONTROL_GENERIC_SQL_EXPOSURE'
    USING ERRCODE='42501';
  END IF;
END $verify$;
