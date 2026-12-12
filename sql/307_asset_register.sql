-- 307 ERP-ASSET-01 asset register (bounded, non-posting). No depreciation journal.
CREATE TABLE asset_register (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 160),
  category TEXT NOT NULL CHECK (char_length(trim(category)) BETWEEN 1 AND 120),
  acquisition_date DATE NOT NULL,
  acquisition_cost_minor BIGINT NOT NULL CHECK (acquisition_cost_minor >= 0 AND acquisition_cost_minor <= 1000000000000),
  residual_value_minor BIGINT NOT NULL CHECK (residual_value_minor >= 0 AND residual_value_minor <= 1000000000000),
  useful_life_months INTEGER NOT NULL CHECK (useful_life_months BETWEEN 1 AND 1200),
  status TEXT NOT NULL CHECK (status IN ('draft','active','disposed')),
  branch_id UUID NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(shop_id,id),
  CHECK (residual_value_minor <= acquisition_cost_minor)
);
CREATE INDEX asset_register_shop_status_idx ON asset_register(shop_id,status,acquisition_date DESC,id DESC);

ALTER TABLE asset_register ENABLE ROW LEVEL SECURITY;
ALTER TABLE asset_register FORCE ROW LEVEL SECURITY;
CREATE POLICY asset_register_shop_rls ON asset_register
  USING (shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid)
  WITH CHECK (shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid);

GRANT SELECT, INSERT ON public.asset_register TO ozzyl_app;
GRANT UPDATE(name, category, acquisition_date, acquisition_cost_minor, residual_value_minor, useful_life_months, status, branch_id, updated_at) ON public.asset_register TO ozzyl_app;
