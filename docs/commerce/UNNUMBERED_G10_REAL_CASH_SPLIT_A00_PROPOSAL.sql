-- G10 P0 FORWARD-ONLY A00 REVIEW PROPOSAL (UNNUMBERED, NEVER AUTO-APPLY).
-- Requires canonical 027, 038, proposed 079 and exact A00 financial QA.
-- IMPORTANT: restricted exchange LOGIN must ALSO be separately granted membership
-- in ozzyl_cash_refund_executor, never grant that role to ozzyl_app/PUBLIC.
-- Cash handover is explicitly attested by Owner; 038 independently validates
-- active shop ownership, source refund, OPEN shift, expected drawer cash and
-- writes immutable payout + matching drawer event in the same transaction.
-- A00 must review this against current migration ledger and reserve a number.
BEGIN;

-- Ordinary returns continue to use one refund record per partial event.
-- G10 alone needs one EXCHANGE_CREDIT + one physically disbursed CASH row.
DROP INDEX public.refund_records_partial_event_once;
-- Ordinary return must still have ONE non-internal refund per event, even if
-- a malicious SQL client attempts different external payment methods.
CREATE UNIQUE INDEX refund_records_partial_event_external_once
  ON public.refund_records(shop_id,partial_return_id)
  WHERE partial_return_id IS NOT NULL AND method<>'EXCHANGE_CREDIT';
CREATE UNIQUE INDEX refund_records_partial_event_internal_once
  ON public.refund_records(shop_id,partial_return_id)
  WHERE partial_return_id IS NOT NULL AND method='EXCHANGE_CREDIT';

ALTER TABLE public.g10_exchange_allocations
  ADD CONSTRAINT g10_allocation_shop_id_unique UNIQUE(shop_id,id);

CREATE TABLE public.g10_exchange_cash_refund_links(
  shop_id uuid NOT NULL,
  allocation_id uuid NOT NULL,
  original_return_id uuid NOT NULL,
  cash_refund_id uuid NOT NULL,
  physical_payout_id uuid NOT NULL,
  physically_disbursed_minor bigint NOT NULL
    CHECK(physically_disbursed_minor BETWEEN 1 AND 9007199254740991),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(shop_id,allocation_id),
  UNIQUE(shop_id,original_return_id),
  UNIQUE(shop_id,cash_refund_id),
  UNIQUE(shop_id,physical_payout_id),
  FOREIGN KEY(shop_id,allocation_id)
    REFERENCES public.g10_exchange_allocations(shop_id,id),
  FOREIGN KEY(shop_id,cash_refund_id)
    REFERENCES public.refund_records(shop_id,id),
  FOREIGN KEY(shop_id,physical_payout_id)
    REFERENCES public.cash_refund_payouts(shop_id,id)
);
ALTER TABLE public.g10_exchange_cash_refund_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.g10_exchange_cash_refund_links FORCE ROW LEVEL SECURITY;
CREATE POLICY g10_cash_split_shop_read
  ON public.g10_exchange_cash_refund_links FOR SELECT TO ozzyl_app,ozzyl_exchange_writer
  USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
CREATE POLICY g10_cash_split_shop_insert
  ON public.g10_exchange_cash_refund_links FOR INSERT TO ozzyl_exchange_writer
  WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON public.g10_exchange_cash_refund_links FROM PUBLIC,ozzyl_app;
GRANT SELECT ON public.g10_exchange_cash_refund_links TO ozzyl_app;
GRANT SELECT,INSERT ON public.g10_exchange_cash_refund_links TO ozzyl_exchange_writer;

-- Replaces the PROVISIONAL 079 deferred allocation validator by forward
-- migration. Do not edit or checksum-rewrite already applied migrations.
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
     OR v_source.credit_minor<>NEW.allocated_minor+v_cash
     OR v_source.refund_minor<>v_source.credit_minor
     OR v_total<>v_source.credit_minor
     OR v_count<>(CASE WHEN v_cash>0 THEN 2 ELSE 1 END)
  THEN RAISE EXCEPTION 'G10_ALLOCATION_EVIDENCE_MISMATCH' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END; $g10$;

CREATE FUNCTION public.g10_assert_cash_refund_link()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
SET search_path=pg_catalog,public AS $g10$
DECLARE v_valid boolean;
BEGIN
  SELECT a.original_return_id=NEW.original_return_id
    AND a.shop_id=NEW.shop_id
    AND r.partial_return_id=NEW.original_return_id
    AND r.invoice_id=a.original_invoice_id
    AND r.method='CASH'
    AND r.recorded_only=true
    AND r.amount_minor=NEW.physically_disbursed_minor
    AND p.refund_record_id=r.id
    AND p.shop_id=NEW.shop_id
    AND p.amount_minor=NEW.physically_disbursed_minor
    AND p.method='CASH'
    AND d.shop_id=NEW.shop_id
    AND d.event_kind='CASH_REFUND'
    AND d.amount_minor=NEW.physically_disbursed_minor
    INTO v_valid
    FROM public.g10_exchange_allocations a
    JOIN public.refund_records r ON r.shop_id=a.shop_id AND r.id=NEW.cash_refund_id
    JOIN public.cash_refund_payouts p ON p.shop_id=r.shop_id
      AND p.id=NEW.physical_payout_id
    JOIN public.cash_drawer_events d ON d.shop_id=p.shop_id AND d.id=p.id
    WHERE a.shop_id=NEW.shop_id AND a.id=NEW.allocation_id;
  IF v_valid IS DISTINCT FROM TRUE
  THEN RAISE EXCEPTION 'G10_PHYSICAL_REFUND_EVIDENCE_MISMATCH'
    USING ERRCODE='23514'; END IF;
  RETURN NEW;
END; $g10$;
CREATE CONSTRAINT TRIGGER g10_cash_split_evidence
AFTER INSERT ON public.g10_exchange_cash_refund_links
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION public.g10_assert_cash_refund_link();

-- Reuse the original 038 immutability guard for the new receipt table.
CREATE TRIGGER g10_cash_refund_link_immutable
  BEFORE UPDATE OR DELETE ON public.g10_exchange_cash_refund_links
  FOR EACH ROW EXECUTE FUNCTION public.cash_refund_payout_immutable();

-- The allocation's deferred INSERT trigger cannot catch a malicious second
-- external refund inserted in a LATER transaction. Validate all split refund
-- events at commit as well, preserving the historical one-per-event contract.
CREATE FUNCTION public.g10_assert_partial_refund_split()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
SET search_path=pg_catalog,public AS $g10$
DECLARE
  v_count bigint;
  v_external bigint;
  v_internal bigint;
  v_valid boolean;
BEGIN
  IF NEW.partial_return_id IS NULL THEN RETURN NEW; END IF;
  SELECT COUNT(*)::bigint,
    COUNT(*) FILTER(WHERE method<>'EXCHANGE_CREDIT')::bigint,
    COUNT(*) FILTER(WHERE method='EXCHANGE_CREDIT')::bigint
    INTO v_count,v_external,v_internal
    FROM public.refund_records
    WHERE shop_id=NEW.shop_id AND partial_return_id=NEW.partial_return_id;
  IF v_count>1 THEN
    SELECT (a.original_return_id=NEW.partial_return_id)
      AND l.original_return_id=NEW.partial_return_id
      AND l.cash_refund_id=r.id
      AND r.method='CASH'
      AND i.method='EXCHANGE_CREDIT'
      AND pr.refund_minor=(r.amount_minor+i.amount_minor)
      INTO v_valid
    FROM public.g10_exchange_allocations a
    JOIN public.g10_exchange_cash_refund_links l
      ON l.shop_id=a.shop_id AND l.allocation_id=a.id
    JOIN public.refund_records r ON r.shop_id=l.shop_id AND r.id=l.cash_refund_id
    JOIN public.refund_records i ON i.shop_id=a.shop_id AND i.id=a.original_refund_id
    JOIN public.invoice_order_partial_returns pr ON pr.shop_id=a.shop_id
      AND pr.id=a.original_return_id
    WHERE a.shop_id=NEW.shop_id AND a.original_return_id=NEW.partial_return_id;
    IF v_count<>2 OR v_external<>1 OR v_internal<>1 OR v_valid IS DISTINCT FROM TRUE
    THEN RAISE EXCEPTION 'G10_UNPAIRED_REFUND_SPLIT' USING ERRCODE='23514'; END IF;
  END IF;
  RETURN NEW;
END; $g10$;
CREATE CONSTRAINT TRIGGER g10_partial_return_cash_split_guard
AFTER INSERT ON public.refund_records
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
EXECUTE FUNCTION public.g10_assert_partial_refund_split();

COMMIT;
