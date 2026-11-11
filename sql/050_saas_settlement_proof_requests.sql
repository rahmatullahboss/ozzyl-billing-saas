-- CP75: record a demand for INDEPENDENT external provider/bank proof.
-- A human-entered CP68 certificate or SHA256 is NOT provider verification.
-- App role cannot certify settlement, award Dealer earnings or initiate payout.
CREATE TABLE saas_settlement_proof_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 receipt_id uuid NOT NULL UNIQUE REFERENCES saas_manual_collection_receipts(id),
 certificate_id uuid NOT NULL UNIQUE REFERENCES saas_provider_settlement_certificates(id),
 shop_id uuid NOT NULL REFERENCES shops(id),
 original_received_minor bigint NOT NULL CHECK(original_received_minor>0),
 source_statement_sha256 char(64) NOT NULL
   CHECK(source_statement_sha256 ~ '^[a-f0-9]{64}$'),
 request_status text NOT NULL DEFAULT 'AWAITING_EXTERNAL_PROOF'
   CHECK(request_status='AWAITING_EXTERNAL_PROOF'),
 requested_by uuid NOT NULL REFERENCES users(id),
 reason text NOT NULL CHECK(char_length(reason) BETWEEN 8 AND 500),
 requested_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX saas_settlement_proof_requests_shop ON
 saas_settlement_proof_requests(shop_id,id);

-- This trigger enforces the posted original CP68 source and
-- independent reviewer even on direct SQL. It can NEVER certify evidence.
CREATE FUNCTION public.saas_settlement_proof_request_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $$
DECLARE src record;
DECLARE finance_enabled boolean;
BEGIN
 SELECT f.enabled INTO finance_enabled
 FROM public.manual_saas_finance_approvers f
 WHERE f.user_id=NEW.requested_by FOR SHARE;
 SELECT r.id,r.shop_id,r.certificate_id,r.received_minor,r.provider_statement_sha256,
        r.posted_by,cert.certified_by,cert.source_mode,
        cert.clearing_candidate_id,cert.receiving_account_id,
        cert.payment_channel,cert.external_reference,
        cert.received_minor AS cert_minor,
        cert.provider_statement_sha256 AS cert_sha,
        cert.verified_settled_at AS cert_time
 INTO src
 FROM public.saas_manual_collection_receipts r
 JOIN public.saas_provider_settlement_certificates cert
   ON cert.id=r.certificate_id
 WHERE r.id=NEW.receipt_id FOR SHARE OF r,cert;
 IF NOT FOUND OR coalesce(finance_enabled,false) IS NOT TRUE
    OR src.source_mode<>'OWNER_REVIEWED_PROVIDER_STATEMENT'
    OR NEW.certificate_id<>src.certificate_id
    OR NEW.shop_id<>src.shop_id
    OR NEW.original_received_minor<>src.received_minor
    OR NEW.original_received_minor<>src.cert_minor
    OR NEW.source_statement_sha256<>src.provider_statement_sha256
    OR NEW.source_statement_sha256<>src.cert_sha
    OR NEW.request_status<>'AWAITING_EXTERNAL_PROOF'
    OR NEW.requested_by IN(src.posted_by,src.certified_by) THEN
    RAISE EXCEPTION 'independent external settlement proof request/source mismatch'
      USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER saas_settlement_proof_request_guard
 BEFORE INSERT ON saas_settlement_proof_requests
 FOR EACH ROW EXECUTE FUNCTION public.saas_settlement_proof_request_guard();
REVOKE ALL ON FUNCTION public.saas_settlement_proof_request_guard() FROM PUBLIC;

-- No UPDATE or DELETE. Later verified settlement would need separately
-- designed, authenticated ingestion, evidence custody and independent approval.
GRANT SELECT,INSERT ON saas_settlement_proof_requests TO ozzyl_app;
REVOKE UPDATE,DELETE ON saas_settlement_proof_requests FROM ozzyl_app;
