-- AGENT06 PROVISIONAL 079. REVIEW ONLY; A00 MUST RESERVE NUMBER AND REGISTER.
-- Never modify historical SQL. No live migration, grant, activation or payout.
-- Depends on canonical tracked-order partial returns, G11, separate exchange
-- writer login and an A00-certified all-report noncash classification update.
--
-- The original stock/refund and replacement invoice/payment remain the existing
-- canonical writers. This is a receipt linking their NONCASH portions, not a
-- new financial posting engine or a payment provider transfer.
DO $g10_role$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ozzyl_exchange_writer')
  THEN
    CREATE ROLE ozzyl_exchange_writer NOLOGIN NOINHERIT
      NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  END IF;
  IF pg_has_role('ozzyl_app','ozzyl_exchange_writer','MEMBER')
  THEN RAISE EXCEPTION 'G10_GENERIC_SQL_MUST_NOT_INHERIT_EXCHANGE_WRITER'
    USING ERRCODE='42501'; END IF;
END $g10_role$;
-- A00 must provision a separate, dedicated LOGIN which inherits ozzyl_app and
-- ozzyl_exchange_writer, like the existing coupon/cash-refund executors.
-- SQL migration intentionally creates NO login and NO passwords.

-- Dedicated internal payment/refund method, NEVER CASH/PSP. Business
-- reporting must EXCLUDE this method from physical money movement totals.
ALTER TABLE public.invoice_payments
  DROP CONSTRAINT invoice_payments_method_check;
ALTER TABLE public.invoice_payments
  ADD CONSTRAINT invoice_payments_method_check
    CHECK(method IN('CASH','MANUAL_MOBILE','MANUAL_BANK','EXCHANGE_CREDIT'));
ALTER TABLE public.refund_records
  DROP CONSTRAINT refund_records_method_check;
ALTER TABLE public.refund_records
  ADD CONSTRAINT refund_records_method_check
    CHECK(method IN('CASH','MANUAL_MOBILE','MANUAL_BANK','EXCHANGE_CREDIT'));

CREATE TABLE public.g10_exchange_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES public.shops(id),
  original_invoice_id UUID NOT NULL,
  original_return_id UUID NOT NULL,
  original_refund_id UUID NOT NULL,
  replacement_invoice_id UUID NOT NULL,
  replacement_payment_id UUID NOT NULL,
  actor_user_id UUID NOT NULL REFERENCES public.users(id),
  allocated_minor BIGINT NOT NULL
    CHECK(allocated_minor BETWEEN 1 AND 9007199254740991),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(shop_id,original_invoice_id) REFERENCES public.invoices(shop_id,id),
  FOREIGN KEY(shop_id,original_return_id,original_invoice_id) REFERENCES public.invoice_order_partial_returns(shop_id,id,invoice_id),
  FOREIGN KEY(shop_id,original_refund_id) REFERENCES public.refund_records(shop_id,id),
  FOREIGN KEY(shop_id,replacement_invoice_id) REFERENCES public.invoices(shop_id,id),
  FOREIGN KEY(shop_id,replacement_payment_id) REFERENCES public.invoice_payments(shop_id,id),
  CONSTRAINT g10_distinct_invoices CHECK(original_invoice_id<>replacement_invoice_id),
  -- V1 one exchange per original invoice; different idempotency keys MUST NOT
  -- post a second event for another line of the same original invoice.
  UNIQUE(shop_id,original_invoice_id),
  UNIQUE(shop_id,original_return_id),
  UNIQUE(shop_id,original_refund_id),
  UNIQUE(shop_id,replacement_invoice_id),
  UNIQUE(shop_id,replacement_payment_id)
);
CREATE INDEX g10_exchange_replacement_idx
  ON public.g10_exchange_allocations(shop_id,replacement_invoice_id);

ALTER TABLE public.g10_exchange_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.g10_exchange_allocations FORCE ROW LEVEL SECURITY;
CREATE POLICY g10_exchange_shop_read ON public.g10_exchange_allocations
  FOR SELECT TO ozzyl_app,ozzyl_exchange_writer
  USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
CREATE POLICY g10_exchange_shop_insert ON public.g10_exchange_allocations
  FOR INSERT TO ozzyl_exchange_writer
  WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON public.g10_exchange_allocations FROM PUBLIC,ozzyl_app;
GRANT SELECT ON public.g10_exchange_allocations TO ozzyl_app;
GRANT SELECT,INSERT ON public.g10_exchange_allocations TO ozzyl_exchange_writer;
GRANT USAGE ON SCHEMA public TO ozzyl_exchange_writer;

-- SECURE: ordinary ozzyl_app, forged user GUC, SET ROLE, and schema-owner
-- cannot manufacture internal money events through normal retail endpoints.
-- Dedicated non-superuser executor identity MUST match session_user.
CREATE FUNCTION public.g10_assert_exchange_writer()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
SET search_path=pg_catalog,public AS $f$
BEGIN
  IF NEW.method='EXCHANGE_CREDIT' AND NOT (
    session_user<>'ozzyl_app'
    AND (SELECT NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole
         FROM pg_roles WHERE rolname=session_user)
    AND pg_has_role(session_user,'ozzyl_exchange_writer','USAGE')
  ) THEN
    RAISE EXCEPTION 'G10_EXCHANGE_EXECUTOR_REQUIRED' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END $f$;
-- Trigger invocation requires its function callable by the insert role.
CREATE TRIGGER g10_guard_payment_method BEFORE INSERT ON public.invoice_payments
  FOR EACH ROW EXECUTE FUNCTION public.g10_assert_exchange_writer();
CREATE TRIGGER g10_guard_refund_method BEFORE INSERT ON public.refund_records
  FOR EACH ROW EXECUTE FUNCTION public.g10_assert_exchange_writer();

-- Deferred receipt matching: no "EXCHANGE_CREDIT" refund/payment may commit
-- unless BOTH original/return and replacement are linked in the same tx.
-- This intentionally rejects a half-completed exchange.
CREATE FUNCTION public.g10_assert_exchange_allocation()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
SET search_path=pg_catalog,public AS $f$
DECLARE
  refund public.refund_records%ROWTYPE;
  payment public.invoice_payments%ROWTYPE;
  source_event public.invoice_order_partial_returns%ROWTYPE;
  original public.invoices%ROWTYPE;
  replacement public.invoices%ROWTYPE;
BEGIN
  IF NOT (
    session_user<>'ozzyl_app'
    AND (SELECT NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole
         FROM pg_roles WHERE rolname=session_user)
    AND pg_has_role(session_user,'ozzyl_exchange_writer','USAGE')
  ) THEN RAISE EXCEPTION 'G10_EXCHANGE_EXECUTOR_REQUIRED' USING ERRCODE='42501'; END IF;
  SELECT * INTO refund FROM public.refund_records
    WHERE shop_id=NEW.shop_id AND id=NEW.original_refund_id;
  SELECT * INTO payment FROM public.invoice_payments
    WHERE shop_id=NEW.shop_id AND id=NEW.replacement_payment_id;
  SELECT * INTO source_event FROM public.invoice_order_partial_returns
    WHERE shop_id=NEW.shop_id AND id=NEW.original_return_id;
  SELECT * INTO original FROM public.invoices
    WHERE shop_id=NEW.shop_id AND id=NEW.original_invoice_id;
  SELECT * INTO replacement FROM public.invoices
    WHERE shop_id=NEW.shop_id AND id=NEW.replacement_invoice_id;
  IF refund.id IS NULL OR payment.id IS NULL OR source_event.id IS NULL
     OR original.id IS NULL OR replacement.id IS NULL
     OR original.tracked_order IS DISTINCT FROM TRUE
     OR replacement.tracked_order IS DISTINCT FROM TRUE
     OR source_event.invoice_id<>NEW.original_invoice_id
     OR refund.invoice_id<>NEW.original_invoice_id
     OR refund.partial_return_id<>NEW.original_return_id
     OR refund.method<>'EXCHANGE_CREDIT'
     OR payment.invoice_id<>NEW.replacement_invoice_id
     OR payment.method<>'EXCHANGE_CREDIT'
     OR refund.amount_minor<>NEW.allocated_minor
     OR payment.amount_minor<>NEW.allocated_minor
     OR source_event.credit_minor<>NEW.allocated_minor
  THEN RAISE EXCEPTION 'G10_ALLOCATION_EVIDENCE_MISMATCH' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $f$;
-- INVOKER performs RLS-safe lookups under transaction app.shop_id.
CREATE CONSTRAINT TRIGGER g10_allocation_consistency
  AFTER INSERT ON public.g10_exchange_allocations
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.g10_assert_exchange_allocation();

CREATE FUNCTION public.g10_credit_pair_at_commit()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
SET search_path=pg_catalog,public AS $f$
BEGIN
  IF NEW.method<>'EXCHANGE_CREDIT' THEN RETURN NEW; END IF;
  IF TG_TABLE_NAME='invoice_payments' THEN
    IF NOT EXISTS(
      SELECT 1 FROM public.g10_exchange_allocations a
      WHERE a.shop_id=NEW.shop_id AND a.replacement_payment_id=NEW.id
        AND a.replacement_invoice_id=NEW.invoice_id
        AND a.allocated_minor=NEW.amount_minor
    ) THEN RAISE EXCEPTION 'G10_UNPAIRED_INTERNAL_PAYMENT'
      USING ERRCODE='23514'; END IF;
  ELSE
    IF NOT EXISTS(
      SELECT 1 FROM public.g10_exchange_allocations a
      WHERE a.shop_id=NEW.shop_id AND a.original_refund_id=NEW.id
        AND a.original_invoice_id=NEW.invoice_id
        AND a.allocated_minor=NEW.amount_minor
    ) THEN RAISE EXCEPTION 'G10_UNPAIRED_INTERNAL_REFUND'
      USING ERRCODE='23514'; END IF;
  END IF;
  RETURN NEW;
END $f$;
-- Invoker can only see their own RLS tenant; generic app cannot mint credit.
CREATE CONSTRAINT TRIGGER g10_internal_payment_receipt
  AFTER INSERT ON public.invoice_payments
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.g10_credit_pair_at_commit();
CREATE CONSTRAINT TRIGGER g10_internal_refund_receipt
  AFTER INSERT ON public.refund_records
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.g10_credit_pair_at_commit();

-- A00-friendly READ-ONLY event classification. Preserves the canonical
-- existing invoice_payments and refund_records as the ONLY money/event sources.
-- PG18 security_invoker=true is essential: do not read as schema owner or
-- bypass either table's FORCE RLS. An internal offset is never an external flow.
CREATE VIEW public.g10_classified_financial_events
  WITH (security_invoker=true) AS
SELECT p.shop_id,p.invoice_id,p.id AS source_id,'PAYMENT'::text AS event_kind,
  p.method,
  CASE WHEN p.method='EXCHANGE_CREDIT' THEN 0::bigint
       ELSE p.amount_minor END AS actual_collection_minor,
  0::bigint AS actual_refund_recorded_minor,
  CASE WHEN p.method='EXCHANGE_CREDIT' THEN p.amount_minor
       ELSE 0::bigint END AS internal_credit_applied_minor,
  0::bigint AS internal_credit_released_minor,
  COALESCE(p.received_at,i.created_at) AS recorded_at
FROM public.invoice_payments p
JOIN public.invoices i ON i.shop_id=p.shop_id AND i.id=p.invoice_id
UNION ALL
SELECT r.shop_id,r.invoice_id,r.id,'REFUND_RECORDED'::text,
  r.method,0::bigint,
  CASE WHEN r.method='EXCHANGE_CREDIT' THEN 0::bigint
       ELSE r.amount_minor END,
  0::bigint,
  CASE WHEN r.method='EXCHANGE_CREDIT' THEN r.amount_minor
       ELSE 0::bigint END,
  r.recorded_at
FROM public.refund_records r;
REVOKE ALL ON public.g10_classified_financial_events FROM PUBLIC;
GRANT SELECT ON public.g10_classified_financial_events TO ozzyl_app;

-- Financial report/exports/cash drawers/analytics MUST classify this new
-- method as NONCASH, exclude it from physical collection/refund totals and
-- expose separate exchangeCreditMinor. A00 approval is HARD HOLD until then.
-- V1 explicitly does NOT support replacement < original credit; that requires
-- an actual manual refund + internal credit SPLIT in the canonical return writer.
-- No production SQL is applied by Agent06.
