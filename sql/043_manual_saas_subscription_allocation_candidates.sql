-- CP65: Immutable, exact one-to-one shop/period allocation CANDIDATE.
-- Does NOT establish that merchant/bank money was received, grant subscription
-- entitlement, issue an accounting receipt, accrue dealer commission or pay out.
-- Every snapshot comes from CP63 claim + CP64 independent Finance attestation.
CREATE TABLE manual_saas_subscription_allocation_candidates (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 finance_attestation_id uuid NOT NULL UNIQUE
   REFERENCES manual_saas_finance_attestations(id),
 claim_id uuid NOT NULL UNIQUE REFERENCES manual_saas_payment_claims(id),
 shop_id uuid NOT NULL REFERENCES shops(id),
 payment_channel text NOT NULL CHECK(payment_channel IN('BKASH_MERCHANT','BANK_TRANSFER')),
 external_reference text NOT NULL,
 amount_minor bigint NOT NULL CHECK(amount_minor>0 AND amount_minor<=999999999999999),
 subscription_from date NOT NULL,
 subscription_to date NOT NULL,
 finance_statement_sha256 char(64) NOT NULL
   CHECK(finance_statement_sha256 ~ '^[a-f0-9]{64}$'),
 allocated_by uuid NOT NULL REFERENCES users(id),
 reason text NOT NULL CHECK(char_length(reason) BETWEEN 8 AND 500),
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(subscription_from<subscription_to),
 CHECK(external_reference=upper(external_reference)),
 CHECK(external_reference ~ '^[A-Z0-9_/-]{6,64}$'),
 UNIQUE(payment_channel,external_reference)
);
CREATE INDEX manual_saas_allocation_shop ON manual_saas_subscription_allocation_candidates(shop_id,id);

-- Protect direct INSERT, including owner-created synthetic QA rows.
-- Any changed shop, reference, amount, period or document hash is rejected
-- rather than silently allocating a real merchant's collection elsewhere.
CREATE FUNCTION public.manual_saas_allocation_candidate_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $$
DECLARE source_row record;
DECLARE actor_authorized boolean;
BEGIN
 SELECT a.enabled INTO actor_authorized FROM public.manual_saas_finance_approvers a
 WHERE a.user_id=NEW.allocated_by;
 IF coalesce(actor_authorized,false) IS NOT TRUE THEN
   RAISE EXCEPTION 'finance allocation permission missing' USING ERRCODE='23514';
 END IF;
 SELECT f.id AS attestation_id,f.claim_id,f.settlement_statement_sha256,
        c.shop_id,c.payment_channel,c.external_reference,c.amount_minor,
        c.subscription_from,c.subscription_to,
        r.decision
 INTO source_row
 FROM public.manual_saas_finance_attestations f
 JOIN public.manual_saas_payment_claims c ON c.id=f.claim_id
 JOIN public.manual_saas_payment_reviews r ON r.id=f.review_id
 WHERE f.id=NEW.finance_attestation_id;
 IF NOT FOUND OR source_row.decision<>'EVIDENCE_CHECKED'
  OR source_row.claim_id<>NEW.claim_id
  OR source_row.shop_id<>NEW.shop_id
  OR source_row.payment_channel<>NEW.payment_channel
  OR source_row.external_reference<>NEW.external_reference
  OR source_row.amount_minor<>NEW.amount_minor
  OR source_row.subscription_from<>NEW.subscription_from
  OR source_row.subscription_to<>NEW.subscription_to
  OR source_row.settlement_statement_sha256<>NEW.finance_statement_sha256 THEN
   RAISE EXCEPTION 'allocation does not match authenticated finance source'
   USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER manual_saas_allocation_guard
 BEFORE INSERT ON manual_saas_subscription_allocation_candidates
 FOR EACH ROW EXECUTE FUNCTION public.manual_saas_allocation_candidate_guard();
REVOKE ALL ON FUNCTION public.manual_saas_allocation_candidate_guard() FROM PUBLIC;

-- Runtime may only read + append; nothing is mutable by a normal app request.
GRANT SELECT,INSERT ON manual_saas_subscription_allocation_candidates TO ozzyl_app;
REVOKE UPDATE,DELETE ON manual_saas_subscription_allocation_candidates FROM ozzyl_app;
