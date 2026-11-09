-- 034: Optional no-identity immediate full-payment walk-in checkout.
-- Old invoices unchanged. Owner policy defaults to OFF.
ALTER TABLE shops ADD COLUMN walk_in_full_paid_enabled BOOLEAN NOT NULL DEFAULT false;
GRANT UPDATE(walk_in_full_paid_enabled) ON shops TO ozzyl_app;
-- invoices.customer_id/name/phone/address were already nullable in 022.
-- No anonymous customer row, shared fake phone or customer directory mutation.
