-- Owner-only source-backed reporting: signed business-date accrual and recorded
-- external cash movements. Do not recategorize loan issues or tax remittances as salary expense.
CREATE FUNCTION public.g17_hr_finance_period_report(p_shop uuid,p_from date,p_to date)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $report$
DECLARE result jsonb; n bigint; bad bigint; base_expense numeric; base_paid numeric;
 classified_expense numeric; classified_cash numeric; legacy_reversal numeric; methods jsonb; components jsonb;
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
  OR (SELECT COALESCE(sum((x->>'amountMinor')::numeric),0) FROM jsonb_array_elements(r.review_snapshot->'returns') x)<>r.amount_minor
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
 SELECT COALESCE(sum(amount_minor::numeric),0) INTO legacy_reversal FROM public.hr_legacy_payroll_reversals WHERE shop_id=p_shop AND effective_day BETWEEN p_from AND p_to;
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
 'legacyPayrollReversalMinor',legacy_reversal::text,'classified',components,
 'combinedExpenseMinor',(base_expense+classified_expense-legacy_reversal)::text,
 'combinedRecordedOutflowMinor',(base_paid+classified_cash-legacy_reversal)::text,
 'recordedOutflowByMethod',methods,'classifiedEventCount',n,'glCertified',false,'bankSettlementVerified',false);
 RETURN result;
END $report$;
REVOKE ALL ON FUNCTION public.g17_hr_finance_period_report(uuid,date,date) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.g17_hr_finance_period_report(uuid,date,date) TO ozzyl_hr_payroll_writer;
