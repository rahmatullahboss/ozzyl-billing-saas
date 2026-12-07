-- COM-02 follow-up: variable contract percentage, immutable published-policy authority.
-- Existing 50% signed terms, preview rows, half-paisa columns stay untouched.
ALTER TABLE public.dealer_contracts DROP CONSTRAINT dealer_contracts_commission_bps_check;
ALTER TABLE public.dealer_contracts
 ADD CONSTRAINT dealer_contracts_commission_bps_check CHECK(commission_bps BETWEEN 0 AND 10000);
ALTER TABLE public.dealer_contracts
 ADD COLUMN commission_policy_version bigint REFERENCES public.dealer_commission_policy_sets(version),
 ADD COLUMN commission_policy_id text;
ALTER TABLE public.dealer_contracts
 ADD CONSTRAINT dealer_contract_policy_snapshot_both CHECK (
  (commission_policy_version IS NULL AND commission_policy_id IS NULL) OR
  (commission_policy_version IS NOT NULL AND commission_policy_id IS NOT NULL AND
   length(commission_policy_id) BETWEEN 1 AND 160));

ALTER TABLE public.dealer_commission_eligibility_previews
 DROP CONSTRAINT dealer_commission_eligibility_preview_commission_rate_bps_check;
ALTER TABLE public.dealer_commission_eligibility_previews
 ADD CONSTRAINT dealer_preview_variable_rate_bounds
 CHECK(commission_rate_bps BETWEEN 0 AND 10000);
-- Existing gross_half_floor_minor and fractional_paisa_bps are historic 50% evidence,
-- never repurpose or recalculate them. New columns use contract's explicit rate.
ALTER TABLE public.dealer_commission_eligibility_previews
 ADD COLUMN commission_floor_minor bigint GENERATED ALWAYS AS (
   floor(candidate_gross_minor::numeric * commission_rate_bps::numeric / 10000)::bigint) STORED,
 ADD COLUMN commission_fractional_bps integer GENERATED ALWAYS AS (
   mod(candidate_gross_minor::numeric * commission_rate_bps::numeric,10000)::integer) STORED;

CREATE FUNCTION public.dealer_signed_contract_rate_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $policy$
DECLARE active_set public.dealer_commission_policy_sets%ROWTYPE;
        selection jsonb; candidate jsonb; candidate_rate integer;
BEGIN
 IF NEW.status <> 'SIGNED' THEN RETURN NEW; END IF;
 SELECT * INTO active_set FROM public.dealer_commission_policy_sets
 WHERE effective_from_ms<=floor(extract(epoch FROM clock_timestamp())*1000)::bigint
 ORDER BY version DESC LIMIT 1;
 IF NOT FOUND THEN RAISE EXCEPTION 'COMMISSION_PUBLISHED_POLICY_REQUIRED' USING ERRCODE='23514'; END IF;
 SELECT value INTO selection FROM jsonb_array_elements(active_set.rules)
 WHERE value->>'partnerId'=NEW.dealer_id::text
   AND NOT (value?'planId' OR value?'groupId' OR value?'event')
 LIMIT 1;
 IF selection IS NULL THEN
  SELECT value INTO selection FROM jsonb_array_elements(active_set.rules)
  WHERE NOT (value?'partnerId' OR value?'planId' OR value?'groupId' OR value?'event')
  LIMIT 1;
 END IF;
 IF selection IS NULL OR selection->'terms'->>'mode'<>'PERCENT' THEN
  RAISE EXCEPTION 'COMMISSION_PERCENT_POLICY_NOT_APPLICABLE' USING ERRCODE='23514';
 END IF;
 candidate_rate:=(selection->'terms'->>'rateBps')::integer;
 IF candidate_rate IS DISTINCT FROM NEW.commission_bps THEN
  RAISE EXCEPTION 'COMMISSION_CONTRACT_RATE_MISMATCH' USING ERRCODE='23514';
 END IF;
 NEW.commission_policy_version:=active_set.version;
 NEW.commission_policy_id:=selection->>'policyId';
 RETURN NEW;
END $policy$;
REVOKE ALL ON FUNCTION public.dealer_signed_contract_rate_guard() FROM PUBLIC;
CREATE TRIGGER dealer_signed_contract_rate_guard
 BEFORE INSERT ON public.dealer_contracts
 FOR EACH ROW EXECUTE FUNCTION public.dealer_signed_contract_rate_guard();

CREATE OR REPLACE FUNCTION public.dealer_eligibility_preview_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $preview$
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
  AND t.commission_bps=NEW.commission_rate_bps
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
END $preview$;
