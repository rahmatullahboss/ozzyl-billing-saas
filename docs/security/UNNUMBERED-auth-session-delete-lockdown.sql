-- Agent12 proposed forward-only auth ACL delta; NOT in canonical migration manifest.
-- A00 must allocate a conflict-free numbered migration and coordinate runtime
-- roll-out, encrypted backup/restore and live role credentials before applying.
-- Runtime must first route logout through the trusted auth-control writer.
-- Password reset / staff disable already use the same trusted control transaction.
REVOKE DELETE ON TABLE public.sessions FROM PUBLIC, ozzyl_app;

DO $auth_delete_acl$
BEGIN
  IF has_table_privilege('ozzyl_app','public.sessions','DELETE')
     OR has_table_privilege('ozzyl_app','public.sessions','TRUNCATE')
     OR has_table_privilege('ozzyl_app','public.sessions','UPDATE')
     OR has_any_column_privilege('ozzyl_app','public.sessions','UPDATE')
  THEN
    RAISE EXCEPTION 'GENERIC_POS_SESSION_MUTATION_STILL_ALLOWED'
      USING ERRCODE='42501';
  END IF;
  IF NOT has_table_privilege('ozzyl_auth_control_writer',
                             'public.sessions','DELETE')
     OR pg_has_role('ozzyl_app','ozzyl_auth_control_writer','MEMBER')
     OR pg_has_role('ozzyl_app','ozzyl_auth_session_writer','MEMBER')
  THEN
    RAISE EXCEPTION 'TRUSTED_AUTH_SESSION_REVOCATION_ROLE_INVALID'
      USING ERRCODE='42501';
  END IF;
END $auth_delete_acl$;

