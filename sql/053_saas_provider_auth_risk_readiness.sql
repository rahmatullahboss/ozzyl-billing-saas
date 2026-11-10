-- CP78: read-only provider-authentication RISK READINESS, NEVER approval.
-- This view cannot authenticate a bank/bKash statement. Every source is
-- owner-reviewed metadata or unverified private custody until a separately
-- reviewed, independently authenticated external adapter is supplied.
-- No payouts, earnings, subscriber expiration writes, verification or POST.
CREATE INDEX saas_settlement_evidence_fingerprint_reuse
 ON saas_settlement_evidence_submissions(evidence_sha256,proof_request_id);

CREATE VIEW saas_settlement_provider_auth_readiness
WITH (security_barrier=true) AS
SELECT e.id AS submission_id,e.proof_request_id,e.receipt_id,e.shop_id,
       e.submitted_at,
       v.review_status,
       v.last_reviewed_at,
       v.amount_matches,v.channel_matches,
       v.reference_matches,v.settled_at_matches,
       EXISTS(
         SELECT 1 FROM public.saas_settlement_evidence_submissions other
         WHERE other.evidence_sha256=e.evidence_sha256
           AND other.proof_request_id<>e.proof_request_id
       ) AS fingerprint_reused_across_requests,
       (e.submitted_at<now()-interval '7 days') AS awaiting_more_than_seven_days,
       CASE
         WHEN v.review_status='REVOKE_EVIDENCE'
           THEN 'REVOKED_EVIDENCE'
         WHEN v.review_status='REJECT_EVIDENCE'
           THEN 'REJECTED_EVIDENCE'
         WHEN EXISTS(
           SELECT 1 FROM public.saas_settlement_evidence_submissions other
           WHERE other.evidence_sha256=e.evidence_sha256
             AND other.proof_request_id<>e.proof_request_id
         ) THEN 'FINGERPRINT_REUSED_ACROSS_REQUESTS'
         WHEN NOT(v.amount_matches AND v.channel_matches AND
                  v.reference_matches AND v.settled_at_matches)
           THEN 'CLAIM_METADATA_MISMATCH'
         WHEN e.submitted_at<now()-interval '7 days'
           THEN 'STALE_UNAUTHENTICATED_EVIDENCE'
         WHEN v.review_status='PENDING_REVIEW'
           THEN 'PENDING_INDEPENDENT_REVIEW'
         ELSE 'HELD_AWAITING_PROVIDER_AUTH'
       END AS risk_status,
       'NOT_CONFIGURED'::text AS provider_adapter_status,
       'EXTERNAL_AUTH_NOT_PERFORMED'::text AS external_auth_status,
       FALSE AS provider_api_verified,
       FALSE AS independently_accepted,
       FALSE AS dealer_earning_posted,
       FALSE AS payout_authorized
FROM public.saas_settlement_evidence_submissions e
JOIN public.saas_settlement_evidence_independent_review v
  ON v.submission_id=e.id;

-- The view excludes original private custody refs, digest values and
-- document bytes. Its booleans are NOT a provider verification assertion.
GRANT SELECT ON saas_settlement_provider_auth_readiness TO ozzyl_app;
