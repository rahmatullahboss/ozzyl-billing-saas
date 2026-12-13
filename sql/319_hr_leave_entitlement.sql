-- HR-01: explicit annual calendar-day entitlement, append-only policy revision.
-- No automatic statutory entitlement, accrual, payroll effect or approval gate.
CREATE TABLE public.hr_leave_entitlement_revisions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 shop_id uuid NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
 employee_id uuid NOT NULL,
 calendar_year integer NOT NULL CHECK(calendar_year BETWEEN 1900 AND 9999),
 revision integer NOT NULL CHECK(revision BETWEEN 1 AND 2147483647),
 request_id uuid NOT NULL,
 casual_days integer CHECK(casual_days BETWEEN 0 AND 366),
 sick_days integer CHECK(sick_days BETWEEN 0 AND 366),
 unpaid_days integer CHECK(unpaid_days BETWEEN 0 AND 366),
 other_days integer CHECK(other_days BETWEEN 0 AND 366),
 CHECK(calendar_year%4=0 AND (calendar_year%100<>0 OR calendar_year%400=0) OR (COALESCE(casual_days,0)<=365 AND COALESCE(sick_days,0)<=365 AND COALESCE(unpaid_days,0)<=365 AND COALESCE(other_days,0)<=365)),
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 300),
 actor_snapshot uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(shop_id,employee_id,calendar_year,revision),
 UNIQUE(shop_id,request_id),
 FOREIGN KEY(shop_id,employee_id) REFERENCES public.hr_employees(shop_id,id) ON DELETE RESTRICT
);
CREATE INDEX hr_leave_entitlement_current_idx ON public.hr_leave_entitlement_revisions(shop_id,employee_id,calendar_year,revision DESC);
ALTER TABLE public.hr_leave_entitlement_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hr_leave_entitlement_revisions FORCE ROW LEVEL SECURITY;
CREATE POLICY hr_leave_entitlement_shop_rls ON public.hr_leave_entitlement_revisions
 USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON public.hr_leave_entitlement_revisions FROM PUBLIC,ozzyl_app;
GRANT SELECT ON public.hr_leave_entitlement_revisions TO ozzyl_app;
CREATE ROLE ozzyl_hr_entitlement_writer NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT USAGE ON SCHEMA public TO ozzyl_hr_entitlement_writer;
GRANT SELECT(token_hash,user_id,expires_at) ON public.sessions TO ozzyl_hr_entitlement_writer;
GRANT SELECT(id,email_verified_at) ON public.users TO ozzyl_hr_entitlement_writer;
GRANT SELECT(user_id,shop_id,role,active,invite_revoked_at) ON public.memberships TO ozzyl_hr_entitlement_writer;
GRANT SELECT(id,subscription_disabled_at,subscription_mode,active_until) ON public.shops TO ozzyl_hr_entitlement_writer;
GRANT SELECT(id,shop_id,status,join_date) ON public.hr_employees TO ozzyl_hr_entitlement_writer;
GRANT SELECT ON public.hr_leave_entitlement_revisions TO ozzyl_hr_entitlement_writer;
GRANT INSERT(shop_id,employee_id,calendar_year,revision,request_id,casual_days,sick_days,unpaid_days,other_days,reason,actor_snapshot)
 ON public.hr_leave_entitlement_revisions TO ozzyl_hr_entitlement_writer;
DO $acl$
BEGIN
 IF has_any_column_privilege('ozzyl_app','public.hr_leave_entitlement_revisions','INSERT')
 OR has_any_column_privilege('ozzyl_hr_leave_decision_writer','public.hr_leave_entitlement_revisions','INSERT')
 OR has_any_column_privilege('ozzyl_hr_roster_writer','public.hr_leave_entitlement_revisions','INSERT')
 OR has_any_column_privilege('ozzyl_hr_entitlement_writer','public.hr_leave_entitlement_revisions','UPDATE')
 OR has_table_privilege('ozzyl_hr_entitlement_writer','public.hr_leave_entitlement_revisions','DELETE')
 OR has_any_column_privilege('ozzyl_hr_entitlement_writer','public.hr_employees','UPDATE')
 OR has_any_column_privilege('ozzyl_hr_entitlement_writer','public.hr_leave_requests','UPDATE')
 THEN RAISE EXCEPTION 'HR_ENTITLEMENT_ACL_UNSAFE' USING ERRCODE='42501'; END IF;
END $acl$;
