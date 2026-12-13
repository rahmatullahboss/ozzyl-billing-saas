-- OPS04: Shop-selected non-clinical product-to-reference binding history.
-- Suggestions only. No dispensing, checkout price, approval or global catalog writer.
-- Namespace 306 follows Main Restaurant 301-303 and Pharmacy 304-305.
CREATE TABLE public.pharmacy_reference_binding_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 shop_id uuid NOT NULL,
 product_id uuid NOT NULL,
 reference_id uuid,
 action text NOT NULL CHECK(action IN ('LINK','UNLINK')),
 reference_price_base_units bigint,
 actor_user_id uuid NOT NULL REFERENCES public.users(id),
 evidence_reference text NOT NULL CHECK(length(btrim(evidence_reference)) BETWEEN 8 AND 200),
 event_key text NOT NULL CHECK(event_key ~ '^[A-Za-z0-9_-]{16,100}$'),
 request_sha256 text NOT NULL CHECK(request_sha256 ~ '^[a-f0-9]{64}$'),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(shop_id,product_id) REFERENCES public.catalog_products(shop_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(reference_id) REFERENCES public.medicine_reference_catalog(id) ON DELETE RESTRICT,
 UNIQUE(shop_id,product_id,event_key),
 CHECK((action='LINK' AND reference_id IS NOT NULL AND reference_price_base_units BETWEEN 1 AND 1000000000)
   OR (action='UNLINK' AND reference_id IS NULL AND reference_price_base_units IS NULL))
);
CREATE INDEX pharmacy_reference_binding_recent ON public.pharmacy_reference_binding_events(shop_id,product_id,recorded_at DESC,id DESC);
ALTER TABLE public.pharmacy_reference_binding_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pharmacy_reference_binding_events FORCE ROW LEVEL SECURITY;
CREATE POLICY pharmacy_reference_binding_shop ON public.pharmacy_reference_binding_events
 USING (shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON public.pharmacy_reference_binding_events FROM PUBLIC,ozzyl_app;
GRANT SELECT,INSERT ON public.pharmacy_reference_binding_events TO ozzyl_app;
CREATE FUNCTION public.pharmacy_reference_binding_immutable() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog AS $fn$
BEGIN
 RAISE EXCEPTION 'PHARMACY_REFERENCE_BINDING_IMMUTABLE' USING ERRCODE='23514';
END $fn$;
REVOKE ALL ON FUNCTION public.pharmacy_reference_binding_immutable() FROM PUBLIC;
CREATE TRIGGER pharmacy_reference_binding_immutable BEFORE UPDATE OR DELETE OR TRUNCATE
 ON public.pharmacy_reference_binding_events FOR EACH STATEMENT EXECUTE FUNCTION public.pharmacy_reference_binding_immutable();
CREATE VIEW public.pharmacy_reference_current_links WITH (security_invoker=true,security_barrier=true) AS
 SELECT DISTINCT ON(shop_id,product_id)
    shop_id,product_id,reference_id,action,reference_price_base_units,
    actor_user_id,evidence_reference,recorded_at,event_key,id AS binding_event_id
 FROM public.pharmacy_reference_binding_events
 ORDER BY shop_id,product_id,recorded_at DESC,id DESC;
REVOKE ALL ON public.pharmacy_reference_current_links FROM PUBLIC;
GRANT SELECT ON public.pharmacy_reference_current_links TO ozzyl_app;
