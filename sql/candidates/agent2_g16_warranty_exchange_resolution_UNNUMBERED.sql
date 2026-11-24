-- AGENT 2 QA-ONLY OWNER-RESTRICTED ACTIVE WARRANTY COMPLETION PROPOSAL.
-- NOT ADMITTED. Depends on two earlier Agent2 unadmitted claim/source
-- candidates and on Agent3/A00's *genuine* same-transaction money authority.
-- Reuse original warranty_claims, warranty_claim_events, real G10 allocation,
-- original serial/warranty/EMI and original G16 payment/refund allocation.
-- This file does NOT add a money/stock ledger, reissue old serial, alter
-- old receipts, create a payment, or relax the G10 restricted LOGIN gate.
-- Exact original immutable resolution link for the zero-paid-backed case.
-- The original return has PK(id) but its composite tenant FK needs a
-- matching (shop_id,id) unique index; it never changes a source receipt.
CREATE UNIQUE INDEX agent2_original_return_tenant_id
 ON public.invoice_order_partial_returns(shop_id,id);
-- The resolution writer is the only actor allowed to populate these fields;
-- ordinary warranty status/repair events stay unchanged and read-only.
ALTER TABLE public.warranty_claim_events
 ADD COLUMN original_warranty_return_id uuid,
 ADD COLUMN replacement_warranty_invoice_id uuid,
 ADD COLUMN replacement_warranty_serial_unit_id uuid,
 ADD COLUMN customer_agreed_substitute boolean NOT NULL DEFAULT false,
 ADD CONSTRAINT agent2_warranty_resolution_link_all_or_none CHECK(
  (original_warranty_return_id IS NULL AND
   replacement_warranty_invoice_id IS NULL AND
   replacement_warranty_serial_unit_id IS NULL)
  OR
  (original_warranty_return_id IS NOT NULL AND
   replacement_warranty_invoice_id IS NOT NULL AND
   replacement_warranty_serial_unit_id IS NOT NULL AND status='RESOLVED')),
 ADD CONSTRAINT agent2_warranty_resolution_return_fk
  FOREIGN KEY(shop_id,original_warranty_return_id)
  REFERENCES public.invoice_order_partial_returns(shop_id,id),
 ADD CONSTRAINT agent2_warranty_resolution_invoice_fk
  FOREIGN KEY(shop_id,replacement_warranty_invoice_id)
  REFERENCES public.invoices(shop_id,id),
 ADD CONSTRAINT agent2_warranty_resolution_serial_fk
  FOREIGN KEY(shop_id,replacement_warranty_serial_unit_id)
  REFERENCES public.electronics_serial_units(shop_id,id);
CREATE UNIQUE INDEX agent2_warranty_original_claim_resolved_once
 ON public.warranty_claim_events(shop_id,claim_id)
 WHERE original_warranty_return_id IS NOT NULL;
CREATE FUNCTION public.agent2_warranty_exchange_resolution_link_guard()
 RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $g$
BEGIN
 IF NEW.original_warranty_return_id IS NOT NULL AND
   (session_user<>'ozzyl_app'
    OR current_user<>'ozzyl_g16_bill_poster'
    OR NEW.command_key IS NULL
    OR NOT EXISTS(SELECT 1 FROM public.warranty_claims c
      WHERE c.shop_id=NEW.shop_id AND c.id=NEW.claim_id
        AND c.status='RESOLVED' AND
        c.xmin::text=pg_current_xact_id()::text))
 THEN RAISE EXCEPTION 'G16_WARRANTY_RESOLUTION_LINK_RESTRICTED'
   USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $g$;
REVOKE ALL ON FUNCTION public.agent2_warranty_exchange_resolution_link_guard()
 FROM PUBLIC,ozzyl_app;
CREATE TRIGGER agent2_warranty_resolution_link_guard
 BEFORE INSERT ON public.warranty_claim_events
 FOR EACH ROW EXECUTE FUNCTION public.agent2_warranty_exchange_resolution_link_guard();

GRANT SELECT ON public.invoice_order_partial_returns,
 public.invoice_order_partial_return_lines,public.refund_records,
 public.invoice_payments,public.g16_refund_payment_allocations,
 public.showroom_emi_plans,public.showroom_emi_events,
 public.electronics_serial_events,public.electronics_serial_warranties,
 public.invoice_lines,public.invoices
 TO ozzyl_g16_bill_poster;
CREATE FUNCTION public.g16_resolve_atomic_warranty_exchange(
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
   AND id=v_old_invoice AND status='POSTED' AND tracked_order FOR UPDATE;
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
ALTER FUNCTION public.g16_resolve_atomic_warranty_exchange(
 uuid,uuid,uuid,uuid,uuid,uuid,text,bigint,text,text,boolean)
 OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.g16_resolve_atomic_warranty_exchange(
 uuid,uuid,uuid,uuid,uuid,uuid,text,bigint,text,text,boolean) FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
GRANT EXECUTE ON FUNCTION public.g16_resolve_atomic_warranty_exchange(
 uuid,uuid,uuid,uuid,uuid,uuid,text,bigint,text,text,boolean) TO ozzyl_app;

-- Restricted, zero-paid-backed alternative to the G10 internal-money pair.
-- This can never treat a due release as CASH or transfer an old EMI payment.
-- For a funded original requiring refund/credit, this returns FALSE.
CREATE FUNCTION public.agent2_warranty_zero_backed_commit_ready(
 p_shop uuid,p_return uuid
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public AS $zero$
DECLARE v_original record;v_resolved record;v_new record;
 v_credit numeric;v_refunded numeric;v_old_money numeric;v_new_money numeric;
 v_old_due numeric;v_new_due numeric;
BEGIN
 IF session_user<>'ozzyl_app' OR
   p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 THEN RETURN false; END IF;
 SELECT r.id,r.invoice_id,r.actor_user_id,r.warranty_exchange_claim_id,
   r.credit_minor,r.refund_minor,r.xmin::text AS xid,
   i.total_minor,i.paid_minor,i.issue_branch_id
 INTO v_original FROM public.invoice_order_partial_returns r
 JOIN public.invoices i ON i.shop_id=r.shop_id AND i.id=r.invoice_id
 WHERE r.shop_id=p_shop AND r.id=p_return AND i.status='POSTED' AND i.tracked_order;
 IF NOT FOUND OR v_original.xid IS DISTINCT FROM pg_current_xact_id()::text
   OR v_original.refund_minor<>0 OR v_original.warranty_exchange_claim_id IS NULL
 THEN RETURN false; END IF;
 IF EXISTS(SELECT 1 FROM public.refund_records f
     WHERE f.shop_id=p_shop AND f.invoice_id=v_original.invoice_id)
 OR EXISTS(SELECT 1 FROM public.g10_exchange_allocations a
     WHERE a.shop_id=p_shop AND a.original_invoice_id=v_original.invoice_id)
 THEN RETURN false; END IF;
 SELECT COALESCE(sum(credit_minor),0) INTO v_credit
   FROM public.invoice_order_partial_returns
   WHERE shop_id=p_shop AND invoice_id=v_original.invoice_id;
 SELECT COALESCE(sum(amount_minor),0) INTO v_old_money
   FROM public.invoice_payments
   WHERE shop_id=p_shop AND invoice_id=v_original.invoice_id;
 v_old_due:=v_original.total_minor-v_credit-v_original.paid_minor;
 IF v_old_money<>v_original.paid_minor OR v_old_due<0 OR v_credit<=0
 THEN RETURN false; END IF;
 SELECT e.replacement_warranty_invoice_id AS invoice_id,
   e.replacement_warranty_serial_unit_id AS unit_id,e.actor_user_id,
   e.xmin::text AS xid,c.serial_unit_id AS original_unit_id,
   c.serial_invoice_line_id AS original_line_id
 INTO v_resolved FROM public.warranty_claim_events e
 JOIN public.warranty_claims c ON c.shop_id=e.shop_id AND c.id=e.claim_id
 WHERE e.shop_id=p_shop AND e.claim_id=v_original.warranty_exchange_claim_id
   AND c.status='RESOLVED' AND c.xmin::text=pg_current_xact_id()::text
   AND e.status='RESOLVED' AND e.command_key IS NOT NULL
   AND e.original_warranty_return_id=p_return
   AND e.actor_user_id=v_original.actor_user_id;
 IF NOT FOUND OR v_resolved.xid IS DISTINCT FROM pg_current_xact_id()::text
   OR v_resolved.unit_id=v_resolved.original_unit_id
   OR v_resolved.invoice_id=v_original.invoice_id
 THEN RETURN false; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.invoice_order_partial_return_lines l
     JOIN public.electronics_serial_partial_return_units u
       ON u.shop_id=l.shop_id AND u.partial_return_id=l.partial_return_id
       AND u.invoice_line_id=l.invoice_line_id
     JOIN public.electronics_serial_units s ON s.shop_id=u.shop_id AND s.id=u.unit_id
     JOIN public.electronics_serial_events ev ON ev.shop_id=s.shop_id
       AND ev.unit_id=s.id AND ev.order_partial_return_id=l.partial_return_id
       AND ev.event_type='RETURNED'
     WHERE l.shop_id=p_shop AND l.partial_return_id=p_return
       AND l.invoice_line_id=v_resolved.original_line_id
       AND l.quantity=1 AND l.received_quantity=1 AND l.restocked_pieces=0
       AND l.inspected AND NOT l.restockable AND u.action='RECEIVED'
       AND u.unit_id=v_resolved.original_unit_id AND s.state='RETURN_NONSTOCK'
       AND l.xmin::text=pg_current_xact_id()::text
       AND u.xmin::text=pg_current_xact_id()::text
       AND ev.xmin::text=pg_current_xact_id()::text)
 THEN RETURN false; END IF;
 SELECT i.id,i.total_minor,i.paid_minor,i.status,i.issue_branch_id,i.xmin::text AS xid
 INTO v_new FROM public.invoices i
 WHERE i.shop_id=p_shop AND i.id=v_resolved.invoice_id
   AND i.status='POSTED' AND i.tracked_order AND i.cashier_user_id=v_original.actor_user_id;
 IF NOT FOUND OR v_new.xid IS DISTINCT FROM pg_current_xact_id()::text
   OR v_new.issue_branch_id IS DISTINCT FROM v_original.issue_branch_id
   OR EXISTS(SELECT 1 FROM public.g10_exchange_allocations a WHERE a.shop_id=p_shop
     AND a.replacement_invoice_id=v_new.id)
 THEN RETURN false; END IF;
 SELECT COALESCE(sum(amount_minor),0) INTO v_new_money
   FROM public.invoice_payments WHERE shop_id=p_shop AND invoice_id=v_new.id;
 v_new_due:=v_new.total_minor-v_new.paid_minor;
 IF v_new_due<0 OR v_new_money<>v_new.paid_minor
   OR EXISTS(SELECT 1 FROM public.invoice_payments p
     WHERE p.shop_id=p_shop AND p.invoice_id=v_new.id
       AND (p.method NOT IN('CASH','MANUAL_BANK','MANUAL_MOBILE')
            OR p.collected_branch_id IS DISTINCT FROM v_new.issue_branch_id
            OR p.received_by IS DISTINCT FROM v_original.actor_user_id
            OR p.received_at IS NULL OR p.xmin::text<>pg_current_xact_id()::text))
 THEN RETURN false; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.invoice_lines orig
   JOIN public.invoice_lines repl ON repl.shop_id=orig.shop_id
   JOIN public.electronics_serial_units nu ON nu.shop_id=repl.shop_id
     AND nu.invoice_line_id=repl.id AND nu.id=v_resolved.unit_id
   JOIN public.warranty_claim_events evt ON evt.shop_id=orig.shop_id
     AND evt.claim_id=v_original.warranty_exchange_claim_id
     AND evt.original_warranty_return_id=p_return
   WHERE orig.shop_id=p_shop AND orig.id=v_resolved.original_line_id
     AND repl.invoice_id=v_new.id
     AND (orig.product_id=repl.product_id
       OR evt.customer_agreed_substitute=true))
 THEN RETURN false; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.invoice_lines l
   JOIN public.electronics_serial_units u ON u.shop_id=l.shop_id
     AND u.invoice_line_id=l.id AND u.id=v_resolved.unit_id
     AND u.state='DELIVERED'
   JOIN public.electronics_serial_events de ON de.shop_id=u.shop_id
     AND de.unit_id=u.id AND de.invoice_line_id=l.id AND de.event_type='DELIVERED'
   JOIN public.electronics_serial_warranties w ON w.shop_id=u.shop_id
     AND w.unit_id=u.id AND w.invoice_line_id=l.id
     AND w.started_at IS NOT NULL
   JOIN public.stock_movements sm ON sm.shop_id=l.shop_id
     AND sm.invoice_line_id=l.id AND sm.kind='SALE'
   WHERE l.shop_id=p_shop AND l.invoice_id=v_new.id AND l.quantity=1
     AND l.delivered_quantity=1 AND l.product_id=u.product_id
     AND l.requires_delivery AND l.source_location_id IS NOT NULL
     AND de.xmin::text=pg_current_xact_id()::text
     AND w.xmin::text=pg_current_xact_id()::text
     AND sm.xmin::text=pg_current_xact_id()::text)
 THEN RETURN false; END IF;
 IF EXISTS(SELECT 1 FROM public.showroom_emi_plans pl
   WHERE pl.shop_id=p_shop AND pl.invoice_id=v_original.invoice_id)
 AND NOT EXISTS(SELECT 1 FROM public.showroom_emi_plans pl
   JOIN public.showroom_emi_events e ON e.shop_id=pl.shop_id AND e.plan_id=pl.id
   WHERE pl.shop_id=p_shop AND pl.invoice_id=v_original.invoice_id
     AND e.actor_user_id=v_original.actor_user_id
     AND e.xmin::text=pg_current_xact_id()::text
     AND ((v_old_due>0 AND pl.status='ACTIVE' AND e.action='RESCHEDULED')
       OR (v_old_due=0 AND pl.status='CANCELLED' AND e.action='CANCELLED')))
 THEN RETURN false; END IF;
 IF v_new_due>0 AND NOT EXISTS(SELECT 1 FROM public.showroom_emi_plans pl
   JOIN public.showroom_emi_events e ON e.shop_id=pl.shop_id AND e.plan_id=pl.id
   WHERE pl.shop_id=p_shop AND pl.invoice_id=v_new.id
     AND pl.status='ACTIVE' AND e.action='CREATED'
     AND e.actor_user_id=v_original.actor_user_id
     AND e.xmin::text=pg_current_xact_id()::text)
 THEN RETURN false; END IF;
 RETURN true;
END $zero$;
ALTER FUNCTION public.agent2_warranty_zero_backed_commit_ready(uuid,uuid)
 OWNER TO ozzyl_g16_bill_poster;
REVOKE ALL ON FUNCTION public.agent2_warranty_zero_backed_commit_ready(uuid,uuid)
 FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
GRANT EXECUTE ON FUNCTION public.agent2_warranty_zero_backed_commit_ready(uuid,uuid)
 TO ozzyl_app;

-- Only the NEW Agent2 deferred claim fence has a zero-money exception.
-- Original G10 and ordinary G16 checkout/refund security are unchanged.
CREATE OR REPLACE FUNCTION public.agent2_warranty_return_commit_fence()
 RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $g$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.warranty_claims c
   JOIN public.warranty_claim_events e ON e.shop_id=c.shop_id AND e.claim_id=c.id
   WHERE c.shop_id=NEW.shop_id AND c.id=NEW.warranty_exchange_claim_id
     AND c.status='RESOLVED' AND e.status='RESOLVED'
     AND e.actor_user_id=NEW.actor_user_id
     AND e.xmin::text=pg_current_xact_id()::text)
 OR to_regclass('public.g10_exchange_allocations') IS NULL
 OR (NOT EXISTS(SELECT 1 FROM public.g10_exchange_allocations a
    JOIN public.refund_records f ON f.shop_id=a.shop_id AND f.id=a.original_refund_id
    JOIN public.invoice_payments p ON p.shop_id=a.shop_id AND p.id=a.replacement_payment_id
    WHERE a.shop_id=NEW.shop_id AND a.original_invoice_id=NEW.invoice_id
      AND a.original_return_id=NEW.id AND a.actor_user_id=NEW.actor_user_id
      AND a.xmin::text=pg_current_xact_id()::text
      AND f.method='EXCHANGE_CREDIT' AND p.method='EXCHANGE_CREDIT'
      AND f.amount_minor=p.amount_minor AND p.amount_minor=a.allocated_minor
      AND f.xmin::text=pg_current_xact_id()::text
      AND p.xmin::text=pg_current_xact_id()::text)
   AND NOT public.agent2_warranty_zero_backed_commit_ready(NEW.shop_id,NEW.id))
 OR NOT EXISTS(SELECT 1 FROM public.electronics_serial_partial_return_units q
    JOIN public.electronics_serial_events ev ON ev.shop_id=q.shop_id AND ev.unit_id=q.unit_id
      AND ev.order_partial_return_id=q.partial_return_id
    JOIN public.electronics_serial_units u ON u.shop_id=q.shop_id AND u.id=q.unit_id
    JOIN public.warranty_claims c ON c.shop_id=q.shop_id AND c.serial_unit_id=q.unit_id
    WHERE q.shop_id=NEW.shop_id AND q.partial_return_id=NEW.id
      AND c.id=NEW.warranty_exchange_claim_id
      AND q.action='RECEIVED' AND ev.event_type='RETURNED'
      AND u.state='RETURN_NONSTOCK' AND q.xmin::text=pg_current_xact_id()::text
      AND ev.xmin::text=pg_current_xact_id()::text)
 -- In addition to a paired internal payment, a different exact replacement
 -- serial must actually be delivered and warranted on the replacement invoice
 -- IN THIS TX. Payment-only or pre-existing delivery can never close custody.
 OR (NOT EXISTS(SELECT 1 FROM public.g10_exchange_allocations a
    JOIN public.invoice_lines l ON l.shop_id=a.shop_id AND l.invoice_id=a.replacement_invoice_id
    JOIN public.electronics_serial_units nu ON nu.shop_id=l.shop_id
      AND nu.invoice_line_id=l.id AND nu.state='DELIVERED'
    JOIN public.electronics_serial_events de ON de.shop_id=nu.shop_id
      AND de.unit_id=nu.id AND de.invoice_line_id=l.id
      AND de.event_type='DELIVERED'
    JOIN public.electronics_serial_warranties w ON w.shop_id=nu.shop_id
      AND w.unit_id=nu.id AND w.invoice_line_id=l.id AND w.started_at IS NOT NULL
    JOIN public.warranty_claims orig_claim ON orig_claim.shop_id=nu.shop_id
      AND orig_claim.id=NEW.warranty_exchange_claim_id
    WHERE a.shop_id=NEW.shop_id AND a.original_return_id=NEW.id
      AND nu.id<>orig_claim.serial_unit_id
      AND de.handover_line_id IS NOT DISTINCT FROM nu.handover_line_id
      AND de.xmin::text=pg_current_xact_id()::text
      AND w.xmin::text=pg_current_xact_id()::text)
   AND NOT public.agent2_warranty_zero_backed_commit_ready(NEW.shop_id,NEW.id))
 THEN RAISE EXCEPTION 'G16_WARRANTY_EXCHANGE_FULL_COMMIT_EVIDENCE_REQUIRED' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $g$;
