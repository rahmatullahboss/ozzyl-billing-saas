-- GL05BH candidate-only. Supplier refund *cash-drawer receipt* may settle a
-- previously journalled supplier claim into RECORDED cash clearing, NOT bank.
-- Source locked per original payable. No app/public EXECUTE, no migration.
-- Independent V1 receipt recomputation for candidate-source journals;
-- completely private and separate from the public original-GRN readback.
CREATE FUNCTION public.g17_candidate_journal_receipt_verified(p_shop uuid,p_journal uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $proof$
DECLARE j public.gl_journal_entries%ROWTYPE; n bigint; v_expected text;
BEGIN
 IF p_shop IS NULL OR p_journal IS NULL OR NOT public.g17_chart_owner_authorized(p_shop)
 THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501';END IF;
 SELECT * INTO j FROM public.gl_journal_entries WHERE shop_id=p_shop AND id=p_journal;
 IF NOT FOUND OR j.reverses_id IS NOT NULL OR j.debit_minor<=0 OR j.credit_minor<>j.debit_minor
 OR j.lines IS NULL OR jsonb_typeof(j.lines)<>'array'
 OR jsonb_array_length(j.lines)<2 THEN RETURN false;END IF;
 v_expected:=encode(sha256(convert_to(jsonb_build_array('GL_DB_RECEIPT_V1',
 p_shop::text,j.source_kind,j.source_id,j.source_digest,
 to_char(j.effective_day,'YYYY-MM-DD'),j.fiscal_revision::text,
 j.mapping_revision::text,j.reverses_id::text,j.lines)::text,'UTF8')),'hex');
 IF j.receipt_digest IS DISTINCT FROM v_expected THEN RETURN false;END IF;
 SELECT count(*) INTO n FROM public.gl_journal_source_audit a
 WHERE a.shop_id=p_shop AND a.journal_id=j.id
 AND a.source_kind=j.source_kind AND a.source_id=j.source_id
 AND a.source_digest=j.source_digest;
 RETURN n=1 AND (SELECT count(*) FROM public.gl_journal_source_audit a WHERE a.shop_id=p_shop AND a.journal_id=j.id)=1;
END $proof$;
REVOKE ALL ON FUNCTION public.g17_candidate_journal_receipt_verified(uuid,uuid) FROM PUBLIC,ozzyl_app;

CREATE FUNCTION public.g17_post_supplier_cash_refund_candidate(p_shop uuid,p_refund uuid)
RETURNS TABLE(journal_id uuid,receipt_digest text,exact_replay boolean)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $post$
DECLARE
 v_actor uuid;
 v_refund public.purchase_supplier_refund_receipts%ROWTYPE;
 v_claim public.purchase_supplier_refund_receivables%ROWTYPE;
 v_allocation public.purchase_supplier_return_allocations%ROWTYPE;
 v_ap public.purchase_payables%ROWTYPE;
 v_drawer public.cash_drawer_events%ROWTYPE;
 v_shift public.cash_shifts%ROWTYPE;
 v_return_journal public.gl_journal_entries%ROWTYPE;
 v_prior public.gl_journal_entries%ROWTYPE;
 v_created public.gl_journal_entries%ROWTYPE;
 v_map public.gl_payment_mapping_revisions%ROWTYPE;
 v_fiscal public.gl_fiscal_policies%ROWTYPE;
 v_account public.gl_chart_accounts%ROWTYPE;
 v_adjust record;v_valid record;v_original record;
 v_claim_line jsonb;v_lines jsonb:='[]'::jsonb;
 v_slot jsonb;v_key text;v_kind text;v_line text;v_side text;
 v_digest text;v_day date;v_total numeric;
BEGIN
 IF p_shop IS NULL OR p_refund IS NULL OR NOT public.g17_chart_owner_authorized(p_shop)
 THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 SELECT s.user_id INTO v_actor FROM public.sessions s
 WHERE s.token_hash=encode(sha256(convert_to(NULLIF(current_setting('app.g17_bearer_token',true),''),'UTF8')),'hex')
 AND s.expires_at>clock_timestamp() LIMIT 1;
 IF v_actor IS NULL THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;

 SELECT * INTO v_refund FROM public.purchase_supplier_refund_receipts r
 WHERE r.shop_id=p_shop AND r.id=p_refund;
 IF NOT FOUND OR v_refund.method IS DISTINCT FROM 'CASH'
 OR v_refund.recorded_only IS DISTINCT FROM true OR v_refund.amount_minor<=0
 OR v_refund.recorded_at>clock_timestamp()
 OR v_refund.received_at>v_refund.recorded_at
 THEN RAISE EXCEPTION 'G17_SUPPLIER_REFUND_SOURCE_INVALID' USING ERRCODE='23514';END IF;
 SELECT * INTO v_claim FROM public.purchase_supplier_refund_receivables c
 WHERE c.shop_id=p_shop AND c.id=v_refund.receivable_id;
 IF NOT FOUND OR v_claim.amount_minor<=0 OR v_claim.created_at>v_refund.received_at
 THEN RAISE EXCEPTION 'G17_SUPPLIER_REFUND_CLAIM_INVALID' USING ERRCODE='23514';END IF;
 SELECT * INTO v_allocation FROM public.purchase_supplier_return_allocations a
 WHERE a.shop_id=p_shop AND a.id=v_claim.return_allocation_id
 AND a.payable_id=v_claim.payable_id;
 IF NOT FOUND OR v_allocation.receivable_minor<>v_claim.amount_minor
 THEN RAISE EXCEPTION 'G17_SUPPLIER_REFUND_ALLOCATION_INVALID' USING ERRCODE='23514';END IF;
 SELECT * INTO v_ap FROM public.purchase_payables a
 WHERE a.shop_id=p_shop AND a.id=v_claim.payable_id AND a.supplier_id=v_claim.supplier_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'G17_SUPPLIER_REFUND_AP_MISSING' USING ERRCODE='23514';END IF;

 PERFORM pg_advisory_xact_lock(hashtext('g17_grn_ap_source'),hashtext(p_shop::text||':'||v_ap.receipt_id::text));
 PERFORM 1 FROM public.purchase_payables a WHERE a.shop_id=p_shop AND a.id=v_ap.id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G17_SUPPLIER_REFUND_AP_MISSING' USING ERRCODE='23514';END IF;

 -- Do not backfill or auto-post a missing Supplier Return. Require existing
 -- immutable journal and validate a no-write exact replay against current source.
 SELECT * INTO v_return_journal FROM public.gl_journal_entries j
 WHERE j.shop_id=p_shop AND j.source_kind='SUPPLIER_RETURN_RECORDED'
 AND j.source_id=v_allocation.return_id::text;
 IF NOT FOUND OR v_return_journal.reverses_id IS NOT NULL
 OR EXISTS(SELECT 1 FROM public.gl_journal_entries j WHERE j.shop_id=p_shop
 AND j.reverses_id=v_return_journal.id)
 THEN RAISE EXCEPTION 'G17_SUPPLIER_REFUND_ORIGINAL_RETURN_JOURNAL_REQUIRED' USING ERRCODE='23514';END IF;
 IF public.g17_candidate_journal_receipt_verified(p_shop,v_return_journal.id) IS DISTINCT FROM true
 THEN RAISE EXCEPTION 'G17_SUPPLIER_REFUND_ORIGINAL_RETURN_RECEIPT_INVALID' USING ERRCODE='23514';END IF;
 SELECT * INTO v_valid FROM public.g17_post_supplier_return_candidate(p_shop,v_allocation.return_id);
 IF NOT FOUND OR v_valid.journal_id IS DISTINCT FROM v_return_journal.id
 OR v_valid.exact_replay IS DISTINCT FROM true
 OR v_valid.receipt_digest IS DISTINCT FROM v_return_journal.receipt_digest
 THEN RAISE EXCEPTION 'G17_SUPPLIER_REFUND_RETURN_REPLAY_INVALID' USING ERRCODE='23514';END IF;
 SELECT value INTO v_claim_line FROM jsonb_array_elements(v_return_journal.lines)
 WHERE value->>'lineId'='supplier-refund-receivable-debit'
 AND value->>'side'='DEBIT';
 IF NOT FOUND OR v_claim_line->>'amountMinor' IS DISTINCT FROM v_claim.amount_minor::text
 THEN RAISE EXCEPTION 'G17_SUPPLIER_REFUND_CLAIM_JOURNAL_INVALID' USING ERRCODE='23514';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.gl_journal_source_audit a WHERE a.shop_id=p_shop
 AND a.journal_id=v_return_journal.id AND a.source_kind=v_return_journal.source_kind
 AND a.source_id=v_return_journal.source_id AND a.source_digest=v_return_journal.source_digest)
 THEN RAISE EXCEPTION 'G17_SUPPLIER_REFUND_RETURN_AUDIT_MISSING' USING ERRCODE='23514';END IF;

 SELECT * INTO v_adjust FROM public.g17_grn_ap_adjustment_source_readback(p_shop,v_ap.receipt_id);
 IF v_adjust.source_consistent IS DISTINCT FROM true
 OR v_adjust.scan_overflow IS DISTINCT FROM false
 THEN RAISE EXCEPTION 'G17_SUPPLIER_REFUND_AP_SOURCE_INVALID' USING ERRCODE='23514';END IF;
 SELECT COALESCE(sum(r.amount_minor::numeric),0) INTO v_total
 FROM public.purchase_supplier_refund_receipts r
 WHERE r.shop_id=p_shop AND r.receivable_id=v_claim.id;
 IF v_total>v_claim.amount_minor OR v_total<=0
 THEN RAISE EXCEPTION 'G17_SUPPLIER_REFUND_CLAIM_OVERRECEIVED' USING ERRCODE='23514';END IF;

 SELECT * INTO v_drawer FROM public.cash_drawer_events d
 WHERE d.shop_id=p_shop AND d.supplier_refund_receipt_id=p_refund;
 IF NOT FOUND OR v_drawer.event_kind IS DISTINCT FROM 'CASH_TOPUP'
 OR v_drawer.supplier_payment_id IS NOT NULL OR v_drawer.invoice_payment_id IS NOT NULL
 OR v_drawer.amount_minor IS DISTINCT FROM v_refund.amount_minor
 OR v_drawer.actor_user_id IS DISTINCT FROM v_refund.recorded_by
 OR v_drawer.reference IS DISTINCT FROM v_refund.reference
 OR v_drawer.branch_id IS NULL
 OR v_drawer.recorded_at<v_refund.recorded_at
 OR v_drawer.recorded_at>clock_timestamp()
 THEN RAISE EXCEPTION 'G17_SUPPLIER_REFUND_DRAWER_EVIDENCE_REQUIRED' USING ERRCODE='23514'; END IF;
 SELECT * INTO v_shift FROM public.cash_shifts s
 WHERE s.shop_id=p_shop AND s.id=v_drawer.shift_id;
 IF NOT FOUND OR v_shift.branch_id IS DISTINCT FROM v_drawer.branch_id
 OR v_shift.cashier_user_id IS DISTINCT FROM v_drawer.cashier_user_id
 OR v_drawer.recorded_at<v_shift.opened_at
 OR (v_shift.closed_at IS NOT NULL AND v_drawer.recorded_at>v_shift.closed_at)
 THEN RAISE EXCEPTION 'G17_SUPPLIER_REFUND_SHIFT_EVIDENCE_INVALID' USING ERRCODE='23514';END IF;
 v_day:=(v_drawer.recorded_at AT TIME ZONE 'Asia/Dhaka')::date;
 IF v_day<v_return_journal.effective_day
 THEN RAISE EXCEPTION 'G17_SUPPLIER_REFUND_DATE_INVALID' USING ERRCODE='23514';END IF;
 v_digest:=encode(sha256(convert_to(jsonb_build_array(
 'GL_DB_SUPPLIER_CASH_REFUND_V1',p_shop::text,p_refund::text,
 v_claim.id::text,v_allocation.return_id::text,
 v_return_journal.id::text,v_return_journal.source_digest,v_return_journal.receipt_digest,
 v_claim.amount_minor::text,v_refund.amount_minor::text,v_refund.recorded_by::text,
 to_char(v_refund.received_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
 to_char(v_refund.recorded_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
 v_drawer.id::text,v_drawer.shift_id::text,v_drawer.branch_id::text,
 v_drawer.cashier_user_id::text,
 to_char(v_drawer.recorded_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
 v_drawer.reference)::text,'UTF8')),'hex');
 SELECT * INTO v_prior FROM public.gl_journal_entries j
 WHERE j.shop_id=p_shop AND j.source_kind='SUPPLIER_CASH_REFUND_RECORDED'
 AND j.source_id=p_refund::text;
 IF FOUND THEN
  IF v_prior.source_digest IS DISTINCT FROM v_digest
  OR v_prior.effective_day IS DISTINCT FROM v_day
  OR v_prior.debit_minor IS DISTINCT FROM v_refund.amount_minor
  OR v_prior.credit_minor IS DISTINCT FROM v_refund.amount_minor
  OR NOT EXISTS(SELECT 1 FROM public.gl_journal_source_audit a
   WHERE a.shop_id=p_shop AND a.journal_id=v_prior.id
   AND a.source_kind=v_prior.source_kind AND a.source_id=v_prior.source_id
   AND a.source_digest=v_digest)
  THEN RAISE EXCEPTION 'G17_SUPPLIER_REFUND_JOURNAL_CONFLICT' USING ERRCODE='40001';END IF;
  journal_id:=v_prior.id;receipt_digest:=v_prior.receipt_digest;exact_replay:=true;RETURN NEXT;RETURN;
 END IF;
 SELECT * INTO v_map FROM public.gl_payment_mapping_revisions
 WHERE shop_id=p_shop ORDER BY revision DESC LIMIT 1 FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G17_SUPPLIER_REFUND_MAPPING_MISSING' USING ERRCODE='40001';END IF;
 SELECT * INTO v_fiscal FROM public.gl_fiscal_policies WHERE shop_id=p_shop FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G17_SUPPLIER_REFUND_FISCAL_MISSING' USING ERRCODE='40001';END IF;
 FOR v_key,v_kind,v_line,v_side IN
 SELECT 'CASH_RECORDED_CLEARING','ASSET','supplier-refund-cash-clearing-debit','DEBIT'
 UNION ALL SELECT 'SUPPLIER_REFUND_RECEIVABLE','ASSET','supplier-refund-claim-credit','CREDIT'
 LOOP
 v_slot:=v_map.slots->v_key;
 IF v_slot IS NULL OR jsonb_typeof(v_slot)<>'object'
 OR NOT COALESCE(v_slot->>'accountId' ~
 '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',false)
 OR NOT COALESCE(v_slot->>'accountRevision' ~ '^[1-9][0-9]{0,15}$',false)
 THEN RAISE EXCEPTION 'G17_SUPPLIER_REFUND_MAPPING_MISSING' USING ERRCODE='40001'; END IF;
 SELECT * INTO v_account FROM public.gl_chart_accounts
 WHERE shop_id=p_shop AND id=(v_slot->>'accountId')::uuid FOR SHARE;
 IF NOT FOUND OR NOT v_account.active OR v_account.kind<>v_kind
 OR v_account.revision::text<>v_slot->>'accountRevision'
 OR (v_key='SUPPLIER_REFUND_RECEIVABLE' AND v_account.id::text<>v_claim_line->>'accountId')
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(v_lines) l
   WHERE l->>'accountId'=v_account.id::text)
 THEN RAISE EXCEPTION 'G17_SUPPLIER_REFUND_ACCOUNT_STALE_OR_CLAIM_MISMATCH' USING ERRCODE='40001';END IF;
 v_lines:=v_lines||jsonb_build_array(jsonb_build_object(
 'lineId',v_line,'accountId',v_account.id::text,
 'accountRevision',v_account.revision::text,'side',v_side,
 'amountMinor',v_refund.amount_minor::text));
 END LOOP;
 IF NOT public.g17_chart_owner_authorized(p_shop)
 THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501';END IF;
 INSERT INTO public.gl_journal_entries(shop_id,id,effective_day,source_kind,
 source_id,source_digest,fiscal_revision,mapping_revision,reverses_id,lines,
 debit_minor,credit_minor,receipt_digest)
 VALUES(p_shop,gen_random_uuid(),v_day,'SUPPLIER_CASH_REFUND_RECORDED',p_refund::text,
 v_digest,v_fiscal.revision,v_map.revision,NULL,v_lines,1,1,repeat('0',64))
 RETURNING * INTO v_created;
 INSERT INTO public.gl_journal_source_audit(shop_id,journal_id,source_kind,
 source_id,source_digest,actor_id)
 VALUES(p_shop,v_created.id,v_created.source_kind,v_created.source_id,v_digest,v_actor);
 journal_id:=v_created.id;receipt_digest:=v_created.receipt_digest;exact_replay:=false;RETURN NEXT;
END $post$;
REVOKE ALL ON FUNCTION public.g17_post_supplier_cash_refund_candidate(uuid,uuid)
 FROM PUBLIC,ozzyl_app;
