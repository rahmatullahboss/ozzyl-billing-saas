-- GL05BF: candidate ONLY, not in canonical manifest. Cash-drawer evidenced supplier
-- payment -> original AP liability / recorded cash clearing. Never moves cash,
-- never certifies a bank or provider payment; no runtime grants or API.
CREATE FUNCTION public.g17_post_supplier_cash_payment_candidate(p_shop uuid,p_payment uuid)
RETURNS TABLE(journal_id uuid,receipt_digest text,exact_replay boolean)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $post$
DECLARE
 v_actor uuid; v_payment public.purchase_supplier_payments%ROWTYPE;
 v_ap public.purchase_payables%ROWTYPE; v_drawer public.cash_drawer_events%ROWTYPE;
 v_shift public.cash_shifts%ROWTYPE; v_original public.gl_journal_entries%ROWTYPE;
 v_prior public.gl_journal_entries%ROWTYPE; v_created public.gl_journal_entries%ROWTYPE;
 v_map public.gl_payment_mapping_revisions%ROWTYPE; v_fiscal public.gl_fiscal_policies%ROWTYPE;
 v_account public.gl_chart_accounts%ROWTYPE; v_core record; v_receipt record; v_adjust record;
 v_ap_line jsonb; v_slot jsonb; v_lines jsonb:='[]'::jsonb;
 v_digest text; v_day date; v_key text; v_kind text; v_line text; v_side text;
BEGIN
 IF p_shop IS NULL OR p_payment IS NULL OR NOT public.g17_chart_owner_authorized(p_shop)
 THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 SELECT user_id INTO v_actor FROM public.sessions WHERE
 token_hash=encode(sha256(convert_to(NULLIF(current_setting('app.g17_bearer_token',true),''),'UTF8')),'hex')
 AND expires_at>clock_timestamp() LIMIT 1;
 IF v_actor IS NULL THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 SELECT * INTO v_payment FROM public.purchase_supplier_payments WHERE shop_id=p_shop AND id=p_payment;
 IF NOT FOUND OR v_payment.method IS DISTINCT FROM 'CASH' OR v_payment.recorded_only IS DISTINCT FROM true
 OR v_payment.amount_minor<=0 OR v_payment.recorded_at>clock_timestamp()
 THEN RAISE EXCEPTION 'G17_SUPPLIER_CASH_PAYMENT_SOURCE_INVALID' USING ERRCODE='23514'; END IF;
 SELECT * INTO v_ap FROM public.purchase_payables WHERE shop_id=p_shop AND id=v_payment.payable_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'G17_SUPPLIER_CASH_AP_MISSING' USING ERRCODE='23514'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('g17_grn_ap_source'),hashtext(p_shop::text||':'||v_ap.receipt_id::text));
 PERFORM 1 FROM public.purchase_payables WHERE shop_id=p_shop AND id=v_ap.id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G17_SUPPLIER_CASH_AP_MISSING' USING ERRCODE='23514'; END IF;
 SELECT * INTO v_core FROM public.g17_recompute_grn_ap_source_digest_core(p_shop,v_ap.receipt_id,false);
 SELECT * INTO v_receipt FROM public.g17_recompute_grn_ap_journal_receipt(p_shop,v_ap.receipt_id);
 SELECT * INTO v_adjust FROM public.g17_grn_ap_adjustment_source_readback(p_shop,v_ap.receipt_id);
 IF v_core.source_verified IS DISTINCT FROM true OR v_core.digest_matches IS DISTINCT FROM true
 OR v_receipt.journal_found IS DISTINCT FROM true OR v_receipt.receipt_digest_matches IS DISTINCT FROM true
 OR v_receipt.audit_matches IS DISTINCT FROM true OR v_receipt.journal_lines_valid IS DISTINCT FROM true
 OR v_core.source_amount_minor IS DISTINCT FROM v_receipt.booked_amount_minor
 OR v_adjust.source_consistent IS DISTINCT FROM true
 THEN RAISE EXCEPTION 'G17_SUPPLIER_CASH_ORIGINAL_PROOF_REQUIRED' USING ERRCODE='23514'; END IF;
 SELECT * INTO v_original FROM public.gl_journal_entries j WHERE j.shop_id=p_shop
 AND j.source_kind='PURCHASE_GRN_AP_VERIFIED' AND j.source_id=v_ap.receipt_id::text;
 IF NOT FOUND OR EXISTS(SELECT 1 FROM public.gl_journal_entries j WHERE j.shop_id=p_shop AND j.reverses_id=v_original.id)
 THEN RAISE EXCEPTION 'G17_SUPPLIER_CASH_ORIGINAL_JOURNAL_INVALID' USING ERRCODE='23514'; END IF;
 SELECT value INTO v_ap_line FROM jsonb_array_elements(v_original.lines) WHERE value->>'lineId'='supplier-ap-credit';
 IF NOT FOUND THEN RAISE EXCEPTION 'G17_SUPPLIER_CASH_ORIGINAL_AP_MISSING' USING ERRCODE='23514'; END IF;
 SELECT * INTO v_drawer FROM public.cash_drawer_events d WHERE d.shop_id=p_shop AND d.supplier_payment_id=p_payment;
 IF NOT FOUND OR v_drawer.event_kind IS DISTINCT FROM 'CASH_PAID_OUT'
 OR v_drawer.supplier_refund_receipt_id IS NOT NULL OR v_drawer.invoice_payment_id IS NOT NULL
 OR v_drawer.amount_minor IS DISTINCT FROM v_payment.amount_minor OR v_drawer.actor_user_id IS DISTINCT FROM v_payment.recorded_by
 OR v_drawer.reference IS DISTINCT FROM v_payment.reference OR v_drawer.branch_id IS NULL
 OR v_drawer.recorded_at<v_payment.recorded_at OR v_drawer.recorded_at>clock_timestamp()
 THEN RAISE EXCEPTION 'G17_SUPPLIER_CASH_DRAWER_PROOF_REQUIRED' USING ERRCODE='23514'; END IF;
 SELECT * INTO v_shift FROM public.cash_shifts s WHERE s.shop_id=p_shop AND s.id=v_drawer.shift_id;
 IF NOT FOUND OR v_shift.branch_id IS DISTINCT FROM v_drawer.branch_id
 OR v_shift.cashier_user_id IS DISTINCT FROM v_drawer.cashier_user_id
 OR v_drawer.recorded_at<v_shift.opened_at OR (v_shift.closed_at IS NOT NULL AND v_drawer.recorded_at>v_shift.closed_at)
 THEN RAISE EXCEPTION 'G17_SUPPLIER_CASH_SHIFT_PROOF_INVALID' USING ERRCODE='23514'; END IF;
 v_day:=(v_drawer.recorded_at AT TIME ZONE 'Asia/Dhaka')::date;
 IF v_day<v_original.effective_day THEN RAISE EXCEPTION 'G17_SUPPLIER_CASH_DATE_INVALID' USING ERRCODE='23514'; END IF;
 v_digest:=encode(sha256(convert_to(jsonb_build_array('GL_DB_SUPPLIER_CASH_PAYMENT_V1',p_shop::text,p_payment::text,v_ap.id::text,
 v_original.id::text,v_original.source_digest,v_original.receipt_digest,
 v_payment.amount_minor::text,v_payment.recorded_by::text,
 to_char(v_payment.recorded_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
 v_drawer.id::text,v_drawer.shift_id::text,v_drawer.branch_id::text,v_drawer.cashier_user_id::text,
 to_char(v_drawer.recorded_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),v_drawer.reference)::text,'UTF8')),'hex');
 SELECT * INTO v_prior FROM public.gl_journal_entries j WHERE j.shop_id=p_shop
 AND j.source_kind='SUPPLIER_CASH_PAYMENT_RECORDED' AND j.source_id=p_payment::text;
 IF FOUND THEN
   IF v_prior.source_digest<>v_digest OR v_prior.effective_day<>v_day OR v_prior.debit_minor<>v_payment.amount_minor
   OR v_prior.credit_minor<>v_payment.amount_minor OR NOT EXISTS(SELECT 1 FROM public.gl_journal_source_audit a
   WHERE a.shop_id=p_shop AND a.journal_id=v_prior.id AND a.source_kind=v_prior.source_kind AND a.source_id=v_prior.source_id AND a.source_digest=v_digest)
   THEN RAISE EXCEPTION 'G17_SUPPLIER_CASH_JOURNAL_CONFLICT' USING ERRCODE='40001'; END IF;
   journal_id:=v_prior.id;receipt_digest:=v_prior.receipt_digest;exact_replay:=true;RETURN NEXT;RETURN;
 END IF;
 SELECT * INTO v_map FROM public.gl_payment_mapping_revisions WHERE shop_id=p_shop ORDER BY revision DESC LIMIT 1 FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G17_SUPPLIER_CASH_MAPPING_MISSING' USING ERRCODE='40001'; END IF;
 SELECT * INTO v_fiscal FROM public.gl_fiscal_policies WHERE shop_id=p_shop FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G17_SUPPLIER_CASH_FISCAL_MISSING' USING ERRCODE='40001'; END IF;
 FOR v_key,v_kind,v_line,v_side IN
 SELECT 'SUPPLIER_AP_PAYABLE','LIABILITY','supplier-ap-debit','DEBIT'
 UNION ALL SELECT 'CASH_RECORDED_CLEARING','ASSET','supplier-cash-clearing-credit','CREDIT'
 LOOP
 v_slot:=v_map.slots->v_key;
 IF v_slot IS NULL OR jsonb_typeof(v_slot)<>'object'
 OR NOT COALESCE(v_slot->>'accountId' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',false)
 OR NOT COALESCE(v_slot->>'accountRevision' ~ '^[1-9][0-9]{0,15}$',false)
 THEN RAISE EXCEPTION 'G17_SUPPLIER_CASH_MAPPING_MISSING' USING ERRCODE='40001'; END IF;
 SELECT * INTO v_account FROM public.gl_chart_accounts WHERE shop_id=p_shop AND id=(v_slot->>'accountId')::uuid FOR SHARE;
 IF NOT FOUND OR NOT v_account.active OR v_account.kind<>v_kind OR v_account.revision::text<>v_slot->>'accountRevision'
 OR (v_key='SUPPLIER_AP_PAYABLE' AND v_account.id::text<>v_ap_line->>'accountId')
 THEN RAISE EXCEPTION 'G17_SUPPLIER_CASH_ACCOUNT_STALE_OR_AP_MISMATCH' USING ERRCODE='40001'; END IF;
 v_lines:=v_lines||jsonb_build_array(jsonb_build_object('lineId',v_line,'accountId',v_account.id::text,'accountRevision',v_account.revision::text,'side',v_side,'amountMinor',v_payment.amount_minor::text));
 END LOOP;
 IF NOT public.g17_chart_owner_authorized(p_shop) THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 INSERT INTO public.gl_journal_entries(shop_id,id,effective_day,source_kind,source_id,source_digest,fiscal_revision,mapping_revision,reverses_id,lines,debit_minor,credit_minor,receipt_digest)
 VALUES(p_shop,gen_random_uuid(),v_day,'SUPPLIER_CASH_PAYMENT_RECORDED',p_payment::text,v_digest,v_fiscal.revision,v_map.revision,NULL,v_lines,1,1,repeat('0',64))
 RETURNING * INTO v_created;
 INSERT INTO public.gl_journal_source_audit(shop_id,journal_id,source_kind,source_id,source_digest,actor_id)
 VALUES(p_shop,v_created.id,v_created.source_kind,v_created.source_id,v_digest,v_actor);
 journal_id:=v_created.id;receipt_digest:=v_created.receipt_digest;exact_replay:=false;RETURN NEXT;
END $post$;
REVOKE ALL ON FUNCTION public.g17_post_supplier_cash_payment_candidate(uuid,uuid) FROM PUBLIC,ozzyl_app;
