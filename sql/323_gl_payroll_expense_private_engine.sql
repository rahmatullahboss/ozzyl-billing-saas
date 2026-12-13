-- GL05 / HR01: payroll expense and settlement journal engine, existing account mapping extended.
-- No app EXECUTE for posting or automatic merchant posting.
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
 FOREACH v_new_key IN ARRAY ARRAY['SUPPLIER_REFUND_RECEIVABLE','SUPPLIER_RETURN_LOSS','SUPPLIER_RETURN_GAIN','SALARY_EXPENSE','SALARY_PAYABLE'] LOOP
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
   IF v_slot.key NOT IN ('RECEIVABLE','CASH_RECORDED_CLEARING','MANUAL_BANK_CLEARING','MANUAL_MOBILE_CLEARING','SALES_REVENUE','SALES_TAX_PAYABLE','INVENTORY_ASSET','COGS_EXPENSE','SUPPLIER_AP_PAYABLE','SUPPLIER_REFUND_RECEIVABLE','SUPPLIER_RETURN_LOSS','SUPPLIER_RETURN_GAIN','SALARY_EXPENSE','SALARY_PAYABLE')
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
   IF NOT FOUND OR NOT v_account.active OR v_account.kind<>(CASE v_slot.key WHEN 'SALES_REVENUE' THEN 'REVENUE' WHEN 'SALES_TAX_PAYABLE' THEN 'LIABILITY' WHEN 'SUPPLIER_AP_PAYABLE' THEN 'LIABILITY' WHEN 'COGS_EXPENSE' THEN 'EXPENSE' WHEN 'SUPPLIER_RETURN_LOSS' THEN 'EXPENSE' WHEN 'SUPPLIER_RETURN_GAIN' THEN 'REVENUE' WHEN 'SALARY_EXPENSE' THEN 'EXPENSE' WHEN 'SALARY_PAYABLE' THEN 'LIABILITY' ELSE 'ASSET' END)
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

CREATE FUNCTION public.g17_payroll_expense_journal_valid(
 p_shop uuid,p_id uuid,p_kind text,p_source text,p_digest text,p_amount bigint
) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT EXISTS(SELECT 1 FROM public.gl_journal_entries j
 JOIN public.gl_journal_source_audit a ON a.shop_id=j.shop_id AND a.journal_id=j.id
 WHERE j.shop_id=p_shop AND j.id=p_id AND j.source_kind=p_kind AND j.source_id=p_source
 AND j.source_digest=p_digest AND a.source_kind=p_kind AND a.source_id=p_source AND a.source_digest=p_digest
 AND j.debit_minor=p_amount AND j.credit_minor=p_amount AND j.reverses_id IS NULL
 AND NOT EXISTS(SELECT 1 FROM public.gl_journal_entries r WHERE r.shop_id=p_shop AND r.reverses_id=j.id)
 AND j.receipt_digest=encode(sha256(convert_to(jsonb_build_array('GL_DB_RECEIPT_V1',
 j.shop_id::text,j.source_kind,j.source_id,j.source_digest,to_char(j.effective_day,'YYYY-MM-DD'),
 j.fiscal_revision::text,j.mapping_revision::text,j.reverses_id::text,j.lines)::text,'UTF8')),'hex'))
$$;
REVOKE ALL ON FUNCTION public.g17_payroll_expense_journal_valid(uuid,uuid,text,text,text,bigint) FROM PUBLIC,ozzyl_app;

CREATE FUNCTION public.g17_post_payroll_expense_engine(
 p_shop uuid,p_expense uuid,p_payment uuid,p_expense_account uuid,p_expense_revision bigint,
 p_payable_account uuid,p_payable_revision bigint
) RETURNS TABLE(journal_id uuid,receipt_digest text,exact_replay boolean)
 LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE
 actor uuid; l public.hr_payroll_expense_links%ROWTYPE;
 p public.hr_payroll_revisions%ROWTYPE; e public.expenses%ROWTYPE;
 ep public.expense_payments%ROWTYPE; prev public.gl_journal_entries%ROWTYPE;
 origin public.gl_journal_entries%ROWTYPE; created public.gl_journal_entries%ROWTYPE;
 fiscal public.gl_fiscal_policies%ROWTYPE; mapping public.gl_payment_mapping_revisions%ROWTYPE;
 debit_account public.gl_chart_accounts%ROWTYPE; credit_account public.gl_chart_accounts%ROWTYPE;
 debit_id uuid; credit_id uuid; debit_rev bigint; credit_rev bigint;
 expense_digest text; digest text; v_kind text; v_source text;
 day date; amount bigint; mapping_rev bigint; slot jsonb; payable_line jsonb; expense_line jsonb;
 posted numeric; lines jsonb; prior_payment record; prior_digest text; prior_mapping jsonb; prior_slot jsonb;
BEGIN
 IF p_shop IS NULL OR p_expense IS NULL OR NOT public.g17_chart_owner_authorized(p_shop) THEN
 RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 SELECT user_id INTO actor FROM public.sessions WHERE
 token_hash=encode(sha256(convert_to(NULLIF(current_setting('app.g17_bearer_token',true),''),'UTF8')),'hex')
 AND expires_at>clock_timestamp();
 IF actor IS NULL THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 IF (p_payment IS NULL AND (p_expense_account IS NULL OR p_payable_account IS NULL OR
 p_expense_revision IS NULL OR p_payable_revision IS NULL OR p_expense_revision<1 OR p_payable_revision<1))
 OR (p_payment IS NOT NULL AND (p_expense_account IS NOT NULL OR p_payable_account IS NOT NULL OR
 p_expense_revision IS NOT NULL OR p_payable_revision IS NOT NULL)) THEN
 RAISE EXCEPTION 'GL_PAYROLL_ACCOUNT_SELECTION_INVALID' USING ERRCODE='23514'; END IF;
 -- Serialize with canonical expense payment and link operations.
 SELECT * INTO e FROM public.expenses WHERE shop_id=p_shop AND id=p_expense FOR UPDATE;
 SELECT * INTO l FROM public.hr_payroll_expense_links WHERE shop_id=p_shop AND expense_id=p_expense;
 SELECT * INTO p FROM public.hr_payroll_revisions WHERE shop_id=p_shop AND id=l.payroll_id;
 IF e.id IS NULL OR l.payroll_id IS NULL OR p.id IS NULL OR p.status<>'APPROVED'
 OR e.status<>'ACTIVE' OR e.amount_minor<>p.base_minor+p.earnings_minor-p.deductions_minor
 OR e.paid_to IS DISTINCT FROM p.employee_name OR date_trunc('month',e.spent_on)::date<>p.period
 OR e.spent_on>(e.created_at AT TIME ZONE 'Asia/Dhaka')::date
 OR e.created_at>clock_timestamp()
 OR (p.deductions_minor=0 AND l.deduction_treatment<>'NONE')
 OR (p.deductions_minor>0 AND l.deduction_treatment<>'NON_PAYABLE_REDUCTION')
 OR e.paid_minor<>(SELECT COALESCE(sum(amount_minor),0) FROM public.expense_payments WHERE shop_id=p_shop AND expense_id=p_expense)
 THEN RAISE EXCEPTION 'GL_PAYROLL_SOURCE_NOT_RECONCILED' USING ERRCODE='23514'; END IF;
 expense_digest:=encode(sha256(convert_to(jsonb_build_array('GL_DB_PAYROLL_EXPENSE_V1',
 p_shop::text,e.id::text,p.id::text,p.employee_id::text,p.revision::text,p.base_minor::text,
 p.earnings_minor::text,p.deductions_minor::text,l.deduction_treatment,l.review_reason,l.actor_snapshot::text,
 e.category_id::text,e.paid_to,e.amount_minor::text,to_char(e.spent_on,'YYYY-MM-DD'),
 to_char(e.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'))::text,'UTF8')),'hex');
 IF p_payment IS NULL THEN
 v_kind:='EXPENSE_RECORDED';v_source:=e.id::text;digest:=expense_digest;day:=e.spent_on;amount:=e.amount_minor;
 debit_id:=p_expense_account;debit_rev:=p_expense_revision;credit_id:=p_payable_account;credit_rev:=p_payable_revision;
 ELSE
 SELECT * INTO ep FROM public.expense_payments WHERE shop_id=p_shop AND expense_id=p_expense AND id=p_payment FOR SHARE;
 IF ep.id IS NULL OR ep.amount_minor<=0 OR ep.paid_on<e.spent_on
 OR ep.paid_on>(ep.created_at AT TIME ZONE 'Asia/Dhaka')::date OR ep.created_at>clock_timestamp()
 OR ep.method NOT IN ('CASH','MANUAL_BANK','MANUAL_MOBILE')
 OR (ep.method<>'CASH' AND length(btrim(COALESCE(ep.reference,'')))=0)
 THEN RAISE EXCEPTION 'GL_PAYROLL_PAYMENT_NOT_ELIGIBLE' USING ERRCODE='23514'; END IF;
 SELECT * INTO origin FROM public.gl_journal_entries j WHERE j.shop_id=p_shop AND j.source_kind='EXPENSE_RECORDED' AND j.source_id=e.id::text;
 IF origin.id IS NULL OR NOT public.g17_payroll_expense_journal_valid(p_shop,origin.id,'EXPENSE_RECORDED',e.id::text,expense_digest,e.amount_minor)
 OR origin.effective_day<>e.spent_on OR jsonb_array_length(origin.lines)<>2
 THEN RAISE EXCEPTION 'GL_PAYROLL_ORIGINAL_JOURNAL_REQUIRED' USING ERRCODE='40001'; END IF;
 SELECT value INTO payable_line FROM jsonb_array_elements(origin.lines) WHERE value->>'lineId'='salary-payable' AND value->>'side'='CREDIT' AND value->>'accountKind'='LIABILITY' AND value->>'amountMinor'=e.amount_minor::text;
 SELECT value INTO expense_line FROM jsonb_array_elements(origin.lines) WHERE value->>'lineId'='salary-expense' AND value->>'side'='DEBIT' AND value->>'accountKind'='EXPENSE' AND value->>'amountMinor'=e.amount_minor::text;
 SELECT m.slots INTO prior_mapping FROM public.gl_payment_mapping_revisions m WHERE m.shop_id=p_shop AND m.revision=origin.mapping_revision;
 IF payable_line IS NULL OR expense_line IS NULL
 OR prior_mapping->'SALARY_EXPENSE' IS DISTINCT FROM jsonb_build_object('accountId',expense_line->>'accountId','accountRevision',expense_line->>'accountRevision')
 OR prior_mapping->'SALARY_PAYABLE' IS DISTINCT FROM jsonb_build_object('accountId',payable_line->>'accountId','accountRevision',payable_line->>'accountRevision')
 THEN RAISE EXCEPTION 'GL_PAYROLL_ORIGINAL_ACCOUNT_MISMATCH' USING ERRCODE='40001'; END IF;
 debit_id:=(payable_line->>'accountId')::uuid;
 v_kind:='EXPENSE_PAYMENT_RECORDED';v_source:=ep.id::text;day:=ep.paid_on;amount:=ep.amount_minor;
 digest:=encode(sha256(convert_to(jsonb_build_array('GL_DB_PAYROLL_PAYMENT_V1',
 p_shop::text,ep.id::text,e.id::text,origin.receipt_digest,ep.amount_minor::text,ep.method,ep.reference,
 ep.recorded_by::text,to_char(ep.paid_on,'YYYY-MM-DD'),
 to_char(ep.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'))::text,'UTF8')),'hex');
 END IF;
 -- One source ID and exact evidence on replay; never post a second expense/payment.
 SELECT * INTO prev FROM public.gl_journal_entries j WHERE j.shop_id=p_shop AND j.source_kind=v_kind AND j.source_id=v_source;
 IF prev.id IS NOT NULL THEN
 IF p_payment IS NOT NULL THEN
 SELECT m.slots INTO prior_mapping FROM public.gl_payment_mapping_revisions m WHERE m.shop_id=p_shop AND m.revision=prev.mapping_revision;
 prior_slot:=prior_mapping->(CASE ep.method WHEN 'CASH' THEN 'CASH_RECORDED_CLEARING' WHEN 'MANUAL_BANK' THEN 'MANUAL_BANK_CLEARING' ELSE 'MANUAL_MOBILE_CLEARING' END);
 IF prior_slot IS NULL OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(prev.lines) x WHERE x->>'lineId'='recorded-clearing' AND x->>'side'='CREDIT' AND x->>'accountKind'='ASSET' AND x->>'accountId'=prior_slot->>'accountId' AND x->>'accountRevision'=prior_slot->>'accountRevision' AND x->>'amountMinor'=amount::text)
 THEN RAISE EXCEPTION 'GL_PAYROLL_SOURCE_CONFLICT' USING ERRCODE='40001'; END IF;
 ELSE
 SELECT m.slots INTO prior_mapping FROM public.gl_payment_mapping_revisions m WHERE m.shop_id=p_shop AND m.revision=prev.mapping_revision;
 IF prior_mapping->'SALARY_EXPENSE' IS DISTINCT FROM jsonb_build_object('accountId',debit_id::text,'accountRevision',debit_rev::text)
 OR prior_mapping->'SALARY_PAYABLE' IS DISTINCT FROM jsonb_build_object('accountId',credit_id::text,'accountRevision',credit_rev::text)
 THEN RAISE EXCEPTION 'GL_PAYROLL_SOURCE_CONFLICT' USING ERRCODE='40001'; END IF;
 END IF;
 IF NOT public.g17_payroll_expense_journal_valid(p_shop,prev.id,v_kind,v_source,digest,amount)
 OR prev.effective_day<>day OR jsonb_array_length(prev.lines)<>2
 OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(prev.lines) x WHERE x->>'lineId'=(CASE WHEN p_payment IS NULL THEN 'salary-expense' ELSE 'salary-payable' END) AND x->>'accountKind'=(CASE WHEN p_payment IS NULL THEN 'EXPENSE' ELSE 'LIABILITY' END) AND x->>'side'='DEBIT' AND x->>'accountId'=debit_id::text AND x->>'amountMinor'=amount::text
 AND (p_payment IS NOT NULL OR x->>'accountRevision'=debit_rev::text))
 OR (p_payment IS NULL AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(prev.lines) x WHERE x->>'lineId'='salary-payable' AND x->>'accountKind'='LIABILITY' AND x->>'side'='CREDIT' AND x->>'accountId'=credit_id::text AND x->>'accountRevision'=credit_rev::text AND x->>'amountMinor'=amount::text))
 THEN RAISE EXCEPTION 'GL_PAYROLL_SOURCE_CONFLICT' USING ERRCODE='40001'; END IF;
 journal_id:=prev.id;receipt_digest:=prev.receipt_digest;exact_replay:=true;RETURN NEXT;RETURN;
 END IF;
 IF p_payment IS NOT NULL THEN
 -- Only payments of the same expense can consume the original salary liability.
 posted:=0;
 FOR prior_payment IN
 SELECT x.id,x.amount_minor,x.method,x.reference,x.paid_on,x.created_at,x.recorded_by,
 j.id AS jid,j.mapping_revision,j.lines,j.effective_day
 FROM public.expense_payments x JOIN public.gl_journal_entries j
 ON j.shop_id=x.shop_id AND j.source_kind='EXPENSE_PAYMENT_RECORDED' AND j.source_id=x.id::text
 WHERE x.shop_id=p_shop AND x.expense_id=p_expense ORDER BY x.id
 LOOP
 prior_digest:=encode(sha256(convert_to(jsonb_build_array('GL_DB_PAYROLL_PAYMENT_V1',
 p_shop::text,prior_payment.id::text,e.id::text,origin.receipt_digest,prior_payment.amount_minor::text,
 prior_payment.method,prior_payment.reference,prior_payment.recorded_by::text,to_char(prior_payment.paid_on,'YYYY-MM-DD'),
 to_char(prior_payment.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'))::text,'UTF8')),'hex');
 SELECT m.slots INTO prior_mapping FROM public.gl_payment_mapping_revisions m
 WHERE m.shop_id=p_shop AND m.revision=prior_payment.mapping_revision;
 prior_slot:=prior_mapping->(CASE prior_payment.method WHEN 'CASH' THEN 'CASH_RECORDED_CLEARING' WHEN 'MANUAL_BANK' THEN 'MANUAL_BANK_CLEARING' ELSE 'MANUAL_MOBILE_CLEARING' END);
 IF NOT public.g17_payroll_expense_journal_valid(p_shop,prior_payment.jid,'EXPENSE_PAYMENT_RECORDED',prior_payment.id::text,prior_digest,prior_payment.amount_minor)
 OR prior_payment.effective_day<>prior_payment.paid_on OR jsonb_array_length(prior_payment.lines)<>2 OR prior_slot IS NULL
 OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(prior_payment.lines) x WHERE x->>'lineId'='salary-payable' AND x->>'side'='DEBIT' AND x->>'accountKind'='LIABILITY' AND x->>'accountId'=debit_id::text AND x->>'amountMinor'=prior_payment.amount_minor::text)
 OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(prior_payment.lines) x WHERE x->>'lineId'='recorded-clearing' AND x->>'side'='CREDIT' AND x->>'accountKind'='ASSET' AND x->>'accountId'=prior_slot->>'accountId' AND x->>'accountRevision'=prior_slot->>'accountRevision' AND x->>'amountMinor'=prior_payment.amount_minor::text)
 THEN RAISE EXCEPTION 'GL_PAYROLL_PRIOR_SETTLEMENT_CONFLICT' USING ERRCODE='40001'; END IF;
 posted:=posted+prior_payment.amount_minor;
 END LOOP;
 IF posted+amount>e.paid_minor OR posted+amount>origin.credit_minor THEN
 RAISE EXCEPTION 'GL_PAYROLL_SETTLEMENT_EXCEEDS_SOURCE' USING ERRCODE='23514'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('g17_payment_mapping'),hashtext(p_shop::text));
 SELECT * INTO mapping FROM public.gl_payment_mapping_revisions WHERE shop_id=p_shop ORDER BY revision DESC LIMIT 1 FOR SHARE;
 slot:=mapping.slots->(CASE ep.method WHEN 'CASH' THEN 'CASH_RECORDED_CLEARING' WHEN 'MANUAL_BANK' THEN 'MANUAL_BANK_CLEARING' ELSE 'MANUAL_MOBILE_CLEARING' END);
 IF slot IS NULL OR jsonb_typeof(slot)<>'object' OR NOT COALESCE(slot->>'accountRevision' ~ '^[1-9][0-9]{0,15}$',false)
 OR NOT COALESCE(slot->>'accountId' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',false)
 THEN RAISE EXCEPTION 'GL_PAYROLL_CLEARING_MAPPING_REQUIRED' USING ERRCODE='40001'; END IF;
 credit_id:=(slot->>'accountId')::uuid;credit_rev:=(slot->>'accountRevision')::bigint;mapping_rev:=mapping.revision;
 END IF;
 IF p_payment IS NULL THEN
 PERFORM pg_advisory_xact_lock(hashtext('g17_payment_mapping'),hashtext(p_shop::text));
 SELECT * INTO mapping FROM public.gl_payment_mapping_revisions WHERE shop_id=p_shop ORDER BY revision DESC LIMIT 1 FOR SHARE;
 IF mapping.slots->'SALARY_EXPENSE' IS DISTINCT FROM jsonb_build_object('accountId',debit_id::text,'accountRevision',debit_rev::text)
 OR mapping.slots->'SALARY_PAYABLE' IS DISTINCT FROM jsonb_build_object('accountId',credit_id::text,'accountRevision',credit_rev::text)
 THEN RAISE EXCEPTION 'GL_PAYROLL_SALARY_MAPPING_REQUIRED' USING ERRCODE='40001'; END IF;
 mapping_rev:=mapping.revision;
 END IF;
 IF debit_id=credit_id THEN RAISE EXCEPTION 'GL_PAYROLL_ACCOUNT_ALIAS' USING ERRCODE='23514'; END IF;
 -- Journal trigger also checks active account revisions and locks in canonical order.
 PERFORM 1 FROM public.gl_chart_accounts WHERE shop_id=p_shop AND id IN(debit_id,credit_id) ORDER BY id FOR SHARE;
 SELECT * INTO debit_account FROM public.gl_chart_accounts WHERE shop_id=p_shop AND id=debit_id;
 SELECT * INTO credit_account FROM public.gl_chart_accounts WHERE shop_id=p_shop AND id=credit_id;
 IF debit_account.id IS NULL OR credit_account.id IS NULL OR NOT debit_account.active OR NOT credit_account.active
 OR debit_account.kind<>(CASE WHEN p_payment IS NULL THEN 'EXPENSE' ELSE 'LIABILITY' END)
 OR credit_account.kind<>(CASE WHEN p_payment IS NULL THEN 'LIABILITY' ELSE 'ASSET' END)
 OR (p_payment IS NULL AND debit_account.revision<>debit_rev) OR credit_account.revision<>credit_rev
 THEN RAISE EXCEPTION 'GL_PAYROLL_ACCOUNT_STALE_OR_INVALID' USING ERRCODE='40001'; END IF;
 SELECT * INTO fiscal FROM public.gl_fiscal_policies WHERE shop_id=p_shop FOR SHARE;
 IF fiscal.shop_id IS NULL THEN RAISE EXCEPTION 'GL_PAYROLL_FISCAL_REQUIRED' USING ERRCODE='40001'; END IF;
 lines:=jsonb_build_array(
 jsonb_build_object('lineId',CASE WHEN p_payment IS NULL THEN 'salary-expense' ELSE 'salary-payable' END,
 'accountId',debit_id::text,'accountRevision',debit_account.revision::text,'side','DEBIT','amountMinor',amount::text),
 jsonb_build_object('lineId',CASE WHEN p_payment IS NULL THEN 'salary-payable' ELSE 'recorded-clearing' END,
 'accountId',credit_id::text,'accountRevision',credit_account.revision::text,'side','CREDIT','amountMinor',amount::text));
 IF NOT public.g17_chart_owner_authorized(p_shop) THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 INSERT INTO public.gl_journal_entries(shop_id,id,effective_day,source_kind,source_id,source_digest,fiscal_revision,mapping_revision,lines,debit_minor,credit_minor,receipt_digest)
 VALUES(p_shop,gen_random_uuid(),day,v_kind,v_source,digest,fiscal.revision,mapping_rev,lines,1,1,repeat('0',64)) RETURNING * INTO created;
 INSERT INTO public.gl_journal_source_audit(shop_id,journal_id,source_kind,source_id,source_digest,actor_id)
 VALUES(p_shop,created.id,v_kind,v_source,digest,actor);
 journal_id:=created.id;receipt_digest:=created.receipt_digest;exact_replay:=false;RETURN NEXT;
END $$;
REVOKE ALL ON FUNCTION public.g17_post_payroll_expense_engine(uuid,uuid,uuid,uuid,bigint,uuid,bigint) FROM PUBLIC,ozzyl_app;
