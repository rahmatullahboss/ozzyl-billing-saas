-- COM-01 forward-only versioned, Settings-driven SaaS pricing metadata.
-- No merchant subscription/receipt/entitlement change; no automatic charge.
CREATE TABLE public.platform_subscription_plan_sets (
 version bigint PRIMARY KEY CHECK(version>0),
 effective_from_ms bigint NOT NULL UNIQUE CHECK(effective_from_ms BETWEEN 0 AND 9007199254740991),
 actor_id uuid NOT NULL REFERENCES public.users(id),
 request_key text NOT NULL UNIQUE CHECK(request_key ~ '^[A-Za-z0-9_-]{16,100}$'),
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 8 AND 300),
 plans jsonb NOT NULL CHECK(jsonb_typeof(plans)='array' AND jsonb_array_length(plans)<=30),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE FUNCTION public.platform_plan_set_immutable_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $immut$
BEGIN
 RAISE EXCEPTION 'IMMUTABLE_SUBSCRIPTION_PLAN_HISTORY' USING ERRCODE='23514';
END $immut$;
REVOKE ALL ON FUNCTION public.platform_plan_set_immutable_guard() FROM PUBLIC;
CREATE TRIGGER platform_subscription_plan_set_no_edit
 BEFORE UPDATE OR DELETE ON public.platform_subscription_plan_sets
 FOR EACH ROW EXECUTE FUNCTION public.platform_plan_set_immutable_guard();
REVOKE ALL ON public.platform_subscription_plan_sets FROM PUBLIC,ozzyl_app,ozzyl_auth_control_writer;
ALTER TABLE public.platform_subscription_plan_sets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_subscription_plan_sets FORCE ROW LEVEL SECURITY;
DO $$
BEGIN
 EXECUTE format('CREATE POLICY plan_set_owner ON public.platform_subscription_plan_sets TO %I USING (true) WITH CHECK (true)',current_user);
END $$;

-- Read and publication both require the caller's current signed session,
-- never a bare user ID or a browser-supplied price.
CREATE FUNCTION public.platform_subscription_plan_admin_locked(p_actor uuid,p_hash text)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE allowed boolean:=false;
BEGIN
 SELECT true INTO allowed FROM public.sessions s
 JOIN public.users u ON u.id=s.user_id
 JOIN public.platform_admins pa ON pa.user_id=u.id
 WHERE s.user_id=p_actor AND s.token_hash=p_hash
  AND s.expires_at>now() AND u.email_verified_at IS NOT NULL AND pa.enabled
 FOR SHARE OF s,u,pa;
 RETURN coalesce(allowed,false);
END $fn$;
REVOKE ALL ON FUNCTION public.platform_subscription_plan_admin_locked(uuid,text) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.platform_subscription_plan_admin_locked(uuid,text) TO ozzyl_auth_control_writer;

CREATE FUNCTION public.platform_read_subscription_plan_set(p_actor uuid,p_hash text,p_at_ms bigint)
RETURNS TABLE(version bigint,effective_from_ms bigint,plans jsonb)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $fn$
BEGIN
 IF NOT public.platform_subscription_plan_admin_locked(p_actor,p_hash)
 THEN RAISE EXCEPTION 'SUBSCRIPTION_PLAN_ADMIN_REQUIRED' USING ERRCODE='42501'; END IF;
 IF p_at_ms IS NULL OR p_at_ms NOT BETWEEN 0 AND 9007199254740991
 THEN RAISE EXCEPTION 'INVALID_SUBSCRIPTION_PLAN_READ_TIME' USING ERRCODE='22023'; END IF;
 RETURN QUERY SELECT s.version,s.effective_from_ms,s.plans
 FROM public.platform_subscription_plan_sets s
 WHERE s.effective_from_ms<=p_at_ms ORDER BY s.version DESC LIMIT 1;
END $fn$;
REVOKE ALL ON FUNCTION public.platform_read_subscription_plan_set(uuid,text,bigint) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.platform_read_subscription_plan_set(uuid,text,bigint) TO ozzyl_auth_control_writer;

CREATE FUNCTION public.platform_publish_subscription_plan_set(
 p_actor uuid,p_hash text,p_expected bigint,p_effective_ms bigint,
 p_request_key text,p_reason text,p_plans jsonb
) RETURNS bigint LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE prior public.platform_subscription_plan_sets%ROWTYPE;
 head_version bigint; head_effective bigint; item jsonb; cycle jsonb;
 keys text[]:=ARRAY[]::text[]; months_seen integer[]; slug text;
BEGIN
 IF NOT public.platform_subscription_plan_admin_locked(p_actor,p_hash)
 THEN RAISE EXCEPTION 'SUBSCRIPTION_PLAN_ADMIN_REQUIRED' USING ERRCODE='42501'; END IF;
 IF p_expected IS NULL OR p_expected<0 OR
    p_effective_ms IS NULL OR p_effective_ms NOT BETWEEN 0 AND 9007199254740991 OR
    p_request_key IS NULL OR p_request_key !~ '^[A-Za-z0-9_-]{16,100}$' OR
    p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 8 AND 300 OR
    p_plans IS NULL OR jsonb_typeof(p_plans)<>'array' OR jsonb_array_length(p_plans)>30
 THEN RAISE EXCEPTION 'INVALID_PLAN_PUBLICATION' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('platform_subscription_plan_sets_v1',0));
 SELECT * INTO prior FROM public.platform_subscription_plan_sets WHERE request_key=p_request_key;
 IF FOUND THEN
  IF prior.actor_id IS DISTINCT FROM p_actor OR prior.version<>p_expected+1 OR
    prior.effective_from_ms<>p_effective_ms OR prior.reason<>btrim(p_reason) OR prior.plans<>p_plans
  THEN RAISE EXCEPTION 'PLAN_REQUEST_CONFLICT' USING ERRCODE='23505'; END IF;
  RETURN prior.version;
 END IF;
 SELECT version,effective_from_ms INTO head_version,head_effective
 FROM public.platform_subscription_plan_sets ORDER BY version DESC LIMIT 1;
 head_version:=coalesce(head_version,0);
 IF p_expected<>head_version THEN RAISE EXCEPTION 'PLAN_VERSION_CONFLICT' USING ERRCODE='40001'; END IF;
 IF p_effective_ms<floor(extract(epoch FROM clock_timestamp())*1000)::bigint OR
  (head_effective IS NOT NULL AND p_effective_ms<=head_effective)
 THEN RAISE EXCEPTION 'PLAN_RETROACTIVE_OR_UNORDERED' USING ERRCODE='22023'; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(p_plans) LOOP
  IF jsonb_typeof(item)<>'object' OR
    (item-ARRAY['planId','name','enabled','prices'])<>'{}'::jsonb OR
    jsonb_typeof(item->'planId') IS DISTINCT FROM 'string' OR
    jsonb_typeof(item->'name') IS DISTINCT FROM 'string' OR
    jsonb_typeof(item->'enabled') IS DISTINCT FROM 'boolean' OR
    jsonb_typeof(item->'prices') IS DISTINCT FROM 'array'
  THEN RAISE EXCEPTION 'INVALID_PLAN_ROW' USING ERRCODE='22023'; END IF;
  slug:=item->>'planId';
  IF slug !~ '^[a-z][a-z0-9_-]{1,47}$' OR
    length(item->>'name') NOT BETWEEN 2 AND 80 OR
    btrim(item->>'name')<>item->>'name' OR slug=ANY(keys) OR
    jsonb_array_length(item->'prices')<1 OR jsonb_array_length(item->'prices')>12
  THEN RAISE EXCEPTION 'INVALID_PLAN_ID_OR_PRICES' USING ERRCODE='22023'; END IF;
  keys:=array_append(keys,slug);months_seen:=ARRAY[]::integer[];
  FOR cycle IN SELECT value FROM jsonb_array_elements(item->'prices') LOOP
   IF jsonb_typeof(cycle)<>'object' OR
     (cycle-ARRAY['months','amountMinor'])<>'{}'::jsonb OR
     jsonb_typeof(cycle->'months') IS DISTINCT FROM 'number' OR
     coalesce(cycle->>'months','') !~ '^([1-9]|[12][0-9]|3[0-6])$' OR
     (cycle->>'months')::integer=ANY(months_seen) OR
     jsonb_typeof(cycle->'amountMinor') IS DISTINCT FROM 'string' OR
     coalesce(cycle->>'amountMinor','') !~ '^(0|[1-9][0-9]{0,14})$'
   THEN RAISE EXCEPTION 'INVALID_PLAN_CYCLE' USING ERRCODE='22023'; END IF;
   months_seen:=array_append(months_seen,(cycle->>'months')::integer);
  END LOOP;
 END LOOP;
 INSERT INTO public.platform_subscription_plan_sets(
 version,effective_from_ms,actor_id,request_key,reason,plans)
 VALUES(head_version+1,p_effective_ms,p_actor,p_request_key,btrim(p_reason),p_plans);
 RETURN head_version+1;
END $fn$;
REVOKE ALL ON FUNCTION public.platform_publish_subscription_plan_set(uuid,text,bigint,bigint,text,text,jsonb)
 FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.platform_publish_subscription_plan_set(uuid,text,bigint,bigint,text,text,jsonb)
 TO ozzyl_auth_control_writer;
