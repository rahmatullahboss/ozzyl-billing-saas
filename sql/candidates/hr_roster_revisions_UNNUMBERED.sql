-- HR-01 candidate only. A00 must reserve actual number, review privileges, QA and admit.
-- Planned roster revisions; do not write attendance, payroll or ledger.
CREATE TABLE public.hr_roster_revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL,
  roster_date date NOT NULL CHECK(roster_date BETWEEN DATE '1900-01-01' AND DATE '9999-12-31'),
  revision integer NOT NULL CHECK(revision BETWEEN 1 AND 2147483647),
  request_id uuid NOT NULL,
  kind text NOT NULL CHECK(kind IN ('SHIFT','OFF')),
  start_minute integer,
  end_minute integer,
  end_day_offset integer NOT NULL CHECK(end_day_offset IN (0,1)),
  created_by uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(shop_id,employee_id,roster_date,revision),
  UNIQUE(shop_id,request_id),
  FOREIGN KEY(shop_id,employee_id) REFERENCES public.hr_employees(shop_id,id) ON DELETE RESTRICT,
  CHECK((kind='OFF' AND start_minute IS NULL AND end_minute IS NULL AND end_day_offset=0)
    OR (kind='SHIFT' AND start_minute IS NOT NULL AND end_minute IS NOT NULL
    AND start_minute BETWEEN 0 AND 1439 AND end_minute BETWEEN 0 AND 1439
    AND end_minute + 1440*end_day_offset - start_minute BETWEEN 1 AND 1440))
);
CREATE INDEX hr_roster_shop_date_idx ON public.hr_roster_revisions(shop_id,roster_date,employee_id,revision DESC);
ALTER TABLE public.hr_roster_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hr_roster_revisions FORCE ROW LEVEL SECURITY;
CREATE POLICY hr_roster_shop_rls ON public.hr_roster_revisions
 USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON public.hr_roster_revisions FROM PUBLIC, ozzyl_app;
GRANT SELECT ON public.hr_roster_revisions TO ozzyl_app;
-- INSERT deliberately NOT granted to generic ozzyl_app. App-level CAS/overlap checks
-- can otherwise be bypassed by direct SQL. Production write admission requires
-- independently reviewed restricted writer authority and transactional auth proof.
-- Never grant INSERT to generic ozzyl_app in production.
