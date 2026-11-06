-- Tenant-scoped invoice sequence protection. Forward-only after 023.
-- Existing counter values are left unchanged. No broad control-table RLS.
ALTER TABLE invoice_sequences ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoice_sequences FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS invoice_sequences_shop_scope ON invoice_sequences;
CREATE POLICY invoice_sequences_shop_scope ON invoice_sequences FOR ALL
  USING (shop_id = NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK (shop_id = NULLIF(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL PRIVILEGES ON invoice_sequences FROM ozzyl_app;
GRANT SELECT,INSERT,UPDATE(last_number) ON invoice_sequences TO ozzyl_app;
-- Intentional: no DELETE permission; invoice numbers are monotonic per shop.
