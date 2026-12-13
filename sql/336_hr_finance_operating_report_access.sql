-- Owner reports can reuse the canonical report in their existing transaction.
-- The report itself checks the original bearer and shop context. Only bounded,
-- non-sensitive event-date columns are exposed for the owner API's coverage gate.
GRANT SELECT(effective_day) ON public.hr_classified_finance_events TO ozzyl_app;
GRANT SELECT(effective_day) ON public.hr_legacy_payroll_reversals TO ozzyl_app;
GRANT EXECUTE ON FUNCTION public.g17_hr_finance_period_report(uuid,date,date) TO ozzyl_app;
DO $$ BEGIN
 IF has_column_privilege('ozzyl_app','public.hr_classified_finance_events','amount_minor','SELECT')
 OR has_column_privilege('ozzyl_app','public.hr_legacy_payroll_reversals','review_snapshot','SELECT')
 OR has_any_column_privilege('ozzyl_app','public.hr_classified_finance_events','INSERT')
 OR has_function_privilege('ozzyl_app','public.g17_hr_legacy_reversal_confirm(uuid,uuid,date,jsonb,uuid,text,text,boolean)','EXECUTE')
 THEN RAISE EXCEPTION 'HR_REPORT_ACL_UNSAFE'; END IF;
END $$;
