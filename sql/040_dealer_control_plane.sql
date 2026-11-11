-- DEALER SCHEMA: default-OFF control plane; not payment ledger or payout activation.
-- AGENT 03 PROPOSAL ONLY. Agent 00 must review/reconcile, assign migration
-- filename after fresh main/ledger check, rehearse on fresh+restored disposable PG.
-- NEVER apply this file directly; not a migration number or release evidence.
-- Global dealer/control records are not shop-scoped RLS tables.
-- Use EXPLICIT app-role grants + every-request verified session/platform/dealer authority.
-- No merchant invoices, checkout payments, subscription receipts, commissions or payouts.
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE dealers (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 display_name text NOT NULL,legal_name text NOT NULL,
 phone text NOT NULL UNIQUE,email text,
 status text NOT NULL DEFAULT 'PENDING' CHECK(status IN('PENDING','ACTIVE','SUSPENDED')),
 created_by uuid NOT NULL REFERENCES users(id),
 approved_by uuid REFERENCES users(id),approved_at timestamptz,
 suspended_at timestamptz,created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE dealer_memberships (
 dealer_id uuid NOT NULL REFERENCES dealers(id),
 user_id uuid NOT NULL REFERENCES users(id),
 status text NOT NULL CHECK(status IN('ACTIVE','REVOKED')),
 approved_by uuid NOT NULL REFERENCES users(id),revoked_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(dealer_id,user_id)
);
CREATE INDEX dealer_memberships_user_active ON dealer_memberships(user_id,dealer_id)
 WHERE status='ACTIVE' AND revoked_at IS NULL;

CREATE TABLE dealer_applications (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 contact_fingerprint char(64) UNIQUE NOT NULL,
 name text NOT NULL,phone text NOT NULL,preferred_area text NOT NULL,
 business_name text,email text,message text,
 privacy_version text NOT NULL,marketing_consent boolean NOT NULL DEFAULT false,
 status text NOT NULL DEFAULT 'PENDING' CHECK(status IN('PENDING','APPROVED','REJECTED')),
 reviewed_by uuid REFERENCES users(id),reviewed_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),purge_after timestamptz NOT NULL
);
CREATE TABLE dealer_application_receipts (
 id uuid PRIMARY KEY,application_id uuid NOT NULL REFERENCES dealer_applications(id) ON DELETE CASCADE,
 request_key_hash char(64) NOT NULL UNIQUE,request_hash char(64) NOT NULL,
 privacy_version text NOT NULL,marketing_consent boolean NOT NULL DEFAULT false,
 accepted_at timestamptz NOT NULL DEFAULT now(),
 purge_after timestamptz NOT NULL
);
CREATE INDEX dealer_applications_pending ON dealer_applications(status,created_at);
CREATE INDEX dealer_application_receipts_latest ON dealer_application_receipts(application_id,accepted_at DESC,id DESC);

CREATE TABLE dealer_territories (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),code text NOT NULL UNIQUE,
 display_name text NOT NULL,active boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now()
);
-- A00/import approver must seed real canonical geography. Do not fabricate regions.

CREATE TABLE dealer_contracts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 dealer_id uuid NOT NULL REFERENCES dealers(id),version integer NOT NULL CHECK(version>0),
 term_start timestamptz NOT NULL,term_end timestamptz NOT NULL,
 terms_hash char(64) NOT NULL,fee_quote_minor bigint NOT NULL CHECK(fee_quote_minor>=0),
 commission_bps integer NOT NULL CHECK(commission_bps=5000),
 status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN('DRAFT','SIGNED')),
 approved_by uuid NOT NULL REFERENCES users(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(term_start<term_end),UNIQUE(dealer_id,version),UNIQUE(dealer_id,id)
);
-- Prevent two overlapping SIGNED contracts from supplying ambiguous authority.
ALTER TABLE dealer_contracts ADD CONSTRAINT dealer_contract_signed_period_no_overlap
 EXCLUDE USING gist(dealer_id WITH =,tstzrange(term_start,term_end,'[)') WITH &&)
 WHERE(status='SIGNED');

CREATE TABLE dealer_territory_grants (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 dealer_id uuid NOT NULL REFERENCES dealers(id),
 territory_id uuid NOT NULL REFERENCES dealer_territories(id),
 contract_id uuid NOT NULL,
 FOREIGN KEY(dealer_id,contract_id) REFERENCES dealer_contracts(dealer_id,id),
 effective_from timestamptz NOT NULL,effective_to timestamptz,
 exclusive boolean NOT NULL DEFAULT false,
 status text NOT NULL DEFAULT 'ACTIVE' CHECK(status IN('ACTIVE','CLOSED')),
 approved_by uuid NOT NULL REFERENCES users(id),created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(effective_to IS NULL OR effective_to>effective_from),
 UNIQUE(dealer_id,id)
);
CREATE INDEX dealer_territory_grants_dealer ON dealer_territory_grants(dealer_id,id);
ALTER TABLE dealer_territory_grants ADD CONSTRAINT dealer_exclusive_territory_no_overlap
 EXCLUDE USING gist(territory_id WITH =,
   tstzrange(effective_from,COALESCE(effective_to,'infinity'::timestamptz),'[)') WITH &&)
 WHERE(status='ACTIVE' AND exclusive);
-- The exclusion above alone does not catch exclusive-vs-nonexclusive intervals.
-- Serialize every territory insert/update, including nonexclusive grants.
CREATE FUNCTION dealer_enforce_territory_conflicts() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.territory_id::text,0));
 IF NEW.status='ACTIVE' AND EXISTS (
   SELECT 1 FROM dealer_territory_grants g
   WHERE g.territory_id=NEW.territory_id AND g.id<>NEW.id AND g.status='ACTIVE'
   AND (g.exclusive OR NEW.exclusive)
   AND tstzrange(g.effective_from,COALESCE(g.effective_to,'infinity'::timestamptz),'[)')
       && tstzrange(NEW.effective_from,COALESCE(NEW.effective_to,'infinity'::timestamptz),'[)')
 ) THEN
   RAISE EXCEPTION 'dealer territory period conflict' USING ERRCODE='23P01';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER dealer_territory_conflict BEFORE INSERT OR UPDATE
 ON dealer_territory_grants FOR EACH ROW EXECUTE FUNCTION dealer_enforce_territory_conflicts();

CREATE TABLE dealer_leads (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 dealer_id uuid NOT NULL REFERENCES dealers(id),
 created_by uuid NOT NULL REFERENCES users(id),
 prospect_name text NOT NULL,prospect_phone text NOT NULL,
 preferred_area text NOT NULL,business_name text,message text,
 consent_reference text NOT NULL,
 contact_fingerprint char(64) NOT NULL,
 request_key_hash char(64) NOT NULL,request_hash char(64) NOT NULL,
 status text NOT NULL DEFAULT 'SUBMITTED' CHECK(status IN('SUBMITTED','REVIEWING','CLOSED')),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(dealer_id,contact_fingerprint),UNIQUE(dealer_id,request_key_hash),UNIQUE(dealer_id,id)
);
CREATE INDEX dealer_leads_dealer_order ON dealer_leads(dealer_id,id);
-- Every request key retains its immutable body hash and consent, even when
-- multiple attempts deduplicate to one prospect. No cross-dealer idempotency.
CREATE TABLE dealer_lead_requests (
 dealer_id uuid NOT NULL REFERENCES dealers(id),
 request_key_hash char(64) NOT NULL,request_hash char(64) NOT NULL,
 lead_id uuid NOT NULL,
 FOREIGN KEY(dealer_id,lead_id) REFERENCES dealer_leads(dealer_id,id),
 consent_reference text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(dealer_id,request_key_hash)
);


CREATE TABLE dealer_shop_attributions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 shop_id uuid NOT NULL REFERENCES shops(id),
 dealer_id uuid NOT NULL REFERENCES dealers(id),
 contract_id uuid NOT NULL,
 FOREIGN KEY(dealer_id,contract_id) REFERENCES dealer_contracts(dealer_id,id),
 territory_grant_id uuid NOT NULL,
 FOREIGN KEY(dealer_id,territory_grant_id) REFERENCES dealer_territory_grants(dealer_id,id),
 prior_attribution_id uuid,
 approved_by uuid NOT NULL REFERENCES users(id),
 effective_from timestamptz NOT NULL,effective_to timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(effective_to IS NULL OR effective_to>effective_from),
 UNIQUE(shop_id,id),
 FOREIGN KEY(shop_id,prior_attribution_id) REFERENCES dealer_shop_attributions(shop_id,id)
);
CREATE INDEX dealer_shop_attributions_dealer ON dealer_shop_attributions(dealer_id,id);
CREATE INDEX dealer_shop_attributions_shop ON dealer_shop_attributions(shop_id,effective_from DESC);
ALTER TABLE dealer_shop_attributions ADD CONSTRAINT dealer_shop_attribution_no_overlap
 EXCLUDE USING gist(shop_id WITH =,
 tstzrange(effective_from,COALESCE(effective_to,'infinity'::timestamptz),'[)') WITH &&);

CREATE TABLE dealer_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 actor_user_id uuid NOT NULL REFERENCES users(id),
 kind text NOT NULL,target_id uuid NOT NULL,reason text NOT NULL,
 detail jsonb NOT NULL DEFAULT '{}'::jsonb,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX dealer_events_target_created ON dealer_events(target_id,created_at DESC);

CREATE TABLE dealer_command_requests (
 actor_user_id uuid NOT NULL REFERENCES users(id),request_key text NOT NULL,
 kind text NOT NULL,request_hash char(64) NOT NULL,response_json jsonb,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(actor_user_id,request_key)
);

-- No generic ALL TABLE privileges. No role elevation or merchant bill SELECT.
GRANT SELECT,INSERT ON dealers TO ozzyl_app;
GRANT UPDATE(status,approved_by,approved_at,suspended_at) ON dealers TO ozzyl_app;
GRANT SELECT,INSERT ON dealer_memberships TO ozzyl_app;
GRANT UPDATE(status,revoked_at) ON dealer_memberships TO ozzyl_app;
GRANT SELECT,INSERT ON dealer_applications TO ozzyl_app;
GRANT UPDATE(status,reviewed_by,reviewed_at) ON dealer_applications TO ozzyl_app;
GRANT SELECT,INSERT ON dealer_application_receipts TO ozzyl_app;
GRANT SELECT ON dealer_territories TO ozzyl_app;
GRANT SELECT,INSERT ON dealer_contracts TO ozzyl_app;
GRANT SELECT,INSERT ON dealer_territory_grants TO ozzyl_app;
GRANT SELECT,INSERT ON dealer_leads, dealer_lead_requests TO ozzyl_app;
GRANT SELECT,INSERT ON dealer_shop_attributions TO ozzyl_app;
GRANT UPDATE(effective_to) ON dealer_shop_attributions TO ozzyl_app;
GRANT INSERT ON dealer_events TO ozzyl_app;
GRANT SELECT,INSERT ON dealer_command_requests TO ozzyl_app;
GRANT UPDATE(response_json) ON dealer_command_requests TO ozzyl_app;

-- A00 must separately document consent/privacy-approved retention, purge of
-- application receipts/applications and dependent backup retention. Operator-only
-- purge (after approval) cannot be run by ozzyl_app; do not turn on public form
-- without secure environment fingerprintSecret (min 32 bytes) and retentionDays.
-- A00 integration MUST verify real PG owner/app grants, two shops/two dealers,
-- concurrency/races, restored-copy schema, no SQL migration number collision.


-- Dealer transaction-scoped authority locks. The app role has SELECT only on
-- protected sessions/platform_admins/territory/contract rows. A restricted
-- SECURITY DEFINER executes the exact FOR SHARE locks with no UPDATE grant.
-- All referenced objects are schema-qualified. PUBLIC execute is forbidden.
CREATE FUNCTION public.dealer_lock_admin_authority(p_actor_id uuid,p_token_hash text)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE authorized boolean := false;
BEGIN
  SELECT true INTO authorized
  FROM public.sessions AS s
  JOIN public.users AS u ON u.id=s.user_id
  JOIN public.platform_admins AS pa ON pa.user_id=u.id
  WHERE s.user_id=p_actor_id AND s.token_hash=p_token_hash
    AND s.expires_at>now() AND u.email_verified_at IS NOT NULL
    AND pa.enabled=true
  FOR SHARE OF s,u,pa;
  RETURN coalesce(authorized,false);
END $fn$;

CREATE FUNCTION public.dealer_lock_member_authority(
  p_actor_id uuid,p_token_hash text,p_dealer_id uuid)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE session_ok boolean := false;
        dealer_ok boolean := false;
        member_ok boolean := false;
BEGIN
  SELECT true INTO session_ok
  FROM public.sessions AS s JOIN public.users AS u ON u.id=s.user_id
  WHERE s.user_id=p_actor_id AND s.token_hash=p_token_hash
    AND s.expires_at>now() AND u.email_verified_at IS NOT NULL
  FOR SHARE OF s,u;
  IF NOT coalesce(session_ok,false) THEN RETURN false; END IF;
  -- Keep the same lock order as admin suspension: dealer then membership.
  SELECT true INTO dealer_ok FROM public.dealers AS d
  WHERE d.id=p_dealer_id AND d.status='ACTIVE'
  FOR SHARE OF d;
  IF NOT coalesce(dealer_ok,false) THEN RETURN false; END IF;
  SELECT true INTO member_ok FROM public.dealer_memberships AS dm
  WHERE dm.user_id=p_actor_id AND dm.dealer_id=p_dealer_id
    AND dm.status='ACTIVE' AND dm.revoked_at IS NULL
  FOR SHARE OF dm;
  RETURN coalesce(member_ok,false);
END $fn$;

CREATE FUNCTION public.dealer_lock_signed_contract(p_dealer_id uuid)
RETURNS TABLE(contract_id uuid,term_start timestamptz,term_end timestamptz)
LANGUAGE sql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $fn$
  SELECT c.id,c.term_start,c.term_end FROM public.dealer_contracts AS c
  WHERE c.dealer_id=p_dealer_id AND c.status='SIGNED'
    AND c.term_start<=now() AND c.term_end>now()
  ORDER BY c.version DESC LIMIT 1 FOR SHARE OF c;
$fn$;

CREATE FUNCTION public.dealer_lock_active_territory(p_territory_id uuid)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE allowed boolean := false;
BEGIN
  SELECT true INTO allowed FROM public.dealer_territories AS t
  WHERE t.id=p_territory_id AND t.active=true FOR SHARE OF t;
  RETURN coalesce(allowed,false);
END $fn$;

REVOKE ALL ON FUNCTION public.dealer_lock_admin_authority(uuid,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.dealer_lock_member_authority(uuid,text,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.dealer_lock_signed_contract(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.dealer_lock_active_territory(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.dealer_lock_admin_authority(uuid,text) TO ozzyl_app;
GRANT EXECUTE ON FUNCTION public.dealer_lock_member_authority(uuid,text,uuid) TO ozzyl_app;
GRANT EXECUTE ON FUNCTION public.dealer_lock_signed_contract(uuid) TO ozzyl_app;
GRANT EXECUTE ON FUNCTION public.dealer_lock_active_territory(uuid) TO ozzyl_app;
