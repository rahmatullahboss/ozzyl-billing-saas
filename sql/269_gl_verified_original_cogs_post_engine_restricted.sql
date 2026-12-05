-- GL269: source-locked original physical COGS accounting. STRICTLY migration-owner-only.
-- The ordinary app role receives NO EXECUTE and the migration writes no merchant journals.
-- Phase one covers non-tracked, ordinary PCS immediate sales only. Refunds, returns,
-- corrections, MUS/bundles, delayed fulfillment and unproven cost all fail closed.
CREATE FUNCTION g17_post_verified_cogs_engine(p_shop uuid,p_invoice uuid)
RETURNS TABLE(journal_id uuid,receipt_digest text,exact_replay boolean)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $cogs$
DECLARE
 v_actor uuid; v_invoice public.invoices%ROWTYPE;
 v_issue public.gl_journal_entries%ROWTYPE;v_issue_receipt record;
 v_map public.gl_payment_mapping_revisions%ROWTYPE;
 v_fiscal public.gl_fiscal_policies%ROWTYPE;v_account public.gl_chart_accounts%ROWTYPE;
 v_existing public.gl_journal_entries%ROWTYPE;v_created public.gl_journal_entries%ROWTYPE;
 v_line record;v_event record;v_proof jsonb;v_slot jsonb;
 v_count int:=0;v_event_count int:=0;v_ref_count int;v_cost numeric:=0;
 v_sold numeric;v_line_count int;v_sum numeric;
 v_source jsonb:='[]'::jsonb;v_lines jsonb:='[]'::jsonb;
 v_digest text;v_key text;v_kind text;v_side text;v_line_id text;
 v_day date;v_valid boolean;
BEGIN
 IF p_shop IS NULL OR p_invoice IS NULL OR NOT public.g17_chart_owner_authorized(p_shop)
 THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 SELECT user_id INTO v_actor FROM public.sessions
 WHERE token_hash=encode(sha256(convert_to(NULLIF(current_setting('app.g17_bearer_token',true),''),'UTF8')),'hex')
 AND expires_at>clock_timestamp() LIMIT 1;
 IF v_actor IS NULL THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('g17_cogs_source'),hashtext(p_shop::text||':'||p_invoice::text));
 SELECT * INTO v_invoice FROM public.invoices
 WHERE shop_id=p_shop AND id=p_invoice FOR SHARE;
 IF NOT FOUND OR v_invoice.status<>'POSTED' OR v_invoice.tracked_order IS DISTINCT FROM false
  OR v_invoice.voided_at IS NOT NULL OR v_invoice.created_at IS NULL
  OR v_invoice.created_at>clock_timestamp() OR v_invoice.total_minor<=0
 THEN RAISE EXCEPTION 'G17_COGS_INVOICE_INELIGIBLE' USING ERRCODE='23514'; END IF;
 v_day:=(v_invoice.created_at AT TIME ZONE 'Asia/Dhaka')::date;
 IF EXISTS(SELECT 1 FROM public.refund_records r
    WHERE r.shop_id=p_shop AND r.invoice_id=p_invoice)
 OR EXISTS(SELECT 1 FROM public.invoice_order_returns r
    WHERE r.shop_id=p_shop AND r.invoice_id=p_invoice)
 OR EXISTS(SELECT 1 FROM public.invoice_order_partial_returns r
    WHERE r.shop_id=p_shop AND r.invoice_id=p_invoice)
 OR EXISTS(SELECT 1 FROM public.invoice_payments p
    WHERE p.shop_id=p_shop AND p.invoice_id=p_invoice AND
    (p.amount_minor<=0 OR p.g16_correction_source_payment_id IS NOT NULL OR
     p.g16_correction_paired_payment_id IS NOT NULL))
 THEN RAISE EXCEPTION 'G17_COGS_CORRECTION_OR_RETURN_UNSUPPORTED' USING ERRCODE='23514'; END IF;
 -- A genuine previously inserted and audited invoice journal is mandatory.
 -- Reuse the original GL262's canonical invoice/line/tax/payment digest validation.
 SELECT * INTO v_issue FROM public.gl_journal_entries
 WHERE shop_id=p_shop AND source_kind='INVOICE_ISSUED' AND source_id=p_invoice::text;
 IF NOT FOUND OR v_issue.reverses_id IS NOT NULL OR v_issue.effective_day<>v_day OR
   NOT EXISTS(SELECT 1 FROM public.gl_journal_source_audit a
     WHERE a.shop_id=p_shop AND a.journal_id=v_issue.id AND
      a.source_kind='INVOICE_ISSUED' AND a.source_id=p_invoice::text AND
      a.source_digest=v_issue.source_digest)
 THEN RAISE EXCEPTION 'G17_COGS_ORIGINAL_INVOICE_JOURNAL_REQUIRED' USING ERRCODE='40001'; END IF;
 SELECT * INTO v_issue_receipt FROM public.g17_post_immediate_invoice_engine(p_shop,p_invoice);
 IF v_issue_receipt.journal_id IS DISTINCT FROM v_issue.id OR
   v_issue_receipt.receipt_digest IS DISTINCT FROM v_issue.receipt_digest OR
   v_issue_receipt.exact_replay IS DISTINCT FROM true
 THEN RAISE EXCEPTION 'G17_COGS_ORIGINAL_INVOICE_CHANGED' USING ERRCODE='40001'; END IF;

 -- All invoice lines, not just cost-covered lines. Exactly each original PCS
 -- quantity must leave physical stock. Any other attached movement is unsupported.
 SELECT count(*)::int,COALESCE(sum(total_minor::numeric),0)
 INTO v_line_count,v_sum FROM
  (SELECT total_minor FROM public.invoice_lines WHERE shop_id=p_shop
   AND invoice_id=p_invoice LIMIT 1001) original_lines;
 IF v_line_count NOT BETWEEN 1 AND 100 OR v_sum>9223372036854775807
 THEN RAISE EXCEPTION 'G17_COGS_LINE_SCOPE_UNSUPPORTED' USING ERRCODE='23514'; END IF;
 FOR v_line IN
  SELECT l.*,p.track_stock FROM public.invoice_lines l
   LEFT JOIN public.catalog_products p ON p.shop_id=l.shop_id AND p.id=l.product_id
  WHERE l.shop_id=p_shop AND l.invoice_id=p_invoice ORDER BY l.id
 LOOP
  v_count:=v_count+1;v_sold:=0;
  IF v_line.product_id IS NULL OR v_line.track_stock IS DISTINCT FROM true
   OR v_line.unit_code IS DISTINCT FROM 'PCS' OR
   v_line.quantity IS NULL OR v_line.quantity<=0 OR
   v_line.quantity<>trunc(v_line.quantity) OR v_line.quantity>1000000000 OR
   (v_line.requires_delivery IS TRUE AND
     (v_line.delivered_quantity IS NULL OR v_line.delivered_quantity<v_line.quantity)) OR
   (to_jsonb(v_line)->>'selling_unit_id') IS NOT NULL OR
   (to_jsonb(v_line)->>'selling_factor') IS NOT NULL OR
   (to_jsonb(v_line)->>'base_stock_units') IS NOT NULL OR
   (to_jsonb(v_line)->>'bundle_base_factor') IS NOT NULL OR
   (to_jsonb(v_line)->>'scale_base_units') IS NOT NULL
  THEN RAISE EXCEPTION 'G17_COGS_LINE_PHYSICAL_NOT_VERIFIED' USING ERRCODE='23514'; END IF;
  FOR v_event IN
   SELECT m.id,m.kind,m.product_id,m.invoice_line_id,m.delta_pieces,
    m.before_pieces,m.after_pieces,m.created_at,
    e.id event_id,e.kind event_kind,e.product_id event_product,e.invoice_line_id event_line,
    e.stock_movement_id,e.physical_base,e.on_hand_before,e.on_hand_after,
    e.valuation_version,e.asset_before,e.asset_after,e.unknown_before,e.unknown_after,
    e.cost_minor,e.unknown_reason,e.source_evidence
   FROM public.stock_movements m
   LEFT JOIN public.cogs_stock_events e ON e.shop_id=m.shop_id AND e.stock_movement_id=m.id
   WHERE m.shop_id=p_shop AND m.invoice_line_id=v_line.id ORDER BY m.id LIMIT 501
  LOOP
   v_event_count:=v_event_count+1;
   IF v_event_count>500 OR v_event.kind IS DISTINCT FROM 'SALE' OR v_event.event_kind IS DISTINCT FROM 'SALE'
    OR v_event.product_id IS DISTINCT FROM v_line.product_id OR
    v_event.event_product IS DISTINCT FROM v_line.product_id OR
    v_event.event_line IS DISTINCT FROM v_line.id OR v_event.event_id IS NULL OR
    v_event.created_at IS NULL OR
    (v_event.created_at AT TIME ZONE 'Asia/Dhaka')::date<>v_day OR
    v_event.created_at<v_invoice.created_at OR v_event.created_at>clock_timestamp() OR
    v_event.delta_pieces IS NULL OR v_event.delta_pieces>=0 OR
    v_event.physical_base IS DISTINCT FROM v_event.delta_pieces OR
    v_event.on_hand_before IS DISTINCT FROM v_event.before_pieces OR
    v_event.on_hand_after IS DISTINCT FROM v_event.after_pieces OR
    v_event.before_pieces IS NULL OR v_event.after_pieces IS NULL OR
    v_event.before_pieces+v_event.delta_pieces<>v_event.after_pieces OR
    v_event.valuation_version IS NULL OR v_event.valuation_version<1 OR
    v_event.cost_minor IS NULL OR v_event.cost_minor<0 OR
    v_event.unknown_reason IS NOT NULL OR
    v_event.unknown_before IS DISTINCT FROM 0 OR
    v_event.unknown_after IS DISTINCT FROM 0 OR
    v_event.asset_before IS NULL OR v_event.asset_after IS NULL OR
    v_event.asset_before-v_event.asset_after<>v_event.cost_minor OR
    v_event.source_evidence IS NULL OR
    jsonb_typeof(v_event.source_evidence)<>'array'
   THEN RAISE EXCEPTION 'G17_COGS_STOCK_EVENT_UNVERIFIED' USING ERRCODE='23514'; END IF;
   v_ref_count:=jsonb_array_length(v_event.source_evidence);
   IF v_ref_count NOT BETWEEN 1 AND 500
   THEN RAISE EXCEPTION 'G17_COGS_ORIGINAL_PROOF_MISSING' USING ERRCODE='23514'; END IF;
   -- Recheck original approval or authentic purchase/GRN/movement/source version.
   FOR v_proof IN SELECT value FROM jsonb_array_elements(v_event.source_evidence)
   LOOP
    v_valid:=false;
    IF jsonb_typeof(v_proof)='object' AND
     jsonb_typeof(v_proof->'referenceId')='string' AND
     jsonb_typeof(v_proof->'sourceVersion')='string' THEN
     IF v_proof->>'kind'='APPROVED_OPENING' THEN
      SELECT EXISTS(SELECT 1 FROM public.cogs_opening_evidence o
       WHERE o.shop_id=p_shop AND o.product_id=v_line.product_id AND
        o.id::text=v_proof->>'referenceId' AND
        o.recorded_at::text=v_proof->>'sourceVersion') INTO v_valid;
     ELSIF v_proof->>'kind'='VERIFIED_RECEIPT' THEN
      SELECT EXISTS(SELECT 1 FROM public.cogs_stock_events pe
       JOIN public.purchase_receipt_lines pr ON pr.shop_id=pe.shop_id AND
         pr.id=pe.source_purchase_receipt_line_id AND pr.product_id=pe.product_id
       JOIN public.purchase_order_lines pol ON pol.shop_id=pr.shop_id AND
         pol.id=pr.purchase_order_line_id AND pol.purchase_order_id=pr.order_id
         AND pol.product_id=pr.product_id
       JOIN public.stock_movements pm ON pm.shop_id=pe.shop_id AND
         pm.id=pe.stock_movement_id AND pm.kind='PURCHASE' AND
         pm.product_id=pr.product_id AND pm.purchase_receipt_line_id=pr.id
       WHERE pe.shop_id=p_shop AND pe.product_id=v_line.product_id AND pe.kind='PURCHASE'
        AND pr.id::text=v_proof->>'referenceId' AND
        pe.valuation_version::text=v_proof->>'sourceVersion' AND
        pe.valuation_version>=2 AND pe.cost_minor IS NULL
        AND pe.unknown_reason='NON_SALE_PURCHASE_ASSET' AND
        pe.physical_base=pm.delta_pieces AND pe.on_hand_before=pm.before_pieces
        AND pe.on_hand_after=pm.after_pieces AND
        pm.delta_pieces=pr.received_base_units AND
        pm.before_pieces=pr.stock_before AND pm.after_pieces=pr.stock_after AND
        pr.received_pack_quantity*pol.base_units_per_pack=pr.received_base_units AND
        pr.received_cost_minor=round(pr.received_pack_quantity*pol.unit_cost_minor) AND
        pe.asset_after-pe.asset_before=pr.received_cost_minor)
       INTO v_valid;
     END IF;
    END IF;
    IF NOT v_valid
    THEN RAISE EXCEPTION 'G17_COGS_ORIGINAL_PROVENANCE_CONFLICT' USING ERRCODE='23514'; END IF;
   END LOOP;
   v_sold:=v_sold-v_event.delta_pieces;
   v_cost:=v_cost+v_event.cost_minor;
   IF v_cost>9223372036854775807
   THEN RAISE EXCEPTION 'G17_COGS_AMOUNT_OVERFLOW' USING ERRCODE='23514'; END IF;
   v_source:=v_source||jsonb_build_array(jsonb_build_array(
     v_line.id::text,v_line.product_id::text,v_line.quantity::text,
     v_event.id::text,v_event.delta_pieces::text,v_event.before_pieces::text,
     v_event.after_pieces::text,v_event.event_id::text,
     v_event.valuation_version::text,v_event.cost_minor::text,v_event.source_evidence));
  END LOOP;
  IF v_sold<>v_line.quantity
  THEN RAISE EXCEPTION 'G17_COGS_SOLD_QUANTITY_NOT_RECONCILED' USING ERRCODE='23514'; END IF;
 END LOOP;
 IF v_event_count<1 OR v_cost<=0 OR v_cost>9223372036854775807 OR
  jsonb_array_length(v_source)<>v_event_count
 THEN RAISE EXCEPTION 'G17_COGS_TOTAL_INELIGIBLE' USING ERRCODE='23514'; END IF;
 v_digest:=encode(sha256(convert_to(jsonb_build_array('GL_DB_ORIGINAL_COGS_V1',
   p_shop::text,p_invoice::text,v_issue.receipt_digest,v_cost::bigint::text,
   v_source)::text,'UTF8')),'hex');
 SELECT * INTO v_existing FROM public.gl_journal_entries
  WHERE shop_id=p_shop AND source_kind='SALE_COGS_VERIFIED' AND source_id=p_invoice::text;
 IF FOUND THEN
  IF v_existing.source_digest<>v_digest OR v_existing.debit_minor<>v_cost OR
   NOT EXISTS(SELECT 1 FROM public.gl_journal_source_audit a WHERE
    a.shop_id=p_shop AND a.journal_id=v_existing.id AND
    a.source_kind='SALE_COGS_VERIFIED' AND a.source_id=p_invoice::text AND
    a.source_digest=v_digest)
  THEN RAISE EXCEPTION 'G17_COGS_SOURCE_DIGEST_CONFLICT' USING ERRCODE='40001'; END IF;
  journal_id:=v_existing.id;receipt_digest:=v_existing.receipt_digest;exact_replay:=true;
  RETURN NEXT;RETURN;
 END IF;
 SELECT * INTO v_map FROM public.gl_payment_mapping_revisions
  WHERE shop_id=p_shop ORDER BY revision DESC LIMIT 1 FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G17_COGS_MAPPING_REQUIRED' USING ERRCODE='40001'; END IF;
 SELECT * INTO v_fiscal FROM public.gl_fiscal_policies
  WHERE shop_id=p_shop FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G17_COGS_FISCAL_REQUIRED' USING ERRCODE='40001'; END IF;
 FOR v_key,v_kind,v_line_id,v_side IN
  SELECT 'COGS_EXPENSE','EXPENSE','original-cogs-expense','DEBIT'
  UNION ALL SELECT 'INVENTORY_ASSET','ASSET','inventory-cost-outflow','CREDIT'
 LOOP
  v_slot:=v_map.slots->v_key;
  IF v_slot IS NULL OR jsonb_typeof(v_slot)<>'object' OR
   jsonb_typeof(v_slot->'accountId')<>'string' OR
   jsonb_typeof(v_slot->'accountRevision')<>'string' OR
   NOT COALESCE(v_slot->>'accountId' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',false) OR
   NOT COALESCE(v_slot->>'accountRevision' ~ '^[1-9][0-9]{0,15}$',false)
  THEN RAISE EXCEPTION 'G17_COGS_MAPPING_SLOT_MISSING' USING ERRCODE='40001'; END IF;
  SELECT * INTO v_account FROM public.gl_chart_accounts
   WHERE shop_id=p_shop AND id=(v_slot->>'accountId')::uuid FOR SHARE;
  IF NOT FOUND OR NOT v_account.active OR v_account.kind<>v_kind OR
   v_account.revision::text<>v_slot->>'accountRevision'
  THEN RAISE EXCEPTION 'G17_COGS_ACCOUNT_MAPPING_STALE' USING ERRCODE='40001'; END IF;
  v_lines:=v_lines||jsonb_build_array(jsonb_build_object(
   'lineId',v_line_id,'accountId',v_account.id::text,
   'accountRevision',v_account.revision::text,'side',v_side,
   'amountMinor',v_cost::bigint::text));
 END LOOP;
 IF (v_map.slots->'COGS_EXPENSE'->>'accountId')=
    (v_map.slots->'INVENTORY_ASSET'->>'accountId')
 THEN RAISE EXCEPTION 'G17_COGS_MAPPING_ALIAS' USING ERRCODE='40001'; END IF;
 INSERT INTO public.gl_journal_entries(shop_id,id,effective_day,source_kind,source_id,
  source_digest,fiscal_revision,mapping_revision,reverses_id,lines,
  debit_minor,credit_minor,receipt_digest)
 VALUES(p_shop,gen_random_uuid(),v_day,'SALE_COGS_VERIFIED',p_invoice::text,
  v_digest,v_fiscal.revision,v_map.revision,NULL,v_lines,1,1,repeat('0',64))
 RETURNING * INTO v_created;
 INSERT INTO public.gl_journal_source_audit(shop_id,journal_id,source_kind,source_id,source_digest,actor_id)
 VALUES(p_shop,v_created.id,'SALE_COGS_VERIFIED',p_invoice::text,v_digest,v_actor);
 journal_id:=v_created.id;receipt_digest:=v_created.receipt_digest;exact_replay:=false;
 RETURN NEXT;
END $cogs$;
REVOKE ALL ON FUNCTION g17_post_verified_cogs_engine(uuid,uuid) FROM PUBLIC,ozzyl_app;
