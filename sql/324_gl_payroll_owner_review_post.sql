-- Explicit, Owner-reviewed source posting, using the existing private SQL323 engine.
-- No generic app EXECUTE, automatic posting, opening balance or money movement.
CREATE TABLE public.hr_payroll_gl_reviews(
 shop_id uuid NOT NULL REFERENCES public.shops(id),
 request_id uuid NOT NULL,
 payroll_id uuid NOT NULL,
 expense_id uuid NOT NULL,
 payment_id uuid,
 journal_id uuid NOT NULL,
 actor_snapshot uuid NOT NULL,
 review_digest text NOT NULL CHECK(review_digest ~ '^[0-9a-f]{64}$'),
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 8 AND 300),
 review_snapshot jsonb NOT NULL CHECK(jsonb_typeof(review_snapshot)='object'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(shop_id,request_id), UNIQUE(shop_id,journal_id),
 FOREIGN KEY(shop_id,payroll_id) REFERENCES public.hr_payroll_revisions(shop_id,id),
 FOREIGN KEY(shop_id,expense_id) REFERENCES public.expenses(shop_id,id),
 FOREIGN KEY(shop_id,journal_id) REFERENCES public.gl_journal_entries(shop_id,id)
);
ALTER TABLE public.hr_payroll_gl_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hr_payroll_gl_reviews FORCE ROW LEVEL SECURITY;
CREATE POLICY hr_payroll_gl_review_owner ON public.hr_payroll_gl_reviews TO ozzyl_owner
 USING(public.g17_chart_owner_authorized(shop_id)) WITH CHECK(public.g17_chart_owner_authorized(shop_id));
REVOKE ALL ON public.hr_payroll_gl_reviews FROM PUBLIC,ozzyl_app,ozzyl_hr_payroll_writer;
CREATE TRIGGER hr_payroll_gl_reviews_immutable BEFORE UPDATE OR DELETE ON public.hr_payroll_gl_reviews
 FOR EACH ROW EXECUTE FUNCTION public.g17_journal_immutable();
CREATE TRIGGER hr_payroll_gl_reviews_no_truncate BEFORE TRUNCATE ON public.hr_payroll_gl_reviews
 FOR EACH STATEMENT EXECUTE FUNCTION public.g17_journal_immutable();

-- A later opening-date edit must not include already posted payroll sources.
CREATE FUNCTION public.g17_payroll_opening_cutoff_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $guard$
BEGIN
 IF EXISTS(SELECT 1 FROM public.hr_payroll_gl_reviews r JOIN public.gl_journal_entries j ON j.shop_id=r.shop_id AND j.id=r.journal_id WHERE r.shop_id=NEW.shop_id AND j.effective_day<NEW.opening_date)
 THEN RAISE EXCEPTION 'GL_PAYROLL_OPENING_CUTOFF_OVERLAP' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $guard$;
REVOKE ALL ON FUNCTION public.g17_payroll_opening_cutoff_guard() FROM PUBLIC,ozzyl_app,ozzyl_hr_payroll_writer;
CREATE TRIGGER gl_payroll_opening_cutoff_guard BEFORE INSERT OR UPDATE ON public.gl_opening_drafts FOR EACH ROW EXECUTE FUNCTION public.g17_payroll_opening_cutoff_guard();

CREATE FUNCTION public.g17_payroll_gl_review(p_shop uuid,p_payroll uuid,p_payment uuid)
 RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $review$
DECLARE
 p public.hr_payroll_revisions%ROWTYPE; l public.hr_payroll_expense_links%ROWTYPE;
 e public.expenses%ROWTYPE; ep public.expense_payments%ROWTYPE;
 origin public.gl_journal_entries%ROWTYPE; j public.gl_journal_entries%ROWTYPE;
 m public.gl_payment_mapping_revisions%ROWTYPE; f public.gl_fiscal_policies%ROWTYPE;
 pr public.gl_accounting_periods%ROWTYPE; opening public.gl_opening_drafts%ROWTYPE;
 da public.gl_chart_accounts%ROWTYPE; ca public.gl_chart_accounts%ROWTYPE;
 dslot jsonb; cslot jsonb; origmap jsonb; origdebit jsonb; origcredit jsonb;
 edigest text; digest text; kind text; sid text; day date; amount bigint;
 result jsonb; base jsonb; blockers text[]:=ARRAY[]::text[];
BEGIN
 IF p_shop IS NULL OR p_payroll IS NULL OR NOT public.g17_chart_owner_authorized(p_shop)
 THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 SELECT * INTO l FROM public.hr_payroll_expense_links WHERE shop_id=p_shop AND payroll_id=p_payroll;
 SELECT * INTO e FROM public.expenses WHERE shop_id=p_shop AND id=l.expense_id FOR SHARE;
 SELECT * INTO p FROM public.hr_payroll_revisions WHERE shop_id=p_shop AND id=p_payroll;
 IF e.id IS NULL OR p.id IS NULL OR p.status<>'APPROVED' OR e.status<>'ACTIVE'
 OR e.amount_minor<>p.base_minor+p.earnings_minor-p.deductions_minor
 OR e.paid_to IS DISTINCT FROM p.employee_name OR date_trunc('month',e.spent_on)::date<>p.period
 OR e.spent_on>(e.created_at AT TIME ZONE 'Asia/Dhaka')::date OR e.created_at>clock_timestamp()
 OR (p.deductions_minor=0 AND l.deduction_treatment<>'NONE')
 OR (p.deductions_minor>0 AND l.deduction_treatment<>'NON_PAYABLE_REDUCTION')
 OR e.paid_minor<>(SELECT COALESCE(sum(amount_minor),0) FROM public.expense_payments WHERE shop_id=p_shop AND expense_id=e.id)
 THEN RAISE EXCEPTION 'GL_PAYROLL_SOURCE_NOT_RECONCILED' USING ERRCODE='23514'; END IF;
 edigest:=encode(sha256(convert_to(jsonb_build_array('GL_DB_PAYROLL_EXPENSE_V1',
 p_shop::text,e.id::text,p.id::text,p.employee_id::text,p.revision::text,p.base_minor::text,
 p.earnings_minor::text,p.deductions_minor::text,l.deduction_treatment,l.review_reason,l.actor_snapshot::text,
 e.category_id::text,e.paid_to,e.amount_minor::text,to_char(e.spent_on,'YYYY-MM-DD'),
 to_char(e.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'))::text,'UTF8')),'hex');
 IF p_payment IS NULL THEN
 kind:='EXPENSE_RECORDED';sid:=e.id::text;day:=e.spent_on;amount:=e.amount_minor;digest:=edigest;
 ELSE
 SELECT * INTO ep FROM public.expense_payments WHERE shop_id=p_shop AND expense_id=e.id AND id=p_payment FOR SHARE;
 IF ep.id IS NULL OR ep.amount_minor<=0 OR ep.paid_on<e.spent_on OR ep.paid_on>(ep.created_at AT TIME ZONE 'Asia/Dhaka')::date
 OR ep.created_at>clock_timestamp() OR ep.method NOT IN ('CASH','MANUAL_BANK','MANUAL_MOBILE')
 OR (ep.method<>'CASH' AND length(btrim(COALESCE(ep.reference,'')))=0)
 THEN RAISE EXCEPTION 'GL_PAYROLL_PAYMENT_NOT_ELIGIBLE' USING ERRCODE='23514'; END IF;
 kind:='EXPENSE_PAYMENT_RECORDED';sid:=ep.id::text;day:=ep.paid_on;amount:=ep.amount_minor;
 SELECT * INTO origin FROM public.gl_journal_entries WHERE shop_id=p_shop AND source_kind='EXPENSE_RECORDED' AND source_id=e.id::text;
 IF origin.id IS NULL OR NOT public.g17_payroll_expense_journal_valid(p_shop,origin.id,'EXPENSE_RECORDED',e.id::text,edigest,e.amount_minor)
 OR origin.effective_day<>e.spent_on OR jsonb_array_length(origin.lines)<>2 THEN
 blockers:=array_append(blockers,'ORIGINAL_SALARY_JOURNAL_REQUIRED');
 ELSE
 SELECT value INTO origdebit FROM jsonb_array_elements(origin.lines) WHERE value->>'lineId'='salary-expense' AND value->>'side'='DEBIT' AND value->>'accountKind'='EXPENSE' AND value->>'amountMinor'=e.amount_minor::text;
 SELECT value INTO origcredit FROM jsonb_array_elements(origin.lines) WHERE value->>'lineId'='salary-payable' AND value->>'side'='CREDIT' AND value->>'accountKind'='LIABILITY' AND value->>'amountMinor'=e.amount_minor::text;
 SELECT slots INTO origmap FROM public.gl_payment_mapping_revisions WHERE shop_id=p_shop AND revision=origin.mapping_revision;
 IF origdebit IS NULL OR origcredit IS NULL OR origmap->'SALARY_EXPENSE' IS DISTINCT FROM jsonb_build_object('accountId',origdebit->>'accountId','accountRevision',origdebit->>'accountRevision')
 OR origmap->'SALARY_PAYABLE' IS DISTINCT FROM jsonb_build_object('accountId',origcredit->>'accountId','accountRevision',origcredit->>'accountRevision')
 THEN blockers:=array_append(blockers,'ORIGINAL_SALARY_ACCOUNT_MISMATCH');END IF;
 END IF;
 digest:=encode(sha256(convert_to(jsonb_build_array('GL_DB_PAYROLL_PAYMENT_V1',p_shop::text,ep.id::text,e.id::text,origin.receipt_digest,
 ep.amount_minor::text,ep.method,ep.reference,ep.recorded_by::text,to_char(ep.paid_on,'YYYY-MM-DD'),
 to_char(ep.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'))::text,'UTF8')),'hex');
 END IF;
 base:=jsonb_build_object('shopId',p_shop,'payrollId',p_payroll,'expenseId',e.id,'paymentId',p_payment,'sourceKind',kind,
 'sourceId',sid,'effectiveDay',to_char(day,'YYYY-MM-DD'),'amountMinor',amount::text,'sourceDigest',digest,
 'method',ep.method,'reference',ep.reference,'glCertified',false,'moneyMovement',false);
 SELECT * INTO j FROM public.gl_journal_entries WHERE shop_id=p_shop AND source_kind=kind AND source_id=sid;
 IF j.id IS NOT NULL THEN
 SELECT * INTO m FROM public.gl_payment_mapping_revisions WHERE shop_id=p_shop AND revision=j.mapping_revision;
 IF p_payment IS NULL THEN dslot:=m.slots->'SALARY_EXPENSE';cslot:=m.slots->'SALARY_PAYABLE';
 ELSE dslot:=jsonb_build_object('accountId',origcredit->>'accountId');cslot:=m.slots->(CASE ep.method WHEN 'CASH' THEN 'CASH_RECORDED_CLEARING' WHEN 'MANUAL_BANK' THEN 'MANUAL_BANK_CLEARING' ELSE 'MANUAL_MOBILE_CLEARING' END);END IF;
 IF cardinality(blockers)>0 OR NOT public.g17_payroll_expense_journal_valid(p_shop,j.id,kind,sid,digest,amount) OR j.effective_day<>day
 OR jsonb_array_length(j.lines)<>2 OR dslot IS NULL OR cslot IS NULL
 OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(j.lines) x WHERE x->>'lineId'=(CASE WHEN p_payment IS NULL THEN 'salary-expense' ELSE 'salary-payable' END)
 AND x->>'side'='DEBIT' AND x->>'accountKind'=(CASE WHEN p_payment IS NULL THEN 'EXPENSE' ELSE 'LIABILITY' END)
 AND x->>'accountId'=dslot->>'accountId' AND (p_payment IS NOT NULL OR x->>'accountRevision'=dslot->>'accountRevision') AND x->>'amountMinor'=amount::text)
 OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(j.lines) x WHERE x->>'lineId'=(CASE WHEN p_payment IS NULL THEN 'salary-payable' ELSE 'recorded-clearing' END)
 AND x->>'side'='CREDIT' AND x->>'accountKind'=(CASE WHEN p_payment IS NULL THEN 'LIABILITY' ELSE 'ASSET' END)
 AND x->>'accountId'=cslot->>'accountId' AND x->>'accountRevision'=cslot->>'accountRevision' AND x->>'amountMinor'=amount::text)
 THEN RETURN base||jsonb_build_object('status','BLOCKED','blockers',jsonb_build_array('JOURNAL_EVIDENCE_CONFLICT')); END IF;
 RETURN base||jsonb_build_object('status','POSTED','blockers','[]'::jsonb,'journalId',j.id,'receiptDigest',j.receipt_digest,
 'mappingRevision',j.mapping_revision::text,'lines',j.lines);
 END IF;
 -- Hold the mapping revision, account revisions and open accounting period through confirmation.
 PERFORM pg_advisory_xact_lock(hashtext('g17_payment_mapping'),hashtext(p_shop::text));
 SELECT * INTO m FROM public.gl_payment_mapping_revisions WHERE shop_id=p_shop ORDER BY revision DESC LIMIT 1 FOR SHARE;
 IF p_payment IS NULL THEN dslot:=m.slots->'SALARY_EXPENSE';cslot:=m.slots->'SALARY_PAYABLE';
 ELSE dslot:=jsonb_build_object('accountId',origcredit->>'accountId');cslot:=m.slots->(CASE ep.method WHEN 'CASH' THEN 'CASH_RECORDED_CLEARING' WHEN 'MANUAL_BANK' THEN 'MANUAL_BANK_CLEARING' ELSE 'MANUAL_MOBILE_CLEARING' END);END IF;
 IF NOT COALESCE(dslot->>'accountId' ~ '^[0-9a-f-]{36}$',false) OR NOT COALESCE(cslot->>'accountId' ~ '^[0-9a-f-]{36}$',false)
 THEN blockers:=array_append(blockers,'ACCOUNT_MAPPING_REQUIRED');
 ELSE
 PERFORM 1 FROM public.gl_chart_accounts WHERE shop_id=p_shop AND id IN ((dslot->>'accountId')::uuid,(cslot->>'accountId')::uuid) ORDER BY id FOR SHARE;
 SELECT * INTO da FROM public.gl_chart_accounts WHERE shop_id=p_shop AND id=(dslot->>'accountId')::uuid;
 SELECT * INTO ca FROM public.gl_chart_accounts WHERE shop_id=p_shop AND id=(cslot->>'accountId')::uuid;
 IF da.id IS NULL OR ca.id IS NULL OR da.id=ca.id OR NOT da.active OR NOT ca.active
 OR da.kind<>(CASE WHEN p_payment IS NULL THEN 'EXPENSE' ELSE 'LIABILITY' END)
 OR ca.kind<>(CASE WHEN p_payment IS NULL THEN 'LIABILITY' ELSE 'ASSET' END)
 OR (p_payment IS NULL AND da.revision::text IS DISTINCT FROM dslot->>'accountRevision')
 OR ca.revision::text IS DISTINCT FROM cslot->>'accountRevision'
 THEN blockers:=array_append(blockers,'ACCOUNT_MAPPING_STALE_OR_INVALID');END IF;
 END IF;
 SELECT * INTO f FROM public.gl_fiscal_policies WHERE shop_id=p_shop FOR SHARE;
 SELECT * INTO pr FROM public.gl_accounting_periods WHERE shop_id=p_shop AND period_start=date_trunc('month',day)::date FOR SHARE;
 IF f.shop_id IS NULL THEN blockers:=array_append(blockers,'FISCAL_POLICY_REQUIRED');END IF;
 IF pr.status IS DISTINCT FROM 'OPEN' THEN blockers:=array_append(blockers,'ACCOUNTING_PERIOD_NOT_OPEN');END IF;
 SELECT * INTO opening FROM public.gl_opening_drafts WHERE shop_id=p_shop FOR SHARE;
 IF opening.opening_date IS NULL THEN blockers:=array_append(blockers,'OPENING_CUTOFF_REQUIRED');
 ELSIF day<opening.opening_date THEN blockers:=array_append(blockers,'BEFORE_OPENING_CUTOFF');END IF;
 IF day>(clock_timestamp() AT TIME ZONE 'Asia/Dhaka')::date THEN blockers:=array_append(blockers,'FUTURE_DATE');END IF;
 result:=base||jsonb_build_object('status',CASE WHEN cardinality(blockers)=0 THEN 'READY' ELSE 'BLOCKED' END,
 'blockers',to_jsonb(blockers),'mappingRevision',m.revision::text,'fiscalRevision',f.revision::text,'periodRevision',pr.revision::text,
 'openingDate',opening.opening_date,'openingRevision',opening.revision::text,'openingCertified',false,'originalJournalId',origin.id,
 'lines',jsonb_build_array(jsonb_build_object('accountId',da.id,'accountRevision',da.revision::text,'accountCode',da.code,'accountName',da.name,'accountKind',da.kind,'side','DEBIT','amountMinor',amount::text),
 jsonb_build_object('accountId',ca.id,'accountRevision',ca.revision::text,'accountCode',ca.code,'accountName',ca.name,'accountKind',ca.kind,'side','CREDIT','amountMinor',amount::text)));
 RETURN result||jsonb_build_object('reviewDigest',encode(sha256(convert_to(result::text,'UTF8')),'hex'));
END $review$;
REVOKE ALL ON FUNCTION public.g17_payroll_gl_review(uuid,uuid,uuid) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.g17_payroll_gl_review(uuid,uuid,uuid) TO ozzyl_hr_payroll_writer;

CREATE FUNCTION public.g17_payroll_gl_confirm(p_shop uuid,p_payroll uuid,p_payment uuid,p_request uuid,p_review text,p_reason text)
 RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $post$
DECLARE actor uuid; eid uuid; v jsonb; existing public.hr_payroll_gl_reviews%ROWTYPE; posted record; receipt jsonb;
BEGIN
 IF NOT public.g17_chart_owner_authorized(p_shop) THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 SELECT user_id INTO actor FROM public.sessions WHERE token_hash=encode(sha256(convert_to(NULLIF(current_setting('app.g17_bearer_token',true),''),'UTF8')),'hex') AND expires_at>clock_timestamp();
 IF actor IS NULL OR p_request IS NULL OR NOT COALESCE(p_review ~ '^[0-9a-f]{64}$',false) OR p_reason IS NULL
 OR length(btrim(p_reason)) NOT BETWEEN 8 AND 300 THEN RAISE EXCEPTION 'GL_PAYROLL_REVIEW_REQUIRED' USING ERRCODE='23514'; END IF;
 SELECT expense_id INTO eid FROM public.hr_payroll_expense_links WHERE shop_id=p_shop AND payroll_id=p_payroll;
 IF eid IS NULL THEN RAISE EXCEPTION 'GL_PAYROLL_SOURCE_NOT_RECONCILED' USING ERRCODE='23514'; END IF;
 PERFORM 1 FROM public.expenses WHERE shop_id=p_shop AND id=eid FOR UPDATE;
 SELECT * INTO existing FROM public.hr_payroll_gl_reviews WHERE shop_id=p_shop AND request_id=p_request;
 v:=public.g17_payroll_gl_review(p_shop,p_payroll,p_payment);
 IF existing.request_id IS NOT NULL THEN
 IF existing.payroll_id<>p_payroll OR existing.expense_id<>eid OR existing.payment_id IS DISTINCT FROM p_payment
 OR existing.actor_snapshot<>actor OR existing.review_digest<>p_review OR existing.reason<>btrim(p_reason)
 OR v->>'status'<>'POSTED' OR v->>'journalId'<>existing.journal_id::text
 THEN RAISE EXCEPTION 'GL_PAYROLL_REPLAY_CONFLICT' USING ERRCODE='40001'; END IF;
 RETURN v||jsonb_build_object('requestId',p_request,'exactReplay',true);
 END IF;
 IF v->>'status'<>'READY' OR v->>'reviewDigest' IS DISTINCT FROM p_review
 THEN RAISE EXCEPTION 'GL_PAYROLL_REVIEW_STALE_OR_BLOCKED' USING ERRCODE='40001'; END IF;
 IF p_payment IS NULL THEN
 SELECT * INTO posted FROM public.g17_post_payroll_expense_engine(p_shop,eid,NULL,
 (v->'lines'->0->>'accountId')::uuid,(v->'lines'->0->>'accountRevision')::bigint,
 (v->'lines'->1->>'accountId')::uuid,(v->'lines'->1->>'accountRevision')::bigint);
 ELSE SELECT * INTO posted FROM public.g17_post_payroll_expense_engine(p_shop,eid,p_payment,NULL,NULL,NULL,NULL);END IF;
 receipt:=public.g17_payroll_gl_review(p_shop,p_payroll,p_payment);
 IF posted.exact_replay IS DISTINCT FROM false OR receipt->>'status'<>'POSTED'
 OR receipt->>'journalId' IS DISTINCT FROM posted.journal_id::text
 OR receipt->>'receiptDigest' IS DISTINCT FROM posted.receipt_digest
 THEN RAISE EXCEPTION 'GL_PAYROLL_RECEIPT_UNCONFIRMED' USING ERRCODE='40001'; END IF;
 IF NOT public.g17_chart_owner_authorized(p_shop) THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 INSERT INTO public.hr_payroll_gl_reviews(shop_id,request_id,payroll_id,expense_id,payment_id,journal_id,actor_snapshot,review_digest,reason,review_snapshot)
 VALUES(p_shop,p_request,p_payroll,eid,p_payment,posted.journal_id,actor,p_review,btrim(p_reason),v);
 RETURN receipt||jsonb_build_object('requestId',p_request,'exactReplay',false);
END $post$;
REVOKE ALL ON FUNCTION public.g17_payroll_gl_confirm(uuid,uuid,uuid,uuid,text,text) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.g17_payroll_gl_confirm(uuid,uuid,uuid,uuid,text,text) TO ozzyl_hr_payroll_writer;
