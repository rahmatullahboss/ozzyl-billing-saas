-- AGENT 3 ORIGINAL FINANCE SOURCE AUTHORITY: QA_ONLY / UNNUMBERED / NOT ADMITTED.
-- Requires original G16 payment-allocation and Agent 2 warranty return/claim schema.
-- This is a NARROW ORIGINAL-LEDGER receipt writer, NOT a G10 issuer,
-- payment collection, actual refund, change to the original bill writer,
-- or production authorization.
--
-- The surrounding approved ONE-PoolClient transaction must already have
-- written the original claim-scoped return, actual G10 internal refund/payment
-- pair and allocation, signed original/replacement EMI, and, for a cash
-- downgrade, the ORIGINAL 038 cash_refund_payouts/drawer receipt. This
-- routine allocates a refund to real previously collected original payment
-- rows exactly once. It cannot manufacture or settle a refund.
DO $preflight$
BEGIN
  IF to_regrole('ozzyl_g16_refund_allocation_writer') IS NULL
    OR to_regclass('public.g16_refund_payment_allocations') IS NULL
    OR to_regclass('public.g10_exchange_allocations') IS NULL
    OR NOT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.invoice_order_partial_returns'::regclass
      AND attname='warranty_exchange_claim_id' AND NOT attisdropped)
  THEN RAISE EXCEPTION 'AGENT3_FUNDED_ORIGINAL_SOURCES_NOT_READY'; END IF;
END $preflight$;

GRANT SELECT ON public.warranty_claims,public.g10_exchange_allocations,
 public.cash_refund_payouts,public.cash_drawer_events,
 public.g10_exchange_cash_refund_links,
 public.invoice_order_partial_return_lines,
 public.electronics_serial_partial_return_units,public.electronics_serial_units,
 public.electronics_serial_events,public.electronics_serial_warranties,
 public.stock_movements,public.cogs_stock_events,public.invoice_lines
 TO ozzyl_g16_refund_allocation_writer;
-- Original allocation writer can READ only its own G10 reference; it cannot
-- INSERT a G10 credit/payment or change the restricted G10 executor's grants.
CREATE POLICY agent3_warranty_g10_original_source_read
 ON public.g10_exchange_allocations FOR SELECT TO ozzyl_g16_refund_allocation_writer
 USING (shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);

CREATE POLICY agent3_warranty_g10_cash_split_source_read
 ON public.g10_exchange_cash_refund_links FOR SELECT TO ozzyl_g16_refund_allocation_writer
 USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);

CREATE FUNCTION public.g16_allocate_original_warranty_paid_source(
 p_shop uuid,p_claim uuid,p_return uuid,p_refund uuid,
 p_actor uuid,p_session text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
 SET search_path=pg_catalog,public AS $money$
DECLARE
 inv RECORD;ret RECORD;source RECORD;pay RECORD;
 internal RECORD;cash RECORD;
 v_backed numeric;v_refund_total numeric;v_used numeric;
 v_available numeric;v_take numeric;v_left numeric;
 v_credits numeric;v_return_count int;v_replacement uuid;
 v_rows jsonb:='[]'::jsonb;
BEGIN
 IF session_user<>'ozzyl_app'
    OR p_shop IS DISTINCT FROM NULLIF(current_setting('app.shop_id',true),'')::uuid
    OR p_claim IS NULL OR p_return IS NULL OR p_refund IS NULL
 THEN RAISE EXCEPTION 'G16_WARRANTY_PAID_SOURCE_PRINCIPAL_REQUIRED' USING ERRCODE='42501'; END IF;
 PERFORM public.g16_assert_actor(p_shop,p_actor,p_session,'OWNER',true);
 PERFORM 1 FROM public.g16_shop_authority
   WHERE shop_id=p_shop AND mode='ACTIVE' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_WARRANTY_PAID_SOURCE_ACTIVE_REQUIRED' USING ERRCODE='42501'; END IF;

 SELECT r.*,r.xmin::text xid INTO ret
 FROM public.invoice_order_partial_returns r
 JOIN public.warranty_claims c ON c.shop_id=r.shop_id AND c.id=r.warranty_exchange_claim_id
 WHERE r.shop_id=p_shop AND r.id=p_return AND r.warranty_exchange_claim_id=p_claim
   AND r.actor_user_id=p_actor AND c.status IN('REPLACEMENT_APPROVED','RESOLVED')
   AND c.serial_invoice_line_id IN(SELECT l.invoice_line_id
     FROM public.invoice_order_partial_return_lines l
     WHERE l.shop_id=r.shop_id AND l.partial_return_id=r.id AND l.quantity=1
       AND l.received_quantity=1 AND l.unhanded_quantity=0
       AND l.inspected AND NOT l.restockable AND l.restocked_pieces=0);
 IF NOT FOUND OR ret.xid IS DISTINCT FROM pg_current_xact_id()::text
 THEN RAISE EXCEPTION 'G16_WARRANTY_PAID_SOURCE_ORIGINAL_RETURN_REQUIRED' USING ERRCODE='23514'; END IF;
 -- Original issued serial, original SALE/COGS and a fresh non-restockable
 -- physical handback must all exist. The finance bridge never writes stock.
 IF NOT EXISTS(
   SELECT 1 FROM public.warranty_claims claim
   JOIN public.electronics_serial_partial_return_units ru
     ON ru.shop_id=claim.shop_id AND ru.partial_return_id=p_return
     AND ru.invoice_line_id=claim.serial_invoice_line_id
     AND ru.unit_id=claim.serial_unit_id AND ru.action='RECEIVED'
   JOIN public.electronics_serial_units unit
     ON unit.shop_id=ru.shop_id AND unit.id=ru.unit_id
     AND unit.state='RETURN_NONSTOCK'
   JOIN public.electronics_serial_events ev
     ON ev.shop_id=ru.shop_id AND ev.unit_id=ru.unit_id
     AND ev.order_partial_return_id=p_return
     AND ev.event_type='RETURNED'
   JOIN public.stock_movements sale
     ON sale.shop_id=claim.shop_id
     AND sale.invoice_line_id=claim.serial_invoice_line_id
     AND sale.kind='SALE' AND sale.delta_pieces<0
   JOIN public.cogs_stock_events cost
     ON cost.shop_id=sale.shop_id AND cost.stock_movement_id=sale.id
     AND cost.kind='SALE' AND cost.cost_minor>=0
     AND cost.unknown_before=0 AND cost.unknown_after=0
     AND cost.unknown_reason IS NULL
     AND cost.asset_before-cost.asset_after=cost.cost_minor
   WHERE claim.shop_id=p_shop AND claim.id=p_claim
     AND claim.serial_unit_id IS NOT NULL
     AND ru.xmin::text=pg_current_xact_id()::text
     AND ev.xmin::text=pg_current_xact_id()::text
 )
 OR EXISTS(SELECT 1 FROM public.stock_movements phantom
   WHERE phantom.shop_id=p_shop
     AND phantom.order_partial_return_id=p_return
     AND phantom.kind IN('RETURN','REFUND','VOID'))
 THEN RAISE EXCEPTION 'G16_WARRANTY_PAID_SOURCE_PHYSICAL_COGS_MISSING'
   USING ERRCODE='23514'; END IF;
 SELECT * INTO inv FROM public.invoices
   WHERE shop_id=p_shop AND id=ret.invoice_id AND status IN('POSTED','REFUNDED') AND tracked_order
   FOR UPDATE;
 IF NOT FOUND OR inv.paid_minor<=0 OR inv.paid_minor>inv.total_minor
    OR (ret.credit_minor=inv.total_minor AND (inv.status<>'REFUNDED' OR inv.delivery_stage<>'CANCELLED'))
    OR (ret.credit_minor<inv.total_minor AND (inv.status<>'POSTED' OR inv.delivery_stage<>'FULFILLED'))
 THEN RAISE EXCEPTION 'G16_WARRANTY_PAID_SOURCE_ORIGINAL_INVOICE_INVALID' USING ERRCODE='23514'; END IF;

 -- Only the first approved original warranty exchange may consume backed
 -- original customer money. Never count unpaid principal as customer funds.
 SELECT count(*),COALESCE(sum(credit_minor),0)
 INTO v_return_count,v_credits FROM public.invoice_order_partial_returns
 WHERE shop_id=p_shop AND invoice_id=inv.id;
 IF v_return_count<>1 OR v_credits<>ret.credit_minor
   OR EXISTS(SELECT 1 FROM public.invoice_order_returns
     WHERE shop_id=p_shop AND invoice_id=inv.id)
   OR ret.credit_minor<=0 OR ret.credit_minor>inv.total_minor
   OR (SELECT COALESCE(sum(amount_minor),0) FROM public.invoice_payments
     WHERE shop_id=p_shop AND invoice_id=inv.id)<>inv.paid_minor
 THEN RAISE EXCEPTION 'G16_WARRANTY_PAID_SOURCE_HISTORICAL_INCONSISTENCY' USING ERRCODE='23514'; END IF;
 v_backed:=GREATEST(0,inv.paid_minor-(inv.total_minor-v_credits));
 IF v_backed<=0 OR ret.refund_minor<>v_backed
 THEN RAISE EXCEPTION 'G16_WARRANTY_PAID_SOURCE_ENTITLEMENT_MISMATCH' USING ERRCODE='23514'; END IF;

 SELECT r.*,r.xmin::text xid INTO source FROM public.refund_records r
 WHERE r.shop_id=p_shop AND r.id=p_refund AND r.invoice_id=inv.id
   AND r.partial_return_id=p_return AND r.actor_user_id=p_actor
   AND r.original_cashier_user_id=inv.cashier_user_id
   AND r.refund_branch_id=inv.issue_branch_id AND r.method IN('EXCHANGE_CREDIT','CASH');
 IF NOT FOUND OR source.xid IS DISTINCT FROM pg_current_xact_id()::text
    OR source.amount_minor<=0
    OR EXISTS(SELECT 1 FROM public.g16_refund_payment_allocations a
      WHERE a.shop_id=p_shop AND a.refund_id=p_refund)
 THEN RAISE EXCEPTION 'G16_WARRANTY_PAID_SOURCE_REFUND_INVALID' USING ERRCODE='23514'; END IF;

 -- Exactly one internal G10 offset, optional physically attested CASH surplus.
 -- The sum is the original paid-backed amount, never the returned list price.
 SELECT r.id,r.amount_minor INTO internal FROM public.refund_records r
 WHERE r.shop_id=p_shop AND r.invoice_id=inv.id AND r.partial_return_id=p_return
   AND r.method='EXCHANGE_CREDIT';
 SELECT r.id,r.amount_minor INTO cash FROM public.refund_records r
 WHERE r.shop_id=p_shop AND r.invoice_id=inv.id AND r.partial_return_id=p_return
   AND r.method='CASH';
 SELECT COALESCE(sum(amount_minor),0) INTO v_refund_total
 FROM public.refund_records WHERE shop_id=p_shop AND invoice_id=inv.id;
 IF internal.id IS NULL OR internal.amount_minor<=0
   OR v_refund_total<>v_backed
   OR (SELECT count(*) FROM public.refund_records
     WHERE shop_id=p_shop AND invoice_id=inv.id)<>(CASE WHEN cash.id IS NULL THEN 1 ELSE 2 END)
   OR NOT EXISTS(SELECT 1 FROM public.g10_exchange_allocations a
     JOIN public.refund_records r ON r.shop_id=a.shop_id AND r.id=a.original_refund_id
     JOIN public.invoice_payments p ON p.shop_id=a.shop_id AND p.id=a.replacement_payment_id
     WHERE a.shop_id=p_shop AND a.original_invoice_id=inv.id
       AND a.original_return_id=p_return AND a.original_refund_id=internal.id
       AND a.actor_user_id=p_actor AND a.allocated_minor=internal.amount_minor
       AND r.method='EXCHANGE_CREDIT' AND p.method='EXCHANGE_CREDIT'
       AND p.amount_minor=internal.amount_minor
       AND a.xmin::text=pg_current_xact_id()::text
       AND p.xmin::text=pg_current_xact_id()::text)
 THEN RAISE EXCEPTION 'G16_WARRANTY_PAID_SOURCE_G10_PAIR_REQUIRED' USING ERRCODE='23514'; END IF;
 SELECT a.replacement_invoice_id INTO v_replacement FROM public.g10_exchange_allocations a
 WHERE a.shop_id=p_shop AND a.original_invoice_id=inv.id
   AND a.original_return_id=p_return AND a.original_refund_id=internal.id
   AND a.actor_user_id=p_actor AND a.allocated_minor=internal.amount_minor
   AND a.xmin::text=pg_current_xact_id()::text;
 -- Only an actually delivered replacement from the canonical original stock
 -- SALE/COGS writer, with a newly issued serial warranty, qualifies to
 -- receive previously paid customer value. No unknown-cost replacement.
 IF v_replacement IS NULL OR NOT EXISTS(
   SELECT 1 FROM public.invoice_lines l
   JOIN public.stock_movements sale ON sale.shop_id=l.shop_id
     AND sale.invoice_line_id=l.id AND sale.kind='SALE'
     AND sale.delta_pieces=-1
   JOIN public.cogs_stock_events cost ON cost.shop_id=sale.shop_id
     AND cost.stock_movement_id=sale.id AND cost.kind='SALE'
     AND cost.unknown_before=0 AND cost.unknown_after=0
     AND cost.unknown_reason IS NULL AND cost.cost_minor>=0
     AND cost.asset_before-cost.asset_after=cost.cost_minor
   JOIN public.electronics_serial_units unit
     ON unit.shop_id=l.shop_id AND unit.invoice_line_id=l.id
     AND unit.state='DELIVERED'
   JOIN public.electronics_serial_events delivery
     ON delivery.shop_id=unit.shop_id AND delivery.unit_id=unit.id
     AND delivery.invoice_line_id=l.id AND delivery.event_type='DELIVERED'
     AND delivery.xmin::text=pg_current_xact_id()::text
   JOIN public.electronics_serial_warranties warranty
     ON warranty.shop_id=unit.shop_id AND warranty.unit_id=unit.id
     AND warranty.invoice_line_id=l.id AND warranty.started_at IS NOT NULL
     AND warranty.xmin::text=pg_current_xact_id()::text
   JOIN public.warranty_claims claim ON claim.shop_id=l.shop_id AND claim.id=p_claim
   WHERE l.shop_id=p_shop AND l.invoice_id=v_replacement
     AND l.quantity=1 AND l.delivered_quantity=1
     AND l.product_id=unit.product_id
     AND unit.id<>claim.serial_unit_id
     AND sale.xmin::text=pg_current_xact_id()::text
 )
 THEN RAISE EXCEPTION 'G16_WARRANTY_PAID_SOURCE_REPLACEMENT_COGS_UNPROVEN'
   USING ERRCODE='23514'; END IF;
 IF cash.id IS NOT NULL AND NOT EXISTS(
   SELECT 1 FROM public.cash_refund_payouts cp
   JOIN public.cash_drawer_events de ON de.shop_id=cp.shop_id AND de.id=cp.id
   JOIN public.g10_exchange_cash_refund_links link
     ON link.shop_id=cp.shop_id AND link.physical_payout_id=cp.id
   JOIN public.g10_exchange_allocations a
     ON a.shop_id=link.shop_id AND a.id=link.allocation_id
   WHERE cp.shop_id=p_shop AND cp.refund_record_id=cash.id
     AND cp.amount_minor=cash.amount_minor
     AND de.event_kind='CASH_REFUND' AND de.amount_minor=cash.amount_minor
     AND link.cash_refund_id=cash.id
     AND link.physically_disbursed_minor=cash.amount_minor
     AND a.original_return_id=p_return AND a.original_refund_id=internal.id
     AND cp.xmin::text=pg_current_xact_id()::text)
 THEN RAISE EXCEPTION 'G16_WARRANTY_PAID_SOURCE_PHYSICAL_CASH_NOT_PROVEN' USING ERRCODE='23514'; END IF;

 -- Existing payment/correction/return source is the only backing. Use oldest
 -- immutable original receipt first, never allocate the same source twice.
 v_left:=source.amount_minor;
 FOR pay IN SELECT p.* FROM public.invoice_payments p
   WHERE p.shop_id=p_shop AND p.invoice_id=inv.id AND p.amount_minor>0
     AND p.method IN('CASH','MANUAL_BANK','MANUAL_MOBILE')
     AND p.collected_branch_id IS NOT NULL AND p.received_at IS NOT NULL
     AND p.received_by IS NOT NULL
     AND p.received_at<=source.recorded_at
   -- Original invoice is already row-locked above. Payment receipts are immutable;
   -- allocation remains serialized by the original invoice and exact source constraints.
   ORDER BY p.received_at,p.id
 LOOP
   SELECT COALESCE(sum(a.amount_minor),0)
     +COALESCE((SELECT sum(-c.amount_minor) FROM public.invoice_payments c
       WHERE c.shop_id=p_shop AND c.invoice_id=inv.id AND c.amount_minor<0
         AND to_jsonb(c)->>'g16_correction_source_payment_id'=pay.id::text),0)
   INTO v_used FROM public.g16_refund_payment_allocations a
   WHERE a.shop_id=p_shop AND a.payment_id=pay.id;
   v_available:=pay.amount_minor-v_used;
   IF v_available<0 THEN
     RAISE EXCEPTION 'G16_WARRANTY_PAID_SOURCE_OVERDRAWN' USING ERRCODE='23514'; END IF;
   v_take:=LEAST(v_available,v_left);
   IF v_take>0 THEN
     INSERT INTO public.g16_refund_payment_allocations
       (shop_id,invoice_id,refund_id,payment_id,amount_minor,actor_user_id)
     VALUES(p_shop,inv.id,p_refund,pay.id,v_take,p_actor);
     v_rows:=v_rows||jsonb_build_array(
       jsonb_build_object('paymentId',pay.id,'amountMinor',v_take));
     v_left:=v_left-v_take;
   END IF;
   EXIT WHEN v_left=0;
 END LOOP;
 IF v_left<>0 OR (SELECT COALESCE(sum(a.amount_minor),0)
     FROM public.g16_refund_payment_allocations a
     WHERE a.shop_id=p_shop AND a.refund_id=p_refund)<>source.amount_minor
 THEN RAISE EXCEPTION 'G16_WARRANTY_PAID_SOURCE_UNFUNDED' USING ERRCODE='23514'; END IF;
 RETURN jsonb_build_object('claimId',p_claim,'originalReturnId',p_return,
   'refundId',p_refund,'allocatedMinor',source.amount_minor,
   'originalInvoiceId',inv.id,'sourcePayments',v_rows,
   'cashPayoutRecordVerified',cash.id IS NOT NULL,
   'providerSettlementVerified',false);
END $money$;
ALTER FUNCTION public.g16_allocate_original_warranty_paid_source(uuid,uuid,uuid,uuid,uuid,text)
 OWNER TO ozzyl_g16_refund_allocation_writer;
REVOKE ALL ON FUNCTION public.g16_allocate_original_warranty_paid_source(uuid,uuid,uuid,uuid,uuid,text)
 FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
GRANT EXECUTE ON FUNCTION public.g16_allocate_original_warranty_paid_source(uuid,uuid,uuid,uuid,uuid,text)
 TO ozzyl_app;
