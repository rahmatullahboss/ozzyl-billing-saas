-- A00/CP86 canonical 059: serialise marketing opt-in/revoke with owner
-- membership revocation and customer archival WITHOUT replacing existing
-- CP84 054 marketing_consent_events columns/data or rewriting any history.
--
-- CP85/CP86's alternate 054 custody table (event_id/evidence_hash) is not
-- compatible with the canonical 054 (id/verification_ref). DO NOT apply it.
-- This is deliberately the narrow authority-lock security delta only.
--
-- In normal application transactions the scoped customer is locked first;
-- this privileged function locks the same customer and then the owner's
-- membership, which prevents active->revoked / archive races until COMMIT.
-- The generic POS role needs SELECT only on those two tables, NOT UPDATE.
CREATE FUNCTION public.marketing_consent_lock_authority(
  p_shop_id uuid,p_customer_id uuid,p_owner_user_id uuid
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $consent_lock$
DECLARE
  customer_active boolean;
  owner_authorized boolean;
BEGIN
  IF p_shop_id IS NULL OR p_customer_id IS NULL OR
     nullif(current_setting('app.shop_id',true),'') IS DISTINCT FROM p_shop_id::text
  THEN
    RAISE EXCEPTION 'Consent shop context invalid' USING ERRCODE='42501';
  END IF;
  SELECT c.active INTO customer_active
    FROM public.customers c
    WHERE c.shop_id=p_shop_id AND c.id=p_customer_id
    FOR SHARE OF c;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Scoped consent customer missing' USING ERRCODE='P0002';
  END IF;
  IF p_owner_user_id IS NOT NULL THEN
    SELECT true INTO owner_authorized FROM public.memberships m
      WHERE m.shop_id=p_shop_id AND m.user_id=p_owner_user_id
        AND m.role='OWNER' AND m.active=true AND m.invite_revoked_at IS NULL
      FOR SHARE OF m;
    IF NOT coalesce(owner_authorized,false) THEN
      RAISE EXCEPTION 'Marketing consent owner membership revoked'
        USING ERRCODE='42501';
    END IF;
  END IF;
  RETURN customer_active;
END $consent_lock$;
REVOKE ALL ON FUNCTION
  public.marketing_consent_lock_authority(uuid,uuid,uuid) FROM PUBLIC;
-- The canonical RI07 app already inserts consent through the generic POS
-- role. This narrow lock helper grants no table mutation or contact lookup.
GRANT EXECUTE ON FUNCTION
  public.marketing_consent_lock_authority(uuid,uuid,uuid) TO ozzyl_app;

-- Replace ONLY the existing append guard body, retaining its function oid,
-- trigger, grants, history, row shape, event id/revision and append-only policy.
-- Every INSERT path, even direct SQL through ozzyl_app, now takes the locks.
CREATE OR REPLACE FUNCTION public.assert_marketing_consent_append()
RETURNS trigger LANGUAGE plpgsql AS $consent_append_guard$
DECLARE
  previous_revision bigint;
  active_customer boolean;
BEGIN
  -- A verified-customer proof adapter is not installed in the CP84 canonical
  -- application. Reject direct forged customer INSERTs rather than treating
  -- a caller-supplied verification_ref as authentication.
  IF NEW.actor_kind='VERIFIED_CUSTOMER' THEN
    RAISE EXCEPTION 'Verified customer consent transport unavailable'
      USING ERRCODE='42501';
  END IF;
  active_customer:=public.marketing_consent_lock_authority(
    NEW.shop_id,NEW.customer_id,
    CASE WHEN NEW.actor_kind='SHOP_OWNER' THEN NEW.actor_id ELSE NULL END);
  IF NEW.decision='OPT_IN' AND active_customer IS NOT TRUE THEN
    RAISE EXCEPTION 'Archived customer cannot opt in'
      USING ERRCODE='23514';
  END IF;
  SELECT COALESCE(MAX(revision),0) INTO previous_revision
    FROM public.marketing_consent_events
    WHERE shop_id=NEW.shop_id AND customer_id=NEW.customer_id
      AND channel=NEW.channel AND purpose=NEW.purpose;
  IF NEW.revision<>previous_revision+1 THEN
    RAISE EXCEPTION 'MARKETING_CONSENT_REVISION_GAP' USING ERRCODE='23514';
  END IF;
  NEW.recorded_at=clock_timestamp();
  NEW.id=gen_random_uuid();
  RETURN NEW;
END $consent_append_guard$;
-- No marketing sender, consent opt-in route, independently granted
-- custody writer, shared cross-shop rights or live provider activation.
