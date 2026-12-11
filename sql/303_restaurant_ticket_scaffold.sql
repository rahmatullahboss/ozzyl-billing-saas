-- REST-01a: additive ticket scaffold (no KOT routing, no billing, no payment, no stock posting).
-- Tickets are operational drafts/orders; canonical bill/invoice remains existing /bills flow only.
CREATE TABLE IF NOT EXISTS public.restaurant_tickets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES public.shops(id),
  table_id UUID NOT NULL,
  ticket_no BIGINT NOT NULL CHECK (ticket_no >= 1),
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('DRAFT','OPEN','SENT_TO_KITCHEN','READY','SERVED','BILL_REQUESTED','BILLED','VOIDED','CANCELLED')),
  note TEXT CHECK (note IS NULL OR length(btrim(note)) BETWEEN 1 AND 500),
  opened_by UUID NOT NULL REFERENCES public.users(id),
  closed_by UUID REFERENCES public.users(id),
  opened_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  closed_at TIMESTAMPTZ,
  version BIGINT NOT NULL DEFAULT 1 CHECK (version >= 1),
  UNIQUE(shop_id, id),
  UNIQUE(shop_id, ticket_no),
  CONSTRAINT restaurant_tickets_shop_table_fk FOREIGN KEY (shop_id, table_id)
    REFERENCES public.restaurant_tables(shop_id, id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS restaurant_tickets_shop_status_opened
  ON public.restaurant_tickets(shop_id, status, opened_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS restaurant_tickets_shop_table_opened
  ON public.restaurant_tickets(shop_id, table_id, opened_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS public.restaurant_ticket_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES public.shops(id),
  ticket_id UUID NOT NULL,
  product_id UUID,
  name_snapshot TEXT NOT NULL CHECK (length(btrim(name_snapshot)) BETWEEN 1 AND 160),
  qty INTEGER NOT NULL CHECK (qty BETWEEN 1 AND 100000),
  note TEXT CHECK (note IS NULL OR length(btrim(note)) BETWEEN 1 AND 300),
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','SENT_TO_KITCHEN','READY','SERVED','VOIDED')),
  created_by UUID NOT NULL REFERENCES public.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(shop_id, id),
  CONSTRAINT restaurant_ticket_items_shop_ticket_fk FOREIGN KEY (shop_id, ticket_id)
    REFERENCES public.restaurant_tickets(shop_id, id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT restaurant_ticket_items_shop_product_fk FOREIGN KEY (shop_id, product_id)
    REFERENCES public.catalog_products(shop_id, id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS restaurant_ticket_items_shop_ticket
  ON public.restaurant_ticket_items(shop_id, ticket_id, created_at ASC, id ASC);

ALTER TABLE public.restaurant_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.restaurant_tickets FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS restaurant_tickets_shop_scope ON public.restaurant_tickets;
CREATE POLICY restaurant_tickets_shop_scope ON public.restaurant_tickets FOR ALL
  USING (shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid)
  WITH CHECK (shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid);

ALTER TABLE public.restaurant_ticket_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.restaurant_ticket_items FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS restaurant_ticket_items_shop_scope ON public.restaurant_ticket_items;
CREATE POLICY restaurant_ticket_items_shop_scope ON public.restaurant_ticket_items FOR ALL
  USING (shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid)
  WITH CHECK (shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid);

REVOKE ALL ON public.restaurant_tickets, public.restaurant_ticket_items FROM PUBLIC;
GRANT SELECT, INSERT ON public.restaurant_tickets TO ozzyl_app;
GRANT UPDATE(status, note, closed_by, updated_at, closed_at, version) ON public.restaurant_tickets TO ozzyl_app;
GRANT SELECT, INSERT ON public.restaurant_ticket_items TO ozzyl_app;
GRANT UPDATE(name_snapshot, qty, note, status, updated_at) ON public.restaurant_ticket_items TO ozzyl_app;
