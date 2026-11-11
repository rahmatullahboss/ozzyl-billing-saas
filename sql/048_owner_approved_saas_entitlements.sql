-- CP70: separately owner-priced, Finance-authorized, atomic SaaS entitlement
-- from one ORIGINAL human-certified receipt with zero posted refunds.
-- This is NOT provider API verification and is entirely default-OFF at HTTP.
-- Refunds posted AFTER activation require independent review; never silently
-- cut off a merchant. Dealer commission and payout remain out of scope.
CREATE TABLE saas_entitlement_charge_certificates (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 receipt_id uuid NOT NULL UNIQUE REFERENCES saas_manual_collection_receipts(id),
 shop_id uuid NOT NULL REFERENCES shops(id),
 price_minor bigint NOT NULL CHECK(price_minor>0 AND price_minor<=999999999999999),
 subscription_from date NOT NULL,
 subscription_to date NOT NULL,
 currency char(3) NOT NULL DEFAULT 'BDT' CHECK(currency='BDT'),
 price_policy_reference text NOT NULL CHECK(char_length(price_policy_reference) BETWEEN 12 AND 160),
 approved_by uuid NOT NULL REFERENCES users(id),
 approved_at timestamptz NOT NULL DEFAULT now(),
 CHECK(subscription_from<subscription_to),
 UNIQUE(shop_id,subscription_from,subscription_to)
);
-- Owner-only pricing enrollment, never client/API price entry.
GRANT SELECT ON saas_entitlement_charge_certificates TO ozzyl_app;
REVOKE INSERT,UPDATE,DELETE ON saas_entitlement_charge_certificates FROM ozzyl_app;

CREATE TABLE saas_subscription_entitlement_activations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 receipt_id uuid NOT NULL UNIQUE REFERENCES saas_manual_collection_receipts(id),
 price_certificate_id uuid NOT NULL UNIQUE REFERENCES saas_entitlement_charge_certificates(id),
 shop_id uuid NOT NULL REFERENCES shops(id),
 subscription_from date NOT NULL,
 subscription_to date NOT NULL,
 approved_price_minor bigint NOT NULL CHECK(approved_price_minor>0),
 old_until timestamptz NOT NULL,
 new_until timestamptz NOT NULL,
 activated_by uuid NOT NULL REFERENCES users(id),
 reason text NOT NULL CHECK(char_length(reason) BETWEEN 8 AND 500),
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(old_until<new_until),
 CHECK(subscription_from<subscription_to),
 UNIQUE(shop_id,subscription_from,subscription_to)
);
CREATE INDEX saas_entitlement_activations_by_shop ON saas_subscription_entitlement_activations(shop_id,id);

-- Exactly one transactional authority for entitlement posting. Lock the
-- ORIGINAL receipt in the same order as CP69 refund events (FOR UPDATE).
-- This serializes activation vs refund and locks the shop before updating.
-- Subscription dates are exclusive-end, midnight Asia/Dhaka; never infer
-- the entitlement duration from payment timestamp or add days blindly.
CREATE FUNCTION public.saas_subscription_entitlement_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $$
DECLARE source_row record;
DECLARE current_shop record;
DECLARE price_row record;
DECLARE finance_enabled boolean;
DECLARE refund_count integer;
DECLARE approved_from timestamptz;
DECLARE approved_until timestamptz;
BEGIN
 SELECT r.id,r.shop_id,r.received_minor,r.subscription_from,r.subscription_to,
        r.posted_by,c.certified_by,cl.created_by,review.reviewer_id,
        finance.finance_actor_id,a.allocated_by,clear.checked_by
 INTO source_row
 FROM public.saas_manual_collection_receipts r
 JOIN public.saas_provider_settlement_certificates c ON c.id=r.certificate_id
 JOIN public.manual_saas_subscription_allocation_candidates a ON a.id=r.allocation_candidate_id
 JOIN public.manual_saas_payment_claims cl ON cl.id=a.claim_id
 JOIN public.manual_saas_payment_reviews review ON review.claim_id=cl.id
 JOIN public.manual_saas_finance_attestations finance ON finance.id=a.finance_attestation_id
 JOIN public.manual_saas_settlement_clearing_candidates clear ON clear.id=r.clearing_candidate_id
 WHERE r.id=NEW.receipt_id FOR UPDATE OF r;
 IF NOT FOUND THEN
   RAISE EXCEPTION 'original SaaS receipt absent' USING ERRCODE='23514';
 END IF;
 SELECT s.id,s.active_until,s.subscription_mode,s.subscription_kind,
        s.subscription_disabled_at
 INTO current_shop FROM public.shops s
 WHERE s.id=source_row.shop_id FOR UPDATE;
 IF NOT FOUND THEN
   RAISE EXCEPTION 'merchant shop absent' USING ERRCODE='23514';
 END IF;
 SELECT p.id,p.receipt_id,p.shop_id,p.price_minor,p.subscription_from,
        p.subscription_to,p.approved_by
 INTO price_row FROM public.saas_entitlement_charge_certificates p
 WHERE p.id=NEW.price_certificate_id FOR SHARE;
 SELECT f.enabled INTO finance_enabled FROM public.manual_saas_finance_approvers f
 WHERE f.user_id=NEW.activated_by FOR SHARE;
 SELECT count(*)::integer INTO refund_count
 FROM public.saas_manual_receipt_refunds e WHERE e.receipt_id=NEW.receipt_id;
 approved_from=(source_row.subscription_from::timestamp AT TIME ZONE 'Asia/Dhaka');
 approved_until=(source_row.subscription_to::timestamp AT TIME ZONE 'Asia/Dhaka');
 IF price_row.id IS NULL
   OR coalesce(finance_enabled,false) IS NOT TRUE
   OR price_row.receipt_id<>source_row.id
   OR price_row.shop_id<>source_row.shop_id
   OR price_row.price_minor<>source_row.received_minor
   OR price_row.subscription_from<>source_row.subscription_from
   OR price_row.subscription_to<>source_row.subscription_to
   OR NEW.shop_id<>source_row.shop_id
   OR NEW.approved_price_minor<>price_row.price_minor
   OR NEW.subscription_from<>source_row.subscription_from
   OR NEW.subscription_to<>source_row.subscription_to
   OR NEW.old_until<>current_shop.active_until
   OR NEW.new_until<>approved_until
   OR NEW.activated_by IN(
      price_row.approved_by,source_row.posted_by,source_row.certified_by,
      source_row.created_by,source_row.reviewer_id,source_row.finance_actor_id,
      source_row.allocated_by,source_row.checked_by
   )
   OR refund_count<>0
   OR current_shop.subscription_mode<>'FIXED'
   OR current_shop.subscription_disabled_at IS NOT NULL
   OR current_shop.active_until<approved_from
   OR current_shop.active_until>=approved_until
   OR approved_until<=now() THEN
   RAISE EXCEPTION 'paid entitlement requires independent price, full unrefunded receipt and contiguous enabled shop'
     USING ERRCODE='23514';
 END IF;
 -- This UPDATE and the immutable activation row share the enclosing admin
 -- transaction, so either BOTH persist or neither persists.
 UPDATE public.shops SET active_until=approved_until,
   subscription_kind='MANAGED' WHERE id=current_shop.id;
 RETURN NEW;
END $$;
CREATE TRIGGER saas_subscription_entitlement_guard
 BEFORE INSERT ON saas_subscription_entitlement_activations
 FOR EACH ROW EXECUTE FUNCTION public.saas_subscription_entitlement_guard();
REVOKE ALL ON FUNCTION public.saas_subscription_entitlement_guard() FROM PUBLIC;
GRANT SELECT,INSERT ON saas_subscription_entitlement_activations TO ozzyl_app;
REVOKE UPDATE,DELETE ON saas_subscription_entitlement_activations FROM ozzyl_app;

-- A later refund MUST NOT silently void paid service. This read-only
-- reconciliation view reports which activations need operator review.
CREATE VIEW saas_entitlement_refund_review AS
 SELECT a.id AS activation_id,a.receipt_id,a.shop_id,a.new_until,
        r.received_minor,
        COALESCE(SUM(e.refund_minor),0)::bigint AS refunded_minor,
        CASE WHEN count(e.id)>0 THEN 'REFUND_REVIEW_REQUIRED'
             ELSE 'UNREFUNDED' END AS review_status
 FROM public.saas_subscription_entitlement_activations a
 JOIN public.saas_manual_collection_receipts r ON r.id=a.receipt_id
 LEFT JOIN public.saas_manual_receipt_refunds e ON e.receipt_id=r.id
 GROUP BY a.id,a.receipt_id,a.shop_id,a.new_until,r.received_minor;
GRANT SELECT ON saas_entitlement_refund_review TO ozzyl_app;
