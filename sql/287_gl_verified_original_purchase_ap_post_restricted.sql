-- GL287 / GL05AY: RESTRICTED original GRN -> Inventory Asset / Supplier AP journal.
-- A source-locked ENGINE for isolated engineering acceptance, NOT runtime activation.
-- No app EXECUTE, no API or background writer. Migration inserts zero merchant
-- journals and does not touch receipts, AP, payments, stock or bank funds.
-- Phase 1: verified, fully costed, ordinary PCS GRN, no existing supplier
-- settlements or returns; all nonordinary/unknown/corrected sources fail closed.
CREATE FUNCTION public.g17_post_verified_purchase_ap_engine(p_shop uuid,p_receipt uuid)
RETURNS TABLE(journal_id uuid,receipt_digest text,exact_replay boolean)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,public AS $purchase_ap$
DECLARE
 v_actor uuid;v_receipt public.purchase_receipts%ROWTYPE;
 v_payable public.purchase_payables%ROWTYPE;
 v_order public.purchase_orders%ROWTYPE;
 v_map public.gl_payment_mapping_revisions%ROWTYPE;
 v_fiscal public.gl_fiscal_policies%ROWTYPE;
 v_account public.gl_chart_accounts%ROWTYPE;
 v_prior public.gl_journal_entries%ROWTYPE;
 v_posted public.gl_journal_entries%ROWTYPE;
 v_line record;v_event record;
 v_line_count integer:=0;v_total numeric:=0;
 v_source jsonb:='[]'::jsonb;v_journal_lines jsonb:='[]'::jsonb;
 v_digest text;v_key text;v_kind text;v_line_id text;v_side text;
 v_slot jsonb;v_amount numeric;v_effective date;
BEGIN
 IF p_shop IS NULL OR p_receipt IS NULL OR
    NOT public.g17_chart_owner_authorized(p_shop) THEN
  RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501';
 END IF;
 SELECT s.user_id INTO v_actor FROM public.sessions s
 WHERE s.token_hash=encode(sha256(convert_to(
   NULLIF(current_setting('app.g17_bearer_token',true),''),'UTF8')),'hex')
   AND s.expires_at>clock_timestamp()
 ORDER BY s.expires_at DESC LIMIT 1;
 IF v_actor IS NULL THEN
  RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501';
 END IF;
 PERFORM pg_advisory_xact_lock(hashtext('g17_grn_ap_source'),
  hashtext(p_shop::text||':'||p_receipt::text));

 SELECT * INTO v_receipt FROM public.purchase_receipts r
 WHERE r.shop_id=p_shop AND r.id=p_receipt FOR SHARE;
 IF NOT FOUND OR v_receipt.total_minor<=0 OR
   v_receipt.created_at IS NULL OR v_receipt.created_at>clock_timestamp()
 THEN RAISE EXCEPTION 'G17_GRN_SOURCE_INELIGIBLE' USING ERRCODE='23514'; END IF;
 v_effective:=(v_receipt.created_at AT TIME ZONE 'Asia/Dhaka')::date;
 SELECT * INTO v_order FROM public.purchase_orders o
 WHERE o.shop_id=p_shop AND o.id=v_receipt.order_id FOR SHARE;
 IF NOT FOUND OR v_order.supplier_id IS NULL THEN
  RAISE EXCEPTION 'G17_GRN_SUPPLIER_MISSING' USING ERRCODE='23514';
 END IF;
 SELECT * INTO v_payable FROM public.purchase_payables p
 WHERE p.shop_id=p_shop AND p.receipt_id=p_receipt FOR SHARE;
 IF NOT FOUND OR v_payable.order_id<>v_receipt.order_id OR
   v_payable.supplier_id<>v_order.supplier_id OR
   v_payable.original_amount_minor<>v_receipt.total_minor OR
   v_payable.created_at<v_receipt.created_at OR
   v_payable.created_at>clock_timestamp()
 THEN RAISE EXCEPTION 'G17_GRN_AP_SOURCE_MISMATCH' USING ERRCODE='23514'; END IF;
 -- Supplier settlement, partial return, credit/refund and later adjustments
 -- require separate immutable compensating journals. Never call these "Paid".
 IF EXISTS(SELECT 1 FROM public.purchase_supplier_payments p
   WHERE p.shop_id=p_shop AND p.payable_id=v_payable.id)
 OR EXISTS(SELECT 1 FROM public.purchase_supplier_returns r
   WHERE r.shop_id=p_shop AND r.payable_id=v_payable.id)
 OR EXISTS(SELECT 1 FROM public.purchase_supplier_refund_receivables r
   WHERE r.shop_id=p_shop AND r.payable_id=v_payable.id)
 THEN RAISE EXCEPTION 'G17_GRN_AP_ADJUSTMENT_UNSUPPORTED' USING ERRCODE='23514';
 END IF;

 -- Count ALL receipt lines, including lines that could not join a stock
 -- movement. Do not certify a subset of a multi-line receipt.
 FOR v_line IN
  SELECT l.*,o.purchase_order_id AS original_order_id,
   o.product_id AS original_product_id,
   o.base_units_per_pack AS purchase_pack_factor,
   o.unit_cost_minor AS purchase_unit_minor,
   p.track_stock,p.unit_code
  FROM public.purchase_receipt_lines l
  LEFT JOIN public.purchase_order_lines o
   ON o.shop_id=l.shop_id AND o.id=l.purchase_order_line_id
  LEFT JOIN public.catalog_products p
   ON p.shop_id=l.shop_id AND p.id=l.product_id
  WHERE l.shop_id=p_shop AND l.receipt_id=p_receipt
  ORDER BY l.id LIMIT 101
 LOOP
  v_line_count:=v_line_count+1;
  IF v_line_count>100 OR v_line.order_id<>v_receipt.order_id OR
    v_line.original_order_id IS DISTINCT FROM v_receipt.order_id OR
    v_line.original_product_id IS DISTINCT FROM v_line.product_id OR
    v_line.purchase_pack_factor IS DISTINCT FROM 1 OR
    v_line.unit_code IS DISTINCT FROM 'PCS' OR
    v_line.track_stock IS DISTINCT FROM true OR
    v_line.received_pack_quantity<>trunc(v_line.received_pack_quantity) OR
    v_line.received_pack_quantity<>v_line.received_base_units OR
    v_line.received_cost_minor<>round(
     v_line.received_pack_quantity*v_line.purchase_unit_minor) OR
    v_line.stock_after<>v_line.stock_before+v_line.received_base_units
  THEN RAISE EXCEPTION 'G17_GRN_AP_LINE_UNSUPPORTED' USING ERRCODE='23514'; END IF;
  SELECT m.id,m.kind,m.product_id,m.purchase_receipt_line_id,
   m.delta_pieces,m.before_pieces,m.after_pieces,m.created_at,
   e.id AS event_id,e.kind AS event_kind,e.product_id AS event_product,
   e.source_purchase_receipt_line_id,e.stock_movement_id,
   e.physical_base,e.on_hand_before,e.on_hand_after,e.valuation_version,
   e.asset_before,e.asset_after,e.unknown_before,e.unknown_after,
   e.cost_minor,e.unknown_reason,e.source_evidence,e.recorded_at
   INTO v_event
  FROM public.stock_movements m
  LEFT JOIN public.cogs_stock_events e
    ON e.shop_id=m.shop_id AND e.stock_movement_id=m.id
  WHERE m.shop_id=p_shop AND m.purchase_receipt_line_id=v_line.id
  ORDER BY m.id LIMIT 1;
  IF NOT FOUND OR v_event.kind IS DISTINCT FROM 'PURCHASE' OR
    v_event.product_id IS DISTINCT FROM v_line.product_id OR
    v_event.purchase_receipt_line_id IS DISTINCT FROM v_line.id OR
    v_event.delta_pieces IS DISTINCT FROM v_line.received_base_units OR
    v_event.before_pieces IS DISTINCT FROM v_line.stock_before OR
    v_event.after_pieces IS DISTINCT FROM v_line.stock_after OR
    v_event.created_at<v_receipt.created_at OR
    v_event.created_at>clock_timestamp() OR
    v_event.event_id IS NULL OR
    v_event.event_kind IS DISTINCT FROM 'PURCHASE' OR
    v_event.event_product IS DISTINCT FROM v_line.product_id OR
    v_event.source_purchase_receipt_line_id IS DISTINCT FROM v_line.id OR
    v_event.stock_movement_id IS DISTINCT FROM v_event.id OR
    v_event.physical_base IS DISTINCT FROM v_line.received_base_units OR
    v_event.on_hand_before IS DISTINCT FROM v_event.before_pieces OR
    v_event.on_hand_after IS DISTINCT FROM v_event.after_pieces OR
    v_event.valuation_version<2 OR
    v_event.asset_after-v_event.asset_before<>v_line.received_cost_minor OR
    v_event.unknown_before IS DISTINCT FROM 0 OR
    v_event.unknown_after IS DISTINCT FROM 0 OR
    v_event.cost_minor IS NOT NULL OR
    v_event.unknown_reason IS DISTINCT FROM 'NON_SALE_PURCHASE_ASSET' OR
    v_event.recorded_at<v_event.created_at OR
    v_event.recorded_at>clock_timestamp() OR
    v_event.source_evidence IS DISTINCT FROM jsonb_build_array(
      jsonb_build_object('kind','VERIFIED_RECEIPT',
      'referenceId',v_line.id::text,'sourceVersion',v_event.id::text))
  THEN RAISE EXCEPTION 'G17_GRN_AP_PHYSICAL_COST_UNVERIFIED' USING ERRCODE='23514';
  END IF;
  v_total:=v_total+v_line.received_cost_minor;
  IF v_total>9223372036854775807 THEN
   RAISE EXCEPTION 'G17_GRN_AP_TOTAL_OVERFLOW' USING ERRCODE='23514';
  END IF;
  v_source:=v_source||jsonb_build_array(jsonb_build_array(
    v_line.id::text,v_line.product_id::text,
    v_line.received_base_units::text,v_line.received_cost_minor::text,
    v_line.stock_before::text,v_line.stock_after::text,
    v_event.id::text,v_event.event_id::text,
    v_event.valuation_version::text,
    v_event.asset_before::text,v_event.asset_after::text,
    v_event.source_evidence));
 END LOOP;
 IF v_line_count NOT BETWEEN 1 AND 100 OR v_total<>v_receipt.total_minor
 THEN RAISE EXCEPTION 'G17_GRN_AP_TOTAL_UNRECONCILED' USING ERRCODE='23514';
 END IF;
 -- Recalculate source payload before the idempotent replay check; a modified
 -- historical receipt, payable or cost source must conflict, never replay.
 v_digest:=encode(sha256(convert_to(jsonb_build_array(
  'GL_DB_GRN_AP_V1',p_shop::text,v_receipt.id::text,
  v_receipt.order_id::text,v_order.supplier_id::text,
  v_payable.id::text,v_receipt.total_minor::text,
  to_char(v_receipt.created_at AT TIME ZONE 'UTC',
   'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
  to_char(v_payable.created_at AT TIME ZONE 'UTC',
   'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),v_source
 )::text,'UTF8')),'hex');
 SELECT * INTO v_prior FROM public.gl_journal_entries
 WHERE shop_id=p_shop AND source_kind='PURCHASE_GRN_AP_VERIFIED'
 AND source_id=p_receipt::text;
 IF FOUND THEN
  IF v_prior.source_digest<>v_digest OR
    v_prior.effective_day<>v_effective OR
    NOT EXISTS(SELECT 1 FROM public.gl_journal_source_audit a
     WHERE a.shop_id=p_shop AND a.journal_id=v_prior.id
     AND a.source_kind='PURCHASE_GRN_AP_VERIFIED'
     AND a.source_id=p_receipt::text AND a.source_digest=v_digest)
  THEN RAISE EXCEPTION 'G17_GRN_AP_JOURNAL_SOURCE_CONFLICT' USING ERRCODE='40001';
  END IF;
  journal_id:=v_prior.id;receipt_digest:=v_prior.receipt_digest;
  exact_replay:=true;RETURN NEXT;RETURN;
 END IF;

 SELECT * INTO v_map FROM public.gl_payment_mapping_revisions m
 WHERE m.shop_id=p_shop ORDER BY m.revision DESC LIMIT 1 FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G17_GRN_AP_MAPPING_MISSING' USING ERRCODE='40001'; END IF;
 SELECT * INTO v_fiscal FROM public.gl_fiscal_policies f
 WHERE f.shop_id=p_shop FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G17_GRN_AP_FISCAL_MISSING' USING ERRCODE='40001'; END IF;
 -- Two independent account identities, active revision-matched Chart snapshot.
 FOR v_key,v_kind,v_line_id,v_side IN
  SELECT 'INVENTORY_ASSET','ASSET','inventory-grn-debit','DEBIT'
  UNION ALL SELECT 'SUPPLIER_AP_PAYABLE','LIABILITY','supplier-ap-credit','CREDIT'
 LOOP
  v_slot:=v_map.slots->v_key;
  IF v_slot IS NULL OR jsonb_typeof(v_slot)<>'object' OR
     NOT COALESCE(v_slot->>'accountId' ~
       '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',false)
     OR NOT COALESCE(v_slot->>'accountRevision' ~ '^[1-9][0-9]{0,15}$',false)
  THEN RAISE EXCEPTION 'G17_GRN_AP_REQUIRED_MAPPING_MISSING' USING ERRCODE='40001';
  END IF;
  SELECT * INTO v_account FROM public.gl_chart_accounts a
  WHERE a.shop_id=p_shop AND a.id=(v_slot->>'accountId')::uuid FOR SHARE;
  IF NOT FOUND OR NOT v_account.active OR
    v_account.kind<>v_kind OR v_account.revision::text<>v_slot->>'accountRevision'
  THEN RAISE EXCEPTION 'G17_GRN_AP_ACCOUNT_STALE' USING ERRCODE='40001';
  END IF;
  v_journal_lines:=v_journal_lines||jsonb_build_array(jsonb_build_object(
   'lineId',v_line_id,'accountId',v_account.id::text,
   'accountRevision',v_account.revision::text,
   'side',v_side,'amountMinor',v_total::bigint::text));
 END LOOP;
 -- GL260 closed-period guard and GL257 immutable journal validator are reused.
 -- No app route/EXECUTE permission is introduced by this migration.
 INSERT INTO public.gl_journal_entries(shop_id,id,effective_day,source_kind,
  source_id,source_digest,fiscal_revision,mapping_revision,reverses_id,
  lines,debit_minor,credit_minor,receipt_digest)
 VALUES(p_shop,gen_random_uuid(),v_effective,
  'PURCHASE_GRN_AP_VERIFIED',p_receipt::text,v_digest,
  v_fiscal.revision,v_map.revision,NULL,v_journal_lines,1,1,repeat('0',64))
 RETURNING * INTO v_posted;
 INSERT INTO public.gl_journal_source_audit(shop_id,journal_id,source_kind,
  source_id,source_digest,actor_id)
 VALUES(p_shop,v_posted.id,'PURCHASE_GRN_AP_VERIFIED',
  p_receipt::text,v_digest,v_actor);
 journal_id:=v_posted.id;receipt_digest:=v_posted.receipt_digest;
 exact_replay:=false;RETURN NEXT;
END $purchase_ap$;
REVOKE ALL ON FUNCTION public.g17_post_verified_purchase_ap_engine(uuid,uuid)
 FROM PUBLIC,ozzyl_app;
-- Intentionally NO GRANT TO ozzyl_app or any application/control role.
