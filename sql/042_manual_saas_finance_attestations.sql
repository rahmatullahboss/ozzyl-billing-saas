-- CP64 manually reconciled SaaS settlement ATTESTATION, not a paid ledger.
-- The bank/bKash Merchant portal statement is checked OUTSIDE this application
-- by a separately authorized Finance Approver. No fake gateway/API, renewal,
-- verified-collection/commission/payout/accounting side effect is permitted.
--
-- Finance roles must be appointed/revoked via approved owner DB change only.
-- Runtime ozzyl_app cannot create/enable/change finance approvers.
CREATE TABLE manual_saas_finance_approvers (
 user_id uuid PRIMARY KEY REFERENCES users(id),
 enabled boolean NOT NULL DEFAULT false,
 authorized_by uuid NOT NULL REFERENCES users(id),
 authorization_reference text NOT NULL
   CHECK(char_length(authorization_reference) BETWEEN 8 AND 160),
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(user_id<>authorized_by)
);
GRANT SELECT ON manual_saas_finance_approvers TO ozzyl_app;

-- A finance attestation is an immutable HUMAN statement comparison.
-- It does not by itself prove clearing, settlement, tax/fees or earned commission.
CREATE TABLE manual_saas_finance_attestations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 claim_id uuid NOT NULL UNIQUE REFERENCES manual_saas_payment_claims(id),
 review_id uuid NOT NULL UNIQUE REFERENCES manual_saas_payment_reviews(id),
 finance_actor_id uuid NOT NULL REFERENCES users(id),
 settlement_reference text NOT NULL,
 gross_received_minor bigint NOT NULL
   CHECK(gross_received_minor>0 AND gross_received_minor<=999999999999999),
 settlement_statement_sha256 char(64) NOT NULL
   CHECK(settlement_statement_sha256 ~ '^[a-f0-9]{64}$'),
 statement_checked_at timestamptz NOT NULL,
 reason text NOT NULL CHECK(char_length(reason) BETWEEN 8 AND 500),
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(settlement_reference=upper(settlement_reference)),
 CHECK(settlement_reference ~ '^[A-Z0-9_/-]{6,64}$')
);
CREATE INDEX manual_finance_attestation_actor ON manual_saas_finance_attestations(finance_actor_id,id);

-- Defense in depth for direct SQL: finance actor must hold pre-appointed role,
-- distinct from both maker and evidence checker, and prove an EVIDENCE_CHECKED
-- claim with the SAME reference and amount. No creation for REJECTED evidence.
CREATE FUNCTION public.manual_saas_finance_attestation_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $$
DECLARE authority_ok boolean;
DECLARE original_maker uuid;
DECLARE original_checker uuid;
DECLARE original_decision text;
DECLARE original_reference text;
DECLARE original_amount bigint;
DECLARE original_review_claim uuid;
DECLARE original_review_sha char(64);
BEGIN
  SELECT f.enabled INTO authority_ok
  FROM public.manual_saas_finance_approvers AS f
  WHERE f.user_id=NEW.finance_actor_id;
  IF coalesce(authority_ok,false) IS NOT TRUE THEN
    RAISE EXCEPTION 'finance approver not authorized' USING ERRCODE='23514';
  END IF;
  SELECT c.created_by,c.external_reference,c.amount_minor
  INTO original_maker,original_reference,original_amount
  FROM public.manual_saas_payment_claims AS c WHERE c.id=NEW.claim_id;
  SELECT r.reviewer_id,r.decision,r.claim_id,r.reviewed_statement_sha256
  INTO original_checker,original_decision,original_review_claim,original_review_sha
  FROM public.manual_saas_payment_reviews AS r WHERE r.id=NEW.review_id;
  IF original_maker IS NULL OR original_checker IS NULL
    OR original_review_claim<>NEW.claim_id OR original_decision<>'EVIDENCE_CHECKED'
    OR NEW.finance_actor_id IN(original_maker,original_checker)
    OR original_reference<>NEW.settlement_reference
    OR original_amount<>NEW.gross_received_minor
    OR original_review_sha<>NEW.settlement_statement_sha256 THEN
    RAISE EXCEPTION 'finance statement evidence incompatible with claim'
      USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER manual_saas_finance_attestations_guard
 BEFORE INSERT ON manual_saas_finance_attestations
 FOR EACH ROW EXECUTE FUNCTION public.manual_saas_finance_attestation_guard();
REVOKE ALL ON FUNCTION public.manual_saas_finance_attestation_guard() FROM PUBLIC;

-- Restricted lock for transaction-level authority revalidation.
CREATE FUNCTION public.manual_saas_lock_finance_actor(p_actor_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $$
DECLARE approved boolean := false;
BEGIN
 SELECT true INTO approved FROM public.manual_saas_finance_approvers AS f
 WHERE f.user_id=p_actor_id AND f.enabled=true FOR SHARE;
 RETURN coalesce(approved,false);
END $$;
REVOKE ALL ON FUNCTION public.manual_saas_lock_finance_actor(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.manual_saas_lock_finance_actor(uuid) TO ozzyl_app;

GRANT SELECT,INSERT ON manual_saas_finance_attestations TO ozzyl_app;
REVOKE UPDATE,DELETE ON manual_saas_finance_attestations FROM ozzyl_app;
-- Intentionally no GRANT INSERT/UPDATE/DELETE on manual_saas_finance_approvers.
