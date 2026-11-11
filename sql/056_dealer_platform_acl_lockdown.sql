-- G11 MAIN-055 forward-only 056: control-plane Finance/Dealer DB lockdown.
-- Canonical POS NEXT 001-039, Dealer 040-053, Consent 054, COGS 055
-- are IMMUTABLE. No runtime activation in this migration.
-- The ordinary ozzyl_app login must NOT have raw dealer/finance access,
-- and no caller-supplied app.shop_id may grant platform-global finance rights.
-- Until 057 (independent NOLOGIN platform group) and audited application
-- adapter exist, Dealer feature flags must remain default OFF.

DO $dealer_acl$
DECLARE tab text; col record; fn record; oid oid;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ozzyl_app') THEN
    RAISE EXCEPTION 'Missing POS application role';
  END IF;
  FOREACH tab IN ARRAY ARRAY[
    'dealer_application_receipts',
    'dealer_applications',
    'dealer_command_requests',
    'dealer_commission_eligibility_previews',
    'dealer_contracts',
    'dealer_events',
    'dealer_lead_requests',
    'dealer_leads',
    'dealer_memberships',
    'dealer_shop_attributions',
    'dealer_territories',
    'dealer_territory_grants',
    'dealers',
    'manual_saas_finance_approvers',
    'manual_saas_finance_attestations',
    'manual_saas_payment_claims',
    'manual_saas_payment_reviews',
    'manual_saas_receiving_accounts',
    'manual_saas_settlement_clearing_candidates',
    'manual_saas_subscription_allocation_candidates',
    'saas_entitlement_charge_certificates',
    'saas_manual_collection_receipts',
    'saas_manual_receipt_refunds',
    'saas_provider_refund_certificates',
    'saas_provider_settlement_certificates',
    'saas_refund_review_cases',
    'saas_settlement_evidence_review_actions',
    'saas_settlement_evidence_submissions',
    'saas_settlement_proof_requests',
    'saas_subscription_entitlement_activations'
  ] LOOP
    oid:=to_regclass(format('public.%I',tab));
    IF oid IS NULL THEN RAISE EXCEPTION 'Missing Dealer 040-053 table: %',tab; END IF;
    EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM ozzyl_app',tab);
    -- Original Dealer SQL granted some UPDATE(column) privileges.
    -- Table-level REVOKE alone does NOT remove those column grants.
    FOR col IN SELECT attname FROM pg_attribute WHERE attrelid=oid
      AND attnum>0 AND NOT attisdropped
    LOOP
      EXECUTE format('REVOKE ALL PRIVILEGES (%I) ON TABLE public.%I FROM ozzyl_app',
        col.attname,tab);
    END LOOP;
  END LOOP;
  -- Views can execute as view owner: deny every discovered Dealer view.
  REVOKE ALL PRIVILEGES ON TABLE public.saas_entitlement_refund_review,
    public.saas_settlement_evidence_metadata_review,
    public.saas_settlement_evidence_independent_review,
    public.saas_settlement_provider_auth_readiness
    FROM ozzyl_app,PUBLIC;
  -- Own immutable Dealer functions only. Do not touch merchant billing functions.
  FOR fn IN
    SELECT p.oid::regprocedure AS signature FROM pg_proc p
    JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname=ANY(ARRAY[
      'dealer_enforce_territory_conflicts',
    'dealer_lock_admin_authority',
    'dealer_lock_member_authority',
    'dealer_lock_signed_contract',
    'dealer_lock_active_territory',
    'manual_saas_distinct_reviewer',
    'manual_saas_finance_attestation_guard',
    'manual_saas_lock_finance_actor',
    'manual_saas_allocation_candidate_guard',
    'dealer_eligibility_preview_guard',
    'manual_saas_clearing_candidate_guard',
    'saas_manual_collection_receipt_guard',
    'saas_manual_refund_guard',
    'saas_subscription_entitlement_guard',
    'saas_refund_review_case_guard',
    'saas_settlement_proof_request_guard',
    'saas_settlement_evidence_submission_guard',
    'saas_settlement_evidence_review_guard'
    ])
  LOOP
    EXECUTE format('REVOKE ALL PRIVILEGES ON FUNCTION %s FROM ozzyl_app,PUBLIC',
      fn.signature);
  END LOOP;
END $dealer_acl$;

-- FORCE RLS on all thirteen true shop-scoped Dealer 040-053 relations.
-- Platform global Admin access requires a separate role, never POS app.shop_id.
ALTER TABLE public.dealer_commission_eligibility_previews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dealer_commission_eligibility_previews FORCE ROW LEVEL SECURITY;
CREATE POLICY cp84_owner_maintenance ON public.dealer_commission_eligibility_previews
  FOR ALL TO ozzyl_owner USING (true) WITH CHECK (true);

ALTER TABLE public.dealer_shop_attributions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dealer_shop_attributions FORCE ROW LEVEL SECURITY;
CREATE POLICY cp84_owner_maintenance ON public.dealer_shop_attributions
  FOR ALL TO ozzyl_owner USING (true) WITH CHECK (true);

ALTER TABLE public.manual_saas_payment_claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.manual_saas_payment_claims FORCE ROW LEVEL SECURITY;
CREATE POLICY cp84_owner_maintenance ON public.manual_saas_payment_claims
  FOR ALL TO ozzyl_owner USING (true) WITH CHECK (true);

ALTER TABLE public.manual_saas_settlement_clearing_candidates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.manual_saas_settlement_clearing_candidates FORCE ROW LEVEL SECURITY;
CREATE POLICY cp84_owner_maintenance ON public.manual_saas_settlement_clearing_candidates
  FOR ALL TO ozzyl_owner USING (true) WITH CHECK (true);

ALTER TABLE public.manual_saas_subscription_allocation_candidates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.manual_saas_subscription_allocation_candidates FORCE ROW LEVEL SECURITY;
CREATE POLICY cp84_owner_maintenance ON public.manual_saas_subscription_allocation_candidates
  FOR ALL TO ozzyl_owner USING (true) WITH CHECK (true);

ALTER TABLE public.saas_entitlement_charge_certificates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.saas_entitlement_charge_certificates FORCE ROW LEVEL SECURITY;
CREATE POLICY cp84_owner_maintenance ON public.saas_entitlement_charge_certificates
  FOR ALL TO ozzyl_owner USING (true) WITH CHECK (true);

ALTER TABLE public.saas_manual_collection_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.saas_manual_collection_receipts FORCE ROW LEVEL SECURITY;
CREATE POLICY cp84_owner_maintenance ON public.saas_manual_collection_receipts
  FOR ALL TO ozzyl_owner USING (true) WITH CHECK (true);

ALTER TABLE public.saas_manual_receipt_refunds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.saas_manual_receipt_refunds FORCE ROW LEVEL SECURITY;
CREATE POLICY cp84_owner_maintenance ON public.saas_manual_receipt_refunds
  FOR ALL TO ozzyl_owner USING (true) WITH CHECK (true);

ALTER TABLE public.saas_refund_review_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.saas_refund_review_cases FORCE ROW LEVEL SECURITY;
CREATE POLICY cp84_owner_maintenance ON public.saas_refund_review_cases
  FOR ALL TO ozzyl_owner USING (true) WITH CHECK (true);

ALTER TABLE public.saas_settlement_evidence_review_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.saas_settlement_evidence_review_actions FORCE ROW LEVEL SECURITY;
CREATE POLICY cp84_owner_maintenance ON public.saas_settlement_evidence_review_actions
  FOR ALL TO ozzyl_owner USING (true) WITH CHECK (true);

ALTER TABLE public.saas_settlement_evidence_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.saas_settlement_evidence_submissions FORCE ROW LEVEL SECURITY;
CREATE POLICY cp84_owner_maintenance ON public.saas_settlement_evidence_submissions
  FOR ALL TO ozzyl_owner USING (true) WITH CHECK (true);

ALTER TABLE public.saas_settlement_proof_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.saas_settlement_proof_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY cp84_owner_maintenance ON public.saas_settlement_proof_requests
  FOR ALL TO ozzyl_owner USING (true) WITH CHECK (true);

ALTER TABLE public.saas_subscription_entitlement_activations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.saas_subscription_entitlement_activations FORCE ROW LEVEL SECURITY;
CREATE POLICY cp84_owner_maintenance ON public.saas_subscription_entitlement_activations
  FOR ALL TO ozzyl_owner USING (true) WITH CHECK (true);
