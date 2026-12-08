-- COM01 Finance-only source reconciliation. A candidate is never a bound
-- renewal or independently provider-verified payment.
CREATE FUNCTION public.platform_admin_subscription_renewal_evidence(
  p_actor uuid,p_hash text,p_before_at timestamptz,p_before_id uuid,p_limit integer
) RETURNS TABLE(
 request_id uuid,shop_id uuid,shop_name text,plan_version bigint,
 plan_id text,billing_months integer,amount_minor bigint,created_at timestamptz,
 matching_internal_receipt_count bigint,
 matching_unrefunded_receipt_count bigint,
 matching_owner_charge_count bigint,
 matching_activation_count bigint
) LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $reconcile$
BEGIN
 IF NOT public.platform_subscription_plan_admin_locked(p_actor,p_hash)
 THEN RAISE EXCEPTION 'RENEWAL_ADMIN_REQUIRED' USING ERRCODE='42501'; END IF;
 -- Finance is independent of Platform Admin; the same authenticated actor
 -- must hold Finance authorization before learning even aggregate receipt hints.
 IF NOT EXISTS(
   SELECT 1 FROM public.manual_saas_finance_approvers a
   WHERE a.user_id=p_actor AND a.enabled FOR SHARE
 ) THEN RAISE EXCEPTION 'RENEWAL_FINANCE_REQUIRED' USING ERRCODE='42501'; END IF;
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 20 OR
    ((p_before_at IS NULL) <> (p_before_id IS NULL))
 THEN RAISE EXCEPTION 'RENEWAL_PAGE_INVALID' USING ERRCODE='22023'; END IF;
 RETURN QUERY
 WITH batch AS MATERIALIZED (
  SELECT q.id,q.shop_id,s.name::text AS shop_name,q.plan_version,
    q.plan_id,q.billing_months,q.amount_minor,q.created_at
  FROM public.platform_subscription_plan_requests q
  JOIN public.shops s ON s.id=q.shop_id
  WHERE p_before_at IS NULL OR (q.created_at,q.id)<(p_before_at,p_before_id)
  ORDER BY q.created_at DESC,q.id DESC
  LIMIT p_limit+1
 )
 SELECT b.id,b.shop_id,b.shop_name,b.plan_version,b.plan_id,
  b.billing_months,b.amount_minor,b.created_at,
  coalesce(stats.receipts,0),coalesce(stats.unrefunded,0),
  coalesce(stats.certificates,0),coalesce(stats.activations,0)
 FROM batch b
 LEFT JOIN LATERAL (
  SELECT count(*)::bigint AS receipts,
   count(*) FILTER (WHERE NOT EXISTS(
     SELECT 1 FROM public.saas_manual_receipt_refunds f
     WHERE f.receipt_id=r.id))::bigint AS unrefunded,
   count(*) FILTER (WHERE p.id IS NOT NULL)::bigint AS certificates,
   count(*) FILTER (WHERE a.id IS NOT NULL)::bigint AS activations
  FROM public.saas_manual_collection_receipts r
  LEFT JOIN public.saas_entitlement_charge_certificates p
   ON p.receipt_id=r.id AND p.shop_id=b.shop_id AND
      p.price_minor=b.amount_minor
  LEFT JOIN public.saas_subscription_entitlement_activations a
   ON a.receipt_id=r.id AND a.price_certificate_id=p.id
  WHERE r.shop_id=b.shop_id AND r.received_minor=b.amount_minor
    AND r.subscription_to=(r.subscription_from+
      make_interval(months=>b.billing_months))::date
 ) stats ON true
 ORDER BY b.created_at DESC,b.id DESC;
END $reconcile$;
REVOKE ALL ON FUNCTION public.platform_admin_subscription_renewal_evidence(
 uuid,text,timestamptz,uuid,integer
) FROM PUBLIC,ozzyl_app,ozzyl_dealer_platform,ozzyl_auth_session_writer;
GRANT EXECUTE ON FUNCTION public.platform_admin_subscription_renewal_evidence(
 uuid,text,timestamptz,uuid,integer
) TO ozzyl_auth_control_writer;
