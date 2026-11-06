-- Customer directory for normal and tracked invoices. Historical free-text-only bills remain unlinked.
CREATE TABLE IF NOT EXISTS customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id),
  name TEXT NOT NULL CHECK(char_length(btrim(name)) BETWEEN 1 AND 120),
  phone TEXT NOT NULL CHECK(phone ~ '^[+]8801[3-9][0-9]{8}$'),
  address TEXT CHECK(address IS NULL OR char_length(address)<=260),
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(shop_id,id),
  UNIQUE(shop_id,phone)
);
CREATE INDEX IF NOT EXISTS customers_shop_name ON customers(shop_id,lower(name));
ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE customers FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS customers_shop_scope ON customers;
CREATE POLICY customers_shop_scope ON customers FOR ALL
 USING (shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK (shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
GRANT SELECT,INSERT ON customers TO ozzyl_app;
GRANT UPDATE(name,phone,address,active,updated_at) ON customers TO ozzyl_app;

ALTER TABLE invoices ADD COLUMN IF NOT EXISTS customer_id UUID;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS customer_name TEXT;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS customer_phone TEXT;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS customer_address TEXT;
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='invoices_customer_scoped_fk') THEN
  ALTER TABLE invoices ADD CONSTRAINT invoices_customer_scoped_fk FOREIGN KEY(shop_id,customer_id) REFERENCES customers(shop_id,id);
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='invoices_customer_address_max') THEN
  ALTER TABLE invoices ADD CONSTRAINT invoices_customer_address_max CHECK(customer_address IS NULL OR char_length(customer_address)<=260);
 END IF;
END $$;
CREATE INDEX IF NOT EXISTS invoices_shop_customer_date ON invoices(shop_id,customer_id,created_at DESC)
 WHERE customer_id IS NOT NULL;
