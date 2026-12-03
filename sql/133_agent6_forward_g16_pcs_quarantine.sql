-- A00 admission required. Append-only owner disposition evidence, not a second stock ledger.
CREATE TABLE public.g16_pcs_quarantine_events(
 shop_id uuid NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),
 product_id uuid NOT NULL,source_location_id uuid NOT NULL,destination_location_id uuid NOT NULL,
 action text NOT NULL CHECK(action IN('HOLD_DAMAGE','HOLD_EXPIRY','HOLD_INSPECTION','RELEASE')),
 quantity_base bigint NOT NULL CHECK(quantity_base BETWEEN 1 AND 1000000000),
 origin_hold_id uuid,origin_transfer_event_id uuid,actor_user_id uuid NOT NULL,inspection_evidence text NOT NULL CHECK(length(btrim(inspection_evidence)) BETWEEN 12 AND 1000),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(shop_id,id),
 FOREIGN KEY(shop_id,product_id) REFERENCES public.catalog_products(shop_id,id),
 FOREIGN KEY(shop_id,source_location_id) REFERENCES public.inventory_locations(shop_id,id),
 FOREIGN KEY(shop_id,destination_location_id) REFERENCES public.inventory_locations(shop_id,id),
 FOREIGN KEY(shop_id,actor_user_id) REFERENCES public.memberships(shop_id,user_id),
 FOREIGN KEY(shop_id,origin_hold_id) REFERENCES public.g16_pcs_quarantine_events(shop_id,id),
 FOREIGN KEY(shop_id,origin_transfer_event_id) REFERENCES public.branch_transfer_events(shop_id,id),
 CHECK(source_location_id<>destination_location_id),
 CHECK(CASE WHEN action='RELEASE' THEN num_nonnulls(origin_hold_id,origin_transfer_event_id)=1
 ELSE num_nonnulls(origin_hold_id,origin_transfer_event_id)=0 END)
);
CREATE INDEX g16_pcs_quarantine_origin_idx ON public.g16_pcs_quarantine_events(shop_id,origin_hold_id);
CREATE INDEX g16_pcs_quarantine_transfer_origin_idx ON public.g16_pcs_quarantine_events(shop_id,origin_transfer_event_id,product_id);
ALTER TABLE public.g16_pcs_quarantine_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.g16_pcs_quarantine_events FORCE ROW LEVEL SECURITY;
CREATE POLICY g16_pcs_quarantine_scope ON public.g16_pcs_quarantine_events
 USING(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON public.g16_pcs_quarantine_events FROM PUBLIC,ozzyl_app;
GRANT SELECT,INSERT ON public.g16_pcs_quarantine_events TO ozzyl_g16_executor;
