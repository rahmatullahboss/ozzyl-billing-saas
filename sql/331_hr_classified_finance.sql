CREATE OR REPLACE FUNCTION g17_all_account_mapping_put(p_shop uuid,p_request uuid,p_expected bigint,p_slots jsonb)
 RETURNS SETOF gl_payment_mapping_revisions
 LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $put$
DECLARE
 v_actor uuid; v_current public.gl_payment_mapping_revisions%ROWTYPE;
 v_old public.gl_payment_mapping_revisions%ROWTYPE; v_account public.gl_chart_accounts%ROWTYPE;
 v_new_key text; v_slot record; v_ids uuid[]:=ARRAY[]::uuid[]; v_id uuid; v_revision bigint;
BEGIN
 IF NOT public.g17_chart_owner_authorized(p_shop) THEN
   RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501';
 END IF;
 IF p_request IS NULL OR p_expected IS NULL OR p_expected NOT BETWEEN 0 AND 9007199254740990
    OR p_slots IS NULL OR jsonb_typeof(p_slots)<>'object'
 THEN RAISE EXCEPTION 'G17_INVALID_PAYMENT_MAPPING' USING ERRCODE='23514'; END IF;
 SELECT s.user_id INTO v_actor FROM public.sessions s
 WHERE s.token_hash=encode(sha256(convert_to(NULLIF(current_setting('app.g17_bearer_token',true),''),'UTF8')),'hex')
 AND s.expires_at>clock_timestamp();
 IF v_actor IS NULL THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('g17_payment_mapping'),hashtext(p_shop::text));
 SELECT * INTO v_current FROM public.gl_payment_mapping_revisions WHERE shop_id=p_shop ORDER BY revision DESC LIMIT 1;
 -- Old eight-slot API requests omit AP. Preserve existing Supplier AP mapping;
 -- only an explicit JSON null asks to clear it. Normalize before idempotency.
 IF p_slots ? 'SUPPLIER_AP_PAYABLE' THEN
  IF p_slots->'SUPPLIER_AP_PAYABLE'='null'::jsonb THEN
   p_slots:=p_slots-'SUPPLIER_AP_PAYABLE';
  END IF;
 ELSIF v_current.slots ? 'SUPPLIER_AP_PAYABLE' THEN
  p_slots:=p_slots||jsonb_build_object('SUPPLIER_AP_PAYABLE',
    v_current.slots->'SUPPLIER_AP_PAYABLE');
 END IF;
 FOREACH v_new_key IN ARRAY ARRAY['SUPPLIER_REFUND_RECEIVABLE','SUPPLIER_RETURN_LOSS','SUPPLIER_RETURN_GAIN','SALARY_EXPENSE','SALARY_PAYABLE','SALARY_TAX_PAYABLE','SALARY_STATUTORY_PAYABLE','SALARY_ADVANCE_RECEIVABLE'] LOOP
  IF p_slots ? v_new_key THEN
   IF p_slots->v_new_key='null'::jsonb THEN p_slots:=p_slots-v_new_key; END IF;
  ELSIF v_current.slots ? v_new_key THEN
   p_slots:=p_slots||jsonb_build_object(v_new_key,v_current.slots->v_new_key);
  END IF;
 END LOOP;
 v_revision:=COALESCE(v_current.revision,0);
 SELECT * INTO v_old FROM public.gl_payment_mapping_revisions WHERE shop_id=p_shop AND request_id=p_request;
 IF FOUND THEN
   IF v_old.revision<>v_revision OR v_old.revision<>p_expected+1 OR v_old.slots<>p_slots OR v_old.configured_by<>v_actor
   THEN RAISE EXCEPTION 'G17_PAYMENT_MAPPING_REQUEST_CONFLICT' USING ERRCODE='40001'; END IF;
   RETURN NEXT v_old; RETURN;
 END IF;
 IF v_revision<>p_expected THEN RAISE EXCEPTION 'G17_PAYMENT_MAPPING_STALE' USING ERRCODE='40001'; END IF;

 -- Lock the selected chart accounts in deterministic order; all slots optional.
 -- Empty mapping explicitly clears configuration and never posts anything.
 FOR v_slot IN SELECT key,value FROM jsonb_each(p_slots) ORDER BY value->>'accountId',key LOOP
   IF v_slot.key NOT IN ('RECEIVABLE','CASH_RECORDED_CLEARING','MANUAL_BANK_CLEARING','MANUAL_MOBILE_CLEARING','SALES_REVENUE','SALES_TAX_PAYABLE','INVENTORY_ASSET','COGS_EXPENSE','SUPPLIER_AP_PAYABLE','SUPPLIER_REFUND_RECEIVABLE','SUPPLIER_RETURN_LOSS','SUPPLIER_RETURN_GAIN','SALARY_EXPENSE','SALARY_PAYABLE','SALARY_TAX_PAYABLE','SALARY_STATUTORY_PAYABLE','SALARY_ADVANCE_RECEIVABLE')
      OR jsonb_typeof(v_slot.value)<>'object'
   THEN RAISE EXCEPTION 'G17_INVALID_PAYMENT_MAPPING_SLOT' USING ERRCODE='23514'; END IF;
   IF (SELECT count(*) FROM jsonb_object_keys(v_slot.value))<>2
      OR jsonb_typeof(v_slot.value->'accountId') IS DISTINCT FROM 'string'
      OR jsonb_typeof(v_slot.value->'accountRevision') IS DISTINCT FROM 'string'
      OR NOT COALESCE(v_slot.value->>'accountId' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',false)
      OR NOT COALESCE(v_slot.value->>'accountRevision' ~ '^[1-9][0-9]{0,15}$',false)
   THEN RAISE EXCEPTION 'G17_INVALID_PAYMENT_MAPPING_SLOT' USING ERRCODE='23514'; END IF;
   v_id:=(v_slot.value->>'accountId')::uuid;
   IF v_id=ANY(v_ids) THEN RAISE EXCEPTION 'G17_PAYMENT_MAPPING_ALIAS' USING ERRCODE='23514'; END IF;
   v_ids:=array_append(v_ids,v_id);
   SELECT * INTO v_account FROM public.gl_chart_accounts WHERE shop_id=p_shop AND id=v_id FOR SHARE;
   IF NOT FOUND OR NOT v_account.active OR v_account.kind<>(CASE v_slot.key WHEN 'SALES_REVENUE' THEN 'REVENUE' WHEN 'SALES_TAX_PAYABLE' THEN 'LIABILITY' WHEN 'SUPPLIER_AP_PAYABLE' THEN 'LIABILITY' WHEN 'COGS_EXPENSE' THEN 'EXPENSE' WHEN 'SUPPLIER_RETURN_LOSS' THEN 'EXPENSE' WHEN 'SUPPLIER_RETURN_GAIN' THEN 'REVENUE' WHEN 'SALARY_EXPENSE' THEN 'EXPENSE' WHEN 'SALARY_PAYABLE' THEN 'LIABILITY' WHEN 'SALARY_TAX_PAYABLE' THEN 'LIABILITY' WHEN 'SALARY_STATUTORY_PAYABLE' THEN 'LIABILITY' ELSE 'ASSET' END)
     OR v_account.revision::text<>v_slot.value->>'accountRevision'
   THEN RAISE EXCEPTION 'G17_PAYMENT_MAPPING_ACCOUNT_STALE_OR_INVALID' USING ERRCODE='40001'; END IF;
 END LOOP;
 IF NOT public.g17_chart_owner_authorized(p_shop) THEN
   RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501';
 END IF;
 INSERT INTO public.gl_payment_mapping_revisions(shop_id,revision,request_id,slots,configured_by)
 VALUES(p_shop,v_revision+1,p_request,p_slots,v_actor) RETURNING * INTO v_current;
 RETURN NEXT v_current;
END
$put$;
REVOKE ALL ON FUNCTION public.g17_all_account_mapping_put(uuid,uuid,bigint,jsonb) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.g17_all_account_mapping_put(uuid,uuid,bigint,jsonb) TO ozzyl_app;


-- One source-specific accounting path for classified liabilities, never a second
-- journal for a linked legacy Expense. External payments are recorded, not sent.
CREATE TABLE public.hr_classified_finance_events(
 shop_id uuid NOT NULL REFERENCES public.shops(id),
 id uuid NOT NULL,
 employee_id uuid NOT NULL,
 payroll_id uuid,
 kind text NOT NULL CHECK(kind IN ('ACCRUAL','ADVANCE_ISSUE','SALARY_PAYMENT','TAX_REMIT','STAT_REMIT','REVERSE')),
 reverses_id uuid,
 effective_day date NOT NULL,
 amount_minor bigint NOT NULL CHECK(amount_minor BETWEEN 1 AND 2000000000000),
 method text CHECK(method IN ('CASH','MANUAL_BANK','MANUAL_MOBILE')),
 reference text CHECK(length(btrim(reference)) BETWEEN 1 AND 160),
 advance_minor bigint NOT NULL DEFAULT 0 CHECK(advance_minor BETWEEN 0 AND 1000000000000),
 advance_account_id uuid,
 actor_id uuid NOT NULL,
 journal_id uuid NOT NULL,
 review_digest text NOT NULL CHECK(review_digest ~ '^[0-9a-f]{64}$'),
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 8 AND 300),
 command jsonb NOT NULL CHECK(jsonb_typeof(command)='object'),
 review_snapshot jsonb NOT NULL CHECK(jsonb_typeof(review_snapshot)='object'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(shop_id,id), UNIQUE(shop_id,journal_id), UNIQUE(shop_id,reverses_id),
 FOREIGN KEY(shop_id,employee_id) REFERENCES public.hr_employees(shop_id,id),
 FOREIGN KEY(shop_id,payroll_id) REFERENCES public.hr_payroll_revisions(shop_id,id),
 FOREIGN KEY(shop_id,reverses_id) REFERENCES public.hr_classified_finance_events(shop_id,id),
 FOREIGN KEY(shop_id,journal_id) REFERENCES public.gl_journal_entries(shop_id,id),
 CHECK((kind='REVERSE')=(reverses_id IS NOT NULL)),
 CHECK((method IS NULL)=(reference IS NULL)),
 CHECK((advance_minor=0)=(advance_account_id IS NULL))
);
CREATE UNIQUE INDEX hr_classified_accrual_once ON public.hr_classified_finance_events(shop_id,payroll_id) WHERE kind='ACCRUAL';
CREATE UNIQUE INDEX hr_classified_external_reference_once ON public.hr_classified_finance_events(shop_id,method,reference) WHERE method IS NOT NULL;
CREATE INDEX hr_classified_employee_events ON public.hr_classified_finance_events(shop_id,employee_id,effective_day,id);
CREATE INDEX hr_classified_payroll_events ON public.hr_classified_finance_events(shop_id,payroll_id,kind);
ALTER TABLE public.hr_classified_finance_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hr_classified_finance_events FORCE ROW LEVEL SECURITY;
CREATE POLICY hr_classified_owner ON public.hr_classified_finance_events TO ozzyl_owner
 USING(public.g17_chart_owner_authorized(shop_id)) WITH CHECK(public.g17_chart_owner_authorized(shop_id));
CREATE POLICY hr_classified_link_visibility ON public.hr_classified_finance_events FOR SELECT TO ozzyl_app,ozzyl_hr_payroll_writer
 USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON public.hr_classified_finance_events FROM PUBLIC,ozzyl_app,ozzyl_hr_payroll_writer;
GRANT SELECT(shop_id,id,payroll_id,kind,reverses_id) ON public.hr_classified_finance_events TO ozzyl_app,ozzyl_hr_payroll_writer;
CREATE TRIGGER hr_classified_events_immutable BEFORE UPDATE OR DELETE ON public.hr_classified_finance_events
 FOR EACH ROW EXECUTE FUNCTION public.g17_journal_immutable();
CREATE TRIGGER hr_classified_events_no_truncate BEFORE TRUNCATE ON public.hr_classified_finance_events
 FOR EACH STATEMENT EXECUTE FUNCTION public.g17_journal_immutable();

CREATE FUNCTION public.hr_classified_correction_guard() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog,public AS $guard$
BEGIN
 IF NEW.corrects_id IS NOT NULL AND EXISTS(
 SELECT 1 FROM public.hr_classified_finance_events a WHERE a.shop_id=NEW.shop_id AND a.payroll_id=NEW.corrects_id AND a.kind='ACCRUAL'
 AND NOT EXISTS(SELECT 1 FROM public.hr_classified_finance_events r WHERE r.shop_id=a.shop_id AND r.reverses_id=a.id))
 THEN RAISE EXCEPTION 'PAYROLL_CLASSIFIED_REVERSAL_REQUIRED' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $guard$;
CREATE TRIGGER hr_payroll_03_classified_correction_guard BEFORE INSERT ON public.hr_payroll_revisions
 FOR EACH ROW EXECUTE FUNCTION public.hr_classified_correction_guard();

CREATE FUNCTION public.g17_hr_finance_balances(p_shop uuid,p_employee uuid,p_payroll uuid) RETURNS jsonb
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $balance$
 WITH active AS (SELECT e.* FROM public.hr_classified_finance_events e WHERE e.shop_id=p_shop AND e.employee_id=p_employee AND e.kind<>'REVERSE'
 AND NOT EXISTS(SELECT 1 FROM public.hr_classified_finance_events r WHERE r.shop_id=e.shop_id AND r.reverses_id=e.id))
 SELECT jsonb_build_object(
 'advanceMinor',COALESCE(sum(CASE kind WHEN 'ADVANCE_ISSUE' THEN advance_minor WHEN 'ACCRUAL' THEN -advance_minor ELSE 0 END),0)::text,
 'salaryPaidMinor',COALESCE(sum(amount_minor) FILTER(WHERE payroll_id=p_payroll AND kind='SALARY_PAYMENT'),0)::text,
 'taxRemittedMinor',COALESCE(sum(amount_minor) FILTER(WHERE payroll_id=p_payroll AND kind='TAX_REMIT'),0)::text,
 'statRemittedMinor',COALESCE(sum(amount_minor) FILTER(WHERE payroll_id=p_payroll AND kind='STAT_REMIT'),0)::text,
 'accrualId',max(id::text) FILTER(WHERE payroll_id=p_payroll AND kind='ACCRUAL'))
 FROM active
$balance$;
REVOKE ALL ON FUNCTION public.g17_hr_finance_balances(uuid,uuid,uuid) FROM PUBLIC,ozzyl_app,ozzyl_hr_payroll_writer;

-- Canonical GL source and exact immutable journal receipt must agree.
CREATE FUNCTION public.g17_hr_finance_event_verified(p_shop uuid,p_event uuid) RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $verified$
 SELECT EXISTS(SELECT 1 FROM public.hr_classified_finance_events e
 JOIN public.gl_journal_entries j ON j.shop_id=e.shop_id AND j.id=e.journal_id
 JOIN public.gl_journal_source_audit a ON a.shop_id=j.shop_id AND a.journal_id=j.id
 WHERE e.shop_id=p_shop AND e.id=p_event AND j.effective_day=e.effective_day
 AND j.debit_minor=e.amount_minor AND j.credit_minor=e.amount_minor
 AND e.command=e.review_snapshot->'command' AND e.review_digest=e.review_snapshot->>'reviewDigest'
 AND e.review_digest=encode(sha256(convert_to((e.review_snapshot-'reviewDigest')::text,'UTF8')),'hex')
 AND (e.kind='REVERSE' OR j.source_digest=encode(sha256(convert_to((e.review_snapshot-'reviewDigest'-'sourceDigest')::text,'UTF8')),'hex'))
 AND j.source_kind=e.review_snapshot->>'sourceKind' AND j.source_digest=e.review_snapshot->>'sourceDigest'
 AND (SELECT jsonb_agg(value-'accountCode'-'accountName'-'accountKind' ORDER BY value->>'lineId' COLLATE "C") FROM jsonb_array_elements(j.lines))=
 (SELECT jsonb_agg(value ORDER BY value->>'lineId' COLLATE "C") FROM jsonb_array_elements(e.review_snapshot->'lines'))
 AND j.source_id=CASE WHEN e.kind='ACCRUAL' THEN e.payroll_id::text WHEN e.kind='REVERSE' THEN e.review_snapshot->>'originalJournalId' ELSE e.id::text END
 AND a.source_kind=j.source_kind AND a.source_id=j.source_id AND a.source_digest=j.source_digest AND a.actor_id=e.actor_id
 AND j.receipt_digest=encode(sha256(convert_to(jsonb_build_array('GL_DB_RECEIPT_V1',j.shop_id::text,j.source_kind,j.source_id,j.source_digest,to_char(j.effective_day,'YYYY-MM-DD'),j.fiscal_revision::text,j.mapping_revision::text,j.reverses_id::text,j.lines)::text,'UTF8')),'hex'))
$verified$;
REVOKE ALL ON FUNCTION public.g17_hr_finance_event_verified(uuid,uuid) FROM PUBLIC,ozzyl_app,ozzyl_hr_payroll_writer;

CREATE FUNCTION public.g17_hr_finance_review(p_shop uuid,p_employee uuid,p_kind text,p_payroll uuid,p_original uuid,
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
   tax:=(p.deduction_breakdown->>'taxWithholdingMinor')::bigint;stat:=(p.deduction_breakdown->>'statutoryDeductionMinor')::bigint;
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
   amount:=net+tax+stat+adv;source_kind:='HR_PAYROLL_ACCRUAL';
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

CREATE FUNCTION public.g17_hr_finance_confirm(p_shop uuid,p_employee uuid,p_kind text,p_payroll uuid,p_original uuid,
 p_day date,p_amount bigint,p_method text,p_reference text,p_request uuid,p_digest text,p_reason text,p_confirmed boolean) RETURNS jsonb
 LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $post$
DECLARE actor uuid; existing public.hr_classified_finance_events%ROWTYPE; j public.gl_journal_entries%ROWTYPE;
 v jsonb; command jsonb; source_id text; source_kind text; sid uuid;
BEGIN
 IF NOT public.g17_chart_owner_authorized(p_shop) THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 SELECT s.user_id INTO actor FROM public.sessions s WHERE s.token_hash=encode(sha256(convert_to(NULLIF(current_setting('app.g17_bearer_token',true),''),'UTF8')),'hex') AND s.expires_at>clock_timestamp();
 IF actor IS NULL OR p_request IS NULL OR p_employee IS NULL OR p_confirmed IS DISTINCT FROM true OR p_digest IS NULL OR NOT (p_digest ~ '^[0-9a-f]{64}$')
 OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 8 AND 300
 THEN RAISE EXCEPTION 'HR_FINANCE_EXPLICIT_REVIEW_REQUIRED' USING ERRCODE='23514'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext(p_shop::text),hashtext(p_employee::text));
 command:=jsonb_build_object('employeeId',p_employee,'kind',p_kind,'payrollId',p_payroll,'originalEventId',p_original,
 'effectiveDay',to_char(p_day,'YYYY-MM-DD'),'amountMinor',p_amount,'method',p_method,'reference',p_reference);
 SELECT * INTO existing FROM public.hr_classified_finance_events WHERE shop_id=p_shop AND id=p_request;
 IF existing.id IS NOT NULL THEN
  IF existing.command IS DISTINCT FROM command OR existing.actor_id<>actor OR existing.review_digest<>p_digest OR existing.reason<>btrim(p_reason)
  OR NOT public.g17_hr_finance_event_verified(p_shop,existing.id)
  THEN RAISE EXCEPTION 'HR_FINANCE_REQUEST_CONFLICT' USING ERRCODE='40001'; END IF;
  SELECT * INTO j FROM public.gl_journal_entries WHERE shop_id=p_shop AND id=existing.journal_id;
  RETURN jsonb_build_object('shopId',p_shop,'eventId',existing.id,'journalId',j.id,'receiptDigest',j.receipt_digest,'reviewDigest',p_digest,'exactReplay',true,'moneyMovement',false);
 END IF;
 v:=public.g17_hr_finance_review(p_shop,p_employee,p_kind,p_payroll,p_original,p_day,p_amount,p_method,p_reference);
 IF v->>'reviewDigest' IS DISTINCT FROM p_digest OR v->'command' IS DISTINCT FROM command THEN RAISE EXCEPTION 'HR_FINANCE_REVIEW_STALE' USING ERRCODE='40001'; END IF;
 source_kind:=v->>'sourceKind';
 source_id:=CASE p_kind WHEN 'ACCRUAL' THEN p_payroll::text WHEN 'REVERSE' THEN v->>'originalJournalId' ELSE p_request::text END;
 sid:=gen_random_uuid();
 INSERT INTO public.gl_journal_entries(shop_id,id,effective_day,source_kind,source_id,source_digest,fiscal_revision,mapping_revision,reverses_id,lines,debit_minor,credit_minor,receipt_digest)
 VALUES(p_shop,sid,p_day,source_kind,source_id,v->>'sourceDigest',(v->>'fiscalRevision')::bigint,(v->>'mappingRevision')::bigint,(v->>'originalJournalId')::uuid,v->'lines',1,1,repeat('0',64)) RETURNING * INTO j;
 IF j.debit_minor<>(v->>'amountMinor')::bigint OR j.credit_minor<>j.debit_minor THEN RAISE EXCEPTION 'HR_FINANCE_JOURNAL_AMOUNT_CONFLICT' USING ERRCODE='23514'; END IF;
 INSERT INTO public.gl_journal_source_audit(shop_id,journal_id,source_kind,source_id,source_digest,actor_id) VALUES(p_shop,j.id,j.source_kind,j.source_id,j.source_digest,actor);
 INSERT INTO public.hr_classified_finance_events(shop_id,id,employee_id,payroll_id,kind,reverses_id,effective_day,amount_minor,method,reference,advance_minor,advance_account_id,actor_id,journal_id,review_digest,reason,command,review_snapshot)
 VALUES(p_shop,p_request,p_employee,p_payroll,p_kind,p_original,p_day,j.debit_minor,p_method,p_reference,(v->>'advanceMinor')::bigint,(v->>'advanceAccountId')::uuid,actor,j.id,p_digest,btrim(p_reason),command,v);
 IF NOT public.g17_chart_owner_authorized(p_shop) OR NOT public.g17_hr_finance_event_verified(p_shop,p_request) THEN RAISE EXCEPTION 'HR_FINANCE_RECEIPT_UNVERIFIED' USING ERRCODE='40001'; END IF;
 RETURN jsonb_build_object('shopId',p_shop,'eventId',p_request,'journalId',j.id,'receiptDigest',j.receipt_digest,'reviewDigest',p_digest,'exactReplay',false,'moneyMovement',false);
END $post$;
REVOKE ALL ON FUNCTION public.g17_hr_finance_confirm(uuid,uuid,text,uuid,uuid,date,bigint,text,text,uuid,text,text,boolean) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.g17_hr_finance_confirm(uuid,uuid,text,uuid,uuid,date,bigint,text,text,uuid,text,text,boolean) TO ozzyl_hr_payroll_writer;

CREATE FUNCTION public.g17_hr_finance_snapshot(p_shop uuid,p_employee uuid,p_payroll uuid) RETURNS jsonb
 LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $read$
DECLARE rows jsonb; n int;
BEGIN
 IF NOT public.g17_chart_owner_authorized(p_shop) THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext(p_shop::text),hashtext(p_employee::text));
 IF NOT EXISTS(SELECT 1 FROM public.hr_employees WHERE shop_id=p_shop AND id=p_employee)
 OR (p_payroll IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.hr_payroll_revisions WHERE shop_id=p_shop AND id=p_payroll AND employee_id=p_employee))
 THEN RAISE EXCEPTION 'HR_FINANCE_SOURCE_NOT_FOUND' USING ERRCODE='23514'; END IF;
 SELECT COALESCE(jsonb_agg(jsonb_build_object('id',e.id,'kind',e.kind,'payrollId',e.payroll_id,'reversesId',e.reverses_id,
 'effectiveDay',to_char(e.effective_day,'YYYY-MM-DD'),'amountMinor',e.amount_minor::text,'method',e.method,'reference',e.reference,
 'journalId',e.journal_id,'reason',e.reason,'reversed',EXISTS(SELECT 1 FROM public.hr_classified_finance_events r WHERE r.shop_id=p_shop AND r.reverses_id=e.id))
 ORDER BY e.effective_day DESC,e.created_at DESC,e.id),'[]'::jsonb),count(*) INTO rows,n
 FROM (SELECT * FROM public.hr_classified_finance_events WHERE shop_id=p_shop AND employee_id=p_employee AND (payroll_id IS NULL OR payroll_id=p_payroll)
 ORDER BY effective_day DESC,created_at DESC,id LIMIT 101) e;
 IF n>100 THEN RAISE EXCEPTION 'HR_FINANCE_HISTORY_LIMIT' USING ERRCODE='23514'; END IF;
 RETURN jsonb_build_object('shopId',p_shop,'employeeId',p_employee,'payrollId',p_payroll,'balances',public.g17_hr_finance_balances(p_shop,p_employee,p_payroll),'events',rows,'moneyMovement',false,'statutoryCertified',false);
END $read$;
REVOKE ALL ON FUNCTION public.g17_hr_finance_snapshot(uuid,uuid,uuid) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.g17_hr_finance_snapshot(uuid,uuid,uuid) TO ozzyl_hr_payroll_writer;
-- Preserve the opening cutoff for all new accounting sources.
CREATE FUNCTION public.g17_hr_classified_opening_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $guard$
BEGIN
 IF EXISTS(SELECT 1 FROM public.hr_classified_finance_events WHERE shop_id=NEW.shop_id AND effective_day<NEW.opening_date)
 THEN RAISE EXCEPTION 'HR_FINANCE_OPENING_OVERLAP' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $guard$;
CREATE TRIGGER hr_classified_opening_guard BEFORE INSERT OR UPDATE ON public.gl_opening_drafts FOR EACH ROW EXECUTE FUNCTION public.g17_hr_classified_opening_guard();
REVOKE ALL ON FUNCTION public.g17_hr_classified_opening_guard() FROM PUBLIC,ozzyl_app,ozzyl_hr_payroll_writer;
