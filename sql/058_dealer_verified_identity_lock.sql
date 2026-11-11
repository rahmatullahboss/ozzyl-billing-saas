-- G11 / main-055 forward-only 058. No broad user UPDATE privilege.
-- Approval requires an atomic lock of one verified user, not a SELECT FOR SHARE
-- issued by a non-owner platform group against users/password_hash data.
CREATE FUNCTION public.dealer_lock_verified_user(p_user_id uuid)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE verified boolean:=false;
BEGIN
  SELECT true INTO verified FROM public.users AS u
    WHERE u.id=p_user_id AND u.email_verified_at IS NOT NULL
    FOR SHARE OF u;
  RETURN COALESCE(verified,false);
END $fn$;
REVOKE ALL PRIVILEGES ON FUNCTION public.dealer_lock_verified_user(uuid)
  FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.dealer_lock_verified_user(uuid)
  TO ozzyl_dealer_platform;
