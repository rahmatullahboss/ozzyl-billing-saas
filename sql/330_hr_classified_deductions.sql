-- Owner-reviewed manual classifications; no statutory rate, remittance or advance settlement.
ALTER TABLE public.hr_payroll_revisions ADD COLUMN deduction_breakdown jsonb;
CREATE FUNCTION public.hr_valid_deduction_breakdown(p jsonb,total bigint) RETURNS boolean
 LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,public AS $valid$
DECLARE k text; v jsonb; n numeric; s numeric:=0;
BEGIN
 IF p IS NULL THEN RETURN true; END IF;
 IF jsonb_typeof(p)<>'object' THEN RETURN false; END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(p))<>4 THEN RETURN false; END IF;
 FOREACH k IN ARRAY ARRAY['otherDeductionsMinor','taxWithholdingMinor','statutoryDeductionMinor','advanceRecoveryMinor'] LOOP
  v:=p->k;
  IF v IS NULL OR jsonb_typeof(v)<>'number' OR NOT (v::text ~ '^[0-9]{1,13}$') THEN RETURN false; END IF;
  n:=(v::text)::numeric;
  IF n>1000000000000 THEN RETURN false; END IF;
  s:=s+n;
 END LOOP;
 RETURN s=total AND s<=1000000000000;
END $valid$;
ALTER TABLE public.hr_payroll_revisions ADD CONSTRAINT hr_payroll_deduction_breakdown_valid
 CHECK(public.hr_valid_deduction_breakdown(deduction_breakdown,deductions_minor));
GRANT INSERT(deduction_breakdown) ON public.hr_payroll_revisions TO ozzyl_hr_payroll_writer;
CREATE FUNCTION public.hr_payroll_deduction_revision_guard() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog,public AS $guard$
DECLARE prior public.hr_payroll_revisions%ROWTYPE;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtext(NEW.shop_id::text),hashtext(NEW.employee_id::text));
 SELECT * INTO prior FROM public.hr_payroll_revisions WHERE shop_id=NEW.shop_id AND employee_id=NEW.employee_id AND period=NEW.period ORDER BY revision DESC LIMIT 1;
 IF (prior.deduction_breakdown IS NOT NULL AND NEW.deduction_breakdown IS NULL)
 OR ((NEW.status='APPROVED' OR NEW.corrects_id IS NOT NULL OR NEW.commission_applied)
 AND NEW.deduction_breakdown IS DISTINCT FROM prior.deduction_breakdown)
 THEN RAISE EXCEPTION 'PAYROLL_DEDUCTION_EVIDENCE_MISMATCH' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $guard$;
CREATE TRIGGER hr_payroll_02_deduction_revision_guard BEFORE INSERT ON public.hr_payroll_revisions
 FOR EACH ROW EXECUTE FUNCTION public.hr_payroll_deduction_revision_guard();
-- Existing net-only Expense path treats deductions as non-payable reductions.
-- Never mispost tax, statutory liability, or advance recovery as a reduction.
CREATE FUNCTION public.hr_payroll_classified_expense_guard() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog,public AS $guard$
DECLARE d jsonb;
BEGIN
 SELECT deduction_breakdown INTO d FROM public.hr_payroll_revisions WHERE shop_id=NEW.shop_id AND id=NEW.payroll_id;
 IF d IS NOT NULL AND ((d->>'taxWithholdingMinor')::numeric>0 OR
 (d->>'statutoryDeductionMinor')::numeric>0 OR (d->>'advanceRecoveryMinor')::numeric>0)
 THEN RAISE EXCEPTION 'PAYROLL_CLASSIFIED_ACCOUNTING_REQUIRED' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $guard$;
CREATE TRIGGER hr_payroll_01_classified_expense_guard BEFORE INSERT ON public.hr_payroll_expense_links
 FOR EACH ROW EXECUTE FUNCTION public.hr_payroll_classified_expense_guard();
DO $$ BEGIN
 IF has_column_privilege('ozzyl_app','public.hr_payroll_revisions','deduction_breakdown','INSERT')
 OR has_any_column_privilege('ozzyl_hr_payroll_writer','public.hr_payroll_revisions','UPDATE')
 THEN RAISE EXCEPTION 'HR_PAYROLL_CLASSIFICATION_ACL_UNSAFE'; END IF;
END $$;
