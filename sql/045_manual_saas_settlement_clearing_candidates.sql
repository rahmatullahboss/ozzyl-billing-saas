-- CP67: owner-registered settlement destination + independent manual clearing
-- CANDIDATE. No automated bKash/bank API, posted SaaS collection, renewal,
-- Dealer earning, payout or verified PSP claim. Requires authentic external
-- settlement evidence and independent human clearance in a later release.
-- Never store raw receiving account, merchant QR credentials or statement bytes.
CREATE TABLE manual_saas_receiving_accounts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 payment_channel text NOT NULL CHECK(payment_channel IN('BKASH_MERCHANT','BANK_TRANSFER')),
 account_fingerprint char(64) NOT NULL CHECK(account_fingerprint ~ '^[a-f0-9]{64}$'),
 masked_label text NOT NULL CHECK(char_length(masked_label) BETWEEN 5 AND 64),
 approved_by uuid NOT NULL REFERENCES users(id),
 approval_reference text NOT NULL CHECK(char_length(approval_reference) BETWEEN 8 AND 160),
 enabled boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(payment_channel,account_fingerprint)
);
-- Accounts must be enrolled/revoked by DB owner under a separate approval
-- process. Runtime cannot create/enable a new trusted receiving destination.
GRANT SELECT ON manual_saas_receiving_accounts TO ozzyl_app;
REVOKE INSERT,UPDATE,DELETE ON manual_saas_receiving_accounts FROM ozzyl_app;

CREATE TABLE manual_saas_settlement_clearing_candidates (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 allocation_candidate_id uuid NOT NULL UNIQUE
   REFERENCES manual_saas_subscription_allocation_candidates(id),
 claim_id uuid NOT NULL UNIQUE REFERENCES manual_saas_payment_claims(id),
 finance_attestation_id uuid NOT NULL UNIQUE
   REFERENCES manual_saas_finance_attestations(id),
 shop_id uuid NOT NULL REFERENCES shops(id),
 receiving_account_id uuid NOT NULL REFERENCES manual_saas_receiving_accounts(id),
 payment_channel text NOT NULL CHECK(payment_channel IN('BKASH_MERCHANT','BANK_TRANSFER')),
 external_reference text NOT NULL CHECK(external_reference ~ '^[A-Z0-9_/-]{6,64}$'),
 gross_minor bigint NOT NULL CHECK(gross_minor>0 AND gross_minor<=999999999999999),
 statement_sha256 char(64) NOT NULL CHECK(statement_sha256 ~ '^[a-f0-9]{64}$'),
 observed_settled_at timestamptz NOT NULL,
 checked_by uuid NOT NULL REFERENCES users(id),
 reason text NOT NULL CHECK(char_length(reason) BETWEEN 8 AND 500),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(payment_channel,external_reference),
 CHECK(external_reference=upper(external_reference))
);
CREATE INDEX manual_saas_clearing_by_shop ON manual_saas_settlement_clearing_candidates(shop_id,id);

CREATE FUNCTION public.manual_saas_clearing_candidate_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $$
DECLARE source_row record;
DECLARE checker_enabled boolean;
BEGIN
 SELECT enabled INTO checker_enabled FROM public.manual_saas_finance_approvers
 WHERE user_id=NEW.checked_by FOR SHARE;
 IF coalesce(checker_enabled,false) IS NOT TRUE THEN
   RAISE EXCEPTION 'clearing actor has no owner-appointed finance authority'
   USING ERRCODE='23514';
 END IF;
 SELECT a.claim_id,a.finance_attestation_id,a.shop_id,a.payment_channel,
        a.external_reference,a.amount_minor,a.finance_statement_sha256,
        a.allocated_by,c.created_by,c.paid_at,
        r.reviewer_id,f.finance_actor_id,
        destination.payment_channel AS account_channel,
        destination.enabled AS account_enabled
 INTO source_row
 FROM public.manual_saas_subscription_allocation_candidates a
 JOIN public.manual_saas_payment_claims c ON c.id=a.claim_id
 JOIN public.manual_saas_payment_reviews r ON r.claim_id=c.id
 JOIN public.manual_saas_finance_attestations f
   ON f.id=a.finance_attestation_id
 JOIN public.manual_saas_receiving_accounts destination
   ON destination.id=NEW.receiving_account_id
 WHERE a.id=NEW.allocation_candidate_id FOR SHARE OF destination;
 IF NOT FOUND OR source_row.account_enabled IS NOT TRUE
  OR source_row.claim_id<>NEW.claim_id
  OR source_row.finance_attestation_id<>NEW.finance_attestation_id
  OR source_row.shop_id<>NEW.shop_id
  OR source_row.payment_channel<>NEW.payment_channel
  OR source_row.account_channel<>NEW.payment_channel
  OR source_row.external_reference<>NEW.external_reference
  OR source_row.amount_minor<>NEW.gross_minor
  OR source_row.finance_statement_sha256<>NEW.statement_sha256
  OR NEW.checked_by IN (
     source_row.created_by,source_row.reviewer_id,
     source_row.finance_actor_id,source_row.allocated_by
   )
  -- This remains a manually entered observation, never a verified PSP time.
  OR NEW.observed_settled_at > now()+interval '5 minutes' THEN
   RAISE EXCEPTION 'untrusted settlement candidate/account or actor/source mismatch'
   USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER manual_saas_clearing_candidate_guard
 BEFORE INSERT ON manual_saas_settlement_clearing_candidates
 FOR EACH ROW EXECUTE FUNCTION public.manual_saas_clearing_candidate_guard();
REVOKE ALL ON FUNCTION public.manual_saas_clearing_candidate_guard() FROM PUBLIC;

GRANT SELECT,INSERT ON manual_saas_settlement_clearing_candidates TO ozzyl_app;
REVOKE UPDATE,DELETE ON manual_saas_settlement_clearing_candidates FROM ozzyl_app;
