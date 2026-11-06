-- Additive immutable evidence for optional bill-level discounts (invoice amounts remain server-owned).
-- Legacy invoices get a truthful no-discount default, never reconstructed from today's prices.
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS discount_minor BIGINT NOT NULL DEFAULT 0;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS discount_mode TEXT NOT NULL DEFAULT 'NONE';
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS discount_rate_bps INTEGER NOT NULL DEFAULT 0;
DO $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='invoices'::regclass AND conname='invoices_discount_check') THEN
  ALTER TABLE invoices ADD CONSTRAINT invoices_discount_check CHECK (
    discount_minor >= 0 AND discount_rate_bps BETWEEN 0 AND 10000 AND
    discount_mode IN ('NONE','FIXED','PERCENT') AND
    (discount_mode!='NONE' OR (discount_minor=0 AND discount_rate_bps=0)) AND
    (discount_mode='PERCENT' OR discount_rate_bps=0)
  );
 END IF;
END $$;
-- No UPDATE grant for discount fields: posted financial evidence cannot change on void/refund.
