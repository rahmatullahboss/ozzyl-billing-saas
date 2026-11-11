-- G11 main-055 forward-only 057; DO NOT activate Dealer HTTP/finance workflows.
-- Define an independent NOLOGIN platform group after 056 lockdown of POS app.
-- No stored password and no real LOGIN role is created by this migration.
-- Never GRANT this group to ozzyl_app/merchant accounts.
DO $dealer_role$
DECLARE r record;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ozzyl_dealer_platform') THEN
    CREATE ROLE ozzyl_dealer_platform NOLOGIN NOINHERIT NOSUPERUSER
      NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  END IF;
  SELECT rolcanlogin,rolsuper,rolcreatedb,rolcreaterole,rolreplication,
         rolbypassrls INTO r FROM pg_roles WHERE rolname='ozzyl_dealer_platform';
  IF r.rolcanlogin OR r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR
     r.rolreplication OR r.rolbypassrls THEN
    RAISE EXCEPTION 'Unsafe Dealer platform group role attributes';
  END IF;
  IF pg_has_role('ozzyl_app','ozzyl_dealer_platform','MEMBER') THEN
    RAISE EXCEPTION 'Ordinary POS application is not a Dealer platform member';
  END IF;
END $dealer_role$;

GRANT USAGE ON SCHEMA public TO ozzyl_dealer_platform;
-- The 23 original immutable dealer/finance evidence tables permit only
-- SELECT/INSERT; no UPDATE/DELETE of money evidence.
GRANT SELECT,INSERT ON
  public.dealer_application_receipts,
  public.dealer_applications,
  public.dealer_command_requests,
  public.dealer_commission_eligibility_previews,
  public.dealer_contracts,
  public.dealer_lead_requests,
  public.dealer_leads,
  public.dealer_memberships,
  public.dealer_shop_attributions,
  public.dealer_territory_grants,
  public.dealers,
  public.manual_saas_finance_attestations,
  public.manual_saas_payment_claims,
  public.manual_saas_payment_reviews,
  public.manual_saas_settlement_clearing_candidates,
  public.manual_saas_subscription_allocation_candidates,
  public.saas_manual_collection_receipts,
  public.saas_manual_receipt_refunds,
  public.saas_refund_review_cases,
  public.saas_settlement_evidence_review_actions,
  public.saas_settlement_evidence_submissions,
  public.saas_settlement_proof_requests,
  public.saas_subscription_entitlement_activations
TO ozzyl_dealer_platform;
-- Global catalogs/certifications are read-only. Audit is append-only.
GRANT SELECT ON
  public.dealer_territories,
  public.manual_saas_finance_approvers,
  public.manual_saas_receiving_accounts,
  public.saas_provider_refund_certificates,
  public.saas_provider_settlement_certificates,
  public.saas_entitlement_charge_certificates
TO ozzyl_dealer_platform;
GRANT INSERT ON public.dealer_events TO ozzyl_dealer_platform;
GRANT SELECT ON
  public.saas_entitlement_refund_review,
  public.saas_settlement_evidence_metadata_review,
  public.saas_settlement_evidence_independent_review,
  public.saas_settlement_provider_auth_readiness
TO ozzyl_dealer_platform;

-- Original CP40 administrative state transitions, restricted by columns.
GRANT UPDATE(status,approved_by,approved_at,suspended_at)
  ON public.dealers TO ozzyl_dealer_platform;
GRANT UPDATE(status,revoked_at)
  ON public.dealer_memberships TO ozzyl_dealer_platform;
GRANT UPDATE(status,reviewed_by,reviewed_at)
  ON public.dealer_applications TO ozzyl_dealer_platform;
GRANT UPDATE(effective_to)
  ON public.dealer_shop_attributions TO ozzyl_dealer_platform;
GRANT UPDATE(response_json)
  ON public.dealer_command_requests TO ozzyl_dealer_platform;
GRANT EXECUTE ON FUNCTION
  public.dealer_lock_admin_authority(uuid,text),
  public.dealer_lock_member_authority(uuid,text,uuid),
  public.dealer_lock_signed_contract(uuid),
  public.dealer_lock_active_territory(uuid),
  public.manual_saas_lock_finance_actor(uuid)
TO ozzyl_dealer_platform;

-- Identity catalog is column-limited; never expose password_hash or sessions.
GRANT SELECT(id,email,display_name,email_verified_at)
  ON public.users TO ozzyl_dealer_platform;
-- Shops may be read for authorized dealer attribution; cannot be changed.
GRANT SELECT ON public.shops TO ozzyl_dealer_platform;

-- These 13 RLS policies do NOT authorize any request by themselves:
-- only an authenticated, independently provisioned server-side LOGIN may
-- use the group and each transaction must revalidate live session authority.
CREATE POLICY cp84_platform_control_only ON public.dealer_commission_eligibility_previews
  FOR ALL TO ozzyl_dealer_platform USING (true) WITH CHECK (true);

CREATE POLICY cp84_platform_control_only ON public.dealer_shop_attributions
  FOR ALL TO ozzyl_dealer_platform USING (true) WITH CHECK (true);

CREATE POLICY cp84_platform_control_only ON public.manual_saas_payment_claims
  FOR ALL TO ozzyl_dealer_platform USING (true) WITH CHECK (true);

CREATE POLICY cp84_platform_control_only ON public.manual_saas_settlement_clearing_candidates
  FOR ALL TO ozzyl_dealer_platform USING (true) WITH CHECK (true);

CREATE POLICY cp84_platform_control_only ON public.manual_saas_subscription_allocation_candidates
  FOR ALL TO ozzyl_dealer_platform USING (true) WITH CHECK (true);

CREATE POLICY cp84_platform_control_only ON public.saas_entitlement_charge_certificates
  FOR ALL TO ozzyl_dealer_platform USING (true) WITH CHECK (true);

CREATE POLICY cp84_platform_control_only ON public.saas_manual_collection_receipts
  FOR ALL TO ozzyl_dealer_platform USING (true) WITH CHECK (true);

CREATE POLICY cp84_platform_control_only ON public.saas_manual_receipt_refunds
  FOR ALL TO ozzyl_dealer_platform USING (true) WITH CHECK (true);

CREATE POLICY cp84_platform_control_only ON public.saas_refund_review_cases
  FOR ALL TO ozzyl_dealer_platform USING (true) WITH CHECK (true);

CREATE POLICY cp84_platform_control_only ON public.saas_settlement_evidence_review_actions
  FOR ALL TO ozzyl_dealer_platform USING (true) WITH CHECK (true);

CREATE POLICY cp84_platform_control_only ON public.saas_settlement_evidence_submissions
  FOR ALL TO ozzyl_dealer_platform USING (true) WITH CHECK (true);

CREATE POLICY cp84_platform_control_only ON public.saas_settlement_proof_requests
  FOR ALL TO ozzyl_dealer_platform USING (true) WITH CHECK (true);

CREATE POLICY cp84_platform_control_only ON public.saas_subscription_entitlement_activations
  FOR ALL TO ozzyl_dealer_platform USING (true) WITH CHECK (true);

DO $dealer_policy_check$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM pg_policies WHERE schemaname='public'
    AND policyname='cp84_platform_control_only';
  IF n<>13 THEN RAISE EXCEPTION 'Dealer platform policy count % instead of 13',n; END IF;
  IF pg_has_role('ozzyl_app','ozzyl_dealer_platform','MEMBER') THEN
    RAISE EXCEPTION 'Unsafe POS/Dealer role membership';
  END IF;
END $dealer_policy_check$;
