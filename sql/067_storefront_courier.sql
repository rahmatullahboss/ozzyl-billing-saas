-- 067: Shop-owned automatic courier booking for accepted online COD orders.
-- Schema-only candidate; A00 must reconcile reserved 065 and earlier 066 before any live migration.
CREATE TABLE shop_courier_settings (
  shop_id UUID PRIMARY KEY REFERENCES shops(id),
  provider TEXT NOT NULL DEFAULT 'STEADFAST' CHECK (provider='STEADFAST'),
  credential_envelope TEXT CHECK (credential_envelope IS NULL OR length(credential_envelope) BETWEEN 50 AND 2048),
  auto_book_on_accept BOOLEAN NOT NULL DEFAULT false,
  updated_by UUID NOT NULL REFERENCES users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT courier_autobook_requires_credentials CHECK (
    auto_book_on_accept=false OR credential_envelope IS NOT NULL
  )
);
ALTER TABLE shop_courier_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE shop_courier_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY courier_settings_tenant ON shop_courier_settings FOR ALL
 USING (shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK (shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON shop_courier_settings FROM PUBLIC,ozzyl_app;
GRANT SELECT,INSERT ON shop_courier_settings TO ozzyl_app;
GRANT UPDATE(provider,credential_envelope,auto_book_on_accept,updated_by,updated_at)
 ON shop_courier_settings TO ozzyl_app;

CREATE TABLE storefront_courier_shipments (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 shop_id UUID NOT NULL REFERENCES shops(id),
 request_id UUID NOT NULL,
 invoice_id UUID NOT NULL,
 provider TEXT NOT NULL DEFAULT 'STEADFAST' CHECK(provider='STEADFAST'),
 booking_ref TEXT NOT NULL CHECK(length(booking_ref) BETWEEN 16 AND 90),
 status TEXT NOT NULL DEFAULT 'READY'
   CHECK(status IN ('READY','DISPATCHING','BOOKED','REJECTED','RECONCILE_REQUIRED')),
 external_id TEXT CHECK(external_id IS NULL OR length(external_id)<=160),
 tracking_code TEXT CHECK(tracking_code IS NULL OR length(tracking_code)<=160),
 error_code TEXT CHECK(error_code IS NULL OR error_code IN
    ('PROVIDER_REJECTED','NETWORK_UNKNOWN','PROVIDER_RESPONSE_UNCLEAR','CONFIGURATION_CHANGED',
     'FINANCIAL_STATE_CHANGED','PROVIDER_NOT_CONFIGURED','PROVIDER_BUSY')),
 attempt_count INT NOT NULL DEFAULT 0 CHECK(attempt_count BETWEEN 0 AND 3),
 claimed_at TIMESTAMPTZ,
 updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
 created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(shop_id,id),
 UNIQUE(shop_id,request_id),
 UNIQUE(shop_id,invoice_id),
 UNIQUE(shop_id,booking_ref),
 FOREIGN KEY(shop_id,request_id) REFERENCES storefront_order_requests(shop_id,id),
 FOREIGN KEY(shop_id,invoice_id) REFERENCES invoices(shop_id,id),
 CONSTRAINT booked_has_tracking CHECK(status<>'BOOKED' OR external_id IS NOT NULL)
);
CREATE INDEX storefront_courier_attention ON storefront_courier_shipments(shop_id,status,updated_at DESC);
ALTER TABLE storefront_courier_shipments ENABLE ROW LEVEL SECURITY;
ALTER TABLE storefront_courier_shipments FORCE ROW LEVEL SECURITY;
CREATE POLICY courier_shipments_tenant ON storefront_courier_shipments FOR ALL
 USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON storefront_courier_shipments FROM PUBLIC,ozzyl_app;
GRANT SELECT,INSERT ON storefront_courier_shipments TO ozzyl_app;
GRANT UPDATE(status,external_id,tracking_code,error_code,attempt_count,claimed_at,updated_at)
 ON storefront_courier_shipments TO ozzyl_app;
