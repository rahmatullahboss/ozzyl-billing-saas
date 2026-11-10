-- CP74: APPEND-ONLY post-activation SaaS refund case INTAKE, not a
-- decision, reversal, suspension, provider verification, commission or payout.
-- CP69 refund and CP70 activation remain the authoritative source. Never
-- modify shops.active_until or any financial ledger from case intake.
CREATE TABLE saas_refund_review_cases (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 refund_id uuid NOT NULL UNIQUE REFERENCES saas_manual_receipt_refunds(id),
 activation_id uuid NOT NULL REFERENCES saas_subscription_entitlement_activations(id),
 receipt_id uuid NOT NULL REFERENCES saas_manual_collection_receipts(id),
 shop_id uuid NOT NULL REFERENCES shops(id),
 source_refund_minor bigint NOT NULL CHECK(source_refund_minor>0),
 case_status text NOT NULL DEFAULT 'AWAITING_POLICY'
   CHECK(case_status='AWAITING_POLICY'),
 opened_by uuid NOT NULL REFERENCES users(id),
 reason text NOT NULL CHECK(char_length(reason) BETWEEN 8 AND 500),
 opened_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(activation_id,refund_id)
);
CREATE INDEX saas_refund_review_by_activation ON
 saas_refund_review_cases(activation_id,id);
CREATE INDEX saas_refund_review_by_shop ON
 saas_refund_review_cases(shop_id,id);

-- Guard privileged as well as app-role inserts. A case may only be opened
-- for a posted CP69 refund from an ORIGINAL receipt with CP70 activation.
-- The opener must hold Finance authority and be independent of the refund
-- source issuer/poster and original entitlement/receipt authorities.
CREATE FUNCTION public.saas_refund_review_case_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $$
DECLARE src record;
DECLARE finance_enabled boolean;
BEGIN
 SELECT f.enabled INTO finance_enabled
 FROM public.manual_saas_finance_approvers f
 WHERE f.user_id=NEW.opened_by FOR SHARE;
 SELECT e.id AS refund_id,e.receipt_id,e.shop_id,
        e.refund_minor,e.posted_by AS refund_poster,
        c.certified_by AS refund_source_issuer,
        a.id AS activation_id,a.activated_by AS activation_actor,
        r.posted_by AS receipt_actor,
        p.approved_by AS price_actor
 INTO src
 FROM public.saas_manual_receipt_refunds e
 JOIN public.saas_provider_refund_certificates c ON c.id=e.certificate_id
 JOIN public.saas_manual_collection_receipts r ON r.id=e.receipt_id
 JOIN public.saas_subscription_entitlement_activations a
   ON a.receipt_id=r.id AND a.shop_id=r.shop_id
 JOIN public.saas_entitlement_charge_certificates p
   ON p.id=a.price_certificate_id AND p.receipt_id=r.id
 WHERE e.id=NEW.refund_id FOR SHARE OF e,c,r,a,p;
 IF NOT FOUND OR coalesce(finance_enabled,false) IS NOT TRUE
   OR NEW.activation_id<>src.activation_id
   OR NEW.receipt_id<>src.receipt_id
   OR NEW.shop_id<>src.shop_id
   OR NEW.source_refund_minor<>src.refund_minor
   OR NEW.opened_by IN(
     src.refund_poster,src.refund_source_issuer,src.activation_actor,
     src.receipt_actor,src.price_actor
   )
   OR NEW.case_status<>'AWAITING_POLICY' THEN
   RAISE EXCEPTION 'independent Finance refund case source/authority mismatch'
     USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER saas_refund_review_case_guard
 BEFORE INSERT ON saas_refund_review_cases
 FOR EACH ROW EXECUTE FUNCTION public.saas_refund_review_case_guard();
REVOKE ALL ON FUNCTION public.saas_refund_review_case_guard() FROM PUBLIC;

-- Runtime can read and open a case, but never amend its source, decision,
-- Shop expiry, approved policy or refund amount. No settlement credentials.
GRANT SELECT,INSERT ON saas_refund_review_cases TO ozzyl_app;
REVOKE UPDATE,DELETE ON saas_refund_review_cases FROM ozzyl_app;
