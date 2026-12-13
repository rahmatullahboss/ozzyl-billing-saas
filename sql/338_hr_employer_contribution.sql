-- Optional positive employer contribution is separately reviewed and frozen in
-- the existing immutable classified payroll snapshot. It is not an employee deduction.
-- The existing accrual debits salary expense including employer cost; the existing
-- statutory payable and remittance include both employee and employer contributions.
CREATE OR REPLACE FUNCTION public.hr_valid_deduction_breakdown(p jsonb,total bigint) RETURNS boolean
 LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,public AS $valid$
DECLARE k text; v jsonb; n numeric; s numeric:=0;
BEGIN
 IF p IS NULL THEN RETURN true; END IF;
 IF jsonb_typeof(p)<>'object' THEN RETURN false; END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(p))<>4+(CASE WHEN p ? 'employerContributionMinor' THEN 1 ELSE 0 END) THEN RETURN false; END IF;
 IF p ? 'employerContributionMinor' THEN
  v:=p->'employerContributionMinor';
  IF jsonb_typeof(v)<>'number' OR NOT (v::text ~ '^[1-9][0-9]{0,12}
 FOREACH k IN ARRAY ARRAY['otherDeductionsMinor','taxWithholdingMinor','statutoryDeductionMinor','advanceRecoveryMinor'] LOOP
  v:=p->k;
  IF v IS NULL OR jsonb_typeof(v)<>'number' OR NOT (v::text ~ '^[0-9]{1,13}$') THEN RETURN false; END IF;
  n:=(v::text)::numeric;
  IF n>1000000000000 THEN RETURN false; END IF;
  s:=s+n;
 END LOOP;
 RETURN s=total AND s<=1000000000000;
END $valid$;
) THEN RETURN false; END IF;
  IF (v::text)::numeric>1000000000000 THEN RETURN false; END IF;
 END IF;
 FOREACH k IN ARRAY ARRAY['otherDeductionsMinor','taxWithholdingMinor','statutoryDeductionMinor','advanceRecoveryMinor'] LOOP
  v:=p->k;
  IF v IS NULL OR jsonb_typeof(v)<>'number' OR NOT (v::text ~ '^[0-9]{1,13}$') THEN RETURN false; END IF;
  n:=(v::text)::numeric;
  IF n>1000000000000 THEN RETURN false; END IF;
  s:=s+n;
 END LOOP;
 RETURN s=total AND s<=1000000000000;
END $valid$;
CREATE OR REPLACE FUNCTION public.hr_payroll_classified_expense_guard() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog,public AS $guard$
DECLARE d jsonb;
BEGIN
 SELECT deduction_breakdown INTO d FROM public.hr_payroll_revisions WHERE shop_id=NEW.shop_id AND id=NEW.payroll_id;
 IF d IS NOT NULL AND ((d->>'taxWithholdingMinor')::numeric>0 OR
 (d->>'statutoryDeductionMinor')::numeric>0 OR (d->>'advanceRecoveryMinor')::numeric>0 OR COALESCE((d->>'employerContributionMinor')::numeric,0)>0)
 THEN RAISE EXCEPTION 'PAYROLL_CLASSIFIED_ACCOUNTING_REQUIRED' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $guard$;
CREATE OR REPLACE FUNCTION public.g17_hr_finance_review(p_shop uuid,p_employee uuid,p_kind text,p_payroll uuid,p_original uuid,
 p_day date,p_amount bigint,p_method text,p_reference text) RETURNS jsonb
 LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $review$
DECLARE emp public.hr_employees%ROWTYPE; p public.hr_payroll_revisions%ROWTYPE;
 original public.hr_classified_finance_events%ROWTYPE; accrual public.hr_classified_finance_events%ROWTYPE;
 orig_j public.gl_journal_entries%ROWTYPE; accrual_j public.gl_journal_entries%ROWTYPE;
 m public.gl_payment_mapping_revisions%ROWTYPE; fiscal public.gl_fiscal_policies%ROWTYPE;
 period_row public.gl_accounting_periods%ROWTYPE; opening public.gl_opening_drafts%ROWTYPE;
 acct public.gl_chart_accounts%ROWTYPE; slot jsonb; command jsonb; result jsonb; balances jsonb;
 raw jsonb:='[]'::jsonb; normalized jsonb:='[]'::jsonb; line jsonb;
 source_kind text; src_digest text; account_key text; clear_key text; account_kind text;
 amount bigint; net bigint; tax bigint; stat bigint; adv bigint:=0; other bigint; adv_account uuid;
 mapping_rev bigint; target_acct uuid; source_line jsonb; historical_line text;
BEGIN
 IF NOT public.g17_chart_owner_authorized(p_shop) THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 IF p_employee IS NULL OR p_kind IS NULL OR p_kind NOT IN ('ACCRUAL','ADVANCE_ISSUE','SALARY_PAYMENT','TAX_REMIT','STAT_REMIT','REVERSE')
 OR p_day IS NULL OR p_day<DATE '2000-01-01' OR p_day>(clock_timestamp() AT TIME ZONE 'Asia/Dhaka')::date
 OR (p_kind='REVERSE')<>(p_original IS NOT NULL)
 OR (p_kind='ADVANCE_ISSUE' AND p_payroll IS NOT NULL)
 OR (p_kind IN ('ACCRUAL','SALARY_PAYMENT','TAX_REMIT','STAT_REMIT') AND p_payroll IS NULL)
 OR (p_kind IN ('ACCRUAL','REVERSE') AND p_amount IS NOT NULL)
 OR (p_kind NOT IN ('ACCRUAL','REVERSE') AND (p_amount IS NULL OR p_amount NOT BETWEEN 1 AND 1000000000000))
 OR (p_method IS NULL)<>(p_reference IS NULL)
 OR (p_method IS NOT NULL AND (p_method NOT IN ('CASH','MANUAL_BANK','MANUAL_MOBILE') OR length(btrim(p_reference)) NOT BETWEEN 1 AND 160 OR p_reference<>btrim(p_reference)))
 OR (p_kind='ACCRUAL' AND p_method IS NOT NULL)
 OR (p_kind NOT IN ('ACCRUAL','REVERSE') AND p_method IS NULL)
 THEN RAISE EXCEPTION 'HR_FINANCE_INPUT_INVALID' USING ERRCODE='23514'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext(p_shop::text),hashtext(p_employee::text));
 SELECT * INTO emp FROM public.hr_employees WHERE shop_id=p_shop AND id=p_employee FOR SHARE;
 IF emp.id IS NULL OR p_day<emp.join_date OR (p_kind='ADVANCE_ISSUE' AND emp.status<>'active') THEN RAISE EXCEPTION 'HR_FINANCE_EMPLOYEE_INVALID' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM public.hr_classified_finance_events e WHERE e.shop_id=p_shop AND e.employee_id=p_employee AND e.effective_day>p_day)
 THEN RAISE EXCEPTION 'HR_FINANCE_BACKDATED_EVENT' USING ERRCODE='23514'; END IF;
 IF p_method IS NOT NULL AND EXISTS(SELECT 1 FROM public.hr_classified_finance_events e WHERE e.shop_id=p_shop AND e.method=p_method AND e.reference=p_reference)
 THEN RAISE EXCEPTION 'HR_FINANCE_DUPLICATE_REFERENCE' USING ERRCODE='23505'; END IF;
 command:=jsonb_build_object('employeeId',p_employee,'kind',p_kind,'payrollId',p_payroll,'originalEventId',p_original,
 'effectiveDay',to_char(p_day,'YYYY-MM-DD'),'amountMinor',p_amount,'method',p_method,'reference',p_reference);
 balances:=public.g17_hr_finance_balances(p_shop,p_employee,p_payroll);
 IF (balances->>'advanceMinor')::numeric<0 OR (balances->>'advanceMinor')::numeric>9007199254740991 THEN RAISE EXCEPTION 'HR_ADVANCE_BALANCE_INVALID' USING ERRCODE='23514'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('g17_payment_mapping'),hashtext(p_shop::text));
 SELECT * INTO m FROM public.gl_payment_mapping_revisions WHERE shop_id=p_shop ORDER BY revision DESC LIMIT 1 FOR SHARE;
 SELECT * INTO fiscal FROM public.gl_fiscal_policies WHERE shop_id=p_shop FOR SHARE;
 SELECT * INTO period_row FROM public.gl_accounting_periods WHERE shop_id=p_shop AND period_start=date_trunc('month',p_day)::date FOR SHARE;
 SELECT * INTO opening FROM public.gl_opening_drafts WHERE shop_id=p_shop FOR SHARE;
 IF fiscal.shop_id IS NULL OR period_row.status IS DISTINCT FROM 'OPEN' OR opening.opening_date IS NULL OR p_day<opening.opening_date
 THEN RAISE EXCEPTION 'HR_FINANCE_ACCOUNTING_PERIOD_OR_OPENING_REQUIRED' USING ERRCODE='23514'; END IF;
 mapping_rev:=m.revision;
 IF p_kind='REVERSE' THEN
  SELECT * INTO original FROM public.hr_classified_finance_events WHERE shop_id=p_shop AND id=p_original AND employee_id=p_employee;
  IF original.id IS NULL OR original.kind='REVERSE' OR original.payroll_id IS DISTINCT FROM p_payroll
  OR p_day<original.effective_day OR NOT public.g17_hr_finance_event_verified(p_shop,original.id)
  OR EXISTS(SELECT 1 FROM public.hr_classified_finance_events r WHERE r.shop_id=p_shop AND r.reverses_id=original.id)
  OR (original.kind='ACCRUAL' AND p_method IS NOT NULL)
  OR (original.kind<>'ACCRUAL' AND (p_method IS NULL OR p_method IS DISTINCT FROM original.method))
  THEN RAISE EXCEPTION 'HR_FINANCE_REVERSAL_SOURCE_INVALID' USING ERRCODE='23514'; END IF;
  IF original.kind='ACCRUAL' AND EXISTS(SELECT 1 FROM public.hr_classified_finance_events e WHERE e.shop_id=p_shop AND e.payroll_id=p_payroll
  AND e.kind IN ('SALARY_PAYMENT','TAX_REMIT','STAT_REMIT') AND NOT EXISTS(SELECT 1 FROM public.hr_classified_finance_events r WHERE r.shop_id=p_shop AND r.reverses_id=e.id))
  THEN RAISE EXCEPTION 'HR_FINANCE_REVERSE_SETTLEMENTS_FIRST' USING ERRCODE='23514'; END IF;
  IF original.kind='ADVANCE_ISSUE' AND (balances->>'advanceMinor')::numeric<original.advance_minor
  THEN RAISE EXCEPTION 'HR_ADVANCE_ALREADY_RECOVERED' USING ERRCODE='23514'; END IF;
  SELECT * INTO orig_j FROM public.gl_journal_entries WHERE shop_id=p_shop AND id=original.journal_id;
  IF orig_j.id IS NULL OR EXISTS(SELECT 1 FROM public.gl_journal_entries j WHERE j.shop_id=p_shop AND j.reverses_id=orig_j.id)
  THEN RAISE EXCEPTION 'HR_FINANCE_ALREADY_REVERSED' USING ERRCODE='23514'; END IF;
  SELECT jsonb_agg((value-'accountCode'-'accountName'-'accountKind')||jsonb_build_object('side',CASE value->>'side' WHEN 'DEBIT' THEN 'CREDIT' ELSE 'DEBIT' END) ORDER BY value->>'lineId') INTO raw FROM jsonb_array_elements(orig_j.lines);
  source_kind:='JOURNAL_REVERSAL';amount:=original.amount_minor;mapping_rev:=orig_j.mapping_revision;
 ELSE
  IF p_payroll IS NOT NULL THEN
   SELECT * INTO p FROM public.hr_payroll_revisions WHERE shop_id=p_shop AND id=p_payroll AND employee_id=p_employee;
   IF p.id IS NULL OR p.status<>'APPROVED' OR p.deduction_breakdown IS NULL
   OR EXISTS(SELECT 1 FROM public.hr_payroll_revisions n WHERE n.shop_id=p_shop AND n.employee_id=p_employee AND n.period=p.period AND n.revision>p.revision)
   OR EXISTS(SELECT 1 FROM public.hr_payroll_expense_links l WHERE l.shop_id=p_shop AND l.payroll_id=p_payroll)
   THEN RAISE EXCEPTION 'HR_FINANCE_CURRENT_CLASSIFIED_APPROVAL_REQUIRED' USING ERRCODE='23514'; END IF;
   tax:=(p.deduction_breakdown->>'taxWithholdingMinor')::bigint;stat:=(p.deduction_breakdown->>'statutoryDeductionMinor')::bigint+COALESCE((p.deduction_breakdown->>'employerContributionMinor')::bigint,0);
   adv:=(p.deduction_breakdown->>'advanceRecoveryMinor')::bigint;other:=(p.deduction_breakdown->>'otherDeductionsMinor')::bigint;
   net:=p.base_minor+p.earnings_minor-p.deductions_minor;
   IF tax+stat+adv<=0 THEN RAISE EXCEPTION 'HR_FINANCE_USE_EXISTING_EXPENSE_PATH' USING ERRCODE='23514'; END IF;
  END IF;
  IF m.revision IS NULL THEN RAISE EXCEPTION 'HR_FINANCE_MAPPING_REQUIRED' USING ERRCODE='23514'; END IF;
  clear_key:=CASE p_method WHEN 'CASH' THEN 'CASH_RECORDED_CLEARING' WHEN 'MANUAL_BANK' THEN 'MANUAL_BANK_CLEARING' WHEN 'MANUAL_MOBILE' THEN 'MANUAL_MOBILE_CLEARING' END;
  IF p_kind='ACCRUAL' THEN
   IF date_trunc('month',p_day)::date<>p.period OR EXISTS(SELECT 1 FROM public.hr_classified_finance_events e WHERE e.shop_id=p_shop AND e.payroll_id=p_payroll AND e.kind='ACCRUAL')
   THEN RAISE EXCEPTION 'HR_FINANCE_ACCRUAL_ALREADY_EXISTS_OR_MONTH_INVALID' USING ERRCODE='23514'; END IF;
   IF adv>(balances->>'advanceMinor')::numeric THEN RAISE EXCEPTION 'HR_ADVANCE_RECOVERY_EXCEEDS_BALANCE' USING ERRCODE='23514'; END IF;
   amount:=net+tax+stat+adv;
   IF amount>2000000000000 THEN RAISE EXCEPTION 'HR_FINANCE_ACCRUAL_AMOUNT_LIMIT' USING ERRCODE='23514'; END IF;
   source_kind:='HR_PAYROLL_ACCRUAL';
   raw:=jsonb_build_array(jsonb_build_object('lineId','salary-expense','slot','SALARY_EXPENSE','kind','EXPENSE','side','DEBIT','amountMinor',amount::text));
   IF net>0 THEN raw:=raw||jsonb_build_array(jsonb_build_object('lineId','salary-payable','slot','SALARY_PAYABLE','kind','LIABILITY','side','CREDIT','amountMinor',net::text));END IF;
   IF tax>0 THEN raw:=raw||jsonb_build_array(jsonb_build_object('lineId','tax-payable','slot','SALARY_TAX_PAYABLE','kind','LIABILITY','side','CREDIT','amountMinor',tax::text));END IF;
   IF stat>0 THEN raw:=raw||jsonb_build_array(jsonb_build_object('lineId','stat-payable','slot','SALARY_STATUTORY_PAYABLE','kind','LIABILITY','side','CREDIT','amountMinor',stat::text));END IF;
   IF adv>0 THEN raw:=raw||jsonb_build_array(jsonb_build_object('lineId','advance-receivable','slot','SALARY_ADVANCE_RECEIVABLE','kind','ASSET','side','CREDIT','amountMinor',adv::text));END IF;
  ELSIF p_kind='ADVANCE_ISSUE' THEN
   IF (balances->>'advanceMinor')::numeric+p_amount>9007199254740991 THEN RAISE EXCEPTION 'HR_ADVANCE_AMOUNT_LIMIT' USING ERRCODE='23514';END IF;
   amount:=p_amount;adv:=p_amount;source_kind:='HR_ADVANCE_DISBURSEMENT';
   raw:=jsonb_build_array(jsonb_build_object('lineId','advance-receivable','slot','SALARY_ADVANCE_RECEIVABLE','kind','ASSET','side','DEBIT','amountMinor',amount::text),
   jsonb_build_object('lineId','recorded-clearing','slot',clear_key,'kind','ASSET','side','CREDIT','amountMinor',amount::text));
  ELSE
   SELECT * INTO accrual FROM public.hr_classified_finance_events WHERE shop_id=p_shop AND id=(balances->>'accrualId')::uuid AND payroll_id=p_payroll;
   IF accrual.id IS NULL OR NOT public.g17_hr_finance_event_verified(p_shop,accrual.id) OR p_day<accrual.effective_day
   THEN RAISE EXCEPTION 'HR_FINANCE_ORIGINAL_ACCRUAL_REQUIRED' USING ERRCODE='23514'; END IF;
   SELECT * INTO accrual_j FROM public.gl_journal_entries WHERE shop_id=p_shop AND id=accrual.journal_id;
   IF p_kind='SALARY_PAYMENT' THEN account_key:='SALARY_PAYABLE';historical_line:='salary-payable';amount:=net-(balances->>'salaryPaidMinor')::bigint;source_kind:='HR_SALARY_PAYMENT';
   ELSIF p_kind='TAX_REMIT' THEN account_key:='SALARY_TAX_PAYABLE';historical_line:='tax-payable';amount:=tax-(balances->>'taxRemittedMinor')::bigint;source_kind:='HR_TAX_REMITTANCE';
   ELSE account_key:='SALARY_STATUTORY_PAYABLE';historical_line:='stat-payable';amount:=stat-(balances->>'statRemittedMinor')::bigint;source_kind:='HR_STATUTORY_REMITTANCE';END IF;
   IF p_amount>amount THEN RAISE EXCEPTION 'HR_FINANCE_SETTLEMENT_EXCEEDS_BALANCE' USING ERRCODE='23514'; END IF;
   SELECT value INTO source_line FROM jsonb_array_elements(accrual_j.lines) WHERE value->>'lineId'=historical_line;
   IF source_line IS NULL OR m.slots->account_key->>'accountId' IS DISTINCT FROM source_line->>'accountId'
   THEN RAISE EXCEPTION 'HR_FINANCE_ORIGINAL_LIABILITY_ACCOUNT_REQUIRED' USING ERRCODE='23514'; END IF;
   amount:=p_amount;adv:=0;
   raw:=jsonb_build_array(jsonb_build_object('lineId',historical_line,'slot',account_key,'kind','LIABILITY','side','DEBIT','amountMinor',amount::text),
   jsonb_build_object('lineId','recorded-clearing','slot',clear_key,'kind','ASSET','side','CREDIT','amountMinor',amount::text));
  END IF;
  FOR line IN SELECT value FROM jsonb_array_elements(raw) ORDER BY m.slots->(value->>'slot')->>'accountId',value->>'lineId' LOOP
   slot:=m.slots->(line->>'slot');
   SELECT * INTO acct FROM public.gl_chart_accounts WHERE shop_id=p_shop AND id=(slot->>'accountId')::uuid FOR SHARE;
   IF acct.id IS NULL OR NOT acct.active OR acct.kind<>line->>'kind' OR acct.revision::text IS DISTINCT FROM slot->>'accountRevision'
   THEN RAISE EXCEPTION 'HR_FINANCE_ACCOUNT_MAPPING_STALE_OR_MISSING' USING ERRCODE='23514'; END IF;
   IF line->>'lineId'='advance-receivable' THEN adv_account:=acct.id; END IF;
   normalized:=normalized||jsonb_build_array(jsonb_build_object('lineId',line->>'lineId','accountId',acct.id::text,'accountRevision',acct.revision::text,'side',line->>'side','amountMinor',line->>'amountMinor'));
  END LOOP;
  raw:=normalized;
  IF (SELECT count(DISTINCT value->>'accountId') FROM jsonb_array_elements(raw))<>jsonb_array_length(raw)
  THEN RAISE EXCEPTION 'HR_FINANCE_ACCOUNT_ALIAS' USING ERRCODE='23514'; END IF;
  IF adv>0 AND EXISTS(SELECT 1 FROM public.hr_classified_finance_events e WHERE e.shop_id=p_shop AND e.employee_id=p_employee
   AND e.advance_minor>0 AND e.advance_account_id IS DISTINCT FROM adv_account
   AND NOT EXISTS(SELECT 1 FROM public.hr_classified_finance_events r WHERE r.shop_id=e.shop_id AND r.reverses_id=e.id))
  THEN RAISE EXCEPTION 'HR_ADVANCE_ACCOUNT_RECONCILIATION_REQUIRED' USING ERRCODE='23514'; END IF;
 END IF;
 IF p_kind='REVERSE' THEN adv:=0;adv_account:=NULL;END IF;
 result:=jsonb_build_object('shopId',p_shop,'command',command,'sourceKind',source_kind,'amountMinor',amount::text,'advanceMinor',adv::text,'advanceAccountId',adv_account,
 'balances',balances,'mappingRevision',mapping_rev::text,'fiscalRevision',fiscal.revision::text,'periodRevision',period_row.revision::text,
 'openingDate',opening.opening_date,'openingRevision',opening.revision::text,'originalJournalId',orig_j.id,'lines',raw,
 'moneyMovement',false,'statutoryCertified',false);
 src_digest:=CASE WHEN p_kind='REVERSE' THEN orig_j.receipt_digest ELSE encode(sha256(convert_to(result::text,'UTF8')),'hex') END;
 result:=result||jsonb_build_object('sourceDigest',src_digest);
 RETURN result||jsonb_build_object('reviewDigest',encode(sha256(convert_to(result::text,'UTF8')),'hex'));
END $review$;
REVOKE ALL ON FUNCTION public.g17_hr_finance_review(uuid,uuid,text,uuid,uuid,date,bigint,text,text) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.g17_hr_finance_review(uuid,uuid,text,uuid,uuid,date,bigint,text,text) TO ozzyl_hr_payroll_writer;

