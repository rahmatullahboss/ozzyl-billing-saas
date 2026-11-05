-- Ozzyl billing-only development schema. NO INVENTORY.
CREATE TABLE IF NOT EXISTS users (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), email TEXT NOT NULL UNIQUE,
 display_name TEXT NOT NULL, password_hash TEXT NOT NULL,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS shops (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), slug TEXT NOT NULL UNIQUE,
 name TEXT NOT NULL, owner_user_id UUID NOT NULL REFERENCES users(id),
 active_until TIMESTAMPTZ NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS memberships (
 shop_id UUID NOT NULL REFERENCES shops(id), user_id UUID NOT NULL REFERENCES users(id),
 role TEXT NOT NULL CHECK (role IN ('OWNER','CASHIER')), active BOOLEAN NOT NULL DEFAULT true,
 PRIMARY KEY (shop_id,user_id)
);
CREATE TABLE IF NOT EXISTS sessions (
 token_hash TEXT PRIMARY KEY, user_id UUID NOT NULL REFERENCES users(id),
 expires_at TIMESTAMPTZ NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS invoice_sequences (
 shop_id UUID PRIMARY KEY REFERENCES shops(id), last_number BIGINT NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS invoices (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), shop_id UUID NOT NULL REFERENCES shops(id),
 invoice_no BIGINT NOT NULL, cashier_user_id UUID NOT NULL REFERENCES users(id),
 status TEXT NOT NULL DEFAULT 'POSTED' CHECK(status IN('POSTED','VOIDED')),
 total_minor BIGINT NOT NULL CHECK(total_minor >= 0), paid_minor BIGINT NOT NULL CHECK(paid_minor >= 0),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(), voided_at TIMESTAMPTZ,
 voided_by UUID REFERENCES users(id), void_reason TEXT,
 UNIQUE(shop_id,invoice_no), UNIQUE(shop_id,id)
);
CREATE TABLE IF NOT EXISTS invoice_lines (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), shop_id UUID NOT NULL REFERENCES shops(id),
 invoice_id UUID NOT NULL, line_no INT NOT NULL,
 description TEXT NOT NULL, quantity NUMERIC(12,3) NOT NULL CHECK(quantity > 0),
 unit_price_minor BIGINT NOT NULL CHECK(unit_price_minor >= 0),
 total_minor BIGINT NOT NULL CHECK(total_minor >= 0),
 FOREIGN KEY(shop_id,invoice_id) REFERENCES invoices(shop_id,id),
 UNIQUE(shop_id,invoice_id,line_no)
);
CREATE TABLE IF NOT EXISTS invoice_payments (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), shop_id UUID NOT NULL REFERENCES shops(id),
 invoice_id UUID NOT NULL, method TEXT NOT NULL CHECK(method IN('CASH','MANUAL_MOBILE','MANUAL_BANK')),
 amount_minor BIGINT NOT NULL CHECK(amount_minor >= 0),
 FOREIGN KEY(shop_id,invoice_id) REFERENCES invoices(shop_id,id)
);
CREATE TABLE IF NOT EXISTS idempotency_keys (
 shop_id UUID NOT NULL REFERENCES shops(id), action TEXT NOT NULL, idem_key TEXT NOT NULL,
 request_hash TEXT NOT NULL, response_json JSONB, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 PRIMARY KEY(shop_id,action,idem_key)
);
CREATE TABLE IF NOT EXISTS audit_events (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), shop_id UUID NOT NULL REFERENCES shops(id),
 user_id UUID NOT NULL REFERENCES users(id), action TEXT NOT NULL, target_id UUID,
 detail JSONB NOT NULL DEFAULT '{}'::jsonb, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS invoices_shop_date ON invoices(shop_id,created_at DESC);
CREATE INDEX IF NOT EXISTS invoices_shop_cashier_date ON invoices(shop_id,cashier_user_id,created_at DESC);
CREATE INDEX IF NOT EXISTS invoice_lines_lookup ON invoice_lines(shop_id,invoice_id);
CREATE INDEX IF NOT EXISTS invoice_payments_lookup ON invoice_payments(shop_id,invoice_id);
ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoices FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS invoices_shop_scope ON invoices;
CREATE POLICY invoices_shop_scope ON invoices FOR ALL
 USING (shop_id = NULLIF(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK (shop_id = NULLIF(current_setting('app.shop_id',true),'')::uuid);
ALTER TABLE invoice_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoice_lines FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS invoice_lines_shop_scope ON invoice_lines;
CREATE POLICY invoice_lines_shop_scope ON invoice_lines FOR ALL
 USING (shop_id = NULLIF(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK (shop_id = NULLIF(current_setting('app.shop_id',true),'')::uuid);
ALTER TABLE invoice_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoice_payments FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS invoice_payments_shop_scope ON invoice_payments;
CREATE POLICY invoice_payments_shop_scope ON invoice_payments FOR ALL
 USING (shop_id = NULLIF(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK (shop_id = NULLIF(current_setting('app.shop_id',true),'')::uuid);
ALTER TABLE idempotency_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE idempotency_keys FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS idempotency_shop_scope ON idempotency_keys;
CREATE POLICY idempotency_shop_scope ON idempotency_keys FOR ALL
 USING (shop_id = NULLIF(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK (shop_id = NULLIF(current_setting('app.shop_id',true),'')::uuid);
ALTER TABLE audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_events FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS audit_shop_scope ON audit_events;
CREATE POLICY audit_shop_scope ON audit_events FOR ALL
 USING (shop_id = NULLIF(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK (shop_id = NULLIF(current_setting('app.shop_id',true),'')::uuid);
GRANT USAGE ON SCHEMA public TO ozzyl_app;
-- Explicit allow-list: deny broad DELETE/UPDATE for financial tables.
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM ozzyl_app;
GRANT SELECT, INSERT ON users, shops, memberships, sessions TO ozzyl_app;
GRANT UPDATE(active) ON memberships TO ozzyl_app;
GRANT DELETE ON sessions TO ozzyl_app;
GRANT SELECT, INSERT, UPDATE ON invoice_sequences TO ozzyl_app;
GRANT SELECT, INSERT ON invoices, invoice_lines, invoice_payments TO ozzyl_app;
GRANT UPDATE(status, voided_at, voided_by, void_reason) ON invoices TO ozzyl_app;
GRANT SELECT, INSERT ON idempotency_keys TO ozzyl_app;
GRANT UPDATE(response_json) ON idempotency_keys TO ozzyl_app;
GRANT SELECT, INSERT ON audit_events TO ozzyl_app;
