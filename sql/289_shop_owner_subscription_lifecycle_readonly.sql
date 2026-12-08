-- COM01: authenticated owner-only read of canonical trial/renewal lifecycle.
-- Read-only: never extends expiry, certifies payment or modifies entitlement.
CREATE FUNCTION public.platform_owner_subscription_lifecycle(
 p_actor uuid,p_session_hash text,p_shop uuid
) RETURNS TABLE(
 subscription_mode text,subscription_kind text,trial_days_granted integer,
 active_until timestamptz,subscription_disabled boolean,as_of timestamptz,
 last_activation_id uuid,last_activation_at timestamptz,last_activation_until timestamptz
) LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $lifecycle$
BEGIN
 IF NOT public.platform_plan_request_shop_owner_locked(p_actor,p_session_hash,p_shop)
 THEN RAISE EXCEPTION 'SUBSCRIPTION_LIFECYCLE_OWNER_REQUIRED' USING ERRCODE='42501'; END IF;
 RETURN QUERY SELECT s.subscription_mode::text,s.subscription_kind::text,s.trial_days_granted,
  s.active_until,s.subscription_disabled_at IS NOT NULL,clock_timestamp(),
  a.id,a.created_at,a.new_until
 FROM public.shops s
 LEFT JOIN LATERAL (
  SELECT e.id,e.created_at,e.new_until
  FROM public.saas_subscription_entitlement_activations e
  WHERE e.shop_id=s.id ORDER BY e.created_at DESC,e.id DESC LIMIT 1
 ) a ON true
 WHERE s.id=p_shop;
END $lifecycle$;
REVOKE ALL ON FUNCTION public.platform_owner_subscription_lifecycle(uuid,text,uuid)
 FROM PUBLIC,ozzyl_app,ozzyl_dealer_platform,ozzyl_auth_session_writer;
GRANT EXECUTE ON FUNCTION public.platform_owner_subscription_lifecycle(uuid,text,uuid)
 TO ozzyl_auth_control_writer;
