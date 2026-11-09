-- 034: Append-only supplier return / purchase credit evidence.
-- A physical return is an immutable counter-movement, NOT a refund of past payment.
-- Returns against already-settled due fail closed in the posting service until a
-- separate supplier-refund-receivable workflow is certified.
ALTER TABLE purchase_payables ADD CONSTRAINT purchase_payables_return_identity
  UNIQUE(shop_id,id,receipt_id);
ALTER TABLE purchase_receipt_lines ADD CONSTRAINT purchase_receipt_lines_return_identity
  UNIQUE(shop_id,id,receipt_id,product_id);

CREATE TABLE purchase_supplier_returns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL,
  payable_id UUID NOT NULL,
  receipt_id UUID NOT NULL,
  purchase_receipt_line_id UUID NOT NULL,
  product_id UUID NOT NULL,
  returned_base_units BIGINT NOT NULL CHECK(returned_base_units BETWEEN 1 AND 1000000000),
  credit_minor BIGINT NOT NULL CHECK(credit_minor BETWEEN 0 AND 9007199254740991),
  stock_before BIGINT NOT NULL CHECK(stock_before BETWEEN 1 AND 1000000000),
  stock_after BIGINT NOT NULL CHECK(stock_after BETWEEN 0 AND 1000000000),
  reason TEXT NOT NULL CHECK(char_length(btrim(reason)) BETWEEN 5 AND 300),
  reference TEXT CHECK(reference IS NULL OR char_length(btrim(reference)) BETWEEN 1 AND 120),
  recorded_by UUID NOT NULL REFERENCES users(id),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK(stock_after=stock_before-returned_base_units),
  FOREIGN KEY(shop_id,payable_id,receipt_id)
    REFERENCES purchase_payables(shop_id,id,receipt_id),
  FOREIGN KEY(shop_id,purchase_receipt_line_id,receipt_id,product_id)
    REFERENCES purchase_receipt_lines(shop_id,id,receipt_id,product_id),
  UNIQUE(shop_id,id), UNIQUE(shop_id,id,product_id)
);
CREATE INDEX purchase_supplier_returns_shop_payable
  ON purchase_supplier_returns(shop_id,payable_id,recorded_at,id);
CREATE INDEX purchase_supplier_returns_shop_line
  ON purchase_supplier_returns(shop_id,purchase_receipt_line_id,recorded_at,id);

ALTER TABLE stock_movements DROP CONSTRAINT stock_movements_refund_kind_check;
ALTER TABLE stock_movements ADD CONSTRAINT stock_movements_refund_kind_check
  CHECK(kind IN ('INITIAL','IN','OUT','CORRECTION','SALE','VOID','DAMAGE','REFUND','RETURN','PURCHASE','SUPPLIER_RETURN'));
ALTER TABLE stock_movements ADD COLUMN purchase_supplier_return_id UUID;
ALTER TABLE stock_movements ADD CONSTRAINT stock_supplier_return_same_product
  FOREIGN KEY(shop_id,purchase_supplier_return_id,product_id)
  REFERENCES purchase_supplier_returns(shop_id,id,product_id);
ALTER TABLE stock_movements ADD CONSTRAINT stock_supplier_return_evidence
  CHECK((kind='SUPPLIER_RETURN')=(purchase_supplier_return_id IS NOT NULL));
ALTER TABLE stock_movements ADD CONSTRAINT stock_supplier_return_negative
  CHECK(kind<>'SUPPLIER_RETURN' OR delta_pieces<0);
CREATE UNIQUE INDEX stock_supplier_return_once
  ON stock_movements(shop_id,purchase_supplier_return_id)
  WHERE purchase_supplier_return_id IS NOT NULL;

ALTER TABLE purchase_supplier_returns ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_supplier_returns FORCE ROW LEVEL SECURITY;
CREATE POLICY purchase_supplier_returns_shop ON purchase_supplier_returns FOR ALL
  USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON purchase_supplier_returns FROM PUBLIC,ozzyl_app;
GRANT SELECT,INSERT ON purchase_supplier_returns TO ozzyl_app;
-- Intentionally no UPDATE or DELETE on return, original receipt, payable, or payment.
