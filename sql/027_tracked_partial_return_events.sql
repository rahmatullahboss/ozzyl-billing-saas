-- 027: Repeatable line/quantity partial return without mutating original bill,
-- payment, delivery or SALE evidence. Depends on immutable 025 and additive 026.
CREATE TABLE invoice_order_partial_returns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id),
  invoice_id UUID NOT NULL,
  actor_user_id UUID NOT NULL REFERENCES users(id),
  credit_minor BIGINT NOT NULL CHECK(credit_minor BETWEEN 1 AND 9007199254740991),
  refund_minor BIGINT NOT NULL CHECK(refund_minor BETWEEN 0 AND credit_minor),
  reason TEXT NOT NULL CHECK(length(btrim(reason)) BETWEEN 8 AND 300),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  recorded_only BOOLEAN NOT NULL DEFAULT true CHECK(recorded_only=true),
  FOREIGN KEY(shop_id,invoice_id) REFERENCES invoices(shop_id,id),
  UNIQUE(shop_id,id,invoice_id)
);
CREATE INDEX partial_returns_shop_invoice_date ON invoice_order_partial_returns(shop_id,invoice_id,recorded_at,id);
CREATE TABLE invoice_order_partial_return_lines (
  shop_id UUID NOT NULL,
  partial_return_id UUID NOT NULL,
  invoice_id UUID NOT NULL,
  invoice_line_id UUID NOT NULL,
  quantity NUMERIC(12,3) NOT NULL CHECK(quantity>0),
  -- Undelivered cancellation releases reservation; received physically
  -- inspected goods may be restockable or nonrestockable.
  unhanded_quantity NUMERIC(12,3) NOT NULL CHECK(unhanded_quantity>=0),
  received_quantity NUMERIC(12,3) NOT NULL CHECK(received_quantity>=0),
  released_pieces BIGINT NOT NULL CHECK(released_pieces BETWEEN 0 AND 1000000000),
  restocked_pieces BIGINT NOT NULL CHECK(restocked_pieces BETWEEN 0 AND 1000000000),
  credit_minor BIGINT NOT NULL CHECK(credit_minor BETWEEN 0 AND 9007199254740991),
  inspected BOOLEAN NOT NULL DEFAULT false,
  restockable BOOLEAN NOT NULL DEFAULT false,
  CHECK(quantity=unhanded_quantity+received_quantity),
  CHECK(received_quantity=0 OR inspected),
  CHECK(restocked_pieces=0 OR (received_quantity>0 AND inspected AND restockable)),
  PRIMARY KEY(shop_id,partial_return_id,invoice_line_id),
  FOREIGN KEY(shop_id,partial_return_id,invoice_id)
    REFERENCES invoice_order_partial_returns(shop_id,id,invoice_id),
  FOREIGN KEY(shop_id,invoice_id,invoice_line_id)
    REFERENCES invoice_lines(shop_id,invoice_id,id)
);
CREATE INDEX partial_return_lines_shop_line ON invoice_order_partial_return_lines(shop_id,invoice_line_id);
ALTER TABLE invoice_order_partial_returns ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoice_order_partial_returns FORCE ROW LEVEL SECURITY;
CREATE POLICY partial_returns_shop_scope ON invoice_order_partial_returns FOR ALL
  USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
ALTER TABLE invoice_order_partial_return_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoice_order_partial_return_lines FORCE ROW LEVEL SECURITY;
CREATE POLICY partial_return_lines_shop_scope ON invoice_order_partial_return_lines FOR ALL
  USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON invoice_order_partial_returns,invoice_order_partial_return_lines FROM PUBLIC,ozzyl_app;
GRANT SELECT,INSERT ON invoice_order_partial_returns,invoice_order_partial_return_lines TO ozzyl_app;

-- Keep the EXISTING refund_records as the ONLY recorded-money-out ledger.
-- Ordinary/terminal refunds retain one-per-invoice; partial refunds have one
-- unique event reference per occurrence, so repeated physical returns are safe.
ALTER TABLE refund_records ADD COLUMN partial_return_id UUID;
ALTER TABLE refund_records DROP CONSTRAINT IF EXISTS refund_records_shop_id_invoice_id_key;
CREATE UNIQUE INDEX refund_records_legacy_once ON refund_records(shop_id,invoice_id)
  WHERE partial_return_id IS NULL;
CREATE UNIQUE INDEX refund_records_partial_event_once ON refund_records(shop_id,partial_return_id)
  WHERE partial_return_id IS NOT NULL;
ALTER TABLE refund_records ADD CONSTRAINT refund_partial_same_invoice_fk
  FOREIGN KEY(shop_id,partial_return_id,invoice_id)
  REFERENCES invoice_order_partial_returns(shop_id,id,invoice_id);

-- A line may have several returned batches; the original 023 legacy stock index
-- must continue fencing SALE/VOID/REFUND but cannot fence multiple RETURNs.
DROP INDEX IF EXISTS stock_legacy_movement_unique;
CREATE UNIQUE INDEX stock_legacy_movement_unique
  ON stock_movements(shop_id,invoice_line_id,kind)
  WHERE invoice_line_id IS NOT NULL AND handover_line_id IS NULL AND kind<>'RETURN';
ALTER TABLE stock_movements ADD COLUMN order_partial_return_id UUID;
ALTER TABLE stock_movements ADD CONSTRAINT stock_partial_return_same_line_fk
  FOREIGN KEY(shop_id,order_partial_return_id,invoice_line_id)
  REFERENCES invoice_order_partial_return_lines(shop_id,partial_return_id,invoice_line_id);
ALTER TABLE stock_movements DROP CONSTRAINT IF EXISTS stock_order_return_evidence;
ALTER TABLE stock_movements ADD CONSTRAINT stock_order_return_evidence
  CHECK ((kind='RETURN')=
    ((order_return_id IS NOT NULL OR order_partial_return_id IS NOT NULL)
     AND NOT (order_return_id IS NOT NULL AND order_partial_return_id IS NOT NULL)));
CREATE UNIQUE INDEX stock_partial_return_line_once
  ON stock_movements(shop_id,order_partial_return_id,invoice_line_id)
  WHERE order_partial_return_id IS NOT NULL;
-- 026 enforces positive RETURN delta and existing FORCE RLS; no new grants
-- to mutate invoice original fields or any historical financial event.
