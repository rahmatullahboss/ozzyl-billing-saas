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
