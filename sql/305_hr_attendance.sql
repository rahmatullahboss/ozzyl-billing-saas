-- 305 HR-01 attendance (bounded, non-posting). No payroll calculation.
CREATE TABLE hr_attendance (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL,
  attendance_date DATE NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PRESENT','ABSENT','LATE','LEAVE')),
  note TEXT NULL CHECK (note IS NULL OR char_length(trim(note)) BETWEEN 1 AND 200),
  created_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(shop_id,id),
  UNIQUE(shop_id, employee_id, attendance_date),
  FOREIGN KEY (shop_id, employee_id) REFERENCES hr_employees(shop_id, id) ON DELETE CASCADE
);
CREATE INDEX hr_attendance_shop_date_idx ON hr_attendance(shop_id,attendance_date DESC,employee_id);

ALTER TABLE hr_attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE hr_attendance FORCE ROW LEVEL SECURITY;
CREATE POLICY hr_attendance_shop_rls ON hr_attendance
  USING (shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid)
  WITH CHECK (shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid);

GRANT SELECT, INSERT ON public.hr_attendance TO ozzyl_app;
GRANT UPDATE(status, note, updated_at) ON public.hr_attendance TO ozzyl_app;
