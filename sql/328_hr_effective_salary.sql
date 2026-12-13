-- Owner-reviewed monthly base salary schedule, independent of current employee master.
-- Month boundaries only: never infer historical rates, prorate, or rewrite approved payroll.
CREATE TABLE public.hr_salary_plan_revisions(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 shop_id uuid NOT NULL REFERENCES public.shops(id),
 employee_id uuid NOT NULL,
 effective_month date NOT NULL CHECK(extract(day FROM effective_month)=1 AND effective_month BETWEEN DATE '1900-01-01' AND DATE '9999-12-01'),
 revision integer NOT NULL CHECK(revision>0),
 request_id uuid NOT NULL,
 base_minor bigint NOT NULL CHECK(base_minor BETWEEN 0 AND 1000000000000),
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 8 AND 300 AND btrim(reason)=reason),
 actor_snapshot uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(shop_id,employee_id,effective_month,revision),
 UNIQUE(shop_id,request_id),
 FOREIGN KEY(shop_id,employee_id) REFERENCES public.hr_employees(shop_id,id)
);
ALTER TABLE public.hr_salary_plan_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hr_salary_plan_revisions FORCE ROW LEVEL SECURITY;
CREATE POLICY hr_salary_plan_read_scope ON public.hr_salary_plan_revisions FOR SELECT
 USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
CREATE POLICY hr_salary_plan_owner_insert ON public.hr_salary_plan_revisions FOR INSERT TO ozzyl_owner
 WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid AND public.g17_chart_owner_authorized(shop_id));
REVOKE ALL ON public.hr_salary_plan_revisions FROM PUBLIC,ozzyl_app,ozzyl_hr_payroll_writer;
GRANT SELECT ON public.hr_salary_plan_revisions TO ozzyl_app;
CREATE TRIGGER hr_salary_plan_immutable BEFORE UPDATE OR DELETE ON public.hr_salary_plan_revisions
 FOR EACH ROW EXECUTE FUNCTION public.g17_journal_immutable();
CREATE TRIGGER hr_salary_plan_no_truncate BEFORE TRUNCATE ON public.hr_salary_plan_revisions
 FOR EACH STATEMENT EXECUTE FUNCTION public.g17_journal_immutable();

CREATE FUNCTION public.g17_hr_salary_plan_put(p_shop uuid,p_employee uuid,p_month date,p_base bigint,p_expected int,p_request uuid,p_reason text)
 RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $plan$
DECLARE actor uuid; emp public.hr_employees%ROWTYPE; prior public.hr_salary_plan_revisions%ROWTYPE;
 saved public.hr_salary_plan_revisions%ROWTYPE; next_month date;
BEGIN
 IF NOT public.g17_chart_owner_authorized(p_shop) THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 SELECT user_id INTO actor FROM public.sessions WHERE token_hash=encode(sha256(convert_to(NULLIF(current_setting('app.g17_bearer_token',true),''),'UTF8')),'hex') AND expires_at>clock_timestamp();
 IF actor IS NULL OR p_employee IS NULL OR p_month IS NULL OR p_month<>date_trunc('month',p_month)::date
 OR p_month NOT BETWEEN DATE '1900-01-01' AND DATE '9999-12-01'
 OR p_base IS NULL OR p_base NOT BETWEEN 0 AND 1000000000000 OR p_expected IS NULL OR p_expected NOT BETWEEN 0 AND 2147483646
 OR p_request IS NULL OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 8 AND 300
 THEN RAISE EXCEPTION 'SALARY_PLAN_INVALID' USING ERRCODE='23514'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext(p_shop::text),hashtext(p_employee::text));
 SELECT * INTO saved FROM public.hr_salary_plan_revisions WHERE shop_id=p_shop AND request_id=p_request;
 IF saved.id IS NOT NULL THEN
 IF saved.employee_id<>p_employee OR saved.effective_month<>p_month OR saved.base_minor<>p_base
 OR saved.revision<>p_expected+1 OR saved.actor_snapshot<>actor OR saved.reason<>btrim(p_reason)
 THEN RAISE EXCEPTION 'SALARY_PLAN_REQUEST_CONFLICT' USING ERRCODE='40001'; END IF;
 ELSE
 SELECT * INTO emp FROM public.hr_employees WHERE shop_id=p_shop AND id=p_employee FOR SHARE;
 IF emp.id IS NULL OR p_month<date_trunc('month',emp.join_date)::date
 THEN RAISE EXCEPTION 'SALARY_PLAN_EMPLOYEE_OR_DATE_INVALID' USING ERRCODE='23514'; END IF;
 SELECT * INTO prior FROM public.hr_salary_plan_revisions WHERE shop_id=p_shop AND employee_id=p_employee AND effective_month=p_month ORDER BY revision DESC LIMIT 1;
 IF COALESCE(prior.revision,0)<>p_expected THEN RAISE EXCEPTION 'SALARY_PLAN_STALE' USING ERRCODE='40001'; END IF;
 SELECT min(effective_month) INTO next_month FROM public.hr_salary_plan_revisions WHERE shop_id=p_shop AND employee_id=p_employee AND effective_month>p_month;
 IF EXISTS(SELECT 1 FROM public.hr_payroll_revisions WHERE shop_id=p_shop AND employee_id=p_employee AND status='APPROVED' AND period>=p_month AND (next_month IS NULL OR period<next_month))
 THEN RAISE EXCEPTION 'SALARY_PLAN_APPROVED_MONTH_LOCKED' USING ERRCODE='40001'; END IF;
 IF NOT public.g17_chart_owner_authorized(p_shop) THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 INSERT INTO public.hr_salary_plan_revisions(shop_id,employee_id,effective_month,revision,request_id,base_minor,reason,actor_snapshot)
 VALUES(p_shop,p_employee,p_month,p_expected+1,p_request,p_base,btrim(p_reason),actor) RETURNING * INTO saved;
 END IF;
 RETURN jsonb_build_object('id',saved.id,'shopId',saved.shop_id,'employeeId',saved.employee_id,'effectiveMonth',to_char(saved.effective_month,'YYYY-MM'),'revision',saved.revision,'requestId',saved.request_id,'baseSalaryMinor',saved.base_minor,'reason',saved.reason,'actorId',saved.actor_snapshot,'createdAt',saved.created_at);
END $plan$;
REVOKE ALL ON FUNCTION public.g17_hr_salary_plan_put(uuid,uuid,date,bigint,integer,uuid,text) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.g17_hr_salary_plan_put(uuid,uuid,date,bigint,integer,uuid,text) TO ozzyl_hr_payroll_writer;
DO $acl$ BEGIN
 IF has_any_column_privilege('ozzyl_app','public.hr_salary_plan_revisions','INSERT')
 OR has_any_column_privilege('ozzyl_hr_payroll_writer','public.hr_salary_plan_revisions','INSERT')
 OR has_any_column_privilege('ozzyl_app','public.hr_salary_plan_revisions','UPDATE')
 OR has_any_column_privilege('ozzyl_hr_payroll_writer','public.hr_salary_plan_revisions','UPDATE')
 OR has_table_privilege('ozzyl_app','public.hr_salary_plan_revisions','DELETE')
 OR has_table_privilege('ozzyl_hr_payroll_writer','public.hr_salary_plan_revisions','DELETE')
 THEN RAISE EXCEPTION 'HR_SALARY_PLAN_ACL_UNSAFE'; END IF;
END $acl$;
