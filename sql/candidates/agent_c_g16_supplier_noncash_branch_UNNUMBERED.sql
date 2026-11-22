-- Agent C QA-only candidate; no historical backfill and no new money ledger.
ALTER TABLE public.purchase_supplier_payments ADD COLUMN settlement_branch_id uuid,
  ADD CONSTRAINT g16_supplier_payment_branch_fk FOREIGN KEY(shop_id,settlement_branch_id) REFERENCES public.branches(shop_id,id),
  ADD CONSTRAINT g16_supplier_payment_noncash_branch_check CHECK(settlement_branch_id IS NULL OR method IN('MANUAL_BANK','MANUAL_MOBILE'));
ALTER TABLE public.purchase_supplier_refund_receipts ADD COLUMN settlement_branch_id uuid,
  ADD CONSTRAINT g16_supplier_receipt_branch_fk FOREIGN KEY(shop_id,settlement_branch_id) REFERENCES public.branches(shop_id,id),
  ADD CONSTRAINT g16_supplier_receipt_noncash_branch_check CHECK(settlement_branch_id IS NULL OR method IN('MANUAL_BANK','MANUAL_MOBILE'));
-- Existing original INSERT and immutable grants remain unchanged. NULL remains
-- unattributed, including old clients; cash branch is still the actual drawer.
CREATE FUNCTION public.g16_supplier_noncash_branch_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 IF NEW.settlement_branch_id IS NULL THEN RETURN NEW; END IF;
 IF NEW.method NOT IN('MANUAL_BANK','MANUAL_MOBILE')
    OR NEW.shop_id IS DISTINCT FROM NULLIF(current_setting('app.shop_id',true),'')::uuid
    OR NOT EXISTS(SELECT 1 FROM public.g16_shop_authority WHERE shop_id=NEW.shop_id AND mode='ACTIVE')
 THEN RAISE EXCEPTION 'G16_SUPPLIER_NONCASH_BRANCH_INVALID' USING ERRCODE='23514'; END IF;
 -- Authenticate the original actor and lock the actual active branch using
 -- the existing protected authorizers. No caller-supplied role/evidence.
 IF NULLIF(current_setting('app.g16_supplier_session_hash',true),'') IS NULL THEN
   RAISE EXCEPTION 'G16_SUPPLIER_NONCASH_SESSION_REQUIRED' USING ERRCODE='42501';
 END IF;
 PERFORM public.g16_assert_actor(NEW.shop_id,NEW.recorded_by,NULLIF(current_setting('app.g16_supplier_session_hash',true),''),'OWNER',true);
 PERFORM public.g16_lock_active_branch(NEW.shop_id,NEW.settlement_branch_id,NEW.recorded_by,'OWNER');
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.g16_supplier_noncash_branch_guard() FROM PUBLIC;
CREATE TRIGGER g16_supplier_payment_noncash_branch_guard BEFORE INSERT ON public.purchase_supplier_payments
 FOR EACH ROW EXECUTE FUNCTION public.g16_supplier_noncash_branch_guard();
CREATE TRIGGER g16_supplier_receipt_noncash_branch_guard BEFORE INSERT ON public.purchase_supplier_refund_receipts
 FOR EACH ROW EXECUTE FUNCTION public.g16_supplier_noncash_branch_guard();
