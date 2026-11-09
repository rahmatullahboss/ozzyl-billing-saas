-- 031: Purchase goods receiving evidence. Does not create supplier payable/payments.
-- Guarded forward-only migration; preserve all 001..030 checksum history.
ALTER TABLE purchase_order_lines
  ADD CONSTRAINT purchase_order_line_receipt_identity
  UNIQUE(shop_id,id,purchase_order_id,product_id);

CREATE TABLE purchase_receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id),
  order_id UUID NOT NULL,
  received_by UUID NOT NULL REFERENCES users(id),
  reference TEXT CHECK(reference IS NULL OR length(btrim(reference)) BETWEEN 1 AND 100),
  total_minor BIGINT NOT NULL CHECK(total_minor BETWEEN 0 AND 9007199254740991),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY(shop_id,order_id) REFERENCES purchase_orders(shop_id,id),
  UNIQUE(shop_id,id),
  UNIQUE(shop_id,id,order_id)
);
CREATE INDEX purchase_receipts_shop_order ON purchase_receipts(shop_id,order_id,created_at,id);

CREATE TABLE purchase_receipt_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL,
  receipt_id UUID NOT NULL,
  order_id UUID NOT NULL,
  purchase_order_line_id UUID NOT NULL,
  product_id UUID NOT NULL,
  received_pack_quantity NUMERIC(12,3) NOT NULL CHECK(received_pack_quantity>0 AND received_pack_quantity<=1000000),
  received_base_units BIGINT NOT NULL CHECK(received_base_units BETWEEN 1 AND 1000000000),
  received_cost_minor BIGINT NOT NULL CHECK(received_cost_minor BETWEEN 0 AND 9007199254740991),
  stock_before BIGINT NOT NULL CHECK(stock_before BETWEEN 0 AND 1000000000),
  stock_after BIGINT NOT NULL CHECK(stock_after BETWEEN 0 AND 1000000000),
  CHECK(stock_after=stock_before+received_base_units),
  FOREIGN KEY(shop_id,receipt_id,order_id) REFERENCES purchase_receipts(shop_id,id,order_id),
  FOREIGN KEY(shop_id,purchase_order_line_id,order_id,product_id)
    REFERENCES purchase_order_lines(shop_id,id,purchase_order_id,product_id),
  UNIQUE(shop_id,id),
  UNIQUE(shop_id,id,product_id),
  UNIQUE(shop_id,receipt_id,purchase_order_line_id)
);
CREATE INDEX purchase_receipt_lines_shop_order_line
  ON purchase_receipt_lines(shop_id,purchase_order_line_id,receipt_id);

ALTER TABLE stock_movements DROP CONSTRAINT stock_movements_refund_kind_check;
ALTER TABLE stock_movements ADD CONSTRAINT stock_movements_refund_kind_check
  CHECK(kind IN ('INITIAL','IN','OUT','CORRECTION','SALE','VOID','DAMAGE','REFUND','RETURN','PURCHASE'));
ALTER TABLE stock_movements ADD COLUMN purchase_receipt_line_id UUID;
ALTER TABLE stock_movements ADD CONSTRAINT stock_movement_purchase_line_fk
  FOREIGN KEY(shop_id,purchase_receipt_line_id,product_id)
  REFERENCES purchase_receipt_lines(shop_id,id,product_id);
ALTER TABLE stock_movements ADD CONSTRAINT stock_movement_purchase_evidence
  CHECK((kind='PURCHASE')=(purchase_receipt_line_id IS NOT NULL));
ALTER TABLE stock_movements ADD CONSTRAINT stock_movement_purchase_positive
  CHECK(kind<>'PURCHASE' OR delta_pieces>0);
CREATE UNIQUE INDEX stock_purchase_receipt_line_once
  ON stock_movements(shop_id,purchase_receipt_line_id)
  WHERE purchase_receipt_line_id IS NOT NULL;

ALTER TABLE purchase_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_receipts FORCE ROW LEVEL SECURITY;
CREATE POLICY purchase_receipts_shop_scope ON purchase_receipts FOR ALL
  USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
ALTER TABLE purchase_receipt_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_receipt_lines FORCE ROW LEVEL SECURITY;
CREATE POLICY purchase_receipt_lines_shop_scope ON purchase_receipt_lines FOR ALL
  USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);

REVOKE ALL ON purchase_receipts,purchase_receipt_lines FROM PUBLIC,ozzyl_app;
GRANT SELECT,INSERT ON purchase_receipts,purchase_receipt_lines TO ozzyl_app;
-- Existing stock_movements INSERT and catalog stock_on_hand UPDATE are reused.
-- No receipt-line UPDATE/DELETE, and no supplier settlement/expense/bank writes.
