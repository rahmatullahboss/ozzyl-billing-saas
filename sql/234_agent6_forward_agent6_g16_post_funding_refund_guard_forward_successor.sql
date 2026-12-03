-- AGENT 6 explicit forward successor after original overlay steps 20-22.
-- Restores complete original step-19 refund guard after step-20 issuer replacement.
-- SHA-pinned original 19 remains immutable; this is a separate reviewed migration.
-- QA_ONLY_NOT_ADMITTED: A00 authorizes final numbering and release.
DO $agent6_forward$ BEGIN
 IF to_regprocedure('public.g16_original_cash_warranty_source_proof(uuid,uuid,text,uuid,uuid)') IS NULL
 OR to_regprocedure('public.g16_post_funded_claim_original_g10_pair(uuid,uuid,uuid,uuid,uuid,text,bigint)') IS NULL
 THEN RAISE EXCEPTION 'AGENT6_WARRANTY_REFUND_SUCCESSOR_PREDECESSORS_REQUIRED'; END IF;
END $agent6_forward$;
-- AGENT 3 / G16: QA-ONLY forward successor to the ORIGINAL deferred
-- tracked refund/payment allocation guard. NOT_ADMITTED. A00/Agent2 review.
-- The ordinary external CASH/MANUAL_BANK/MANUAL_MOBILE path is unchanged.
-- A claim-bound internal credit or cash-refund split may commit only after
-- the ORIGINAL restricted same-XID G10 issuer, original source allocator,
-- physical source/drawer, signed warranty claim and delivery have succeeded.
-- No new money writer, no new ledger or generic app DML privilege.
DO $ready$
BEGIN
  IF to_regprocedure('public.g16_tracked_refund_allocation_complete_guard()') IS NULL
    OR to_regprocedure('public.g16_allocate_original_warranty_paid_source(uuid,uuid,uuid,uuid,uuid,text)') IS NULL
    OR to_regclass('public.g10_exchange_cash_refund_links') IS NULL
  THEN RAISE EXCEPTION 'AGENT3_WARRANTY_REFUND_GATES_UNAVAILABLE'; END IF;
END $ready$;

CREATE OR REPLACE FUNCTION public.g16_tracked_refund_allocation_complete_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
SET search_path=pg_catalog,public AS $guard$
DECLARE v_amount numeric;v_refund_total numeric;v_credited numeric;
  v_row record;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.g16_shop_authority a
       WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE')
     OR NOT EXISTS(SELECT 1 FROM public.invoices i
       WHERE i.shop_id=NEW.shop_id AND i.id=NEW.invoice_id AND i.tracked_order)
  THEN RETURN NULL; END IF;

  IF NEW.method NOT IN ('CASH','MANUAL_MOBILE','MANUAL_BANK','EXCHANGE_CREDIT')
  THEN RAISE EXCEPTION 'G16_TRACKED_REFUND_ALLOCATION_METHOD_INVALID'
    USING ERRCODE='23514'; END IF;

  SELECT COALESCE(SUM(a.amount_minor),0) INTO v_amount
  FROM public.g16_refund_payment_allocations a
  JOIN public.invoice_payments p ON p.shop_id=a.shop_id
    AND p.id=a.payment_id AND p.invoice_id=NEW.invoice_id
    AND p.amount_minor>0 AND p.method IN('CASH','MANUAL_BANK','MANUAL_MOBILE')
  WHERE a.shop_id=NEW.shop_id AND a.invoice_id=NEW.invoice_id
    AND a.refund_id=NEW.id;
  IF v_amount<>NEW.amount_minor
  THEN RAISE EXCEPTION 'G16_TRACKED_REFUND_ALLOCATION_REQUIRED'
    USING ERRCODE='23514'; END IF;

  SELECT r.id AS return_id,r.invoice_id,r.credit_minor,r.refund_minor,
    r.warranty_exchange_claim_id AS claim_id,r.actor_user_id,
    r.xmin::text AS source_xid,
    i.total_minor,i.paid_minor,i.cashier_user_id,i.issue_branch_id,
    c.status AS claim_status
  INTO v_row
  FROM public.invoice_order_partial_returns r
  JOIN public.invoices i ON i.shop_id=r.shop_id AND i.id=r.invoice_id
  JOIN public.warranty_claims c ON c.shop_id=r.shop_id
    AND c.id=r.warranty_exchange_claim_id
  WHERE r.shop_id=NEW.shop_id AND r.id=NEW.partial_return_id
    AND r.invoice_id=NEW.invoice_id;
  -- Ordinary tracked returns are unchanged; they must never mint noncash
  -- EXCHANGE_CREDIT and never acquire warranty-only payout exemptions.
  IF NOT FOUND THEN
    IF NEW.method='EXCHANGE_CREDIT'
    THEN RAISE EXCEPTION 'G16_TRACKED_REFUND_ALLOCATION_METHOD_INVALID'
      USING ERRCODE='23514'; END IF;
    RETURN NULL;
  END IF;

  -- For genuine claim-bound refund activity, do not assume a recorded
  -- manual bank/mobile row is a real authorized repayment. Same-XID checks
  -- forbid reuse of any historical claim, G10 pair or physical cash payout.
  IF v_row.source_xid IS DISTINCT FROM pg_current_xact_id()::text
     OR v_row.claim_status<>'RESOLVED'
     OR v_row.actor_user_id IS DISTINCT FROM NEW.actor_user_id
     OR v_row.cashier_user_id IS DISTINCT FROM NEW.original_cashier_user_id
     OR v_row.issue_branch_id IS DISTINCT FROM NEW.refund_branch_id
     OR NEW.method IN('MANUAL_BANK','MANUAL_MOBILE')
     OR v_row.paid_minor<=0
     OR v_row.refund_minor<>GREATEST(
       0,v_row.paid_minor-(v_row.total_minor-v_row.credit_minor))
     OR NOT EXISTS(SELECT 1 FROM public.warranty_claim_events e
       WHERE e.shop_id=NEW.shop_id AND e.claim_id=v_row.claim_id
         AND e.original_warranty_return_id=v_row.return_id
         AND e.status='RESOLVED' AND e.actor_user_id=NEW.actor_user_id
         AND e.xmin::text=pg_current_xact_id()::text)
  THEN RAISE EXCEPTION 'G16_WARRANTY_REFUND_FULL_SOURCE_PROOF_REQUIRED'
    USING ERRCODE='23514'; END IF;

  SELECT COALESCE(sum(f.amount_minor),0) INTO v_refund_total
  FROM public.refund_records f
  WHERE f.shop_id=NEW.shop_id AND f.invoice_id=NEW.invoice_id
    AND f.partial_return_id=v_row.return_id;
  IF v_refund_total<>v_row.refund_minor OR v_row.refund_minor<=0
  THEN RAISE EXCEPTION 'G16_WARRANTY_REFUND_CONSERVATION_MISMATCH'
    USING ERRCODE='23514'; END IF;

  IF NEW.method='EXCHANGE_CREDIT' THEN
    IF NOT EXISTS(
      SELECT 1 FROM public.g10_exchange_allocations a
      JOIN public.refund_records r ON r.shop_id=a.shop_id
        AND r.id=a.original_refund_id
      JOIN public.invoice_payments p ON p.shop_id=a.shop_id
        AND p.id=a.replacement_payment_id
      WHERE a.shop_id=NEW.shop_id
        AND a.original_return_id=v_row.return_id
        AND a.original_invoice_id=NEW.invoice_id
        AND a.original_refund_id=NEW.id
        AND a.actor_user_id=NEW.actor_user_id
        AND a.allocated_minor=NEW.amount_minor
        AND a.xmin::text=pg_current_xact_id()::text
        AND r.xmin::text=pg_current_xact_id()::text
        AND p.xmin::text=pg_current_xact_id()::text
        AND r.method='EXCHANGE_CREDIT'
        AND p.method='EXCHANGE_CREDIT'
        AND p.amount_minor=NEW.amount_minor
    ) THEN RAISE EXCEPTION 'G16_WARRANTY_REFUND_G10_ORIGINAL_PAIR_REQUIRED'
      USING ERRCODE='23514'; END IF;
  ELSIF NEW.method='CASH' THEN
    IF NOT EXISTS(
      SELECT 1 FROM public.g10_exchange_allocations a
      JOIN public.g10_exchange_cash_refund_links l
        ON l.shop_id=a.shop_id AND l.allocation_id=a.id
        AND l.original_return_id=a.original_return_id
      JOIN public.cash_refund_payouts payout
        ON payout.shop_id=l.shop_id AND payout.id=l.physical_payout_id
      JOIN public.cash_drawer_events drawer
        ON drawer.shop_id=payout.shop_id AND drawer.id=payout.id
      WHERE a.shop_id=NEW.shop_id
        AND a.original_return_id=v_row.return_id
        AND a.original_invoice_id=NEW.invoice_id
        AND a.actor_user_id=NEW.actor_user_id
        AND l.cash_refund_id=NEW.id
        AND l.physically_disbursed_minor=NEW.amount_minor
        AND payout.refund_record_id=NEW.id
        AND payout.owner_user_id=NEW.actor_user_id
        AND payout.amount_minor=NEW.amount_minor
        AND payout.method='CASH'
        AND drawer.event_kind='CASH_REFUND'
        AND drawer.actor_user_id=NEW.actor_user_id
        AND drawer.amount_minor=NEW.amount_minor
        AND a.xmin::text=pg_current_xact_id()::text
        AND payout.xmin::text=pg_current_xact_id()::text
    ) THEN RAISE EXCEPTION 'G16_WARRANTY_REFUND_PHYSICAL_CASH_REQUIRED'
      USING ERRCODE='23514'; END IF;
  END IF;

  RETURN NULL;
END $guard$;
REVOKE ALL ON FUNCTION public.g16_tracked_refund_allocation_complete_guard()
  FROM PUBLIC,ozzyl_app;
