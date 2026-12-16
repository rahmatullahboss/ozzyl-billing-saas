-- GL05AT-ZB: UNNUMBERED / PRIVATE / DEFAULT OFF, NOT PRODUCTION.
-- Atomic VAT-bearing tracked Partial Return candidate: source is proved by ZA
-- in the SAME database transaction. GL05AM posts physical COGS as its first
-- half; a later error in Revenue/VAT journal aborts both (no EXCEPTION catch).
-- No client amounts, app EXECUTE or external settlement. No statutory policy
-- adopted by adding this development-only table/function.
CREATE TABLE public.g17_vat_partial_finance_policy_candidate(
 shop_id uuid PRIMARY KEY REFERENCES public.shops(id),
 enabled boolean NOT NULL DEFAULT false,
 original_tax_policy_version bigint NOT NULL CHECK(original_tax_policy_version>=0),
 credit_note_policy_digest text CHECK(credit_note_policy_digest~'^[a-f0-9]{64}$'),
 authorized_by uuid,
 authorized_at timestamptz
);
REVOKE ALL ON public.g17_vat_partial_finance_policy_candidate FROM PUBLIC,ozzyl_app;
ALTER TABLE public.g17_vat_partial_finance_policy_candidate ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.g17_vat_partial_finance_policy_candidate FORCE ROW LEVEL SECURITY;
CREATE POLICY g17_vat_finance_owner_policy_candidate
 ON public.g17_vat_partial_finance_policy_candidate FOR ALL TO ozzyl_owner
 USING(public.g17_chart_owner_authorized(shop_id))
 WITH CHECK(public.g17_chart_owner_authorized(shop_id));

CREATE FUNCTION public.g17_post_tracked_partial_vat_pair_candidate(
 p_shop uuid,p_invoice uuid,p_document uuid
) RETURNS TABLE(cogs_journal_id uuid,revenue_vat_journal_id uuid,
 revenue_vat_receipt_digest text,exact_replay boolean)
 LANGUAGE plpgsql VOLATILE SECURITY DEFINER
 SET search_path=pg_catalog,public AS $vatpair$
DECLARE
 v_actor uuid;v_source record;v_previous_source record;
 v_inv public.invoices%ROWTYPE;v_tax public.invoice_tax_snapshots%ROWTYPE;
 v_policy public.g17_vat_partial_finance_policy_candidate%ROWTYPE;
 v_orig public.gl_journal_entries%ROWTYPE;
 v_existing public.gl_journal_entries%ROWTYPE;
 v_created public.gl_journal_entries%ROWTYPE;
 v_previous public.gl_journal_entries%ROWTYPE;
 v_doc public.invoice_order_partial_returns%ROWTYPE;
 v_cogs record;v_map public.gl_payment_mapping_revisions%ROWTYPE;
 v_fiscal public.gl_fiscal_policies%ROWTYPE;
 v_ar public.gl_chart_accounts%ROWTYPE;
 v_rev public.gl_chart_accounts%ROWTYPE;
 v_tax_acct public.gl_chart_accounts%ROWTYPE;
 v_slot jsonb;v_account public.gl_chart_accounts%ROWTYPE;
 v_original_account text;v_kind text;v_key text;
 v_lines jsonb;v_sid text;
 v_prior_count int:=0;v_before_target boolean:=true;
 v_seen_target boolean:=false;
BEGIN
 IF p_shop IS NULL OR p_invoice IS NULL OR p_document IS NULL OR
   NULLIF(current_setting('app.shop_id',true),'')::uuid IS DISTINCT FROM p_shop
   OR NOT public.g17_chart_owner_authorized(p_shop)
 THEN RAISE EXCEPTION 'G17_ZB_OWNER_TENANT_REQUIRED' USING ERRCODE='42501'; END IF;
 SELECT s.user_id INTO v_actor FROM public.sessions s
   WHERE s.token_hash=encode(sha256(convert_to(
     NULLIF(current_setting('app.g17_bearer_token',true),''),'UTF8')),'hex')
   AND s.expires_at>clock_timestamp() LIMIT 1;
 IF v_actor IS NULL THEN RAISE EXCEPTION 'G17_ZB_OWNER_SESSION_REQUIRED'
   USING ERRCODE='42501'; END IF;

 -- Independently signed policy is NOT adopted. Default OFF even for Owner.
 -- A disposable test may explicitly enable only inside that isolated DB.
 SELECT * INTO v_policy FROM public.g17_vat_partial_finance_policy_candidate p
   WHERE p.shop_id=p_shop FOR SHARE;
 IF NOT FOUND OR v_policy.enabled IS DISTINCT FROM true
   OR v_policy.authorized_by IS NULL OR v_policy.authorized_at IS NULL
   OR v_policy.credit_note_policy_digest IS NULL
   OR v_policy.credit_note_policy_digest !~ '^[a-f0-9]{64}
 THEN RAISE EXCEPTION 'G17_ZB_STATUTORY_VAT_POLICY_NOT_ADOPTED'
   USING ERRCODE='42501'; END IF;

 SELECT * INTO v_source FROM public.g17_lock_vat_partial_finance_source_candidate(
   p_shop,p_invoice,p_document);
 IF v_source.source_digest !~ '^[a-f0-9]{64}$'
   OR v_source.net_credit_minor<=0 OR v_source.vat_credit_minor<=0
 THEN RAISE EXCEPTION 'G17_ZB_VERIFIED_SOURCE_REQUIRED' USING ERRCODE='40001'; END IF;
 SELECT * INTO v_tax FROM public.invoice_tax_snapshots t
   WHERE t.shop_id=p_shop AND t.invoice_id=p_invoice FOR SHARE;
 IF NOT FOUND OR v_tax.policy_version IS DISTINCT FROM v_policy.original_tax_policy_version
 THEN RAISE EXCEPTION 'G17_ZB_POLICY_VERSION_MISMATCH' USING ERRCODE='42501'; END IF;
 SELECT * INTO v_inv FROM public.invoices i
   WHERE i.shop_id=p_shop AND i.id=p_invoice FOR SHARE;
 SELECT * INTO v_orig FROM public.gl_journal_entries j
   WHERE j.shop_id=p_shop AND j.source_kind='TRACKED_INVOICE_ISSUED'
     AND j.source_id=p_invoice::text FOR SHARE;
 IF v_inv.id IS NULL OR v_orig.id IS NULL
  OR v_orig.receipt_digest IS DISTINCT FROM v_source.original_invoice_receipt_digest
  OR jsonb_array_length(v_orig.lines)<>3
 THEN RAISE EXCEPTION 'G17_ZB_ORIGINAL_BOOKED_SPLIT_REQUIRED'
   USING ERRCODE='40001'; END IF;
 SELECT * INTO v_map FROM public.gl_payment_mapping_revisions
   WHERE shop_id=p_shop ORDER BY revision DESC LIMIT 1 FOR SHARE;
 SELECT * INTO v_fiscal FROM public.gl_fiscal_policies
   WHERE shop_id=p_shop FOR SHARE;
 IF v_map.revision IS NULL OR v_fiscal.revision IS NULL OR
   NOT EXISTS(SELECT 1 FROM public.gl_accounting_periods p
      WHERE p.shop_id=p_shop
      AND p.period_start=date_trunc('month',v_source.effective_day::timestamp)::date
      AND p.status='OPEN')
 THEN RAISE EXCEPTION 'G17_ZB_FISCAL_MAPPING_OR_PERIOD_CLOSED'
   USING ERRCODE='40001'; END IF;

 -- Keep the original posted chart identity: a changed mapping cannot silently
 -- debit a different liability or AR account for this historical original.
 FOR v_key,v_kind IN
   SELECT 'RECEIVABLE','ASSET' UNION ALL
   SELECT 'SALES_REVENUE','REVENUE' UNION ALL
   SELECT 'SALES_TAX_PAYABLE','LIABILITY'
 LOOP
   v_slot:=v_map.slots->v_key;
   IF jsonb_typeof(v_slot) IS DISTINCT FROM 'object' OR
     NOT COALESCE((v_slot->>'accountId')~
        '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$',false)
     OR NOT COALESCE((v_slot->>'accountRevision')~'^[1-9][0-9]{0,15}$',false)
   THEN RAISE EXCEPTION 'G17_ZB_CURRENT_MAPPING_MISSING' USING ERRCODE='40001'; END IF;
   SELECT * INTO v_account FROM public.gl_chart_accounts a
     WHERE a.shop_id=p_shop AND a.id=(v_slot->>'accountId')::uuid FOR SHARE;
   IF NOT FOUND OR v_account.active IS DISTINCT FROM true
     OR v_account.kind IS DISTINCT FROM v_kind
     OR v_account.revision::text IS DISTINCT FROM v_slot->>'accountRevision'
   THEN RAISE EXCEPTION 'G17_ZB_CURRENT_CHART_ACCOUNT_STALE'
     USING ERRCODE='40001'; END IF;
   SELECT j->>'accountId' INTO v_original_account
     FROM jsonb_array_elements(v_orig.lines) j WHERE
      j->>'lineId'=CASE v_key WHEN 'RECEIVABLE' THEN 'receivable'
        WHEN 'SALES_REVENUE' THEN 'revenue' ELSE 'sales-tax' END;
   IF v_original_account IS DISTINCT FROM v_account.id::text
   THEN RAISE EXCEPTION 'G17_ZB_HISTORIC_ACCOUNT_ID_CHANGED' USING ERRCODE='40001'; END IF;
   IF v_key='RECEIVABLE' THEN v_ar:=v_account;
   ELSIF v_key='SALES_REVENUE' THEN v_rev:=v_account;
   ELSE v_tax_acct:=v_account; END IF;
 END LOOP;
 IF v_ar.id=v_rev.id OR v_ar.id=v_tax_acct.id OR v_rev.id=v_tax_acct.id
 THEN RAISE EXCEPTION 'G17_ZB_DISTINCT_ACCOUNT_IDS_REQUIRED' USING ERRCODE='40001'; END IF;

 -- All earlier VAT Return documents MUST have independently recomputable,
 -- audited VAT journals. Reject gaps, later documents posted before earlier,
 -- tampered source or unrecognized duplicate/legacy return journals.
 FOR v_doc IN SELECT d.* FROM public.invoice_order_partial_returns d
   WHERE d.shop_id=p_shop AND d.invoice_id=p_invoice
   ORDER BY d.recorded_at,d.id LIMIT 51
 LOOP
   v_sid:=p_invoice::text||':'||v_doc.id::text;
   SELECT * INTO v_previous FROM public.gl_journal_entries j
     WHERE j.shop_id=p_shop AND
       j.source_kind='TRACKED_PARTIAL_VAT_REVENUE_CREDIT'
       AND j.source_id=v_sid FOR SHARE;
   IF v_doc.id=p_document THEN
     v_seen_target:=true;v_before_target:=false;
     IF FOUND THEN v_existing:=v_previous; END IF;
   ELSIF v_before_target AND NOT FOUND THEN
     RAISE EXCEPTION 'G17_ZB_PREVIOUS_VAT_JOURNAL_MISSING'
       USING ERRCODE='40001';
   ELSIF NOT v_before_target AND FOUND AND v_existing.id IS NULL THEN
     RAISE EXCEPTION 'G17_ZB_LATER_JOURNAL_EXISTS_OUT_OF_ORDER'
       USING ERRCODE='40001';
   END IF;
   IF v_previous.id IS NOT NULL THEN
     SELECT * INTO v_previous_source FROM
       public.g17_lock_vat_partial_finance_source_candidate(
         p_shop,p_invoice,v_doc.id);
     IF v_previous.source_digest IS DISTINCT FROM v_previous_source.source_digest
       OR v_previous.debit_minor IS DISTINCT FROM v_previous_source.total_credit_minor
       OR v_previous.credit_minor IS DISTINCT FROM v_previous_source.total_credit_minor
       OR v_previous.reverses_id IS NOT NULL
       OR v_previous.effective_day IS DISTINCT FROM v_previous_source.effective_day
       OR jsonb_array_length(v_previous.lines)<>3
       OR (SELECT count(*) FROM public.gl_journal_source_audit a
           WHERE a.shop_id=p_shop AND a.journal_id=v_previous.id
             AND a.source_kind=v_previous.source_kind AND a.source_id=v_sid
             AND a.source_digest=v_previous.source_digest)<>1
       OR (SELECT count(*) FROM jsonb_array_elements(v_previous.lines) l
           WHERE (l->>'lineId'='partial-revenue-reduction'
               AND l->>'side'='DEBIT'
               AND l->>'accountId'=v_rev.id::text
               AND l->>'amountMinor'=v_previous_source.net_credit_minor::text)
            OR (l->>'lineId'='partial-vat-liability-reduction'
               AND l->>'side'='DEBIT'
               AND l->>'accountId'=v_tax_acct.id::text
               AND l->>'amountMinor'=v_previous_source.vat_credit_minor::text)
            OR (l->>'lineId'='partial-receivable-credit'
               AND l->>'side'='CREDIT'
               AND l->>'accountId'=v_ar.id::text
               AND l->>'amountMinor'=v_previous_source.total_credit_minor::text))<>3
     THEN RAISE EXCEPTION 'G17_ZB_PREVIOUS_VAT_JOURNAL_SOURCE_CONFLICT'
       USING ERRCODE='40001'; END IF;
     v_prior_count:=v_prior_count+1;
   END IF;
 END LOOP;
 IF NOT v_seen_target OR v_prior_count>50
   OR EXISTS(SELECT 1 FROM public.gl_journal_entries j
       WHERE j.shop_id=p_shop
        AND j.source_kind='TRACKED_PARTIAL_VAT_REVENUE_CREDIT'
        AND j.source_id LIKE (p_invoice::text||':%')
        AND NOT EXISTS(SELECT 1 FROM public.invoice_order_partial_returns d
          WHERE d.shop_id=p_shop AND d.invoice_id=p_invoice
           AND j.source_id=p_invoice::text||':'||d.id::text))
   OR EXISTS(SELECT 1 FROM public.gl_journal_entries j
       WHERE j.shop_id=p_shop
         AND j.source_kind='TRACKED_PARTIAL_ZERO_TAX_CREDIT'
         AND j.source_id LIKE (p_invoice::text||':%'))
 THEN RAISE EXCEPTION 'G17_ZB_PRIOR_JOURNAL_COVERAGE_CONFLICT'
   USING ERRCODE='40001'; END IF;
 v_lines:=jsonb_build_array(
   jsonb_build_object('lineId','partial-revenue-reduction',
     'accountId',v_rev.id::text,'accountRevision',v_rev.revision::text,
     'side','DEBIT','amountMinor',v_source.net_credit_minor::text),
   jsonb_build_object('lineId','partial-vat-liability-reduction',
     'accountId',v_tax_acct.id::text,'accountRevision',v_tax_acct.revision::text,
     'side','DEBIT','amountMinor',v_source.vat_credit_minor::text),
   jsonb_build_object('lineId','partial-receivable-credit',
     'accountId',v_ar.id::text,'accountRevision',v_ar.revision::text,
     'side','CREDIT','amountMinor',v_source.total_credit_minor::text));

 -- This COGS function is existing GL05AM, not a duplicate expense engine.
 -- It recomputes the same locked physical source, all prior COGS receipts,
 -- original-cost ceiling and current COGS chart. Revenue failure aborts both.
 SELECT * INTO v_cogs FROM public.g17_post_tracked_partial_cogs_engine(
   p_shop,p_invoice,p_document);
 IF v_cogs.journal_id IS NULL OR v_cogs.receipt_digest IS NULL
 THEN RAISE EXCEPTION 'G17_ZB_COGS_PAIR_NOT_BOOKED' USING ERRCODE='40001'; END IF;
 IF v_existing.id IS NOT NULL THEN
   IF v_existing.source_digest IS DISTINCT FROM v_source.source_digest
     OR v_existing.receipt_digest IS NULL
   THEN RAISE EXCEPTION 'G17_ZB_EXACT_REPLAY_CONFLICT'
     USING ERRCODE='40001'; END IF;
   cogs_journal_id:=v_cogs.journal_id;
   revenue_vat_journal_id:=v_existing.id;
   revenue_vat_receipt_digest:=v_existing.receipt_digest;
   exact_replay:=true;RETURN NEXT;RETURN;
 END IF;
 IF NOT public.g17_chart_owner_authorized(p_shop)
 THEN RAISE EXCEPTION 'G17_ZB_OWNER_REVOKED' USING ERRCODE='42501'; END IF;
 INSERT INTO public.gl_journal_entries(shop_id,id,effective_day,source_kind,
   source_id,source_digest,fiscal_revision,mapping_revision,reverses_id,
   lines,debit_minor,credit_minor,receipt_digest)
 VALUES(p_shop,gen_random_uuid(),v_source.effective_day,
   'TRACKED_PARTIAL_VAT_REVENUE_CREDIT',
   p_invoice::text||':'||p_document::text,v_source.source_digest,
   v_fiscal.revision,v_map.revision,NULL,v_lines,1,1,repeat('0',64))
 RETURNING * INTO v_created;
 INSERT INTO public.gl_journal_source_audit(shop_id,journal_id,source_kind,
   source_id,source_digest,actor_id)
 VALUES(p_shop,v_created.id,'TRACKED_PARTIAL_VAT_REVENUE_CREDIT',
  p_invoice::text||':'||p_document::text,v_source.source_digest,v_actor);
 cogs_journal_id:=v_cogs.journal_id;revenue_vat_journal_id:=v_created.id;
 revenue_vat_receipt_digest:=v_created.receipt_digest;exact_replay:=false;
 RETURN NEXT;
END $vatpair$;
REVOKE ALL ON FUNCTION
 public.g17_post_tracked_partial_vat_pair_candidate(uuid,uuid,uuid)
 FROM PUBLIC,ozzyl_app;

 THEN RAISE EXCEPTION 'G17_ZB_STATUTORY_VAT_POLICY_NOT_ADOPTED'
   USING ERRCODE='42501'; END IF;

 SELECT * INTO v_source FROM public.g17_lock_vat_partial_finance_source_candidate(
   p_shop,p_invoice,p_document);
 IF v_source.source_digest !~ '^[a-f0-9]{64}$'
   OR v_source.net_credit_minor<=0 OR v_source.vat_credit_minor<=0
 THEN RAISE EXCEPTION 'G17_ZB_VERIFIED_SOURCE_REQUIRED' USING ERRCODE='40001'; END IF;
 SELECT * INTO v_tax FROM public.invoice_tax_snapshots t
   WHERE t.shop_id=p_shop AND t.invoice_id=p_invoice FOR SHARE;
 IF NOT FOUND OR v_tax.policy_version IS DISTINCT FROM v_policy.original_tax_policy_version
 THEN RAISE EXCEPTION 'G17_ZB_POLICY_VERSION_MISMATCH' USING ERRCODE='42501'; END IF;
 SELECT * INTO v_inv FROM public.invoices i
   WHERE i.shop_id=p_shop AND i.id=p_invoice FOR SHARE;
 SELECT * INTO v_orig FROM public.gl_journal_entries j
   WHERE j.shop_id=p_shop AND j.source_kind='TRACKED_INVOICE_ISSUED'
     AND j.source_id=p_invoice::text FOR SHARE;
 IF v_inv.id IS NULL OR v_orig.id IS NULL
  OR v_orig.receipt_digest IS DISTINCT FROM v_source.original_invoice_receipt_digest
  OR jsonb_array_length(v_orig.lines)<>3
 THEN RAISE EXCEPTION 'G17_ZB_ORIGINAL_BOOKED_SPLIT_REQUIRED'
   USING ERRCODE='40001'; END IF;
 SELECT * INTO v_map FROM public.gl_payment_mapping_revisions
   WHERE shop_id=p_shop ORDER BY revision DESC LIMIT 1 FOR SHARE;
 SELECT * INTO v_fiscal FROM public.gl_fiscal_policies
   WHERE shop_id=p_shop FOR SHARE;
 IF v_map.revision IS NULL OR v_fiscal.revision IS NULL OR
   NOT EXISTS(SELECT 1 FROM public.gl_accounting_periods p
      WHERE p.shop_id=p_shop
      AND p.period_start=date_trunc('month',v_source.effective_day::timestamp)::date
      AND p.status='OPEN')
 THEN RAISE EXCEPTION 'G17_ZB_FISCAL_MAPPING_OR_PERIOD_CLOSED'
   USING ERRCODE='40001'; END IF;

 -- Keep the original posted chart identity: a changed mapping cannot silently
 -- debit a different liability or AR account for this historical original.
 FOR v_key,v_kind IN
   SELECT 'RECEIVABLE','ASSET' UNION ALL
   SELECT 'SALES_REVENUE','REVENUE' UNION ALL
   SELECT 'SALES_TAX_PAYABLE','LIABILITY'
 LOOP
   v_slot:=v_map.slots->v_key;
   IF jsonb_typeof(v_slot) IS DISTINCT FROM 'object' OR
     NOT COALESCE((v_slot->>'accountId')~
        '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$',false)
     OR NOT COALESCE((v_slot->>'accountRevision')~'^[1-9][0-9]{0,15}$',false)
   THEN RAISE EXCEPTION 'G17_ZB_CURRENT_MAPPING_MISSING' USING ERRCODE='40001'; END IF;
   SELECT * INTO v_account FROM public.gl_chart_accounts a
     WHERE a.shop_id=p_shop AND a.id=(v_slot->>'accountId')::uuid FOR SHARE;
   IF NOT FOUND OR v_account.active IS DISTINCT FROM true
     OR v_account.kind IS DISTINCT FROM v_kind
     OR v_account.revision::text IS DISTINCT FROM v_slot->>'accountRevision'
   THEN RAISE EXCEPTION 'G17_ZB_CURRENT_CHART_ACCOUNT_STALE'
     USING ERRCODE='40001'; END IF;
   SELECT j->>'accountId' INTO v_original_account
     FROM jsonb_array_elements(v_orig.lines) j WHERE
      j->>'lineId'=CASE v_key WHEN 'RECEIVABLE' THEN 'receivable'
        WHEN 'SALES_REVENUE' THEN 'revenue' ELSE 'sales-tax' END;
   IF v_original_account IS DISTINCT FROM v_account.id::text
   THEN RAISE EXCEPTION 'G17_ZB_HISTORIC_ACCOUNT_ID_CHANGED' USING ERRCODE='40001'; END IF;
   IF v_key='RECEIVABLE' THEN v_ar:=v_account;
   ELSIF v_key='SALES_REVENUE' THEN v_rev:=v_account;
   ELSE v_tax_acct:=v_account; END IF;
 END LOOP;
 IF v_ar.id=v_rev.id OR v_ar.id=v_tax_acct.id OR v_rev.id=v_tax_acct.id
 THEN RAISE EXCEPTION 'G17_ZB_DISTINCT_ACCOUNT_IDS_REQUIRED' USING ERRCODE='40001'; END IF;

 -- All earlier VAT Return documents MUST have independently recomputable,
 -- audited VAT journals. Reject gaps, later documents posted before earlier,
 -- tampered source or unrecognized duplicate/legacy return journals.
 FOR v_doc IN SELECT d.* FROM public.invoice_order_partial_returns d
   WHERE d.shop_id=p_shop AND d.invoice_id=p_invoice
   ORDER BY d.recorded_at,d.id LIMIT 51
 LOOP
   v_sid:=p_invoice::text||':'||v_doc.id::text;
   SELECT * INTO v_previous FROM public.gl_journal_entries j
     WHERE j.shop_id=p_shop AND
       j.source_kind='TRACKED_PARTIAL_VAT_REVENUE_CREDIT'
       AND j.source_id=v_sid FOR SHARE;
   IF v_doc.id=p_document THEN
     v_seen_target:=true;v_before_target:=false;
     IF FOUND THEN v_existing:=v_previous; END IF;
   ELSIF v_before_target AND NOT FOUND THEN
     RAISE EXCEPTION 'G17_ZB_PREVIOUS_VAT_JOURNAL_MISSING'
       USING ERRCODE='40001';
   ELSIF NOT v_before_target AND FOUND AND v_existing.id IS NULL THEN
     RAISE EXCEPTION 'G17_ZB_LATER_JOURNAL_EXISTS_OUT_OF_ORDER'
       USING ERRCODE='40001';
   END IF;
   IF v_previous.id IS NOT NULL THEN
     SELECT * INTO v_previous_source FROM
       public.g17_lock_vat_partial_finance_source_candidate(
         p_shop,p_invoice,v_doc.id);
     IF v_previous.source_digest IS DISTINCT FROM v_previous_source.source_digest
       OR v_previous.debit_minor IS DISTINCT FROM v_previous_source.total_credit_minor
       OR v_previous.credit_minor IS DISTINCT FROM v_previous_source.total_credit_minor
       OR v_previous.reverses_id IS NOT NULL
       OR v_previous.effective_day IS DISTINCT FROM v_previous_source.effective_day
       OR jsonb_array_length(v_previous.lines)<>3
       OR (SELECT count(*) FROM public.gl_journal_source_audit a
           WHERE a.shop_id=p_shop AND a.journal_id=v_previous.id
             AND a.source_kind=v_previous.source_kind AND a.source_id=v_sid
             AND a.source_digest=v_previous.source_digest)<>1
       OR (SELECT count(*) FROM jsonb_array_elements(v_previous.lines) l
           WHERE (l->>'lineId'='partial-revenue-reduction'
               AND l->>'side'='DEBIT'
               AND l->>'accountId'=v_rev.id::text
               AND l->>'amountMinor'=v_previous_source.net_credit_minor::text)
            OR (l->>'lineId'='partial-vat-liability-reduction'
               AND l->>'side'='DEBIT'
               AND l->>'accountId'=v_tax_acct.id::text
               AND l->>'amountMinor'=v_previous_source.vat_credit_minor::text)
            OR (l->>'lineId'='partial-receivable-credit'
               AND l->>'side'='CREDIT'
               AND l->>'accountId'=v_ar.id::text
               AND l->>'amountMinor'=v_previous_source.total_credit_minor::text))<>3
     THEN RAISE EXCEPTION 'G17_ZB_PREVIOUS_VAT_JOURNAL_SOURCE_CONFLICT'
       USING ERRCODE='40001'; END IF;
     v_prior_count:=v_prior_count+1;
   END IF;
 END LOOP;
 IF NOT v_seen_target OR v_prior_count>50
   OR EXISTS(SELECT 1 FROM public.gl_journal_entries j
       WHERE j.shop_id=p_shop
        AND j.source_kind='TRACKED_PARTIAL_VAT_REVENUE_CREDIT'
        AND j.source_id LIKE (p_invoice::text||':%')
        AND NOT EXISTS(SELECT 1 FROM public.invoice_order_partial_returns d
          WHERE d.shop_id=p_shop AND d.invoice_id=p_invoice
           AND j.source_id=p_invoice::text||':'||d.id::text))
   OR EXISTS(SELECT 1 FROM public.gl_journal_entries j
       WHERE j.shop_id=p_shop
         AND j.source_kind='TRACKED_PARTIAL_ZERO_TAX_CREDIT'
         AND j.source_id LIKE (p_invoice::text||':%'))
 THEN RAISE EXCEPTION 'G17_ZB_PRIOR_JOURNAL_COVERAGE_CONFLICT'
   USING ERRCODE='40001'; END IF;
 v_lines:=jsonb_build_array(
   jsonb_build_object('lineId','partial-revenue-reduction',
     'accountId',v_rev.id::text,'accountRevision',v_rev.revision::text,
     'side','DEBIT','amountMinor',v_source.net_credit_minor::text),
   jsonb_build_object('lineId','partial-vat-liability-reduction',
     'accountId',v_tax_acct.id::text,'accountRevision',v_tax_acct.revision::text,
     'side','DEBIT','amountMinor',v_source.vat_credit_minor::text),
   jsonb_build_object('lineId','partial-receivable-credit',
     'accountId',v_ar.id::text,'accountRevision',v_ar.revision::text,
     'side','CREDIT','amountMinor',v_source.total_credit_minor::text));

 -- This COGS function is existing GL05AM, not a duplicate expense engine.
 -- It recomputes the same locked physical source, all prior COGS receipts,
 -- original-cost ceiling and current COGS chart. Revenue failure aborts both.
 SELECT * INTO v_cogs FROM public.g17_post_tracked_partial_cogs_engine(
   p_shop,p_invoice,p_document);
 IF v_cogs.journal_id IS NULL OR v_cogs.receipt_digest IS NULL
 THEN RAISE EXCEPTION 'G17_ZB_COGS_PAIR_NOT_BOOKED' USING ERRCODE='40001'; END IF;
 IF v_existing.id IS NOT NULL THEN
   IF v_existing.source_digest IS DISTINCT FROM v_source.source_digest
     OR v_existing.receipt_digest IS NULL
   THEN RAISE EXCEPTION 'G17_ZB_EXACT_REPLAY_CONFLICT'
     USING ERRCODE='40001'; END IF;
   cogs_journal_id:=v_cogs.journal_id;
   revenue_vat_journal_id:=v_existing.id;
   revenue_vat_receipt_digest:=v_existing.receipt_digest;
   exact_replay:=true;RETURN NEXT;RETURN;
 END IF;
 IF NOT public.g17_chart_owner_authorized(p_shop)
 THEN RAISE EXCEPTION 'G17_ZB_OWNER_REVOKED' USING ERRCODE='42501'; END IF;
 INSERT INTO public.gl_journal_entries(shop_id,id,effective_day,source_kind,
   source_id,source_digest,fiscal_revision,mapping_revision,reverses_id,
   lines,debit_minor,credit_minor,receipt_digest)
 VALUES(p_shop,gen_random_uuid(),v_source.effective_day,
   'TRACKED_PARTIAL_VAT_REVENUE_CREDIT',
   p_invoice::text||':'||p_document::text,v_source.source_digest,
   v_fiscal.revision,v_map.revision,NULL,v_lines,1,1,repeat('0',64))
 RETURNING * INTO v_created;
 INSERT INTO public.gl_journal_source_audit(shop_id,journal_id,source_kind,
   source_id,source_digest,actor_id)
 VALUES(p_shop,v_created.id,'TRACKED_PARTIAL_VAT_REVENUE_CREDIT',
  p_invoice::text||':'||p_document::text,v_source.source_digest,v_actor);
 cogs_journal_id:=v_cogs.journal_id;revenue_vat_journal_id:=v_created.id;
 revenue_vat_receipt_digest:=v_created.receipt_digest;exact_replay:=false;
 RETURN NEXT;
END $vatpair$;
REVOKE ALL ON FUNCTION
 public.g17_post_tracked_partial_vat_pair_candidate(uuid,uuid,uuid)
 FROM PUBLIC,ozzyl_app;
