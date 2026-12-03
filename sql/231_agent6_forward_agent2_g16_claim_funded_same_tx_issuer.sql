-- AGENT 2 QA ONLY / NOT ADMITTED / NO PRODUCTION OR PUBLIC API.
-- CONFLICT-REVIEW REQUIRED Agent3/A00. This successor modifies the original
-- authorized physical receipt's monetary proof; all original stock/COGS and
-- serial functions remain unchanged. It must be reviewed as ONE future-only
-- migration with exact active original SHA and the canonical 079/103 grants.
-- Direct ozzyl_app G10 INSERT or protected stock UPDATE REMAINS prohibited.
DO $gate$
BEGIN
 IF to_regprocedure('public.g10_funded_positive_backing_ready()') IS NULL
  OR to_regprocedure('public.g16_allocate_original_warranty_paid_source(uuid,uuid,uuid,uuid,uuid,text)') IS NULL
  OR to_regprocedure('public.g16_apply_approved_warranty_nonstock_return(uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,bigint,bigint,text)') IS NULL
 THEN RAISE EXCEPTION 'AGENT2_FUNDED_ORIGINAL_G10_AND_AGENT3_SOURCE_NOT_STAGED'; END IF;
END $gate$;
-- Only original NOLOGIN bill poster receives narrowly scoped G10/ledger DML.
-- Ordinary app is not a member of either G10 or original poster roles.
DO $role$
BEGIN
 IF pg_has_role('ozzyl_app','ozzyl_g16_bill_poster','MEMBER')
  OR pg_has_role('ozzyl_app','ozzyl_exchange_writer','MEMBER')
 THEN RAISE EXCEPTION 'AGENT2_FUNDED_GENERIC_APP_PRIVILEGE_UNSAFE'; END IF;
END $role$;
GRANT INSERT(shop_id,invoice_id,actor_user_id,original_cashier_user_id,
 partial_return_id,amount_minor,method,reason,reference,refund_branch_id)
 ON public.refund_records TO ozzyl_g16_bill_poster;
GRANT INSERT(shop_id,invoice_id,method,amount_minor,received_on,
 received_at,received_by,reference,collected_branch_id)
 ON public.invoice_payments TO ozzyl_g16_bill_poster;
GRANT INSERT(shop_id,original_invoice_id,original_return_id,original_refund_id,
 replacement_invoice_id,replacement_payment_id,actor_user_id,allocated_minor)
 ON public.g10_exchange_allocations TO ozzyl_g16_bill_poster;
GRANT UPDATE(paid_minor,status,delivery_stage,updated_at) ON public.invoices TO ozzyl_g16_bill_poster;
CREATE POLICY agent2_funded_original_g10_insert
 ON public.g10_exchange_allocations FOR INSERT TO ozzyl_g16_bill_poster
 WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
-- Original 103 deferred cash split checks even the zero-CASH case.
-- The original NOLOGIN poster may READ only its scoped G10 split witness,
-- never insert a cash payout/link or impersonate a cash drawer executor.
GRANT SELECT ON public.g10_exchange_cash_refund_links TO ozzyl_g16_bill_poster;
-- The original funded G10 103 deferred validator rechecks OWNER membership.
-- Memberships carries no RLS; this is READ-ONLY to the existing NOLOGIN
-- original poster. The authenticated actor is separately asserted by G16.
GRANT SELECT ON public.memberships TO ozzyl_g16_bill_poster;
CREATE POLICY agent2_funded_g10_cash_link_read
 ON public.g10_exchange_cash_refund_links FOR SELECT TO ozzyl_g16_bill_poster
 USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);

-- Exact original approved header policy successor.
CREATE OR REPLACE FUNCTION public.agent2_warranty_return_header_guard()
 RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $g$
BEGIN
 IF NEW.warranty_exchange_claim_id IS NOT NULL AND
   (current_user<>'ozzyl_g16_bill_poster' OR session_user<>'ozzyl_app'
     OR NEW.refund_minor<>GREATEST(0,(
       SELECT i.paid_minor-(i.total_minor-NEW.credit_minor)
       FROM public.invoices i
       WHERE i.shop_id=NEW.shop_id AND i.id=NEW.invoice_id))
     OR NOT EXISTS(SELECT 1 FROM public.warranty_claims c
       JOIN public.invoice_lines l ON l.shop_id=c.shop_id AND l.id=c.serial_invoice_line_id
       WHERE c.shop_id=NEW.shop_id AND c.id=NEW.warranty_exchange_claim_id
         AND c.status='REPLACEMENT_APPROVED' AND l.invoice_id=NEW.invoice_id
         AND c.serial_unit_id IS NOT NULL)
     OR EXISTS(SELECT 1 FROM public.invoice_order_partial_returns hist
       WHERE hist.shop_id=NEW.shop_id AND hist.invoice_id=NEW.invoice_id)
     OR EXISTS(SELECT 1 FROM public.refund_records hist
       WHERE hist.shop_id=NEW.shop_id AND hist.invoice_id=NEW.invoice_id))
 THEN RAISE EXCEPTION 'G16_WARRANTY_RETURN_HEADER_WRITER_REQUIRED' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $g$;

-- Surgical original writer refinement: only one owner/claim-backed G10 receipt.
CREATE OR REPLACE FUNCTION public.g16_apply_original_partial_return(
 p_shop uuid,p_invoice uuid,p_return uuid,p_actor uuid,p_session text,p_epoch bigint,p_shift uuid,p_items jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE i record; r record; l record; p record; s record; c record; f record; x jsonb;
 old_credit numeric; old_refund numeric; gross numeric; allocated numeric:=0; line_net numeric; line_credit numeric;
 prior_qty numeric; prior_unhanded numeric; prior_received numeric; prior_credit numeric;
 qty numeric; unhanded numeric; received numeric; factor numeric; rel bigint; restore bigint;
 total_credit numeric:=0; remaining numeric:=0; physical bigint; reserved bigint; transit bigint; claimed bigint;
 release_id uuid; move_id uuid; effects jsonb:='[]'; branch uuid; v_serial boolean; v_cross boolean;
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_PRINCIPAL_DENIED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,'OWNER',true);
 PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop AND mode='ACTIVE' AND epoch=p_epoch FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_EPOCH_CHANGED' USING ERRCODE='42501'; END IF;
 SELECT * INTO i FROM public.invoices WHERE shop_id=p_shop AND id=p_invoice FOR UPDATE;
 IF NOT FOUND OR NOT i.tracked_order OR i.status<>'POSTED' OR i.issue_branch_id IS NULL OR i.total_minor<=0
 THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_INVOICE_INVALID' USING ERRCODE='23514'; END IF;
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
  SELECT *,xmin::text AS xid INTO f FROM public.refund_records WHERE shop_id=p_shop AND invoice_id=p_invoice AND partial_return_id=p_return;
  IF NOT FOUND OR f.xid<>pg_current_xact_id()::text OR f.actor_user_id<>p_actor OR f.original_cashier_user_id<>i.cashier_user_id
   OR f.amount_minor<>r.refund_minor OR f.refund_branch_id IS NULL OR NOT(
      f.method IN('CASH','MANUAL_BANK','MANUAL_MOBILE') OR
      (f.method='EXCHANGE_CREDIT' AND r.warranty_exchange_claim_id IS NOT NULL
        AND f.xid=pg_current_xact_id()::text AND r.xid=pg_current_xact_id()::text
        AND f.refund_branch_id=i.issue_branch_id
        AND f.amount_minor=GREATEST(0,i.paid_minor-(i.total_minor-r.credit_minor))
        AND NOT EXISTS(SELECT 1 FROM public.refund_records h WHERE h.shop_id=p_shop
          AND h.invoice_id=p_invoice AND h.id<>f.id)))
  THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_REFUND_INVALID' USING ERRCODE='23514'; END IF;
  PERFORM public.g16_lock_active_branch(p_shop,f.refund_branch_id,p_actor,'OWNER');
  IF (f.method='CASH' AND (p_shift IS NULL OR NOT EXISTS(SELECT 1 FROM public.cash_shifts WHERE shop_id=p_shop AND id=p_shift AND branch_id=f.refund_branch_id AND status='OPEN')))
   OR (f.method<>'CASH' AND p_shift IS NOT NULL) THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_SHIFT_INVALID' USING ERRCODE='23514'; END IF;
 ELSIF p_shift IS NOT NULL OR EXISTS(SELECT 1 FROM public.refund_records WHERE shop_id=p_shop AND partial_return_id=p_return)
 THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_REFUND_INVALID' USING ERRCODE='23514'; END IF;
 SELECT COALESCE(sum(total_minor),0) INTO gross FROM public.invoice_lines WHERE shop_id=p_shop AND invoice_id=p_invoice;
 IF gross<=0 OR gross-i.discount_minor<>i.total_minor THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_TOTAL_INVALID' USING ERRCODE='23514'; END IF;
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
  line_net:=CASE WHEN l.rn=l.n THEN i.total_minor-allocated ELSE floor(l.total_minor::numeric*i.total_minor/gross) END;
  allocated:=allocated+line_net;
  SELECT COALESCE(sum(quantity),0),COALESCE(sum(unhanded_quantity),0),COALESCE(sum(received_quantity),0),COALESCE(sum(credit_minor),0)
  INTO prior_qty,prior_unhanded,prior_received,prior_credit FROM public.invoice_order_partial_return_lines
  WHERE shop_id=p_shop AND invoice_id=p_invoice AND invoice_line_id=l.id;
  IF prior_credit<>floor(line_net*prior_qty/l.quantity) OR prior_qty<>prior_unhanded+prior_received
   OR prior_received>l.delivered_quantity OR prior_unhanded+l.delivered_quantity>l.quantity
   OR l.reserved_pieces<>(l.quantity-l.delivered_quantity-prior_unhanded)*factor
  THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_PRIOR_LINE_INVALID' USING ERRCODE='23514'; END IF;
  SELECT e INTO x FROM jsonb_array_elements(p_items) e WHERE e->>'invoiceLineId'=l.id::text;
  IF NOT FOUND THEN remaining:=remaining+l.quantity-prior_qty; CONTINUE; END IF;
  qty:=(x->>'quantity')::numeric; unhanded:=(x->>'unhandedQuantity')::numeric;received:=(x->>'receivedQuantity')::numeric;
  IF qty IS NULL OR unhanded IS NULL OR received IS NULL OR qty<=0 OR unhanded<0 OR received<0 OR qty<>unhanded+received
   OR prior_qty+qty>l.quantity OR prior_received+received>l.delivered_quantity OR prior_unhanded+unhanded+l.delivered_quantity>l.quantity
   OR unhanded*factor<>trunc(unhanded*factor) OR received*factor<>trunc(received*factor)
   OR (received>0 AND (x->>'returnLocationId' IS DISTINCT FROM l.source_location_id::text OR x->'inspected' IS DISTINCT FROM 'true'::jsonb OR jsonb_typeof(x->'restockable') IS DISTINCT FROM 'boolean'))
   OR (received=0 AND x->'restockable' IS DISTINCT FROM 'false'::jsonb)
   OR x->>'originalSaleMovementId' IS NOT NULL
  THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_RECEIPT_INVALID' USING ERRCODE='23514'; END IF;
  line_credit:=floor(line_net*(prior_qty+qty)/l.quantity)-prior_credit;
  IF line_credit IS DISTINCT FROM (x->>'creditMinor')::numeric THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_CREDIT_INVALID' USING ERRCODE='23514'; END IF;
  SELECT * INTO p FROM public.catalog_products WHERE shop_id=p_shop AND id=l.product_id;
  IF NOT FOUND OR NOT p.active OR NOT p.track_stock OR p.unit_code<>'PCS'
    OR (NOT EXISTS(SELECT 1 FROM public.electronics_product_profiles WHERE shop_id=p_shop AND product_id=p.id AND serial_tracking_enabled)
        AND EXISTS(SELECT 1 FROM public.electronics_serial_units WHERE shop_id=p_shop AND product_id=p.id))
    OR EXISTS(SELECT 1 FROM public.pharmacy_product_controls WHERE shop_id=p_shop AND product_id=p.id)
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
  INSERT INTO public.invoice_order_partial_return_lines(shop_id,partial_return_id,invoice_id,invoice_line_id,quantity,unhanded_quantity,received_quantity,released_pieces,restocked_pieces,credit_minor,inspected,restockable)
  VALUES(p_shop,p_return,p_invoice,l.id,qty,unhanded,received,rel,restore,line_credit,received>0,restore>0);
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
   INSERT INTO public.stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason,invoice_line_id,order_partial_return_id,location_id)
   VALUES(p_shop,p.id,p_actor,'RETURN',restore,p.stock_on_hand,p.stock_on_hand+restore,'Original inspected partial return',l.id,p_return,l.source_location_id) RETURNING id INTO move_id;
   INSERT INTO public.location_stock_events(shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id)
   VALUES(p_shop,l.source_location_id,p.id,'RETURN',move_id,s.physical_base,restore,s.physical_base+restore,s.reserved_base-rel,0,s.reserved_base-rel,p_actor);
  END IF;
  IF v_serial THEN
    PERFORM public.g16_apply_exact_serial_partial_return(p_shop,p_invoice,p_return,l.id,p_actor,x);
   END IF;
   effects:=effects||jsonb_build_array(jsonb_build_object('invoiceLineId',l.id,'releasedPieces',rel,'restockedPieces',restore,'returnedQuantity',x->>'quantity','receivedQuantity',x->>'receivedQuantity','creditMinor',line_credit::text));
  total_credit:=total_credit+line_credit;remaining:=remaining+l.quantity-prior_qty-qty;
 END LOOP;
 IF total_credit<>r.credit_minor OR allocated<>i.total_minor OR jsonb_array_length(effects)<>jsonb_array_length(p_items)
 OR (remaining=0 AND (old_credit+r.credit_minor<>i.total_minor OR old_refund+r.refund_minor<>i.paid_minor))
 THEN RAISE EXCEPTION 'G16_PARTIAL_RETURN_RECONCILIATION_INVALID' USING ERRCODE='23514'; END IF;
 RETURN jsonb_build_object('effects',effects,'allReturned',remaining=0);
END $$;

-- Preserve original exact serial protection.
CREATE OR REPLACE FUNCTION public.g16_serial_open_claim_return_guard()
 RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $g$
DECLARE v_open boolean;
BEGIN
 IF OLD.state='DELIVERED' AND NEW.state IN('RETURN_QUARANTINE','RETURN_NONSTOCK')
 AND EXISTS(SELECT 1 FROM public.g16_shop_authority a
  WHERE a.shop_id=OLD.shop_id AND a.mode='ACTIVE') THEN
  SELECT EXISTS(SELECT 1 FROM public.warranty_claims c
   WHERE c.shop_id=OLD.shop_id AND c.serial_unit_id=OLD.id
   AND c.serial_invoice_line_id=OLD.invoice_line_id
   AND c.status IN('OPEN','IN_REPAIR','REPLACEMENT_APPROVED')) INTO v_open;
  IF v_open AND NOT(
     NEW.state='RETURN_NONSTOCK' AND session_user='ozzyl_app'
     AND current_user='ozzyl_g16_bill_poster'
     AND NOT EXISTS(SELECT 1 FROM public.warranty_claims c
       WHERE c.shop_id=OLD.shop_id AND c.serial_unit_id=OLD.id
       AND c.serial_invoice_line_id=OLD.invoice_line_id AND c.status IN('OPEN','IN_REPAIR'))
     AND EXISTS(SELECT 1 FROM public.warranty_claims c
       JOIN public.invoice_order_partial_returns r
         ON r.shop_id=c.shop_id AND r.warranty_exchange_claim_id=c.id
       JOIN public.invoice_order_partial_return_lines l
         ON l.shop_id=r.shop_id AND l.partial_return_id=r.id
         AND l.invoice_id=r.invoice_id AND l.invoice_line_id=c.serial_invoice_line_id
       JOIN public.electronics_serial_partial_return_units u
         ON u.shop_id=l.shop_id AND u.partial_return_id=r.id
         AND u.invoice_line_id=l.invoice_line_id AND u.unit_id=OLD.id
       WHERE c.shop_id=OLD.shop_id AND c.serial_unit_id=OLD.id
         AND c.serial_invoice_line_id=OLD.invoice_line_id
         AND c.status='REPLACEMENT_APPROVED'
         AND r.refund_minor=GREATEST(0,(
           SELECT i.paid_minor-(i.total_minor-r.credit_minor)
           FROM public.invoices i WHERE i.shop_id=r.shop_id AND i.id=r.invoice_id))
         AND r.actor_user_id=u.actor_user_id
         AND l.quantity=1 AND l.received_quantity=1 AND l.unhanded_quantity=0
         AND l.inspected AND NOT l.restockable AND l.restocked_pieces=0
         AND u.action='RECEIVED' AND u.container_id IS NULL
         AND r.xmin::text=pg_current_xact_id()::text
         AND l.xmin::text=pg_current_xact_id()::text
         AND u.xmin::text=pg_current_xact_id()::text))
  THEN RAISE EXCEPTION 'G16_SERIAL_OPEN_WARRANTY_CLAIM' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $g$;

-- Preserve original physical writer, add real paid-backed refund source.
CREATE OR REPLACE FUNCTION public.g16_apply_approved_warranty_nonstock_return(
 p_shop uuid,p_claim uuid,p_old_unit uuid,p_new_unit uuid,
 p_original_location uuid,p_new_location uuid,p_actor uuid,p_session text,
 p_epoch bigint,p_credit_minor bigint,p_reason text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public AS $g$
DECLARE v_proof jsonb;v_line uuid;v_invoice uuid;v_serial text;
 v_id uuid;v_result jsonb;v_refund_minor bigint;v_refund_id uuid;
 v_cashier uuid;v_branch uuid;
BEGIN
 IF session_user<>'ozzyl_app'
    OR p_shop IS DISTINCT FROM NULLIF(current_setting('app.shop_id',true),'')::uuid
    OR p_credit_minor NOT BETWEEN 1 AND 9007199254740991
    OR length(btrim(COALESCE(p_reason,''))) NOT BETWEEN 12 AND 300
 THEN RAISE EXCEPTION 'G16_WARRANTY_NONSTOCK_PRINCIPAL_DENIED' USING ERRCODE='42501'; END IF;
 SELECT public.g16_warranty_exchange_lock_sources(p_shop,p_claim,p_old_unit,p_new_unit,
   p_original_location,p_new_location,p_actor,p_session,p_epoch) INTO v_proof;
 SELECT l.id,l.invoice_id,u.serial_key INTO v_line,v_invoice,v_serial
 FROM public.warranty_claims c JOIN public.invoice_lines l
   ON l.shop_id=c.shop_id AND l.id=c.serial_invoice_line_id
 JOIN public.electronics_serial_units u ON u.shop_id=c.shop_id AND u.id=c.serial_unit_id
 WHERE c.shop_id=p_shop AND c.id=p_claim AND c.serial_unit_id=p_old_unit
   AND u.state='DELIVERED' AND l.source_location_id=p_original_location;
 IF NOT FOUND OR v_invoice::text<>v_proof->>'originalInvoiceId'
 THEN RAISE EXCEPTION 'G16_WARRANTY_ORIGINAL_RECEIPT_CHANGED' USING ERRCODE='23514'; END IF;
 SELECT GREATEST(0,i.paid_minor-(i.total_minor-p_credit_minor))::bigint,
   i.cashier_user_id,i.issue_branch_id
 INTO v_refund_minor,v_cashier,v_branch
 FROM public.invoices i WHERE i.shop_id=p_shop AND i.id=v_invoice
   AND i.status='POSTED' AND i.tracked_order FOR UPDATE;
 IF NOT FOUND OR v_refund_minor<0 OR v_branch IS NULL
    OR EXISTS(SELECT 1 FROM public.invoice_order_partial_returns old
      WHERE old.shop_id=p_shop AND old.invoice_id=v_invoice)
    OR EXISTS(SELECT 1 FROM public.refund_records old
      WHERE old.shop_id=p_shop AND old.invoice_id=v_invoice)
 THEN RAISE EXCEPTION 'G16_WARRANTY_FUNDED_ORIGINAL_MONEY_CHANGED' USING ERRCODE='23514'; END IF;
 INSERT INTO public.invoice_order_partial_returns AS r
   (shop_id,invoice_id,actor_user_id,credit_minor,refund_minor,reason,warranty_exchange_claim_id)
 VALUES(p_shop,v_invoice,p_actor,p_credit_minor,v_refund_minor,p_reason,p_claim)
 RETURNING r.id INTO v_id;
 IF v_refund_minor>0 THEN
   -- Canonical original G10 refund source, NOT physical cash/bank payout.
   INSERT INTO public.refund_records(
     shop_id,invoice_id,actor_user_id,original_cashier_user_id,
     partial_return_id,amount_minor,method,reason,reference,refund_branch_id)
   VALUES(p_shop,v_invoice,p_actor,v_cashier,v_id,v_refund_minor,
     'EXCHANGE_CREDIT',p_reason,'WARRANTY-G10-'||p_claim::text,v_branch)
   RETURNING id INTO v_refund_id;
 END IF;
 SELECT public.g16_apply_original_partial_return(
   p_shop,v_invoice,v_id,p_actor,p_session,p_epoch,NULL,
   jsonb_build_array(jsonb_build_object(
     'invoiceLineId',v_line,'quantity','1','unhandedQuantity','0',
     'receivedQuantity','1','returnLocationId',p_original_location,
     'inspected',true,'restockable',false,'creditMinor',p_credit_minor::text,
     'serialNumbers',jsonb_build_array(v_serial),'releaseSerialNumbers','[]'::jsonb)))
 INTO v_result;
 IF v_result IS NULL OR jsonb_array_length(v_result->'effects')<>1
    OR NOT EXISTS(SELECT 1 FROM public.electronics_serial_units u
      WHERE u.shop_id=p_shop AND u.id=p_old_unit AND u.state='RETURN_NONSTOCK'
      AND u.invoice_line_id=v_line)
 THEN RAISE EXCEPTION 'G16_WARRANTY_ORIGINAL_RETURN_UNPROVEN' USING ERRCODE='23514'; END IF;
 IF v_result->>'allReturned'='true' AND v_refund_minor=0 THEN
   UPDATE public.invoices SET status='REFUNDED',
     delivery_stage='CANCELLED',updated_at=clock_timestamp()
   WHERE shop_id=p_shop AND id=v_invoice AND status='POSTED';
   IF NOT FOUND THEN RAISE EXCEPTION 'G16_WARRANTY_ORIGINAL_FULL_RETURN_STATUS_RACE' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN jsonb_build_object('returnId',v_id,'originalInvoiceId',v_invoice,
   'claimId',p_claim,'originalUnitId',p_old_unit,
   'sourceLockProof',v_proof,'originalReturnEffects',v_result,
   'originalRefundId',v_refund_id,'paidBackedMinor',v_refund_minor,
   'postingAllowed',false,'commitUncertified',true);
END $g$;


-- Only the original NOLOGIN G16 poster may cause internal-money receipts in
-- the caller's app session. `SET ROLE` cannot forge this current_user since
-- app is not a member. The dedicated G10 LOGIN continues to work unchanged.
CREATE OR REPLACE FUNCTION public.g10_assert_exchange_writer()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
SET search_path=pg_catalog,public AS $g10$
DECLARE v_claim_ready boolean:=false;
BEGIN
 IF NEW.method<>'EXCHANGE_CREDIT' THEN RETURN NEW; END IF;
 IF session_user<>'ozzyl_app' AND
    (SELECT NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole
     FROM pg_roles WHERE rolname=session_user) AND
    pg_has_role(session_user,'ozzyl_exchange_writer','USAGE')
 THEN RETURN NEW; END IF;
 IF session_user='ozzyl_app' AND current_user='ozzyl_g16_bill_poster'
    AND NEW.shop_id IS NOT DISTINCT FROM
         NULLIF(current_setting('app.shop_id',true),'')::uuid
    AND NEW.amount_minor BETWEEN 1 AND 9007199254740991
 THEN
  IF TG_TABLE_NAME='refund_records' THEN
   -- Before the original protected physical function runs, the actual
   -- approved claim return header is fresh and its ONLY genuine previously
   -- collected paid-backed surplus is recorded as an INTERNAL source.
   SELECT EXISTS(SELECT 1
    FROM public.invoice_order_partial_returns r
    JOIN public.warranty_claims c ON c.shop_id=r.shop_id AND c.id=r.warranty_exchange_claim_id
    JOIN public.invoice_lines l ON l.shop_id=c.shop_id AND l.id=c.serial_invoice_line_id
    JOIN public.invoices i ON i.shop_id=l.shop_id AND i.id=l.invoice_id
    WHERE r.shop_id=NEW.shop_id AND r.id=NEW.partial_return_id
      AND r.invoice_id=NEW.invoice_id AND r.actor_user_id=NEW.actor_user_id
      AND r.warranty_exchange_claim_id IS NOT NULL
      AND r.xmin::text=pg_current_xact_id()::text
      AND c.status='REPLACEMENT_APPROVED' AND c.serial_unit_id IS NOT NULL
      AND l.invoice_id=r.invoice_id AND i.status='POSTED' AND i.tracked_order
      AND i.issue_branch_id=NEW.refund_branch_id
      AND i.cashier_user_id=NEW.original_cashier_user_id
      AND r.refund_minor=NEW.amount_minor
      AND NEW.amount_minor=GREATEST(0,i.paid_minor-(i.total_minor-r.credit_minor))
      AND (SELECT count(*) FROM public.invoice_order_partial_returns older
        WHERE older.shop_id=r.shop_id AND older.invoice_id=r.invoice_id)=1
      AND NOT EXISTS(SELECT 1 FROM public.refund_records older
        WHERE older.shop_id=r.shop_id AND older.invoice_id=r.invoice_id))
    INTO v_claim_ready;
  ELSIF TG_TABLE_NAME='invoice_payments' THEN
   -- Payment follows actual new invoice, exact replacement GRN serial,
   -- genuine original RETURNED and matching earlier claim-bound refund.
   SELECT EXISTS(SELECT 1 FROM public.invoice_order_partial_returns r
     JOIN public.warranty_claims c ON c.shop_id=r.shop_id AND c.id=r.warranty_exchange_claim_id
     JOIN public.refund_records f ON f.shop_id=r.shop_id AND f.partial_return_id=r.id
       AND f.invoice_id=r.invoice_id AND f.method='EXCHANGE_CREDIT'
     JOIN public.invoices old_i ON old_i.shop_id=r.shop_id AND old_i.id=r.invoice_id
     JOIN public.invoices new_i ON new_i.shop_id=r.shop_id
       AND new_i.id=NEW.invoice_id AND new_i.id<>old_i.id
     JOIN public.invoice_lines nl ON nl.shop_id=new_i.shop_id AND nl.invoice_id=new_i.id
     JOIN public.electronics_serial_units nu ON nu.shop_id=nl.shop_id
       AND nu.invoice_line_id=nl.id AND nu.state='DELIVERED'
     JOIN public.electronics_serial_events ne ON ne.shop_id=nu.shop_id
       AND ne.unit_id=nu.id AND ne.event_type='DELIVERED'
       AND ne.invoice_line_id=nl.id
     JOIN public.electronics_serial_warranties w ON w.shop_id=nu.shop_id
       AND w.unit_id=nu.id AND w.invoice_line_id=nl.id
     WHERE r.shop_id=NEW.shop_id AND r.xmin::text=pg_current_xact_id()::text
       AND c.status='REPLACEMENT_APPROVED' AND c.serial_unit_id<>nu.id
       AND old_i.status IN('POSTED','REFUNDED')
       AND new_i.status='POSTED' AND new_i.tracked_order
       AND new_i.xmin::text=pg_current_xact_id()::text
       AND old_i.issue_branch_id=new_i.issue_branch_id
       AND NEW.received_by=r.actor_user_id
       AND NEW.collected_branch_id=new_i.issue_branch_id
       AND NEW.amount_minor=f.amount_minor
       AND NEW.amount_minor=r.refund_minor
       AND NEW.amount_minor<=new_i.total_minor
       AND f.xmin::text=pg_current_xact_id()::text
       AND ne.xmin::text=pg_current_xact_id()::text
       AND w.xmin::text=pg_current_xact_id()::text
       AND NOT EXISTS(SELECT 1 FROM public.g10_exchange_allocations old_a
         WHERE old_a.shop_id=r.shop_id AND old_a.original_return_id=r.id))
    INTO v_claim_ready;
  END IF;
 END IF;
 IF v_claim_ready IS DISTINCT FROM TRUE
 THEN RAISE EXCEPTION 'G10_EXCHANGE_EXECUTOR_REQUIRED' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $g10$;

-- The canonical original G10 allocation trigger executes as the app login
-- at outer COMMIT. The issuer's SECURITY DEFINER role is no longer active by
-- then. The only narrowly acceptable claim exception is a fresh all-in-one
-- RETURN+REFUND+PAYMENT+G10 allocation+RESOLVED original receipt in this XID.
-- Keep ALL original 079/103 and funded 102-103 amount/role checks after it.
CREATE OR REPLACE FUNCTION public.g10_assert_exchange_allocation()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
SET search_path=pg_catalog,public AS $g10$
DECLARE
  v_refund public.refund_records%ROWTYPE;
  v_payment public.invoice_payments%ROWTYPE;
  v_source public.invoice_order_partial_returns%ROWTYPE;
  v_original public.invoices%ROWTYPE;
  v_replacement public.invoices%ROWTYPE;
  v_cash bigint;
  v_count bigint;
  v_total bigint;
BEGIN
  IF NOT (
    session_user<>'ozzyl_app'
    AND session_user=current_user
    AND (SELECT NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole
         FROM pg_roles WHERE rolname=session_user)
    AND pg_has_role(session_user,'ozzyl_exchange_writer','USAGE')
    OR (session_user='ozzyl_app' AND current_user='ozzyl_g16_bill_poster'
      AND NEW.shop_id IS NOT DISTINCT FROM
        NULLIF(current_setting('app.shop_id',true),'')::uuid
      AND EXISTS(SELECT 1 FROM public.invoice_order_partial_returns r
        JOIN public.warranty_claims c ON c.shop_id=r.shop_id
          AND c.id=r.warranty_exchange_claim_id
        JOIN public.warranty_claim_events e ON e.shop_id=c.shop_id AND e.claim_id=c.id
          AND e.status='RESOLVED'
          AND e.original_warranty_return_id=r.id
          AND e.replacement_warranty_invoice_id=NEW.replacement_invoice_id
        JOIN public.refund_records f ON f.shop_id=r.shop_id AND f.id=NEW.original_refund_id
          AND f.partial_return_id=r.id AND f.method='EXCHANGE_CREDIT'
        JOIN public.invoice_payments p ON p.shop_id=r.shop_id
          AND p.id=NEW.replacement_payment_id AND p.method='EXCHANGE_CREDIT'
        WHERE r.shop_id=NEW.shop_id AND r.id=NEW.original_return_id
          AND r.actor_user_id=NEW.actor_user_id
          AND c.status='RESOLVED' AND r.xmin::text=pg_current_xact_id()::text
          AND e.xmin::text=pg_current_xact_id()::text
          AND f.xmin::text=pg_current_xact_id()::text
          AND p.xmin::text=pg_current_xact_id()::text
          AND NEW.allocated_minor=r.refund_minor
          AND NEW.allocated_minor=f.amount_minor
          AND NEW.allocated_minor=p.amount_minor
          ))
  ) THEN RAISE EXCEPTION 'G10_EXCHANGE_EXECUTOR_REQUIRED' USING ERRCODE='42501'; END IF;
  SELECT * INTO v_refund FROM public.refund_records
    WHERE shop_id=NEW.shop_id AND id=NEW.original_refund_id;
  SELECT * INTO v_payment FROM public.invoice_payments
    WHERE shop_id=NEW.shop_id AND id=NEW.replacement_payment_id;
  SELECT * INTO v_source FROM public.invoice_order_partial_returns
    WHERE shop_id=NEW.shop_id AND id=NEW.original_return_id;
  SELECT * INTO v_original FROM public.invoices
    WHERE shop_id=NEW.shop_id AND id=NEW.original_invoice_id;
  SELECT * INTO v_replacement FROM public.invoices
    WHERE shop_id=NEW.shop_id AND id=NEW.replacement_invoice_id;
  SELECT COALESCE(SUM(physically_disbursed_minor),0)::bigint INTO v_cash
    FROM public.g10_exchange_cash_refund_links
    WHERE shop_id=NEW.shop_id AND allocation_id=NEW.id;
  SELECT COUNT(*)::bigint,COALESCE(SUM(amount_minor),0)::bigint
    INTO v_count,v_total FROM public.refund_records
    WHERE shop_id=NEW.shop_id AND partial_return_id=NEW.original_return_id;
  IF v_refund.id IS NULL OR v_payment.id IS NULL OR v_source.id IS NULL
     OR v_original.id IS NULL OR v_replacement.id IS NULL
     OR v_original.tracked_order IS DISTINCT FROM TRUE
     OR v_replacement.tracked_order IS DISTINCT FROM TRUE
     OR v_source.invoice_id<>NEW.original_invoice_id
     OR v_refund.invoice_id<>NEW.original_invoice_id
     OR v_refund.partial_return_id<>NEW.original_return_id
     OR v_refund.method<>'EXCHANGE_CREDIT'
     OR v_payment.invoice_id<>NEW.replacement_invoice_id
     OR v_payment.method<>'EXCHANGE_CREDIT'
     OR v_refund.amount_minor<>NEW.allocated_minor
     OR v_payment.amount_minor<>NEW.allocated_minor
     OR v_count<>(CASE WHEN v_cash>0 THEN 2 ELSE 1 END)
     OR v_total<>v_source.refund_minor
     OR v_total<>NEW.allocated_minor+v_cash
  THEN RAISE EXCEPTION 'G10_ALLOCATION_EVIDENCE_MISMATCH' USING ERRCODE='23514'; END IF;
  -- Existing full-paid / physical CASH split rules are unchanged.
  IF v_source.credit_minor=NEW.allocated_minor+v_cash THEN
    RETURN NEW;
  END IF;

  -- First funded physical return with strictly positive paid backing. Unpaid
  -- principal is released by the canonical return event, never paid out.
  -- Preserve all original 103 pairing and cash payout proof requirements.
  IF v_source.actor_user_id<>NEW.actor_user_id
     OR v_original.paid_minor<=0 OR v_original.paid_minor>=v_original.total_minor
     OR v_source.credit_minor>v_original.total_minor
     OR v_source.refund_minor<>v_original.paid_minor-(v_original.total_minor-v_source.credit_minor)
     OR v_source.refund_minor<=0
     OR (v_source.credit_minor=v_original.total_minor AND
         (v_original.status<>'REFUNDED' OR v_original.delivery_stage<>'CANCELLED'))
     OR (v_source.credit_minor<v_original.total_minor AND
         (v_original.status<>'POSTED' OR v_original.delivery_stage<>'FULFILLED'))
     OR v_replacement.status<>'POSTED'
     OR v_replacement.total_minor<NEW.allocated_minor
     OR v_replacement.paid_minor<NEW.allocated_minor
     OR v_replacement.paid_minor>v_replacement.total_minor
     OR NOT EXISTS(SELECT 1 FROM public.memberships m
       WHERE m.shop_id=NEW.shop_id AND m.user_id=NEW.actor_user_id
         AND m.role='OWNER' AND m.active AND m.invite_revoked_at IS NULL)
     OR (SELECT count(*) FROM public.invoice_lines l
          WHERE l.shop_id=NEW.shop_id AND l.invoice_id=NEW.original_invoice_id)<>1
     OR NOT EXISTS(
       SELECT 1 FROM public.invoice_lines l
       JOIN public.invoice_order_partial_return_lines r
         ON r.shop_id=l.shop_id AND r.invoice_id=l.invoice_id AND r.invoice_line_id=l.id
       WHERE l.shop_id=NEW.shop_id AND l.invoice_id=NEW.original_invoice_id
         AND r.partial_return_id=NEW.original_return_id AND l.requires_delivery
         AND l.product_id IS NOT NULL AND l.quantity=l.delivered_quantity
         AND l.total_minor-v_original.discount_minor=v_original.total_minor
         AND r.quantity>0 AND r.quantity<=l.quantity AND r.received_quantity=r.quantity
         AND r.unhanded_quantity=0 AND r.inspected
         AND r.credit_minor=v_source.credit_minor
         AND r.credit_minor=floor(v_original.total_minor::numeric*r.quantity/l.quantity))
     OR (SELECT count(*) FROM public.invoice_order_partial_returns r
          WHERE r.shop_id=NEW.shop_id AND r.invoice_id=NEW.original_invoice_id)<>1
     OR EXISTS(SELECT 1 FROM public.invoice_order_returns r
          WHERE r.shop_id=NEW.shop_id AND r.invoice_id=NEW.original_invoice_id)
     OR (SELECT count(*) FROM public.refund_records r
          WHERE r.shop_id=NEW.shop_id AND r.invoice_id=NEW.original_invoice_id)<>v_count
     OR (SELECT COALESCE(SUM(p.amount_minor),0) FROM public.invoice_payments p
          WHERE p.shop_id=NEW.shop_id AND p.invoice_id=NEW.original_invoice_id)
          <>v_original.paid_minor
     OR (SELECT COALESCE(SUM(p.amount_minor),0) FROM public.invoice_payments p
          WHERE p.shop_id=NEW.shop_id AND p.invoice_id=NEW.replacement_invoice_id)
          <>v_replacement.paid_minor
     OR NOT EXISTS(
       SELECT 1 FROM public.showroom_emi_plans p
       JOIN public.showroom_emi_events e ON e.shop_id=p.shop_id AND e.plan_id=p.id
         AND e.invoice_id=p.invoice_id AND e.action='CANCELLED'
       WHERE p.shop_id=NEW.shop_id AND p.invoice_id=NEW.original_invoice_id
         AND p.status='CANCELLED' AND p.cancelled_by=NEW.actor_user_id
         AND e.actor_user_id=NEW.actor_user_id
         AND e.xmin=pg_current_xact_id()::xid)
     OR EXISTS(SELECT 1 FROM public.showroom_emi_plans p
       WHERE p.shop_id=NEW.shop_id AND p.invoice_id=NEW.original_invoice_id
         AND p.status='ACTIVE')
     OR (v_replacement.paid_minor<v_replacement.total_minor AND NOT EXISTS(
       SELECT 1 FROM public.showroom_emi_plans p
       JOIN public.showroom_emi_events e ON e.shop_id=p.shop_id AND e.plan_id=p.id
         AND e.invoice_id=p.invoice_id AND e.action='CREATED'
       WHERE p.shop_id=NEW.shop_id AND p.invoice_id=NEW.replacement_invoice_id
         AND p.status='ACTIVE' AND p.current_revision=1 AND p.created_by=NEW.actor_user_id
         AND p.original_total_minor=v_replacement.total_minor
         AND p.original_paid_minor=v_replacement.paid_minor
         AND p.original_principal_minor=v_replacement.total_minor-v_replacement.paid_minor
         AND e.actor_user_id=NEW.actor_user_id AND e.xmin=pg_current_xact_id()::xid))
  THEN RAISE EXCEPTION 'G10_FUNDED_RETURN_EVIDENCE_MISMATCH' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END; $g10$;


-- Original already-protected G16 payment allocation is still the only
-- customer source evidence: allow a noncash refund ONLY when a genuine G10
-- pair and exact original claim return exist in the same PostgreSQL XID.
CREATE OR REPLACE FUNCTION public.g16_tracked_refund_allocation_complete_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
SET search_path=pg_catalog,public AS $src$
DECLARE linked numeric;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.g16_shop_authority
   WHERE shop_id=NEW.shop_id AND mode='ACTIVE')
 OR NOT EXISTS(SELECT 1 FROM public.invoices
   WHERE shop_id=NEW.shop_id AND id=NEW.invoice_id AND tracked_order)
 THEN RETURN NULL; END IF;
 IF NEW.method='EXCHANGE_CREDIT' THEN
  IF NOT EXISTS(SELECT 1 FROM public.g10_exchange_allocations g
     JOIN public.invoice_order_partial_returns r ON r.shop_id=g.shop_id
       AND r.id=g.original_return_id AND r.invoice_id=g.original_invoice_id
     JOIN public.warranty_claims c ON c.shop_id=r.shop_id
       AND c.id=r.warranty_exchange_claim_id
     JOIN public.warranty_claim_events e ON e.shop_id=c.shop_id AND e.claim_id=c.id
       AND e.status='RESOLVED' AND e.original_warranty_return_id=r.id
     WHERE g.shop_id=NEW.shop_id AND g.original_refund_id=NEW.id
       AND g.original_invoice_id=NEW.invoice_id
       AND g.original_return_id=NEW.partial_return_id
       AND g.allocated_minor=NEW.amount_minor AND r.refund_minor=NEW.amount_minor
       AND r.xmin::text=pg_current_xact_id()::text
       AND e.xmin::text=pg_current_xact_id()::text
       AND g.xmin::text=pg_current_xact_id()::text)
  THEN RAISE EXCEPTION 'G16_TRACKED_FUNDED_EXCHANGE_SOURCE_REQUIRED' USING ERRCODE='23514'; END IF;
 ELSIF NEW.method NOT IN('CASH','MANUAL_BANK','MANUAL_MOBILE')
 THEN RAISE EXCEPTION 'G16_TRACKED_REFUND_ALLOCATION_METHOD_INVALID' USING ERRCODE='23514'; END IF;
 SELECT COALESCE(sum(a.amount_minor::numeric),0) INTO linked
 FROM public.g16_refund_payment_allocations a
 JOIN public.invoice_payments p ON p.shop_id=a.shop_id AND p.id=a.payment_id
   AND p.invoice_id=NEW.invoice_id AND p.method IN('CASH','MANUAL_BANK','MANUAL_MOBILE')
 WHERE a.shop_id=NEW.shop_id AND a.invoice_id=NEW.invoice_id AND a.refund_id=NEW.id;
 IF linked<>NEW.amount_minor THEN
   RAISE EXCEPTION 'G16_TRACKED_REFUND_ALLOCATION_REQUIRED' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $src$;

-- A single authorized same-PoolClient G10 internal offset. Original new
-- invoice_payment + original `invoices.paid_minor` + 079 G10 allocation are
-- written together, or all roll back. NO cash drawer/bank refund is minted.
-- This is NOT used for DOWNGRADE with actual cash payout; Agent3/A00 must
-- supply the original 038 physical payout executor and 103 split proof.
CREATE FUNCTION public.g16_post_funded_claim_original_g10_pair(
 p_shop uuid,p_claim uuid,p_return uuid,p_new_invoice uuid,
 p_actor uuid,p_session text,p_epoch bigint
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public AS $pair$
DECLARE ret record;prev record;oldinv record;replacement record;
 v_paid bigint;v_refund uuid;v_payment uuid;v_alloc uuid;
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM
   NULLIF(current_setting('app.shop_id',true),'')::uuid
 THEN RAISE EXCEPTION 'G16_FUNDED_G10_ORIGINAL_PRINCIPAL_REQUIRED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,'OWNER',true);
 PERFORM 1 FROM public.g16_shop_authority
   WHERE shop_id=p_shop AND mode='ACTIVE' AND epoch=p_epoch FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_FUNDED_G10_ORIGINAL_EPOCH_CHANGED' USING ERRCODE='42501'; END IF;
 SELECT r.*,r.xmin::text AS xid INTO ret FROM public.invoice_order_partial_returns r
 WHERE r.shop_id=p_shop AND r.id=p_return AND r.warranty_exchange_claim_id=p_claim
   AND r.actor_user_id=p_actor AND r.refund_minor>0 AND r.credit_minor>=r.refund_minor;
 IF NOT FOUND OR ret.xid IS DISTINCT FROM pg_current_xact_id()::text
 THEN RAISE EXCEPTION 'G16_FUNDED_G10_ORIGINAL_RETURN_REQUIRED' USING ERRCODE='23514'; END IF;
 SELECT i.* INTO oldinv FROM public.invoices i
 WHERE i.shop_id=p_shop AND i.id=ret.invoice_id AND i.tracked_order
   AND i.status IN('POSTED','REFUNDED') FOR UPDATE;
 SELECT i.*,i.xmin::text AS xid INTO replacement FROM public.invoices i
 WHERE i.shop_id=p_shop AND i.id=p_new_invoice AND i.status='POSTED'
   AND i.tracked_order AND i.id<>ret.invoice_id FOR UPDATE;
 IF oldinv.id IS NULL OR replacement.id IS NULL
   OR replacement.xid IS DISTINCT FROM pg_current_xact_id()::text
   OR oldinv.issue_branch_id IS DISTINCT FROM replacement.issue_branch_id
   OR replacement.total_minor<ret.refund_minor
   OR replacement.paid_minor<>0
   OR NOT EXISTS(SELECT 1 FROM public.warranty_claims c
      JOIN public.invoice_lines l ON l.shop_id=c.shop_id AND l.id=c.serial_invoice_line_id
      WHERE c.shop_id=p_shop AND c.id=p_claim
        AND c.status='REPLACEMENT_APPROVED' AND c.serial_unit_id IS NOT NULL
        AND l.invoice_id=ret.invoice_id)
   OR NOT EXISTS(SELECT 1 FROM public.electronics_serial_partial_return_units u
      JOIN public.electronics_serial_units s ON s.shop_id=u.shop_id AND s.id=u.unit_id
      WHERE u.shop_id=p_shop AND u.partial_return_id=p_return
        AND u.action='RECEIVED' AND s.state='RETURN_NONSTOCK'
        AND u.xmin::text=pg_current_xact_id()::text)
   OR NOT EXISTS(SELECT 1 FROM public.invoice_lines l
      JOIN public.electronics_serial_units u ON u.shop_id=l.shop_id AND u.invoice_line_id=l.id
      JOIN public.electronics_serial_events e ON e.shop_id=u.shop_id
        AND e.unit_id=u.id AND e.event_type='DELIVERED' AND e.invoice_line_id=l.id
      WHERE l.shop_id=p_shop AND l.invoice_id=p_new_invoice
        AND u.state='DELIVERED' AND e.xmin::text=pg_current_xact_id()::text)
 THEN RAISE EXCEPTION 'G16_FUNDED_G10_ORIGINAL_REPLACEMENT_REQUIRED' USING ERRCODE='23514'; END IF;
 v_paid:=GREATEST(0,oldinv.paid_minor-(oldinv.total_minor-ret.credit_minor));
 IF v_paid<=0 OR v_paid<>ret.refund_minor OR v_paid>replacement.total_minor
    OR oldinv.paid_minor<>(SELECT COALESCE(sum(p.amount_minor),0)
       FROM public.invoice_payments p WHERE p.shop_id=p_shop AND p.invoice_id=oldinv.id)
    OR EXISTS(SELECT 1 FROM public.g10_exchange_allocations g
       WHERE g.shop_id=p_shop AND (g.original_invoice_id=oldinv.id
          OR g.replacement_invoice_id=p_new_invoice))
 THEN RAISE EXCEPTION 'G16_FUNDED_G10_ORIGINAL_SOURCE_UNSAFE' USING ERRCODE='23514'; END IF;
 SELECT f.id INTO v_refund FROM public.refund_records f
 WHERE f.shop_id=p_shop AND f.invoice_id=oldinv.id AND f.partial_return_id=p_return
   AND f.method='EXCHANGE_CREDIT' AND f.amount_minor=v_paid
   AND f.refund_branch_id=oldinv.issue_branch_id
   AND f.actor_user_id=p_actor AND f.xmin::text=pg_current_xact_id()::text;
 IF NOT FOUND OR (SELECT count(*) FROM public.refund_records
      WHERE shop_id=p_shop AND invoice_id=oldinv.id)<>1
 THEN RAISE EXCEPTION 'G16_FUNDED_G10_ORIGINAL_REFUND_SOURCE_REQUIRED' USING ERRCODE='23514'; END IF;
 INSERT INTO public.invoice_payments(
   shop_id,invoice_id,method,amount_minor,received_on,
   received_at,received_by,reference,collected_branch_id)
 VALUES(p_shop,p_new_invoice,'EXCHANGE_CREDIT',v_paid,
   (clock_timestamp() AT TIME ZONE 'Asia/Dhaka')::date,
   clock_timestamp(),p_actor,'WARRANTY-G10-'||p_claim::text,
   replacement.issue_branch_id)
 RETURNING id INTO v_payment;
 UPDATE public.invoices SET paid_minor=paid_minor+v_paid,
    updated_at=clock_timestamp()
 WHERE shop_id=p_shop AND id=p_new_invoice AND status='POSTED'
   AND paid_minor=0 AND total_minor>=v_paid;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_FUNDED_G10_ORIGINAL_PAYMENT_RACE' USING ERRCODE='23514'; END IF;
 INSERT INTO public.g10_exchange_allocations(
   shop_id,original_invoice_id,original_return_id,original_refund_id,
   replacement_invoice_id,replacement_payment_id,actor_user_id,allocated_minor)
 VALUES(p_shop,oldinv.id,p_return,v_refund,p_new_invoice,v_payment,p_actor,v_paid)
 RETURNING id INTO v_alloc;
 RETURN jsonb_build_object('claimId',p_claim,'returnId',p_return,
   'originalInvoiceId',oldinv.id,'replacementInvoiceId',p_new_invoice,
   'originalRefundId',v_refund,'replacementPaymentId',v_payment,
   'originalInternalAllocationId',v_alloc,'internalCreditMinor',v_paid,
   'postingAllowed',false,'commitCertified',false);
END $pair$;
ALTER FUNCTION public.g16_post_funded_claim_original_g10_pair(
 uuid,uuid,uuid,uuid,uuid,text,bigint) OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.g16_post_funded_claim_original_g10_pair(
 uuid,uuid,uuid,uuid,uuid,text,bigint) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
GRANT EXECUTE ON FUNCTION public.g16_post_funded_claim_original_g10_pair(
 uuid,uuid,uuid,uuid,uuid,text,bigint) TO ozzyl_app;

-- Exactly one original FULL returned invoice is marked REFUNDED only after
-- Agent3's actual original paid-source attribution and our canonical G10 pair.
-- This preserves the original source allocator's original POSTED read phase,
-- and the original 079/103 deferred G10 check's final REFUNDED invariant.
CREATE FUNCTION public.g16_finalize_funded_claim_original_invoice(
 p_shop uuid,p_claim uuid,p_return uuid,p_actor uuid,p_session text,p_epoch bigint
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public AS $fin$
DECLARE v_source record;v_original record;v_refund uuid;
BEGIN
 IF session_user<>'ozzyl_app' OR p_shop IS DISTINCT FROM
    NULLIF(current_setting('app.shop_id',true),'')::uuid
 THEN RAISE EXCEPTION 'G16_FUNDED_FINALIZE_ORIGINAL_PRINCIPAL_REQUIRED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,'OWNER',true);
 PERFORM 1 FROM public.g16_shop_authority WHERE shop_id=p_shop
   AND mode='ACTIVE' AND epoch=p_epoch FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_FUNDED_FINALIZE_AUTHORITY_CHANGED' USING ERRCODE='42501'; END IF;
 SELECT r.*,r.xmin::text AS xid INTO v_source
 FROM public.invoice_order_partial_returns r
 JOIN public.warranty_claims c ON c.shop_id=r.shop_id AND c.id=r.warranty_exchange_claim_id
 WHERE r.shop_id=p_shop AND r.id=p_return AND r.warranty_exchange_claim_id=p_claim
   AND r.actor_user_id=p_actor AND c.status='REPLACEMENT_APPROVED'
   AND r.refund_minor>0;
 IF NOT FOUND OR v_source.xid IS DISTINCT FROM pg_current_xact_id()::text
 THEN RAISE EXCEPTION 'G16_FUNDED_FINALIZE_ORIGINAL_RECEIPT_REQUIRED' USING ERRCODE='23514'; END IF;
 SELECT i.* INTO v_original FROM public.invoices i
 WHERE i.shop_id=p_shop AND i.id=v_source.invoice_id
   AND i.status='POSTED' AND i.tracked_order FOR UPDATE;
 IF NOT FOUND OR v_source.credit_minor<>v_original.total_minor
   OR v_source.refund_minor<>v_original.paid_minor
   OR (SELECT count(*) FROM public.invoice_order_partial_return_lines l
       WHERE l.shop_id=p_shop AND l.partial_return_id=p_return AND l.quantity=l.received_quantity)<>1
   OR (SELECT count(*) FROM public.invoice_order_partial_returns r
       WHERE r.shop_id=p_shop AND r.invoice_id=v_original.id)<>1
   OR NOT EXISTS(SELECT 1 FROM public.electronics_serial_partial_return_units q
       JOIN public.electronics_serial_units s ON s.shop_id=q.shop_id AND s.id=q.unit_id
       WHERE q.shop_id=p_shop AND q.partial_return_id=p_return
         AND q.action='RECEIVED' AND s.state='RETURN_NONSTOCK'
         AND q.xmin::text=pg_current_xact_id()::text)
 THEN RAISE EXCEPTION 'G16_FUNDED_FINALIZE_NOT_FULL_RETURN' USING ERRCODE='23514'; END IF;
 SELECT f.id INTO v_refund FROM public.refund_records f
 WHERE f.shop_id=p_shop AND f.invoice_id=v_original.id AND f.partial_return_id=p_return
   AND f.method='EXCHANGE_CREDIT' AND f.amount_minor=v_source.refund_minor
   AND f.xmin::text=pg_current_xact_id()::text;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.g10_exchange_allocations a
     JOIN public.invoice_payments p ON p.shop_id=a.shop_id AND p.id=a.replacement_payment_id
     WHERE a.shop_id=p_shop AND a.original_invoice_id=v_original.id
       AND a.original_return_id=p_return AND a.original_refund_id=v_refund
       AND a.allocated_minor=v_source.refund_minor
       AND a.actor_user_id=p_actor AND a.xmin::text=pg_current_xact_id()::text
       AND p.method='EXCHANGE_CREDIT' AND p.amount_minor=a.allocated_minor
       AND p.xmin::text=pg_current_xact_id()::text)
 THEN RAISE EXCEPTION 'G16_FUNDED_FINALIZE_ORIGINAL_G10_SOURCE_REQUIRED' USING ERRCODE='23514'; END IF;
 -- After status becomes REFUNDED, the actual original Agent3 paid source
 -- allocator checks this original full-return invoice. Its genuine original
 -- G16 mandatory deferred allocation fence guarantees exact source
 -- attribution at COMMIT, not merely at this intermediate step.
 UPDATE public.invoices SET status='REFUNDED',delivery_stage='CANCELLED',
   updated_at=clock_timestamp() WHERE shop_id=p_shop AND id=v_original.id
   AND status='POSTED';
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_FUNDED_FINALIZE_INVOICE_RACE' USING ERRCODE='23514'; END IF;
 RETURN v_original.id;
END $fin$;
ALTER FUNCTION public.g16_finalize_funded_claim_original_invoice(
 uuid,uuid,uuid,uuid,text,bigint) OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.g16_finalize_funded_claim_original_invoice(
 uuid,uuid,uuid,uuid,text,bigint) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
GRANT EXECUTE ON FUNCTION public.g16_finalize_funded_claim_original_invoice(
 uuid,uuid,uuid,uuid,text,bigint) TO ozzyl_app;

-- Existing claim resolution now accepts ORIGINAL fully refunded invoice,
-- only when the exact same-xid G10 receipt and original EMI CANCELLED are
-- verified by the unchanged remainder of its original protected body.
CREATE OR REPLACE FUNCTION public.g16_resolve_atomic_warranty_exchange(
 p_shop uuid,p_claim uuid,p_return uuid,p_replacement_invoice uuid,
 p_replacement_unit uuid,p_actor uuid,p_session text,p_epoch bigint,
 p_key text,p_note text,p_customer_agreed boolean
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public AS $resolve$
DECLARE c record; old_inv record;new_inv record;r record;a record;
 v_old_invoice uuid; v_old_unit uuid; v_new_line uuid;
 v_old_due numeric;v_new_due numeric;v_original_credit numeric;
 v_old_paid numeric;v_refund numeric;v_return_refund numeric;v_new_paid numeric;
 v_old_plans int;v_new_plans int;v_event uuid;
 v_zero_backed boolean:=false;v_allocation_id uuid;v_internal_credit bigint:=0;
BEGIN
 IF session_user<>'ozzyl_app'
    OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
    OR p_key IS NULL OR p_key !~ '^[A-Za-z0-9_-]{16,100}$'
    OR p_note IS NULL OR length(btrim(p_note)) NOT BETWEEN 12 AND 300
    OR p_claim IS NULL OR p_return IS NULL OR p_replacement_invoice IS NULL
    OR p_replacement_unit IS NULL OR p_epoch IS NULL
    OR p_customer_agreed IS NULL
 THEN RAISE EXCEPTION 'G16_WARRANTY_RESOLUTION_ORIGINAL_PRINCIPAL_REQUIRED'
   USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,'OWNER',true);
 PERFORM 1 FROM public.g16_shop_authority
   WHERE shop_id=p_shop AND mode='ACTIVE' AND epoch=p_epoch FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_WARRANTY_RESOLUTION_EPOCH_CHANGED' USING ERRCODE='42501'; END IF;
 SELECT i.id INTO v_old_invoice FROM public.invoice_order_partial_returns ret
   JOIN public.invoices i ON i.shop_id=ret.shop_id AND i.id=ret.invoice_id
   WHERE ret.shop_id=p_shop AND ret.id=p_return
     AND ret.warranty_exchange_claim_id=p_claim;
 IF NOT FOUND OR v_old_invoice=p_replacement_invoice
 THEN RAISE EXCEPTION 'G16_WARRANTY_RESOLUTION_ORIGINAL_RECEIPT_MISSING' USING ERRCODE='23514'; END IF;
 -- All canonical invoice/EMI writers lock original before replacement.
 SELECT * INTO old_inv FROM public.invoices WHERE shop_id=p_shop
   AND id=v_old_invoice AND status IN('POSTED','REFUNDED') AND tracked_order FOR UPDATE;
 SELECT *,xmin::text AS xid INTO new_inv FROM public.invoices WHERE shop_id=p_shop
   AND id=p_replacement_invoice AND status='POSTED' AND tracked_order FOR UPDATE;
 IF old_inv.id IS NULL OR new_inv.id IS NULL
   OR new_inv.xid IS DISTINCT FROM pg_current_xact_id()::text
   OR old_inv.issue_branch_id IS DISTINCT FROM new_inv.issue_branch_id
 THEN RAISE EXCEPTION 'G16_WARRANTY_RESOLUTION_ORIGINAL_INVOICE_MISMATCH' USING ERRCODE='23514'; END IF;
 SELECT * INTO c FROM public.warranty_claims
   WHERE shop_id=p_shop AND id=p_claim FOR UPDATE;
 SELECT *,xmin::text AS xid INTO r FROM public.invoice_order_partial_returns
   WHERE shop_id=p_shop AND id=p_return AND invoice_id=v_old_invoice;
 IF c.id IS NULL OR c.status<>'REPLACEMENT_APPROVED'
    OR r.id IS NULL OR r.actor_user_id<>p_actor
    OR r.xid IS DISTINCT FROM pg_current_xact_id()::text
    OR c.serial_unit_id IS NULL
    OR NOT EXISTS(SELECT 1 FROM public.invoice_lines old_line
      WHERE old_line.shop_id=p_shop AND old_line.id=c.serial_invoice_line_id
        AND old_line.invoice_id=v_old_invoice)
    OR NOT EXISTS(SELECT 1 FROM public.electronics_serial_units ou
      JOIN public.electronics_serial_events ev ON ev.shop_id=ou.shop_id
        AND ev.unit_id=ou.id AND ev.event_type='RETURNED'
      WHERE ou.shop_id=p_shop AND ou.id=c.serial_unit_id
        AND ou.state='RETURN_NONSTOCK' AND ou.invoice_line_id=c.serial_invoice_line_id
        AND ev.order_partial_return_id=p_return
        AND ev.xmin::text=pg_current_xact_id()::text)
 THEN RAISE EXCEPTION 'G16_WARRANTY_RESOLUTION_ORIGINAL_PHYSICAL_MISSING' USING ERRCODE='23514'; END IF;
 SELECT l.id INTO v_new_line FROM public.invoice_lines l
   JOIN public.electronics_serial_units u ON u.shop_id=l.shop_id AND u.invoice_line_id=l.id
   WHERE l.shop_id=p_shop AND l.invoice_id=p_replacement_invoice
     AND u.id=p_replacement_unit AND u.id<>c.serial_unit_id AND u.state='DELIVERED'
     AND l.source_location_id IS NOT NULL;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.electronics_serial_events ev
      WHERE ev.shop_id=p_shop AND ev.unit_id=p_replacement_unit
        AND ev.invoice_line_id=v_new_line AND ev.event_type='DELIVERED'
        AND ev.xmin::text=pg_current_xact_id()::text)
    OR NOT EXISTS(SELECT 1 FROM public.electronics_serial_warranties w
      WHERE w.shop_id=p_shop AND w.unit_id=p_replacement_unit
        AND w.invoice_line_id=v_new_line AND w.started_at IS NOT NULL
        AND w.xmin::text=pg_current_xact_id()::text)
 THEN RAISE EXCEPTION 'G16_WARRANTY_RESOLUTION_NEW_DELIVERY_MISSING' USING ERRCODE='23514'; END IF;
 -- A different product/price requires explicit owner-attested substitute
 -- consent; a replaced exact product does not implicitly gain that consent.
 IF NOT EXISTS(SELECT 1 FROM public.invoice_lines orig
     JOIN public.invoice_lines repl ON repl.shop_id=orig.shop_id
       AND repl.id=v_new_line
     WHERE orig.shop_id=p_shop AND orig.id=c.serial_invoice_line_id
       AND (orig.product_id=repl.product_id OR p_customer_agreed=true))
 THEN RAISE EXCEPTION 'G16_WARRANTY_REPLACEMENT_SUBSTITUTE_CONSENT_REQUIRED'
   USING ERRCODE='23514'; END IF;
 -- Existing original G10 ledger has the ONLY valid internal credit pairing.
 -- No transferred installment or counterfeit bank/cash payment is accepted.
 SELECT alloc.id,alloc.allocated_minor,f.id AS refund_id,p.id AS payment_id
 INTO a FROM public.g10_exchange_allocations alloc
 JOIN public.refund_records f ON f.shop_id=alloc.shop_id AND f.id=alloc.original_refund_id
 JOIN public.invoice_payments p ON p.shop_id=alloc.shop_id AND p.id=alloc.replacement_payment_id
 WHERE alloc.shop_id=p_shop AND alloc.original_invoice_id=v_old_invoice
   AND alloc.original_return_id=p_return AND alloc.replacement_invoice_id=p_replacement_invoice
   AND alloc.actor_user_id=p_actor
   AND alloc.xmin::text=pg_current_xact_id()::text
   AND f.invoice_id=v_old_invoice AND f.partial_return_id=p_return
   AND f.method='EXCHANGE_CREDIT' AND f.amount_minor=alloc.allocated_minor
   AND f.xmin::text=pg_current_xact_id()::text
   AND p.invoice_id=p_replacement_invoice AND p.method='EXCHANGE_CREDIT'
   AND p.amount_minor=alloc.allocated_minor
   AND p.xmin::text=pg_current_xact_id()::text;
 IF NOT FOUND THEN
   -- Genuine zero-paid-backed exchange: original money already remains
   -- against the still-owned portion; no internal credit/refund is permitted.
   -- No phantom G10 allocation and no waiver of unpaid old invoice debt.
   SELECT r.refund_minor=0 AND
     NOT EXISTS(SELECT 1 FROM public.refund_records f
       WHERE f.shop_id=p_shop AND f.invoice_id=v_old_invoice) AND
     NOT EXISTS(SELECT 1 FROM public.g10_exchange_allocations x
       WHERE x.shop_id=p_shop AND
         (x.original_invoice_id=v_old_invoice OR
          x.replacement_invoice_id=p_replacement_invoice)) AND
     old_inv.paid_minor <= old_inv.total_minor-COALESCE((
       SELECT SUM(ret.credit_minor) FROM public.invoice_order_partial_returns ret
       WHERE ret.shop_id=p_shop AND ret.invoice_id=v_old_invoice),0)
    INTO v_zero_backed;
   IF NOT v_zero_backed THEN
     RAISE EXCEPTION 'G16_WARRANTY_RESOLUTION_G10_INTERNAL_PAIR_REQUIRED'
       USING ERRCODE='23514'; END IF;
 ELSE
   IF a.allocated_minor<=0 OR a.allocated_minor>r.credit_minor THEN
     RAISE EXCEPTION 'G16_WARRANTY_RESOLUTION_G10_INTERNAL_PAIR_REQUIRED'
       USING ERRCODE='23514'; END IF;
   v_allocation_id:=a.id;
   v_internal_credit:=a.allocated_minor;
 END IF;
 SELECT COALESCE(sum(amount_minor),0) INTO v_refund FROM public.refund_records
   WHERE shop_id=p_shop AND invoice_id=v_old_invoice;
 SELECT COALESCE(sum(amount_minor),0) INTO v_return_refund FROM public.refund_records
   WHERE shop_id=p_shop AND invoice_id=v_old_invoice AND partial_return_id=p_return;
 SELECT COALESCE(sum(credit_minor),0) INTO v_original_credit FROM public.invoice_order_partial_returns
   WHERE shop_id=p_shop AND invoice_id=v_old_invoice;
 SELECT COALESCE(sum(amount_minor),0) INTO v_old_paid FROM public.invoice_payments
   WHERE shop_id=p_shop AND invoice_id=v_old_invoice;
 SELECT COALESCE(sum(amount_minor),0) INTO v_new_paid FROM public.invoice_payments
   WHERE shop_id=p_shop AND invoice_id=p_replacement_invoice;
 v_old_due:=old_inv.total_minor-v_original_credit-old_inv.paid_minor+v_refund;
 v_new_due:=new_inv.total_minor-new_inv.paid_minor;
 IF v_return_refund<>r.refund_minor OR v_old_paid<>old_inv.paid_minor OR v_new_paid<>new_inv.paid_minor
    OR v_old_due<0 OR v_new_due<0 OR v_refund>v_old_paid
    OR (SELECT count(*) FROM public.refund_records f WHERE f.shop_id=p_shop
      AND f.invoice_id=v_old_invoice AND f.partial_return_id=p_return
      AND f.amount_minor<>(SELECT COALESCE(sum(al.amount_minor),0)
        FROM public.g16_refund_payment_allocations al
        WHERE al.shop_id=f.shop_id AND al.refund_id=f.id))>0
 THEN RAISE EXCEPTION 'G16_WARRANTY_RESOLUTION_ORIGINAL_MONEY_UNSAFE' USING ERRCODE='23514'; END IF;
 -- Real external bank refund is RECORDED ONLY, not proof of settlement.
 -- Without independent cash payout/provider confirmation it cannot close a
 -- certified downgrade exchange; fail closed instead of asserting delivery.
 IF EXISTS(SELECT 1 FROM public.refund_records f
   WHERE f.shop_id=p_shop AND f.invoice_id=v_old_invoice AND f.partial_return_id=p_return
     AND f.method IN('MANUAL_BANK','MANUAL_MOBILE'))
 THEN RAISE EXCEPTION 'G16_WARRANTY_EXTERNAL_REFUND_SETTLEMENT_EVIDENCE_PENDING' USING ERRCODE='23514'; END IF;
 SELECT count(*) INTO v_old_plans FROM public.showroom_emi_plans
   WHERE shop_id=p_shop AND invoice_id=v_old_invoice;
 IF v_old_plans>1 THEN RAISE EXCEPTION 'G16_WARRANTY_ORIGINAL_EMI_MULTIPLE_PLANS' USING ERRCODE='23514'; END IF;
 IF v_old_plans=1 AND NOT EXISTS(SELECT 1 FROM public.showroom_emi_plans pl
   JOIN public.showroom_emi_events e ON e.shop_id=pl.shop_id
     AND e.plan_id=pl.id AND e.invoice_id=v_old_invoice
   WHERE pl.shop_id=p_shop AND pl.invoice_id=v_old_invoice
     AND e.actor_user_id=p_actor AND e.xmin::text=pg_current_xact_id()::text
     AND ((v_old_due=0 AND pl.status='CANCELLED' AND e.action='CANCELLED')
       OR (v_old_due>0 AND pl.status='ACTIVE' AND e.action='RESCHEDULED')))
 THEN RAISE EXCEPTION 'G16_WARRANTY_ORIGINAL_SIGNED_EMI_REQUIRED' USING ERRCODE='23514'; END IF;
 SELECT count(*) INTO v_new_plans FROM public.showroom_emi_plans
   WHERE shop_id=p_shop AND invoice_id=p_replacement_invoice;
 IF v_new_plans>1 OR (v_new_due>0 AND NOT EXISTS(
   SELECT 1 FROM public.showroom_emi_plans pl
   JOIN public.showroom_emi_events e ON e.shop_id=pl.shop_id
     AND e.plan_id=pl.id AND e.invoice_id=p_replacement_invoice
   WHERE pl.shop_id=p_shop AND pl.invoice_id=p_replacement_invoice
     AND pl.status='ACTIVE' AND e.actor_user_id=p_actor
     AND e.action='CREATED' AND e.xmin::text=pg_current_xact_id()::text))
 THEN RAISE EXCEPTION 'G16_WARRANTY_REPLACEMENT_SIGNED_EMI_REQUIRED' USING ERRCODE='23514'; END IF;
 UPDATE public.warranty_claims SET status='RESOLVED',updated_at=clock_timestamp()
   WHERE shop_id=p_shop AND id=p_claim AND status='REPLACEMENT_APPROVED';
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_WARRANTY_RESOLUTION_RACE' USING ERRCODE='23514'; END IF;
 INSERT INTO public.warranty_claim_events
   (shop_id,claim_id,status,note,actor_user_id,command_key,
    original_warranty_return_id,replacement_warranty_invoice_id,
    replacement_warranty_serial_unit_id,customer_agreed_substitute)
 VALUES(p_shop,p_claim,'RESOLVED',btrim(p_note),p_actor,p_key,
   p_return,p_replacement_invoice,p_replacement_unit,p_customer_agreed)
 RETURNING id INTO v_event;
 INSERT INTO public.audit_events(shop_id,user_id,action,target_id,detail)
 VALUES(p_shop,p_actor,'WARRANTY_EXCHANGE_ORIGINAL_RESOLVED',p_claim,
   jsonb_build_object('oldInvoiceId',v_old_invoice,
     'returnId',p_return,'replacementInvoiceId',p_replacement_invoice,
     'replacementUnitId',p_replacement_unit,'internalCreditMinor',v_internal_credit,
     'originalRemainingDueMinor',v_old_due,'replacementRemainingDueMinor',v_new_due,
     'allocationId',v_allocation_id,'resolutionEventId',v_event));
 RETURN jsonb_build_object('claimId',p_claim,'eventId',v_event,
   'originalInvoiceId',v_old_invoice,'replacementInvoiceId',p_replacement_invoice,
   'originalReturnId',p_return,'allocationId',v_allocation_id,
   'originalDueMinor',v_old_due,'replacementDueMinor',v_new_due,
   'originalWarrantyResolvedInOpenTransaction',true,
   'commitVerified',false);
END $resolve$;
