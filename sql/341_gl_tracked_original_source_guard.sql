-- GL05AH: forward-only restricted tracked original physical source guard.
-- Owner DB role only; never callable by normal app or public. No merchant write.
-- Neither tables nor merchant rows are changed by applying this definition.
CREATE FUNCTION public.g17_tracked_original_source_snapshot(p_shop uuid,p_invoice uuid)
 RETURNS TABLE(source_snapshot jsonb,cost_minor bigint,effective_day date)
 LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $guard$
DECLARE
 v_invoice public.invoices%ROWTYPE;v_actor uuid;
 v_line record;v_h record;v_move record;v_loc record;v_e record;
 v_proof jsonb;v_valid boolean;v_count int:=0;v_hcount int;v_mcount int;v_lcount int;
 v_day date;v_cost numeric:=0;v_source jsonb:='[]'::jsonb;
BEGIN
 IF p_shop IS NULL OR p_invoice IS NULL OR NOT public.g17_chart_owner_authorized(p_shop)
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
 IF EXISTS(SELECT 1 FROM public.refund_records r WHERE r.shop_id=p_shop AND r.invoice_id=p_invoice)
   OR EXISTS(SELECT 1 FROM public.invoice_order_returns r WHERE r.shop_id=p_shop AND r.invoice_id=p_invoice)
   OR EXISTS(SELECT 1 FROM public.invoice_order_partial_returns r WHERE r.shop_id=p_shop AND r.invoice_id=p_invoice)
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
  WHERE m.shop_id=p_shop AND m.invoice_line_id=v_line.id;
  IF v_mcount<>1 THEN RAISE EXCEPTION 'G17_TRACKED_ORIGINAL_STOCK_MOVEMENT_SCOPE' USING ERRCODE='23514'; END IF;
  SELECT m.*,e.id AS cost_event_id,e.kind AS cost_kind,e.product_id AS cost_product,
    e.invoice_line_id AS cost_line,e.stock_movement_id AS cost_stock_id,
    e.physical_base,e.on_hand_before,e.on_hand_after,e.valuation_version,
    e.asset_before,e.asset_after,e.unknown_before,e.unknown_after,
    e.cost_minor,e.unknown_reason,e.source_evidence
  INTO v_move FROM public.stock_movements m
  LEFT JOIN public.cogs_stock_events e ON e.shop_id=m.shop_id AND e.stock_movement_id=m.id
  WHERE m.shop_id=p_shop AND m.invoice_line_id=v_line.id;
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
REVOKE ALL ON FUNCTION public.g17_tracked_original_source_snapshot(uuid,uuid)
 FROM PUBLIC,ozzyl_app;
