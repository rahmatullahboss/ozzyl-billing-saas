-- COM-01 read-only Platform Admin request queue. No financial approval,
-- reconciliation, entitlement, payment, commission or refund capability.
CREATE FUNCTION public.platform_admin_subscription_plan_requests(
 p_actor uuid,p_token_hash text,p_before_at timestamptz,p_before_id uuid,
 p_limit integer
) RETURNS TABLE(
 request_id uuid,shop_id uuid,shop_name text,plan_version bigint,plan_id text,
 billing_months integer,amount_minor bigint,created_at timestamptz
) LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $review$
BEGIN
 IF NOT public.platform_subscription_plan_admin_locked(p_actor,p_token_hash)
 THEN RAISE EXCEPTION 'SUBSCRIPTION_PLAN_ADMIN_REQUIRED' USING ERRCODE='42501'; END IF;
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50 OR
  ((p_before_at IS NULL)<>(p_before_id IS NULL))
 THEN RAISE EXCEPTION 'SUBSCRIPTION_PLAN_ADMIN_PAGE_INVALID' USING ERRCODE='22023'; END IF;
 RETURN QUERY
 SELECT q.id,q.shop_id,sh.name,q.plan_version,q.plan_id,
   q.billing_months,q.amount_minor,q.created_at
 FROM public.platform_subscription_plan_requests q
 JOIN public.shops sh ON sh.id=q.shop_id
 WHERE p_before_at IS NULL OR (q.created_at,q.id)<(p_before_at,p_before_id)
 ORDER BY q.created_at DESC,q.id DESC
 LIMIT p_limit+1;
END $review$;
REVOKE ALL ON FUNCTION public.platform_admin_subscription_plan_requests(uuid,text,timestamptz,uuid,integer)
 FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.platform_admin_subscription_plan_requests(uuid,text,timestamptz,uuid,integer)
 TO ozzyl_auth_control_writer;
