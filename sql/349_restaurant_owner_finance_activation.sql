-- REST-09D: auditable, Owner-only and tenant-scoped activation for the
-- already installed Prepared ingredients + FULL recorded-only Refund writers.
-- Independently guarded transaction writers remain source-authoritative.
-- NEW/UNSELECTED SHOPS DEFAULT OFF. No direct app/control-role table DML.
CREATE TABLE public.restaurant_finance_activation_state(
 shop_id uuid PRIMARY KEY REFERENCES public.shops(id) ON DELETE RESTRICT,
 version bigint NOT NULL DEFAULT 0 CHECK(version>=0),
 prepared_enabled boolean NOT NULL DEFAULT false,
 refund_enabled boolean NOT NULL DEFAULT false,
 updated_by uuid REFERENCES public.users(id),
 updated_at timestamptz NOT NULL DEFAULT transaction_timestamp()
);
CREATE TABLE public.restaurant_finance_activation_events(
 shop_id uuid NOT NULL REFERENCES public.shops(id) ON DELETE RESTRICT,
 version bigint NOT NULL CHECK(version>=1),
 actor_id uuid NOT NULL REFERENCES public.users(id),
 request_key text NOT NULL CHECK(request_key ~ '^[A-Za-z0-9_-]{16,100}$'),
 kind text NOT NULL CHECK(kind IN ('PREPARED','REFUND')),
 old_enabled boolean NOT NULL,
 new_enabled boolean NOT NULL,
 recorded_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
 PRIMARY KEY(shop_id,version), UNIQUE(shop_id,request_key)
);
ALTER TABLE public.restaurant_finance_activation_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.restaurant_finance_activation_state FORCE ROW LEVEL SECURITY;
ALTER TABLE public.restaurant_finance_activation_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.restaurant_finance_activation_events FORCE ROW LEVEL SECURITY;
CREATE POLICY restaurant_finance_state_owner ON public.restaurant_finance_activation_state
 FOR ALL TO ozzyl_owner
 USING(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid);
CREATE POLICY restaurant_finance_events_owner ON public.restaurant_finance_activation_events
 FOR ALL TO ozzyl_owner
 USING(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid);
-- SQL348 intentionally exposed only a readonly policy to its restricted definer.
-- This additional owner-only policy enables *only* authenticated activation
-- functions to update the existing per-shop authority.
CREATE POLICY restaurant_refund_authority_control_owner
 ON public.restaurant_prepared_refund_authority
 FOR ALL TO ozzyl_owner
 USING(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON public.restaurant_finance_activation_state,
 public.restaurant_finance_activation_events FROM PUBLIC,ozzyl_app,ozzyl_auth_control_writer;
CREATE TRIGGER restaurant_finance_activation_events_immutable
 BEFORE UPDATE OR DELETE ON public.restaurant_finance_activation_events
 FOR EACH ROW EXECUTE FUNCTION public.restaurant_preparation_no_rewrite();
CREATE TRIGGER restaurant_finance_activation_events_no_truncate
 BEFORE TRUNCATE ON public.restaurant_finance_activation_events
 FOR EACH STATEMENT EXECUTE FUNCTION public.restaurant_preparation_no_rewrite();

-- The raw bearer is verified against the session hash inside the privileged
-- boundary. The caller cannot choose arbitrary Shop/Owner identities.
CREATE FUNCTION public.restaurant_finance_activation_actor(
 p_actor uuid,p_session_hash text,p_shop uuid,p_raw_bearer text
) RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER
 SET search_path=pg_catalog,pg_temp AS $auth$
BEGIN
 IF NOT pg_has_role(session_user,'ozzyl_auth_control_writer','USAGE')
   OR p_shop IS NULL OR p_actor IS NULL
   OR p_session_hash IS NULL OR p_session_hash !~ '^[a-f0-9]{64}$'
   OR p_raw_bearer IS NULL OR length(p_raw_bearer) NOT BETWEEN 30 AND 200
   OR encode(sha256(convert_to(p_raw_bearer,'UTF8')),'hex')<>p_session_hash
 THEN RETURN false;END IF;
 IF NOT public.restaurant_feature_setting_actor_locked(p_actor,p_session_hash,p_shop,true)
 THEN RETURN false;END IF;
 PERFORM set_config('app.shop_id',p_shop::text,true);
 PERFORM set_config('app.g17_bearer_token',p_raw_bearer,true);
 RETURN true;
END $auth$;
REVOKE ALL ON FUNCTION public.restaurant_finance_activation_actor(uuid,text,uuid,text)
 FROM PUBLIC,ozzyl_app,ozzyl_dealer_platform,ozzyl_auth_control_writer;

CREATE FUNCTION public.restaurant_finance_activation_read(
 p_actor uuid,p_session_hash text,p_shop uuid,p_raw_bearer text
) RETURNS TABLE(version bigint,prepared_enabled boolean,refund_enabled boolean,
 restaurant_enabled boolean,g16_active boolean)
 LANGUAGE plpgsql VOLATILE SECURITY DEFINER
 SET search_path=pg_catalog,pg_temp AS $read$
DECLARE v_state record; v_prepared boolean;v_refund boolean;
BEGIN
 IF NOT public.restaurant_finance_activation_actor(
  p_actor,p_session_hash,p_shop,p_raw_bearer)
 THEN RAISE EXCEPTION 'RESTAURANT_FINANCE_OWNER_SESSION_DENIED' USING ERRCODE='42501';END IF;
 -- Writer takes the exclusive version of this same advisory transaction lock.
 PERFORM pg_advisory_xact_lock_shared(hashtextextended('restaurant-finance:'||p_shop::text,0));
 SELECT s.version,s.prepared_enabled,s.refund_enabled INTO v_state
 FROM public.restaurant_finance_activation_state s WHERE s.shop_id=p_shop;
 SELECT coalesce((SELECT a.enabled FROM public.restaurant_ingredient_posting_authority a
  WHERE a.shop_id=p_shop),false) INTO v_prepared;
 SELECT coalesce((SELECT a.enabled FROM public.restaurant_prepared_refund_authority a
  WHERE a.shop_id=p_shop),false) INTO v_refund;
 IF v_prepared IS DISTINCT FROM coalesce(v_state.prepared_enabled,false)
    OR v_refund IS DISTINCT FROM coalesce(v_state.refund_enabled,false)
 THEN RAISE EXCEPTION 'RESTAURANT_FINANCE_AUTHORITY_DRIFT' USING ERRCODE='23514';END IF;
 RETURN QUERY SELECT coalesce(v_state.version,0)::bigint,v_prepared,v_refund,
  coalesce((SELECT s.enabled FROM public.shop_restaurant_preferences s WHERE s.shop_id=p_shop),false),
  coalesce((SELECT g.mode='ACTIVE' FROM public.g16_shop_authority g WHERE g.shop_id=p_shop),false);
END $read$;
REVOKE ALL ON FUNCTION public.restaurant_finance_activation_read(uuid,text,uuid,text)
 FROM PUBLIC,ozzyl_app,ozzyl_dealer_platform;
GRANT EXECUTE ON FUNCTION public.restaurant_finance_activation_read(uuid,text,uuid,text)
 TO ozzyl_auth_control_writer;

CREATE FUNCTION public.restaurant_finance_activation_publish(
 p_actor uuid,p_session_hash text,p_shop uuid,p_raw_bearer text,
 p_request_key text,p_expected_version bigint,p_kind text,p_enabled boolean
) RETURNS TABLE(version bigint,prepared_enabled boolean,refund_enabled boolean,exact_replay boolean)
 LANGUAGE plpgsql VOLATILE SECURITY DEFINER
 SET search_path=pg_catalog,pg_temp AS $publish$
DECLARE v_state record;v_event record;v_prepared boolean;v_refund boolean;
 v_old boolean;v_next bigint;
BEGIN
 IF p_request_key IS NULL OR p_request_key !~ '^[A-Za-z0-9_-]{16,100}$'
  OR p_expected_version IS NULL OR p_expected_version<0 OR p_expected_version>=9223372036854775807
  OR p_kind NOT IN ('PREPARED','REFUND') OR p_enabled IS NULL
 THEN RAISE EXCEPTION 'RESTAURANT_FINANCE_INVALID_INPUT' USING ERRCODE='22023';END IF;
 IF NOT public.restaurant_finance_activation_actor(
  p_actor,p_session_hash,p_shop,p_raw_bearer)
 THEN RAISE EXCEPTION 'RESTAURANT_FINANCE_OWNER_SESSION_DENIED' USING ERRCODE='42501';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('restaurant-finance:'||p_shop::text,0));
 SELECT s.version,s.prepared_enabled,s.refund_enabled INTO v_state
 FROM public.restaurant_finance_activation_state s WHERE s.shop_id=p_shop FOR UPDATE;
 SELECT coalesce((SELECT a.enabled FROM public.restaurant_ingredient_posting_authority a
  WHERE a.shop_id=p_shop),false) INTO v_prepared;
 SELECT coalesce((SELECT a.enabled FROM public.restaurant_prepared_refund_authority a
  WHERE a.shop_id=p_shop),false) INTO v_refund;
 IF v_prepared IS DISTINCT FROM coalesce(v_state.prepared_enabled,false)
    OR v_refund IS DISTINCT FROM coalesce(v_state.refund_enabled,false)
 THEN RAISE EXCEPTION 'RESTAURANT_FINANCE_AUTHORITY_DRIFT' USING ERRCODE='23514';END IF;
 SELECT e.actor_id,e.version,e.kind,e.new_enabled,e.old_enabled INTO v_event
 FROM public.restaurant_finance_activation_events e WHERE e.shop_id=p_shop
  AND e.request_key=p_request_key;
 IF FOUND THEN
  IF v_event.actor_id<>p_actor OR v_event.kind<>p_kind OR
     v_event.new_enabled<>p_enabled OR v_event.version<>p_expected_version+1
  THEN RAISE EXCEPTION 'RESTAURANT_FINANCE_IDEMPOTENCY_CONFLICT' USING ERRCODE='23505';END IF;
  RETURN QUERY SELECT coalesce(v_state.version,0)::bigint,v_prepared,v_refund,true;
  RETURN;
 END IF;
 IF coalesce(v_state.version,0)<>p_expected_version
 THEN RAISE EXCEPTION 'RESTAURANT_FINANCE_VERSION_CONFLICT' USING ERRCODE='40001';END IF;
 IF p_enabled THEN
  IF NOT coalesce((SELECT s.enabled FROM public.shop_restaurant_preferences s WHERE s.shop_id=p_shop),false)
    OR NOT coalesce((SELECT g.mode='ACTIVE' FROM public.g16_shop_authority g WHERE g.shop_id=p_shop),false)
  THEN RAISE EXCEPTION 'RESTAURANT_FINANCE_RESTAURANT_G16_NOT_READY' USING ERRCODE='23514';END IF;
  -- The actual Refund engine additionally requires original Payment + GL,
  -- and preparation additionally requires original ingredient cost and GL.
 END IF;
 v_old:=CASE WHEN p_kind='PREPARED' THEN v_prepared ELSE v_refund END;
 IF v_old IS NOT DISTINCT FROM p_enabled
 THEN RAISE EXCEPTION 'RESTAURANT_FINANCE_NO_STATE_CHANGE' USING ERRCODE='22023';END IF;
 v_next:=p_expected_version+1;
 IF p_kind='PREPARED' THEN
   INSERT INTO public.restaurant_ingredient_posting_authority(shop_id,enabled,approved_at,approved_by)
   VALUES(p_shop,p_enabled,CASE WHEN p_enabled THEN clock_timestamp() ELSE NULL END,
          CASE WHEN p_enabled THEN p_actor ELSE NULL END)
   ON CONFLICT(shop_id) DO UPDATE SET enabled=EXCLUDED.enabled,
       approved_at=EXCLUDED.approved_at,approved_by=EXCLUDED.approved_by;
   v_prepared:=p_enabled;
 ELSE
   INSERT INTO public.restaurant_prepared_refund_authority(shop_id,enabled,approved_at,approved_by)
   VALUES(p_shop,p_enabled,CASE WHEN p_enabled THEN clock_timestamp() ELSE NULL END,
          CASE WHEN p_enabled THEN p_actor ELSE NULL END)
   ON CONFLICT(shop_id) DO UPDATE SET enabled=EXCLUDED.enabled,
       approved_at=EXCLUDED.approved_at,approved_by=EXCLUDED.approved_by;
   v_refund:=p_enabled;
 END IF;
 INSERT INTO public.restaurant_finance_activation_state
  (shop_id,version,prepared_enabled,refund_enabled,updated_by)
 VALUES(p_shop,v_next,v_prepared,v_refund,p_actor)
 ON CONFLICT(shop_id) DO UPDATE SET version=EXCLUDED.version,
   prepared_enabled=EXCLUDED.prepared_enabled,refund_enabled=EXCLUDED.refund_enabled,
   updated_by=EXCLUDED.updated_by,updated_at=transaction_timestamp();
 INSERT INTO public.restaurant_finance_activation_events
   (shop_id,version,actor_id,request_key,kind,old_enabled,new_enabled)
 VALUES(p_shop,v_next,p_actor,p_request_key,p_kind,v_old,p_enabled);
 RETURN QUERY SELECT v_next,v_prepared,v_refund,false;
END $publish$;
REVOKE ALL ON FUNCTION public.restaurant_finance_activation_publish(uuid,text,uuid,text,text,bigint,text,boolean)
 FROM PUBLIC,ozzyl_app,ozzyl_dealer_platform;
GRANT EXECUTE ON FUNCTION public.restaurant_finance_activation_publish(uuid,text,uuid,text,text,bigint,text,boolean)
 TO ozzyl_auth_control_writer;
