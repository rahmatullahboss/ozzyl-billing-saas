-- GL05BG candidate-only source-locked return journal. Uses private GL05BF core and independent GL294/295 proof; explicit mapped variance, not bank settlement. No generic app grants.
CREATE FUNCTION public.g17_post_supplier_return_candidate(p_shop uuid,p_return uuid)
RETURNS TABLE(journal_id uuid,receipt_digest text,exact_replay boolean)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $post$
DECLARE
 v_actor uuid; v_return public.purchase_supplier_returns%ROWTYPE;
 v_ap public.purchase_payables%ROWTYPE; v_allocation public.purchase_supplier_return_allocations%ROWTYPE;
 v_movement public.stock_movements%ROWTYPE; v_event public.cogs_stock_events%ROWTYPE; v_costproof record; v_claim public.purchase_supplier_refund_receivables%ROWTYPE; v_original public.gl_journal_entries%ROWTYPE;
 v_prior public.gl_journal_entries%ROWTYPE; v_created public.gl_journal_entries%ROWTYPE;
 v_map public.gl_payment_mapping_revisions%ROWTYPE; v_fiscal public.gl_fiscal_policies%ROWTYPE;
 v_account public.gl_chart_accounts%ROWTYPE; v_core record; v_receipt record; v_adjust record;
 v_ap_line jsonb; v_inventory_line jsonb; v_amount bigint; v_variance bigint; v_slot jsonb; v_lines jsonb:='[]'::jsonb;
 v_digest text; v_day date; v_key text; v_kind text; v_line text; v_side text;
BEGIN
 IF p_shop IS NULL OR p_return IS NULL OR NOT public.g17_chart_owner_authorized(p_shop)
 THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 SELECT user_id INTO v_actor FROM public.sessions WHERE
 token_hash=encode(sha256(convert_to(NULLIF(current_setting('app.g17_bearer_token',true),''),'UTF8')),'hex')
 AND expires_at>clock_timestamp() LIMIT 1;
 IF v_actor IS NULL THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 SELECT * INTO v_return FROM public.purchase_supplier_returns WHERE shop_id=p_shop AND id=p_return;
 IF NOT FOUND OR v_return.credit_minor<0 OR v_return.recorded_at>clock_timestamp()
 THEN RAISE EXCEPTION 'G17_SUPPLIER_RETURN_SOURCE_INVALID' USING ERRCODE='23514'; END IF;
 SELECT * INTO v_ap FROM public.purchase_payables WHERE shop_id=p_shop AND id=v_return.payable_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'G17_SUPPLIER_RETURN_AP_MISSING' USING ERRCODE='23514'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('g17_grn_ap_source'),hashtext(p_shop::text||':'||v_ap.receipt_id::text));
 PERFORM 1 FROM public.purchase_payables WHERE shop_id=p_shop AND id=v_ap.id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G17_SUPPLIER_RETURN_AP_MISSING' USING ERRCODE='23514'; END IF;
 SELECT * INTO v_core FROM public.g17_recompute_grn_ap_source_digest_core(p_shop,v_ap.receipt_id,false);
 SELECT * INTO v_receipt FROM public.g17_recompute_grn_ap_journal_receipt(p_shop,v_ap.receipt_id);
 SELECT * INTO v_adjust FROM public.g17_grn_ap_adjustment_source_readback(p_shop,v_ap.receipt_id);
 IF v_core.source_verified IS DISTINCT FROM true OR v_core.digest_matches IS DISTINCT FROM true
 OR v_receipt.journal_found IS DISTINCT FROM true OR v_receipt.receipt_digest_matches IS DISTINCT FROM true
 OR v_receipt.audit_matches IS DISTINCT FROM true OR v_receipt.journal_lines_valid IS DISTINCT FROM true
 OR v_core.source_amount_minor IS DISTINCT FROM v_receipt.booked_amount_minor
 OR v_adjust.source_consistent IS DISTINCT FROM true
 THEN RAISE EXCEPTION 'G17_SUPPLIER_RETURN_ORIGINAL_PROOF_REQUIRED' USING ERRCODE='23514'; END IF;
 SELECT * INTO v_original FROM public.gl_journal_entries j WHERE j.shop_id=p_shop
 AND j.source_kind='PURCHASE_GRN_AP_VERIFIED' AND j.source_id=v_ap.receipt_id::text;
 IF NOT FOUND OR EXISTS(SELECT 1 FROM public.gl_journal_entries j WHERE j.shop_id=p_shop AND j.reverses_id=v_original.id)
 THEN RAISE EXCEPTION 'G17_SUPPLIER_RETURN_ORIGINAL_JOURNAL_INVALID' USING ERRCODE='23514'; END IF;
 SELECT value INTO v_ap_line FROM jsonb_array_elements(v_original.lines) WHERE value->>'lineId'='supplier-ap-credit';
 IF NOT FOUND THEN RAISE EXCEPTION 'G17_SUPPLIER_RETURN_ORIGINAL_AP_MISSING' USING ERRCODE='23514'; END IF;
 SELECT value INTO v_inventory_line FROM jsonb_array_elements(v_original.lines) WHERE value->>'lineId'='inventory-grn-debit';
 IF NOT FOUND THEN RAISE EXCEPTION 'G17_SUPPLIER_RETURN_ORIGINAL_INVENTORY_MISSING' USING ERRCODE='23514'; END IF;
 SELECT * INTO v_costproof FROM public.g17_grn_ap_supplier_return_cost_readback(p_shop,v_ap.receipt_id);
 IF v_costproof.source_consistent IS DISTINCT FROM true OR v_costproof.return_count<>v_costproof.verified_return_count
 OR v_costproof.return_credit_minor IS DISTINCT FROM v_adjust.return_credit_minor
 THEN RAISE EXCEPTION 'G17_SUPPLIER_RETURN_COST_PROOF_REQUIRED' USING ERRCODE='23514'; END IF;
 SELECT * INTO v_allocation FROM public.purchase_supplier_return_allocations WHERE shop_id=p_shop AND return_id=p_return AND payable_id=v_ap.id;
 IF NOT FOUND OR v_allocation.ap_offset_minor+v_allocation.receivable_minor<>v_return.credit_minor
 THEN RAISE EXCEPTION 'G17_SUPPLIER_RETURN_ALLOCATION_INVALID' USING ERRCODE='23514'; END IF;
 SELECT * INTO v_claim FROM public.purchase_supplier_refund_receivables WHERE shop_id=p_shop AND return_allocation_id=v_allocation.id;
 IF (v_allocation.receivable_minor>0 AND (NOT FOUND OR v_claim.amount_minor IS DISTINCT FROM v_allocation.receivable_minor))
 OR (v_allocation.receivable_minor=0 AND FOUND)
 THEN RAISE EXCEPTION 'G17_SUPPLIER_RETURN_CLAIM_INVALID' USING ERRCODE='23514'; END IF;
 SELECT * INTO v_movement FROM public.stock_movements WHERE shop_id=p_shop AND purchase_supplier_return_id=p_return;
 IF NOT FOUND OR v_movement.location_id IS NULL OR NOT EXISTS(SELECT 1 FROM public.location_stock_events e
 WHERE e.shop_id=p_shop AND e.source_kind='RETURN' AND e.source_id=p_return AND e.location_id=v_movement.location_id
 AND e.product_id=v_movement.product_id AND e.delta_physical_base=v_movement.delta_pieces AND e.delta_reserved_base=0 AND e.actor_user_id=v_return.recorded_by)
 THEN RAISE EXCEPTION 'G17_SUPPLIER_RETURN_LOCATION_PROOF_REQUIRED' USING ERRCODE='23514'; END IF;
 SELECT * INTO v_event FROM public.cogs_stock_events WHERE shop_id=p_shop AND stock_movement_id=v_movement.id;
 IF NOT FOUND OR v_event.cost_minor IS NULL OR v_event.cost_minor<0 OR v_event.recorded_at>clock_timestamp()
 THEN RAISE EXCEPTION 'G17_SUPPLIER_RETURN_COST_PROOF_REQUIRED' USING ERRCODE='23514'; END IF;
 IF v_event.cost_minor=0 AND v_return.credit_minor=0 THEN RAISE EXCEPTION 'G17_SUPPLIER_RETURN_ZERO_JOURNAL' USING ERRCODE='23514'; END IF;
 v_variance:=v_event.cost_minor-v_return.credit_minor;
 v_day:=(v_return.recorded_at AT TIME ZONE 'Asia/Dhaka')::date;
 IF v_day<v_original.effective_day THEN RAISE EXCEPTION 'G17_SUPPLIER_RETURN_DATE_INVALID' USING ERRCODE='23514'; END IF;
 v_digest:=encode(sha256(convert_to(jsonb_build_array('GL_DB_SUPPLIER_RETURN_V1',p_shop::text,p_return::text,v_ap.id::text,
 v_original.id::text,v_original.source_digest,v_original.receipt_digest,
 v_return.purchase_receipt_line_id::text,v_return.product_id::text,v_return.returned_base_units::text,
 v_return.credit_minor::text,v_return.recorded_by::text,
 to_char(v_return.recorded_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
 v_allocation.id::text,v_allocation.ap_offset_minor::text,v_allocation.receivable_minor::text,v_claim.id::text,
 v_movement.id::text,v_movement.location_id::text,v_movement.before_pieces::text,v_movement.after_pieces::text,
 v_event.id::text,v_event.valuation_version::text,v_event.cost_minor::text,v_event.asset_before::text,v_event.asset_after::text,v_event.source_evidence)::text,'UTF8')),'hex');
 SELECT * INTO v_prior FROM public.gl_journal_entries j WHERE j.shop_id=p_shop
 AND j.source_kind='SUPPLIER_RETURN_RECORDED' AND j.source_id=p_return::text;
 IF FOUND THEN
   IF v_prior.source_digest<>v_digest OR v_prior.effective_day<>v_day OR v_prior.debit_minor<>GREATEST(v_event.cost_minor,v_return.credit_minor)
   OR v_prior.credit_minor<>GREATEST(v_event.cost_minor,v_return.credit_minor) OR NOT EXISTS(SELECT 1 FROM public.gl_journal_source_audit a
   WHERE a.shop_id=p_shop AND a.journal_id=v_prior.id AND a.source_kind=v_prior.source_kind AND a.source_id=v_prior.source_id AND a.source_digest=v_digest)
   THEN RAISE EXCEPTION 'G17_SUPPLIER_RETURN_JOURNAL_CONFLICT' USING ERRCODE='40001'; END IF;
   journal_id:=v_prior.id;receipt_digest:=v_prior.receipt_digest;exact_replay:=true;RETURN NEXT;RETURN;
 END IF;
 SELECT * INTO v_map FROM public.gl_payment_mapping_revisions WHERE shop_id=p_shop ORDER BY revision DESC LIMIT 1 FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G17_SUPPLIER_RETURN_MAPPING_MISSING' USING ERRCODE='40001'; END IF;
 SELECT * INTO v_fiscal FROM public.gl_fiscal_policies WHERE shop_id=p_shop FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G17_SUPPLIER_RETURN_FISCAL_MISSING' USING ERRCODE='40001'; END IF;
 FOR v_key,v_kind,v_line,v_side,v_amount IN
 SELECT 'SUPPLIER_AP_PAYABLE','LIABILITY','supplier-ap-debit','DEBIT',v_allocation.ap_offset_minor
 UNION ALL SELECT 'SUPPLIER_REFUND_RECEIVABLE','ASSET','supplier-refund-receivable-debit','DEBIT',v_allocation.receivable_minor
 UNION ALL SELECT 'INVENTORY_ASSET','ASSET','inventory-return-credit','CREDIT',v_event.cost_minor
 UNION ALL SELECT 'SUPPLIER_RETURN_LOSS','EXPENSE','return-loss-debit','DEBIT',GREATEST(v_variance,0)
 UNION ALL SELECT 'SUPPLIER_RETURN_GAIN','REVENUE','return-gain-credit','CREDIT',GREATEST(-v_variance,0)
 LOOP
 IF v_amount=0 THEN CONTINUE; END IF;
 v_slot:=v_map.slots->v_key;
 IF v_slot IS NULL OR jsonb_typeof(v_slot)<>'object'
 OR NOT COALESCE(v_slot->>'accountId' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',false)
 OR NOT COALESCE(v_slot->>'accountRevision' ~ '^[1-9][0-9]{0,15}$',false)
 THEN RAISE EXCEPTION 'G17_SUPPLIER_RETURN_MAPPING_MISSING' USING ERRCODE='40001'; END IF;
 SELECT * INTO v_account FROM public.gl_chart_accounts WHERE shop_id=p_shop AND id=(v_slot->>'accountId')::uuid FOR SHARE;
 IF NOT FOUND OR NOT v_account.active OR v_account.kind<>v_kind OR v_account.revision::text<>v_slot->>'accountRevision'
 OR (v_key='SUPPLIER_AP_PAYABLE' AND v_account.id::text<>v_ap_line->>'accountId')
 OR (v_key='INVENTORY_ASSET' AND v_account.id::text<>v_inventory_line->>'accountId')
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(v_lines) ln WHERE ln->>'accountId'=v_account.id::text)
 THEN RAISE EXCEPTION 'G17_SUPPLIER_RETURN_ACCOUNT_STALE_OR_ORIGINAL_MISMATCH' USING ERRCODE='40001'; END IF;
 v_lines:=v_lines||jsonb_build_array(jsonb_build_object('lineId',v_line,'accountId',v_account.id::text,'accountRevision',v_account.revision::text,'side',v_side,'amountMinor',v_amount::text));
 END LOOP;
 IF NOT public.g17_chart_owner_authorized(p_shop) THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 INSERT INTO public.gl_journal_entries(shop_id,id,effective_day,source_kind,source_id,source_digest,fiscal_revision,mapping_revision,reverses_id,lines,debit_minor,credit_minor,receipt_digest)
 VALUES(p_shop,gen_random_uuid(),v_day,'SUPPLIER_RETURN_RECORDED',p_return::text,v_digest,v_fiscal.revision,v_map.revision,NULL,v_lines,1,1,repeat('0',64))
 RETURNING * INTO v_created;
 INSERT INTO public.gl_journal_source_audit(shop_id,journal_id,source_kind,source_id,source_digest,actor_id)
 VALUES(p_shop,v_created.id,v_created.source_kind,v_created.source_id,v_digest,v_actor);
 journal_id:=v_created.id;receipt_digest:=v_created.receipt_digest;exact_replay:=false;RETURN NEXT;
END $post$;
REVOKE ALL ON FUNCTION public.g17_post_supplier_return_candidate(uuid,uuid) FROM PUBLIC,ozzyl_app;
