-- QA-only. Original tracked refund allocation becomes mandatory after admission.
-- No second financial ledger, no historical updates or inferred allocations.
CREATE FUNCTION public.g16_tracked_refund_allocation_required() RETURNS boolean
 LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog,public AS $$ SELECT true $$;
REVOKE ALL ON FUNCTION public.g16_tracked_refund_allocation_required() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.g16_tracked_refund_allocation_required() TO ozzyl_app;
CREATE FUNCTION public.g16_tracked_refund_allocation_complete_guard() RETURNS trigger
 LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
DECLARE linked numeric;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.g16_shop_authority WHERE shop_id=NEW.shop_id AND mode='ACTIVE')
 OR NOT EXISTS(SELECT 1 FROM public.invoices WHERE shop_id=NEW.shop_id AND id=NEW.invoice_id AND tracked_order)
 THEN RETURN NULL; END IF;
 IF NEW.method NOT IN('CASH','MANUAL_BANK','MANUAL_MOBILE')
 THEN RAISE EXCEPTION 'G16_TRACKED_REFUND_ALLOCATION_METHOD_INVALID' USING ERRCODE='23514'; END IF;
 SELECT COALESCE(sum(a.amount_minor::numeric),0) INTO linked
 FROM public.g16_refund_payment_allocations a
 JOIN public.invoice_payments p ON p.shop_id=a.shop_id AND p.id=a.payment_id AND p.invoice_id=NEW.invoice_id
 WHERE a.shop_id=NEW.shop_id AND a.invoice_id=NEW.invoice_id AND a.refund_id=NEW.id;
 IF linked<>NEW.amount_minor THEN
   RAISE EXCEPTION 'G16_TRACKED_REFUND_ALLOCATION_REQUIRED' USING ERRCODE='23514';
 END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.g16_tracked_refund_allocation_complete_guard() FROM PUBLIC,ozzyl_app;
CREATE CONSTRAINT TRIGGER g16_tracked_refund_allocation_complete_guard
 AFTER INSERT ON public.refund_records DEFERRABLE INITIALLY DEFERRED
 FOR EACH ROW EXECUTE FUNCTION public.g16_tracked_refund_allocation_complete_guard();
