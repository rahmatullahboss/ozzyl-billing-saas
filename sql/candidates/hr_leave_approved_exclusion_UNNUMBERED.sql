-- HR-01 schema candidate ONLY. Do not add to migration manifest or deploy until
-- A00 allocates a unique canonical number, PG18 QA passes, and the owner approves.
-- PostgreSQL 18: requires btree_gist installed by the privileged migration owner.
-- Existing approved overlaps MUST be investigated and fixed through an approved
-- audited correction; never silently delete, cancel, or alter existing rows.
DO $guard$
DECLARE
  prior_row_security text := current_setting('row_security');
  prior_lock_timeout text := current_setting('lock_timeout');
BEGIN
  -- Hold the eventual DDL lock before the census, until the enclosing
  -- canonical migration transaction commits. Otherwise a concurrent
  -- legacy writer could introduce malformed evidence after the scan.
  -- Bound lock acquisition; a busy table must abort admission, not wait forever.
  PERFORM set_config('lock_timeout','5s',true);
  LOCK TABLE public.hr_leave_requests IN ACCESS EXCLUSIVE MODE;
  PERFORM set_config('lock_timeout',prior_lock_timeout,true);
  -- A cross-tenant migration preflight must never see a silently RLS-filtered
  -- subset of historical leave requests. This setting does NOT bypass RLS:
  -- PostgreSQL errors for a caller subject to row policies. Use a separately
  -- authorized migration/audit role, never application credentials.
  PERFORM set_config('row_security','off',true);
  IF NOT EXISTS(SELECT 1 FROM pg_extension WHERE extname='btree_gist') THEN
    RAISE EXCEPTION USING ERRCODE='P0001',
      MESSAGE='HR_LEAVE_BTREE_GIST_EXTENSION_REQUIRED';
  END IF;
  IF EXISTS(
    SELECT 1 FROM public.hr_leave_requests
    WHERE (status='PENDING' AND (decided_by IS NOT NULL OR decided_at IS NOT NULL))
       OR (status<>'PENDING' AND (decided_by IS NULL OR decided_at IS NULL))
  ) THEN
    RAISE EXCEPTION USING ERRCODE='P0001',
      MESSAGE='HR_LEAVE_HISTORICAL_DECISION_EVIDENCE_HOLD';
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
  -- Preserve the original decision actor independently of the nullable live
  -- user FK. Existing verified decisions retain exactly their prior actor UUID.
  ALTER TABLE public.hr_leave_requests ADD COLUMN decision_actor_snapshot uuid;
  UPDATE public.hr_leave_requests SET decision_actor_snapshot=decided_by
    WHERE status<>'PENDING';
  -- Restore the enclosing migrator's GUC; do not change later migrations.
  PERFORM set_config('row_security',prior_row_security,true);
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

ALTER TABLE public.hr_leave_requests ADD CONSTRAINT hr_leave_actor_snapshot_integrity
  CHECK ((status='PENDING' AND decision_actor_snapshot IS NULL)
    OR (status<>'PENDING' AND decision_actor_snapshot IS NOT NULL
      AND (decided_by IS NULL OR decided_by=decision_actor_snapshot)));

-- Fail-closed insert/decision evidence guard. Ordinary requests must start
-- PENDING; a terminal decision must contain an actor and decision timestamp.
-- Terminal status and the original decision evidence are immutable by app SQL.
CREATE FUNCTION public.hr_leave_decision_evidence_guard()
RETURNS trigger LANGUAGE plpgsql AS $body$
BEGIN
  IF TG_OP='INSERT' THEN
    IF NEW.status <> 'PENDING' OR NEW.decided_by IS NOT NULL OR
       NEW.decided_at IS NOT NULL OR NEW.decision_actor_snapshot IS NOT NULL THEN
      RAISE EXCEPTION USING ERRCODE='23514',
        CONSTRAINT='hr_leave_pending_insert_guard',
        MESSAGE='HR_LEAVE_INITIAL_STATUS_MUST_BE_PENDING';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.status <> 'PENDING' THEN
    IF NEW.status IS DISTINCT FROM OLD.status OR
       NEW.decision_actor_snapshot IS DISTINCT FROM OLD.decision_actor_snapshot OR
       NEW.decided_at IS DISTINCT FROM OLD.decided_at OR
       (NEW.decided_by IS DISTINCT FROM OLD.decided_by AND NOT (
         NEW.decided_by IS NULL AND OLD.decided_by IS NOT NULL AND
         NOT EXISTS(SELECT 1 FROM public.users WHERE id=OLD.decided_by)
       )) THEN
      RAISE EXCEPTION USING ERRCODE='23514',
        CONSTRAINT='hr_leave_terminal_decision_guard',
        MESSAGE='HR_LEAVE_TERMINAL_DECISION_IMMUTABLE';
    END IF;
  ELSIF NEW.status <> 'PENDING' THEN
    IF NEW.decided_by IS NULL OR NEW.decided_at IS NULL THEN
      RAISE EXCEPTION USING ERRCODE='23514',
        CONSTRAINT='hr_leave_decision_evidence_guard',
        MESSAGE='HR_LEAVE_DECISION_EVIDENCE_REQUIRED';
    END IF;
    NEW.decision_actor_snapshot := NEW.decided_by;
  ELSIF NEW.decided_by IS NOT NULL OR NEW.decided_at IS NOT NULL OR
        NEW.decision_actor_snapshot IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE='23514',
      CONSTRAINT='hr_leave_pending_decision_guard',
      MESSAGE='HR_LEAVE_PENDING_HAS_DECISION_EVIDENCE';
  END IF;
  RETURN NEW;
END
$body$;
CREATE TRIGGER hr_leave_decision_guard_insert
BEFORE INSERT ON public.hr_leave_requests
FOR EACH ROW EXECUTE FUNCTION public.hr_leave_decision_evidence_guard();
CREATE TRIGGER hr_leave_decision_guard_update
BEFORE UPDATE OF status,decided_by,decided_at,decision_actor_snapshot ON public.hr_leave_requests
FOR EACH ROW EXECUTE FUNCTION public.hr_leave_decision_evidence_guard();

-- These structural checks are NOT proof of which HTTP user authorized a
-- pending -> approved decision, because the legacy generic app role still
-- holds UPDATE(status,decided_by,decided_at). Restricted authorization
-- of that writer remains an explicit integration requirement.
