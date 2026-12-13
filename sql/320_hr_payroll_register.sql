-- Monthly payroll register; immutable approved statement, NOT a payable or GL event.
CREATE TABLE public.hr_payroll_revisions(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 shop_id uuid NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
 employee_id uuid NOT NULL,
 period date NOT NULL CHECK(extract(day from period)=1 AND period BETWEEN DATE '1900-01-01' AND DATE '9999-12-01'),
 revision integer NOT NULL CHECK(revision>0),
 request_id uuid NOT NULL,
 status text NOT NULL CHECK(status IN ('DRAFT','APPROVED')),
 employee_name text NOT NULL CHECK(length(btrim(employee_name)) BETWEEN 1 AND 160),
 base_minor bigint NOT NULL CHECK(base_minor BETWEEN 0 AND 1000000000000),
 earnings_minor bigint NOT NULL CHECK(earnings_minor BETWEEN 0 AND 1000000000000),
 deductions_minor bigint NOT NULL CHECK(deductions_minor BETWEEN 0 AND base_minor+earnings_minor AND deductions_minor<=1000000000000),
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 300),
 actor_snapshot uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(shop_id,employee_id,period,revision),
 UNIQUE(shop_id,request_id),
 FOREIGN KEY(shop_id,employee_id) REFERENCES public.hr_employees(shop_id,id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX hr_payroll_one_approval ON public.hr_payroll_revisions(shop_id,employee_id,period) WHERE status='APPROVED';
ALTER TABLE public.hr_payroll_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hr_payroll_revisions FORCE ROW LEVEL SECURITY;
CREATE POLICY hr_payroll_shop_rls ON public.hr_payroll_revisions USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid) WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
CREATE FUNCTION public.hr_payroll_revision_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE prior public.hr_payroll_revisions%ROWTYPE;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtext(NEW.shop_id::text),hashtext(NEW.employee_id::text));
 SELECT * INTO prior FROM public.hr_payroll_revisions WHERE shop_id=NEW.shop_id AND employee_id=NEW.employee_id AND period=NEW.period ORDER BY revision DESC LIMIT 1;
 IF NEW.revision<>COALESCE(prior.revision,0)+1 OR prior.status='APPROVED' THEN
 RAISE EXCEPTION 'PAYROLL_REVISION_LOCKED' USING ERRCODE='23514'; END IF;
 IF NEW.status='APPROVED' AND (prior.status IS DISTINCT FROM 'DRAFT' OR
 (NEW.employee_name,NEW.base_minor,NEW.earnings_minor,NEW.deductions_minor) IS DISTINCT FROM
 (prior.employee_name,prior.base_minor,prior.earnings_minor,prior.deductions_minor)) THEN
 RAISE EXCEPTION 'PAYROLL_APPROVAL_MUST_MATCH_DRAFT' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER hr_payroll_revision_guard BEFORE INSERT ON public.hr_payroll_revisions FOR EACH ROW EXECUTE FUNCTION public.hr_payroll_revision_guard();
REVOKE ALL ON public.hr_payroll_revisions FROM PUBLIC,ozzyl_app;
GRANT SELECT ON public.hr_payroll_revisions TO ozzyl_app;
CREATE ROLE ozzyl_hr_payroll_writer NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT USAGE ON SCHEMA public TO ozzyl_hr_payroll_writer;
GRANT SELECT(token_hash,user_id,expires_at) ON public.sessions TO ozzyl_hr_payroll_writer;
GRANT SELECT(id,email_verified_at) ON public.users TO ozzyl_hr_payroll_writer;
GRANT SELECT(user_id,shop_id,role,active,invite_revoked_at) ON public.memberships TO ozzyl_hr_payroll_writer;
GRANT SELECT(id,subscription_disabled_at,subscription_mode,active_until) ON public.shops TO ozzyl_hr_payroll_writer;
GRANT SELECT(id,shop_id,name,status,join_date) ON public.hr_employees TO ozzyl_hr_payroll_writer;
GRANT SELECT ON public.hr_payroll_revisions TO ozzyl_hr_payroll_writer;
GRANT INSERT(shop_id,employee_id,period,revision,request_id,status,employee_name,base_minor,earnings_minor,deductions_minor,reason,actor_snapshot) ON public.hr_payroll_revisions TO ozzyl_hr_payroll_writer;
DO $$ BEGIN
 IF has_any_column_privilege('ozzyl_app','public.hr_payroll_revisions','INSERT') OR
 has_any_column_privilege('ozzyl_hr_payroll_writer','public.hr_payroll_revisions','UPDATE') OR has_table_privilege('ozzyl_hr_payroll_writer','public.hr_payroll_revisions','DELETE') OR
 has_any_column_privilege('ozzyl_hr_entitlement_writer','public.hr_payroll_revisions','INSERT') OR
 has_any_column_privilege('ozzyl_hr_roster_writer','public.hr_payroll_revisions','INSERT') OR has_any_column_privilege('ozzyl_hr_leave_decision_writer','public.hr_payroll_revisions','INSERT')
 THEN RAISE EXCEPTION 'HR_PAYROLL_ACL_UNSAFE'; END IF;
END $$;
