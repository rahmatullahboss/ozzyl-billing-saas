-- CP69: OWNER-REVIEWED manual SaaS REFUND/CHARGEBACK source + immutable
-- compensation ledger. No PSP API verification, bank transfer, automatic
-- subscription revocation, Dealer commission, payout or POS customer refund.
-- External refund statement custody/approval must be separately certified.
CREATE TABLE saas_provider_refund_certificates (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 receipt_id uuid NOT NULL REFERENCES saas_manual_collection_receipts(id),
 receiving_account_id uuid NOT NULL REFERENCES manual_saas_receiving_accounts(id),
 payment_channel text NOT NULL CHECK(payment_channel IN('BKASH_MERCHANT','BANK_TRANSFER')),
 refund_reference text NOT NULL CHECK(refund_reference ~ '^[A-Z0-9_/-]{6,64}$'),
 refund_kind text NOT NULL CHECK(refund_kind IN('REFUND','CHARGEBACK')),
 refund_minor bigint NOT NULL CHECK(refund_minor>0 AND refund_minor<=999999999999999),
 provider_refund_statement_sha256 char(64) NOT NULL
   CHECK(provider_refund_statement_sha256 ~ '^[a-f0-9]{64}$'),
 verified_refunded_at timestamptz NOT NULL,
 evidence_custody_reference text NOT NULL
   CHECK(char_length(evidence_custody_reference) BETWEEN 12 AND 160),
 certified_by uuid NOT NULL REFERENCES users(id),
 owner_approval_reference text NOT NULL
   CHECK(char_length(owner_approval_reference) BETWEEN 12 AND 160),
 certified_at timestamptz NOT NULL DEFAULT now(),
 source_mode text NOT NULL DEFAULT 'OWNER_REVIEWED_REFUND_STATEMENT'
  CHECK(source_mode='OWNER_REVIEWED_REFUND_STATEMENT'),
 CHECK(refund_reference=upper(refund_reference)),
 UNIQUE(payment_channel,refund_reference)
);
-- Only DB owner, after separate real-provider statement custody review,
-- can enroll these sources. Never allow an app route to fabricate a refund.
GRANT SELECT ON saas_provider_refund_certificates TO ozzyl_app;
REVOKE INSERT,UPDATE,DELETE ON saas_provider_refund_certificates FROM ozzyl_app;
CREATE INDEX saas_refund_certificates_by_receipt ON saas_provider_refund_certificates(receipt_id,id);

CREATE TABLE saas_manual_receipt_refunds (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 certificate_id uuid NOT NULL UNIQUE REFERENCES saas_provider_refund_certificates(id),
 receipt_id uuid NOT NULL REFERENCES saas_manual_collection_receipts(id),
 shop_id uuid NOT NULL REFERENCES shops(id),
 payment_channel text NOT NULL CHECK(payment_channel IN('BKASH_MERCHANT','BANK_TRANSFER')),
 refund_reference text NOT NULL CHECK(refund_reference ~ '^[A-Z0-9_/-]{6,64}$'),
 refund_kind text NOT NULL CHECK(refund_kind IN('REFUND','CHARGEBACK')),
 refund_minor bigint NOT NULL CHECK(refund_minor>0 AND refund_minor<=999999999999999),
 provider_refund_statement_sha256 char(64) NOT NULL
   CHECK(provider_refund_statement_sha256 ~ '^[a-f0-9]{64}$'),
 verified_refunded_at timestamptz NOT NULL,
 posted_by uuid NOT NULL REFERENCES users(id),
 reason text NOT NULL CHECK(char_length(reason) BETWEEN 8 AND 500),
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(refund_reference=upper(refund_reference)),
 UNIQUE(payment_channel,refund_reference)
);
CREATE INDEX saas_manual_refunds_by_receipt ON saas_manual_receipt_refunds(receipt_id,id);
CREATE INDEX saas_manual_refunds_by_shop ON saas_manual_receipt_refunds(shop_id,id);

-- Serialize cumulative refund checks by locking the immutable parent receipt.
-- A trigger without FOR UPDATE on that parent would race across two different
-- certificates and permit a double refund in READ COMMITTED.
CREATE FUNCTION public.saas_manual_refund_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $$
DECLARE parent record;
DECLARE source_doc record;
DECLARE finance_enabled boolean;
DECLARE prior_refunded bigint;
BEGIN
 SELECT r.id,r.shop_id,r.receiving_account_id,r.payment_channel,r.external_reference,
        r.received_minor,r.verified_settled_at,r.posted_by
 INTO parent FROM public.saas_manual_collection_receipts r
 WHERE r.id=NEW.receipt_id FOR UPDATE;
 IF NOT FOUND THEN
   RAISE EXCEPTION 'refund must link to a posted SaaS receipt' USING ERRCODE='23514';
 END IF;
 SELECT f.enabled INTO finance_enabled FROM public.manual_saas_finance_approvers f
 WHERE f.user_id=NEW.posted_by FOR SHARE;
 IF coalesce(finance_enabled,false) IS NOT TRUE THEN
   RAISE EXCEPTION 'refund poster is not owner-appointed Finance' USING ERRCODE='23514';
 END IF;
 SELECT c.id,c.receipt_id,c.receiving_account_id,c.payment_channel,c.refund_reference,c.refund_kind,
        c.refund_minor,c.provider_refund_statement_sha256,c.verified_refunded_at,
        c.certified_by
 INTO source_doc FROM public.saas_provider_refund_certificates c
 WHERE c.id=NEW.certificate_id FOR SHARE;
 IF NOT FOUND
   OR source_doc.receipt_id<>NEW.receipt_id
   OR source_doc.receiving_account_id<>parent.receiving_account_id
   OR source_doc.payment_channel<>parent.payment_channel
   OR source_doc.payment_channel<>NEW.payment_channel
   OR source_doc.refund_reference<>NEW.refund_reference
   OR source_doc.refund_reference=parent.external_reference
   OR source_doc.refund_kind<>NEW.refund_kind
   OR source_doc.refund_minor<>NEW.refund_minor
   OR source_doc.provider_refund_statement_sha256<>NEW.provider_refund_statement_sha256
   OR source_doc.verified_refunded_at<>NEW.verified_refunded_at
   OR NEW.shop_id<>parent.shop_id
   OR NEW.posted_by IN(parent.posted_by,source_doc.certified_by)
   OR NEW.verified_refunded_at<parent.verified_settled_at
   OR NEW.verified_refunded_at>now()+interval '5 minutes' THEN
   RAISE EXCEPTION 'refund disagrees with independently owner-reviewed provider evidence'
   USING ERRCODE='23514';
 END IF;
 SELECT COALESCE(SUM(p.refund_minor),0)::bigint INTO prior_refunded
 FROM public.saas_manual_receipt_refunds p WHERE p.receipt_id=NEW.receipt_id;
 IF prior_refunded>parent.received_minor
    OR NEW.refund_minor>parent.received_minor-prior_refunded THEN
   RAISE EXCEPTION 'refund exceeds unrefunded original SaaS collection'
     USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER saas_manual_refund_guard
 BEFORE INSERT ON saas_manual_receipt_refunds
 FOR EACH ROW EXECUTE FUNCTION public.saas_manual_refund_guard();
REVOKE ALL ON FUNCTION public.saas_manual_refund_guard() FROM PUBLIC;
GRANT SELECT,INSERT ON saas_manual_receipt_refunds TO ozzyl_app;
REVOKE UPDATE,DELETE ON saas_manual_receipt_refunds FROM ozzyl_app;
