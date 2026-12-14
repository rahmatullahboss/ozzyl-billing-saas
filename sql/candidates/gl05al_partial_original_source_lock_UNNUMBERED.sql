-- GL05AL candidate: preserve the SQL341 original snapshot byte-for-byte for
-- the original writer, and replay that same historical snapshot after strictly
-- partial returns. Private only. NOT a canonical migration or posting engine.
CREATE FUNCTION public.g17_tracked_original_source_snapshot_mode(p_shop uuid,p_invoice uuid,p_allow_partial boolean)
 RETURNS TABLE(source_snapshot jsonb,cost_minor bigint,effective_day date)
 LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $guard$
DECLARE
 v_invoice public.invoices%ROWTYPE;v_actor uuid;
 v_line record;v_h record;v_move record;v_loc record;v_e record;
 v_proof jsonb;v_valid boolean;v_count int:=0;v_hcount int;v_mcount int;v_lcount int;
 v_day date;v_cost numeric:=0;v_source jsonb:='[]'::jsonb;
BEGIN
 IF p_shop IS NULL OR p_invoice IS NULL OR p_allow_partial IS NULL OR NOT public.g17_chart_owner_authorized(p_shop)
 THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 SELECT s.user_id INTO v_actor FROM public.sessions s
 WHERE s.token_hash=encode(sha256(convert_to(NULLIF(current_setting('app.g17_bearer_token',true),''),'UTF8')),'hex')
  AND s.expires_at>clock_timestamp() LIMIT 1;
 IF v_actor IS NULL THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('g17_tracked_source'),hashtext(p_shop::text||':'||p_invoice::text));
 SELECT * INTO v_invoice FROM public.invoices i
 WHERE i.shop_id=p_shop AND i.id=p_invoice FOR SHARE;
 IF NOT FOUND OR v_invoice.tracked_order IS DISTINCT FROM true
  OR v_invoice.status<>'POSTED' OR v_invoice.voided_at IS NOT NULL
  OR v_invoice.created_at IS NULL OR v_invoice.created_at>clock_timestamp()
  OR v_invoice.total_minor<=0 OR v_invoice.paid_minor<0
  OR v_invoice.paid_minor>v_invoice.total_minor
 THEN RAISE EXCEPTION 'G17_TRACKED_ORIGINAL_INVOICE_INELIGIBLE' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM public.refund_records r WHERE r.shop_id=p_shop AND r.invoice_id=p_invoice
      AND (NOT p_allow_partial OR r.partial_return_id IS NULL OR NOT EXISTS(
        SELECT 1 FROM public.invoice_order_partial_returns d WHERE d.shop_id=p_shop
        AND d.invoice_id=p_invoice AND d.id=r.partial_return_id)))
   OR EXISTS(SELECT 1 FROM public.invoice_order_returns r WHERE r.shop_id=p_shop AND r.invoice_id=p_invoice)
   OR (NOT p_allow_partial AND EXISTS(SELECT 1 FROM public.invoice_order_partial_returns r WHERE r.shop_id=p_shop AND r.invoice_id=p_invoice))
   OR (p_allow_partial AND NOT EXISTS(SELECT 1 FROM public.invoice_order_partial_returns r WHERE r.shop_id=p_shop AND r.invoice_id=p_invoice))
   OR EXISTS(SELECT 1 FROM public.invoice_payments p WHERE p.shop_id=p_shop AND p.invoice_id=p_invoice
     AND (p.amount_minor<=0 OR p.g16_correction_source_payment_id IS NOT NULL
       OR p.g16_correction_paired_payment_id IS NOT NULL))
   OR (SELECT COALESCE(sum(p.amount_minor::numeric),0) FROM public.invoice_payments p
       WHERE p.shop_id=p_shop AND p.invoice_id=p_invoice)<>v_invoice.paid_minor
 THEN RAISE EXCEPTION 'G17_TRACKED_ORIGINAL_CORRECTION_OR_MONEY_UNVERIFIED' USING ERRCODE='23514'; END IF;
 SELECT count(*) INTO v_count FROM
  (SELECT 1 FROM public.invoice_lines l WHERE l.shop_id=p_shop AND l.invoice_id=p_invoice LIMIT 101) bounded;
 IF v_count NOT BETWEEN 1 AND 100
 THEN RAISE EXCEPTION 'G17_TRACKED_ORIGINAL_LINE_SCOPE_UNSUPPORTED' USING ERRCODE='23514'; END IF;
 v_count:=0;
 FOR v_line IN
  SELECT l.*,p.track_stock,loc.id AS valid_location,loc.branch_id AS source_branch
  FROM public.invoice_lines l
  LEFT JOIN public.catalog_products p ON p.shop_id=l.shop_id AND p.id=l.product_id
  LEFT JOIN public.inventory_locations loc ON loc.shop_id=l.shop_id
   AND loc.id=l.source_location_id AND loc.active AND loc.kind='SALEABLE'
  WHERE l.shop_id=p_shop AND l.invoice_id=p_invoice ORDER BY l.id
 LOOP
  v_count:=v_count+1;
  IF v_line.product_id IS NULL OR v_line.track_stock IS DISTINCT FROM true
   OR v_line.requires_delivery IS DISTINCT FROM true
   OR v_line.unit_code IS DISTINCT FROM 'PCS' OR
   v_line.quantity IS NULL OR v_line.quantity<=0 OR
   v_line.quantity<>trunc(v_line.quantity) OR v_line.quantity>1000000000 OR
   v_line.total_minor IS NULL OR v_line.total_minor<=0 OR
   v_line.delivered_quantity IS DISTINCT FROM v_line.quantity OR
   v_line.reserved_pieces IS DISTINCT FROM 0 OR
   v_line.valid_location IS NULL OR v_line.source_branch IS NULL OR
   v_line.selling_unit_id IS NOT NULL OR v_line.selling_factor IS NOT NULL OR
   v_line.base_stock_units IS NOT NULL OR
   v_line.bundle_base_factor IS NOT NULL OR v_line.scale_base_units IS NOT NULL OR
   EXISTS(SELECT 1 FROM public.pharmacy_product_controls pc WHERE pc.shop_id=p_shop
     AND pc.product_id=v_line.product_id) OR
   EXISTS(SELECT 1 FROM public.electronics_serial_units u WHERE u.shop_id=p_shop
     AND u.product_id=v_line.product_id)
  THEN RAISE EXCEPTION 'G17_TRACKED_ORIGINAL_LINE_NOT_SIMPLE_PCS' USING ERRCODE='23514'; END IF;
  SELECT count(*) INTO v_hcount FROM public.invoice_handover_lines hl
  WHERE hl.shop_id=p_shop AND hl.invoice_id=p_invoice AND hl.invoice_line_id=v_line.id;
  IF v_hcount<>1 THEN
   RAISE EXCEPTION 'G17_TRACKED_ORIGINAL_HANDOVER_LINE_NOT_UNIQUE' USING ERRCODE='23514'; END IF;
  SELECT hl.id AS handover_line_id,hl.quantity,h.id AS handover_id,
     h.recorded_at,h.handed_over_on,h.handover_branch_id,h.actor_user_id
  INTO v_h FROM public.invoice_handover_lines hl
  JOIN public.invoice_handovers h ON h.shop_id=hl.shop_id
    AND h.id=hl.handover_id AND h.invoice_id=p_invoice
  WHERE hl.shop_id=p_shop AND hl.invoice_id=p_invoice AND hl.invoice_line_id=v_line.id;
  IF NOT FOUND OR v_h.quantity IS DISTINCT FROM v_line.quantity OR
    v_h.actor_user_id IS NULL OR v_h.handover_branch_id IS DISTINCT FROM v_line.source_branch
    OR v_h.recorded_at IS NULL OR v_h.recorded_at<v_invoice.created_at
    OR v_h.recorded_at>clock_timestamp() OR
    v_h.handed_over_on IS DISTINCT FROM
     (v_h.recorded_at AT TIME ZONE 'Asia/Dhaka')::date
  THEN RAISE EXCEPTION 'G17_TRACKED_ORIGINAL_HANDOVER_AUTH_MISMATCH' USING ERRCODE='23514'; END IF;
  SELECT count(*) INTO v_mcount FROM public.stock_movements m
  WHERE m.shop_id=p_shop AND m.invoice_line_id=v_line.id
    AND (NOT p_allow_partial OR m.kind='SALE');
  IF p_allow_partial AND EXISTS(SELECT 1 FROM public.stock_movements m
    WHERE m.shop_id=p_shop AND m.invoice_line_id=v_line.id AND m.kind IS DISTINCT FROM 'SALE'
      AND (m.kind IS DISTINCT FROM 'RETURN' OR m.order_partial_return_id IS NULL OR NOT EXISTS(
        SELECT 1 FROM public.invoice_order_partial_returns d WHERE d.shop_id=p_shop
        AND d.invoice_id=p_invoice AND d.id=m.order_partial_return_id)))
  THEN RAISE EXCEPTION 'G17_TRACKED_ORIGINAL_MIXED_RETURN_SCOPE' USING ERRCODE='23514'; END IF;
  IF v_mcount<>1 THEN RAISE EXCEPTION 'G17_TRACKED_ORIGINAL_STOCK_MOVEMENT_SCOPE' USING ERRCODE='23514'; END IF;
  SELECT m.*,e.id AS cost_event_id,e.kind AS cost_kind,e.product_id AS cost_product,
    e.invoice_line_id AS cost_line,e.stock_movement_id AS cost_stock_id,
    e.physical_base,e.on_hand_before,e.on_hand_after,e.valuation_version,
    e.asset_before,e.asset_after,e.unknown_before,e.unknown_after,
    e.cost_minor,e.unknown_reason,e.source_evidence
  INTO v_move FROM public.stock_movements m
  LEFT JOIN public.cogs_stock_events e ON e.shop_id=m.shop_id AND e.stock_movement_id=m.id
  WHERE m.shop_id=p_shop AND m.invoice_line_id=v_line.id
    AND (NOT p_allow_partial OR m.kind='SALE');
  IF NOT FOUND OR v_move.kind IS DISTINCT FROM 'SALE' OR
     v_move.handover_line_id IS DISTINCT FROM v_h.handover_line_id OR
     v_move.product_id IS DISTINCT FROM v_line.product_id OR
     v_move.actor_user_id IS DISTINCT FROM v_h.actor_user_id OR
     v_move.location_id IS DISTINCT FROM v_line.source_location_id OR
     v_move.delta_pieces IS DISTINCT FROM -v_line.quantity OR
     v_move.before_pieces IS NULL OR v_move.after_pieces IS NULL OR
     v_move.before_pieces+v_move.delta_pieces<>v_move.after_pieces OR
     v_move.created_at IS NULL OR v_move.created_at<v_invoice.created_at OR
     v_move.created_at>clock_timestamp() OR
     v_move.cost_event_id IS NULL OR v_move.cost_kind IS DISTINCT FROM 'SALE' OR
     v_move.cost_product IS DISTINCT FROM v_line.product_id OR
     v_move.cost_line IS DISTINCT FROM v_line.id OR
     v_move.cost_stock_id IS DISTINCT FROM v_move.id OR
     v_move.physical_base IS DISTINCT FROM v_move.delta_pieces OR
     v_move.on_hand_before IS DISTINCT FROM v_move.before_pieces OR
     v_move.on_hand_after IS DISTINCT FROM v_move.after_pieces OR
     v_move.valuation_version IS NULL OR v_move.valuation_version<1 OR
     v_move.cost_minor IS NULL OR
     v_move.cost_minor<=0 OR v_move.asset_before IS NULL OR
     v_move.asset_after IS NULL OR
     v_move.asset_before-v_move.asset_after IS DISTINCT FROM v_move.cost_minor OR
     v_move.unknown_before IS DISTINCT FROM 0 OR v_move.unknown_after IS DISTINCT FROM 0 OR
     v_move.unknown_reason IS NOT NULL OR
     jsonb_typeof(v_move.source_evidence) IS DISTINCT FROM 'array' OR
     jsonb_array_length(COALESCE(v_move.source_evidence,'[]'::jsonb)) NOT BETWEEN 1 AND 500
  THEN RAISE EXCEPTION 'G17_TRACKED_ORIGINAL_COGS_STOCK_UNVERIFIED' USING ERRCODE='23514'; END IF;
  IF (v_move.created_at AT TIME ZONE 'Asia/Dhaka')::date
    IS DISTINCT FROM (v_h.recorded_at AT TIME ZONE 'Asia/Dhaka')::date
  THEN RAISE EXCEPTION 'G17_TRACKED_HANDOVER_TIMELINE_MISMATCH' USING ERRCODE='23514'; END IF;
  IF v_day IS NULL THEN v_day:=(v_move.created_at AT TIME ZONE 'Asia/Dhaka')::date;
  ELSIF v_day<>(v_move.created_at AT TIME ZONE 'Asia/Dhaka')::date
  THEN RAISE EXCEPTION 'G17_TRACKED_MULTIDAY_ACCOUNTING_UNSUPPORTED' USING ERRCODE='23514'; END IF;
  SELECT count(*) INTO v_lcount FROM public.location_stock_events le
  WHERE le.shop_id=p_shop AND le.product_id=v_line.product_id AND
    le.source_kind='HANDOVER' AND le.source_id=v_h.handover_line_id;
  IF v_lcount<>1 THEN
    RAISE EXCEPTION 'G17_TRACKED_LOCATION_EVENT_NOT_UNIQUE' USING ERRCODE='23514'; END IF;
  SELECT le.* INTO v_loc FROM public.location_stock_events le
  WHERE le.shop_id=p_shop AND le.product_id=v_line.product_id AND
    le.source_kind='HANDOVER' AND le.source_id=v_h.handover_line_id;
  IF NOT FOUND OR v_loc.id IS NULL OR
   v_loc.location_id IS DISTINCT FROM v_line.source_location_id
   OR v_loc.actor_user_id IS DISTINCT FROM v_h.actor_user_id
   OR v_loc.delta_physical_base IS DISTINCT FROM v_move.delta_pieces
   OR v_loc.delta_reserved_base IS DISTINCT FROM v_move.delta_pieces
   OR v_loc.before_physical_base IS NULL OR v_loc.after_physical_base IS NULL
   OR v_loc.before_physical_base+v_loc.delta_physical_base<>v_loc.after_physical_base
   OR v_loc.before_reserved_base IS NULL OR v_loc.after_reserved_base IS NULL
   OR v_loc.before_reserved_base+v_loc.delta_reserved_base<>v_loc.after_reserved_base
  THEN RAISE EXCEPTION 'G17_TRACKED_LOCATION_MOVEMENT_MISMATCH' USING ERRCODE='23514'; END IF;
  FOR v_proof IN SELECT value FROM jsonb_array_elements(v_move.source_evidence)
  LOOP
   v_valid:=false;
   IF jsonb_typeof(v_proof)='object' AND
      jsonb_typeof(v_proof->'referenceId')='string' AND
      jsonb_typeof(v_proof->'sourceVersion')='string'
   THEN
    IF v_proof->>'kind'='APPROVED_OPENING' THEN
     SELECT EXISTS(SELECT 1 FROM public.cogs_opening_evidence o
      WHERE o.shop_id=p_shop AND o.product_id=v_line.product_id AND
       o.id::text=v_proof->>'referenceId' AND
       o.recorded_at::text=v_proof->>'sourceVersion') INTO v_valid;
    ELSIF v_proof->>'kind'='VERIFIED_RECEIPT' THEN
     SELECT EXISTS(SELECT 1 FROM public.cogs_stock_events pe
      JOIN public.purchase_receipt_lines pr ON pr.shop_id=pe.shop_id
       AND pr.id=pe.source_purchase_receipt_line_id AND pr.product_id=pe.product_id
      JOIN public.purchase_order_lines pol ON pol.shop_id=pr.shop_id
       AND pol.id=pr.purchase_order_line_id AND pol.purchase_order_id=pr.order_id
       AND pol.product_id=pr.product_id
      JOIN public.stock_movements pm ON pm.shop_id=pe.shop_id
       AND pm.id=pe.stock_movement_id AND pm.kind='PURCHASE'
       AND pm.product_id=pr.product_id AND pm.purchase_receipt_line_id=pr.id
      WHERE pe.shop_id=p_shop AND pe.product_id=v_line.product_id AND pe.kind='PURCHASE'
       AND pr.id::text=v_proof->>'referenceId'
       AND pe.valuation_version::text=v_proof->>'sourceVersion'
       AND pe.valuation_version>=2 AND pe.cost_minor IS NULL
       AND pe.unknown_reason='NON_SALE_PURCHASE_ASSET'
       AND pe.physical_base=pm.delta_pieces AND pe.on_hand_before=pm.before_pieces
       AND pe.on_hand_after=pm.after_pieces
       AND pm.delta_pieces=pr.received_base_units
       AND pm.before_pieces=pr.stock_before AND pm.after_pieces=pr.stock_after
       AND pr.received_pack_quantity*pol.base_units_per_pack=pr.received_base_units
       AND pr.received_cost_minor=round(pr.received_pack_quantity*pol.unit_cost_minor)
       AND pe.asset_after-pe.asset_before=pr.received_cost_minor) INTO v_valid;
    END IF;
   END IF;
   IF NOT v_valid THEN
    RAISE EXCEPTION 'G17_TRACKED_ORIGINAL_PROVENANCE_CONFLICT' USING ERRCODE='23514'; END IF;
  END LOOP;
  v_cost:=v_cost+v_move.cost_minor;
  IF v_cost>9223372036854775807
   THEN RAISE EXCEPTION 'G17_TRACKED_ORIGINAL_COST_OVERFLOW' USING ERRCODE='23514'; END IF;
  v_source:=v_source||jsonb_build_array(jsonb_build_array(
   v_line.id::text,v_line.product_id::text,v_line.quantity::text,
   v_line.total_minor::text,v_line.source_location_id::text,
   v_h.handover_id::text,v_h.handover_line_id::text,
   to_char(v_h.recorded_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
   v_h.handover_branch_id::text,v_h.actor_user_id::text,
   v_move.id::text,v_move.delta_pieces::text,v_move.before_pieces::text,
   v_move.after_pieces::text,v_move.cost_event_id::text,
   v_move.valuation_version::text,v_move.cost_minor::text,
   v_move.asset_before::text,v_move.asset_after::text,
   v_loc.id::text,v_loc.delta_physical_base::text,v_loc.delta_reserved_base::text,
   v_move.source_evidence));
 END LOOP;
 IF v_count NOT BETWEEN 1 AND 100 OR v_cost<=0 OR v_day IS NULL
 THEN RAISE EXCEPTION 'G17_TRACKED_ORIGINAL_SOURCE_EMPTY' USING ERRCODE='23514'; END IF;
 source_snapshot:=v_source;cost_minor:=v_cost::bigint;effective_day:=v_day;
 RETURN NEXT;
END $guard$;
REVOKE ALL ON FUNCTION public.g17_tracked_original_source_snapshot_mode(uuid,uuid,boolean)
 FROM PUBLIC,ozzyl_app;

-- Original writer retains its original exact signature and no-return policy.
CREATE OR REPLACE FUNCTION public.g17_tracked_original_source_snapshot(p_shop uuid,p_invoice uuid)
 RETURNS TABLE(source_snapshot jsonb,cost_minor bigint,effective_day date)
 LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $original$
 SELECT * FROM public.g17_tracked_original_source_snapshot_mode(p_shop,p_invoice,false)
$original$;
REVOKE ALL ON FUNCTION public.g17_tracked_original_source_snapshot(uuid,uuid) FROM PUBLIC,ozzyl_app;

-- A private, non-posting prerequisite. The invoice row remains locked through
-- the calling transaction. Do not grant app EXECUTE or expose via HTTP.
-- No amount, digest, account, actor or date accepted from the caller.
CREATE FUNCTION public.g17_lock_partial_original_pair(p_shop uuid,p_invoice uuid)
 RETURNS TABLE(invoice_journal_id uuid,cogs_journal_id uuid,
   invoice_source_digest text,cogs_source_digest text,
   original_cost_minor bigint,original_effective_day date)
 LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $locked$
DECLARE
 v_inv public.invoices%ROWTYPE; v_pair record; v_tracked record;
 v_lines jsonb; v_tax_snapshot public.invoice_tax_snapshots%ROWTYPE;
 v_count int; v_gross numeric; v_net numeric; v_tax numeric:=0;
 v_tax_raw jsonb:='null'::jsonb; v_issue_digest text; v_cogs_digest text;
 v_lock text;
BEGIN
 IF p_shop IS NULL OR p_invoice IS NULL OR NOT public.g17_chart_owner_authorized(p_shop)
 THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 -- Try rather than wait for an original writer; canonical return paths lock
 -- the same invoice row FOR UPDATE. A busy invoice is retryable, not a quote.
 FOREACH v_lock IN ARRAY ARRAY['g17_tracked_original_pair','g17_invoice_source',
   'g17_tracked_invoice_cogs','g17_tracked_source'] LOOP
  IF NOT pg_try_advisory_xact_lock(hashtext(v_lock),hashtext(p_shop::text||':'||p_invoice::text))
  THEN RAISE EXCEPTION 'G17_PARTIAL_ORIGINAL_BUSY' USING ERRCODE='40001'; END IF;
 END LOOP;
 SELECT * INTO v_inv FROM public.invoices i WHERE i.shop_id=p_shop AND i.id=p_invoice FOR UPDATE NOWAIT;
 IF NOT FOUND OR v_inv.tracked_order IS DISTINCT FROM true OR v_inv.status<>'POSTED'
  OR v_inv.voided_at IS NOT NULL
 THEN RAISE EXCEPTION 'G17_PARTIAL_ORIGINAL_INELIGIBLE' USING ERRCODE='23514'; END IF;
 IF NOT public.g17_chart_owner_authorized(p_shop)
 THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 SELECT * INTO v_pair FROM public.g17_tracked_original_journal_readback(p_shop,p_invoice);
 IF v_pair.tracked_journal_count IS DISTINCT FROM 2 OR v_pair.tracked_audited_journal_count IS DISTINCT FROM 2
  OR v_pair.invoice_audit_count IS DISTINCT FROM 1 OR v_pair.cogs_audit_count IS DISTINCT FROM 1
  OR v_pair.legacy_invoice_journal_count IS DISTINCT FROM 0 OR v_pair.legacy_cogs_journal_count IS DISTINCT FROM 0
  OR v_pair.invoice_receipt_replayed IS DISTINCT FROM true OR v_pair.cogs_receipt_replayed IS DISTINCT FROM true
  OR v_pair.invoice_lines_matched IS DISTINCT FROM true OR v_pair.cogs_lines_matched IS DISTINCT FROM true
  OR v_pair.invoice_id IS NULL OR v_pair.cogs_id IS NULL OR v_pair.invoice_id=v_pair.cogs_id
  OR v_pair.invoice_effective_day IS DISTINCT FROM v_pair.cogs_effective_day
  OR EXISTS(SELECT 1 FROM public.gl_journal_entries j WHERE j.shop_id=p_shop
      AND j.reverses_id IN(v_pair.invoice_id,v_pair.cogs_id))
 THEN RAISE EXCEPTION 'G17_PARTIAL_ORIGINAL_PAIR_UNVERIFIED' USING ERRCODE='40001'; END IF;
 SELECT * INTO v_tracked FROM public.g17_tracked_original_source_snapshot_mode(p_shop,p_invoice,true);
 IF v_tracked.source_snapshot IS NULL OR v_tracked.cost_minor IS NULL OR v_tracked.cost_minor<=0
  OR v_tracked.cost_minor::text IS DISTINCT FROM v_pair.cogs_debit_minor
  OR v_tracked.effective_day IS DISTINCT FROM v_pair.cogs_effective_day
 THEN RAISE EXCEPTION 'G17_PARTIAL_ORIGINAL_COST_UNVERIFIED' USING ERRCODE='40001'; END IF;
 -- Reproduce SQL342 issue digest exactly (not merely the stored GL340 receipt).
 SELECT count(*)::int,COALESCE(sum(l.total_minor::numeric),0),
   jsonb_agg(jsonb_build_array(l.id::text,l.total_minor::text) ORDER BY l.id)
 INTO v_count,v_gross,v_lines FROM (SELECT id,total_minor FROM public.invoice_lines
   WHERE shop_id=p_shop AND invoice_id=p_invoice ORDER BY id LIMIT 1001) l;
 IF v_count NOT BETWEEN 1 AND 1000 OR v_gross>9223372036854775807
   OR v_inv.discount_minor IS NULL OR v_inv.discount_minor<0 OR v_inv.discount_minor>v_gross
 THEN RAISE EXCEPTION 'G17_PARTIAL_ORIGINAL_LINES_INVALID' USING ERRCODE='23514'; END IF;
 v_net:=v_gross-v_inv.discount_minor;
 IF v_net<=0 THEN RAISE EXCEPTION 'G17_PARTIAL_ORIGINAL_NET_ZERO' USING ERRCODE='23514'; END IF;
 SELECT * INTO v_tax_snapshot FROM public.invoice_tax_snapshots t WHERE t.shop_id=p_shop AND t.invoice_id=p_invoice FOR SHARE;
 IF FOUND THEN
  IF v_tax_snapshot.subtotal_minor IS DISTINCT FROM v_net OR v_tax_snapshot.total_minor IS DISTINCT FROM v_inv.total_minor
   OR v_tax_snapshot.calculation_mode IS DISTINCT FROM 'EXCLUSIVE'
   OR v_tax_snapshot.rate_bps IS NULL OR v_tax_snapshot.rate_bps NOT BETWEEN 0 AND 10000
   OR v_tax_snapshot.policy_version IS NULL OR v_tax_snapshot.policy_version<0
   OR v_tax_snapshot.tax_minor IS NULL
   OR v_tax_snapshot.subtotal_minor+v_tax_snapshot.tax_minor IS DISTINCT FROM v_tax_snapshot.total_minor
   OR floor((v_net*v_tax_snapshot.rate_bps+5000)/10000) IS DISTINCT FROM v_tax_snapshot.tax_minor
  THEN RAISE EXCEPTION 'G17_PARTIAL_ORIGINAL_TAX_INVALID' USING ERRCODE='23514'; END IF;
  v_tax:=v_tax_snapshot.tax_minor;
  v_tax_raw:=jsonb_build_array(v_tax_snapshot.subtotal_minor::text,v_tax_snapshot.tax_minor::text,
    v_tax_snapshot.total_minor::text,v_tax_snapshot.policy_version::text,v_tax_snapshot.rate_bps,v_tax_snapshot.calculation_mode);
 END IF;
 IF v_net+v_tax IS DISTINCT FROM v_inv.total_minor OR v_inv.total_minor::text IS DISTINCT FROM v_pair.invoice_debit_minor
 THEN RAISE EXCEPTION 'G17_PARTIAL_ORIGINAL_TOTAL_UNVERIFIED' USING ERRCODE='23514'; END IF;
 v_issue_digest:=encode(sha256(convert_to(jsonb_build_array('GL_DB_TRACKED_INVOICE_ISSUE_V1',
   p_shop::text,p_invoice::text,to_char(v_inv.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
   v_inv.total_minor::text,v_inv.discount_minor::text,v_lines,v_tax_raw,
   v_tracked.effective_day::text,v_tracked.source_snapshot)::text,'UTF8')),'hex');
 v_cogs_digest:=encode(sha256(convert_to(jsonb_build_array('GL_DB_TRACKED_COGS_V1',
   p_shop::text,p_invoice::text,v_pair.invoice_receipt_digest,v_tracked.cost_minor::text,
   v_tracked.source_snapshot)::text,'UTF8')),'hex');
 IF v_issue_digest IS DISTINCT FROM v_pair.invoice_source_digest OR v_cogs_digest IS DISTINCT FROM v_pair.cogs_source_digest
 THEN RAISE EXCEPTION 'G17_PARTIAL_ORIGINAL_DIGEST_CONFLICT' USING ERRCODE='40001'; END IF;
 invoice_journal_id:=v_pair.invoice_id; cogs_journal_id:=v_pair.cogs_id;
 invoice_source_digest:=v_issue_digest; cogs_source_digest:=v_cogs_digest;
 original_cost_minor:=v_tracked.cost_minor; original_effective_day:=v_tracked.effective_day;
 RETURN NEXT;
END $locked$;
REVOKE ALL ON FUNCTION public.g17_lock_partial_original_pair(uuid,uuid) FROM PUBLIC,ozzyl_app;

-- Exact per-document physical cost witness under the same invoice lock.
-- Still not a journal, monetary settlement, AR adjustment or inventory parity.
CREATE FUNCTION public.g17_lock_partial_return_physical_source(p_shop uuid,p_invoice uuid,p_document uuid)
 RETURNS TABLE(document_id uuid,original_cogs_journal_id uuid,source_digest text,
   restored_cost_minor bigint,restocked_pieces bigint,effective_day date)
 LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $physical$
DECLARE
 v_pair record; v_doc public.invoice_order_partial_returns%ROWTYPE; v_r record;
 v_documents int; v_lines int; v_movements int; v_seen int:=0;
 v_cost numeric:=0; v_pieces numeric:=0; v_target jsonb:='[]'::jsonb;
 v_prior numeric; v_expected numeric; v_day date; v_all numeric:=0;
BEGIN
 IF p_document IS NULL THEN RAISE EXCEPTION 'G17_PARTIAL_DOCUMENT_REQUIRED' USING ERRCODE='23514'; END IF;
 SELECT * INTO v_pair FROM public.g17_lock_partial_original_pair(p_shop,p_invoice);
 SELECT * INTO v_doc FROM public.invoice_order_partial_returns d WHERE d.shop_id=p_shop AND d.invoice_id=p_invoice
  AND d.id=p_document FOR SHARE;
 IF NOT FOUND OR v_doc.recorded_only IS DISTINCT FROM true OR v_doc.recorded_at IS NULL
  OR v_doc.recorded_at>clock_timestamp()
 THEN RAISE EXCEPTION 'G17_PARTIAL_DOCUMENT_UNVERIFIED' USING ERRCODE='23514'; END IF;
 v_day:=(v_doc.recorded_at AT TIME ZONE 'Asia/Dhaka')::date;
 IF v_day<v_pair.original_effective_day THEN RAISE EXCEPTION 'G17_PARTIAL_DOCUMENT_DATE_INVALID' USING ERRCODE='23514'; END IF;
 SELECT count(*)::int INTO v_documents FROM (SELECT 1 FROM public.invoice_order_partial_returns d
  WHERE d.shop_id=p_shop AND d.invoice_id=p_invoice LIMIT 501) x;
 SELECT count(*)::int INTO v_lines FROM (SELECT 1 FROM public.invoice_order_partial_return_lines q
  WHERE q.shop_id=p_shop AND q.invoice_id=p_invoice LIMIT 501) x;
 SELECT count(*)::int INTO v_movements FROM (SELECT 1 FROM public.stock_movements r
  JOIN public.invoice_lines l ON l.shop_id=r.shop_id AND l.id=r.invoice_line_id
  WHERE r.shop_id=p_shop AND l.invoice_id=p_invoice AND r.kind='RETURN' LIMIT 501) x;
 IF v_documents NOT BETWEEN 1 AND 500 OR v_lines NOT BETWEEN v_documents AND 500 OR v_movements<>v_lines
 THEN RAISE EXCEPTION 'G17_PARTIAL_PHYSICAL_SCOPE_UNVERIFIED' USING ERRCODE='23514'; END IF;
 -- All documents must contain physically restocked ordinary PCS lines. The
 -- narrower first writer must not infer loss/disposal or unhanded credit.
 IF EXISTS(SELECT 1 FROM public.invoice_order_partial_returns d WHERE d.shop_id=p_shop AND d.invoice_id=p_invoice
  AND (d.recorded_only IS DISTINCT FROM true OR d.recorded_at IS NULL OR d.recorded_at>clock_timestamp()
    OR NOT EXISTS(SELECT 1 FROM public.invoice_order_partial_return_lines q WHERE q.shop_id=d.shop_id
      AND q.invoice_id=d.invoice_id AND q.partial_return_id=d.id)))
 OR EXISTS(SELECT 1 FROM public.invoice_order_partial_return_lines q WHERE q.shop_id=p_shop AND q.invoice_id=p_invoice
  AND (q.inspected IS DISTINCT FROM true OR q.restockable IS DISTINCT FROM true
    OR q.unhanded_quantity IS DISTINCT FROM 0 OR q.received_quantity IS NULL OR q.received_quantity<=0
    OR q.restocked_pieces IS DISTINCT FROM q.received_quantity
    OR q.quantity IS DISTINCT FROM q.received_quantity OR q.released_pieces IS DISTINCT FROM 0
    OR (SELECT count(*) FROM public.stock_movements r WHERE r.shop_id=q.shop_id
      AND r.invoice_line_id=q.invoice_line_id AND r.order_partial_return_id=q.partial_return_id
      AND r.kind='RETURN')<>1))
 OR EXISTS(SELECT 1 FROM public.stock_movements r
  JOIN public.invoice_lines l ON l.shop_id=r.shop_id AND l.id=r.invoice_line_id
  WHERE r.shop_id=p_shop AND l.invoice_id=p_invoice AND r.kind='RETURN'
   AND ((SELECT count(*) FROM public.cogs_stock_events e WHERE e.shop_id=r.shop_id AND e.stock_movement_id=r.id)<>1
     OR (SELECT count(*) FROM public.location_stock_events e WHERE e.shop_id=r.shop_id
       AND e.source_kind='RETURN' AND e.source_id=r.id)<>1
     OR NOT EXISTS(SELECT 1 FROM public.invoice_order_partial_return_lines q
       WHERE q.shop_id=r.shop_id AND q.invoice_id=p_invoice
        AND q.partial_return_id=r.order_partial_return_id AND q.invoice_line_id=r.invoice_line_id)))
 THEN RAISE EXCEPTION 'G17_PARTIAL_PHYSICAL_LINES_UNVERIFIED' USING ERRCODE='23514'; END IF;
 -- One original SALE per line was already independently source-hash verified.
 -- Recompute every chronological cumulative allocation in exact numeric math.
 FOR v_r IN
  SELECT q.partial_return_id,q.invoice_line_id,q.restocked_pieces,q.credit_minor,
   d.recorded_at doc_at,d.actor_user_id doc_actor,
   s.id sale_id,s.delta_pieces sale_delta,s.created_at sale_at,
   se.cost_minor sale_cost,se.source_evidence sale_proof,
   r.id return_id,r.product_id,r.actor_user_id,r.location_id,r.delta_pieces,
   r.before_pieces,r.after_pieces,r.created_at return_at,r.reverses_id,r.order_return_id,
   r.pharmacy_original_sale_movement_id,r.pharmacy_original_batch_sale_event_id,
   re.id return_event,re.kind event_kind,re.product_id event_product,re.invoice_line_id event_line,
   re.valuation_version,re.physical_base,re.on_hand_before,re.on_hand_after,
   re.asset_before,re.asset_after,re.unknown_before,re.unknown_after,
   re.cost_minor,re.unknown_reason,re.source_evidence,
   loc.id location_event,loc.actor_user_id loc_actor,loc.location_id loc_location,loc.product_id loc_product,
   loc.delta_physical_base loc_delta,loc.before_physical_base loc_before,loc.after_physical_base loc_after,
   loc.delta_reserved_base loc_reserved_delta,loc.before_reserved_base loc_reserved_before,loc.after_reserved_base loc_reserved_after,
   s.location_id sale_location,l.product_id line_product,
   sum(r.delta_pieces::numeric) OVER(PARTITION BY q.invoice_line_id ORDER BY r.created_at,r.id
       ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) cumulative
  FROM public.invoice_order_partial_return_lines q
  JOIN public.invoice_order_partial_returns d ON d.shop_id=q.shop_id AND d.invoice_id=q.invoice_id AND d.id=q.partial_return_id
  JOIN public.invoice_lines l ON l.shop_id=q.shop_id AND l.invoice_id=q.invoice_id AND l.id=q.invoice_line_id
  JOIN public.stock_movements s ON s.shop_id=q.shop_id AND s.invoice_line_id=q.invoice_line_id AND s.kind='SALE'
  JOIN public.cogs_stock_events se ON se.shop_id=s.shop_id AND se.stock_movement_id=s.id AND se.kind='SALE'
  JOIN public.stock_movements r ON r.shop_id=q.shop_id AND r.invoice_line_id=q.invoice_line_id
     AND r.order_partial_return_id=q.partial_return_id AND r.kind='RETURN'
  LEFT JOIN public.cogs_stock_events re ON re.shop_id=r.shop_id AND re.stock_movement_id=r.id
  LEFT JOIN public.location_stock_events loc ON loc.shop_id=r.shop_id AND loc.source_kind='RETURN' AND loc.source_id=r.id
  WHERE q.shop_id=p_shop AND q.invoice_id=p_invoice
  ORDER BY q.invoice_line_id,r.created_at,r.id
 LOOP
  v_seen:=v_seen+1;
  IF v_seen>v_lines OR v_r.return_id IS NULL OR v_r.return_event IS NULL
   OR v_r.doc_actor IS NULL OR v_r.actor_user_id IS DISTINCT FROM v_r.doc_actor
   OR v_r.product_id IS DISTINCT FROM v_r.line_product OR v_r.location_id IS NULL
   OR v_r.location_id IS DISTINCT FROM v_r.sale_location
   OR v_r.order_return_id IS NOT NULL OR (v_r.reverses_id IS NOT NULL AND v_r.reverses_id<>v_r.sale_id)
   OR v_r.pharmacy_original_sale_movement_id IS NOT NULL OR v_r.pharmacy_original_batch_sale_event_id IS NOT NULL
   OR v_r.return_at IS NULL OR v_r.return_at<v_r.sale_at OR v_r.return_at>clock_timestamp()
   OR (v_r.return_at AT TIME ZONE 'Asia/Dhaka')::date IS DISTINCT FROM (v_r.doc_at AT TIME ZONE 'Asia/Dhaka')::date
   OR v_r.delta_pieces IS DISTINCT FROM v_r.restocked_pieces OR v_r.delta_pieces<=0
   OR v_r.before_pieces IS NULL OR v_r.after_pieces IS NULL OR v_r.before_pieces+v_r.delta_pieces<>v_r.after_pieces
   OR v_r.event_kind IS DISTINCT FROM 'RETURN' OR v_r.event_product IS DISTINCT FROM v_r.product_id
   OR v_r.event_line IS DISTINCT FROM v_r.invoice_line_id OR v_r.valuation_version IS NULL OR v_r.valuation_version<1
   OR v_r.physical_base IS DISTINCT FROM v_r.delta_pieces OR v_r.on_hand_before IS DISTINCT FROM v_r.before_pieces
   OR v_r.on_hand_after IS DISTINCT FROM v_r.after_pieces OR v_r.unknown_before IS DISTINCT FROM 0
   OR v_r.unknown_after IS DISTINCT FROM 0 OR v_r.unknown_reason IS NOT NULL
   OR v_r.source_evidence IS DISTINCT FROM v_r.sale_proof OR v_r.cost_minor IS NULL OR v_r.cost_minor<=0
   OR v_r.asset_before IS NULL OR v_r.asset_after IS NULL OR v_r.asset_after-v_r.asset_before<>v_r.cost_minor
   OR v_r.location_event IS NULL OR v_r.loc_actor IS DISTINCT FROM v_r.actor_user_id
   OR v_r.loc_location IS DISTINCT FROM v_r.location_id OR v_r.loc_product IS DISTINCT FROM v_r.product_id
   OR v_r.loc_delta IS DISTINCT FROM v_r.delta_pieces
   OR v_r.loc_before IS NULL OR v_r.loc_after IS NULL OR v_r.loc_before+v_r.loc_delta<>v_r.loc_after
   OR v_r.loc_reserved_delta IS DISTINCT FROM 0 OR v_r.loc_reserved_before IS NULL
   OR v_r.loc_reserved_after IS DISTINCT FROM v_r.loc_reserved_before
   OR v_r.cumulative IS NULL OR v_r.cumulative> -v_r.sale_delta
   OR v_r.sale_cost IS NULL OR v_r.sale_cost<=0 OR v_r.sale_delta>=0
  THEN RAISE EXCEPTION 'G17_PARTIAL_PHYSICAL_WITNESS_CONFLICT' USING ERRCODE='23514'; END IF;
  v_prior:=v_r.cumulative-v_r.delta_pieces;
  v_expected:=round(v_r.sale_cost::numeric*v_r.cumulative/(-v_r.sale_delta))
             -round(v_r.sale_cost::numeric*v_prior/(-v_r.sale_delta));
  IF v_expected IS DISTINCT FROM v_r.cost_minor
  THEN RAISE EXCEPTION 'G17_PARTIAL_PHYSICAL_ROUNDING_CONFLICT' USING ERRCODE='23514'; END IF;
  v_all:=v_all+v_expected;
  IF v_r.partial_return_id=p_document THEN
   v_cost:=v_cost+v_expected; v_pieces:=v_pieces+v_r.delta_pieces;
   v_target:=v_target||jsonb_build_array(jsonb_build_array(v_r.invoice_line_id::text,v_r.sale_id::text,
    v_r.return_id::text,v_r.return_event::text,v_r.location_event::text,v_r.product_id::text,
    v_r.actor_user_id::text,v_r.location_id::text,
    to_char(v_r.return_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    v_r.delta_pieces::text,v_r.cumulative::text,v_r.cost_minor::text,v_r.valuation_version::text,
    v_r.before_pieces::text,v_r.after_pieces::text,v_r.asset_before::text,v_r.asset_after::text,
    v_r.loc_before::text,v_r.loc_after::text,v_r.loc_reserved_before::text,v_r.source_evidence));
  END IF;
 END LOOP;
 IF v_seen<>v_lines OR v_all>v_pair.original_cost_minor OR v_cost<=0 OR v_pieces<=0
   OR v_cost>9007199254740991 OR v_pieces>9007199254740991
 THEN RAISE EXCEPTION 'G17_PARTIAL_PHYSICAL_CEILING_OR_COVERAGE_CONFLICT' USING ERRCODE='23514'; END IF;
 document_id:=p_document; original_cogs_journal_id:=v_pair.cogs_journal_id;
 restored_cost_minor:=v_cost::bigint; restocked_pieces:=v_pieces::bigint; effective_day:=v_day;
 source_digest:=encode(sha256(convert_to(jsonb_build_array('GL_DB_TRACKED_PARTIAL_PHYSICAL_V1',
   p_shop::text,p_invoice::text,p_document::text,v_pair.invoice_journal_id::text,v_pair.cogs_journal_id::text,
   v_pair.invoice_source_digest,v_pair.cogs_source_digest,
   to_char(v_doc.recorded_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
   v_doc.actor_user_id::text,v_cost::bigint::text,v_pieces::bigint::text,v_target)::text,'UTF8')),'hex');
 RETURN NEXT;
END $physical$;
REVOKE ALL ON FUNCTION public.g17_lock_partial_return_physical_source(uuid,uuid,uuid) FROM PUBLIC,ozzyl_app;
