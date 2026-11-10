-- CP76: Append-only metadata handoff for evidence held in APPROVED PRIVATE
-- CUSTODY. No statement bytes are uploaded here and no provider authentication
-- takes place. A metadata match is NEVER proof of collection or payout rights.
CREATE TABLE saas_settlement_evidence_submissions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 proof_request_id uuid NOT NULL REFERENCES saas_settlement_proof_requests(id),
 receipt_id uuid NOT NULL REFERENCES saas_manual_collection_receipts(id),
 shop_id uuid NOT NULL REFERENCES shops(id),
 original_received_minor bigint NOT NULL CHECK(original_received_minor>0),
 observed_received_minor bigint NOT NULL
   CHECK(observed_received_minor>0 AND observed_received_minor<=999999999999999),
 observed_payment_channel text NOT NULL
   CHECK(observed_payment_channel IN ('BKASH_MERCHANT','BANK_TRANSFER')),
 observed_external_reference text NOT NULL
   CHECK(observed_external_reference ~ '^[A-Z0-9_/-]{6,64}$'
     AND observed_external_reference=upper(observed_external_reference)),
 observed_settled_at timestamptz NOT NULL,
 evidence_sha256 char(64) NOT NULL
   CHECK(evidence_sha256 ~ '^[a-f0-9]{64}$'),
 -- Reference to already archived evidence, NOT an URL, filename, credential,
 -- statement content, account number or free-form PII.
 private_custody_reference text NOT NULL
   CHECK(private_custody_reference ~ '^[A-Z0-9_-]{12,80}$'),
 status text NOT NULL DEFAULT 'EVIDENCE_SUBMITTED_UNVERIFIED'
   CHECK(status='EVIDENCE_SUBMITTED_UNVERIFIED'),
 submitted_by uuid NOT NULL REFERENCES users(id),
 reason text NOT NULL CHECK(char_length(reason) BETWEEN 8 AND 500),
 submitted_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(proof_request_id,evidence_sha256)
);
CREATE INDEX saas_settlement_evidence_by_request ON
 saas_settlement_evidence_submissions(proof_request_id,id);
CREATE INDEX saas_settlement_evidence_by_shop ON
 saas_settlement_evidence_submissions(shop_id,id);

-- Independent Finance actor; no source self-review. Lock the request row
-- to serialize evidence submissions and limit to a maximum of 10 per request.
-- The observed values are submitted claims: mismatches can be recorded and
-- classified, but NEVER cause providerApiVerified=true or ledger posting.
CREATE FUNCTION public.saas_settlement_evidence_submission_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $$
DECLARE source_record record;
DECLARE finance_enabled boolean;
DECLARE count_submissions integer;
BEGIN
 SELECT enabled INTO finance_enabled
 FROM public.manual_saas_finance_approvers
 WHERE user_id=NEW.submitted_by FOR SHARE;

 SELECT p.id,p.request_status,p.requested_by,p.receipt_id,p.shop_id,
        p.original_received_minor,
        r.posted_by AS receipt_poster,
        c.certified_by AS original_certifier
 INTO source_record
 FROM public.saas_settlement_proof_requests p
 JOIN public.saas_manual_collection_receipts r ON r.id=p.receipt_id
 JOIN public.saas_provider_settlement_certificates c ON c.id=r.certificate_id
 WHERE p.id=NEW.proof_request_id
 FOR UPDATE OF p;

 IF NOT FOUND OR coalesce(finance_enabled,false) IS NOT TRUE
    OR source_record.request_status<>'AWAITING_EXTERNAL_PROOF'
    OR NEW.receipt_id<>source_record.receipt_id
    OR NEW.shop_id<>source_record.shop_id
    OR NEW.original_received_minor<>source_record.original_received_minor
    OR NEW.submitted_by IN(source_record.requested_by,
      source_record.receipt_poster,source_record.original_certifier)
    OR NEW.status<>'EVIDENCE_SUBMITTED_UNVERIFIED'
    OR NEW.observed_settled_at>now()+interval '5 minutes' THEN
   RAISE EXCEPTION 'unverified external evidence custody submission/source mismatch'
     USING ERRCODE='23514';
 END IF;

 SELECT count(*)::integer INTO count_submissions
 FROM public.saas_settlement_evidence_submissions e
 WHERE e.proof_request_id=NEW.proof_request_id;
 IF count_submissions>=10 THEN
   RAISE EXCEPTION 'evidence submission limit exceeded' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;

CREATE TRIGGER saas_settlement_evidence_submission_guard
 BEFORE INSERT ON saas_settlement_evidence_submissions
 FOR EACH ROW EXECUTE FUNCTION public.saas_settlement_evidence_submission_guard();
REVOKE ALL ON FUNCTION public.saas_settlement_evidence_submission_guard() FROM PUBLIC;

-- Source metadata checks; explicitly labels equal fields UNVERIFIED.
-- Do not expose custody refs or document fingerprints to the routine UI.
CREATE VIEW saas_settlement_evidence_metadata_review AS
 SELECT e.id,e.proof_request_id,e.receipt_id,e.shop_id,
        e.observed_received_minor,
        e.observed_payment_channel,e.observed_external_reference,
        e.observed_settled_at,e.submitted_at,e.submitted_by,e.status,
        (e.observed_received_minor=r.received_minor) AS amount_matches,
        (e.observed_payment_channel=r.payment_channel) AS channel_matches,
        (e.observed_external_reference=r.external_reference) AS reference_matches,
        (e.observed_settled_at=r.verified_settled_at) AS settled_at_matches,
        'METADATA_ONLY_NOT_PROVIDER_VERIFIED'::text AS evidence_status
 FROM public.saas_settlement_evidence_submissions e
 JOIN public.saas_manual_collection_receipts r ON r.id=e.receipt_id;

GRANT SELECT,INSERT ON saas_settlement_evidence_submissions TO ozzyl_app;
REVOKE UPDATE,DELETE ON saas_settlement_evidence_submissions FROM ozzyl_app;
GRANT SELECT ON saas_settlement_evidence_metadata_review TO ozzyl_app;
