-- REST-09D candidate: canonical prepared food ingredient consumption.
-- Never called from normal checkout. No public/normal app table mutation grant.
-- Owner-only explicit PREPARED confirmation, exactly one original KOT, G16 ACTIVE
-- and verified source WAC. GL/food-waste posting NOT enabled by this migration.
CREATE TABLE public.restaurant_preparation_intents(
 shop_id uuid NOT NULL,batch_id uuid NOT NULL,product_id uuid NOT NULL,
 source_location_id uuid NOT NULL,stock_movement_id uuid NOT NULL,
 required_base_units bigint NOT NULL CHECK(required_base_units BETWEEN 1 AND 1000000000),
 PRIMARY KEY(shop_id,batch_id,product_id),UNIQUE(shop_id,stock_movement_id),
 FOREIGN KEY(shop_id,batch_id) REFERENCES public.restaurant_preparation_batches(shop_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(shop_id,source_location_id,product_id) REFERENCES public.location_stock(shop_id,location_id,product_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 FOREIGN KEY(shop_id,stock_movement_id) REFERENCES public.stock_movements(shop_id,id) DEFERRABLE INITIALLY DEFERRED
);
ALTER TABLE public.restaurant_preparation_intents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.restaurant_preparation_intents FORCE ROW LEVEL SECURITY;
CREATE POLICY restaurant_preparation_intents_shop ON public.restaurant_preparation_intents FOR ALL
 USING(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON public.restaurant_preparation_intents FROM PUBLIC,ozzyl_app;
GRANT SELECT ON public.restaurant_preparation_intents TO ozzyl_app;
CREATE TRIGGER restaurant_preparation_intents_immutable BEFORE UPDATE OR DELETE
 ON public.restaurant_preparation_intents FOR EACH ROW EXECUTE FUNCTION public.restaurant_preparation_no_rewrite();

-- Only the no-login canonical poster can write a physical prepared event.
GRANT SELECT,INSERT ON public.restaurant_preparation_batches,public.restaurant_preparation_portions,
 public.restaurant_preparation_ingredients,public.restaurant_preparation_intents TO ozzyl_g16_bill_poster;
GRANT SELECT ON public.restaurant_kitchen_dispatches,public.restaurant_ticket_items,
 public.restaurant_tickets,public.restaurant_recipe_versions,public.restaurant_recipe_components,
 public.pharmacy_product_controls,public.cogs_opening_evidence,public.cogs_stock_events
 TO ozzyl_g16_bill_poster;
GRANT UPDATE(version) ON public.restaurant_tickets TO ozzyl_g16_bill_poster;
GRANT EXECUTE ON FUNCTION public.restaurant_scaffold_write_allowed_locked(uuid,text,uuid,boolean)
 TO ozzyl_g16_bill_poster;

-- The existing 055 sidecar may still ignore regular OUT. It is verified WAC
-- only for an exact, immutable, definer-owned source intent AND matching G16
-- physical location event in the same transaction. No general OUT promotion.

-- Preserve the latest SQL206 pharmacy, G16, transfer-loss, original cost
-- and supplier-return branches. Fail on any unexpected predecessor.
-- A whole-function copy of the original SQL055 would REGRESS these guards.
DO $restaurant_cogs_patch$
DECLARE
 f text;
 needle text:=$needle$ELSIF NEW.kind='SALE' OR ($needle$;
 replacement text:=$replacement$ELSIF NEW.kind='SALE' OR (
       NEW.kind='OUT' AND session_user='ozzyl_app'
       AND current_user='ozzyl_g16_bill_poster'
       AND NEW.invoice_line_id IS NULL AND NEW.purchase_receipt_line_id IS NULL
       AND NEW.location_id IS NOT NULL AND NEW.delta_pieces<0
       AND NEW.before_pieces+NEW.delta_pieces=NEW.after_pieces
       AND EXISTS(
         SELECT 1 FROM public.restaurant_preparation_intents ri
         JOIN public.restaurant_preparation_batches rb ON rb.shop_id=ri.shop_id AND rb.id=ri.batch_id
         JOIN public.location_stock_events le ON le.shop_id=ri.shop_id
           AND le.location_id=ri.source_location_id AND le.product_id=ri.product_id
           AND le.source_kind='ADJUST' AND le.source_id=ri.stock_movement_id
           AND le.delta_physical_base=-ri.required_base_units
           AND le.delta_reserved_base=0 AND le.actor_user_id=rb.prepared_by
           AND le.xmin::text=pg_current_xact_id()::text
         WHERE ri.shop_id=NEW.shop_id AND ri.product_id=NEW.product_id
           AND ri.stock_movement_id=NEW.id AND ri.required_base_units=-NEW.delta_pieces
           AND ri.source_location_id=NEW.location_id AND rb.prepared_by=NEW.actor_user_id
           AND rb.shop_id=nullif(current_setting('app.shop_id',true),'')::uuid
           AND NEW.reason='Restaurant prepared KOT '||rb.ticket_id::text
       )
    ) OR ($replacement$;
BEGIN
 SELECT pg_get_functiondef('public.cogs_record_stock_movement()'::regprocedure) INTO f;
 IF (length(f)-length(replace(f,needle,'')))/length(needle)<>1
    OR position('pharmacy_g16_held_relocations' IN f)=0
 THEN RAISE EXCEPTION 'RESTAURANT_COGS_PREDECESSOR_MISMATCH'; END IF;
 EXECUTE replace(f,needle,replacement);
END $restaurant_cogs_patch$;

-- Generic OUT must not be able to forge restaurant preparation provenance.
CREATE FUNCTION public.restaurant_preparation_out_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 IF NEW.kind='OUT' AND NEW.reason LIKE 'Restaurant prepared KOT %' THEN
   IF session_user<>'ozzyl_app' OR current_user<>'ozzyl_g16_bill_poster'
     OR NOT EXISTS(SELECT 1 FROM public.restaurant_preparation_intents i
       JOIN public.restaurant_preparation_batches b ON b.shop_id=i.shop_id AND b.id=i.batch_id
       WHERE i.shop_id=NEW.shop_id AND i.stock_movement_id=NEW.id
         AND i.product_id=NEW.product_id AND i.source_location_id=NEW.location_id
         AND i.required_base_units=-NEW.delta_pieces
         AND b.prepared_by=NEW.actor_user_id
         AND NEW.reason='Restaurant prepared KOT '||b.ticket_id::text)
   THEN RAISE EXCEPTION 'RESTAURANT_PREPARED_SOURCE_INVALID' USING ERRCODE='42501'; END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.restaurant_preparation_out_guard() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER restaurant_preparation_out_evidence BEFORE INSERT ON public.stock_movements
 FOR EACH ROW EXECUTE FUNCTION public.restaurant_preparation_out_guard();
