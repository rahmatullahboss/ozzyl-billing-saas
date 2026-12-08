-- COM-02: partner portal self-service selection without private-member enumeration.
-- Never grants guest/merchant reads of dealers. Server-only restricted LOGIN,
-- current verified cookie session, active membership; no financial writer.
CREATE FUNCTION public.dealer_portal_member_choices(p_actor uuid,p_token_hash text)
RETURNS TABLE(dealer_id uuid,dealer_name text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $choices$
BEGIN
 IF p_actor IS NULL OR p_token_hash IS NULL OR p_token_hash !~ '^[a-f0-9]{64}$' OR
   NOT EXISTS (
    SELECT 1 FROM public.sessions s
    JOIN public.users u ON u.id=s.user_id
    WHERE s.user_id=p_actor AND s.token_hash=p_token_hash
      AND s.expires_at>clock_timestamp()
      AND u.email_verified_at IS NOT NULL
    FOR SHARE OF s,u
   )
 THEN RAISE EXCEPTION 'DEALER_CURRENT_SESSION_REQUIRED' USING ERRCODE='42501'; END IF;
 RETURN QUERY SELECT d.id,d.display_name
 FROM public.dealer_memberships dm
 JOIN public.dealers d ON d.id=dm.dealer_id
 WHERE dm.user_id=p_actor AND dm.status='ACTIVE'
  AND dm.revoked_at IS NULL AND d.status='ACTIVE'
 ORDER BY d.id LIMIT 21 FOR SHARE OF dm,d;
END $choices$;
REVOKE ALL ON FUNCTION public.dealer_portal_member_choices(uuid,text) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.dealer_portal_member_choices(uuid,text) TO ozzyl_dealer_platform;
