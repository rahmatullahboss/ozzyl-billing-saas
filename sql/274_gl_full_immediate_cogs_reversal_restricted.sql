-- GL274: restricted, source-locked full physical COGS reversal for legacy immediate PCS.
-- NO direct app role EXECUTE, no posting during migration. Partial/tracked/batch/
-- serial/location returns are NOT eligible. Must reuse already booked, independently
-- audited full refund (GL264) and original COGS (GL269), no auto money posting.
CREATE FUNCTION g17_post_full_immediate_cogs_reversal_engine(p_shop uuid,p_refund uuid)
RETURNS TABLE(journal_id uuid,receipt_digest text,exact_replay boolean)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $reverse_cogs$
DECLARE
 v_actor uuid;v_refund public.refund_records%ROWTYPE;
 v_inv public.invoices%ROWTYPE;v_original public.gl_journal_entries%ROWTYPE;
 v_issue public.gl_journal_entries%ROWTYPE;
 v_existing public.gl_journal_entries%ROWTYPE;v_created public.gl_journal_entries%ROWTYPE;
 v_fiscal public.gl_fiscal_policies%ROWTYPE;
 v_refund_receipt record;v_line record;v_stock record;v_proof jsonb;
 v_source jsonb:='[]'::jsonb;v_lines jsonb;v_digest text;
 v_total numeric:=0;v_line_count int:=0;v_stock_count int;
 v_day date;
BEGIN
 IF p_shop IS NULL OR p_refund IS NULL OR NOT public.g17_chart_owner_authorized(p_shop)
 THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501';END IF;
 SELECT s.user_id INTO v_actor FROM public.sessions s
 WHERE s.token_hash=encode(sha256(convert_to(NULLIF(current_setting('app.g17_bearer_token',true),''),'UTF8')),'hex')
 AND s.expires_at>clock_timestamp() LIMIT 1;
 IF v_actor IS NULL THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501';END IF;
 SELECT * INTO v_refund FROM public.refund_records WHERE shop_id=p_shop AND id=p_refund FOR SHARE;
 IF NOT FOUND OR v_refund.partial_return_id IS NOT NULL
  OR v_refund.recorded_only IS DISTINCT FROM true
  OR v_refund.method NOT IN('CASH','MANUAL_BANK','MANUAL_MOBILE')
  OR v_refund.amount_minor<=0 OR v_refund.recorded_at IS NULL
  OR v_refund.recorded_at>clock_timestamp()
 THEN RAISE EXCEPTION 'G17_RETURN_COGS_REFUND_INELIGIBLE' USING ERRCODE='23514';END IF;
 PERFORM pg_advisory_xact_lock(hashtext('g17_full_return_cogs'),hashtext(p_shop::text||':'||v_refund.invoice_id::text));
 SELECT * INTO v_inv FROM public.invoices
 WHERE shop_id=p_shop AND id=v_refund.invoice_id FOR SHARE;
 IF NOT FOUND OR v_inv.status<>'REFUNDED' OR v_inv.tracked_order IS DISTINCT FROM false
  OR v_inv.voided_at IS NOT NULL OR v_inv.created_at IS NULL
  OR v_inv.created_at>v_refund.recorded_at OR v_inv.total_minor<=0
  OR v_inv.paid_minor<>v_inv.total_minor OR v_refund.amount_minor<>v_inv.total_minor
  OR (SELECT count(*) FROM public.refund_records WHERE shop_id=p_shop AND invoice_id=v_inv.id)<>1
  OR EXISTS(SELECT 1 FROM public.invoice_order_partial_returns
     WHERE shop_id=p_shop AND invoice_id=v_inv.id)
  OR EXISTS(SELECT 1 FROM public.invoice_order_returns
     WHERE shop_id=p_shop AND invoice_id=v_inv.id)
  OR EXISTS(SELECT 1 FROM public.g16_shop_authority
     WHERE shop_id=p_shop AND mode='ACTIVE')
 THEN RAISE EXCEPTION 'G17_RETURN_COGS_INVOICE_INELIGIBLE' USING ERRCODE='23514';END IF;
 v_day:=(v_refund.recorded_at AT TIME ZONE 'Asia/Dhaka')::date;
 SELECT * INTO v_original FROM public.gl_journal_entries
 WHERE shop_id=p_shop AND source_kind='SALE_COGS_VERIFIED' AND source_id=v_inv.id::text FOR SHARE;
 IF NOT FOUND OR v_original.reverses_id IS NOT NULL OR v_original.debit_minor<=0
  OR v_original.credit_minor<>v_original.debit_minor
  OR v_original.effective_day>v_day OR jsonb_array_length(v_original.lines)<>2
  OR (SELECT count(*) FROM public.gl_journal_source_audit a
      WHERE a.shop_id=p_shop AND a.journal_id=v_original.id
      AND a.source_kind='SALE_COGS_VERIFIED' AND a.source_id=v_inv.id::text
      AND a.source_digest=v_original.source_digest)<>1
 THEN RAISE EXCEPTION 'G17_RETURN_COGS_ORIGINAL_BOOKING_UNVERIFIED' USING ERRCODE='40001';END IF;
 SELECT * INTO v_issue FROM public.gl_journal_entries
 WHERE shop_id=p_shop AND source_kind='INVOICE_ISSUED' AND source_id=v_inv.id::text FOR SHARE;
 IF NOT FOUND OR v_issue.effective_day>v_day
  OR (SELECT count(*) FROM public.gl_journal_source_audit a
    WHERE a.shop_id=p_shop AND a.journal_id=v_issue.id
     AND a.source_kind='INVOICE_ISSUED' AND a.source_id=v_inv.id::text
     AND a.source_digest=v_issue.source_digest)<>1
 THEN RAISE EXCEPTION 'G17_RETURN_COGS_ORIGINAL_INVOICE_UNVERIFIED' USING ERRCODE='40001';END IF;
 -- Independent full-refund receipt must ALREADY exist. Never let this COGS
 -- writer create the refund money posting as a side effect.
 IF NOT EXISTS(SELECT 1 FROM public.gl_journal_entries j WHERE j.shop_id=p_shop
   AND j.source_kind='JOURNAL_REVERSAL' AND j.source_id=v_issue.id::text)
 OR NOT EXISTS(SELECT 1 FROM public.gl_journal_entries j WHERE j.shop_id=p_shop
   AND j.source_kind='REFUND_RECORDED' AND j.source_id=p_refund::text)
 THEN RAISE EXCEPTION 'G17_RETURN_COGS_REFUND_JOURNAL_REQUIRED' USING ERRCODE='40001';END IF;
 SELECT * INTO v_refund_receipt
 FROM public.g17_post_full_immediate_refund_engine(p_shop,p_refund);
 IF NOT FOUND OR v_refund_receipt.exact_replay IS DISTINCT FROM true
 THEN RAISE EXCEPTION 'G17_RETURN_COGS_REFUND_SOURCE_CHANGED' USING ERRCODE='40001';END IF;
 IF (SELECT count(*) FROM jsonb_array_elements(v_original.lines) l
    WHERE (l->>'lineId'='original-cogs-expense' AND l->>'side'='DEBIT'
      AND l->>'accountKind'='EXPENSE') OR
    (l->>'lineId'='inventory-cost-outflow' AND l->>'side'='CREDIT'
      AND l->>'accountKind'='ASSET'))<>2
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(v_original.lines) l
   WHERE (l->>'amountMinor')::numeric<>v_original.debit_minor)
 THEN RAISE EXCEPTION 'G17_RETURN_COGS_ORIGINAL_ACCOUNTS_INVALID' USING ERRCODE='40001';END IF;
 FOR v_line IN
   SELECT l.*,p.track_stock FROM public.invoice_lines l
   LEFT JOIN public.catalog_products p ON p.shop_id=l.shop_id AND p.id=l.product_id
   WHERE l.shop_id=p_shop AND l.invoice_id=v_inv.id ORDER BY l.id
 LOOP
  v_line_count:=v_line_count+1;
  IF v_line_count>100 OR v_line.product_id IS NULL OR v_line.track_stock IS DISTINCT FROM true
   OR v_line.unit_code IS DISTINCT FROM 'PCS' OR v_line.quantity IS NULL
   OR v_line.quantity<=0 OR v_line.quantity>1000000000
   OR v_line.quantity<>trunc(v_line.quantity)
   OR (v_line.requires_delivery IS TRUE AND v_line.delivered_quantity<v_line.quantity)
   OR (to_jsonb(v_line)->>'selling_unit_id') IS NOT NULL
   OR (to_jsonb(v_line)->>'selling_factor') IS NOT NULL
   OR (to_jsonb(v_line)->>'base_stock_units') IS NOT NULL
   OR (to_jsonb(v_line)->>'bundle_base_factor') IS NOT NULL
   OR (to_jsonb(v_line)->>'scale_base_units') IS NOT NULL
   OR EXISTS(SELECT 1 FROM public.pharmacy_product_controls pc
     WHERE pc.shop_id=p_shop AND pc.product_id=v_line.product_id)
   OR EXISTS(SELECT 1 FROM public.electronics_serial_units u
     WHERE u.shop_id=p_shop AND u.product_id=v_line.product_id)
  THEN RAISE EXCEPTION 'G17_RETURN_COGS_PRODUCT_CLASS_UNSUPPORTED' USING ERRCODE='23514';END IF;
  SELECT count(*) INTO v_stock_count FROM public.stock_movements m
   WHERE m.shop_id=p_shop AND m.invoice_line_id=v_line.id;
  IF v_stock_count<>2 THEN
   RAISE EXCEPTION 'G17_RETURN_COGS_PHYSICAL_EVENT_COUNT' USING ERRCODE='23514';END IF;
  SELECT s.id sale_id,s.delta_pieces sale_delta,s.before_pieces sale_before,
   s.after_pieces sale_after,s.location_id sale_location,s.created_at sale_at,
   se.id sale_event,se.valuation_version sale_version,se.source_evidence sale_evidence,
   se.asset_before sale_asset_before,se.asset_after sale_asset_after,
   se.unknown_before sale_unknown_before,se.unknown_after sale_unknown_after,
   se.cost_minor sale_cost,se.physical_base sale_physical,
   se.on_hand_before sale_event_before,se.on_hand_after sale_event_after,
   se.unknown_reason sale_unknown_reason,
   r.id return_id,r.delta_pieces return_delta,r.before_pieces return_before,
   r.after_pieces return_after,r.location_id return_location,r.created_at return_at,
   r.order_return_id,r.order_partial_return_id,
   r.pharmacy_original_sale_movement_id,r.pharmacy_original_batch_sale_event_id,
   re.id return_event,re.valuation_version return_version,re.source_evidence return_evidence,
   re.asset_before return_asset_before,re.asset_after return_asset_after,
   re.unknown_before return_unknown_before,re.unknown_after return_unknown_after,
   re.cost_minor return_cost,re.physical_base return_physical,
   re.on_hand_before return_event_before,re.on_hand_after return_event_after,
   re.unknown_reason return_unknown_reason
  INTO v_stock FROM public.stock_movements s
   JOIN public.stock_movements r ON r.shop_id=s.shop_id AND r.invoice_line_id=s.invoice_line_id
    AND r.kind='REFUND' AND r.product_id=s.product_id AND r.reverses_id=s.id
   JOIN public.cogs_stock_events se ON se.shop_id=s.shop_id AND se.stock_movement_id=s.id
    AND se.kind='SALE' AND se.invoice_line_id=v_line.id AND se.product_id=v_line.product_id
   JOIN public.cogs_stock_events re ON re.shop_id=r.shop_id AND re.stock_movement_id=r.id
    AND re.kind='REFUND' AND re.invoice_line_id=v_line.id AND re.product_id=v_line.product_id
  WHERE s.shop_id=p_shop AND s.invoice_line_id=v_line.id
   AND s.product_id=v_line.product_id AND s.kind='SALE';
  IF NOT FOUND OR v_stock.sale_location IS NOT NULL OR v_stock.return_location IS NOT NULL
   OR v_stock.order_return_id IS NOT NULL OR v_stock.order_partial_return_id IS NOT NULL
   OR v_stock.pharmacy_original_sale_movement_id IS NOT NULL
   OR v_stock.pharmacy_original_batch_sale_event_id IS NOT NULL
   OR v_stock.sale_at IS NULL OR v_stock.return_at IS NULL
   OR v_stock.sale_at<v_inv.created_at OR v_stock.sale_at>v_stock.return_at
   OR v_stock.return_at>v_refund.recorded_at
   OR EXISTS(SELECT 1 FROM public.stock_movements intermediate
    WHERE intermediate.shop_id=p_shop AND intermediate.product_id=v_line.product_id
      AND intermediate.id NOT IN(v_stock.sale_id,v_stock.return_id)
      AND intermediate.created_at BETWEEN v_stock.sale_at AND v_stock.return_at)
   OR v_stock.sale_delta IS NULL OR v_stock.return_delta IS NULL
   OR v_stock.sale_before IS NULL OR v_stock.sale_after IS NULL
   OR v_stock.return_before IS NULL OR v_stock.return_after IS NULL
   OR v_stock.sale_delta<>-v_line.quantity OR v_stock.return_delta<>v_line.quantity
   OR v_stock.sale_before+v_stock.sale_delta<>v_stock.sale_after
   OR v_stock.return_before<>v_stock.sale_after
   OR v_stock.return_after<>v_stock.sale_before
   OR v_stock.sale_physical IS NULL OR v_stock.return_physical IS NULL
   OR v_stock.sale_event_before IS NULL OR v_stock.sale_event_after IS NULL
   OR v_stock.return_event_before IS NULL OR v_stock.return_event_after IS NULL
   OR v_stock.sale_asset_before IS NULL OR v_stock.sale_asset_after IS NULL
   OR v_stock.return_asset_before IS NULL OR v_stock.return_asset_after IS NULL
   OR v_stock.sale_physical<>v_stock.sale_delta
   OR v_stock.return_physical<>v_stock.return_delta
   OR v_stock.sale_event_before<>v_stock.sale_before
   OR v_stock.sale_event_after<>v_stock.sale_after
   OR v_stock.return_event_before<>v_stock.return_before
   OR v_stock.return_event_after<>v_stock.return_after
   OR v_stock.sale_version IS NULL OR v_stock.return_version IS NULL
   OR v_stock.sale_version<1 OR v_stock.return_version<1
   OR v_stock.sale_unknown_before IS NULL OR v_stock.sale_unknown_after IS NULL
   OR v_stock.return_unknown_before IS NULL OR v_stock.return_unknown_after IS NULL
   OR v_stock.sale_unknown_before<>0 OR v_stock.sale_unknown_after<>0
   OR v_stock.return_unknown_before<>0 OR v_stock.return_unknown_after<>0
   OR v_stock.sale_unknown_reason IS NOT NULL OR v_stock.return_unknown_reason IS NOT NULL
   OR v_stock.sale_cost<=0 OR v_stock.sale_cost IS NULL
   OR v_stock.return_cost<>v_stock.sale_cost
   OR v_stock.sale_asset_before-v_stock.sale_asset_after<>v_stock.sale_cost
   OR v_stock.return_asset_before<>v_stock.sale_asset_after
   OR v_stock.return_asset_after<>v_stock.sale_asset_before
   OR v_stock.return_asset_after-v_stock.return_asset_before<>v_stock.return_cost
   OR v_stock.return_cost IS NULL
   OR v_stock.return_evidence IS DISTINCT FROM v_stock.sale_evidence
   OR jsonb_typeof(v_stock.sale_evidence)<>'array'
   OR jsonb_array_length(v_stock.sale_evidence)<>1
  THEN RAISE EXCEPTION 'G17_RETURN_COGS_FULL_PHYSICAL_PROOF_MISSING' USING ERRCODE='23514';END IF;
  -- GL05Y Phase 1 re-authenticates original APPROVED_OPENING only. Mixed GRN
  -- provenance, G16 location and batch/serial flows remain fail-closed.
  v_proof:=v_stock.sale_evidence->0;
  IF v_proof->>'kind'<>'APPROVED_OPENING' OR
   NOT EXISTS(SELECT 1 FROM public.cogs_opening_evidence o
    WHERE o.shop_id=p_shop AND o.product_id=v_line.product_id
      AND o.id::text=v_proof->>'referenceId'
      AND o.recorded_at::text=v_proof->>'sourceVersion')
  THEN RAISE EXCEPTION 'G17_RETURN_COGS_ORIGINAL_PROVENANCE_CHANGED' USING ERRCODE='23514';END IF;
  v_total:=v_total+v_stock.sale_cost;
  IF v_total>9223372036854775807 THEN
    RAISE EXCEPTION 'G17_RETURN_COGS_AMOUNT_OVERFLOW' USING ERRCODE='23514';END IF;
  v_source:=v_source||jsonb_build_array(jsonb_build_array(
   v_line.id::text,v_line.product_id::text,v_line.quantity::text,
   v_stock.sale_id::text,v_stock.sale_delta::text,v_stock.sale_before::text,
   v_stock.sale_after::text,v_stock.sale_event::text,
   v_stock.sale_version::text,v_stock.sale_cost::text,v_stock.sale_evidence));
 END LOOP;
 IF v_line_count<1 OR v_total<>v_original.debit_minor THEN
  RAISE EXCEPTION 'G17_RETURN_COGS_TOTAL_UNVERIFIED' USING ERRCODE='23514';END IF;
 v_digest:=encode(sha256(convert_to(jsonb_build_array('GL_DB_ORIGINAL_COGS_V1',
   p_shop::text,v_inv.id::text,v_issue.receipt_digest,
   v_total::bigint::text,v_source)::text,'UTF8')),'hex');
 IF v_digest<>v_original.source_digest THEN
  RAISE EXCEPTION 'G17_RETURN_COGS_ORIGINAL_DIGEST_CHANGED' USING ERRCODE='40001';END IF;
 SELECT * INTO v_existing FROM public.gl_journal_entries
  WHERE shop_id=p_shop AND source_kind='JOURNAL_REVERSAL'
   AND source_id=v_original.id::text;
 IF FOUND THEN
  IF v_existing.reverses_id<>v_original.id OR
   v_existing.source_digest<>v_original.receipt_digest OR
   v_existing.debit_minor<>v_total OR
   v_existing.credit_minor<>v_total OR v_existing.effective_day<>v_day OR
   (SELECT count(*) FROM public.gl_journal_source_audit a
     WHERE a.shop_id=p_shop AND a.journal_id=v_existing.id
     AND a.source_kind='JOURNAL_REVERSAL' AND a.source_id=v_original.id::text
     AND a.source_digest=v_original.receipt_digest)<>1
  THEN RAISE EXCEPTION 'G17_RETURN_COGS_REVERSAL_CONFLICT' USING ERRCODE='40001';END IF;
  journal_id:=v_existing.id;receipt_digest:=v_existing.receipt_digest;
  exact_replay:=true;RETURN NEXT;RETURN;
 END IF;
 SELECT * INTO v_fiscal FROM public.gl_fiscal_policies WHERE shop_id=p_shop FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G17_RETURN_COGS_FISCAL_REQUIRED' USING ERRCODE='40001';END IF;
 SELECT jsonb_agg((l.value-'accountCode'-'accountName'-'accountKind')||
    jsonb_build_object('side',CASE l.value->>'side'
     WHEN 'DEBIT' THEN 'CREDIT' ELSE 'DEBIT' END)
    ORDER BY l.value->>'lineId')
 INTO v_lines FROM jsonb_array_elements(v_original.lines) l(value);
 INSERT INTO public.gl_journal_entries(shop_id,id,effective_day,source_kind,source_id,
   source_digest,fiscal_revision,mapping_revision,reverses_id,lines,
   debit_minor,credit_minor,receipt_digest)
 VALUES(p_shop,gen_random_uuid(),v_day,'JOURNAL_REVERSAL',v_original.id::text,
   v_original.receipt_digest,v_fiscal.revision,v_original.mapping_revision,
   v_original.id,v_lines,1,1,repeat('0',64))
 RETURNING * INTO v_created;
 INSERT INTO public.gl_journal_source_audit(shop_id,journal_id,source_kind,source_id,source_digest,actor_id)
 VALUES(p_shop,v_created.id,'JOURNAL_REVERSAL',v_original.id::text,v_original.receipt_digest,v_actor);
 journal_id:=v_created.id;receipt_digest:=v_created.receipt_digest;
 exact_replay:=false;RETURN NEXT;
END $reverse_cogs$;
REVOKE ALL ON FUNCTION g17_post_full_immediate_cogs_reversal_engine(uuid,uuid)
 FROM PUBLIC,ozzyl_app;
