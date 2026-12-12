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
GRANT SELECT ON public.sessions,public.users,public.memberships,
  public.shops,public.hr_employees,public.hr_leave_requests
  TO ozzyl_hr_leave_decision_writer;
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
  THEN
    RAISE EXCEPTION USING ERRCODE='42501',
      MESSAGE='HR_LEAVE_DECISION_WRITER_ACL_UNSAFE';
  END IF;
END $acl$;
-- The separately provisioned LOGIN receives *only* this NOLOGIN group.
-- No password or membership for that LOGIN belongs in this migration.
