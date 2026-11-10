-- CP77: Independent Finance triage of CP76 UNVERIFIED evidence metadata.
-- No acceptance or verified settlement state exists in this migration.
-- REVOKE means exclude the metadata evidence from later consideration,
-- not refund reversal, subscription revocation or a bank instruction.
CREATE TABLE saas_settlement_evidence_review_actions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 submission_id uuid NOT NULL REFERENCES saas_settlement_evidence_submissions(id),
 proof_request_id uuid NOT NULL REFERENCES saas_settlement_proof_requests(id),
 receipt_id uuid NOT NULL REFERENCES saas_manual_collection_receipts(id),
 shop_id uuid NOT NULL REFERENCES shops(id),
 action text NOT NULL CHECK(action IN(
   'HOLD_FOR_PROVIDER_AUTHENTICATION',
   'REJECT_EVIDENCE',
   'REVOKE_EVIDENCE'
 )),
 reviewed_by uuid NOT NULL REFERENCES users(id),
 reason text NOT NULL CHECK(char_length(reason) BETWEEN 12 AND 500),
 reviewed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX saas_settlement_evidence_actions_by_submission
 ON saas_settlement_evidence_review_actions(submission_id,reviewed_at DESC,id DESC);
CREATE INDEX saas_settlement_evidence_actions_by_shop
 ON saas_settlement_evidence_review_actions(shop_id,id);

-- Concurrent review is serialized by locking the original immutable
-- submission. One HOLD then, optionally, one terminal action; no re-open,
-- un-revoke, bank approval, payout or forged source/Shop/actor authority.
CREATE FUNCTION public.saas_settlement_evidence_review_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $$
DECLARE src record;
DECLARE finance_enabled boolean;
DECLARE held_before integer;
DECLARE terminal_before integer;
BEGIN
 SELECT f.enabled INTO finance_enabled
 FROM public.manual_saas_finance_approvers f
 WHERE f.user_id=NEW.reviewed_by FOR SHARE;

 SELECT e.id,e.status,e.proof_request_id,e.receipt_id,e.shop_id,
        e.submitted_by,p.requested_by,
        r.posted_by AS receipt_poster,c.certified_by AS source_certifier
 INTO src
 FROM public.saas_settlement_evidence_submissions e
 JOIN public.saas_settlement_proof_requests p ON p.id=e.proof_request_id
 JOIN public.saas_manual_collection_receipts r ON r.id=e.receipt_id
 JOIN public.saas_provider_settlement_certificates c ON c.id=r.certificate_id
 WHERE e.id=NEW.submission_id
 FOR UPDATE OF e;

 IF NOT FOUND OR coalesce(finance_enabled,false) IS NOT TRUE
    OR src.status<>'EVIDENCE_SUBMITTED_UNVERIFIED'
    OR NEW.proof_request_id<>src.proof_request_id
    OR NEW.receipt_id<>src.receipt_id
    OR NEW.shop_id<>src.shop_id
    OR NEW.reviewed_by IN(
      src.submitted_by,src.requested_by,src.receipt_poster,src.source_certifier
    ) THEN
   RAISE EXCEPTION 'independent Finance evidence review source/actor mismatch'
    USING ERRCODE='23514';
 END IF;

 SELECT count(*) FILTER(WHERE a.action='HOLD_FOR_PROVIDER_AUTHENTICATION')::integer,
        count(*) FILTER(WHERE a.action IN('REJECT_EVIDENCE','REVOKE_EVIDENCE'))::integer
 INTO held_before,terminal_before
 FROM public.saas_settlement_evidence_review_actions a
 WHERE a.submission_id=NEW.submission_id;

 IF terminal_before>0
    OR (NEW.action='HOLD_FOR_PROVIDER_AUTHENTICATION' AND held_before>0) THEN
   RAISE EXCEPTION 'evidence review has already been held or closed'
    USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER saas_settlement_evidence_review_guard
 BEFORE INSERT ON saas_settlement_evidence_review_actions
 FOR EACH ROW EXECUTE FUNCTION public.saas_settlement_evidence_review_guard();
REVOKE ALL ON FUNCTION public.saas_settlement_evidence_review_guard() FROM PUBLIC;

-- Read-only review queue: no raw evidence, private custody reference,
-- statement fingerprints, bank account numbers or reviewed-by PII.
-- Match flags and statuses do NOT imply bank/PSP verification.
CREATE VIEW saas_settlement_evidence_independent_review AS
 SELECT e.id AS submission_id,e.proof_request_id,e.receipt_id,e.shop_id,
        e.submitted_at,e.status AS source_status,
        v.amount_matches,v.channel_matches,v.reference_matches,v.settled_at_matches,
        COALESCE(action.action,'PENDING_REVIEW') AS review_status,
        action.reviewed_at AS last_reviewed_at,
        'METADATA_ONLY_NOT_PROVIDER_VERIFIED'::text AS evidence_status
 FROM public.saas_settlement_evidence_submissions e
 JOIN public.saas_settlement_evidence_metadata_review v ON v.id=e.id
 LEFT JOIN LATERAL (
   SELECT a.action,a.reviewed_at
   FROM public.saas_settlement_evidence_review_actions a
   WHERE a.submission_id=e.id
   ORDER BY a.reviewed_at DESC,a.id DESC
   LIMIT 1
 ) action ON true;

GRANT SELECT,INSERT ON saas_settlement_evidence_review_actions TO ozzyl_app;
REVOKE UPDATE,DELETE ON saas_settlement_evidence_review_actions FROM ozzyl_app;
GRANT SELECT ON saas_settlement_evidence_independent_review TO ozzyl_app;
