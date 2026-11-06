-- R08: recorded full-sale refunds only; no PSP/bank/mobile reversal is executed.
-- Apply once after 014 and before 016 from an isolated migration transaction.
ALTER TABLE shops ADD COLUMN IF NOT EXISTS cashier_refunds_enabled BOOLEAN NOT NULL DEFAULT false;
GRANT UPDATE(cashier_refunds_enabled) ON shops TO ozzyl_app;

-- Preserve original invoices, payments, lines and historical VOIDED rows.
ALTER TABLE invoices DROP CONSTRAINT IF EXISTS invoices_status_check;
ALTER TABLE invoices DROP CONSTRAINT IF EXISTS invoices_status_refund_check;
ALTER TABLE invoices ADD CONSTRAINT invoices_status_refund_check
  CHECK (status IN ('POSTED','VOIDED','REFUNDED'));

-- Original 006 constraints allow SALE/VOID only. Replace ONLY the kind/link checks;
-- retain quantity arithmetic, RLS, foreign keys and unique reverses_id.
DO $$
DECLARE c record;
BEGIN
 FOR c IN
   SELECT conname,pg_get_constraintdef(oid) AS definition FROM pg_constraint
   WHERE conrelid='stock_movements'::regclass AND contype='c'
 LOOP
   IF c.conname IN ('stock_movements_kind_check',
                   'stock_movements_refund_kind_check',
                   'stock_movements_refund_line_check',
                   'stock_movements_refund_reverse_check',
                   'stock_movements_refund_positive_check')
      OR (c.definition LIKE '%kind%' AND
          (c.definition LIKE '%invoice_line_id%' OR c.definition LIKE '%reverses_id%'))
   THEN
     EXECUTE format('ALTER TABLE stock_movements DROP CONSTRAINT %I',c.conname);
   END IF;
 END LOOP;
END $$;
ALTER TABLE stock_movements ADD CONSTRAINT stock_movements_refund_kind_check
  CHECK (kind IN ('INITIAL','IN','OUT','CORRECTION','SALE','VOID','DAMAGE','REFUND'));
ALTER TABLE stock_movements ADD CONSTRAINT stock_movements_refund_line_check
  CHECK ((kind IN ('SALE','VOID','REFUND')) = (invoice_line_id IS NOT NULL));
ALTER TABLE stock_movements ADD CONSTRAINT stock_movements_refund_reverse_check
  CHECK ((kind IN ('VOID','REFUND')) = (reverses_id IS NOT NULL));
ALTER TABLE stock_movements ADD CONSTRAINT stock_movements_refund_positive_check
  CHECK (kind <> 'REFUND' OR delta_pieces > 0);

CREATE TABLE IF NOT EXISTS refund_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id),
  invoice_id UUID NOT NULL,
  actor_user_id UUID NOT NULL REFERENCES users(id),
  original_cashier_user_id UUID NOT NULL REFERENCES users(id),
  amount_minor BIGINT NOT NULL CHECK (amount_minor BETWEEN 1 AND 9007199254740991),
  method TEXT NOT NULL CHECK (method IN ('CASH','MANUAL_MOBILE','MANUAL_BANK')),
  reason TEXT NOT NULL CHECK (length(btrim(reason)) BETWEEN 4 AND 300),
  reference TEXT CHECK (reference IS NULL OR length(btrim(reference)) BETWEEN 1 AND 120),
  recorded_only BOOLEAN NOT NULL DEFAULT true CHECK (recorded_only = true),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (shop_id,invoice_id) REFERENCES invoices(shop_id,id),
  UNIQUE(shop_id,invoice_id)
);
CREATE INDEX IF NOT EXISTS refund_records_shop_date_idx
  ON refund_records(shop_id,recorded_at DESC,id DESC);
ALTER TABLE refund_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE refund_records FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS refund_records_shop_scope ON refund_records;
CREATE POLICY refund_records_shop_scope ON refund_records FOR ALL
 USING (shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK (shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON refund_records FROM ozzyl_app;
GRANT SELECT,INSERT ON refund_records TO ozzyl_app;
-- No update/delete grants for immutable recorded return evidence.
