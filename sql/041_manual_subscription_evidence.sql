-- CP63 manual SaaS subscription PAYMENT-EVIDENCE CLAIMS, not receipts.
-- This table NEVER proves collection, renews subscriptions, calculates commission
-- or authorizes disbursements. No merchant invoice or POS payment references.
-- An operator submits a claim; a DIFFERENT authorized platform admin may
-- record that an independent statement was checked. No payment API/gateway.
CREATE TABLE manual_saas_payment_claims (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 shop_id uuid NOT NULL REFERENCES shops(id),
 payment_channel text NOT NULL CHECK(payment_channel IN('BKASH_MERCHANT','BANK_TRANSFER')),
 external_reference text NOT NULL,
 amount_minor bigint NOT NULL CHECK(amount_minor>0 AND amount_minor<=999999999999999),
 paid_at timestamptz NOT NULL,
 subscription_from date NOT NULL, subscription_to date NOT NULL,
 statement_sha256 char(64) NOT NULL CHECK(statement_sha256 ~ '^[a-f0-9]{64}$'),
 created_by uuid NOT NULL REFERENCES users(id),
 reason text NOT NULL CHECK(char_length(reason) BETWEEN 8 AND 500),
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK (subscription_from < subscription_to),
 CHECK (external_reference=upper(external_reference)),
 CHECK (external_reference ~ '^[A-Z0-9_/-]{6,64}$'),
 UNIQUE(payment_channel,external_reference),
 UNIQUE(shop_id,id)
);
CREATE INDEX manual_saas_claims_by_shop ON manual_saas_payment_claims(shop_id,id);
CREATE INDEX manual_saas_claims_by_id ON manual_saas_payment_claims(id);

-- REVIEWED_ EVIDENCE is NOT a finance verified collection receipt.
-- one terminal review per claim, append-only; no changing historical status.
-- The distinct actor check is asserted in INSERT ... SELECT at service level
-- and independently in a database trigger for privileged direct writes.
CREATE TABLE manual_saas_payment_reviews (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 claim_id uuid NOT NULL UNIQUE REFERENCES manual_saas_payment_claims(id),
 reviewer_id uuid NOT NULL REFERENCES users(id),
 decision text NOT NULL CHECK(decision IN('EVIDENCE_CHECKED','REJECTED')),
 reviewed_statement_sha256 char(64) NOT NULL
   CHECK(reviewed_statement_sha256 ~ '^[a-f0-9]{64}$'),
 reason text NOT NULL CHECK(char_length(reason) BETWEEN 8 AND 500),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE FUNCTION public.manual_saas_distinct_reviewer() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.manual_saas_payment_claims c
             WHERE c.id=NEW.claim_id AND c.created_by=NEW.reviewer_id) THEN
    RAISE EXCEPTION 'maker-checker separation required' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER manual_saas_reviews_distinct_actor
 BEFORE INSERT ON manual_saas_payment_reviews FOR EACH ROW
 EXECUTE FUNCTION public.manual_saas_distinct_reviewer();
REVOKE ALL ON FUNCTION public.manual_saas_distinct_reviewer() FROM PUBLIC;

-- Strict READ/INSERT only for the runtime role. No UPDATE/DELETE or financial
-- ledger table privileges, no gateway or external transfer side effects.
GRANT SELECT,INSERT ON manual_saas_payment_claims TO ozzyl_app;
GRANT SELECT,INSERT ON manual_saas_payment_reviews TO ozzyl_app;
REVOKE UPDATE,DELETE ON manual_saas_payment_claims,manual_saas_payment_reviews FROM ozzyl_app;
