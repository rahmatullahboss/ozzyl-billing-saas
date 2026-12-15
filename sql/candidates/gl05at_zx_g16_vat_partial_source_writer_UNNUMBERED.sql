-- GL05AT-ZX: PRIVATE / UNNUMBERED / NOT INSTALLED VAT-bearing G16 successor
-- source writer. Exact SQL236 custody/stock logic is preserved by copying its
-- complete SQL236 function plus the four installed SQL247 Pharmacy patches,
-- NOT replacing historic G16; it also excludes all Pharmacy/Serial VAT returns. This candidate rejects
-- paid refunds, pharmacy, serial and complicated packs. Fiscal rule is only
-- an unadopted engineering candidate and defaults OFF. No grants to app.
CREATE TABLE public.g16_vat_partial_return_policy_candidate(
 shop_id uuid PRIMARY KEY,
 enabled boolean NOT NULL DEFAULT false,
 algorithm text NOT NULL DEFAULT 'R09_EXCLUSIVE_G16_CUMULATIVE_V1'
  CHECK(algorithm='R09_EXCLUSIVE_G16_CUMULATIVE_V1'),
 original_tax_policy_version bigint NOT NULL CHECK(original_tax_policy_version>=0),
 authorized_at timestamptz,
 authorized_by uuid
);
REVOKE ALL ON public.g16_vat_partial_return_policy_candidate FROM PUBLIC,ozzyl_app;

CREATE TABLE public.g16_vat_partial_return_allocations_candidate(
 shop_id uuid NOT NULL,invoice_id uuid NOT NULL,
 partial_return_id uuid NOT NULL,invoice_line_id uuid NOT NULL,
 net_credit_minor bigint NOT NULL CHECK(net_credit_minor>=0),
 vat_credit_minor bigint NOT NULL CHECK(vat_credit_minor>=0),
 total_credit_minor bigint NOT NULL CHECK(total_credit_minor>0),
 original_tax_policy_version bigint NOT NULL CHECK(original_tax_policy_version>=0),
 tax_snapshot_digest text NOT NULL CHECK(tax_snapshot_digest~'^[a-f0-9]{64}$'),
 actor_user_id uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(shop_id,partial_return_id,invoice_line_id),
 CHECK(net_credit_minor+vat_credit_minor=total_credit_minor)
);
REVOKE ALL ON public.g16_vat_partial_return_allocations_candidate FROM PUBLIC,ozzyl_app;
CREATE FUNCTION public.g16_vat_return_allocation_immutable_candidate()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
 SET search_path=pg_catalog,public AS $immutable$
 BEGIN
  RAISE EXCEPTION 'G16_VAT_RETURN_SOURCE_IMMUTABLE' USING ERRCODE='23514';
 END $immutable$;
REVOKE ALL ON FUNCTION public.g16_vat_return_allocation_immutable_candidate()
 FROM PUBLIC,ozzyl_app;
CREATE TRIGGER g16_vat_return_source_immutable_candidate
 BEFORE UPDATE OR DELETE ON public.g16_vat_partial_return_allocations_candidate
 FOR EACH ROW EXECUTE FUNCTION public.g16_vat_return_allocation_immutable_candidate();

CREATE FUNCTION public.g16_apply_original_vat_partial_return_candidate(
 p_shop uuid,p_invoice uuid,p_return uuid,p_actor uuid,p_session text,p_epoch bigint,p_shift uuid,p_items jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE i record; r record; l record; p record; s record; c record; f record; x jsonb;
 old_credit numeric; old_refund numeric; gross numeric; allocated numeric:=0; vat_allocated numeric:=0;
 line_net numeric;line_vat numeric;line_credit numeric;line_credit_net numeric;line_credit_vat numeric;
 prior_net numeric;prior_vat numeric;prior_vat_count int;v_snapshot_digest text;
 v_tax public.invoice_tax_snapshots%ROWTYPE;v_auth public.g16_vat_partial_return_policy_candidate%ROWTYPE;
 prior_qty numeric; prior_unhanded numeric; prior_received numeric; prior_credit numeric;
 qty numeric; unhanded numeric; received numeric; factor numeric; rel bigint; restore bigint;
 total_credit numeric:=0; remaining numeric:=0; physical bigint; reserved bigint; transit bigint; claimed bigint;
 release_id uuid; move_id uuid; effects jsonb:='[]'; branch uuid;
 v_original_batch uuid; v_saleable bigint; v_serial boolean; v_cross boolean;
 v_damaged_ids uuid[]; v_damaged_keys text[]; v_group_keys text[]; v_selected_roots uuid[];
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_PRINCIPAL_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,'OWNER',true);
 PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' AND epoch=p_epoch FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_EPOCH_CHANGED' USING ERRCODE='42501'; END IF;
 SELECT * INTO i FROM public.invoices WHERE shop_id=p_shop AND id=p_invoice FOR UPDATE;
 IF NOT FOUND OR NOT i.tracked_order OR i.status<>'POSTED' OR i.issue_branch_id IS NULL OR i.total_minor<=0
 THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_INVOICE_INVALID' USING ERRCODE='23514'; END IF;
 -- Standalone, Owner-approved hypothetical fiscal-policy candidate; initial
 -- database state is OFF. A later release may adopt only a reviewed version.
 SELECT * INTO v_auth FROM public.g16_vat_partial_return_policy_candidate a
  WHERE a.shop_id=p_shop;
 IF NOT FOUND OR v_auth.enabled IS DISTINCT FROM true
  OR v_auth.algorithm IS DISTINCT FROM 'R09_EXCLUSIVE_G16_CUMULATIVE_V1'
  OR v_auth.authorized_at IS NULL OR v_auth.authorized_by IS NULL
 THEN RAISE EXCEPTION 'G16_VAT_RETURN_POLICY_NOT_ADOPTED' USING ERRCODE='42501'; END IF;
 SELECT * INTO v_tax FROM public.invoice_tax_snapshots t
  WHERE t.shop_id=p_shop AND t.invoice_id=p_invoice;
 IF NOT FOUND OR v_tax.tax_minor IS NULL OR v_tax.tax_minor<=0
  OR v_tax.subtotal_minor IS NULL OR v_tax.subtotal_minor<=0
  OR v_tax.total_minor IS DISTINCT FROM i.total_minor
  OR v_tax.calculation_mode IS DISTINCT FROM 'EXCLUSIVE'
  OR v_tax.rate_bps NOT BETWEEN 1 AND 10000
  OR v_tax.policy_version IS DISTINCT FROM v_auth.original_tax_policy_version
  OR v_tax.subtotal_minor+v_tax.tax_minor<>v_tax.total_minor
  OR floor((v_tax.subtotal_minor::numeric*v_tax.rate_bps+5000)/10000)<>v_tax.tax_minor
 THEN RAISE EXCEPTION 'G16_VAT_RETURN_ORIGINAL_TAX_UNVERIFIED' USING ERRCODE='23514'; END IF;
 v_snapshot_digest:=encode(sha256(convert_to(jsonb_build_array(
  'GL05AT_ZX_R09_EXCLUSIVE_V1',p_shop::text,p_invoice::text,
  v_tax.subtotal_minor::text,v_tax.tax_minor::text,v_tax.total_minor::text,
  v_tax.rate_bps,v_tax.policy_version)::text,'UTF8')),'hex');
 IF EXISTS(SELECT 1 FROM public.invoice_lines li
   WHERE li.shop_id=p_shop AND li.invoice_id=p_invoice
     AND (li.line_no IS NULL OR li.quantity IS NULL OR li.quantity<=0
       OR li.quantity<>trunc(li.quantity) OR li.quantity>1000000000
       OR li.unit_code IS DISTINCT FROM 'PCS'
       OR li.requires_delivery IS DISTINCT FROM true
       OR li.delivered_quantity IS DISTINCT FROM li.quantity
       OR li.reserved_pieces IS DISTINCT FROM 0
       OR li.selling_unit_id IS NOT NULL OR li.selling_factor IS NOT NULL
       OR li.base_stock_units IS NOT NULL
       OR li.bundle_base_factor IS NOT NULL OR li.scale_base_units IS NOT NULL
       OR li.source_location_id IS NULL
       OR NOT EXISTS(SELECT 1 FROM public.inventory_locations loc
         WHERE loc.shop_id=li.shop_id AND loc.id=li.source_location_id
          AND loc.branch_id=i.issue_branch_id
          AND loc.active AND loc.kind='SALEABLE')
       OR EXISTS(SELECT 1 FROM public.pharmacy_product_controls pc
          WHERE pc.shop_id=p_shop AND pc.product_id=li.product_id)
       OR EXISTS(SELECT 1 FROM public.electronics_product_profiles es
          WHERE es.shop_id=p_shop AND es.product_id=li.product_id
           AND es.serial_tracking_enabled)
       OR EXISTS(SELECT 1 FROM public.electronics_serial_units es
          WHERE es.shop_id=p_shop AND es.product_id=li.product_id)
       OR EXISTS(SELECT 1 FROM public.catalog_product_variants v
          WHERE v.shop_id=p_shop AND v.product_id=li.product_id)
       OR EXISTS(SELECT 1 FROM public.product_pack_allocations v
          WHERE v.shop_id=p_shop AND v.product_id=li.product_id)
       OR EXISTS(SELECT 1 FROM public.product_bundle_components v
          WHERE v.shop_id=p_shop AND v.product_id=li.product_id)))
 THEN RAISE EXCEPTION 'G16_VAT_RETURN_SIMPLE_PCS_ONLY' USING ERRCODE='23514'; END IF;
 v_cross:=EXISTS(SELECT 1 FROM public.invoice_lines li JOIN public.inventory_locations loc ON loc.shop_id=li.shop_id AND loc.id=li.source_location_id
   WHERE li.shop_id=p_shop AND li.invoice_id=p_invoice AND loc.branch_id IS DISTINCT FROM i.issue_branch_id);
 IF v_cross THEN
   IF i.handover_method NOT IN('PICKUP_LATER','SHIP_LATER')
    OR EXISTS(SELECT 1 FROM public.invoice_lines li LEFT JOIN public.catalog_products prd ON prd.shop_id=li.shop_id AND prd.id=li.product_id
      LEFT JOIN public.inventory_locations loc ON loc.shop_id=li.shop_id AND loc.id=li.source_location_id
      WHERE li.shop_id=p_shop AND li.invoice_id=p_invoice AND
       (li.requires_delivery IS DISTINCT FROM true OR li.product_id IS NULL OR li.unit_code<>'PCS' OR COALESCE(li.selling_factor,1)<>1
        OR li.bundle_base_factor IS NOT NULL OR li.scale_base_units IS NOT NULL
        OR loc.branch_id IS NULL OR loc.kind<>'SALEABLE' OR loc.active IS DISTINCT FROM true
        OR prd.active IS DISTINCT FROM true OR prd.track_stock IS DISTINCT FROM true OR prd.unit_code<>'PCS'
        OR EXISTS(SELECT 1 FROM public.electronics_product_profiles e WHERE e.shop_id=li.shop_id AND e.product_id=li.product_id AND e.serial_tracking_enabled)
        OR EXISTS(SELECT 1 FROM public.electronics_serial_units e WHERE e.shop_id=li.shop_id AND e.product_id=li.product_id)
        OR EXISTS(SELECT 1 FROM public.pharmacy_product_controls e WHERE e.shop_id=li.shop_id AND e.product_id=li.product_id)
        OR EXISTS(SELECT 1 FROM public.product_pack_allocations e WHERE e.shop_id=li.shop_id AND e.product_id=li.product_id)
        OR EXISTS(SELECT 1 FROM public.catalog_product_variants e WHERE e.shop_id=li.shop_id AND e.product_id=li.product_id)
        OR EXISTS(SELECT 1 FROM public.product_bundle_components e WHERE e.shop_id=li.shop_id AND e.product_id=li.product_id)
        OR EXISTS(SELECT 1 FROM public.product_selling_units e WHERE e.shop_id=li.shop_id AND e.product_id=li.product_id AND e.base_units_per_unit<>1)))
   THEN RAISE EXCEPTION 'G16_CROSS_BRANCH_ORDINARY_OWNER_REQUIRED' USING ERRCODE='42501'; END IF;
   PERFORM public.g16_lock_active_branch(p_shop,i.issue_branch_id,p_actor,'OWNER');
 END IF;
 SELECT *,xmin::text AS xid INTO r FROM public.invoice_order_partial_returns WHERE shop_id=p_shop AND invoice_id=p_invoice AND id=p_return;
 IF NOT FOUND OR r.xid<>pg_current_xact_id()::text OR r.actor_user_id<>p_actor OR
 EXISTS(SELECT 1 FROM public.invoice_order_partial_return_lines WHERE shop_id=p_shop AND partial_return_id=p_return)
 OR jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 50
 OR (SELECT count(DISTINCT e->>'invoiceLineId') FROM jsonb_array_elements(p_items) e)<>jsonb_array_length(p_items)
 THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_EVENT_INVALID' USING ERRCODE='23514'; END IF;
 -- The candidate never treats a refund_records row as settled cash/provider
 -- evidence. Refund-bearing VAT returns need a separate admitted writer.
 IF r.refund_minor IS DISTINCT FROM 0 OR r.recorded_only IS DISTINCT FROM true
   OR p_shift IS NOT NULL
   OR EXISTS(SELECT 1 FROM public.refund_records rf
     WHERE rf.shop_id=p_shop AND rf.invoice_id=p_invoice)
 THEN RAISE EXCEPTION 'G16_VAT_RETURN_REFUND_BEARING_NOT_SUPPORTED'
   USING ERRCODE='23514'; END IF;
 IF v_cross AND (SELECT count(DISTINCT e->>'returnLocationId') FROM jsonb_array_elements(p_items) e
      WHERE (e->>'receivedQuantity')::numeric>0)>1
 THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_ONE_RECEIVING_LOCATION_REQUIRED' USING ERRCODE='23514'; END IF;
 SELECT COALESCE(sum(credit_minor),0),COALESCE(sum(refund_minor),0) INTO old_credit,old_refund
 FROM public.invoice_order_partial_returns WHERE shop_id=p_shop AND invoice_id=p_invoice AND id<>p_return;
 IF EXISTS(SELECT 1 FROM public.invoice_order_returns WHERE shop_id=p_shop AND invoice_id=p_invoice)
 OR EXISTS(SELECT 1 FROM public.refund_records WHERE shop_id=p_shop AND invoice_id=p_invoice AND partial_return_id IS NULL)
 OR EXISTS(SELECT 1 FROM public.invoice_payments WHERE shop_id=p_shop AND invoice_id=p_invoice AND collected_branch_id IS NULL)
 OR (SELECT COALESCE(sum(amount_minor),0) FROM public.invoice_payments WHERE shop_id=p_shop AND invoice_id=p_invoice)<>i.paid_minor
 OR (SELECT COALESCE(sum(amount_minor),0) FROM public.refund_records WHERE shop_id=p_shop AND invoice_id=p_invoice AND partial_return_id<>p_return)<>old_refund
 OR (SELECT COALESCE(sum(credit_minor),0) FROM public.invoice_order_partial_return_lines WHERE shop_id=p_shop AND invoice_id=p_invoice)<>old_credit
 OR i.total_minor-old_credit-r.credit_minor< i.paid_minor-old_refund-r.refund_minor
 OR i.paid_minor-old_refund-r.refund_minor<0 OR old_credit+r.credit_minor>i.total_minor
 THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_MONEY_HISTORY_INVALID' USING ERRCODE='23514'; END IF;
 IF r.refund_minor>0 THEN
  SELECT *,xmin::text AS xid INTO f FROM public.refund_records WHERE shop_id=p_shop AND invoice_id=p_invoice AND partial_return_id=p_return AND method IN('CASH','MANUAL_BANK','MANUAL_MOBILE','EXCHANGE_CREDIT')
   ORDER BY CASE WHEN method='EXCHANGE_CREDIT' THEN 0 ELSE 1 END,id LIMIT 1;
  IF NOT FOUND OR f.xid<>pg_current_xact_id()::text OR f.actor_user_id<>p_actor OR f.original_cashier_user_id<>i.cashier_user_id
   OR f.refund_branch_id IS NULL OR NOT(
      (f.method IN('CASH','MANUAL_BANK','MANUAL_MOBILE')
         AND f.amount_minor=r.refund_minor
         AND (SELECT count(*) FROM public.refund_records h WHERE h.shop_id=p_shop
           AND h.invoice_id=p_invoice AND h.partial_return_id=p_return)=1) OR
      (f.method='EXCHANGE_CREDIT' AND r.warranty_exchange_claim_id IS NOT NULL
        AND f.xid=pg_current_xact_id()::text AND r.xid=pg_current_xact_id()::text
        AND f.refund_branch_id=i.issue_branch_id
        AND r.refund_minor=GREATEST(0,i.paid_minor-(i.total_minor-r.credit_minor))
         AND f.amount_minor>0 AND f.amount_minor<=r.refund_minor
         AND (
          (f.amount_minor=r.refund_minor AND
           (SELECT count(*) FROM public.refund_records h WHERE h.shop_id=p_shop
            AND h.invoice_id=p_invoice AND h.partial_return_id=p_return)=1)
          OR
          (f.amount_minor<r.refund_minor
           AND (SELECT count(*) FROM public.refund_records h WHERE h.shop_id=p_shop
            AND h.invoice_id=p_invoice AND h.partial_return_id=p_return)=2
           AND EXISTS(SELECT 1 FROM public.refund_records cash
             WHERE cash.shop_id=p_shop AND cash.invoice_id=p_invoice
               AND cash.partial_return_id=p_return AND cash.method='CASH'
               AND cash.actor_user_id=p_actor
               AND cash.original_cashier_user_id=i.cashier_user_id
               AND cash.refund_branch_id=i.issue_branch_id
               AND cash.amount_minor=r.refund_minor-f.amount_minor
               AND cash.xmin::text=pg_current_xact_id()::text))
         )))
  THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_REFUND_INVALID' USING ERRCODE='23514'; END IF;
  PERFORM public.g16_lock_active_branch(p_shop,f.refund_branch_id,p_actor,'OWNER');
  IF (f.method='CASH' AND (p_shift IS NULL OR NOT EXISTS(SELECT 1 FROM public.cash_shifts WHERE shop_id=p_shop AND id=p_shift AND branch_id=f.refund_branch_id AND status='OPEN')))
   OR (f.method<>'CASH' AND p_shift IS NOT NULL) THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_SHIFT_INVALID' USING ERRCODE='23514'; END IF;
 ELSIF p_shift IS NOT NULL OR EXISTS(SELECT 1 FROM public.refund_records WHERE shop_id=p_shop AND partial_return_id=p_return)
 THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_REFUND_INVALID' USING ERRCODE='23514'; END IF;
 SELECT COALESCE(sum(total_minor),0) INTO gross FROM public.invoice_lines WHERE shop_id=p_shop AND invoice_id=p_invoice;
 IF gross<=0 OR gross>9007199254740991
    OR i.discount_minor IS NULL OR i.discount_minor<0
    OR gross-i.discount_minor IS DISTINCT FROM v_tax.subtotal_minor
    OR (SELECT count(*) FROM public.invoice_lines
       WHERE shop_id=p_shop AND invoice_id=p_invoice) NOT BETWEEN 1 AND 100
 THEN RAISE EXCEPTION 'G16_VAT_RETURN_ORIGINAL_TOTAL_INVALID' USING ERRCODE='23514'; END IF;
 -- Order and lock all products consistently before any physical mutation.
 PERFORM 1 FROM public.catalog_products WHERE shop_id=p_shop AND id IN (SELECT product_id FROM public.invoice_lines WHERE shop_id=p_shop AND invoice_id=p_invoice) ORDER BY id FOR UPDATE;
 FOR l IN SELECT *,row_number() OVER(ORDER BY line_no,id) AS rn,count(*) OVER() AS n FROM public.invoice_lines WHERE shop_id=p_shop AND invoice_id=p_invoice ORDER BY line_no,id LOOP
  IF NOT l.requires_delivery OR l.unit_code<>'PCS' OR l.product_id IS NULL OR l.source_location_id IS NULL OR l.bundle_base_factor IS NOT NULL OR l.scale_base_units IS NOT NULL
   OR (l.selling_unit_id IS NULL)<>(l.selling_factor IS NULL) OR (l.selling_unit_id IS NULL)<>(l.base_stock_units IS NULL)
   OR l.quantity<=0 THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_LINE_INVALID' USING ERRCODE='23514'; END IF;
  factor:=COALESCE(l.selling_factor,1);
  IF l.quantity*factor<>trunc(l.quantity*factor) OR l.quantity*factor NOT BETWEEN 1 AND 1000000000
   OR (l.selling_unit_id IS NOT NULL AND l.base_stock_units<>l.quantity*factor)
   THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_FACTOR_INVALID' USING ERRCODE='23514'; END IF;
  line_net:=CASE WHEN l.rn=l.n THEN v_tax.subtotal_minor-allocated
    ELSE floor(l.total_minor::numeric*v_tax.subtotal_minor/gross) END;
  line_vat:=CASE WHEN l.rn=l.n THEN v_tax.tax_minor-vat_allocated
    ELSE floor(line_net*v_tax.tax_minor/v_tax.subtotal_minor) END;
  IF line_net<=0 OR line_vat<0 OR allocated+line_net>v_tax.subtotal_minor
      OR vat_allocated+line_vat>v_tax.tax_minor
  THEN RAISE EXCEPTION 'G16_VAT_RETURN_ORIGINAL_LINE_ALLOCATION_INVALID'
    USING ERRCODE='23514'; END IF;
  allocated:=allocated+line_net;vat_allocated:=vat_allocated+line_vat;
  SELECT COALESCE(sum(quantity),0),COALESCE(sum(unhanded_quantity),0),COALESCE(sum(received_quantity),0),COALESCE(sum(credit_minor),0)
  INTO prior_qty,prior_unhanded,prior_received,prior_credit FROM public.invoice_order_partial_return_lines
  WHERE shop_id=p_shop AND invoice_id=p_invoice AND invoice_line_id=l.id;
  SELECT count(*)::int,COALESCE(sum(a.net_credit_minor),0),
      COALESCE(sum(a.vat_credit_minor),0)
    INTO prior_vat_count,prior_net,prior_vat
   FROM public.g16_vat_partial_return_allocations_candidate a
    WHERE a.shop_id=p_shop AND a.invoice_id=p_invoice
      AND a.invoice_line_id=l.id;
  IF prior_vat_count IS DISTINCT FROM
     (SELECT count(*) FROM public.invoice_order_partial_return_lines q
       WHERE q.shop_id=p_shop AND q.invoice_id=p_invoice
        AND q.invoice_line_id=l.id)
    OR prior_net IS DISTINCT FROM floor(line_net*prior_qty/l.quantity)
    OR prior_vat IS DISTINCT FROM floor(line_vat*prior_qty/l.quantity)
    OR EXISTS(SELECT 1 FROM public.g16_vat_partial_return_allocations_candidate a
      WHERE a.shop_id=p_shop AND a.invoice_id=p_invoice
       AND a.invoice_line_id=l.id AND
        (a.tax_snapshot_digest IS DISTINCT FROM v_snapshot_digest
         OR a.original_tax_policy_version IS DISTINCT FROM v_tax.policy_version
         OR a.total_credit_minor IS DISTINCT FROM a.net_credit_minor+a.vat_credit_minor
         OR NOT EXISTS(SELECT 1 FROM public.invoice_order_partial_return_lines q
           JOIN public.invoice_order_partial_returns d
             ON d.shop_id=q.shop_id AND d.invoice_id=q.invoice_id
              AND d.id=q.partial_return_id
           WHERE q.shop_id=a.shop_id AND q.invoice_id=a.invoice_id
             AND q.invoice_line_id=a.invoice_line_id
             AND q.partial_return_id=a.partial_return_id
             AND q.credit_minor=a.total_credit_minor
             AND d.actor_user_id=a.actor_user_id)))
    OR EXISTS(SELECT 1 FROM public.invoice_order_partial_return_lines q
      WHERE q.shop_id=p_shop AND q.invoice_id=p_invoice
        AND q.invoice_line_id=l.id
        AND NOT EXISTS(SELECT 1 FROM public.g16_vat_partial_return_allocations_candidate a
          WHERE a.shop_id=q.shop_id AND a.invoice_id=q.invoice_id
           AND a.invoice_line_id=q.invoice_line_id
           AND a.partial_return_id=q.partial_return_id
           AND a.total_credit_minor=q.credit_minor))
    OR prior_credit<>prior_net+prior_vat OR prior_qty<>prior_unhanded+prior_received
   OR prior_received>l.delivered_quantity OR prior_unhanded+l.delivered_quantity>l.quantity
   OR l.reserved_pieces<>(l.quantity-l.delivered_quantity-prior_unhanded)*factor
  THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_PRIOR_LINE_INVALID' USING ERRCODE='23514'; END IF;
  SELECT e INTO x FROM jsonb_array_elements(p_items) e WHERE e->>'invoiceLineId'=l.id::text;
  IF NOT FOUND THEN remaining:=remaining+l.quantity-prior_qty; CONTINUE; END IF;
  -- The signed G16 client supplies ONLY the original gross document credit;
  -- independently recompute Revenue and VAT from protected original source.
  IF x ?| ARRAY['revenueCreditMinor','netCreditMinor','vatCreditMinor',
                'taxCreditMinor','taxRateBps','taxPolicyVersion']
  THEN RAISE EXCEPTION 'G16_VAT_RETURN_CLIENT_TAX_OVERRIDE_FORBIDDEN'
    USING ERRCODE='23514'; END IF;
  qty:=(x->>'quantity')::numeric; unhanded:=(x->>'unhandedQuantity')::numeric;received:=(x->>'receivedQuantity')::numeric;
  IF qty IS NULL OR unhanded IS NULL OR received IS NULL OR qty<=0 OR unhanded<0 OR received<0 OR qty<>unhanded+received
   OR prior_qty+qty>l.quantity OR prior_received+received>l.delivered_quantity OR prior_unhanded+unhanded+l.delivered_quantity>l.quantity
   OR unhanded*factor<>trunc(unhanded*factor) OR received*factor<>trunc(received*factor)
   OR (received>0 AND (x->>'returnLocationId' IS DISTINCT FROM l.source_location_id::text OR x->'inspected' IS DISTINCT FROM 'true'::jsonb OR jsonb_typeof(x->'restockable') IS DISTINCT FROM 'boolean'))
   OR (received=0 AND x->'restockable' IS DISTINCT FROM 'false'::jsonb)
   OR ((x->>'originalSaleMovementId' IS NOT NULL OR x->>'originalBatchSaleEventId' IS NOT NULL)
       AND NOT (received>0 AND x->'restockable'='true'::jsonb
         AND x->>'originalSaleMovementId' IS NOT NULL AND x->>'originalBatchSaleEventId' IS NOT NULL
         AND EXISTS(SELECT 1 FROM public.pharmacy_product_controls pc
           WHERE pc.shop_id=p_shop AND pc.product_id=l.product_id)))
   OR (received>0 AND EXISTS(SELECT 1 FROM public.pharmacy_product_controls pc
        WHERE pc.shop_id=p_shop AND pc.product_id=l.product_id)
       AND (x->>'originalSaleMovementId' IS NULL OR x->>'originalBatchSaleEventId' IS NULL
            OR x->'restockable' IS DISTINCT FROM 'true'::jsonb))
  THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_RECEIPT_INVALID' USING ERRCODE='23514'; END IF;
  IF unhanded IS DISTINCT FROM 0 OR received IS DISTINCT FROM qty
    OR x->'restockable' IS DISTINCT FROM 'true'::jsonb
  THEN RAISE EXCEPTION 'G16_VAT_RETURN_FULL_INSPECTED_RESTOCK_ONLY'
    USING ERRCODE='23514'; END IF;
  line_credit_net:=floor(line_net*(prior_qty+qty)/l.quantity)-prior_net;
  line_credit_vat:=floor(line_vat*(prior_qty+qty)/l.quantity)-prior_vat;
  line_credit:=line_credit_net+line_credit_vat;
  IF line_credit_net<0 OR line_credit_vat<0 OR line_credit<=0
  THEN RAISE EXCEPTION 'G16_VAT_RETURN_LINE_CREDIT_NONPOSITIVE' USING ERRCODE='23514'; END IF;
  IF line_credit IS DISTINCT FROM (x->>'creditMinor')::numeric THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_CREDIT_INVALID' USING ERRCODE='23514'; END IF;
  SELECT * INTO p FROM public.catalog_products WHERE shop_id=p_shop AND id=l.product_id;
  IF NOT FOUND OR NOT p.active OR NOT p.track_stock OR p.unit_code<>'PCS'
    OR (NOT EXISTS(SELECT 1 FROM public.electronics_product_profiles WHERE shop_id=p_shop AND product_id=p.id AND serial_tracking_enabled)
        AND EXISTS(SELECT 1 FROM public.electronics_serial_units WHERE shop_id=p_shop AND product_id=p.id))
    OR (EXISTS(SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=p_shop AND product_id=p.id)
      AND ((received>0 AND to_regprocedure('public.pharmacy_g16_verify_customer_return()') IS NULL)
         OR (received=0 AND to_regclass('public.pharmacy_g16_reservation_evidence') IS NULL)))
    OR EXISTS(SELECT 1 FROM public.product_pack_allocations WHERE shop_id=p_shop AND product_id=p.id)
  THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_SPECIAL_CUSTODY_REQUIRED' USING ERRCODE='23514'; END IF;
  v_serial:=EXISTS(SELECT 1 FROM public.electronics_product_profiles WHERE shop_id=p_shop AND product_id=p.id AND serial_tracking_enabled);
   IF v_serial THEN
    IF received>0 AND x->'restockable'='false'::jsonb AND factor<>1 AND NOT EXISTS(SELECT 1 FROM public.electronics_serial_pack_invoice_groups g WHERE g.shop_id=p_shop AND g.invoice_line_id=l.id) THEN RAISE EXCEPTION 'SERIAL_PARTIAL_RETURN_DAMAGED_PACK_NOT_CERTIFIED' USING ERRCODE='23514'; END IF;
    PERFORM public.g16_serial_assert_custody_conservation(p_shop,p.id);
   ELSIF (received>0 AND x->'restockable' IS DISTINCT FROM 'true'::jsonb) OR x ?| ARRAY['serialNumbers','releaseSerialNumbers','physicalPackIds','releasePhysicalPackIds','intactSealsInspected','damagedPackSerialNumbers'] THEN
    RAISE EXCEPTION 'SERIAL_PARTIAL_RETURN_UNTRACKED_EVIDENCE' USING ERRCODE='23514';
   END IF;
   SELECT branch_id INTO branch FROM public.inventory_locations WHERE shop_id=p_shop AND id=l.source_location_id AND active AND kind='SALEABLE' FOR SHARE;
  IF NOT FOUND OR branch IS NULL OR (NOT v_cross AND branch IS DISTINCT FROM i.issue_branch_id) THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_LOCATION_INVALID' USING ERRCODE='23514'; END IF;
  PERFORM public.g16_lock_active_branch(p_shop,branch,p_actor,'OWNER');
  IF (SELECT COALESCE(sum(quantity),0) FROM public.invoice_handover_lines WHERE shop_id=p_shop AND invoice_id=p_invoice AND invoice_line_id=l.id)<>l.delivered_quantity
   OR (SELECT COALESCE(sum(-delta_pieces),0) FROM public.stock_movements WHERE shop_id=p_shop AND invoice_line_id=l.id AND kind='SALE')<>l.delivered_quantity*factor
   OR EXISTS(SELECT 1 FROM public.invoice_handover_lines hl LEFT JOIN public.invoice_handovers h ON h.shop_id=hl.shop_id AND h.id=hl.handover_id
     LEFT JOIN public.stock_movements m ON m.shop_id=hl.shop_id AND m.handover_line_id=hl.id AND m.invoice_line_id=l.id AND m.kind='SALE'
     LEFT JOIN public.location_stock_events e ON e.shop_id=hl.shop_id AND e.source_kind='HANDOVER' AND e.source_id=hl.id AND e.product_id=l.product_id AND e.location_id=l.source_location_id
     WHERE hl.shop_id=p_shop AND hl.invoice_id=p_invoice AND hl.invoice_line_id=l.id AND
     (h.id IS NULL OR h.handover_branch_id IS DISTINCT FROM branch OR m.id IS NULL OR m.product_id IS DISTINCT FROM l.product_id
      OR m.location_id IS DISTINCT FROM l.source_location_id OR m.delta_pieces IS DISTINCT FROM -hl.quantity*factor OR e.id IS NULL
      OR e.delta_physical_base IS DISTINCT FROM m.delta_pieces OR e.delta_reserved_base IS DISTINCT FROM m.delta_pieces OR e.actor_user_id IS DISTINCT FROM h.actor_user_id))
   OR NOT EXISTS(SELECT 1 FROM public.location_stock_events WHERE shop_id=p_shop AND source_kind='RESERVE' AND source_id=l.id AND location_id=l.source_location_id AND product_id=l.product_id AND delta_reserved_base=l.quantity*factor)
  THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_SALE_HISTORY_INVALID' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM public.invoice_order_partial_return_lines a WHERE a.shop_id=p_shop AND a.invoice_line_id=l.id AND
      ((a.released_pieces>0 AND NOT EXISTS(SELECT 1 FROM public.location_stock_events e WHERE e.shop_id=p_shop AND e.source_kind='RELEASE' AND e.source_id=md5(a.partial_return_id::text||':'||l.id::text)::uuid AND e.location_id=l.source_location_id AND e.product_id=l.product_id AND e.delta_reserved_base=-a.released_pieces))
       OR (a.restocked_pieces>0 AND NOT EXISTS(SELECT 1 FROM public.stock_movements m JOIN public.location_stock_events e ON e.shop_id=m.shop_id AND e.source_kind='RETURN' AND e.source_id=m.id WHERE m.shop_id=p_shop AND m.order_partial_return_id=a.partial_return_id AND m.invoice_line_id=l.id AND m.kind='RETURN' AND m.location_id=l.source_location_id AND m.delta_pieces=a.restocked_pieces AND e.delta_physical_base=m.delta_pieces))))
  THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_PRIOR_CUSTODY_INVALID' USING ERRCODE='23514'; END IF;
  rel:=unhanded*factor;restore:=CASE WHEN x->'restockable'='true'::jsonb THEN received*factor ELSE 0 END;
   v_damaged_ids:=NULL;
   IF x->'restockable'='true'::jsonb AND x ? 'damagedPackSerialNumbers' THEN
    IF NOT v_serial OR v_cross OR received<2 OR l.selling_unit_code NOT IN('BOX','CARTON') OR factor<=1
      OR x->'intactSealsInspected' IS DISTINCT FROM 'true'::jsonb
      OR jsonb_typeof(x->'damagedPackSerialNumbers') IS DISTINCT FROM 'array'
      OR jsonb_typeof(x->'physicalPackIds') IS DISTINCT FROM 'array'
    THEN RAISE EXCEPTION 'SERIAL_PARTIAL_MIXED_PACK_REQUIRED' USING ERRCODE='23514'; END IF;
    SELECT coalesce(array_agg(upper(btrim(k)) ORDER BY upper(btrim(k))),'{}') INTO v_damaged_keys FROM jsonb_array_elements_text(x->'damagedPackSerialNumbers') k;
    SELECT coalesce(array_agg(k::uuid),'{}') INTO v_selected_roots FROM jsonb_array_elements_text(x->'physicalPackIds') k;
    IF cardinality(v_selected_roots)<>received OR cardinality(v_selected_roots)<>(SELECT count(DISTINCT k) FROM unnest(v_selected_roots) k)
      OR cardinality(v_damaged_keys) NOT BETWEEN 1 AND received*factor-1 OR cardinality(v_damaged_keys)<>(SELECT count(DISTINCT k) FROM unnest(v_damaged_keys) k)
    THEN RAISE EXCEPTION 'SERIAL_PARTIAL_MIXED_PARTITION_INVALID' USING ERRCODE='23514'; END IF;
    SELECT coalesce(array_agg(k ORDER BY k),'{}') INTO v_group_keys FROM public.electronics_serial_pack_invoice_groups g CROSS JOIN LATERAL unnest(g.serial_keys) k
    WHERE g.shop_id=p_shop AND g.invoice_line_id=l.id AND g.container_id=ANY(v_selected_roots) AND g.serial_keys<@v_damaged_keys;
    SELECT coalesce(array_agg(k ORDER BY k),'{}') INTO v_damaged_ids FROM public.electronics_serial_pack_invoice_groups g CROSS JOIN LATERAL unnest(g.unit_ids) k
    WHERE g.shop_id=p_shop AND g.invoice_line_id=l.id AND g.container_id=ANY(v_selected_roots) AND g.serial_keys<@v_damaged_keys;
    IF v_group_keys IS DISTINCT FROM v_damaged_keys OR cardinality(v_damaged_ids)<>cardinality(v_damaged_keys) OR cardinality(v_damaged_ids)<>(SELECT count(DISTINCT k) FROM unnest(v_damaged_ids) k)
    THEN RAISE EXCEPTION 'SERIAL_PARTIAL_MIXED_PARTITION_INVALID' USING ERRCODE='23514'; END IF;
    restore:=restore-cardinality(v_damaged_ids);
   END IF;
  SELECT * INTO s FROM public.location_stock WHERE shop_id=p_shop AND product_id=p.id AND location_id=l.source_location_id FOR UPDATE;
  IF NOT FOUND OR s.reserved_base<rel OR p.stock_on_hand+restore>1000000000 OR p.reserved_pieces<rel THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_STOCK_INVALID' USING ERRCODE='23514'; END IF;
  SELECT * INTO c FROM public.line_location_reservations WHERE shop_id=p_shop AND invoice_line_id=l.id FOR UPDATE;
  IF (l.reserved_pieces=0 AND FOUND) OR (l.reserved_pieces>0 AND (NOT FOUND OR c.invoice_id<>p_invoice OR c.product_id<>p.id OR c.source_location_id<>l.source_location_id OR c.reserved_base<>l.reserved_pieces))
  THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_CLAIM_INVALID' USING ERRCODE='23514'; END IF;
  SELECT COALESCE(sum(physical_base),0),COALESCE(sum(reserved_base),0) INTO physical,reserved FROM public.location_stock WHERE shop_id=p_shop AND product_id=p.id;
  SELECT COALESCE(sum(dispatched_base-accepted_base-quarantined_base-lost_base-return_received_base),0) INTO transit FROM public.branch_transfer_lines WHERE shop_id=p_shop AND product_id=p.id;
  SELECT COALESCE(sum(reserved_base),0) INTO claimed FROM public.line_location_reservations WHERE shop_id=p_shop AND product_id=p.id;
  IF transit<0 OR physical+transit<>p.stock_on_hand OR reserved<>p.reserved_pieces OR claimed<>p.reserved_pieces
  THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_CONSERVATION_INVALID' USING ERRCODE='23514'; END IF;
  INSERT INTO public.invoice_order_partial_return_lines(shop_id,partial_return_id,invoice_id,invoice_line_id,quantity,unhanded_quantity,received_quantity,released_pieces,restocked_pieces,credit_minor,inspected,restockable,damaged_unit_ids)
  VALUES(p_shop,p_return,p_invoice,l.id,qty,unhanded,received,rel,restore,line_credit,received>0,restore>0,v_damaged_ids);
  INSERT INTO public.g16_vat_partial_return_allocations_candidate(
    shop_id,invoice_id,partial_return_id,invoice_line_id,net_credit_minor,
    vat_credit_minor,total_credit_minor,original_tax_policy_version,
    tax_snapshot_digest,actor_user_id)
  VALUES(p_shop,p_invoice,p_return,l.id,line_credit_net,line_credit_vat,
    line_credit,v_tax.policy_version,v_snapshot_digest,p_actor);
  UPDATE public.location_stock SET reserved_base=reserved_base-rel,physical_base=physical_base+restore,revision=revision+1 WHERE shop_id=p_shop AND product_id=p.id AND location_id=l.source_location_id;
  UPDATE public.catalog_products SET reserved_pieces=reserved_pieces-rel,stock_on_hand=stock_on_hand+restore,updated_at=now() WHERE shop_id=p_shop AND id=p.id;
  IF rel>0 THEN
   UPDATE public.invoice_lines SET reserved_pieces=reserved_pieces-rel WHERE shop_id=p_shop AND id=l.id;
   IF c.reserved_base=rel THEN DELETE FROM public.line_location_reservations WHERE shop_id=p_shop AND invoice_line_id=l.id;
   ELSE UPDATE public.line_location_reservations SET reserved_base=reserved_base-rel WHERE shop_id=p_shop AND invoice_line_id=l.id; END IF;
   release_id:=md5(p_return::text||':'||l.id::text)::uuid;
   INSERT INTO public.location_stock_events(shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id)
   VALUES(p_shop,l.source_location_id,p.id,'RELEASE',release_id,s.physical_base,0,s.physical_base,s.reserved_base,-rel,s.reserved_base-rel,p_actor);
  END IF;
  IF restore>0 THEN
   IF EXISTS(SELECT 1 FROM public.pharmacy_product_controls pc WHERE pc.shop_id=p_shop AND pc.product_id=p.id) THEN
     SELECT b.id,b.saleable_pieces INTO v_original_batch,v_saleable
       FROM public.pharmacy_batch_events e
       JOIN public.pharmacy_batches b ON b.shop_id=e.shop_id AND b.id=e.batch_id AND b.product_id=e.product_id
       JOIN public.stock_movements m ON m.shop_id=e.shop_id AND m.id=e.stock_movement_id
       WHERE e.shop_id=p_shop AND e.id=(x->>'originalBatchSaleEventId')::uuid AND e.kind='SALE'
         AND m.id=(x->>'originalSaleMovementId')::uuid AND m.invoice_line_id=l.id
         AND m.kind='SALE' AND m.handover_line_id IS NOT NULL AND m.location_id=l.source_location_id
         AND e.pieces-COALESCE((SELECT sum(ret.pieces) FROM public.pharmacy_batch_events ret
           WHERE ret.shop_id=e.shop_id AND ret.original_sale_event_id=e.id AND ret.kind='QUARANTINE_RETURN'),0)>=restore
       FOR UPDATE OF b;
     IF NOT FOUND THEN RAISE EXCEPTION 'PHARMACY_G16_RETURN_ORIGINAL_HANDOVER_REQUIRED' USING ERRCODE='23514'; END IF;
     -- Conservative original batch hold before inserting the physical return.
     -- In-flight claims on the affected original lot fail closed (never released).
     IF v_saleable>0 THEN
       PERFORM public.pharmacy_g16_hold_lot(p_shop,v_original_batch,l.source_location_id,'QUARANTINE',
         'Original inspected customer return; conservative batch hold',
         'Original partial return '||p_return::text,p_actor,p_session);
     END IF;
   END IF;
   INSERT INTO public.stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason,invoice_line_id,order_partial_return_id,location_id,pharmacy_original_sale_movement_id,pharmacy_original_batch_sale_event_id)
   VALUES(p_shop,p.id,p_actor,'RETURN',restore,p.stock_on_hand,p.stock_on_hand+restore,'Original inspected partial return',l.id,p_return,l.source_location_id,
      CASE WHEN EXISTS(SELECT 1 FROM public.pharmacy_product_controls pc WHERE pc.shop_id=p_shop AND pc.product_id=p.id)
        THEN (x->>'originalSaleMovementId')::uuid END,
      CASE WHEN EXISTS(SELECT 1 FROM public.pharmacy_product_controls pc WHERE pc.shop_id=p_shop AND pc.product_id=p.id)
        THEN (x->>'originalBatchSaleEventId')::uuid END) RETURNING id INTO move_id;
   INSERT INTO public.location_stock_events(shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id)
   VALUES(p_shop,l.source_location_id,p.id,'RETURN',move_id,s.physical_base,restore,s.physical_base+restore,s.reserved_base-rel,0,s.reserved_base-rel,p_actor);
  END IF;
  IF v_serial THEN
    PERFORM public.g16_apply_exact_serial_partial_return(p_shop,p_invoice,p_return,l.id,p_actor,x);
   END IF;
   effects:=effects||jsonb_build_array(jsonb_build_object('invoiceLineId',l.id,'releasedPieces',rel,'restockedPieces',restore,'returnedQuantity',x->>'quantity','receivedQuantity',x->>'receivedQuantity','creditMinor',line_credit::text,'revenueCreditMinor',line_credit_net::text,'vatCreditMinor',line_credit_vat::text));
  total_credit:=total_credit+line_credit;remaining:=remaining+l.quantity-prior_qty-qty;
 END LOOP;
 IF total_credit<>r.credit_minor OR allocated<>v_tax.subtotal_minor OR vat_allocated<>v_tax.tax_minor OR jsonb_array_length(effects)<>jsonb_array_length(p_items)
 OR (remaining=0 AND (old_credit+r.credit_minor<>i.total_minor OR old_refund+r.refund_minor<>i.paid_minor))
 THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_RECONCILIATION_INVALID' USING ERRCODE='23514'; END IF;
 RETURN jsonb_build_object('effects',effects,'allReturned',remaining=0,
  'fiscalTaxPolicy','R09_EXCLUSIVE_G16_CUMULATIVE_V1',
  'originalTaxSnapshotDigest',v_snapshot_digest,
  'taxAdjustmentPosted',false,'independentRefundSettlementVerified',false,
  'canPostJournal',false);
END $$;

-- No app/Public EXECUTE and no mutation of the historical SQL236 function.
REVOKE ALL ON FUNCTION public.g16_apply_original_vat_partial_return_candidate(
 uuid,uuid,uuid,uuid,text,bigint,uuid,jsonb) FROM PUBLIC,ozzyl_app;

-- Restricted historical G16 poster role is the definer, never postgres.
-- The app is not a MEMBER of this NOLOGIN role. Grant only the protected
-- R09 original-tax columns and this candidate's own scoped evidence.
DO $g16_vat_role$
BEGIN
 IF pg_has_role('ozzyl_app','ozzyl_g16_bill_poster','MEMBER')
  OR (SELECT rolcanlogin FROM pg_roles WHERE rolname='ozzyl_g16_bill_poster')
  IS DISTINCT FROM false
 THEN RAISE EXCEPTION 'G16_VAT_CANDIDATE_WRITER_ROLE_DRIFT' USING ERRCODE='42501'; END IF;
END $g16_vat_role$;
GRANT SELECT(shop_id,invoice_id,subtotal_minor,tax_minor,total_minor,
 rate_bps,policy_version,calculation_mode,created_at)
 ON public.invoice_tax_snapshots TO ozzyl_g16_bill_poster;

ALTER TABLE public.g16_vat_partial_return_policy_candidate ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.g16_vat_partial_return_policy_candidate FORCE ROW LEVEL SECURITY;
CREATE POLICY g16_vat_return_policy_poster_scope
 ON public.g16_vat_partial_return_policy_candidate FOR SELECT
 TO ozzyl_g16_bill_poster
 USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
GRANT SELECT ON public.g16_vat_partial_return_policy_candidate TO ozzyl_g16_bill_poster;

ALTER TABLE public.g16_vat_partial_return_allocations_candidate ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.g16_vat_partial_return_allocations_candidate FORCE ROW LEVEL SECURITY;
CREATE POLICY g16_vat_allocation_poster_read_scope
 ON public.g16_vat_partial_return_allocations_candidate FOR SELECT
 TO ozzyl_g16_bill_poster
 USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
CREATE POLICY g16_vat_allocation_poster_insert_scope
 ON public.g16_vat_partial_return_allocations_candidate FOR INSERT
 TO ozzyl_g16_bill_poster
 WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
GRANT SELECT,INSERT ON public.g16_vat_partial_return_allocations_candidate
 TO ozzyl_g16_bill_poster;
ALTER FUNCTION public.g16_apply_original_vat_partial_return_candidate(
 uuid,uuid,uuid,uuid,text,bigint,uuid,jsonb) OWNER TO ozzyl_g16_bill_poster;
