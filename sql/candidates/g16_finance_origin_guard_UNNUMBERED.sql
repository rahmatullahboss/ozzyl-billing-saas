-- G16-FIN additive candidate, NOT enrolled in the production migration manifest.
-- Requires g16_location_runtime_UNNUMBERED.sql and the existing 036/038 ledger.
-- A00 must serialize schema enrollment AFTER G16 + MUS writers are integrated.
-- Historical NULL branches are deliberately not backfilled or imputed.

-- Void is a distinct handling event, not a rewrite of issue_branch_id.
ALTER TABLE public.invoices ADD COLUMN void_branch_id uuid;
ALTER TABLE public.invoices ADD CONSTRAINT g16_fin_void_branch_fk
  FOREIGN KEY(shop_id,void_branch_id) REFERENCES public.branches(shop_id,id);
-- The ordinary application role may set this source only while performing
-- its existing guarded void transition; the trigger prevents later rewriting.
GRANT UPDATE(void_branch_id) ON public.invoices TO ozzyl_app;

-- Preserve the original issuing branch for every later payment, refund, void,
-- handover or shift event. Only a new sale INSERT can choose the source.
CREATE FUNCTION public.g16_fin_invoice_source_guard() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='UPDATE' THEN
    IF NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'G16_FIN_ISSUED_AT_IMMUTABLE' USING ERRCODE='23514';
    END IF;
    IF OLD.void_branch_id IS NOT NULL
       AND NEW.void_branch_id IS DISTINCT FROM OLD.void_branch_id THEN
      RAISE EXCEPTION 'G16_FIN_VOID_BRANCH_IMMUTABLE' USING ERRCODE='23514';
    END IF;
    IF NEW.issue_branch_id IS DISTINCT FROM OLD.issue_branch_id THEN
      RAISE EXCEPTION 'G16_FIN_ISSUE_BRANCH_IMMUTABLE' USING ERRCODE='23514';
    END IF;
  END IF;
  IF NEW.status<>'VOIDED' AND NEW.void_branch_id IS NOT NULL THEN
    RAISE EXCEPTION 'G16_FIN_VOID_SOURCE_WITHOUT_VOID' USING ERRCODE='23514';
  END IF;
  IF EXISTS(SELECT 1 FROM public.g16_shop_authority a
    WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE')
    AND NEW.status='VOIDED' AND NEW.void_branch_id IS NULL THEN
    RAISE EXCEPTION 'G16_FIN_VOID_BRANCH_REQUIRED' USING ERRCODE='23514';
  END IF;
  IF TG_OP='UPDATE' THEN RETURN NEW; END IF;
  IF EXISTS(SELECT 1 FROM public.g16_shop_authority a
    WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE')
    AND NEW.issue_branch_id IS NULL THEN
    RAISE EXCEPTION 'G16_FIN_ISSUE_BRANCH_REQUIRED' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER g16_fin_invoice_source_guard
  BEFORE INSERT OR UPDATE ON public.invoices FOR EACH ROW
  EXECUTE FUNCTION public.g16_fin_invoice_source_guard();

-- New source events in ACTIVE mode must explicitly carry their true event
-- branch. A payment/refund is a distinct event from the immutable issuing
-- branch; do not silently attribute it to the originating sale branch.
CREATE FUNCTION public.g16_fin_money_source_guard() RETURNS trigger
  LANGUAGE plpgsql AS $$
DECLARE event_branch uuid;
BEGIN
  IF TG_TABLE_NAME='invoice_payments' THEN
    event_branch:=NEW.collected_branch_id;
  ELSE
    event_branch:=NEW.refund_branch_id;
  END IF;
  IF EXISTS(SELECT 1 FROM public.g16_shop_authority a
    WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE')
    AND event_branch IS NULL THEN
    RAISE EXCEPTION 'G16_FIN_MONEY_EVENT_BRANCH_REQUIRED' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER g16_fin_payment_source_guard
  BEFORE INSERT ON public.invoice_payments FOR EACH ROW
  EXECUTE FUNCTION public.g16_fin_money_source_guard();
CREATE TRIGGER g16_fin_refund_source_guard
  BEFORE INSERT ON public.refund_records FOR EACH ROW
  EXECUTE FUNCTION public.g16_fin_money_source_guard();

CREATE FUNCTION public.g16_fin_cash_source_guard() RETURNS trigger
  LANGUAGE plpgsql AS $$
DECLARE shift_branch uuid;payment_branch uuid;
BEGIN
  IF TG_TABLE_NAME='cash_shifts' THEN
    IF TG_OP='UPDATE' AND NEW.branch_id IS DISTINCT FROM OLD.branch_id THEN
      RAISE EXCEPTION 'G16_FIN_SHIFT_BRANCH_IMMUTABLE' USING ERRCODE='23514';
    END IF;
    IF EXISTS(SELECT 1 FROM public.g16_shop_authority a
      WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE')
      AND NEW.branch_id IS NULL THEN
      RAISE EXCEPTION 'G16_FIN_SHIFT_BRANCH_REQUIRED' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
  END IF;
  SELECT s.branch_id INTO shift_branch
  FROM public.cash_shifts s WHERE s.shop_id=NEW.shop_id AND s.id=NEW.shift_id;
  -- The ORIGINAL restricted 038 confirm_physical_cash_refund() inserts the
  -- verified payout row first, then its same-ID cash drawer event. Its legacy
  -- INSERT has no branch argument. Attribute ONLY this physically executed
  -- event from that immutable payout's actual OPEN shift, not the invoice,
  -- initiating cashier, assumed shop branch or a caller-supplied branch.
  -- Other direct or unproven drawer inserts are NEVER auto-attributed.
  IF NEW.event_kind='CASH_REFUND' AND NEW.branch_id IS NULL
    AND EXISTS(SELECT 1 FROM public.cash_refund_payouts p
      WHERE p.shop_id=NEW.shop_id AND p.id=NEW.id
        AND p.shift_id=NEW.shift_id
        AND p.cashier_user_id=NEW.cashier_user_id
        AND p.owner_user_id=NEW.actor_user_id
        AND p.amount_minor=NEW.amount_minor
        AND p.physically_disbursed_at=NEW.recorded_at)
  THEN NEW.branch_id:=shift_branch;
  END IF;
  IF NEW.branch_id IS DISTINCT FROM shift_branch THEN
    RAISE EXCEPTION 'G16_FIN_DRAWER_SOURCE_MISMATCH' USING ERRCODE='23514';
  END IF;
  IF NEW.invoice_payment_id IS NOT NULL THEN
    SELECT p.collected_branch_id INTO payment_branch
    FROM public.invoice_payments p
    WHERE p.shop_id=NEW.shop_id AND p.id=NEW.invoice_payment_id;
    IF NEW.branch_id IS DISTINCT FROM payment_branch THEN
      RAISE EXCEPTION 'G16_FIN_PAYMENT_DRAWER_MISMATCH' USING ERRCODE='23514';
    END IF;
  END IF;
  IF EXISTS(SELECT 1 FROM public.g16_shop_authority a
    WHERE a.shop_id=NEW.shop_id AND a.mode='ACTIVE')
    AND NEW.branch_id IS NULL THEN
    RAISE EXCEPTION 'G16_FIN_DRAWER_BRANCH_REQUIRED' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER g16_fin_shift_source_guard
  BEFORE INSERT OR UPDATE ON public.cash_shifts FOR EACH ROW
  EXECUTE FUNCTION public.g16_fin_cash_source_guard();
CREATE TRIGGER g16_fin_drawer_source_guard
  BEFORE INSERT ON public.cash_drawer_events FOR EACH ROW
  EXECUTE FUNCTION public.g16_fin_cash_source_guard();

-- Event-date access paths; no new ledger, no amount update grants.
CREATE INDEX g16_fin_invoice_void_branch_date ON public.invoices
  (shop_id,void_branch_id,voided_at,id) WHERE void_branch_id IS NOT NULL;
CREATE INDEX g16_fin_payment_branch_date ON public.invoice_payments
  (shop_id,collected_branch_id,received_at,id) WHERE collected_branch_id IS NOT NULL;
CREATE INDEX g16_fin_refund_branch_date ON public.refund_records
  (shop_id,refund_branch_id,recorded_at,id) WHERE refund_branch_id IS NOT NULL;
CREATE INDEX g16_fin_shift_branch_date ON public.cash_shifts
  (shop_id,branch_id,opened_at,id) WHERE branch_id IS NOT NULL;
CREATE INDEX g16_fin_drawer_branch_date ON public.cash_drawer_events
  (shop_id,branch_id,recorded_at,id) WHERE branch_id IS NOT NULL;
