-- 306 HR-01 leave requests (bounded, non-posting). No payroll deduction posting.
CREATE TABLE hr_leave_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL,
  from_date DATE NOT NULL,
  to_date DATE NOT NULL,
  leave_type TEXT NOT NULL CHECK (leave_type IN ('CASUAL','SICK','UNPAID','OTHER')),
  status TEXT NOT NULL CHECK (status IN ('PENDING','APPROVED','REJECTED','CANCELLED')),
  reason TEXT NULL CHECK (reason IS NULL OR char_length(trim(reason)) BETWEEN 1 AND 300),
  decided_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  decided_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(shop_id,id),
  CHECK (to_date >= from_date),
  FOREIGN KEY (shop_id, employee_id) REFERENCES hr_employees(shop_id, id) ON DELETE CASCADE
);
CREATE INDEX hr_leave_shop_dates_idx ON hr_leave_requests(shop_id,from_date DESC,employee_id);

ALTER TABLE hr_leave_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE hr_leave_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY hr_leave_shop_rls ON hr_leave_requests
  USING (shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid)
  WITH CHECK (shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid);

GRANT SELECT, INSERT ON public.hr_leave_requests TO ozzyl_app;
GRANT UPDATE(status, reason, decided_by, decided_at, updated_at) ON public.hr_leave_requests TO ozzyl_app;
