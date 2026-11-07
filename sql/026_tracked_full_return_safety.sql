-- 026: Add full tracked-order return for partial payment and confirmed physical receipt.
-- This does not rewrite old invoices, collections, stock history, or migration 025.
-- The existing single-return-per-invoice fence remains, so no repeat restock is possible.
DO $refund_fk$ DECLARE c record; BEGIN
  FOR c IN SELECT conname FROM pg_constraint
    WHERE conrelid='invoice_order_returns'::regclass AND contype='f'
      AND confrelid='refund_records'::regclass
  LOOP
    EXECUTE format('ALTER TABLE invoice_order_returns DROP CONSTRAINT %I',c.conname);
  END LOOP;
END $refund_fk$;
-- PostgreSQL names a column-inline cross-column CHECK after the table itself.
ALTER TABLE invoice_order_returns DROP CONSTRAINT IF EXISTS invoice_order_returns_check;
ALTER TABLE invoice_order_returns DROP CONSTRAINT IF EXISTS invoice_order_returns_refund_minor_check;
ALTER TABLE invoice_order_returns DROP CONSTRAINT IF EXISTS invoice_order_returns_scope_check;
ALTER TABLE invoice_order_returns ADD CONSTRAINT invoice_order_returns_refund_bounds
  CHECK(refund_minor BETWEEN 0 AND credit_minor);
ALTER TABLE invoice_order_returns ADD CONSTRAINT invoice_order_returns_scope_valid
  CHECK(scope IN ('FULL_UNDELIVERED','FULL_RETURN'));
ALTER TABLE invoice_order_return_lines DROP CONSTRAINT IF EXISTS invoice_order_return_lines_physical_restocked_pieces_check;
ALTER TABLE invoice_order_return_lines ADD CONSTRAINT invoice_order_return_lines_restock_bounds
  CHECK(physical_restocked_pieces BETWEEN 0 AND 1000000000);

-- One immutable stock RETURN movement per returned invoice line that originally
-- had tracked SALE movements. It references its same-shop return-line evidence.
ALTER TABLE stock_movements ADD COLUMN order_return_id UUID;
ALTER TABLE stock_movements ADD CONSTRAINT stock_order_return_line_fk
  FOREIGN KEY(shop_id,order_return_id,invoice_line_id)
  REFERENCES invoice_order_return_lines(shop_id,return_id,invoice_line_id);
ALTER TABLE stock_movements DROP CONSTRAINT IF EXISTS stock_movements_refund_kind_check;
ALTER TABLE stock_movements DROP CONSTRAINT IF EXISTS stock_movements_refund_line_check;
ALTER TABLE stock_movements ADD CONSTRAINT stock_movements_refund_kind_check
  CHECK(kind IN ('INITIAL','IN','OUT','CORRECTION','SALE','VOID','DAMAGE','REFUND','RETURN'));
ALTER TABLE stock_movements ADD CONSTRAINT stock_movements_refund_line_check
  CHECK((kind IN ('SALE','VOID','REFUND','RETURN')) = (invoice_line_id IS NOT NULL));
ALTER TABLE stock_movements ADD CONSTRAINT stock_order_return_evidence
  CHECK((kind='RETURN')=(order_return_id IS NOT NULL));
ALTER TABLE stock_movements ADD CONSTRAINT stock_order_return_positive
  CHECK(kind<>'RETURN' OR delta_pieces>0);
CREATE UNIQUE INDEX stock_return_line_once
  ON stock_movements(shop_id,order_return_id,invoice_line_id)
  WHERE order_return_id IS NOT NULL;
-- Preserve immutable RETURN and tracked refund records; no UPDATE/DELETE grants.
GRANT INSERT,SELECT ON stock_movements TO ozzyl_app;
