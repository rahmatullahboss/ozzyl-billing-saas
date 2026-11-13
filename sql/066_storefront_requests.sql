-- 066 Storefront: one catalog for counter and web; online orders are requests until OWNER acceptance.
-- WARNING: A00 must reconcile/reserve this forward migration after pending G11/065 before merge.
ALTER TABLE shops
  ADD COLUMN storefront_enabled BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN storefront_tagline TEXT NOT NULL DEFAULT '';
ALTER TABLE shops ADD CONSTRAINT shops_storefront_tagline_bounds
  CHECK(char_length(storefront_tagline) <= 220);
ALTER TABLE catalog_products
  ADD COLUMN storefront_published BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX catalog_products_online_listing
  ON catalog_products(shop_id,active,name,id) WHERE storefront_published = true;

-- No second stock/payment/invoice engine. This is an unaccepted buyer REQUEST;
-- the existing tracked-order service performs the only financial+stock mutation.
CREATE TABLE storefront_order_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id),
  idem_key TEXT NOT NULL CHECK(length(idem_key) BETWEEN 16 AND 100),
  request_hash TEXT NOT NULL CHECK(request_hash ~ '^[0-9a-f]{64}$'),
  customer_name TEXT NOT NULL CHECK(length(btrim(customer_name)) BETWEEN 1 AND 120),
  customer_phone TEXT NOT NULL CHECK(length(customer_phone) BETWEEN 8 AND 24),
  customer_address TEXT CHECK(customer_address IS NULL OR length(customer_address) <= 260),
  buyer_note TEXT CHECK(buyer_note IS NULL OR length(buyer_note) <= 500),
  items JSONB NOT NULL CHECK(jsonb_typeof(items) = 'array' AND jsonb_array_length(items) BETWEEN 1 AND 20),
  quoted_total_minor BIGINT NOT NULL CHECK(quoted_total_minor BETWEEN 1 AND 1000000000000),
  status TEXT NOT NULL DEFAULT 'REQUESTED' CHECK(status IN ('REQUESTED','ACCEPTED','REJECTED')),
  invoice_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(shop_id,id),
  UNIQUE(shop_id,idem_key),
  FOREIGN KEY (shop_id,invoice_id) REFERENCES invoices(shop_id,id),
  CONSTRAINT storefront_request_acceptance CHECK (
    (status='ACCEPTED' AND invoice_id IS NOT NULL) OR
    (status<>'ACCEPTED' AND invoice_id IS NULL)
  )
);
CREATE INDEX storefront_requests_worklist
  ON storefront_order_requests(shop_id,status,created_at DESC,id);
ALTER TABLE storefront_order_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE storefront_order_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY storefront_requests_tenant ON storefront_order_requests FOR ALL
  USING (shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK (shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON storefront_order_requests FROM PUBLIC,ozzyl_app;
GRANT SELECT,INSERT ON storefront_order_requests TO ozzyl_app;
GRANT UPDATE(status,invoice_id,updated_at) ON storefront_order_requests TO ozzyl_app;
GRANT UPDATE(storefront_enabled,storefront_tagline) ON shops TO ozzyl_app;
GRANT UPDATE(storefront_published) ON catalog_products TO ozzyl_app;
