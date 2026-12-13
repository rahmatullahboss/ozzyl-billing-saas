-- Internal reviewed reversal for a fully paid legacy Expense-linked payroll.
-- Original expense, payments, payroll and GL receipts remain immutable.
-- Not a refund execution API. No public/app/writer EXECUTE until operational reporting is integrated.
CREATE TABLE public.hr_legacy_payroll_reversals(
 shop_id uuid NOT NULL REFERENCES public.shops(id), request_id uuid NOT NULL,
 payroll_id uuid NOT NULL, expense_id uuid NOT NULL, effective_day date NOT NULL,
 amount_minor bigint NOT NULL CHECK(amount_minor>0), actor_id uuid NOT NULL,
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 8 AND 300),
 review_digest text NOT NULL CHECK(review_digest ~ '^[0-9a-f]{64}$'),
 review_snapshot jsonb NOT NULL, journals jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(shop_id,request_id), UNIQUE(shop_id,payroll_id), UNIQUE(shop_id,expense_id),
 FOREIGN KEY(shop_id,payroll_id) REFERENCES public.hr_payroll_revisions(shop_id,id),
 FOREIGN KEY(shop_id,expense_id) REFERENCES public.expenses(shop_id,id));
ALTER TABLE public.hr_legacy_payroll_reversals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hr_legacy_payroll_reversals FORCE ROW LEVEL SECURITY;
CREATE POLICY hr_legacy_reversal_owner ON public.hr_legacy_payroll_reversals TO ozzyl_owner
 USING(public.g17_chart_owner_authorized(shop_id)) WITH CHECK(public.g17_chart_owner_authorized(shop_id));
REVOKE ALL ON public.hr_legacy_payroll_reversals FROM PUBLIC,ozzyl_app,ozzyl_hr_payroll_writer;
CREATE TRIGGER hr_legacy_reversal_immutable BEFORE UPDATE OR DELETE ON public.hr_legacy_payroll_reversals
 FOR EACH ROW EXECUTE FUNCTION public.g17_journal_immutable();
CREATE TRIGGER hr_legacy_reversal_no_truncate BEFORE TRUNCATE ON public.hr_legacy_payroll_reversals
 FOR EACH STATEMENT EXECUTE FUNCTION public.g17_journal_immutable();

CREATE FUNCTION public.g17_hr_legacy_reversal_review(p_shop uuid,p_payroll uuid,p_day date,p_returns jsonb)
 RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $review$
DECLARE p public.hr_payroll_revisions%ROWTYPE; e public.expenses%ROWTYPE; ep public.expense_payments%ROWTYPE;
 f public.gl_fiscal_policies%ROWTYPE; pr public.gl_accounting_periods%ROWTYPE; opening public.gl_opening_drafts%ROWTYPE;
 v jsonb; evidence jsonb; normalized jsonb:='[]'::jsonb; sources jsonb:='[]'::jsonb; result jsonb;
 n int; paid_sum numeric:=0;
BEGIN
 IF NOT public.g17_chart_owner_authorized(p_shop) THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501';END IF;
 IF p_payroll IS NULL OR p_day IS NULL OR p_day>(clock_timestamp() AT TIME ZONE 'Asia/Dhaka')::date
 OR jsonb_typeof(p_returns) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'HR_LEGACY_REVERSAL_INPUT' USING ERRCODE='23514';END IF;
 IF jsonb_array_length(p_returns) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'HR_LEGACY_RETURN_LIMIT' USING ERRCODE='23514';END IF;
 SELECT * INTO p FROM public.hr_payroll_revisions WHERE shop_id=p_shop AND id=p_payroll;
 IF p.id IS NULL THEN RAISE EXCEPTION 'HR_LEGACY_SOURCE_MISSING' USING ERRCODE='23514';END IF;
 PERFORM pg_advisory_xact_lock(hashtext(p_shop::text),hashtext(p.employee_id::text));
 SELECT x.* INTO e FROM public.expenses x JOIN public.hr_payroll_expense_links l ON l.shop_id=x.shop_id AND l.expense_id=x.id
 WHERE l.shop_id=p_shop AND l.payroll_id=p_payroll FOR UPDATE OF x;
 IF p.status<>'APPROVED' OR e.id IS NULL OR e.status<>'ACTIVE' OR e.amount_minor<=0 OR e.paid_minor<>e.amount_minor OR p_day<e.spent_on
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
 IF paid_sum<>e.amount_minor THEN RAISE EXCEPTION 'HR_LEGACY_RETURN_AMOUNT_CONFLICT' USING ERRCODE='23514';END IF;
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
 'amountMinor',e.amount_minor::text,'returns',normalized,'sources',sources,'fiscalRevision',f.revision::text,'periodRevision',pr.revision::text,
 'openingRevision',opening.revision::text,'moneyMovement',false);
 RETURN result||jsonb_build_object('reviewDigest',encode(sha256(convert_to(result::text,'UTF8')),'hex'));
END $review$;
REVOKE ALL ON FUNCTION public.g17_hr_legacy_reversal_review(uuid,uuid,date,jsonb) FROM PUBLIC,ozzyl_app,ozzyl_hr_payroll_writer;

CREATE FUNCTION public.g17_hr_legacy_reversal_confirm(p_shop uuid,p_payroll uuid,p_day date,p_returns jsonb,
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
  SELECT jsonb_agg(jsonb_build_object('paymentId',x->>'paymentId','method',x->>'method','reference',x->>'reference','amountMinor',x->>'amountMinor') ORDER BY x->>'paymentId') INTO normalized FROM jsonb_array_elements(p_returns) x;
  IF existing.payroll_id<>p_payroll OR existing.effective_day IS DISTINCT FROM p_day OR existing.actor_id<>actor OR existing.review_digest<>p_digest
  OR existing.reason<>btrim(p_reason) OR existing.review_snapshot->'returns' IS DISTINCT FROM normalized
  THEN RAISE EXCEPTION 'HR_LEGACY_REPLAY_CONFLICT' USING ERRCODE='40001';END IF;
  FOR source IN SELECT value FROM jsonb_array_elements(existing.journals) LOOP
   SELECT * INTO j FROM public.gl_journal_entries WHERE shop_id=p_shop AND id=(source->>'journalId')::uuid;
   IF j.id IS NULL OR j.reverses_id::text IS DISTINCT FROM source->>'originalJournalId' OR j.receipt_digest IS DISTINCT FROM source->>'receiptDigest'
   THEN RAISE EXCEPTION 'HR_LEGACY_REPLAY_UNVERIFIED' USING ERRCODE='40001';END IF;
  END LOOP;
  RETURN jsonb_build_object('requestId',p_request,'journals',existing.journals,'exactReplay',true,'moneyMovement',false);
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
 RETURN jsonb_build_object('requestId',p_request,'journals',receipts,'exactReplay',false,'moneyMovement',false);
END $post$;
REVOKE ALL ON FUNCTION public.g17_hr_legacy_reversal_confirm(uuid,uuid,date,jsonb,uuid,text,text,boolean) FROM PUBLIC,ozzyl_app,ozzyl_hr_payroll_writer;
