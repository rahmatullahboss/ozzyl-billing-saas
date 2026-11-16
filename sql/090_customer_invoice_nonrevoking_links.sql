-- POS-SMS-04 candidate ONLY: follow-up to 088_customer_invoice_shares.sql.
-- A00 owns forward-only migration number and checksum manifest. NOT for live run.
-- The old partial unique index silently required revoking an earlier active
-- invoice viewer capability before a new one could be issued for SMS.
-- Multiple independent 256-bit viewer tokens are intentionally allowed per
-- invoice; each can expire or be explicitly revoked without affecting others.
-- The SHA256 token_hash UNIQUE constraint remains unchanged.
DROP INDEX IF EXISTS customer_invoice_shares_one_active;
CREATE INDEX IF NOT EXISTS customer_invoice_shares_active_per_invoice
  ON customer_invoice_shares(shop_id,invoice_id,expires_at DESC)
  WHERE revoked_at IS NULL;
-- Revocation remains an explicit authenticated OWNER/CASHIER operation;
-- automatic notification issuance never calls UPDATE revoked_at.
