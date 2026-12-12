-- HR-01 / unnumbered candidate ONLY. Requires coordinated application
-- switchover to the separate HR_LEAVE_DECISION_DATABASE_URL before admission.
-- Never run standalone against Production; otherwise owner leave decisions
-- would fail closed until the restricted executor is provisioned.
-- Do not create LOGIN, passwords, or bypass FORCE ROW LEVEL SECURITY.
DO $role$
DECLARE r record;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ozzyl_hr_leave_decision_writer') THEN
    CREATE ROLE ozzyl_hr_leave_decision_writer NOLOGIN NOINHERIT NOSUPERUSER
      NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  END IF;
  SELECT rolcanlogin,rolsuper,rolcreatedb,rolcreaterole,rolreplication,
         rolbypassrls INTO r
    FROM pg_roles WHERE rolname='ozzyl_hr_leave_decision_writer';
  IF r.rolcanlogin OR r.rolsuper OR r.rolcreatedb OR r.rolcreaterole
      OR r.rolreplication OR r.rolbypassrls
      OR pg_has_role('ozzyl_app','ozzyl_hr_leave_decision_writer','MEMBER')
  THEN
    RAISE EXCEPTION USING ERRCODE='42501',
      MESSAGE='HR_LEAVE_DECISION_WRITER_ROLE_UNSAFE';
  END IF;
END $role$;

GRANT USAGE ON SCHEMA public TO ozzyl_hr_leave_decision_writer;
-- Dedicated writer only reads identity evidence for the supplied session and
-- current shop; the server must verify the authenticated actor within the
-- write transaction. A SQL role by itself is not proof of an HTTP Owner.
-- Column-scoped reads prevent this approval-only login from gaining
-- incidental access to password hashes, billing fields or unrelated
-- employee personal data. The session digest is needed for equality matching,
-- but raw cookie/token values must never be logged or returned to a caller.
GRANT SELECT(token_hash,user_id,expires_at)
  ON public.sessions TO ozzyl_hr_leave_decision_writer;
GRANT SELECT(id,email_verified_at)
  ON public.users TO ozzyl_hr_leave_decision_writer;
GRANT SELECT(user_id,shop_id,role,active,invite_revoked_at)
  ON public.memberships TO ozzyl_hr_leave_decision_writer;
GRANT SELECT(id)
  ON public.shops TO ozzyl_hr_leave_decision_writer;
GRANT SELECT(id,shop_id,status,join_date)
  ON public.hr_employees TO ozzyl_hr_leave_decision_writer;
GRANT SELECT(id,shop_id,employee_id,from_date,to_date,leave_type,status,reason)
  ON public.hr_leave_requests TO ozzyl_hr_leave_decision_writer;
GRANT UPDATE(status,decided_by,decided_at,updated_at)
  ON public.hr_leave_requests TO ozzyl_hr_leave_decision_writer;

-- Existing 306 grants column-level UPDATE to ordinary ozzyl_app.
-- REVOKE a table-level grant alone would leave those columns writable.
REVOKE UPDATE ON TABLE public.hr_leave_requests FROM PUBLIC,ozzyl_app;
REVOKE UPDATE(status,decided_by,decided_at) ON public.hr_leave_requests
  FROM PUBLIC,ozzyl_app;
-- Non-decision fields remain editable by the existing generic app policy.
GRANT UPDATE(reason,updated_at) ON public.hr_leave_requests TO ozzyl_app;

DO $acl$
BEGIN
  IF has_table_privilege('ozzyl_app','public.hr_leave_requests','UPDATE')
     OR has_column_privilege('ozzyl_app','public.hr_leave_requests','status','UPDATE')
     OR has_column_privilege('ozzyl_app','public.hr_leave_requests','decided_by','UPDATE')
     OR has_column_privilege('ozzyl_app','public.hr_leave_requests','decided_at','UPDATE')
     OR pg_has_role('ozzyl_app','ozzyl_hr_leave_decision_writer','MEMBER')
     OR NOT has_column_privilege('ozzyl_hr_leave_decision_writer',
         'public.hr_leave_requests','status','UPDATE')
     OR NOT has_column_privilege('ozzyl_app',
         'public.hr_leave_requests','reason','UPDATE')
     OR has_column_privilege('ozzyl_hr_leave_decision_writer',
         'public.users','password_hash','SELECT')
     OR has_column_privilege('ozzyl_hr_leave_decision_writer',
         'public.hr_employees','base_salary_minor','SELECT')
     OR has_column_privilege('ozzyl_hr_leave_decision_writer',
         'public.shops','subscription_mode','SELECT')
  THEN
    RAISE EXCEPTION USING ERRCODE='42501',
      MESSAGE='HR_LEAVE_DECISION_WRITER_ACL_UNSAFE';
  END IF;
END $acl$;
-- The separately provisioned LOGIN receives *only* this NOLOGIN group.
-- No password or membership for that LOGIN belongs in this migration.
