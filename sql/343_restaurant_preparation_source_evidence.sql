-- REST-09C: immutable preparation/ingredient source identity.
-- Staging schema only: NO stock, valuation, journal or invoice mutation.
-- No normal app INSERT/UPDATE/DELETE; consumer grant comes with independently tested restricted writer.
CREATE TABLE public.restaurant_preparation_batches (
  shop_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL,
  kitchen_dispatch_id uuid NOT NULL,
  source_location_id uuid NOT NULL,
  request_key text NOT NULL CHECK(request_key ~ '^[A-Za-z0-9_-]{16,100}$'),
  original_kot_sha256 text NOT NULL CHECK(original_kot_sha256 ~ '^[a-f0-9]{64}$'),
  ingredient_evidence_sha256 text NOT NULL CHECK(ingredient_evidence_sha256 ~ '^[a-f0-9]{64}$'),
  batch_fingerprint text NOT NULL CHECK(batch_fingerprint ~ '^[a-f0-9]{64}$'),
  prepared_by uuid NOT NULL REFERENCES public.users(id),
  recorded_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  PRIMARY KEY(shop_id,id),
  UNIQUE(shop_id,ticket_id,request_key),
  UNIQUE(shop_id,id,ticket_id),
  FOREIGN KEY(shop_id,ticket_id) REFERENCES public.restaurant_tickets(shop_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  FOREIGN KEY(shop_id,kitchen_dispatch_id) REFERENCES public.restaurant_kitchen_dispatches(shop_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  FOREIGN KEY(shop_id,source_location_id) REFERENCES public.inventory_locations(shop_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE INDEX restaurant_preparation_batches_by_ticket
 ON public.restaurant_preparation_batches(shop_id,ticket_id,recorded_at,id);

CREATE TABLE public.restaurant_preparation_portions (
  shop_id uuid NOT NULL,
  batch_id uuid NOT NULL,
  ticket_id uuid NOT NULL,
  ticket_item_id uuid NOT NULL,
  newly_prepared_portions integer NOT NULL CHECK(newly_prepared_portions BETWEEN 1 AND 100000),
  original_kot_portions integer NOT NULL CHECK(original_kot_portions BETWEEN 1 AND 100000),
  original_recipe_sha256 text NOT NULL CHECK(original_recipe_sha256 ~ '^[a-f0-9]{64}$'),
  PRIMARY KEY(shop_id,batch_id,ticket_item_id),
  FOREIGN KEY(shop_id,batch_id,ticket_id) REFERENCES public.restaurant_preparation_batches(shop_id,id,ticket_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  FOREIGN KEY(shop_id,ticket_item_id) REFERENCES public.restaurant_ticket_items(shop_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CHECK(newly_prepared_portions<=original_kot_portions)
);
CREATE INDEX restaurant_preparation_portions_cumulative
 ON public.restaurant_preparation_portions(shop_id,ticket_id,ticket_item_id,batch_id);

-- A physical ingredient row is valid only with BOTH canonical G16 stock movement
-- and the original COGS event (not a catalog-estimated cost).
-- DEFERRABLE links let one restricted transaction insert its rows before source
-- movement triggers run, while ensuring no half-posted commitment can commit.
CREATE TABLE public.restaurant_preparation_ingredients (
  shop_id uuid NOT NULL,
  batch_id uuid NOT NULL,
  product_id uuid NOT NULL,
  source_location_id uuid NOT NULL,
  unit_code text NOT NULL CHECK(unit_code IN ('PCS','KG','G','L','ML','M','CM')),
  consumed_base_units bigint NOT NULL CHECK(consumed_base_units BETWEEN 1 AND 1000000000),
  stock_movement_id uuid NOT NULL,
  cogs_stock_event_id uuid NOT NULL,
  verified_cost_minor bigint NOT NULL CHECK(verified_cost_minor BETWEEN 0 AND 9007199254740991),
  original_cost_source_digest text NOT NULL CHECK(original_cost_source_digest ~ '^[a-f0-9]{64}$'),
  PRIMARY KEY(shop_id,batch_id,product_id),
  UNIQUE(shop_id,stock_movement_id),
  UNIQUE(shop_id,cogs_stock_event_id),
  FOREIGN KEY(shop_id,batch_id) REFERENCES public.restaurant_preparation_batches(shop_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  FOREIGN KEY(shop_id,source_location_id,product_id) REFERENCES public.location_stock(shop_id,location_id,product_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT restaurant_preparation_ingredient_movement_fk FOREIGN KEY(shop_id,stock_movement_id)
    REFERENCES public.stock_movements(shop_id,id) DEFERRABLE INITIALLY DEFERRED,
  CONSTRAINT restaurant_preparation_ingredient_cost_fk FOREIGN KEY(shop_id,cogs_stock_event_id)
    REFERENCES public.cogs_stock_events(shop_id,id) DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX restaurant_preparation_ingredients_by_product
 ON public.restaurant_preparation_ingredients(shop_id,product_id,batch_id);

-- Keep accounting classification append-only. Neither a recorded refund nor
-- an abandoned dish can silently restore consumed raw ingredient stock.
CREATE TABLE public.restaurant_preparation_dispositions (
  shop_id uuid NOT NULL,
  batch_id uuid NOT NULL,
  disposition text NOT NULL CHECK(disposition IN ('FOOD_SOLD','FOOD_WASTE')),
  related_invoice_id uuid,
  reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 5 AND 300),
  recorded_by uuid NOT NULL REFERENCES public.users(id),
  recorded_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  PRIMARY KEY(shop_id,batch_id),
  FOREIGN KEY(shop_id,batch_id) REFERENCES public.restaurant_preparation_batches(shop_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  FOREIGN KEY(shop_id,related_invoice_id) REFERENCES public.invoices(shop_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CHECK((disposition='FOOD_SOLD')=(related_invoice_id IS NOT NULL))
);

CREATE FUNCTION public.restaurant_preparation_no_rewrite()
RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN RAISE EXCEPTION 'RESTAURANT_PREPARATION_IMMUTABLE' USING ERRCODE='23514'; END
$$;
REVOKE ALL ON FUNCTION public.restaurant_preparation_no_rewrite() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER restaurant_preparation_batches_immutable BEFORE UPDATE OR DELETE
 ON public.restaurant_preparation_batches FOR EACH ROW EXECUTE FUNCTION public.restaurant_preparation_no_rewrite();
CREATE TRIGGER restaurant_preparation_portions_immutable BEFORE UPDATE OR DELETE
 ON public.restaurant_preparation_portions FOR EACH ROW EXECUTE FUNCTION public.restaurant_preparation_no_rewrite();
CREATE TRIGGER restaurant_preparation_ingredients_immutable BEFORE UPDATE OR DELETE
 ON public.restaurant_preparation_ingredients FOR EACH ROW EXECUTE FUNCTION public.restaurant_preparation_no_rewrite();
CREATE TRIGGER restaurant_preparation_dispositions_immutable BEFORE UPDATE OR DELETE
 ON public.restaurant_preparation_dispositions FOR EACH ROW EXECUTE FUNCTION public.restaurant_preparation_no_rewrite();

ALTER TABLE public.restaurant_preparation_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.restaurant_preparation_batches FORCE ROW LEVEL SECURITY;
CREATE POLICY restaurant_preparation_batches_shop ON public.restaurant_preparation_batches FOR ALL
 USING(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid);
ALTER TABLE public.restaurant_preparation_portions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.restaurant_preparation_portions FORCE ROW LEVEL SECURITY;
CREATE POLICY restaurant_preparation_portions_shop ON public.restaurant_preparation_portions FOR ALL
 USING(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid);
ALTER TABLE public.restaurant_preparation_ingredients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.restaurant_preparation_ingredients FORCE ROW LEVEL SECURITY;
CREATE POLICY restaurant_preparation_ingredients_shop ON public.restaurant_preparation_ingredients FOR ALL
 USING(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid);
ALTER TABLE public.restaurant_preparation_dispositions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.restaurant_preparation_dispositions FORCE ROW LEVEL SECURITY;
CREATE POLICY restaurant_preparation_dispositions_shop ON public.restaurant_preparation_dispositions FOR ALL
 USING(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid);

REVOKE ALL ON public.restaurant_preparation_batches,
 public.restaurant_preparation_portions,public.restaurant_preparation_ingredients,
 public.restaurant_preparation_dispositions FROM PUBLIC,ozzyl_app;
GRANT SELECT ON public.restaurant_preparation_batches,public.restaurant_preparation_portions,
 public.restaurant_preparation_ingredients,public.restaurant_preparation_dispositions TO ozzyl_app;
-- The ordinary runtime has no INSERT, UPDATE, DELETE, TRUNCATE, or journal EXECUTE.
