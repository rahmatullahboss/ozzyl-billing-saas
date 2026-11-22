-- QA-only A00 adaptation of Agent E manufacturer GRN evidence, following combined 77.
-- No new posting privilege. Reuse dedicated read-only, tenant-scoped verifier.
-- Existing historical labels remain unknown: NEVER backfill from mutable master.
ALTER TABLE public.pharmacy_batches ADD COLUMN manufacturer_snapshot text
 CHECK(manufacturer_snapshot IS NULL OR length(btrim(manufacturer_snapshot)) BETWEEN 2 AND 160);
CREATE FUNCTION public.pharmacy_grn_manufacturer_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $fn$
BEGIN
 IF TG_OP='INSERT' THEN
   IF NEW.manufacturer_snapshot IS NULL OR NEW.manufacturer_snapshot<>btrim(NEW.manufacturer_snapshot)
   THEN RAISE EXCEPTION 'PHARMACY_GRN_MANUFACTURER_REQUIRED' USING ERRCODE='23514'; END IF;
 ELSIF NEW.manufacturer_snapshot IS DISTINCT FROM OLD.manufacturer_snapshot THEN
   RAISE EXCEPTION 'PHARMACY_GRN_MANUFACTURER_IMMUTABLE' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION public.pharmacy_grn_manufacturer_guard() FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
ALTER FUNCTION public.pharmacy_grn_manufacturer_guard() OWNER TO ozzyl_g16_pharmacy_verifier;
CREATE TRIGGER pharmacy_grn_manufacturer_guard BEFORE INSERT OR UPDATE ON public.pharmacy_batches
 FOR EACH ROW EXECUTE FUNCTION public.pharmacy_grn_manufacturer_guard();

-- Exact original acquisition evidence, not a second ledger or COGS posting.
-- Preserve integer total minor units and base quantity as a rational cost basis.
CREATE VIEW public.pharmacy_original_grn_cost_evidence WITH (security_invoker=true,security_barrier=true) AS
 SELECT b.shop_id,b.id AS batch_id,b.product_id,b.manufacturer_snapshot,
        l.id AS purchase_receipt_line_id,l.receipt_id,l.order_id,
        l.received_base_units AS original_base,l.received_cost_minor AS original_cost_minor,
        m.id AS original_movement_id,e.id AS original_receive_event_id
 FROM public.pharmacy_batches b
 JOIN public.purchase_receipt_lines l ON l.shop_id=b.shop_id AND l.id=b.purchase_receipt_line_id AND l.product_id=b.product_id
 JOIN public.stock_movements m ON m.shop_id=l.shop_id AND m.purchase_receipt_line_id=l.id AND m.product_id=l.product_id
   AND m.kind='PURCHASE' AND m.delta_pieces=l.received_base_units
   AND m.before_pieces=l.stock_before AND m.after_pieces=l.stock_after
 JOIN public.pharmacy_batch_events e ON e.shop_id=b.shop_id AND e.batch_id=b.id AND e.product_id=b.product_id
   AND e.stock_movement_id=m.id AND e.kind='RECEIVE' AND e.pieces=l.received_base_units
   AND e.saleable_delta=l.received_base_units AND e.quarantine_delta=0
 WHERE b.shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid
   AND l.received_base_units>0 AND l.received_cost_minor>=0;
REVOKE ALL ON public.pharmacy_original_grn_cost_evidence FROM PUBLIC,ozzyl_app;
GRANT SELECT ON public.pharmacy_original_grn_cost_evidence TO ozzyl_app;

-- Prevent changes to original cost and quantity of medicine receipt evidence,
-- even by an executor with broader legacy GRN write permissions.
CREATE FUNCTION public.pharmacy_original_grn_line_immutable() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
BEGIN
 IF OLD.shop_id IS DISTINCT FROM NULLIF(current_setting('app.shop_id',true),'')::uuid THEN
   RAISE EXCEPTION 'PHARMACY_GRN_COST_SCOPE_REQUIRED' USING ERRCODE='42501';
 END IF;
 IF EXISTS(SELECT 1 FROM public.pharmacy_batches b WHERE b.shop_id=OLD.shop_id
    AND b.product_id=OLD.product_id AND b.purchase_receipt_line_id=OLD.id)
 THEN RAISE EXCEPTION 'PHARMACY_GRN_COST_SOURCE_IMMUTABLE' USING ERRCODE='23514'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $fn$;
ALTER FUNCTION public.pharmacy_original_grn_line_immutable() OWNER TO ozzyl_g16_pharmacy_verifier;
REVOKE ALL ON FUNCTION public.pharmacy_original_grn_line_immutable() FROM PUBLIC,ozzyl_app,ozzyl_g16_executor;
CREATE TRIGGER pharmacy_original_grn_line_immutable BEFORE UPDATE OR DELETE ON public.purchase_receipt_lines
 FOR EACH ROW EXECUTE FUNCTION public.pharmacy_original_grn_line_immutable();
