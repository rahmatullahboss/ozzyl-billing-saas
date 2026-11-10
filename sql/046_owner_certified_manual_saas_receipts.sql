-- CP68: manual, OWNER-CERTIFIED provider settlement -> immutable SaaS
-- collection RECEIPT. Never source evidence from a client-uploaded screenshot,
-- manual clearing candidate alone, merchant POS bill or shop.active_until.
-- An approved DB-owner-only external statement import is an external prerequisite.
-- This is human-certified bank/MFS evidence, NOT provider-API verification.
-- No subscription renewal, Dealer earnings or payout side effects.
CREATE TABLE saas_provider_settlement_certificates (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 clearing_candidate_id uuid NOT NULL UNIQUE
  REFERENCES manual_saas_settlement_clearing_candidates(id),
 receiving_account_id uuid NOT NULL REFERENCES manual_saas_receiving_accounts(id),
 payment_channel text NOT NULL CHECK(payment_channel IN('BKASH_MERCHANT','BANK_TRANSFER')),
 external_reference text NOT NULL CHECK(external_reference ~ '^[A-Z0-9_/-]{6,64}$'),
 received_minor bigint NOT NULL CHECK(received_minor>0 AND received_minor<=999999999999999),
 provider_statement_sha256 char(64) NOT NULL
   CHECK(provider_statement_sha256 ~ '^[a-f0-9]{64}$'),
 verified_settled_at timestamptz NOT NULL,
 evidence_custody_reference text NOT NULL
   CHECK(char_length(evidence_custody_reference) BETWEEN 12 AND 160),
 certified_by uuid NOT NULL REFERENCES users(id),
 owner_approval_reference text NOT NULL
   CHECK(char_length(owner_approval_reference) BETWEEN 12 AND 160),
 certified_at timestamptz NOT NULL DEFAULT now(),
 source_mode text NOT NULL DEFAULT 'OWNER_REVIEWED_PROVIDER_STATEMENT'
  CHECK(source_mode='OWNER_REVIEWED_PROVIDER_STATEMENT'),
 CHECK(external_reference=upper(external_reference)),
 UNIQUE(payment_channel,external_reference)
);
-- Enrolled ONLY by a reviewed DB-owner procedure, never through an app route.
GRANT SELECT ON saas_provider_settlement_certificates TO ozzyl_app;
REVOKE INSERT,UPDATE,DELETE ON saas_provider_settlement_certificates FROM ozzyl_app;
CREATE INDEX saas_provider_certificate_by_time ON
 saas_provider_settlement_certificates(certified_at,id);

CREATE TABLE saas_manual_collection_receipts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 certificate_id uuid NOT NULL UNIQUE REFERENCES saas_provider_settlement_certificates(id),
 clearing_candidate_id uuid NOT NULL UNIQUE
  REFERENCES manual_saas_settlement_clearing_candidates(id),
 allocation_candidate_id uuid NOT NULL UNIQUE
  REFERENCES manual_saas_subscription_allocation_candidates(id),
 shop_id uuid NOT NULL REFERENCES shops(id),
 receiving_account_id uuid NOT NULL REFERENCES manual_saas_receiving_accounts(id),
 payment_channel text NOT NULL CHECK(payment_channel IN('BKASH_MERCHANT','BANK_TRANSFER')),
 external_reference text NOT NULL CHECK(external_reference ~ '^[A-Z0-9_/-]{6,64}$'),
 received_minor bigint NOT NULL CHECK(received_minor>0 AND received_minor<=999999999999999),
 verified_settled_at timestamptz NOT NULL,
 subscription_from date NOT NULL,
 subscription_to date NOT NULL,
 provider_statement_sha256 char(64) NOT NULL
  CHECK(provider_statement_sha256 ~ '^[a-f0-9]{64}$'),
 posted_by uuid NOT NULL REFERENCES users(id),
 reason text NOT NULL CHECK(char_length(reason) BETWEEN 8 AND 500),
 created_at timestamptz NOT NULL DEFAULT now(),
 source_mode text NOT NULL DEFAULT 'OWNER_REVIEWED_PROVIDER_STATEMENT'
  CHECK(source_mode='OWNER_REVIEWED_PROVIDER_STATEMENT'),
 CHECK(external_reference=upper(external_reference)),
 CHECK(subscription_from<subscription_to),
 UNIQUE(payment_channel,external_reference)
);
CREATE INDEX saas_manual_receipts_by_shop ON saas_manual_collection_receipts(shop_id,id);

-- Full DB-level source/actor checks, including privileged SQL bypass attempts.
-- This trigger is a validation boundary, not an independent bank verification.
CREATE FUNCTION public.saas_manual_collection_receipt_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $$
DECLARE src record;
DECLARE authorized boolean;
BEGIN
 SELECT enabled INTO authorized FROM public.manual_saas_finance_approvers
 WHERE user_id=NEW.posted_by FOR SHARE;
 IF coalesce(authorized,false) IS NOT TRUE THEN
   RAISE EXCEPTION 'receipt poster not owner-appointed Finance'
     USING ERRCODE='23514';
 END IF;
 SELECT s.allocation_candidate_id,s.shop_id,s.receiving_account_id,
   s.payment_channel,s.external_reference,s.gross_minor,s.statement_sha256,
   s.checked_by,
   a.subscription_from,a.subscription_to,a.allocated_by,a.claim_id,
   c.created_by,r.reviewer_id,f.finance_actor_id,
   cert.id AS certificate_id,cert.clearing_candidate_id AS certificate_clearing_id,
   cert.receiving_account_id AS certificate_account_id,
   cert.payment_channel AS certificate_channel,
   cert.external_reference AS certificate_reference,
   cert.received_minor AS certificate_minor,
   cert.provider_statement_sha256 AS certificate_sha,
   cert.verified_settled_at,cert.certified_by,
   destination.enabled AS destination_enabled
 INTO src FROM public.manual_saas_settlement_clearing_candidates s
 JOIN public.manual_saas_subscription_allocation_candidates a
   ON a.id=s.allocation_candidate_id
 JOIN public.manual_saas_payment_claims c ON c.id=a.claim_id
 JOIN public.manual_saas_payment_reviews r ON r.claim_id=c.id
 JOIN public.manual_saas_finance_attestations f ON f.id=s.finance_attestation_id
 JOIN public.saas_provider_settlement_certificates cert
   ON cert.id=NEW.certificate_id
 JOIN public.manual_saas_receiving_accounts destination
   ON destination.id=s.receiving_account_id
 WHERE s.id=NEW.clearing_candidate_id
 FOR SHARE OF destination;
 IF NOT FOUND OR src.destination_enabled IS NOT TRUE
  OR src.certificate_clearing_id<>NEW.clearing_candidate_id
  OR src.certificate_account_id<>src.receiving_account_id
  OR src.certificate_channel<>src.payment_channel
  OR src.certificate_reference<>src.external_reference
  OR src.certificate_minor<>src.gross_minor
  OR src.certificate_sha<>src.statement_sha256
  OR NEW.allocation_candidate_id<>src.allocation_candidate_id
  OR NEW.shop_id<>src.shop_id
  OR NEW.receiving_account_id<>src.receiving_account_id
  OR NEW.payment_channel<>src.payment_channel
  OR NEW.external_reference<>src.external_reference
  OR NEW.received_minor<>src.certificate_minor
  OR NEW.provider_statement_sha256<>src.certificate_sha
  OR NEW.verified_settled_at<>src.verified_settled_at
  OR NEW.subscription_from<>src.subscription_from
  OR NEW.subscription_to<>src.subscription_to
  OR NEW.posted_by IN(src.created_by,src.reviewer_id,src.finance_actor_id,
                       src.allocated_by,src.checked_by,src.certified_by)
  OR src.verified_settled_at>now()+interval '5 minutes' THEN
    RAISE EXCEPTION 'manual receipt does not match independent owner-certified settlement'
      USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER saas_manual_collection_receipt_guard
 BEFORE INSERT ON saas_manual_collection_receipts
 FOR EACH ROW EXECUTE FUNCTION public.saas_manual_collection_receipt_guard();
REVOKE ALL ON FUNCTION public.saas_manual_collection_receipt_guard() FROM PUBLIC;
GRANT SELECT,INSERT ON saas_manual_collection_receipts TO ozzyl_app;
REVOKE UPDATE,DELETE ON saas_manual_collection_receipts FROM ozzyl_app;
