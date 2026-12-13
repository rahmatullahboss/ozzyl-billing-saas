-- Reopen an approved but financially unlinked payroll as an append-only correction draft.
-- Financially linked or paid payroll requires a separate canonical reversal; never edit history.
ALTER TABLE public.hr_payroll_revisions ADD COLUMN corrects_id uuid;
ALTER TABLE public.hr_payroll_revisions ADD CONSTRAINT hr_payroll_correction_original_fk
 FOREIGN KEY(shop_id,corrects_id) REFERENCES public.hr_payroll_revisions(shop_id,id);
ALTER TABLE public.hr_payroll_revisions ADD CONSTRAINT hr_payroll_correction_is_draft
 CHECK(corrects_id IS NULL OR (status='DRAFT' AND corrects_id<>id));
CREATE UNIQUE INDEX hr_payroll_correction_once ON public.hr_payroll_revisions(shop_id,corrects_id) WHERE corrects_id IS NOT NULL;
DROP INDEX public.hr_payroll_one_approval;
GRANT INSERT(corrects_id) ON public.hr_payroll_revisions TO ozzyl_hr_payroll_writer;
GRANT SELECT(shop_id,payroll_id) ON public.hr_payroll_expense_links TO ozzyl_hr_payroll_writer;

CREATE OR REPLACE FUNCTION public.hr_payroll_revision_guard() RETURNS trigger LANGUAGE plpgsql AS $guard$
DECLARE prior public.hr_payroll_revisions%ROWTYPE;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtext(NEW.shop_id::text),hashtext(NEW.employee_id::text));
 SELECT * INTO prior FROM public.hr_payroll_revisions WHERE shop_id=NEW.shop_id AND employee_id=NEW.employee_id AND period=NEW.period ORDER BY revision DESC LIMIT 1;
 IF NEW.revision<>COALESCE(prior.revision,0)+1 THEN
 RAISE EXCEPTION 'PAYROLL_REVISION_LOCKED' USING ERRCODE='23514';END IF;
 IF prior.status='APPROVED' THEN
 IF NEW.status<>'DRAFT' OR NEW.corrects_id IS DISTINCT FROM prior.id OR length(btrim(NEW.reason))<8
 OR (NEW.employee_name,NEW.base_minor,NEW.earnings_minor,NEW.deductions_minor) IS DISTINCT FROM
 (prior.employee_name,prior.base_minor,prior.earnings_minor,prior.deductions_minor)
 OR EXISTS(SELECT 1 FROM public.hr_payroll_expense_links WHERE shop_id=NEW.shop_id AND payroll_id=prior.id)
 THEN RAISE EXCEPTION 'PAYROLL_CORRECTION_REQUIRES_UNLINKED_APPROVAL' USING ERRCODE='23514';END IF;
 ELSIF NEW.corrects_id IS NOT NULL THEN RAISE EXCEPTION 'PAYROLL_CORRECTION_ORIGINAL_MISMATCH' USING ERRCODE='23514';
 END IF;
 IF NEW.status='APPROVED' AND (prior.status IS DISTINCT FROM 'DRAFT' OR
 (NEW.employee_name,NEW.base_minor,NEW.earnings_minor,NEW.deductions_minor) IS DISTINCT FROM
 (prior.employee_name,prior.base_minor,prior.earnings_minor,prior.deductions_minor)) THEN
 RAISE EXCEPTION 'PAYROLL_APPROVAL_MUST_MATCH_DRAFT' USING ERRCODE='23514';END IF;
 RETURN NEW;
END $guard$;

CREATE FUNCTION public.hr_payroll_current_expense_link_guard() RETURNS trigger LANGUAGE plpgsql AS $link$
DECLARE original public.hr_payroll_revisions%ROWTYPE; latest uuid;
BEGIN
 SELECT * INTO original FROM public.hr_payroll_revisions WHERE shop_id=NEW.shop_id AND id=NEW.payroll_id;
 IF original.id IS NULL OR original.status<>'APPROVED' THEN
 RAISE EXCEPTION 'PAYROLL_CURRENT_APPROVAL_REQUIRED' USING ERRCODE='23514';END IF;
 PERFORM pg_advisory_xact_lock(hashtext(NEW.shop_id::text),hashtext(original.employee_id::text));
 SELECT id INTO latest FROM public.hr_payroll_revisions WHERE shop_id=NEW.shop_id AND employee_id=original.employee_id AND period=original.period ORDER BY revision DESC LIMIT 1;
 IF latest IS DISTINCT FROM original.id THEN
 RAISE EXCEPTION 'PAYROLL_SUPERSEDED_APPROVAL' USING ERRCODE='23514';END IF;
 RETURN NEW;
END $link$;
CREATE TRIGGER hr_payroll_00_current_expense_link_guard BEFORE INSERT ON public.hr_payroll_expense_links
 FOR EACH ROW EXECUTE FUNCTION public.hr_payroll_current_expense_link_guard();
-- Generic app remains unable to create payroll revisions or write journal records.
DO $acl$ BEGIN
 IF has_any_column_privilege('ozzyl_app','public.hr_payroll_revisions','INSERT')
 OR has_any_column_privilege('ozzyl_hr_payroll_writer','public.hr_payroll_revisions','UPDATE')
 OR has_table_privilege('ozzyl_hr_payroll_writer','public.hr_payroll_revisions','DELETE')
 OR has_any_column_privilege('ozzyl_hr_payroll_writer','public.hr_payroll_expense_links','INSERT')
 THEN RAISE EXCEPTION 'HR_PAYROLL_CORRECTION_ACL_UNSAFE';END IF;
END $acl$;
