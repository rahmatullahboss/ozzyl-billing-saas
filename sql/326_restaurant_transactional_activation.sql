-- REST-04: in-transaction recheck of the Owner-published Restaurant setting.
-- Same per-shop advisory-lock key and ordering as SQL301 publisher. 
-- Shared guard lock persists until the actual Floor/Ticket transaction COMMIT,
-- so an Owner disable cannot complete before an already admitted write commits.
-- Neither REST04 nor Restaurant business focus confers financial/posting rights.
CREATE FUNCTION public.restaurant_scaffold_write_allowed_locked(
  p_actor uuid,p_session_hash text,p_shop uuid,p_owner_only boolean
) RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $locked$
DECLARE approved boolean:=false;
BEGIN
  IF session_user<>'ozzyl_app' OR p_shop IS NULL OR
     current_setting('app.shop_id',true) IS DISTINCT FROM p_shop::text OR
     p_owner_only IS NULL
  THEN RAISE EXCEPTION 'RESTAURANT_TX_SCOPE_DENIED' USING ERRCODE='42501'; END IF;
  IF NOT public.restaurant_feature_setting_actor_locked(p_actor,p_session_hash,p_shop,p_owner_only)
  THEN RAISE EXCEPTION 'RESTAURANT_TX_ACTOR_DENIED' USING ERRCODE='42501'; END IF;

  -- Matches exclusive pg_advisory_xact_lock(hashtextextended('restaurant-setting:'||p_shop::text,0))
  -- in public.publish_shop_restaurant_setting. Never allow setting OFF to overtake
  -- a committed non-financial Restaurant mutation already holding this shared lock.
  PERFORM pg_advisory_xact_lock_shared(hashtextextended('restaurant-setting:'||p_shop::text,0));
  SELECT pref.enabled INTO approved
    FROM public.shop_restaurant_preferences pref WHERE pref.shop_id=p_shop;
  RETURN coalesce(approved,false);
END $locked$;

REVOKE ALL ON FUNCTION public.restaurant_scaffold_write_allowed_locked(uuid,text,uuid,boolean)
  FROM PUBLIC,ozzyl_auth_control_writer,ozzyl_dealer_platform,ozzyl_cash_refund_executor,ozzyl_commerce_capability_writer;
GRANT EXECUTE ON FUNCTION public.restaurant_scaffold_write_allowed_locked(uuid,text,uuid,boolean)
  TO ozzyl_app;
