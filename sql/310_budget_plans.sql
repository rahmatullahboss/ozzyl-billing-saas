-- 310 ERP-BUDGET-01 budget plan register (bounded, non-posting). No spend enforcement posting.
CREATE TABLE budget_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 120),
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  amount_minor BIGINT NOT NULL CHECK (amount_minor >= 0 AND amount_minor <= 1000000000000),
  status TEXT NOT NULL CHECK (status IN ('draft','active','closed')),
  note TEXT NULL CHECK (note IS NULL OR char_length(trim(note)) BETWEEN 1 AND 300),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(shop_id,id),
  CHECK (period_end >= period_start)
);
CREATE INDEX budget_plans_shop_period_idx ON budget_plans(shop_id,period_start DESC,id DESC);

ALTER TABLE budget_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE budget_plans FORCE ROW LEVEL SECURITY;
CREATE POLICY budget_plans_shop_rls ON budget_plans
  USING (shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid)
  WITH CHECK (shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid);

GRANT SELECT, INSERT ON public.budget_plans TO ozzyl_app;
GRANT UPDATE(name, period_start, period_end, amount_minor, status, note, updated_at) ON public.budget_plans TO ozzyl_app;
