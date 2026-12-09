-- COM01 prospective versioned package feature policy. No access grant or financial writer.
CREATE OR REPLACE FUNCTION public.platform_publish_subscription_plan_set(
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
    (item-ARRAY['planId','name','enabled','prices','featureKeys'])<>'{}'::jsonb OR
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
  -- Omitted means historical/unconfigured; [] is an explicit empty prospective list.
  IF item ? 'featureKeys' THEN
   IF jsonb_typeof(item->'featureKeys') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'INVALID_PLAN_FEATURE_POLICY' USING ERRCODE='22023'; END IF;
   IF jsonb_array_length(item->'featureKeys')>8 OR
      EXISTS(SELECT 1 FROM jsonb_array_elements(item->'featureKeys') f(value)
       WHERE jsonb_typeof(f.value) IS DISTINCT FROM 'string' OR
       (f.value #>> '{}') NOT IN ('PURCHASE_SUPPLIERS','ADVANCED_INVENTORY','ADVANCED_REPORTS','BATCH_EXPIRY','SERIAL_TRACKING','WARRANTY','MULTI_BRANCH','STOREFRONT')) OR
      (SELECT count(DISTINCT f.value) FROM jsonb_array_elements(item->'featureKeys') f(value))<>jsonb_array_length(item->'featureKeys')
   THEN RAISE EXCEPTION 'INVALID_PLAN_FEATURE_POLICY' USING ERRCODE='22023'; END IF;
  END IF;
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

-- Public catalog remains price-only until product availability is independently approved.
CREATE OR REPLACE FUNCTION public.platform_public_active_subscription_plans()
RETURNS TABLE(version bigint,effective_from_ms bigint,plans jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $catalog$
 SELECT s.version,s.effective_from_ms,
   (SELECT COALESCE(jsonb_agg((p.value-'featureKeys') ORDER BY p.ordinality),'[]'::jsonb)
    FROM jsonb_array_elements(s.plans) WITH ORDINALITY AS p(value,ordinality)
    WHERE p.value->>'enabled'='true')
 FROM public.platform_subscription_plan_sets s
 WHERE s.effective_from_ms<=floor(extract(epoch FROM statement_timestamp())*1000)::bigint
 ORDER BY s.version DESC LIMIT 1
$catalog$;
REVOKE ALL ON FUNCTION public.platform_public_active_subscription_plans() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.platform_public_active_subscription_plans() TO ozzyl_app;
