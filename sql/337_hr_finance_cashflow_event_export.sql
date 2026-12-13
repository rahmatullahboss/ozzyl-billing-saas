-- Event-date export reuses the same source and receipt checks as the owner report.
CREATE FUNCTION public.g17_hr_finance_export_events(p_shop uuid,p_from date,p_to date)
 RETURNS TABLE(event_day date,recorded_at timestamptz,kind text,source_id text,method text,
 payroll_cash_minor text,payroll_expense_adjustment_minor text)
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $report$
BEGIN
 PERFORM public.g17_hr_finance_period_report(p_shop,p_from,p_to);
 RETURN QUERY
 WITH facts AS(
 SELECT e.effective_day AS d,e.created_at AS recorded,
  ('HR_'||CASE WHEN e.kind='REVERSE' THEN o.kind||'_REVERSAL' ELSE e.kind END)::text AS k,
  e.id::text AS sid,e.method AS m,
  (CASE WHEN e.method IS NULL THEN 0 WHEN e.kind='REVERSE' THEN -e.amount_minor::numeric ELSE e.amount_minor::numeric END)::text AS cash,
  (CASE WHEN e.kind='ACCRUAL' THEN e.amount_minor::numeric WHEN e.kind='REVERSE' AND o.kind='ACCRUAL' THEN -e.amount_minor::numeric ELSE 0 END)::text AS expense
 FROM public.hr_classified_finance_events e LEFT JOIN public.hr_classified_finance_events o ON o.shop_id=e.shop_id AND o.id=e.reverses_id
 WHERE e.shop_id=p_shop AND e.effective_day BETWEEN p_from AND p_to
 UNION ALL
 SELECT r.effective_day,r.created_at,'HR_LEGACY_EXPENSE_REVERSAL',r.request_id::text,NULL::text,'0',(-r.amount_minor::numeric)::text
 FROM public.hr_legacy_payroll_reversals r WHERE r.shop_id=p_shop AND r.effective_day BETWEEN p_from AND p_to
 UNION ALL
 SELECT r.effective_day,r.created_at,'HR_LEGACY_PAYMENT_RETURN',r.request_id::text||':'||(x->>'paymentId'),x->>'method',(-(x->>'amountMinor')::numeric)::text,'0'
 FROM public.hr_legacy_payroll_reversals r CROSS JOIN LATERAL jsonb_array_elements(r.review_snapshot->'returns') x
 WHERE r.shop_id=p_shop AND r.effective_day BETWEEN p_from AND p_to
 )
 SELECT d,recorded,k,sid,m,cash,expense FROM facts ORDER BY d,recorded,k,sid LIMIT 10001;
END $report$;
REVOKE ALL ON FUNCTION public.g17_hr_finance_export_events(uuid,date,date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.g17_hr_finance_export_events(uuid,date,date) TO ozzyl_app;
