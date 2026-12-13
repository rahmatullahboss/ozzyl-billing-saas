-- REST-05: append-only, shop-scoped canonical invoice linkage for a Restaurant ticket.
-- Checkout /bills remains the ONLY financial, payment, stock and tax writer.
-- A UNIQUE ticket link plus row FOR UPDATE, status CAS and the existing bill
-- idempotency ledger prevent duplicate linked invoices (even with new keys).
CREATE TABLE public.restaurant_ticket_bill_links (
  shop_id UUID NOT NULL REFERENCES public.shops(id),
  ticket_id UUID NOT NULL,
  invoice_id UUID NOT NULL,
  ticket_version BIGINT NOT NULL CHECK(ticket_version>=1),
  snapshot_sha256 TEXT NOT NULL CHECK(snapshot_sha256 ~ '^[a-f0-9]{64}$'),
  linked_by UUID NOT NULL REFERENCES public.users(id),
  linked_at TIMESTAMPTZ NOT NULL DEFAULT transaction_timestamp(),
  PRIMARY KEY(shop_id,ticket_id),
  UNIQUE(shop_id,invoice_id),
  CONSTRAINT restaurant_bill_link_ticket_fk FOREIGN KEY(shop_id,ticket_id)
    REFERENCES public.restaurant_tickets(shop_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT restaurant_bill_link_invoice_fk FOREIGN KEY(shop_id,invoice_id)
    REFERENCES public.invoices(shop_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
ALTER TABLE public.restaurant_ticket_bill_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.restaurant_ticket_bill_links FORCE ROW LEVEL SECURITY;
CREATE POLICY restaurant_bill_links_shop_scope ON public.restaurant_ticket_bill_links FOR ALL
  USING (shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK (shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON public.restaurant_ticket_bill_links FROM PUBLIC;
GRANT SELECT,INSERT ON public.restaurant_ticket_bill_links TO ozzyl_app;
-- The existing tightly scoped UPDATE privilege on restaurant_tickets status,
-- closed_at, closed_by and version is sufficient for the canonical checkout.
