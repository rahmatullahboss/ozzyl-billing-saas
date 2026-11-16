-- POS-INVOICE-03: candidate ONLY; A00 assigns a unique forward-only migration number.
-- No migration manifest edit or production activation from this task branch.
CREATE TABLE customer_invoice_shares (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id),
  invoice_id UUID NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  revoked_by UUID REFERENCES users(id),
  last_accessed_at TIMESTAMPTZ,
  access_count BIGINT NOT NULL DEFAULT 0 CHECK (access_count >= 0),
  FOREIGN KEY (shop_id, invoice_id) REFERENCES invoices(shop_id, id),
  UNIQUE(shop_id,id),
  CHECK (expires_at > created_at),
  CHECK ((revoked_at IS NULL) = (revoked_by IS NULL))
);
CREATE UNIQUE INDEX customer_invoice_shares_one_active
  ON customer_invoice_shares(shop_id,invoice_id) WHERE revoked_at IS NULL;
CREATE INDEX customer_invoice_shares_invoice
  ON customer_invoice_shares(shop_id,invoice_id,created_at DESC);
ALTER TABLE customer_invoice_shares ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_invoice_shares FORCE ROW LEVEL SECURITY;
CREATE POLICY customer_invoice_shares_shop_scope ON customer_invoice_shares FOR ALL
  USING (shop_id = NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK (shop_id = NULLIF(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON customer_invoice_shares FROM PUBLIC,ozzyl_app;
GRANT SELECT,INSERT ON customer_invoice_shares TO ozzyl_app;
GRANT UPDATE (revoked_at,revoked_by,last_accessed_at,access_count)
  ON customer_invoice_shares TO ozzyl_app;

-- Retain only receipt-level access evidence: no token, URL, IP or customer PII.
CREATE TABLE customer_invoice_share_access (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL,
  share_id UUID NOT NULL,
  accessed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY(shop_id,share_id) REFERENCES customer_invoice_shares(shop_id,id)
);
ALTER TABLE customer_invoice_share_access ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_invoice_share_access FORCE ROW LEVEL SECURITY;
CREATE POLICY customer_invoice_share_access_scope ON customer_invoice_share_access FOR ALL
  USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
CREATE INDEX customer_invoice_share_access_recent
  ON customer_invoice_share_access(shop_id,share_id,accessed_at DESC);
REVOKE ALL ON customer_invoice_share_access FROM PUBLIC,ozzyl_app;
GRANT INSERT,SELECT ON customer_invoice_share_access TO ozzyl_app;
-- A00: verify migration checksum/replay, app-role insert+update column grants,
-- FORCE RLS/two-tenant isolation, historical recovery manifest and retention policy.
