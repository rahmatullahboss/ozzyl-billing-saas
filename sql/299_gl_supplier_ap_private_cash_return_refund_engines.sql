-- GL05BI / 299: Forward-only restricted Supplier AP *private* posting engine.
-- NO app/public EXECUTE, no runtime finance writer, no merchant data/journal writes.
-- Original GRN, cash payment, supplier return, refund claim and cash receipt proof
-- remain source-locked; manual bank/mobile records are NEVER settlement certified.
-- Existing Owner mapping and readback interfaces are preserved.
-- Deploy remains NO-GO for actual journal posting until independent admission.

-- SOURCE: ops/finance-candidates/gl05bf-original-grn-source-core.sql
-- GL05BF CANDIDATE ONLY. NOT a canonical migration. No external/app writer grant.
-- Refactor original digest into one restricted shared core. Existing public readback
-- keeps adjustment denial, while future restricted adjustment engines may recheck
-- the original immutable GRN independently (not certify the adjustments).
-- GL-05 claim: finance contributor, base 7025ec3ff09bfeb0ac3227a854f1c1781c7c4027; owned files ops/finance-candidates/gl05bf*, standalone QA, no shared migration manifest.
CREATE FUNCTION public.g17_recompute_grn_ap_source_digest_core(
  p_shop uuid,p_receipt uuid,p_original_only boolean
) RETURNS TABLE(
 source_verified boolean,recomputed_digest text,stored_digest text,
 digest_matches boolean,source_amount_minor text,source_event_count bigint,
 reason text
) LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public AS $recompute$
DECLARE
 r public.purchase_receipts%ROWTYPE;
 o public.purchase_orders%ROWTYPE;
 payable public.purchase_payables%ROWTYPE;
 booked public.gl_journal_entries%ROWTYPE;
 ln record;mv public.stock_movements%ROWTYPE;
 ev public.cogs_stock_events%ROWTYPE;
 source_fragments jsonb:='[]'::jsonb;
 evidence jsonb;total numeric:=0;num_lines integer:=0;
 movement_count bigint;event_count bigint;
 digest text;
 why text:=NULL;
BEGIN
 IF p_shop IS NULL OR p_receipt IS NULL OR
    NOT public.g17_chart_owner_authorized(p_shop) THEN
   RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501';
 END IF;
 source_verified:=false;recomputed_digest:=NULL;
 source_amount_minor:=NULL;source_event_count:=0;
 SELECT * INTO booked FROM public.gl_journal_entries j
 WHERE j.shop_id=p_shop AND j.source_kind='PURCHASE_GRN_AP_VERIFIED'
   AND j.source_id=p_receipt::text;
 stored_digest:=CASE WHEN FOUND THEN booked.source_digest ELSE NULL END;
 digest_matches:=false;

 <<source_check>>
 LOOP
  SELECT * INTO r FROM public.purchase_receipts pr
   WHERE pr.shop_id=p_shop AND pr.id=p_receipt;
  IF NOT FOUND OR r.total_minor<=0 OR r.created_at IS NULL OR
     r.created_at>clock_timestamp() THEN
    why:='RECEIPT_MISSING_OR_INVALID';EXIT source_check;
  END IF;
  SELECT * INTO o FROM public.purchase_orders po
   WHERE po.shop_id=p_shop AND po.id=r.order_id;
  IF NOT FOUND OR o.supplier_id IS NULL THEN
    why:='ORIGINAL_SUPPLIER_MISSING';EXIT source_check;
  END IF;
  SELECT * INTO payable FROM public.purchase_payables p
   WHERE p.shop_id=p_shop AND p.receipt_id=p_receipt;
  IF NOT FOUND OR payable.order_id IS DISTINCT FROM r.order_id OR
    payable.supplier_id IS DISTINCT FROM o.supplier_id OR
    payable.original_amount_minor IS DISTINCT FROM r.total_minor OR
    payable.created_at<r.created_at OR
    payable.created_at>clock_timestamp() THEN
    why:='ORIGINAL_AP_AMOUNT_OR_SOURCE_CONFLICT';EXIT source_check;
  END IF;
  IF p_original_only IS DISTINCT FROM false AND (EXISTS(SELECT 1 FROM public.purchase_supplier_payments p
     WHERE p.shop_id=p_shop AND p.payable_id=payable.id)
   OR EXISTS(SELECT 1 FROM public.purchase_supplier_returns s
     WHERE s.shop_id=p_shop AND s.payable_id=payable.id)
   OR EXISTS(SELECT 1 FROM public.purchase_supplier_refund_receivables rf
     WHERE rf.shop_id=p_shop AND rf.payable_id=payable.id))
  THEN
    why:='AP_ADJUSTMENTS_REQUIRE_SEPARATE_JOURNALS';EXIT source_check;
  END IF;
  FOR ln IN SELECT l.*,ol.purchase_order_id AS order_source_id,
    ol.product_id AS order_product_id,
    ol.base_units_per_pack AS pack_factor,ol.unit_cost_minor AS original_cost,
    p.track_stock,p.unit_code
   FROM public.purchase_receipt_lines l
   LEFT JOIN public.purchase_order_lines ol
     ON ol.shop_id=l.shop_id AND ol.id=l.purchase_order_line_id
   LEFT JOIN public.catalog_products p
     ON p.shop_id=l.shop_id AND p.id=l.product_id
   WHERE l.shop_id=p_shop AND l.receipt_id=p_receipt
   ORDER BY l.id LIMIT 101
  LOOP
   num_lines:=num_lines+1;
   IF num_lines>100 OR
      ln.order_id IS DISTINCT FROM r.order_id OR
      ln.order_source_id IS DISTINCT FROM r.order_id OR
      ln.order_product_id IS DISTINCT FROM ln.product_id OR
      ln.pack_factor IS DISTINCT FROM 1 OR
      ln.unit_code IS DISTINCT FROM 'PCS' OR
      ln.track_stock IS DISTINCT FROM true OR
      ln.received_pack_quantity<>trunc(ln.received_pack_quantity) OR
      ln.received_pack_quantity<>ln.received_base_units OR
      ln.received_cost_minor<>round(
       ln.received_pack_quantity*ln.original_cost) OR
      ln.stock_after<>ln.stock_before+ln.received_base_units
   THEN why:='ORIGINAL_RECEIPT_LINE_INVALID';EXIT source_check;END IF;
   SELECT count(*) INTO movement_count FROM public.stock_movements m
   WHERE m.shop_id=p_shop AND m.purchase_receipt_line_id=ln.id;
   IF movement_count<>1 THEN
    why:='PHYSICAL_MOVEMENT_CARDINALITY_CONFLICT';EXIT source_check;
   END IF;
   SELECT * INTO mv FROM public.stock_movements m
   WHERE m.shop_id=p_shop AND m.purchase_receipt_line_id=ln.id;
   SELECT count(*) INTO event_count FROM public.cogs_stock_events e
   WHERE e.shop_id=p_shop AND e.stock_movement_id=mv.id;
   IF event_count<>1 THEN
    why:='COGS_EVENT_CARDINALITY_CONFLICT';EXIT source_check;
   END IF;
   SELECT * INTO ev FROM public.cogs_stock_events e
   WHERE e.shop_id=p_shop AND e.stock_movement_id=mv.id;
   evidence:=jsonb_build_array(jsonb_build_object(
     'kind','VERIFIED_RECEIPT','referenceId',ln.id::text,
     'sourceVersion',mv.id::text));
   IF mv.kind IS DISTINCT FROM 'PURCHASE' OR
      mv.product_id IS DISTINCT FROM ln.product_id OR
      mv.purchase_receipt_line_id IS DISTINCT FROM ln.id OR
      mv.delta_pieces IS DISTINCT FROM ln.received_base_units OR
      mv.before_pieces IS DISTINCT FROM ln.stock_before OR
      mv.after_pieces IS DISTINCT FROM ln.stock_after OR
      mv.created_at<r.created_at OR mv.created_at>clock_timestamp() OR
      ev.kind IS DISTINCT FROM 'PURCHASE' OR
      ev.product_id IS DISTINCT FROM ln.product_id OR
      ev.source_purchase_receipt_line_id IS DISTINCT FROM ln.id OR
      ev.stock_movement_id IS DISTINCT FROM mv.id OR
      ev.physical_base IS DISTINCT FROM ln.received_base_units OR
      ev.on_hand_before IS DISTINCT FROM mv.before_pieces OR
      ev.on_hand_after IS DISTINCT FROM mv.after_pieces OR
      ev.valuation_version<2 OR
      ev.asset_after-ev.asset_before<>ln.received_cost_minor OR
      ev.unknown_before IS DISTINCT FROM 0 OR
      ev.unknown_after IS DISTINCT FROM 0 OR
      ev.cost_minor IS NOT NULL OR
      ev.unknown_reason IS DISTINCT FROM 'NON_SALE_PURCHASE_ASSET' OR
      ev.recorded_at<mv.created_at OR
      ev.recorded_at>clock_timestamp() OR
      ev.source_evidence IS DISTINCT FROM evidence
   THEN why:='PHYSICAL_COGS_EVIDENCE_CONFLICT';EXIT source_check;END IF;
   source_fragments:=source_fragments||jsonb_build_array(jsonb_build_array(
     ln.id::text,ln.product_id::text,
     ln.received_base_units::text,ln.received_cost_minor::text,
     ln.stock_before::text,ln.stock_after::text,mv.id::text,ev.id::text,
     ev.valuation_version::text,ev.asset_before::text,ev.asset_after::text,
     ev.source_evidence));
   total:=total+ln.received_cost_minor;
   source_event_count:=num_lines;
   IF total>9223372036854775807 THEN
    why:='SOURCE_AMOUNT_OVERFLOW';EXIT source_check;
   END IF;
  END LOOP;
  IF num_lines NOT BETWEEN 1 AND 100 OR total<>r.total_minor THEN
   why:='SOURCE_TOTAL_OR_LINE_COUNT_CONFLICT';EXIT source_check;
  END IF;

  -- Deliberately built separately from GL287: SQL SELECTs on the original
  -- receipt/stock/payable and a fresh canonical V1 JSONB source transcript.
  digest:=encode(sha256(convert_to(jsonb_build_array(
    'GL_DB_GRN_AP_V1',p_shop::text,r.id::text,r.order_id::text,
    o.supplier_id::text,payable.id::text,r.total_minor::text,
    to_char(r.created_at AT TIME ZONE 'UTC',
      'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    to_char(payable.created_at AT TIME ZONE 'UTC',
      'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),source_fragments
  )::text,'UTF8')),'hex');
  source_verified:=true;
  source_amount_minor:=total::bigint::text;
  recomputed_digest:=digest;
  digest_matches:=stored_digest IS NOT NULL AND digest=stored_digest;
  why:=CASE WHEN stored_digest IS NULL THEN 'JOURNAL_NOT_POSTED'
            WHEN NOT digest_matches THEN 'STORED_SOURCE_DIGEST_MISMATCH'
            ELSE NULL END;
  EXIT source_check;
 END LOOP;
 IF NOT source_verified THEN
  recomputed_digest:=NULL;digest_matches:=false;
  source_amount_minor:=NULL;
  source_event_count:=0;
 END IF;
 reason:=why;
 RETURN NEXT;
END $recompute$;
REVOKE ALL ON FUNCTION public.g17_recompute_grn_ap_source_digest_core(uuid,uuid,boolean) FROM PUBLIC,ozzyl_app;
-- Keep the existing API proof conservative and behavior identical.
CREATE OR REPLACE FUNCTION public.g17_recompute_grn_ap_source_digest(p_shop uuid,p_receipt uuid)
RETURNS TABLE(source_verified boolean,recomputed_digest text,stored_digest text,digest_matches boolean,source_amount_minor text,source_event_count bigint,reason text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $wrapper$
 SELECT * FROM public.g17_recompute_grn_ap_source_digest_core(p_shop,p_receipt,true)
$wrapper$;
REVOKE ALL ON FUNCTION public.g17_recompute_grn_ap_source_digest(uuid,uuid) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.g17_recompute_grn_ap_source_digest(uuid,uuid) TO ozzyl_app;

-- SOURCE: ops/finance-candidates/gl05bg-supplier-return-mapping.sql
-- GL05BG candidate only, not in manifest. Explicit distinct supplier refund asset and return variance loss/gain slots; no implicit fallback. Existing clients preserve unknown new slots. Candidate policy requires review before release.
CREATE OR REPLACE FUNCTION g17_all_account_mapping_put(p_shop uuid,p_request uuid,p_expected bigint,p_slots jsonb)
 RETURNS SETOF gl_payment_mapping_revisions
 LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $put$
DECLARE
 v_actor uuid; v_current public.gl_payment_mapping_revisions%ROWTYPE;
 v_old public.gl_payment_mapping_revisions%ROWTYPE; v_account public.gl_chart_accounts%ROWTYPE;
 v_new_key text; v_slot record; v_ids uuid[]:=ARRAY[]::uuid[]; v_id uuid; v_revision bigint;
BEGIN
 IF NOT public.g17_chart_owner_authorized(p_shop) THEN
   RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501';
 END IF;
 IF p_request IS NULL OR p_expected IS NULL OR p_expected NOT BETWEEN 0 AND 9007199254740990
    OR p_slots IS NULL OR jsonb_typeof(p_slots)<>'object'
 THEN RAISE EXCEPTION 'G17_INVALID_PAYMENT_MAPPING' USING ERRCODE='23514'; END IF;
 SELECT s.user_id INTO v_actor FROM public.sessions s
 WHERE s.token_hash=encode(sha256(convert_to(NULLIF(current_setting('app.g17_bearer_token',true),''),'UTF8')),'hex')
 AND s.expires_at>clock_timestamp();
 IF v_actor IS NULL THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('g17_payment_mapping'),hashtext(p_shop::text));
 SELECT * INTO v_current FROM public.gl_payment_mapping_revisions WHERE shop_id=p_shop ORDER BY revision DESC LIMIT 1;
 -- Old eight-slot API requests omit AP. Preserve existing Supplier AP mapping;
 -- only an explicit JSON null asks to clear it. Normalize before idempotency.
 IF p_slots ? 'SUPPLIER_AP_PAYABLE' THEN
  IF p_slots->'SUPPLIER_AP_PAYABLE'='null'::jsonb THEN
   p_slots:=p_slots-'SUPPLIER_AP_PAYABLE';
  END IF;
 ELSIF v_current.slots ? 'SUPPLIER_AP_PAYABLE' THEN
  p_slots:=p_slots||jsonb_build_object('SUPPLIER_AP_PAYABLE',
    v_current.slots->'SUPPLIER_AP_PAYABLE');
 END IF;
 FOREACH v_new_key IN ARRAY ARRAY['SUPPLIER_REFUND_RECEIVABLE','SUPPLIER_RETURN_LOSS','SUPPLIER_RETURN_GAIN'] LOOP
  IF p_slots ? v_new_key THEN
   IF p_slots->v_new_key='null'::jsonb THEN p_slots:=p_slots-v_new_key; END IF;
  ELSIF v_current.slots ? v_new_key THEN
   p_slots:=p_slots||jsonb_build_object(v_new_key,v_current.slots->v_new_key);
  END IF;
 END LOOP;
 v_revision:=COALESCE(v_current.revision,0);
 SELECT * INTO v_old FROM public.gl_payment_mapping_revisions WHERE shop_id=p_shop AND request_id=p_request;
 IF FOUND THEN
   IF v_old.revision<>v_revision OR v_old.revision<>p_expected+1 OR v_old.slots<>p_slots OR v_old.configured_by<>v_actor
   THEN RAISE EXCEPTION 'G17_PAYMENT_MAPPING_REQUEST_CONFLICT' USING ERRCODE='40001'; END IF;
   RETURN NEXT v_old; RETURN;
 END IF;
 IF v_revision<>p_expected THEN RAISE EXCEPTION 'G17_PAYMENT_MAPPING_STALE' USING ERRCODE='40001'; END IF;

 -- Lock the selected chart accounts in deterministic order; all slots optional.
 -- Empty mapping explicitly clears configuration and never posts anything.
 FOR v_slot IN SELECT key,value FROM jsonb_each(p_slots) ORDER BY value->>'accountId',key LOOP
   IF v_slot.key NOT IN ('RECEIVABLE','CASH_RECORDED_CLEARING','MANUAL_BANK_CLEARING','MANUAL_MOBILE_CLEARING','SALES_REVENUE','SALES_TAX_PAYABLE','INVENTORY_ASSET','COGS_EXPENSE','SUPPLIER_AP_PAYABLE','SUPPLIER_REFUND_RECEIVABLE','SUPPLIER_RETURN_LOSS','SUPPLIER_RETURN_GAIN')
      OR jsonb_typeof(v_slot.value)<>'object'
   THEN RAISE EXCEPTION 'G17_INVALID_PAYMENT_MAPPING_SLOT' USING ERRCODE='23514'; END IF;
   IF (SELECT count(*) FROM jsonb_object_keys(v_slot.value))<>2
      OR jsonb_typeof(v_slot.value->'accountId') IS DISTINCT FROM 'string'
      OR jsonb_typeof(v_slot.value->'accountRevision') IS DISTINCT FROM 'string'
      OR NOT COALESCE(v_slot.value->>'accountId' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',false)
      OR NOT COALESCE(v_slot.value->>'accountRevision' ~ '^[1-9][0-9]{0,15}$',false)
   THEN RAISE EXCEPTION 'G17_INVALID_PAYMENT_MAPPING_SLOT' USING ERRCODE='23514'; END IF;
   v_id:=(v_slot.value->>'accountId')::uuid;
   IF v_id=ANY(v_ids) THEN RAISE EXCEPTION 'G17_PAYMENT_MAPPING_ALIAS' USING ERRCODE='23514'; END IF;
   v_ids:=array_append(v_ids,v_id);
   SELECT * INTO v_account FROM public.gl_chart_accounts WHERE shop_id=p_shop AND id=v_id FOR SHARE;
   IF NOT FOUND OR NOT v_account.active OR v_account.kind<>(CASE v_slot.key WHEN 'SALES_REVENUE' THEN 'REVENUE' WHEN 'SALES_TAX_PAYABLE' THEN 'LIABILITY' WHEN 'SUPPLIER_AP_PAYABLE' THEN 'LIABILITY' WHEN 'COGS_EXPENSE' THEN 'EXPENSE' WHEN 'SUPPLIER_RETURN_LOSS' THEN 'EXPENSE' WHEN 'SUPPLIER_RETURN_GAIN' THEN 'REVENUE' ELSE 'ASSET' END)
     OR v_account.revision::text<>v_slot.value->>'accountRevision'
   THEN RAISE EXCEPTION 'G17_PAYMENT_MAPPING_ACCOUNT_STALE_OR_INVALID' USING ERRCODE='40001'; END IF;
 END LOOP;
 IF NOT public.g17_chart_owner_authorized(p_shop) THEN
   RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501';
 END IF;
 INSERT INTO public.gl_payment_mapping_revisions(shop_id,revision,request_id,slots,configured_by)
 VALUES(p_shop,v_revision+1,p_request,p_slots,v_actor) RETURNING * INTO v_current;
 RETURN NEXT v_current;
END
$put$;
REVOKE ALL ON FUNCTION public.g17_all_account_mapping_put(uuid,uuid,bigint,jsonb) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.g17_all_account_mapping_put(uuid,uuid,bigint,jsonb) TO ozzyl_app;

CREATE OR REPLACE FUNCTION g17_account_mapping_put(p_shop uuid,p_request uuid,p_expected bigint,p_slots jsonb)
 RETURNS SETOF gl_payment_mapping_revisions
 LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $legacy$
DECLARE v_current jsonb;v_preserved jsonb;
BEGIN
 IF NOT public.g17_chart_owner_authorized(p_shop) THEN
  RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 IF p_slots IS NULL OR jsonb_typeof(p_slots)<>'object'
 THEN RAISE EXCEPTION 'G17_INVALID_PAYMENT_MAPPING' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_object_keys(p_slots) k WHERE k NOT IN
  ('RECEIVABLE','CASH_RECORDED_CLEARING','MANUAL_BANK_CLEARING',
   'MANUAL_MOBILE_CLEARING','SALES_REVENUE','SALES_TAX_PAYABLE'))
 THEN RAISE EXCEPTION 'G17_INVALID_PAYMENT_MAPPING_SLOT' USING ERRCODE='23514'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('g17_payment_mapping'),hashtext(p_shop::text));
 SELECT slots INTO v_current FROM public.gl_payment_mapping_revisions
  WHERE shop_id=p_shop ORDER BY revision DESC LIMIT 1;
 SELECT COALESCE(jsonb_object_agg(key,value),'{}'::jsonb) INTO v_preserved
 FROM jsonb_each(COALESCE(v_current,'{}'::jsonb))
 WHERE key IN ('INVENTORY_ASSET','COGS_EXPENSE','SUPPLIER_AP_PAYABLE','SUPPLIER_REFUND_RECEIVABLE','SUPPLIER_RETURN_LOSS','SUPPLIER_RETURN_GAIN');
 RETURN QUERY SELECT * FROM public.g17_all_account_mapping_put(
  p_shop,p_request,p_expected,p_slots||v_preserved);
END $legacy$;
REVOKE ALL ON FUNCTION public.g17_account_mapping_put(uuid,uuid,bigint,jsonb) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.g17_account_mapping_put(uuid,uuid,bigint,jsonb) TO ozzyl_app;

CREATE OR REPLACE FUNCTION g17_payment_mapping_put(p_shop uuid,p_request uuid,p_expected bigint,p_slots jsonb)
 RETURNS SETOF gl_payment_mapping_revisions
 LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $legacy$
DECLARE v_current jsonb; v_preserved jsonb;
BEGIN
 IF NOT public.g17_chart_owner_authorized(p_shop) THEN
   RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501';
 END IF;
 IF p_slots IS NULL OR jsonb_typeof(p_slots)<>'object'
 THEN RAISE EXCEPTION 'G17_INVALID_PAYMENT_MAPPING' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_object_keys(p_slots) k WHERE k NOT IN
   ('RECEIVABLE','CASH_RECORDED_CLEARING','MANUAL_BANK_CLEARING','MANUAL_MOBILE_CLEARING'))
 THEN RAISE EXCEPTION 'G17_INVALID_PAYMENT_MAPPING_SLOT' USING ERRCODE='23514'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('g17_payment_mapping'),hashtext(p_shop::text));
 SELECT slots INTO v_current FROM public.gl_payment_mapping_revisions
   WHERE shop_id=p_shop ORDER BY revision DESC LIMIT 1;
 SELECT COALESCE(jsonb_object_agg(key,value),'{}'::jsonb) INTO v_preserved
   FROM jsonb_each(COALESCE(v_current,'{}'::jsonb))
   WHERE key IN ('SALES_REVENUE','SALES_TAX_PAYABLE','INVENTORY_ASSET','COGS_EXPENSE','SUPPLIER_AP_PAYABLE','SUPPLIER_REFUND_RECEIVABLE','SUPPLIER_RETURN_LOSS','SUPPLIER_RETURN_GAIN');
 RETURN QUERY SELECT * FROM public.g17_all_account_mapping_put(p_shop,p_request,p_expected,p_slots||v_preserved);
END
$legacy$;
REVOKE ALL ON FUNCTION public.g17_payment_mapping_put(uuid,uuid,bigint,jsonb) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.g17_payment_mapping_put(uuid,uuid,bigint,jsonb) TO ozzyl_app;

-- SOURCE: ops/finance-candidates/gl05bf-supplier-cash-payment-journal.sql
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

-- SOURCE: ops/finance-candidates/gl05bg-supplier-return-journal.sql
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

-- SOURCE: ops/finance-candidates/gl05bh-supplier-cash-refund-journal.sql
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

-- Explicit post-install privilege assertions; migration fails closed if an
-- earlier migration or unexpected role grant exposed any financial writer.
DO $gl05bi_guard$
DECLARE fn text;
BEGIN
 IF pg_catalog.has_table_privilege('ozzyl_app','public.gl_journal_entries','INSERT')
    OR pg_catalog.has_table_privilege('ozzyl_app','public.gl_journal_entries','SELECT')
    OR NOT (SELECT relrowsecurity AND relforcerowsecurity
            FROM pg_catalog.pg_class WHERE oid='public.gl_journal_entries'::regclass)
 THEN RAISE EXCEPTION 'GL05BI_JOURNAL_ROLE_BOUNDARY_UNSAFE'; END IF;
 FOREACH fn IN ARRAY ARRAY[
 'g17_recompute_grn_ap_source_digest_core(uuid,uuid,boolean)',
 'g17_post_supplier_cash_payment_candidate(uuid,uuid)',
 'g17_post_supplier_return_candidate(uuid,uuid)',
 'g17_post_supplier_cash_refund_candidate(uuid,uuid)',
 'g17_candidate_journal_receipt_verified(uuid,uuid)'
 ] LOOP
  IF pg_catalog.has_function_privilege('ozzyl_app','public.'||fn,'EXECUTE')
    OR pg_catalog.has_function_privilege('PUBLIC','public.'||fn,'EXECUTE')
  THEN RAISE EXCEPTION 'GL05BI_PRIVATE_WRITER_GRANT_UNSAFE %',fn; END IF;
 END LOOP;
END $gl05bi_guard$;
