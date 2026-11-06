-- Shop-scoped, additive Expense Management V1. Apply after 009_google_identity.sql.
-- No invoice, stock, general-ledger or production data is changed.
CREATE TABLE IF NOT EXISTS expense_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id),
  name TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (shop_id,id)
);
CREATE UNIQUE INDEX IF NOT EXISTS expense_categories_shop_normalized_name
  ON expense_categories (shop_id, lower(btrim(name)));
CREATE INDEX IF NOT EXISTS expense_categories_shop_display
  ON expense_categories (shop_id,active DESC,name);

CREATE TABLE IF NOT EXISTS expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id),
  category_id UUID NOT NULL,
  title TEXT NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 160),
  paid_to TEXT CHECK (paid_to IS NULL OR char_length(paid_to) <= 160),
  note TEXT CHECK (note IS NULL OR char_length(note) <= 500),
  amount_minor BIGINT NOT NULL CHECK (amount_minor BETWEEN 1 AND 1000000000000),
  paid_minor BIGINT NOT NULL DEFAULT 0 CHECK (paid_minor >= 0 AND paid_minor <= amount_minor),
  spent_on DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','VOIDED')),
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  voided_at TIMESTAMPTZ,
  voided_by UUID REFERENCES users(id),
  void_reason TEXT,
  UNIQUE (shop_id,id),
  FOREIGN KEY (shop_id,category_id) REFERENCES expense_categories (shop_id,id),
  CHECK ((status='ACTIVE' AND voided_at IS NULL AND voided_by IS NULL AND void_reason IS NULL)
      OR (status='VOIDED' AND paid_minor=0 AND voided_at IS NOT NULL
          AND voided_by IS NOT NULL AND char_length(btrim(void_reason)) BETWEEN 8 AND 300))
);
CREATE INDEX IF NOT EXISTS expenses_shop_spent_order
  ON expenses (shop_id,spent_on DESC,created_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS expenses_shop_category_spent
  ON expenses (shop_id,category_id,spent_on DESC);
CREATE INDEX IF NOT EXISTS expenses_shop_status ON expenses(shop_id,status);

CREATE TABLE IF NOT EXISTS expense_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id),
  expense_id UUID NOT NULL,
  amount_minor BIGINT NOT NULL CHECK (amount_minor BETWEEN 1 AND 1000000000000),
  method TEXT NOT NULL CHECK (method IN ('CASH','MANUAL_MOBILE','MANUAL_BANK')),
  reference TEXT CHECK (reference IS NULL OR char_length(reference) <= 160),
  paid_on DATE NOT NULL,
  recorded_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (shop_id,expense_id) REFERENCES expenses (shop_id,id)
);
CREATE INDEX IF NOT EXISTS expense_payments_shop_expense_date
  ON expense_payments (shop_id,expense_id,paid_on DESC,created_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS expense_payments_shop_paid_on
  ON expense_payments (shop_id,paid_on);

ALTER TABLE expense_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE expense_categories FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS expense_categories_shop_scope ON expense_categories;
CREATE POLICY expense_categories_shop_scope ON expense_categories
  FOR ALL USING(shop_id = NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK(shop_id = NULLIF(current_setting('app.shop_id',true),'')::uuid);

ALTER TABLE expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE expenses FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS expenses_shop_scope ON expenses;
CREATE POLICY expenses_shop_scope ON expenses
  FOR ALL USING(shop_id = NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK(shop_id = NULLIF(current_setting('app.shop_id',true),'')::uuid);

ALTER TABLE expense_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE expense_payments FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS expense_payments_shop_scope ON expense_payments;
CREATE POLICY expense_payments_shop_scope ON expense_payments
  FOR ALL USING(shop_id = NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK(shop_id = NULLIF(current_setting('app.shop_id',true),'')::uuid);

-- No DELETE on any expense records; no UPDATE on append-only payments/audit.
GRANT SELECT,INSERT ON expense_categories,expenses,expense_payments TO ozzyl_app;
GRANT UPDATE(name,active,updated_at) ON expense_categories TO ozzyl_app;
GRANT UPDATE(category_id,title,paid_to,note,paid_minor,status,updated_at,voided_at,voided_by,void_reason)
  ON expenses TO ozzyl_app;
