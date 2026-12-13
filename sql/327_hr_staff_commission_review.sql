-- Owner-configured employee/month sales target and commission, held inside payroll revision.
-- Eligible source: attributed, fully recorded-paid immediate invoice, no returns/refunds/corrections.
-- No separate payable, commission payout or presumed statutory rule.
ALTER TABLE public.hr_payroll_revisions ADD COLUMN commission_review jsonb;
ALTER TABLE public.hr_payroll_revisions ADD COLUMN commission_applied boolean NOT NULL DEFAULT false;
ALTER TABLE public.hr_payroll_revisions ADD CONSTRAINT hr_commission_review_shape CHECK(
 (commission_review IS NULL OR jsonb_typeof(commission_review)='object') AND
 (NOT commission_applied OR (commission_review IS NOT NULL AND status='DRAFT' AND corrects_id IS NULL)));
GRANT INSERT(commission_review,commission_applied) ON public.hr_payroll_revisions TO ozzyl_hr_payroll_writer;

CREATE FUNCTION public.g17_staff_commission_preview(p_shop uuid,p_employee uuid,p_month date,p_target bigint,p_rate int,p_basis text)
 RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $preview$
DECLARE emp public.hr_employees%ROWTYPE; start_day date; n int; sales numeric; evidence jsonb;
 result jsonb; commission numeric; digest text;
BEGIN
 IF NOT public.g17_chart_owner_authorized(p_shop) THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 IF p_employee IS NULL OR p_month IS NULL OR p_month<>date_trunc('month',p_month)::date OR p_month<DATE '1900-01-01'
 OR p_month>date_trunc('month',(clock_timestamp() AT TIME ZONE 'Asia/Dhaka'))::date
 OR p_target IS NULL OR p_target NOT BETWEEN 0 AND 1000000000000 OR p_rate IS NULL OR p_rate NOT BETWEEN 0 AND 10000
 OR p_basis IS NULL OR p_basis NOT IN ('ABOVE_TARGET','ALL_ON_TARGET')
 THEN RAISE EXCEPTION 'STAFF_COMMISSION_INPUT_INVALID' USING ERRCODE='23514'; END IF;
 SELECT * INTO emp FROM public.hr_employees WHERE shop_id=p_shop AND id=p_employee FOR SHARE;
 IF emp.id IS NULL OR emp.user_id IS NULL OR emp.join_date>=p_month+interval '1 month'
 OR NOT EXISTS(SELECT 1 FROM public.memberships WHERE shop_id=p_shop AND user_id=emp.user_id)
 OR EXISTS(SELECT 1 FROM public.hr_employees WHERE shop_id=p_shop AND user_id=emp.user_id AND id<>emp.id)
 THEN RAISE EXCEPTION 'STAFF_COMMISSION_ATTRIBUTION_REQUIRED' USING ERRCODE='23514'; END IF;
 start_day:=GREATEST(p_month,emp.join_date);
 SELECT count(*)::int,COALESCE(sum(x.total_minor),0),COALESCE(jsonb_agg(jsonb_build_array(x.id::text,x.total_minor::text,x.created_at) ORDER BY x.id),'[]'::jsonb)
 INTO n,sales,evidence FROM (
 SELECT i.id,i.total_minor,to_char(i.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at
 FROM public.invoices i WHERE i.shop_id=p_shop AND i.cashier_user_id=emp.user_id
 AND i.created_at>=start_day::timestamp AT TIME ZONE 'Asia/Dhaka'
 AND i.created_at<(p_month+interval '1 month') AT TIME ZONE 'Asia/Dhaka'
 AND i.created_at<=clock_timestamp() AND i.status='POSTED' AND i.voided_at IS NULL
 AND i.tracked_order IS FALSE AND i.total_minor>0 AND i.paid_minor=i.total_minor
 AND (SELECT COALESCE(sum(ip.amount_minor::numeric),0) FROM public.invoice_payments ip WHERE ip.shop_id=i.shop_id AND ip.invoice_id=i.id)=i.paid_minor
 AND NOT EXISTS(SELECT 1 FROM public.invoice_payments ip WHERE ip.shop_id=i.shop_id AND ip.invoice_id=i.id
 AND (ip.amount_minor<=0 OR ip.g16_correction_source_payment_id IS NOT NULL OR ip.g16_correction_paired_payment_id IS NOT NULL))
 AND NOT EXISTS(SELECT 1 FROM public.refund_records rr WHERE rr.shop_id=i.shop_id AND rr.invoice_id=i.id)
 AND NOT EXISTS(SELECT 1 FROM public.invoice_order_returns rr WHERE rr.shop_id=i.shop_id AND rr.invoice_id=i.id)
 AND NOT EXISTS(SELECT 1 FROM public.invoice_order_partial_returns rr WHERE rr.shop_id=i.shop_id AND rr.invoice_id=i.id)
 ORDER BY i.id LIMIT 10001) x;
 IF n>10000 OR sales>9007199254740991 THEN RAISE EXCEPTION 'STAFF_COMMISSION_SOURCE_LIMIT' USING ERRCODE='23514'; END IF;
 commission:=floor((CASE WHEN p_basis='ABOVE_TARGET' THEN GREATEST(sales-p_target,0)
 WHEN sales>=p_target THEN sales ELSE 0 END)*p_rate/10000);
 IF commission>1000000000000 THEN RAISE EXCEPTION 'STAFF_COMMISSION_AMOUNT_LIMIT' USING ERRCODE='23514'; END IF;
 digest:=encode(sha256(convert_to(jsonb_build_array('STAFF_COMMISSION_SOURCE_V1',p_shop::text,p_employee::text,emp.user_id::text,to_char(start_day,'YYYY-MM-DD'),to_char(p_month,'YYYY-MM-DD'),evidence)::text,'UTF8')),'hex');
 result:=jsonb_build_object('shopId',p_shop,'employeeId',p_employee,'period',to_char(p_month,'YYYY-MM'),'cashierUserId',emp.user_id,
 'targetMinor',p_target::text,'rateBps',p_rate,'basis',p_basis,'eligibleMinor',sales::text,'eligibleCount',n,
 'commissionMinor',commission::text,'sourceDigest',digest,'sourcePolicy','FULLY_PAID_IMMEDIATE_NO_RETURNS_V1');
 RETURN result||jsonb_build_object('previewDigest',encode(sha256(convert_to(result::text,'UTF8')),'hex'));
END $preview$;
REVOKE ALL ON FUNCTION public.g17_staff_commission_preview(uuid,uuid,date,bigint,int,text) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.g17_staff_commission_preview(uuid,uuid,date,bigint,int,text) TO ozzyl_hr_payroll_writer;

CREATE FUNCTION public.hr_payroll_commission_guard() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $guard$
DECLARE previous public.hr_payroll_revisions%ROWTYPE; expected jsonb;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtext(NEW.shop_id::text),hashtext(NEW.employee_id::text));
 SELECT * INTO previous FROM public.hr_payroll_revisions WHERE shop_id=NEW.shop_id AND employee_id=NEW.employee_id AND period=NEW.period ORDER BY revision DESC LIMIT 1;
 IF NEW.commission_applied THEN
 IF previous.status IS DISTINCT FROM 'DRAFT' OR NEW.status<>'DRAFT' OR NEW.base_minor<>previous.base_minor
 OR NEW.deductions_minor<>previous.deductions_minor OR NEW.employee_name<>previous.employee_name
 THEN RAISE EXCEPTION 'STAFF_COMMISSION_SAVED_DRAFT_REQUIRED' USING ERRCODE='23514';END IF;
 ELSIF NEW.commission_review IS DISTINCT FROM previous.commission_review THEN
 RAISE EXCEPTION 'STAFF_COMMISSION_EVIDENCE_IMMUTABLE' USING ERRCODE='23514';END IF;
 IF NEW.commission_review IS NOT NULL THEN
 IF NEW.commission_review->>'commissionMinor' IS NULL OR NOT COALESCE(NEW.commission_review->>'commissionMinor' ~ '^[0-9]{1,13}$',false)
 OR NEW.earnings_minor<(NEW.commission_review->>'commissionMinor')::bigint
 THEN RAISE EXCEPTION 'STAFF_COMMISSION_EARNINGS_MISMATCH' USING ERRCODE='23514';END IF;
 IF NEW.commission_applied OR NEW.status='APPROVED' THEN
 expected:=public.g17_staff_commission_preview(NEW.shop_id,NEW.employee_id,NEW.period,
 (NEW.commission_review->>'targetMinor')::bigint,(NEW.commission_review->>'rateBps')::int,NEW.commission_review->>'basis');
 IF NEW.commission_review IS DISTINCT FROM expected
 THEN RAISE EXCEPTION 'STAFF_COMMISSION_SOURCE_STALE' USING ERRCODE='40001';END IF;
 END IF;
 END IF;
 RETURN NEW;
END $guard$;
REVOKE ALL ON FUNCTION public.hr_payroll_commission_guard() FROM PUBLIC,ozzyl_app,ozzyl_hr_payroll_writer;
CREATE TRIGGER hr_payroll_01_commission_guard BEFORE INSERT ON public.hr_payroll_revisions
 FOR EACH ROW EXECUTE FUNCTION public.hr_payroll_commission_guard();
