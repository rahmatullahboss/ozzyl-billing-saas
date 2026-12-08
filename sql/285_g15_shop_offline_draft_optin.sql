-- OFF-01: shop-scoped, owner-opt-in, DRAFT-ONLY G15 capability.
-- No sale, invoice, stock, receipt, payment, credit or payout authority.
CREATE TABLE public.shop_g15_draft_preferences(
 shop_id uuid PRIMARY KEY REFERENCES public.shops(id),
 enabled boolean NOT NULL DEFAULT false,
 version bigint NOT NULL CHECK(version>=1),
 updated_by uuid NOT NULL REFERENCES public.users(id),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE public.shop_g15_draft_preference_events(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 shop_id uuid NOT NULL REFERENCES public.shops(id),
 actor_id uuid NOT NULL REFERENCES public.users(id),
 request_key text NOT NULL CHECK(request_key ~ '^[A-Za-z0-9_-]{16,100}$'),
 expected_version bigint NOT NULL CHECK(expected_version>=0),
 old_enabled boolean NOT NULL,
 new_enabled boolean NOT NULL,
 new_version bigint NOT NULL CHECK(new_version>=1),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(shop_id,request_key),
 UNIQUE(shop_id,new_version)
);
CREATE FUNCTION public.g15_preference_event_immutable() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $immutable$
BEGIN
 RAISE EXCEPTION 'G15_PREFERENCE_EVENT_IMMUTABLE' USING ERRCODE='23514';
END $immutable$;
REVOKE ALL ON FUNCTION public.g15_preference_event_immutable() FROM PUBLIC;
CREATE TRIGGER g15_preference_event_immutable BEFORE UPDATE OR DELETE
 ON public.shop_g15_draft_preference_events FOR EACH ROW
 EXECUTE FUNCTION public.g15_preference_event_immutable();

REVOKE ALL ON public.shop_g15_draft_preferences,
 public.shop_g15_draft_preference_events
 FROM PUBLIC,ozzyl_app,ozzyl_auth_control_writer,ozzyl_dealer_platform;
ALTER TABLE public.shop_g15_draft_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shop_g15_draft_preferences FORCE ROW LEVEL SECURITY;
ALTER TABLE public.shop_g15_draft_preference_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shop_g15_draft_preference_events FORCE ROW LEVEL SECURITY;
DO $policy$
BEGIN
 EXECUTE format('CREATE POLICY g15_preferences_owner ON public.shop_g15_draft_preferences TO %I USING (true) WITH CHECK (true)',current_user);
 EXECUTE format('CREATE POLICY g15_events_owner ON public.shop_g15_draft_preference_events TO %I USING (true) WITH CHECK (true)',current_user);
END $policy$;

CREATE FUNCTION public.g15_shop_offline_draft_actor_locked(
 p_actor uuid,p_session_hash text,p_shop uuid,p_owner_only boolean
) RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $locked$
DECLARE accepted boolean:=false;
BEGIN
 IF p_actor IS NULL OR p_shop IS NULL OR p_session_hash IS NULL OR
    p_session_hash !~ '^[a-f0-9]{64}$' OR p_owner_only IS NULL
 THEN RETURN false; END IF;
 SELECT true INTO accepted
 FROM public.sessions se
 JOIN public.users u ON u.id=se.user_id
 JOIN public.memberships m ON m.user_id=u.id
 JOIN public.shops sh ON sh.id=m.shop_id
 WHERE se.token_hash=p_session_hash AND se.user_id=p_actor
  AND se.expires_at>clock_timestamp()
  AND u.email_verified_at IS NOT NULL
  AND m.shop_id=p_shop AND m.active AND m.invite_revoked_at IS NULL
  AND m.role IN('OWNER','CASHIER')
  AND (NOT p_owner_only OR m.role='OWNER')
  AND sh.subscription_disabled_at IS NULL
  AND (sh.subscription_mode='ONGOING' OR sh.active_until>clock_timestamp())
 FOR SHARE OF se,u,m,sh;
 RETURN coalesce(accepted,false);
END $locked$;
REVOKE ALL ON FUNCTION public.g15_shop_offline_draft_actor_locked(uuid,text,uuid,boolean)
 FROM PUBLIC,ozzyl_app,ozzyl_dealer_platform;
GRANT EXECUTE ON FUNCTION public.g15_shop_offline_draft_actor_locked(uuid,text,uuid,boolean)
 TO ozzyl_auth_control_writer;

CREATE FUNCTION public.g15_read_shop_offline_draft_preference(
 p_actor uuid,p_session_hash text,p_shop uuid
) RETURNS TABLE(enabled boolean,version bigint)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $read$
BEGIN
 IF NOT public.g15_shop_offline_draft_actor_locked(p_actor,p_session_hash,p_shop,false)
 THEN RAISE EXCEPTION 'G15_SHOP_ACCESS_DENIED' USING ERRCODE='42501'; END IF;
 RETURN QUERY SELECT q.enabled,q.version
  FROM public.shop_g15_draft_preferences q WHERE q.shop_id=p_shop;
 IF NOT FOUND THEN RETURN QUERY SELECT false,0::bigint; END IF;
END $read$;
REVOKE ALL ON FUNCTION public.g15_read_shop_offline_draft_preference(uuid,text,uuid)
 FROM PUBLIC,ozzyl_app,ozzyl_dealer_platform;
GRANT EXECUTE ON FUNCTION public.g15_read_shop_offline_draft_preference(uuid,text,uuid)
 TO ozzyl_auth_control_writer;

CREATE FUNCTION public.g15_publish_shop_offline_draft_preference(
 p_actor uuid,p_session_hash text,p_shop uuid,
 p_request_key text,p_expected_version bigint,p_enabled boolean
) RETURNS TABLE(enabled boolean,version bigint)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $publish$
DECLARE previous public.shop_g15_draft_preferences%ROWTYPE;
 receipt public.shop_g15_draft_preference_events%ROWTYPE;
 next_version bigint;
BEGIN
 IF NOT public.g15_shop_offline_draft_actor_locked(p_actor,p_session_hash,p_shop,true)
 THEN RAISE EXCEPTION 'G15_SHOP_OWNER_REQUIRED' USING ERRCODE='42501'; END IF;
 IF p_request_key IS NULL OR p_request_key !~ '^[A-Za-z0-9_-]{16,100}$' OR
    p_expected_version IS NULL OR p_expected_version<0 OR p_enabled IS NULL
 THEN RAISE EXCEPTION 'G15_PREFERENCE_INVALID' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('g15-setting:'||p_shop::text,0));
 SELECT * INTO receipt FROM public.shop_g15_draft_preference_events ev
 WHERE ev.shop_id=p_shop AND ev.request_key=p_request_key;
 IF FOUND THEN
  IF receipt.actor_id<>p_actor OR receipt.expected_version<>p_expected_version OR
     receipt.new_enabled<>p_enabled
  THEN RAISE EXCEPTION 'G15_PREFERENCE_REQUEST_CONFLICT' USING ERRCODE='23505'; END IF;
  RETURN QUERY SELECT receipt.new_enabled,receipt.new_version; RETURN;
 END IF;
 SELECT * INTO previous FROM public.shop_g15_draft_preferences q
 WHERE q.shop_id=p_shop FOR UPDATE;
 IF (CASE WHEN FOUND THEN previous.version ELSE 0 END)<>p_expected_version
 THEN RAISE EXCEPTION 'G15_PREFERENCE_VERSION_CONFLICT' USING ERRCODE='40001'; END IF;
 next_version=p_expected_version+1;
 INSERT INTO public.shop_g15_draft_preferences(shop_id,enabled,version,updated_by)
 VALUES(p_shop,p_enabled,next_version,p_actor)
 ON CONFLICT(shop_id) DO UPDATE
 SET enabled=excluded.enabled,version=excluded.version,
     updated_by=excluded.updated_by,updated_at=clock_timestamp();
 INSERT INTO public.shop_g15_draft_preference_events(
  shop_id,actor_id,request_key,expected_version,old_enabled,
  new_enabled,new_version
 ) VALUES(p_shop,p_actor,p_request_key,p_expected_version,
  coalesce(previous.enabled,false),p_enabled,next_version);
 RETURN QUERY SELECT p_enabled,next_version;
END $publish$;
REVOKE ALL ON FUNCTION public.g15_publish_shop_offline_draft_preference(uuid,text,uuid,text,bigint,boolean)
 FROM PUBLIC,ozzyl_app,ozzyl_dealer_platform;
GRANT EXECUTE ON FUNCTION public.g15_publish_shop_offline_draft_preference(uuid,text,uuid,text,bigint,boolean)
 TO ozzyl_auth_control_writer;
