-- Full cancellation of a legacy linked payroll, including partial/unpaid cases
-- with posted GL accrual and complete receipt-backed return of every recorded payment.
-- Historical source rows remain immutable. No synthetic payment or external money transfer.
ALTER TABLE public.hr_legacy_payroll_reversals ADD COLUMN returned_minor bigint
 GENERATED ALWAYS AS (COALESCE((review_snapshot->>'returnedMinor')::bigint,amount_minor)) STORED;
ALTER TABLE public.hr_legacy_payroll_reversals ADD CONSTRAINT hr_legacy_returned_bound CHECK(returned_minor BETWEEN 0 AND amount_minor);
CREATE POLICY hr_legacy_reversal_status_scope ON public.hr_legacy_payroll_reversals FOR SELECT TO ozzyl_app,ozzyl_hr_payroll_writer
 USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
GRANT SELECT(shop_id,payroll_id,expense_id) ON public.hr_legacy_payroll_reversals TO ozzyl_app,ozzyl_hr_payroll_writer;
CREATE OR REPLACE FUNCTION public.g17_hr_legacy_reversal_review(p_shop uuid,p_payroll uuid,p_day date,p_returns jsonb)
 RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $review$
DECLARE p public.hr_payroll_revisions%ROWTYPE; e public.expenses%ROWTYPE; ep public.expense_payments%ROWTYPE;
 f public.gl_fiscal_policies%ROWTYPE; pr public.gl_accounting_periods%ROWTYPE; opening public.gl_opening_drafts%ROWTYPE;
 v jsonb; evidence jsonb; normalized jsonb:='[]'::jsonb; sources jsonb:='[]'::jsonb; result jsonb;
 n int; paid_sum numeric:=0;
BEGIN
 IF NOT public.g17_chart_owner_authorized(p_shop) THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501';END IF;
 IF p_payroll IS NULL OR p_day IS NULL OR p_day>(clock_timestamp() AT TIME ZONE 'Asia/Dhaka')::date
 OR jsonb_typeof(p_returns) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'HR_LEGACY_REVERSAL_INPUT' USING ERRCODE='23514';END IF;
 IF jsonb_array_length(p_returns) NOT BETWEEN 0 AND 100 THEN RAISE EXCEPTION 'HR_LEGACY_RETURN_LIMIT' USING ERRCODE='23514';END IF;
 SELECT * INTO p FROM public.hr_payroll_revisions WHERE shop_id=p_shop AND id=p_payroll;
 IF p.id IS NULL THEN RAISE EXCEPTION 'HR_LEGACY_SOURCE_MISSING' USING ERRCODE='23514';END IF;
 PERFORM pg_advisory_xact_lock(hashtext(p_shop::text),hashtext(p.employee_id::text));
 SELECT x.* INTO e FROM public.expenses x JOIN public.hr_payroll_expense_links l ON l.shop_id=x.shop_id AND l.expense_id=x.id
 WHERE l.shop_id=p_shop AND l.payroll_id=p_payroll FOR UPDATE OF x;
 IF p.status<>'APPROVED' OR e.id IS NULL OR e.status<>'ACTIVE' OR e.amount_minor<=0 OR e.paid_minor<0 OR e.paid_minor>e.amount_minor OR p_day<e.spent_on
 OR EXISTS(SELECT 1 FROM public.hr_legacy_payroll_reversals WHERE shop_id=p_shop AND payroll_id=p_payroll)
 THEN RAISE EXCEPTION 'HR_LEGACY_FULL_PAID_SOURCE_REQUIRED' USING ERRCODE='23514';END IF;
 SELECT count(*) INTO n FROM public.expense_payments WHERE shop_id=p_shop AND expense_id=e.id;
 IF n<>jsonb_array_length(p_returns) THEN RAISE EXCEPTION 'HR_LEGACY_RETURN_COVERAGE' USING ERRCODE='23514';END IF;
 FOR ep IN SELECT * FROM public.expense_payments WHERE shop_id=p_shop AND expense_id=e.id ORDER BY id FOR SHARE LOOP
  SELECT count(*) INTO n FROM jsonb_array_elements(p_returns) x WHERE x->>'paymentId'=ep.id::text;
  IF n<>1 THEN RAISE EXCEPTION 'HR_LEGACY_RETURN_COVERAGE' USING ERRCODE='23514';END IF;
  SELECT x INTO evidence FROM jsonb_array_elements(p_returns) x WHERE x->>'paymentId'=ep.id::text;
  IF jsonb_typeof(evidence) IS DISTINCT FROM 'object' OR evidence->>'method' IS DISTINCT FROM ep.method
  OR jsonb_typeof(evidence->'reference') IS DISTINCT FROM 'string' OR length(btrim(evidence->>'reference')) NOT BETWEEN 1 AND 160
  OR evidence->>'reference'<>btrim(evidence->>'reference') OR evidence->>'reference'=COALESCE(ep.reference,'')
  OR evidence->>'amountMinor' IS DISTINCT FROM ep.amount_minor::text OR p_day<ep.paid_on
  THEN RAISE EXCEPTION 'HR_LEGACY_RETURN_EVIDENCE_INVALID' USING ERRCODE='23514';END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(normalized) x WHERE x->>'method'=ep.method AND x->>'reference'=evidence->>'reference')
  OR EXISTS(SELECT 1 FROM public.hr_legacy_payroll_reversals r CROSS JOIN LATERAL jsonb_array_elements(r.review_snapshot->'returns') x
   WHERE r.shop_id=p_shop AND x->>'method'=ep.method AND x->>'reference'=evidence->>'reference')
  THEN RAISE EXCEPTION 'HR_LEGACY_RETURN_REFERENCE_DUPLICATE' USING ERRCODE='23505';END IF;
  normalized:=normalized||jsonb_build_array(jsonb_build_object('paymentId',ep.id,'method',ep.method,'reference',evidence->>'reference','amountMinor',ep.amount_minor::text));
  v:=public.g17_payroll_gl_review(p_shop,p_payroll,ep.id);
  IF v->>'status' IS DISTINCT FROM 'POSTED' OR EXISTS(SELECT 1 FROM public.gl_journal_entries WHERE shop_id=p_shop AND reverses_id=(v->>'journalId')::uuid)
  OR NOT EXISTS(SELECT 1 FROM public.hr_payroll_gl_reviews WHERE shop_id=p_shop AND payroll_id=p_payroll AND payment_id=ep.id AND journal_id=(v->>'journalId')::uuid)
  THEN RAISE EXCEPTION 'HR_LEGACY_PAYMENT_JOURNAL_REQUIRED' USING ERRCODE='23514';END IF;
  sources:=sources||jsonb_build_array(jsonb_build_object('journalId',v->>'journalId','receiptDigest',v->>'receiptDigest','amountMinor',v->>'amountMinor'));
  paid_sum:=paid_sum+ep.amount_minor;
 END LOOP;
 IF paid_sum<>e.paid_minor THEN RAISE EXCEPTION 'HR_LEGACY_RETURN_AMOUNT_CONFLICT' USING ERRCODE='23514';END IF;
 v:=public.g17_payroll_gl_review(p_shop,p_payroll,NULL);
 IF v->>'status' IS DISTINCT FROM 'POSTED' OR EXISTS(SELECT 1 FROM public.gl_journal_entries WHERE shop_id=p_shop AND reverses_id=(v->>'journalId')::uuid)
 OR NOT EXISTS(SELECT 1 FROM public.hr_payroll_gl_reviews WHERE shop_id=p_shop AND payroll_id=p_payroll AND payment_id IS NULL AND journal_id=(v->>'journalId')::uuid)
 THEN RAISE EXCEPTION 'HR_LEGACY_ACCRUAL_JOURNAL_REQUIRED' USING ERRCODE='23514';END IF;
 sources:=sources||jsonb_build_array(jsonb_build_object('journalId',v->>'journalId','receiptDigest',v->>'receiptDigest','amountMinor',v->>'amountMinor'));
 SELECT * INTO f FROM public.gl_fiscal_policies WHERE shop_id=p_shop FOR SHARE;
 SELECT * INTO pr FROM public.gl_accounting_periods WHERE shop_id=p_shop AND period_start=date_trunc('month',p_day)::date FOR SHARE;
 SELECT * INTO opening FROM public.gl_opening_drafts WHERE shop_id=p_shop FOR SHARE;
 IF f.shop_id IS NULL OR pr.status IS DISTINCT FROM 'OPEN' OR opening.opening_date IS NULL OR p_day<opening.opening_date
 THEN RAISE EXCEPTION 'HR_LEGACY_REVERSAL_PERIOD_REQUIRED' USING ERRCODE='23514';END IF;
 result:=jsonb_build_object('shopId',p_shop,'payrollId',p_payroll,'expenseId',e.id,'effectiveDay',to_char(p_day,'YYYY-MM-DD'),
 'amountMinor',e.amount_minor::text,'returnedMinor',e.paid_minor::text,'returns',normalized,'sources',sources,'fiscalRevision',f.revision::text,'periodRevision',pr.revision::text,
 'openingRevision',opening.revision::text,'moneyMovement',false);
 RETURN result||jsonb_build_object('reviewDigest',encode(sha256(convert_to(result::text,'UTF8')),'hex'));
END $review$;
REVOKE ALL ON FUNCTION public.g17_hr_legacy_reversal_review(uuid,uuid,date,jsonb) FROM PUBLIC,ozzyl_app,ozzyl_hr_payroll_writer;

CREATE OR REPLACE FUNCTION public.g17_hr_legacy_reversal_confirm(p_shop uuid,p_payroll uuid,p_day date,p_returns jsonb,
 p_request uuid,p_digest text,p_reason text,p_confirmed boolean)
 RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $post$
DECLARE v jsonb; actor uuid; source jsonb; original public.gl_journal_entries%ROWTYPE; j public.gl_journal_entries%ROWTYPE;
 existing public.hr_legacy_payroll_reversals%ROWTYPE; raw jsonb; receipts jsonb:='[]'::jsonb; normalized jsonb;
BEGIN
 IF NOT public.g17_chart_owner_authorized(p_shop) THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501';END IF;
 SELECT user_id INTO actor FROM public.sessions WHERE token_hash=encode(sha256(convert_to(NULLIF(current_setting('app.g17_bearer_token',true),''),'UTF8')),'hex') AND expires_at>clock_timestamp();
 IF actor IS NULL OR p_request IS NULL OR p_payroll IS NULL OR p_confirmed IS DISTINCT FROM true
 OR NOT COALESCE(p_digest ~ '^[0-9a-f]{64}$',false) OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 8 AND 300
 OR jsonb_typeof(p_returns) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'HR_LEGACY_REVIEW_REQUIRED' USING ERRCODE='23514';END IF;
 -- Serialize across tenant to prevent concurrent reuse of external receipt references.
 PERFORM pg_advisory_xact_lock(hashtext('hr_legacy_reversal'),hashtext(p_shop::text));
 SELECT * INTO existing FROM public.hr_legacy_payroll_reversals WHERE shop_id=p_shop AND request_id=p_request;
 IF existing.request_id IS NOT NULL THEN
  SELECT COALESCE(jsonb_agg(jsonb_build_object('paymentId',x->>'paymentId','method',x->>'method','reference',x->>'reference','amountMinor',x->>'amountMinor') ORDER BY x->>'paymentId'),'[]'::jsonb) INTO normalized FROM jsonb_array_elements(p_returns) x;
  IF existing.payroll_id<>p_payroll OR existing.effective_day IS DISTINCT FROM p_day OR existing.actor_id<>actor OR existing.review_digest<>p_digest
  OR existing.reason<>btrim(p_reason) OR existing.review_snapshot->'returns' IS DISTINCT FROM normalized
  THEN RAISE EXCEPTION 'HR_LEGACY_REPLAY_CONFLICT' USING ERRCODE='40001';END IF;
  FOR source IN SELECT value FROM jsonb_array_elements(existing.journals) LOOP
   SELECT * INTO j FROM public.gl_journal_entries WHERE shop_id=p_shop AND id=(source->>'journalId')::uuid;
   IF j.id IS NULL OR j.reverses_id::text IS DISTINCT FROM source->>'originalJournalId' OR j.receipt_digest IS DISTINCT FROM source->>'receiptDigest'
   THEN RAISE EXCEPTION 'HR_LEGACY_REPLAY_UNVERIFIED' USING ERRCODE='40001';END IF;
  END LOOP;
  RETURN jsonb_build_object('shopId',p_shop,'payrollId',p_payroll,'requestId',p_request,'journals',existing.journals,'exactReplay',true,'moneyMovement',false);
 END IF;
 v:=public.g17_hr_legacy_reversal_review(p_shop,p_payroll,p_day,p_returns);
 IF v->>'reviewDigest' IS DISTINCT FROM p_digest THEN RAISE EXCEPTION 'HR_LEGACY_REVIEW_STALE' USING ERRCODE='40001';END IF;
 FOR source IN SELECT value FROM jsonb_array_elements(v->'sources') LOOP
  SELECT * INTO original FROM public.gl_journal_entries WHERE shop_id=p_shop AND id=(source->>'journalId')::uuid;
  IF original.id IS NULL OR original.receipt_digest IS DISTINCT FROM source->>'receiptDigest' THEN RAISE EXCEPTION 'HR_LEGACY_ORIGINAL_CHANGED' USING ERRCODE='40001';END IF;
  SELECT jsonb_agg((value-'accountCode'-'accountName'-'accountKind')||jsonb_build_object('side',CASE value->>'side' WHEN 'DEBIT' THEN 'CREDIT' ELSE 'DEBIT' END) ORDER BY value->>'lineId') INTO raw FROM jsonb_array_elements(original.lines);
  INSERT INTO public.gl_journal_entries(shop_id,id,effective_day,source_kind,source_id,source_digest,fiscal_revision,mapping_revision,reverses_id,lines,debit_minor,credit_minor,receipt_digest)
  VALUES(p_shop,gen_random_uuid(),p_day,'JOURNAL_REVERSAL',original.id::text,original.receipt_digest,(v->>'fiscalRevision')::bigint,original.mapping_revision,original.id,raw,1,1,repeat('0',64)) RETURNING * INTO j;
  IF j.debit_minor<>original.debit_minor OR j.credit_minor<>original.credit_minor THEN RAISE EXCEPTION 'HR_LEGACY_REVERSAL_AMOUNT_CONFLICT' USING ERRCODE='23514';END IF;
  INSERT INTO public.gl_journal_source_audit(shop_id,journal_id,source_kind,source_id,source_digest,actor_id) VALUES(p_shop,j.id,j.source_kind,j.source_id,j.source_digest,actor);
  receipts:=receipts||jsonb_build_array(jsonb_build_object('journalId',j.id,'originalJournalId',original.id,'receiptDigest',j.receipt_digest));
 END LOOP;
 IF NOT public.g17_chart_owner_authorized(p_shop) THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501';END IF;
 INSERT INTO public.hr_legacy_payroll_reversals(shop_id,request_id,payroll_id,expense_id,effective_day,amount_minor,actor_id,reason,review_digest,review_snapshot,journals)
 VALUES(p_shop,p_request,p_payroll,(v->>'expenseId')::uuid,p_day,(v->>'amountMinor')::bigint,actor,btrim(p_reason),p_digest,v,receipts);
 RETURN jsonb_build_object('shopId',p_shop,'payrollId',p_payroll,'requestId',p_request,'journals',receipts,'exactReplay',false,'moneyMovement',false);
END $post$;
REVOKE ALL ON FUNCTION public.g17_hr_legacy_reversal_confirm(uuid,uuid,date,jsonb,uuid,text,text,boolean) FROM PUBLIC,ozzyl_app,ozzyl_hr_payroll_writer;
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
 OR EXISTS(SELECT 1 FROM public.hr_payroll_expense_links l WHERE l.shop_id=NEW.shop_id AND l.payroll_id=prior.id AND NOT EXISTS(SELECT 1 FROM public.hr_legacy_payroll_reversals r WHERE r.shop_id=l.shop_id AND r.payroll_id=l.payroll_id))
 THEN RAISE EXCEPTION 'PAYROLL_CORRECTION_REQUIRES_UNLINKED_APPROVAL' USING ERRCODE='23514';END IF;
 ELSIF NEW.corrects_id IS NOT NULL THEN RAISE EXCEPTION 'PAYROLL_CORRECTION_ORIGINAL_MISMATCH' USING ERRCODE='23514';
 END IF;
 IF NEW.status='APPROVED' AND (prior.status IS DISTINCT FROM 'DRAFT' OR
 (NEW.employee_name,NEW.base_minor,NEW.earnings_minor,NEW.deductions_minor) IS DISTINCT FROM
 (prior.employee_name,prior.base_minor,prior.earnings_minor,prior.deductions_minor)) THEN
 RAISE EXCEPTION 'PAYROLL_APPROVAL_MUST_MATCH_DRAFT' USING ERRCODE='23514';END IF;
 RETURN NEW;
END $guard$;

-- Owner-only source-backed reporting: signed business-date accrual and recorded
-- external cash movements. Do not recategorize loan issues or tax remittances as salary expense.
CREATE OR REPLACE FUNCTION public.g17_hr_finance_period_report(p_shop uuid,p_from date,p_to date)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $report$
DECLARE result jsonb; n bigint; bad bigint; base_expense numeric; base_paid numeric;
 classified_expense numeric; classified_cash numeric; legacy_reversal numeric; legacy_returned numeric; methods jsonb; components jsonb;
BEGIN
 IF NOT public.g17_chart_owner_authorized(p_shop) THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 IF p_from IS NULL OR p_to IS NULL OR p_from<DATE '2000-01-01' OR p_to<p_from OR p_to-p_from>366
 OR p_to>(clock_timestamp() AT TIME ZONE 'Asia/Dhaka')::date
 THEN RAISE EXCEPTION 'HR_FINANCE_REPORT_RANGE' USING ERRCODE='23514'; END IF;
 SELECT count(*),count(*) FILTER(WHERE NOT public.g17_hr_finance_event_verified(p_shop,e.id)
 OR (e.kind='REVERSE' AND (o.id IS NULL OR NOT public.g17_hr_finance_event_verified(p_shop,o.id))))
 INTO n,bad FROM public.hr_classified_finance_events e LEFT JOIN public.hr_classified_finance_events o
 ON o.shop_id=e.shop_id AND o.id=e.reverses_id
 WHERE e.shop_id=p_shop AND e.effective_day BETWEEN p_from AND p_to;
 IF n>10000 OR bad>0 THEN RAISE EXCEPTION 'HR_FINANCE_REPORT_SOURCE_UNVERIFIED' USING ERRCODE='23514'; END IF;
 -- A private legacy reversal carries all returned external payment receipts plus
 -- original accrual/payment journal reversals. Verify the exact immutable receipt set.
 SELECT count(*) FILTER(WHERE
  r.review_digest IS DISTINCT FROM encode(sha256(convert_to((r.review_snapshot-'reviewDigest')::text,'UTF8')),'hex')
  OR r.review_digest IS DISTINCT FROM r.review_snapshot->>'reviewDigest'
  OR r.amount_minor::text IS DISTINCT FROM r.review_snapshot->>'amountMinor'
  OR r.payroll_id::text IS DISTINCT FROM r.review_snapshot->>'payrollId'
  OR r.expense_id::text IS DISTINCT FROM r.review_snapshot->>'expenseId'
  OR to_char(r.effective_day,'YYYY-MM-DD') IS DISTINCT FROM r.review_snapshot->>'effectiveDay'
  OR (SELECT COALESCE(sum((x->>'amountMinor')::numeric),0) FROM jsonb_array_elements(r.review_snapshot->'returns') x)<>r.returned_minor
  OR jsonb_array_length(r.journals)<>jsonb_array_length(r.review_snapshot->'returns')+1
  OR EXISTS(SELECT 1 FROM jsonb_array_elements(r.journals) x
   LEFT JOIN public.gl_journal_entries j ON j.shop_id=r.shop_id AND j.id=(x->>'journalId')::uuid
   LEFT JOIN public.gl_journal_entries o ON o.shop_id=j.shop_id AND o.id=j.reverses_id
   LEFT JOIN public.gl_journal_source_audit a ON a.shop_id=j.shop_id AND a.journal_id=j.id
   WHERE j.id IS NULL OR o.id IS NULL OR j.effective_day<>r.effective_day OR j.source_kind<>'JOURNAL_REVERSAL'
   OR j.reverses_id::text IS DISTINCT FROM x->>'originalJournalId' OR j.receipt_digest IS DISTINCT FROM x->>'receiptDigest'
   OR j.source_digest IS DISTINCT FROM o.receipt_digest OR a.actor_id IS DISTINCT FROM r.actor_id
   OR a.source_digest IS DISTINCT FROM j.source_digest OR a.source_id IS DISTINCT FROM j.source_id OR a.source_kind IS DISTINCT FROM j.source_kind
   OR j.receipt_digest IS DISTINCT FROM encode(sha256(convert_to(jsonb_build_array('GL_DB_RECEIPT_V1',j.shop_id::text,j.source_kind,j.source_id,j.source_digest,to_char(j.effective_day,'YYYY-MM-DD'),j.fiscal_revision::text,j.mapping_revision::text,j.reverses_id::text,j.lines)::text,'UTF8')),'hex')
   OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(r.review_snapshot->'sources') s WHERE s->>'journalId'=o.id::text AND s->>'receiptDigest'=o.receipt_digest AND s->>'amountMinor'=o.debit_minor::text))
 ) INTO bad FROM public.hr_legacy_payroll_reversals r WHERE r.shop_id=p_shop AND r.effective_day BETWEEN p_from AND p_to;
 IF bad>0 THEN RAISE EXCEPTION 'HR_LEGACY_REPORT_SOURCE_UNVERIFIED' USING ERRCODE='23514'; END IF;
 SELECT COALESCE(sum(amount_minor::numeric),0) INTO base_expense FROM public.expenses WHERE shop_id=p_shop AND status='ACTIVE' AND spent_on BETWEEN p_from AND p_to;
 SELECT COALESCE(sum(p.amount_minor::numeric),0) INTO base_paid FROM public.expense_payments p JOIN public.expenses e ON e.shop_id=p.shop_id AND e.id=p.expense_id
 WHERE p.shop_id=p_shop AND e.status='ACTIVE' AND p.paid_on BETWEEN p_from AND p_to;
 SELECT COALESCE(sum(amount_minor::numeric),0),COALESCE(sum(returned_minor::numeric),0) INTO legacy_reversal,legacy_returned FROM public.hr_legacy_payroll_reversals WHERE shop_id=p_shop AND effective_day BETWEEN p_from AND p_to;
 WITH events AS (
  SELECT CASE WHEN e.kind='REVERSE' THEN o.kind ELSE e.kind END AS kind,
   CASE WHEN e.kind='REVERSE' THEN -e.amount_minor::numeric ELSE e.amount_minor::numeric END AS value,
   e.method
  FROM public.hr_classified_finance_events e LEFT JOIN public.hr_classified_finance_events o ON o.shop_id=e.shop_id AND o.id=e.reverses_id
  WHERE e.shop_id=p_shop AND e.effective_day BETWEEN p_from AND p_to
 ), totals AS (SELECT kind,sum(value) AS value FROM events GROUP BY kind)
 SELECT COALESCE(sum(value) FILTER(WHERE kind='ACCRUAL'),0),
 COALESCE(sum(value) FILTER(WHERE kind<>'ACCRUAL'),0),
 jsonb_build_object('salaryAccrualMinor',COALESCE(sum(value) FILTER(WHERE kind='ACCRUAL'),0)::text,
 'salaryPaidMinor',COALESCE(sum(value) FILTER(WHERE kind='SALARY_PAYMENT'),0)::text,
 'advanceDisbursedMinor',COALESCE(sum(value) FILTER(WHERE kind='ADVANCE_ISSUE'),0)::text,
 'taxRemittedMinor',COALESCE(sum(value) FILTER(WHERE kind='TAX_REMIT'),0)::text,
 'statutoryRemittedMinor',COALESCE(sum(value) FILTER(WHERE kind='STAT_REMIT'),0)::text)
 INTO classified_expense,classified_cash,components FROM totals;
 WITH movements AS (
 SELECT p.method,p.amount_minor::numeric AS value FROM public.expense_payments p JOIN public.expenses e ON e.shop_id=p.shop_id AND e.id=p.expense_id
 WHERE p.shop_id=p_shop AND e.status='ACTIVE' AND p.paid_on BETWEEN p_from AND p_to
 UNION ALL
 SELECT e.method,CASE WHEN e.kind='REVERSE' THEN -e.amount_minor::numeric ELSE e.amount_minor::numeric END
 FROM public.hr_classified_finance_events e WHERE e.shop_id=p_shop AND e.method IS NOT NULL AND e.effective_day BETWEEN p_from AND p_to
 UNION ALL
 SELECT x->>'method',-(x->>'amountMinor')::numeric FROM public.hr_legacy_payroll_reversals r CROSS JOIN LATERAL jsonb_array_elements(r.review_snapshot->'returns') x
 WHERE r.shop_id=p_shop AND r.effective_day BETWEEN p_from AND p_to
 ), grouped AS (SELECT method,sum(value) AS value FROM movements GROUP BY method)
 SELECT COALESCE(jsonb_object_agg(method,value::text),'{}'::jsonb) INTO methods FROM grouped;
 result:=jsonb_build_object('shopId',p_shop,'from',to_char(p_from,'YYYY-MM-DD'),'to',to_char(p_to,'YYYY-MM-DD'),
 'legacyExpenseMinor',base_expense::text,'legacyPaidMinor',base_paid::text,
 'legacyPayrollReversalMinor',legacy_reversal::text,'legacyPayrollReturnedMinor',legacy_returned::text,'classified',components,
 'combinedExpenseMinor',(base_expense+classified_expense-legacy_reversal)::text,
 'combinedRecordedOutflowMinor',(base_paid+classified_cash-legacy_returned)::text,
 'recordedOutflowByMethod',methods,'classifiedEventCount',n,'glCertified',false,'bankSettlementVerified',false);
 RETURN result;
END $report$;
REVOKE ALL ON FUNCTION public.g17_hr_finance_period_report(uuid,date,date) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.g17_hr_finance_period_report(uuid,date,date) TO ozzyl_hr_payroll_writer;

CREATE FUNCTION public.hr_legacy_reversed_expense_lock() RETURNS trigger LANGUAGE plpgsql AS $guard$
DECLARE eid uuid;
BEGIN
 eid:=CASE WHEN TG_TABLE_NAME='expenses' THEN OLD.id ELSE NEW.expense_id END;
 IF TG_TABLE_NAME='expense_payments' THEN
 PERFORM 1 FROM public.expenses WHERE shop_id=NEW.shop_id AND id=eid FOR UPDATE;
 END IF;
 IF EXISTS(SELECT 1 FROM public.hr_legacy_payroll_reversals WHERE shop_id=NEW.shop_id AND expense_id=eid)
 THEN RAISE EXCEPTION 'HR_LEGACY_REVERSED_EXPENSE_LOCKED' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $guard$;
CREATE TRIGGER hr_legacy_reversed_expense_lock BEFORE UPDATE ON public.expenses FOR EACH ROW EXECUTE FUNCTION public.hr_legacy_reversed_expense_lock();
CREATE TRIGGER hr_legacy_reversed_payment_lock BEFORE INSERT ON public.expense_payments FOR EACH ROW EXECUTE FUNCTION public.hr_legacy_reversed_expense_lock();
CREATE FUNCTION public.g17_hr_legacy_reversal_status(p_shop uuid,p_payroll uuid) RETURNS jsonb
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $read$
DECLARE r public.hr_legacy_payroll_reversals%ROWTYPE;
BEGIN
 IF NOT public.g17_chart_owner_authorized(p_shop) THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.hr_payroll_expense_links WHERE shop_id=p_shop AND payroll_id=p_payroll)
 THEN RAISE EXCEPTION 'HR_LEGACY_LINK_REQUIRED' USING ERRCODE='23514'; END IF;
 SELECT * INTO r FROM public.hr_legacy_payroll_reversals WHERE shop_id=p_shop AND payroll_id=p_payroll;
 RETURN jsonb_build_object('shopId',p_shop,'payrollId',p_payroll,'reversed',r.request_id IS NOT NULL,'requestId',r.request_id,'journals',r.journals,'moneyMovement',false);
END $read$;
REVOKE ALL ON FUNCTION public.g17_hr_legacy_reversal_status(uuid,uuid) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.g17_hr_legacy_reversal_status(uuid,uuid) TO ozzyl_hr_payroll_writer;
-- The dedicated payroll writer can use reviewed commands, not direct table DML.
GRANT EXECUTE ON FUNCTION public.g17_hr_legacy_reversal_review(uuid,uuid,date,jsonb) TO ozzyl_hr_payroll_writer;
GRANT EXECUTE ON FUNCTION public.g17_hr_legacy_reversal_confirm(uuid,uuid,date,jsonb,uuid,text,text,boolean) TO ozzyl_hr_payroll_writer;
