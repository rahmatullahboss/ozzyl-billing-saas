-- 032: Per-receipt Supplier Payable and immutable manual settlement evidence.
-- No automatic banking integration and no duplicate Management Expense rows.
ALTER TABLE purchase_orders ADD CONSTRAINT purchase_orders_supplier_identity
  UNIQUE(shop_id,id,supplier_id);

CREATE TABLE purchase_payables (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL,
  receipt_id UUID NOT NULL,
  order_id UUID NOT NULL,
  supplier_id UUID NOT NULL,
  original_amount_minor BIGINT NOT NULL CHECK(original_amount_minor BETWEEN 0 AND 9007199254740991),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY(shop_id,receipt_id,order_id) REFERENCES purchase_receipts(shop_id,id,order_id),
  FOREIGN KEY(shop_id,order_id,supplier_id) REFERENCES purchase_orders(shop_id,id,supplier_id),
  UNIQUE(shop_id,id), UNIQUE(shop_id,receipt_id)
);
CREATE INDEX purchase_payables_supplier ON purchase_payables(shop_id,supplier_id,created_at DESC);

CREATE TABLE purchase_supplier_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL,
  payable_id UUID NOT NULL,
  recorded_by UUID NOT NULL REFERENCES users(id),
  amount_minor BIGINT NOT NULL CHECK(amount_minor BETWEEN 1 AND 9007199254740991),
  method TEXT NOT NULL CHECK(method IN ('CASH','MANUAL_MOBILE','MANUAL_BANK')),
  reference TEXT CHECK(reference IS NULL OR char_length(btrim(reference)) BETWEEN 1 AND 120),
  recorded_only BOOLEAN NOT NULL DEFAULT true CHECK(recorded_only=true),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY(shop_id,payable_id) REFERENCES purchase_payables(shop_id,id),
  UNIQUE(shop_id,id)
);
CREATE INDEX purchase_supplier_payments_by_payable
  ON purchase_supplier_payments(shop_id,payable_id,recorded_at,id);

ALTER TABLE purchase_payables ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_payables FORCE ROW LEVEL SECURITY;
CREATE POLICY purchase_payables_shop ON purchase_payables FOR ALL
  USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
ALTER TABLE purchase_supplier_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_supplier_payments FORCE ROW LEVEL SECURITY;
CREATE POLICY purchase_supplier_payments_shop ON purchase_supplier_payments FOR ALL
  USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON purchase_payables,purchase_supplier_payments FROM PUBLIC,ozzyl_app;
GRANT SELECT,INSERT ON purchase_payables,purchase_supplier_payments TO ozzyl_app;
-- No UPDATE or DELETE on a posted payable/payment.
-- Balance = immutable payable original_amount_minor - SUM(immutable payment amounts).
