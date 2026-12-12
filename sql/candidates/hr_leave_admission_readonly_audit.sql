-- HR-01 candidate, read-only historical integrity census.
-- Run only with an authorized cross-tenant auditing role, NEVER as ozzyl_app.
-- Refuses RLS-filtered results instead of falsely reporting a clean history.
-- This is a standalone operator audit, not a schema migration.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL row_security=off;

-- Per-shop counts expose problem scope but not patient/employee identities.
WITH approved_pairs AS (
  SELECT a.shop_id
  FROM public.hr_leave_requests a
  JOIN public.hr_leave_requests b
    ON a.shop_id=b.shop_id AND a.employee_id=b.employee_id
   AND a.id<b.id
   AND a.from_date<=b.to_date AND b.from_date<=a.to_date
  WHERE a.status='APPROVED' AND b.status='APPROVED'
),
overlap_totals AS (
  SELECT shop_id,count(*)::bigint AS approved_overlap_pairs
  FROM approved_pairs GROUP BY shop_id
),
decision_totals AS (
  SELECT shop_id,
    count(*) FILTER (WHERE status='PENDING' AND
      (decided_by IS NOT NULL OR decided_at IS NOT NULL))::bigint AS pending_with_decision_evidence,
    count(*) FILTER (WHERE status<>'PENDING' AND
      (decided_by IS NULL OR decided_at IS NULL))::bigint AS terminal_missing_decision_evidence,
    count(*) FILTER (WHERE status='APPROVED')::bigint AS approved_requests,
    count(*)::bigint AS total_requests
  FROM public.hr_leave_requests GROUP BY shop_id
)
SELECT d.shop_id,d.total_requests,d.approved_requests,
       coalesce(o.approved_overlap_pairs,0)::bigint AS approved_overlap_pairs,
       d.pending_with_decision_evidence,
       d.terminal_missing_decision_evidence,
       (coalesce(o.approved_overlap_pairs,0)=0
         AND d.pending_with_decision_evidence=0
         AND d.terminal_missing_decision_evidence=0) AS shop_candidate_admission_clean
FROM decision_totals d LEFT JOIN overlap_totals o ON o.shop_id=d.shop_id
ORDER BY d.shop_id;

-- Cross-tenant total: a clean response alone is not release admission;
-- verify row coverage against independent ledger/tenant census.
WITH problems AS (
 SELECT
  (SELECT count(*) FROM public.hr_leave_requests r
    JOIN public.hr_leave_requests s
      ON r.shop_id=s.shop_id AND r.employee_id=s.employee_id
     AND r.id<s.id AND r.status='APPROVED' AND s.status='APPROVED'
     AND r.from_date<=s.to_date AND s.from_date<=r.to_date) AS approved_overlap_pairs,
  (SELECT count(*) FROM public.hr_leave_requests
    WHERE status='PENDING' AND (decided_by IS NOT NULL OR decided_at IS NOT NULL))
    AS pending_with_decision_evidence,
  (SELECT count(*) FROM public.hr_leave_requests
    WHERE status<>'PENDING' AND (decided_by IS NULL OR decided_at IS NULL))
    AS terminal_missing_decision_evidence
)
SELECT p.*, (p.approved_overlap_pairs=0 AND
 p.pending_with_decision_evidence=0 AND p.terminal_missing_decision_evidence=0) AS historical_rows_clean
FROM problems p;
COMMIT;
