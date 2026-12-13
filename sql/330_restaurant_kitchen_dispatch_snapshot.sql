-- REST-06: immutable, tenant-scoped KOT queue snapshot; this records
-- kitchen submission, NOT a physical printer acknowledgement or stock posting.
CREATE TABLE public.restaurant_kitchen_dispatches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES public.shops(id),
  ticket_id uuid NOT NULL,
  ticket_version bigint NOT NULL CHECK(ticket_version>=1),
  request_key text NOT NULL CHECK(request_key ~ '^[A-Za-z0-9_-]{16,100}$'),
  snapshot_sha256 text NOT NULL CHECK(snapshot_sha256 ~ '^[a-f0-9]{64}$'),
  snapshot_json jsonb NOT NULL CHECK(jsonb_typeof(snapshot_json)='object'),
  submitted_by uuid NOT NULL REFERENCES public.users(id),
  queued_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  UNIQUE(shop_id,id),
  UNIQUE(shop_id,ticket_id),
  UNIQUE(shop_id,ticket_id,request_key),
  CONSTRAINT restaurant_kitchen_ticket_fk FOREIGN KEY(shop_id,ticket_id)
    REFERENCES public.restaurant_tickets(shop_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE INDEX restaurant_kitchen_dispatches_shop_recent
 ON public.restaurant_kitchen_dispatches(shop_id,queued_at DESC,id DESC);
ALTER TABLE public.restaurant_kitchen_dispatches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.restaurant_kitchen_dispatches FORCE ROW LEVEL SECURITY;
CREATE POLICY restaurant_kitchen_dispatches_shop_scope
 ON public.restaurant_kitchen_dispatches FOR ALL
 USING (shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK (shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON public.restaurant_kitchen_dispatches FROM PUBLIC;
GRANT SELECT,INSERT ON public.restaurant_kitchen_dispatches TO ozzyl_app;
