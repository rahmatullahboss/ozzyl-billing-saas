-- COM-02 candidate: immutable full policy-set publication; NOT a numbered migration.
-- A00 coordinates actual migration admission. No contract/receipt/earning/payout changes.
CREATE TABLE public.dealer_commission_policy_sets (
 version bigint PRIMARY KEY CHECK(version > 0),
 effective_from_ms bigint NOT NULL UNIQUE CHECK(effective_from_ms BETWEEN 0 AND 9007199254740991),
 actor_id uuid NOT NULL REFERENCES public.users(id),
 request_key text NOT NULL UNIQUE CHECK(request_key ~ '^[A-Za-z0-9_-]{16,100}$'),
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 8 AND 500),
 rules jsonb NOT NULL CHECK(jsonb_typeof(rules)='array' AND jsonb_array_length(rules)<=500),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
-- Entire snapshot is immutable; no direct grants, even to Dealer platform group.
REVOKE ALL ON public.dealer_commission_policy_sets FROM PUBLIC,ozzyl_app,ozzyl_dealer_platform;
ALTER TABLE public.dealer_commission_policy_sets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dealer_commission_policy_sets FORCE ROW LEVEL SECURITY;
DO $policy$
BEGIN
 EXECUTE format('CREATE POLICY commission_policy_owner_only ON public.dealer_commission_policy_sets TO %I USING (true) WITH CHECK (true)',current_user);
END $policy$;

CREATE FUNCTION public.dealer_publish_commission_policy_set(
 p_actor uuid,p_token_hash text,p_expected_version bigint,p_effective_from_ms bigint,
 p_request_key text,p_reason text,p_rules jsonb)
RETURNS bigint LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE
 v_current bigint; v_last_effective bigint; v_prior public.dealer_commission_policy_sets%ROWTYPE;
 v_rule jsonb; v_terms jsonb; v_mode text; v_key text; v_scope text; v_seen text[]:=ARRAY[]::text[];
BEGIN
 IF NOT public.dealer_lock_admin_authority(p_actor,p_token_hash) THEN
  RAISE EXCEPTION 'COMMISSION_ADMIN_REQUIRED' USING ERRCODE='42501';
 END IF;
 IF p_expected_version IS NULL OR p_expected_version<0 OR p_effective_from_ms IS NULL
   OR p_effective_from_ms NOT BETWEEN 0 AND 9007199254740991
   OR p_request_key IS NULL OR p_request_key !~ '^[A-Za-z0-9_-]{16,100}$'
   OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 8 AND 500
   OR p_rules IS NULL OR jsonb_typeof(p_rules)<>'array' THEN
  RAISE EXCEPTION 'INVALID_COMMISSION_PUBLICATION' USING ERRCODE='22023';
 END IF;
 IF jsonb_array_length(p_rules)>500 THEN RAISE EXCEPTION 'COMMISSION_RULE_LIMIT' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('dealer_commission_policy_sets_v1',0));
 SELECT * INTO v_prior FROM public.dealer_commission_policy_sets WHERE request_key=p_request_key;
 IF FOUND THEN
  IF v_prior.actor_id IS DISTINCT FROM p_actor OR v_prior.version<>p_expected_version+1
   OR v_prior.effective_from_ms<>p_effective_from_ms OR v_prior.reason<>btrim(p_reason)
   OR v_prior.rules<>p_rules THEN RAISE EXCEPTION 'COMMISSION_REQUEST_CONFLICT' USING ERRCODE='23505'; END IF;
  RETURN v_prior.version;
 END IF;
 SELECT version,effective_from_ms INTO v_current,v_last_effective
  FROM public.dealer_commission_policy_sets ORDER BY version DESC LIMIT 1;
 v_current:=coalesce(v_current,0);
 IF v_current<>p_expected_version THEN RAISE EXCEPTION 'COMMISSION_VERSION_CONFLICT' USING ERRCODE='40001'; END IF;
 IF p_effective_from_ms<floor(extract(epoch FROM clock_timestamp())*1000)
   OR (v_last_effective IS NOT NULL AND p_effective_from_ms<=v_last_effective) THEN
  RAISE EXCEPTION 'COMMISSION_RETROACTIVE_OR_UNORDERED' USING ERRCODE='22023';
 END IF;
 FOR v_rule IN SELECT value FROM jsonb_array_elements(p_rules) LOOP
  IF jsonb_typeof(v_rule)<>'object' THEN RAISE EXCEPTION 'INVALID_COMMISSION_RULE' USING ERRCODE='22023'; END IF;
  IF (v_rule - ARRAY['policyId','partnerId','groupId','planId','event','terms','rounding'])<>'{}'::jsonb
   OR jsonb_typeof(v_rule->'policyId') IS DISTINCT FROM 'string'
   OR length(v_rule->>'policyId') NOT BETWEEN 1 AND 160
   OR btrim(v_rule->>'policyId')<>v_rule->>'policyId'
   OR coalesce(v_rule->>'rounding','') NOT IN ('FLOOR','HALF_UP')
   OR (v_rule?'partnerId' AND v_rule?'groupId')
   OR (v_rule?'event' AND coalesce(v_rule->>'event','') NOT IN ('FIRST','RENEWAL')) THEN
   RAISE EXCEPTION 'INVALID_COMMISSION_RULE' USING ERRCODE='22023';
  END IF;
  FOREACH v_key IN ARRAY ARRAY['partnerId','groupId','planId'] LOOP
   IF v_rule?v_key AND (jsonb_typeof(v_rule->v_key) IS DISTINCT FROM 'string'
      OR length(v_rule->>v_key) NOT BETWEEN 1 AND 160 OR btrim(v_rule->>v_key)<>v_rule->>v_key) THEN
    RAISE EXCEPTION 'INVALID_COMMISSION_SCOPE' USING ERRCODE='22023';
   END IF;
  END LOOP;
  IF v_rule?'partnerId' THEN
   IF (v_rule->>'partnerId') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RAISE EXCEPTION 'INVALID_COMMISSION_PARTNER' USING ERRCODE='22023';
   END IF;
   IF NOT EXISTS(SELECT 1 FROM public.dealers WHERE id=(v_rule->>'partnerId')::uuid) THEN
    RAISE EXCEPTION 'UNKNOWN_COMMISSION_PARTNER' USING ERRCODE='23503';
   END IF;
  END IF;
  -- No invented group membership or plan identity: catalog integration remains pending.
  -- Candidate allows opaque plan/group keys only for preview; no financial use.
  v_terms:=v_rule->'terms';v_mode:=v_terms->>'mode';
  IF jsonb_typeof(v_terms) IS DISTINCT FROM 'object' OR coalesce(v_mode,'') NOT IN ('DISABLED','PERCENT','FIXED','COMBINED')
   OR (v_terms - ARRAY['mode','rateBps','fixedMinor'])<>'{}'::jsonb THEN
   RAISE EXCEPTION 'INVALID_COMMISSION_TERMS' USING ERRCODE='22023';
  END IF;
  IF v_mode IN ('PERCENT','COMBINED') THEN
   IF jsonb_typeof(v_terms->'rateBps') IS DISTINCT FROM 'number'
    OR coalesce(v_terms->>'rateBps','') !~ '^(0|[1-9][0-9]{0,4})$'
    OR (v_terms->>'rateBps')::numeric>10000 THEN
    RAISE EXCEPTION 'INVALID_COMMISSION_RATE' USING ERRCODE='22023';
   END IF;
  ELSIF v_terms?'rateBps' THEN RAISE EXCEPTION 'UNEXPECTED_COMMISSION_RATE' USING ERRCODE='22023'; END IF;
  IF v_mode IN ('FIXED','COMBINED') THEN
   IF jsonb_typeof(v_terms->'fixedMinor') IS DISTINCT FROM 'string'
    OR coalesce(v_terms->>'fixedMinor','') !~ '^(0|[1-9][0-9]{0,14})$' THEN
    RAISE EXCEPTION 'INVALID_COMMISSION_FIXED' USING ERRCODE='22023';
   END IF;
  ELSIF v_terms?'fixedMinor' THEN RAISE EXCEPTION 'UNEXPECTED_COMMISSION_FIXED' USING ERRCODE='22023'; END IF;
  v_scope:=jsonb_build_array(v_rule->'partnerId',v_rule->'groupId',v_rule->'planId',v_rule->'event')::text;
  IF ('scope:'||v_scope)=ANY(v_seen) OR ('id:'||(v_rule->>'policyId'))=ANY(v_seen) THEN
   RAISE EXCEPTION 'DUPLICATE_COMMISSION_RULE' USING ERRCODE='22023';
  END IF;
  v_seen:=array_append(array_append(v_seen,'scope:'||v_scope),'id:'||(v_rule->>'policyId'));
 END LOOP;
 -- Reject overlapping equally ranked scopes before publication. Different groups
 -- can share a member, so group disjointness must never be inferred from IDs.
 IF EXISTS(
  SELECT 1 FROM jsonb_array_elements(p_rules) WITH ORDINALITY a(r,i)
  CROSS JOIN jsonb_array_elements(p_rules) WITH ORDINALITY b(r,i)
  WHERE a.i<b.i AND
   (CASE WHEN a.r?'partnerId' THEN 100 ELSE CASE WHEN a.r?'groupId' THEN 2 ELSE 0 END END
    + CASE WHEN a.r?'planId' THEN 2 ELSE 0 END + CASE WHEN a.r?'event' THEN 1 ELSE 0 END)
   =
   (CASE WHEN b.r?'partnerId' THEN 100 ELSE CASE WHEN b.r?'groupId' THEN 2 ELSE 0 END END
    + CASE WHEN b.r?'planId' THEN 2 ELSE 0 END + CASE WHEN b.r?'event' THEN 1 ELSE 0 END)
   AND (NOT(a.r?'partnerId' AND b.r?'partnerId') OR a.r->>'partnerId'=b.r->>'partnerId')
   AND (NOT(a.r?'planId' AND b.r?'planId') OR a.r->>'planId'=b.r->>'planId')
   AND (NOT(a.r?'event' AND b.r?'event') OR a.r->>'event'=b.r->>'event')
 ) THEN RAISE EXCEPTION 'AMBIGUOUS_COMMISSION_POLICY' USING ERRCODE='22023'; END IF;
 INSERT INTO public.dealer_commission_policy_sets(version,effective_from_ms,actor_id,request_key,reason,rules)
 VALUES(v_current+1,p_effective_from_ms,p_actor,p_request_key,btrim(p_reason),p_rules);
 RETURN v_current+1;
END $fn$;
REVOKE ALL ON FUNCTION public.dealer_publish_commission_policy_set(uuid,text,bigint,bigint,text,text,jsonb) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.dealer_publish_commission_policy_set(uuid,text,bigint,bigint,text,text,jsonb) TO ozzyl_dealer_platform;

CREATE FUNCTION public.dealer_read_commission_policy_set(p_actor uuid,p_token_hash text,p_as_of_ms bigint)
RETURNS TABLE(version bigint,effective_from_ms bigint,rules jsonb)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
BEGIN
 IF NOT public.dealer_lock_admin_authority(p_actor,p_token_hash) THEN
  RAISE EXCEPTION 'COMMISSION_ADMIN_REQUIRED' USING ERRCODE='42501';
 END IF;
 IF p_as_of_ms IS NULL OR p_as_of_ms NOT BETWEEN 0 AND 9007199254740991 THEN
  RAISE EXCEPTION 'INVALID_COMMISSION_READ_TIME' USING ERRCODE='22023';
 END IF;
 RETURN QUERY SELECT s.version,s.effective_from_ms,s.rules FROM public.dealer_commission_policy_sets s
 WHERE s.effective_from_ms<=p_as_of_ms ORDER BY s.version DESC LIMIT 1;
END $fn$;
REVOKE ALL ON FUNCTION public.dealer_read_commission_policy_set(uuid,text,bigint) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.dealer_read_commission_policy_set(uuid,text,bigint) TO ozzyl_dealer_platform;
