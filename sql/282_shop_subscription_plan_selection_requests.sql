-- COM-01 Merchant plan selection: immutable, UNPAID price-reference request.
-- This does not create a subscription, payment, entitlement, invoice, commission
-- or auto-renewal; Owner/Finance still verifies any eventual collection separately.
CREATE TABLE public.platform_subscription_plan_requests(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 shop_id uuid NOT NULL REFERENCES public.shops(id),
 requested_by uuid NOT NULL REFERENCES public.users(id),
 request_key text NOT NULL CHECK(request_key ~ '^[A-Za-z0-9_-]{16,100}$'),
 plan_version bigint NOT NULL REFERENCES public.platform_subscription_plan_sets(version),
 plan_id text NOT NULL CHECK(plan_id ~ '^[a-z][a-z0-9_-]{1,47}$'),
 billing_months integer NOT NULL CHECK(billing_months BETWEEN 1 AND 36),
 amount_minor bigint NOT NULL CHECK(amount_minor BETWEEN 0 AND 999999999999999),
 currency char(3) NOT NULL DEFAULT 'BDT' CHECK(currency='BDT'),
 status text NOT NULL DEFAULT 'REQUESTED_UNPAID' CHECK(status='REQUESTED_UNPAID'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(shop_id,request_key)
);
CREATE INDEX plan_requests_shop_latest ON public.platform_subscription_plan_requests(shop_id,created_at DESC,id DESC);
CREATE FUNCTION public.platform_plan_request_immutable() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $immutable$
BEGIN
 RAISE EXCEPTION 'IMMUTABLE_UNPAID_PLAN_REQUEST' USING ERRCODE='23514';
END $immutable$;
REVOKE ALL ON FUNCTION public.platform_plan_request_immutable() FROM PUBLIC;
CREATE TRIGGER plan_request_no_edit BEFORE UPDATE OR DELETE
 ON public.platform_subscription_plan_requests FOR EACH ROW
 EXECUTE FUNCTION public.platform_plan_request_immutable();
REVOKE ALL ON public.platform_subscription_plan_requests FROM PUBLIC,ozzyl_app,ozzyl_auth_control_writer;
ALTER TABLE public.platform_subscription_plan_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_subscription_plan_requests FORCE ROW LEVEL SECURITY;
DO $policy$
BEGIN
 EXECUTE format('CREATE POLICY plan_request_migration_owner ON public.platform_subscription_plan_requests TO %I USING (true) WITH CHECK (true)',current_user);
END $policy$;

-- The shop and the email-verified active OWNER membership and the session are
-- all live-locked. The generic POS role cannot invoke this trusted authority.
CREATE FUNCTION public.platform_plan_request_shop_owner_locked(
 p_actor uuid,p_token_hash text,p_shop uuid
) RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $owner$
DECLARE authorized boolean:=false;
BEGIN
 IF p_actor IS NULL OR p_shop IS NULL OR p_token_hash IS NULL OR
    p_token_hash !~ '^[a-f0-9]{64}$' THEN RETURN false; END IF;
 SELECT true INTO authorized FROM public.sessions se
 JOIN public.users u ON u.id=se.user_id
 JOIN public.memberships m ON m.user_id=u.id
 JOIN public.shops sh ON sh.id=m.shop_id
 WHERE se.token_hash=p_token_hash AND se.user_id=p_actor
  AND se.expires_at>clock_timestamp()
  AND u.email_verified_at IS NOT NULL
  AND m.shop_id=p_shop AND m.role='OWNER'
  AND m.active AND m.invite_revoked_at IS NULL
 FOR SHARE OF se,u,m,sh;
 RETURN coalesce(authorized,false);
END $owner$;
REVOKE ALL ON FUNCTION public.platform_plan_request_shop_owner_locked(uuid,text,uuid) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.platform_plan_request_shop_owner_locked(uuid,text,uuid) TO ozzyl_auth_control_writer;

-- Idempotency is checked FIRST after active authorization, so a delayed
-- exact retry returns its original immutable snapshot after the plan changes.
CREATE FUNCTION public.platform_submit_subscription_plan_request(
 p_actor uuid,p_token_hash text,p_shop uuid,p_request_key text,
 p_expected_version bigint,p_plan_id text,p_months integer
) RETURNS TABLE(request_id uuid,plan_version bigint,plan_id text,
 billing_months integer,amount_minor bigint,created_at timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $request$
DECLARE prior public.platform_subscription_plan_requests%ROWTYPE;
 active_record public.platform_subscription_plan_sets%ROWTYPE;
 chosen_plan jsonb; chosen_price jsonb; new_request uuid;
BEGIN
 IF NOT public.platform_plan_request_shop_owner_locked(p_actor,p_token_hash,p_shop)
 THEN RAISE EXCEPTION 'SUBSCRIPTION_PLAN_SHOP_OWNER_REQUIRED' USING ERRCODE='42501'; END IF;
 IF p_request_key IS NULL OR p_request_key !~ '^[A-Za-z0-9_-]{16,100}$' OR
  p_expected_version IS NULL OR p_expected_version<1 OR
  p_plan_id IS NULL OR p_plan_id !~ '^[a-z][a-z0-9_-]{1,47}$' OR
  p_months IS NULL OR p_months NOT BETWEEN 1 AND 36
 THEN RAISE EXCEPTION 'SUBSCRIPTION_PLAN_REQUEST_INVALID' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('plan-request:'||p_shop::text||':'||p_request_key,0));
 SELECT * INTO prior FROM public.platform_subscription_plan_requests q
 WHERE q.shop_id=p_shop AND q.request_key=p_request_key;
 IF FOUND THEN
   IF prior.requested_by<>p_actor OR prior.plan_version<>p_expected_version OR
    prior.plan_id<>p_plan_id OR prior.billing_months<>p_months
   THEN RAISE EXCEPTION 'SUBSCRIPTION_PLAN_REQUEST_KEY_CONFLICT' USING ERRCODE='23505'; END IF;
   RETURN QUERY SELECT prior.id,prior.plan_version,prior.plan_id,
     prior.billing_months,prior.amount_minor,prior.created_at;
   RETURN;
 END IF;
 SELECT * INTO active_record FROM public.platform_subscription_plan_sets s
 WHERE s.effective_from_ms<=floor(extract(epoch FROM statement_timestamp())*1000)::bigint
 ORDER BY s.version DESC LIMIT 1;
 IF NOT FOUND THEN RAISE EXCEPTION 'SUBSCRIPTION_PLAN_NOT_CONFIGURED' USING ERRCODE='22023'; END IF;
 IF active_record.version<>p_expected_version
 THEN RAISE EXCEPTION 'SUBSCRIPTION_PLAN_VERSION_CHANGED' USING ERRCODE='40001'; END IF;
 SELECT value INTO chosen_plan FROM jsonb_array_elements(active_record.plans) item(value)
 WHERE item.value->>'planId'=p_plan_id AND item.value->>'enabled'='true' LIMIT 1;
 IF NOT FOUND THEN RAISE EXCEPTION 'SUBSCRIPTION_PLAN_DISABLED_OR_UNKNOWN' USING ERRCODE='22023'; END IF;
 SELECT value INTO chosen_price FROM jsonb_array_elements(chosen_plan->'prices') item(value)
 WHERE (item.value->>'months')::integer=p_months LIMIT 1;
 IF NOT FOUND THEN RAISE EXCEPTION 'SUBSCRIPTION_PLAN_PERIOD_UNAVAILABLE' USING ERRCODE='22023'; END IF;
 INSERT INTO public.platform_subscription_plan_requests(
  shop_id,requested_by,request_key,plan_version,plan_id,billing_months,amount_minor
 ) VALUES(p_shop,p_actor,p_request_key,active_record.version,p_plan_id,
  p_months,(chosen_price->>'amountMinor')::bigint)
 RETURNING id INTO new_request;
 RETURN QUERY SELECT q.id,q.plan_version,q.plan_id,q.billing_months,q.amount_minor,q.created_at
 FROM public.platform_subscription_plan_requests q WHERE q.id=new_request;
END $request$;
REVOKE ALL ON FUNCTION public.platform_submit_subscription_plan_request(uuid,text,uuid,text,bigint,text,integer)
 FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.platform_submit_subscription_plan_request(uuid,text,uuid,text,bigint,text,integer)
 TO ozzyl_auth_control_writer;

CREATE FUNCTION public.platform_list_subscription_plan_requests(
 p_actor uuid,p_token_hash text,p_shop uuid
) RETURNS TABLE(request_id uuid,plan_version bigint,plan_id text,
 billing_months integer,amount_minor bigint,created_at timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $list$
BEGIN
 IF NOT public.platform_plan_request_shop_owner_locked(p_actor,p_token_hash,p_shop)
 THEN RAISE EXCEPTION 'SUBSCRIPTION_PLAN_SHOP_OWNER_REQUIRED' USING ERRCODE='42501'; END IF;
 RETURN QUERY SELECT q.id,q.plan_version,q.plan_id,q.billing_months,q.amount_minor,q.created_at
 FROM public.platform_subscription_plan_requests q
 WHERE q.shop_id=p_shop ORDER BY q.created_at DESC,q.id DESC LIMIT 20;
END $list$;
REVOKE ALL ON FUNCTION public.platform_list_subscription_plan_requests(uuid,text,uuid) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.platform_list_subscription_plan_requests(uuid,text,uuid)
 TO ozzyl_auth_control_writer;
