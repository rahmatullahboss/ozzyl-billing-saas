-- R09: optional ordinary sales-tax calculation, OFF unless an explicit QA-only activation gate is open.
-- Historical invoices are untouched; a snapshot exists ONLY for invoices posted with R09 integration.
CREATE TABLE IF NOT EXISTS shop_tax_policies (
  shop_id UUID PRIMARY KEY REFERENCES shops(id),
  enabled BOOLEAN NOT NULL DEFAULT false,
  rate_bps INTEGER NOT NULL DEFAULT 0 CHECK (rate_bps BETWEEN 0 AND 10000),
  version BIGINT NOT NULL DEFAULT 1 CHECK (version >= 1),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  changed_by UUID REFERENCES users(id)
);
ALTER TABLE shop_tax_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE shop_tax_policies FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS shop_tax_policies_isolation ON shop_tax_policies;
CREATE POLICY shop_tax_policies_isolation ON shop_tax_policies FOR ALL
  USING (shop_id = NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK (shop_id = NULLIF(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON shop_tax_policies FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE(enabled,rate_bps,version,updated_at,changed_by)
  ON shop_tax_policies TO ozzyl_app;

CREATE TABLE IF NOT EXISTS invoice_tax_snapshots (
  shop_id UUID NOT NULL,
  invoice_id UUID NOT NULL,
  subtotal_minor BIGINT NOT NULL CHECK (subtotal_minor >= 0),
  tax_minor BIGINT NOT NULL CHECK (tax_minor >= 0),
  total_minor BIGINT NOT NULL CHECK (total_minor >= 0),
  rate_bps INTEGER NOT NULL CHECK (rate_bps BETWEEN 0 AND 10000),
  policy_version BIGINT NOT NULL CHECK (policy_version >= 0),
  calculation_mode TEXT NOT NULL DEFAULT 'EXCLUSIVE' CHECK (calculation_mode = 'EXCLUSIVE'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (shop_id, invoice_id),
  CONSTRAINT tax_snapshot_invoice_fk FOREIGN KEY (shop_id,invoice_id) REFERENCES invoices(shop_id,id),
  CONSTRAINT tax_snapshot_total_check CHECK (total_minor = subtotal_minor + tax_minor)
);
ALTER TABLE invoice_tax_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoice_tax_snapshots FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS invoice_tax_snapshots_isolation ON invoice_tax_snapshots;
CREATE POLICY invoice_tax_snapshots_isolation ON invoice_tax_snapshots FOR ALL
  USING (shop_id = NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK (shop_id = NULLIF(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON invoice_tax_snapshots FROM PUBLIC;
-- No UPDATE/DELETE grant: posted tax evidence is immutable even on void/refund.
GRANT SELECT, INSERT ON invoice_tax_snapshots TO ozzyl_app;
