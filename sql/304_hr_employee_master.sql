-- 304 HR-01 employee master (bounded, non-posting). No payroll/payment execution.
CREATE TABLE hr_employees (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  name TEXT NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 120),
  phone TEXT NOT NULL CHECK (char_length(trim(phone)) BETWEEN 6 AND 40),
  role_title TEXT NOT NULL CHECK (char_length(trim(role_title)) BETWEEN 1 AND 80),
  department TEXT NOT NULL CHECK (char_length(trim(department)) BETWEEN 1 AND 80),
  join_date DATE NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active','inactive')),
  base_salary_minor BIGINT NULL CHECK (base_salary_minor IS NULL OR (base_salary_minor >= 0 AND base_salary_minor <= 9007199254740991)),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(shop_id,id)
);
CREATE INDEX hr_employees_shop_status_idx ON hr_employees(shop_id,status,join_date DESC,id DESC);

ALTER TABLE hr_employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE hr_employees FORCE ROW LEVEL SECURITY;
CREATE POLICY hr_employees_shop_rls ON hr_employees
  USING (shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid)
  WITH CHECK (shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid);

GRANT SELECT, INSERT ON public.hr_employees TO ozzyl_app;
GRANT UPDATE(user_id, name, phone, role_title, department, join_date, status, base_salary_minor, updated_at) ON public.hr_employees TO ozzyl_app;
