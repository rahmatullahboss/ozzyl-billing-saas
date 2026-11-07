-- Narrow V1: full prepaid, wholly unhanded tracked returns. No backfill, no restock.
-- Money outflow remains in existing refund_records for all existing financial reports.
CREATE TABLE invoice_order_returns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id),
  invoice_id UUID NOT NULL,
  actor_user_id UUID NOT NULL REFERENCES users(id),
  credit_minor BIGINT NOT NULL CHECK(credit_minor BETWEEN 1 AND 9007199254740991),
  refund_minor BIGINT NOT NULL CHECK(refund_minor=credit_minor),
  scope TEXT NOT NULL DEFAULT 'FULL_UNDELIVERED' CHECK(scope='FULL_UNDELIVERED'),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY(shop_id,invoice_id) REFERENCES invoices(shop_id,id),
  FOREIGN KEY(shop_id,invoice_id) REFERENCES refund_records(shop_id,invoice_id),
  UNIQUE(shop_id,invoice_id), UNIQUE(shop_id,id,invoice_id)
);
CREATE TABLE invoice_order_return_lines (
  shop_id UUID NOT NULL,
  return_id UUID NOT NULL,
  invoice_id UUID NOT NULL,
  invoice_line_id UUID NOT NULL,
  quantity NUMERIC(12,3) NOT NULL CHECK(quantity>0),
  released_pieces BIGINT NOT NULL CHECK(released_pieces BETWEEN 0 AND 1000000000),
  physical_restocked_pieces BIGINT NOT NULL DEFAULT 0 CHECK(physical_restocked_pieces=0),
  PRIMARY KEY(shop_id,return_id,invoice_line_id),
  FOREIGN KEY(shop_id,return_id,invoice_id) REFERENCES invoice_order_returns(shop_id,id,invoice_id),
  FOREIGN KEY(shop_id,invoice_id,invoice_line_id) REFERENCES invoice_lines(shop_id,invoice_id,id)
);
ALTER TABLE invoice_order_returns ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoice_order_returns FORCE ROW LEVEL SECURITY;
CREATE POLICY invoice_order_returns_scope ON invoice_order_returns FOR ALL
  USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
ALTER TABLE invoice_order_return_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoice_order_return_lines FORCE ROW LEVEL SECURITY;
CREATE POLICY invoice_order_return_lines_scope ON invoice_order_return_lines FOR ALL
  USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON invoice_order_returns,invoice_order_return_lines FROM PUBLIC,ozzyl_app;
GRANT SELECT,INSERT ON invoice_order_returns,invoice_order_return_lines TO ozzyl_app;
-- No changes to grants for original invoice money/line snapshots.
