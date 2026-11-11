-- CP66: nonfinancial eligibility PREVIEW on UNVERIFIED manual SaaS allocation.
-- It does not confirm received money, credit dealer earnings, create a payout,
-- extend subscription, or determine tax/withholding/refund eligibility.
-- Gross 50% uses exact integer floor plus an explicit fractional-paisa remainder.
CREATE TABLE dealer_commission_eligibility_previews (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 allocation_candidate_id uuid NOT NULL UNIQUE
   REFERENCES manual_saas_subscription_allocation_candidates(id),
 shop_id uuid NOT NULL REFERENCES shops(id),
 dealer_id uuid NOT NULL REFERENCES dealers(id),
 attribution_id uuid NOT NULL REFERENCES dealer_shop_attributions(id),
 contract_id uuid NOT NULL REFERENCES dealer_contracts(id),
 territory_grant_id uuid NOT NULL REFERENCES dealer_territory_grants(id),
 claimed_paid_at timestamptz NOT NULL,
 candidate_gross_minor bigint NOT NULL
   CHECK(candidate_gross_minor>0 AND candidate_gross_minor<=999999999999999),
 commission_rate_bps integer NOT NULL DEFAULT 5000 CHECK(commission_rate_bps=5000),
 -- No payout rounding rule has been approved. Preserve 1/2 paisa if odd.
 gross_half_floor_minor bigint GENERATED ALWAYS AS
   ((candidate_gross_minor * 5000::bigint)/10000::bigint) STORED,
 fractional_paisa_bps integer GENERATED ALWAYS AS
   (((candidate_gross_minor * 5000::bigint)%10000::bigint)::integer) STORED,
 checked_by uuid NOT NULL REFERENCES users(id),
 reason text NOT NULL CHECK(char_length(reason) BETWEEN 8 AND 500),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(shop_id,allocation_candidate_id)
);
CREATE INDEX dealer_eligibility_preview_dealer ON dealer_commission_eligibility_previews(dealer_id,id);

-- A privileged direct INSERT cannot select an arbitrary dealer, contract or
-- attribution. All values must be derived from the same source allocation and
-- the SINGLE signed, effective attribution at the CLAIMED payment timestamp.
-- This timestamp is unverified and thus produces a preview, never an earning.
CREATE FUNCTION public.dealer_eligibility_preview_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $$
DECLARE source_row record;
DECLARE finance_ok boolean;
BEGIN
 SELECT f.enabled INTO finance_ok FROM public.manual_saas_finance_approvers f
 WHERE f.user_id=NEW.checked_by;
 IF coalesce(finance_ok,false) IS NOT TRUE THEN
   RAISE EXCEPTION 'finance preview authority missing' USING ERRCODE='23514';
 END IF;
 SELECT a.shop_id,a.amount_minor,c.paid_at,
        x.id AS attribution_id,x.dealer_id,x.contract_id,x.territory_grant_id
 INTO source_row
 FROM public.manual_saas_subscription_allocation_candidates a
 JOIN public.manual_saas_payment_claims c ON c.id=a.claim_id
 JOIN public.dealer_shop_attributions x
   ON x.shop_id=a.shop_id
   AND x.effective_from<=c.paid_at
   AND (x.effective_to IS NULL OR c.paid_at<x.effective_to)
 JOIN public.dealers d ON d.id=x.dealer_id AND d.status='ACTIVE'
 JOIN public.dealer_contracts t ON t.id=x.contract_id
   AND t.dealer_id=x.dealer_id AND t.status='SIGNED'
   AND t.commission_bps=5000
   AND t.term_start<=c.paid_at AND c.paid_at<t.term_end
 JOIN public.dealer_territory_grants g ON g.id=x.territory_grant_id
   AND g.dealer_id=x.dealer_id AND g.contract_id=t.id
   AND g.status='ACTIVE' AND g.effective_from<=c.paid_at
   AND (g.effective_to IS NULL OR c.paid_at<g.effective_to)
 WHERE a.id=NEW.allocation_candidate_id;
 IF NOT FOUND
  OR source_row.shop_id<>NEW.shop_id
  OR source_row.dealer_id<>NEW.dealer_id
  OR source_row.attribution_id<>NEW.attribution_id
  OR source_row.contract_id<>NEW.contract_id
  OR source_row.territory_grant_id<>NEW.territory_grant_id
  OR source_row.paid_at<>NEW.claimed_paid_at
  OR source_row.amount_minor<>NEW.candidate_gross_minor THEN
   RAISE EXCEPTION 'dealer eligibility preview does not match signed attribution'
     USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER dealer_eligibility_preview_guard
 BEFORE INSERT ON dealer_commission_eligibility_previews
 FOR EACH ROW EXECUTE FUNCTION public.dealer_eligibility_preview_guard();
REVOKE ALL ON FUNCTION public.dealer_eligibility_preview_guard() FROM PUBLIC;

GRANT SELECT,INSERT ON dealer_commission_eligibility_previews TO ozzyl_app;
REVOKE UPDATE,DELETE ON dealer_commission_eligibility_previews FROM ozzyl_app;
