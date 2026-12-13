-- 318 HR-01 candidate: planned duty roster and isolated append-only writer.
-- Planned roster revisions; do not write attendance, payroll or ledger.
CREATE TABLE public.hr_roster_revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL,
  roster_date date NOT NULL CHECK(roster_date BETWEEN DATE '1900-01-01' AND DATE '9999-12-31'),
  revision integer NOT NULL CHECK(revision BETWEEN 1 AND 2147483647),
  request_id uuid NOT NULL,
  kind text NOT NULL CHECK(kind IN ('SHIFT','OFF')),
  start_minute integer,
  end_minute integer,
  end_day_offset integer NOT NULL CHECK(end_day_offset IN (0,1)),
  created_by uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(shop_id,employee_id,roster_date,revision),
  UNIQUE(shop_id,request_id),
  FOREIGN KEY(shop_id,employee_id) REFERENCES public.hr_employees(shop_id,id) ON DELETE RESTRICT,
  CHECK((kind='OFF' AND start_minute IS NULL AND end_minute IS NULL AND end_day_offset=0)
    OR (kind='SHIFT' AND start_minute IS NOT NULL AND end_minute IS NOT NULL
    AND start_minute BETWEEN 0 AND 1439 AND end_minute BETWEEN 0 AND 1439
    AND end_minute + 1440*end_day_offset - start_minute BETWEEN 1 AND 1440))
);
CREATE INDEX hr_roster_shop_date_idx ON public.hr_roster_revisions(shop_id,roster_date,employee_id,revision DESC);
ALTER TABLE public.hr_roster_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hr_roster_revisions FORCE ROW LEVEL SECURITY;
CREATE POLICY hr_roster_shop_rls ON public.hr_roster_revisions
 USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON public.hr_roster_revisions FROM PUBLIC, ozzyl_app;
GRANT SELECT ON public.hr_roster_revisions TO ozzyl_app;
-- Independent capability; never grant generic app INSERT or existing leave-writer authority.
CREATE ROLE ozzyl_hr_roster_writer NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT USAGE ON SCHEMA public TO ozzyl_hr_roster_writer;
GRANT SELECT(token_hash,user_id,expires_at) ON public.sessions TO ozzyl_hr_roster_writer;
GRANT SELECT(id,email_verified_at) ON public.users TO ozzyl_hr_roster_writer;
GRANT SELECT(user_id,shop_id,role,active,invite_revoked_at) ON public.memberships TO ozzyl_hr_roster_writer;
GRANT SELECT(id,subscription_disabled_at,subscription_mode,active_until) ON public.shops TO ozzyl_hr_roster_writer;
GRANT SELECT(id,shop_id,status,join_date) ON public.hr_employees TO ozzyl_hr_roster_writer;
GRANT SELECT(id,shop_id,employee_id,roster_date,revision,request_id,kind,start_minute,end_minute,end_day_offset)
 ON public.hr_roster_revisions TO ozzyl_hr_roster_writer;
GRANT INSERT(shop_id,employee_id,roster_date,revision,request_id,kind,start_minute,end_minute,end_day_offset,created_by)
 ON public.hr_roster_revisions TO ozzyl_hr_roster_writer;
DO $acl$
BEGIN
 IF has_any_column_privilege('ozzyl_app','public.hr_roster_revisions','INSERT')
 OR has_any_column_privilege('ozzyl_hr_leave_decision_writer','public.hr_roster_revisions','INSERT')
 OR has_any_column_privilege('ozzyl_hr_roster_writer','public.hr_roster_revisions','UPDATE')
 OR has_table_privilege('ozzyl_hr_roster_writer','public.hr_roster_revisions','DELETE')
 OR has_any_column_privilege('ozzyl_hr_roster_writer','public.hr_leave_requests','UPDATE')
 OR has_any_column_privilege('ozzyl_hr_roster_writer','public.hr_employees','UPDATE')
 THEN RAISE EXCEPTION 'HR_ROSTER_ACL_UNSAFE' USING ERRCODE='42501'; END IF;
END $acl$;
