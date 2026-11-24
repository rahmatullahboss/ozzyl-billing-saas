-- AGENT 2 QA-ONLY ORIGINAL G16 LOCATION LOCK PROPOSAL, NOT ADMITTED.
-- Agent 1 physical owner + Agent 3 finance owner + A00 MUST review first.
-- Applied ONLY to disposable PostgreSQL 18 in Agent 2's private QA suite.
-- Original 87 registered migrations and 110 A00 QA candidates UNCHANGED.
-- No new stock/money journal, INSERT/UPDATE, role, bypass, approval or
-- entitlement. This is solely a narrow original-claim-scoped row lock.
-- Active exchange still cannot POST: original G16 old-unit return + G10 credit
-- cross-principal bridge and claim-specific nonstock exception remain absent.
CREATE FUNCTION public.g16_warranty_exchange_lock_sources(
  p_shop uuid,p_claim uuid,p_original_unit uuid,p_replacement_unit uuid,
  p_original_location uuid,p_replacement_location uuid,p_actor uuid,
  p_session text,p_epoch bigint
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public AS $g16_exchange_lock$
DECLARE v_claim record;v_original record;v_next record;
 v_old_loc record;v_next_loc record;v_product record;v_stock record;
 v_new_product uuid;v_rows int:=0;v_expected int;
BEGIN
 IF session_user<>'ozzyl_app'
    OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
    OR p_claim IS NULL OR p_original_unit IS NULL OR p_replacement_unit IS NULL
    OR p_original_unit=p_replacement_unit OR p_original_location IS NULL
    OR p_replacement_location IS NULL OR p_epoch IS NULL OR p_epoch<=0
 THEN RAISE EXCEPTION 'G16_WARRANTY_SOURCE_PRINCIPAL_INVALID' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,'OWNER',true);
 PERFORM 1 FROM public.g16_shop_authority
   WHERE shop_id=p_shop AND mode='ACTIVE' AND epoch=p_epoch FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_WARRANTY_SOURCE_EPOCH_CHANGED' USING ERRCODE='42501'; END IF;
 -- Locator reads are NOT authority; independently lock and recheck after.
 SELECT c.id,c.status,c.serial_unit_id,c.serial_invoice_line_id,c.created_at,
   l.invoice_id,l.product_id,l.source_location_id,l.unit_code,
   l.selling_factor,l.quantity,l.requires_delivery,
   i.issue_branch_id,i.status AS invoice_status,
   i.tracked_order
 INTO v_claim FROM public.warranty_claims c
 JOIN public.invoice_lines l ON l.shop_id=c.shop_id AND l.id=c.serial_invoice_line_id
 JOIN public.invoices i ON i.shop_id=l.shop_id AND i.id=l.invoice_id
 WHERE c.shop_id=p_shop AND c.id=p_claim;
 IF NOT FOUND OR v_claim.status<>'REPLACEMENT_APPROVED'
    OR v_claim.serial_unit_id IS DISTINCT FROM p_original_unit
    OR v_claim.source_location_id IS DISTINCT FROM p_original_location
    OR v_claim.invoice_status<>'POSTED' OR NOT v_claim.tracked_order
    OR v_claim.issue_branch_id IS NULL OR v_claim.unit_code<>'PCS'
    OR NOT v_claim.requires_delivery
    OR COALESCE(v_claim.selling_factor,1)<>1 OR v_claim.quantity<=0
 THEN RAISE EXCEPTION 'G16_WARRANTY_SOURCE_CLAIM_CHANGED' USING ERRCODE='23514'; END IF;
 -- Canonical ordering: original invoice -> sorted products -> approved claim
 -- and serials -> source locations/stock. Consistent with existing G16 writers.
 PERFORM 1 FROM public.invoices
   WHERE shop_id=p_shop AND id=v_claim.invoice_id
     AND status='POSTED' AND tracked_order FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_WARRANTY_SOURCE_INVOICE_CHANGED' USING ERRCODE='23514'; END IF;
 SELECT product_id INTO v_new_product FROM public.electronics_serial_units
   WHERE shop_id=p_shop AND id=p_replacement_unit;
 IF NOT FOUND OR v_new_product IS NULL
 THEN RAISE EXCEPTION 'G16_WARRANTY_REPLACEMENT_CHANGED' USING ERRCODE='23514'; END IF;
 FOR v_product IN SELECT id FROM public.catalog_products
   WHERE shop_id=p_shop AND id IN(v_claim.product_id,v_new_product)
     AND active AND track_stock AND unit_code='PCS'
   ORDER BY id FOR UPDATE LOOP
   v_rows:=v_rows+1;
 END LOOP;
 v_expected:=CASE WHEN v_claim.product_id=v_new_product THEN 1 ELSE 2 END;
 IF v_rows<>v_expected THEN RAISE EXCEPTION 'G16_WARRANTY_PRODUCT_NOT_LOCKED' USING ERRCODE='23514'; END IF;
 SELECT * INTO v_original FROM public.warranty_claims
   WHERE shop_id=p_shop AND id=p_claim FOR UPDATE;
 IF NOT FOUND OR v_original.status<>'REPLACEMENT_APPROVED'
   OR v_original.serial_unit_id IS DISTINCT FROM p_original_unit
   OR v_original.serial_invoice_line_id IS DISTINCT FROM v_claim.serial_invoice_line_id
 THEN RAISE EXCEPTION 'G16_WARRANTY_APPROVAL_CHANGED' USING ERRCODE='23514'; END IF;
 PERFORM 1 FROM public.electronics_serial_units
   WHERE shop_id=p_shop AND id IN(p_original_unit,p_replacement_unit)
   ORDER BY id FOR UPDATE;
 IF (SELECT count(*) FROM public.electronics_serial_units
       WHERE shop_id=p_shop AND id IN(p_original_unit,p_replacement_unit))<>2
 THEN RAISE EXCEPTION 'G16_WARRANTY_SERIAL_MISSING' USING ERRCODE='23514'; END IF;
 -- The original G16 poster has ONLY specific serial SELECT columns.
 -- Do not grant blanket serial SELECT; keep source proof within that ACL.
 SELECT u.id,u.state,u.invoice_line_id,u.product_id,u.receipt_line_id,
   u.serial_key,u.custody_phase,u.custody_location_id,u.handover_line_id,
   m.location_id AS receipt_location,m.box_id
 INTO v_original FROM public.electronics_serial_units u
 JOIN public.electronics_serial_pack_memberships m ON m.shop_id=u.shop_id
   AND m.unit_id=u.id AND m.product_id=u.product_id AND m.receipt_line_id=u.receipt_line_id
 WHERE u.shop_id=p_shop AND u.id=p_original_unit;
 IF NOT FOUND OR v_original.state<>'DELIVERED'
   OR v_original.invoice_line_id IS DISTINCT FROM v_claim.serial_invoice_line_id
   OR v_original.product_id IS DISTINCT FROM v_claim.product_id
   OR NOT EXISTS(SELECT 1 FROM public.electronics_serial_warranties w
     WHERE w.shop_id=p_shop AND w.unit_id=p_original_unit
       AND w.invoice_line_id=v_claim.serial_invoice_line_id
       AND w.started_at<=v_claim.created_at
       AND (w.brand_expires_at>v_claim.created_at OR w.shop_expires_at>v_claim.created_at))
   OR NOT EXISTS(SELECT 1 FROM public.warranty_claim_events e
     WHERE e.shop_id=p_shop AND e.claim_id=p_claim AND e.status='REPLACEMENT_APPROVED')
   OR NOT EXISTS(SELECT 1 FROM public.electronics_serial_events e
     WHERE e.shop_id=p_shop AND e.unit_id=p_original_unit
       AND e.invoice_line_id=v_claim.serial_invoice_line_id
       AND e.event_type='DELIVERED'
       AND e.handover_line_id IS NOT DISTINCT FROM v_original.handover_line_id)
   OR EXISTS(SELECT 1 FROM public.electronics_serial_events e
     WHERE e.shop_id=p_shop AND e.unit_id=p_original_unit AND e.event_type='RETURNED')
 THEN RAISE EXCEPTION 'G16_WARRANTY_ORIGINAL_SERIAL_UNSAFE' USING ERRCODE='23514'; END IF;
 SELECT u.id,u.state,u.invoice_line_id,u.product_id,u.receipt_line_id,
   u.serial_key,u.custody_phase,u.custody_location_id,
   m.location_id AS receipt_location,m.box_id
 INTO v_next FROM public.electronics_serial_units u
 JOIN public.electronics_serial_pack_memberships m ON m.shop_id=u.shop_id
   AND m.unit_id=u.id AND m.product_id=u.product_id AND m.receipt_line_id=u.receipt_line_id
 WHERE u.shop_id=p_shop AND u.id=p_replacement_unit;
 IF NOT FOUND OR v_next.state<>'AVAILABLE' OR v_next.invoice_line_id IS NOT NULL
    OR v_next.box_id IS NOT NULL OR v_next.custody_phase NOT IN('ORIGIN','AT_LOCATION')
    OR COALESCE(v_next.custody_location_id,v_next.receipt_location) IS DISTINCT FROM p_replacement_location
    OR v_next.product_id IS DISTINCT FROM v_new_product
 THEN RAISE EXCEPTION 'G16_WARRANTY_NEW_SERIAL_UNSAFE' USING ERRCODE='23514'; END IF;
 SELECT * INTO v_old_loc FROM public.inventory_locations
   WHERE shop_id=p_shop AND id=p_original_location FOR SHARE;
 SELECT * INTO v_next_loc FROM public.inventory_locations
   WHERE shop_id=p_shop AND id=p_replacement_location FOR SHARE;
 IF v_old_loc.id IS NULL OR v_next_loc.id IS NULL
   OR NOT v_old_loc.active OR NOT v_next_loc.active
   OR v_old_loc.kind<>'SALEABLE' OR v_next_loc.kind<>'SALEABLE'
   OR v_old_loc.branch_id IS DISTINCT FROM v_claim.issue_branch_id
   OR v_next_loc.branch_id IS DISTINCT FROM v_claim.issue_branch_id
 THEN RAISE EXCEPTION 'G16_WARRANTY_LOCATION_UNSAFE' USING ERRCODE='23514'; END IF;
 PERFORM public.g16_lock_active_branch(p_shop,v_claim.issue_branch_id,p_actor,'OWNER');
 v_rows:=0;
 FOR v_stock IN SELECT * FROM public.location_stock
   WHERE shop_id=p_shop AND
   ((location_id=p_original_location AND product_id=v_claim.product_id)
    OR (location_id=p_replacement_location AND product_id=v_new_product))
   ORDER BY location_id,product_id FOR UPDATE LOOP
   v_rows:=v_rows+1;
   IF v_stock.location_id=p_replacement_location AND v_stock.product_id=v_new_product
      AND v_stock.physical_base<=v_stock.reserved_base
   THEN RAISE EXCEPTION 'G16_WARRANTY_REPLACEMENT_STOCK_EXHAUSTED' USING ERRCODE='23514'; END IF;
 END LOOP;
 v_expected:=CASE WHEN p_original_location=p_replacement_location
   AND v_claim.product_id=v_new_product THEN 1 ELSE 2 END;
 IF v_rows<>v_expected THEN RAISE EXCEPTION 'G16_WARRANTY_SOURCE_STOCK_MISSING' USING ERRCODE='23514'; END IF;
 RETURN jsonb_build_object('claimId',p_claim,'originalInvoiceId',v_claim.invoice_id,
   'originalUnitId',p_original_unit,'replacementUnitId',p_replacement_unit,
   'originalLocationId',p_original_location,'replacementLocationId',p_replacement_location,
   'issueBranchId',v_claim.issue_branch_id,'authorityEpoch',p_epoch,
   'originalProductId',v_claim.product_id,'replacementProductId',v_new_product,
   'sourceRowsLocked',true,'postingAllowed',false);
END $g16_exchange_lock$;
ALTER FUNCTION public.g16_warranty_exchange_lock_sources(
 uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,bigint) OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.g16_warranty_exchange_lock_sources(
 uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,bigint) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
GRANT EXECUTE ON FUNCTION public.g16_warranty_exchange_lock_sources(
 uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,bigint) TO ozzyl_app;
