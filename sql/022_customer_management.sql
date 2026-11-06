-- Customer directory for normal and tracked invoices. Historical invoices remain unlinked.
CREATE TABLE IF NOT EXISTS customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id),
  name TEXT NOT NULL CHECK(char_length(btrim(name)) BETWEEN 1 AND 120),
  phone TEXT NOT NULL CHECK(phone ~ '^\+8801[3-9][0-9]{8}$'),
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

-- Link only historical tracked orders whose customer identity is already explicitly
-- recorded and valid. Preserve original invoice snapshots; never guess legacy buyers.
INSERT INTO customers(shop_id,name,phone)
SELECT DISTINCT ON (shop_id,customer_phone)
  shop_id,btrim(customer_name),customer_phone
FROM invoices
WHERE tracked_order=true AND customer_id IS NULL
  AND customer_name IS NOT NULL AND char_length(btrim(customer_name)) BETWEEN 1 AND 120
  AND customer_phone ~ '^[+]8801[3-9][0-9]{8}' AND char_length(customer_phone)=14
ORDER BY shop_id,customer_phone,created_at
ON CONFLICT(shop_id,phone) DO NOTHING;

UPDATE invoices i
SET customer_id=c.id
FROM customers c
WHERE i.shop_id=c.shop_id AND i.customer_phone=c.phone
  AND i.customer_id IS NULL AND i.tracked_order=true;
