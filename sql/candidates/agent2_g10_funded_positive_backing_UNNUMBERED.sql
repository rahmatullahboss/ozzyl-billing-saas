-- Agent 2 forward candidate, QA_ONLY. Depends on original funded whole return
-- candidate AND original 103 physical cash evidence. No grants or new writer.
-- Allows first partial-quantity return with positive paid-backed credit only;
-- the unchanged original 103 cash link trigger proves the real cash payout.
-- Preserve prior full-paid and funded full-return cases.
BEGIN;
DO $ready$
BEGIN
  IF to_regprocedure('public.g10_funded_full_return_ready()') IS NULL THEN
    RAISE EXCEPTION 'G10_FUNDED_REQUIRED_ORIGINAL_SCHEMA_MISSING';
  END IF;
END $ready$;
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
CREATE FUNCTION public.g10_funded_positive_backing_ready() RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$ SELECT true $$;
REVOKE ALL ON FUNCTION public.g10_funded_positive_backing_ready() FROM PUBLIC;
COMMIT;
