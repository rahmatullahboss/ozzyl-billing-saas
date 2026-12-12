-- HR-01 schema candidate ONLY. Do not add to migration manifest or deploy until
-- A00 allocates a unique canonical number, PG18 QA passes, and the owner approves.
-- PostgreSQL 18: requires btree_gist installed by the privileged migration owner.
-- Existing approved overlaps MUST be investigated and fixed through an approved
-- audited correction; never silently delete, cancel, or alter existing rows.
DO $guard$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_extension WHERE extname='btree_gist') THEN
    RAISE EXCEPTION USING ERRCODE='P0001',
      MESSAGE='HR_LEAVE_BTREE_GIST_EXTENSION_REQUIRED';
  END IF;
  IF EXISTS(
    SELECT 1
    FROM public.hr_leave_requests a
    JOIN public.hr_leave_requests b
      ON a.shop_id=b.shop_id AND a.employee_id=b.employee_id
     AND a.id < b.id
     AND a.from_date<=b.to_date AND b.from_date<=a.to_date
    WHERE a.status='APPROVED' AND b.status='APPROVED'
  ) THEN
    RAISE EXCEPTION USING ERRCODE='P0001',
      MESSAGE='HR_LEAVE_EXISTING_APPROVED_OVERLAP_HOLD';
  END IF;
END
$guard$;

-- Excludes inclusive-date overlaps for the same shop AND employee.
-- 23P01 covers concurrent transactions, even when they bypass API checks.
-- A different tenant or employee may have an identical approved date interval.
ALTER TABLE public.hr_leave_requests
  ADD CONSTRAINT hr_leave_approved_no_overlap
  EXCLUDE USING gist (
    shop_id WITH =,
    employee_id WITH =,
    daterange(from_date,to_date,'[]') WITH &&
  ) WHERE (status='APPROVED');

-- Approval status remains controlled by the owner-only API in the candidate.
-- This constraint alone DOES NOT authorize the caller or prevent non-owner
-- approval via raw SQL under a broad update privilege. That separate restricted
-- writer boundary remains an integration requirement.
