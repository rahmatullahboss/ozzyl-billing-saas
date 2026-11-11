-- CANDIDATE 061 / A00 migration-number reservation PENDING. NOT production-ready.
-- Eliminate the direct session-forgery capability of the ordinary POS SQL role.
-- Keep existing sessions intact. Do not create a LOGIN/password in a migration.
DO $auth_writer$
DECLARE r record;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ozzyl_auth_session_writer') THEN
    CREATE ROLE ozzyl_auth_session_writer NOLOGIN NOINHERIT
      NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  END IF;
  SELECT rolcanlogin,rolsuper,rolcreatedb,rolcreaterole,rolreplication,
         rolbypassrls INTO r
    FROM pg_roles WHERE rolname='ozzyl_auth_session_writer';
  IF r.rolcanlogin OR r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR
     r.rolreplication OR r.rolbypassrls THEN
    RAISE EXCEPTION '061_AUTH_SESSION_WRITER_UNSAFE_ATTRIBUTES'
      USING ERRCODE='42501';
  END IF;
  IF pg_has_role('ozzyl_app','ozzyl_auth_session_writer','MEMBER') THEN
    RAISE EXCEPTION '061_GENERIC_APP_IN_AUTH_WRITER_GROUP' USING ERRCODE='42501';
  END IF;
END $auth_writer$;

-- Table-level REVOKE alone is insufficient when INSERT column ACLs exist.
REVOKE INSERT ON TABLE public.sessions FROM PUBLIC,ozzyl_app;
REVOKE INSERT (token_hash,user_id,expires_at,created_at)
  ON public.sessions FROM PUBLIC,ozzyl_app;
GRANT USAGE ON SCHEMA public TO ozzyl_auth_session_writer;
GRANT INSERT (token_hash,user_id,expires_at)
  ON public.sessions TO ozzyl_auth_session_writer;

DO $auth_acl$
BEGIN
  IF has_table_privilege('ozzyl_app','public.sessions','INSERT') OR
     has_any_column_privilege('ozzyl_app','public.sessions','INSERT') OR
     pg_has_role('ozzyl_app','ozzyl_auth_session_writer','MEMBER') OR
     NOT has_any_column_privilege('ozzyl_auth_session_writer',
                                  'public.sessions','INSERT') THEN
    RAISE EXCEPTION '061_SESSION_FORGERY_ACL_NOT_CONTAINED' USING ERRCODE='42501';
  END IF;
END $auth_acl$;
-- Legacy app SELECT/DELETE session and normal billing permissions are unchanged.
-- This is containment ONLY: users.password_hash, memberships INSERT,
-- identity tokens and Google identity bindings require separate hardening.
