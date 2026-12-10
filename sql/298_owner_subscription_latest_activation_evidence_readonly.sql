-- COM01: Always classify the canonical newest CP70 activation first.
-- Previous SQL297 inner-joined to a package link BEFORE ordering activations,
-- which could mislabel an older linked package as current after a newer
-- unlinked activation. This correction is read-only and never grants access.
CREATE OR REPLACE FUNCTION public.platform_owner_subscription_package_evidence(
 p_actor uuid,p_hash text,p_shop uuid
) RETURNS TABLE(
 evidence_state text,activation_id uuid,plan_version bigint,plan_id text,
 feature_keys jsonb,owner_reviewed_source boolean,provider_authenticated boolean,
 feature_access_applied boolean
) LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $evidence$
DECLARE latest record;source_row record;policy_row jsonb;current_shop record;
BEGIN
 IF NOT public.platform_plan_request_shop_owner_locked(p_actor,p_hash,p_shop)
 THEN RAISE EXCEPTION 'PACKAGE_EVIDENCE_OWNER_REQUIRED' USING ERRCODE='42501'; END IF;
 SELECT s.active_until,s.subscription_disabled_at,s.subscription_mode INTO current_shop
 FROM public.shops s WHERE s.id=p_shop;
 IF NOT FOUND THEN RAISE EXCEPTION 'PACKAGE_EVIDENCE_SHOP_ABSENT' USING ERRCODE='42501'; END IF;
 -- First select the latest activation irrespective of whether it is linked.
 -- Do not let an older linked activation shadow the newest subscription.
 SELECT a.id,a.receipt_id,a.price_certificate_id,a.new_until
 INTO latest FROM public.saas_subscription_entitlement_activations a
 WHERE a.shop_id=p_shop ORDER BY a.created_at DESC,a.id DESC LIMIT 1;
 IF NOT FOUND THEN
  IF EXISTS(SELECT 1 FROM public.platform_subscription_manual_receipt_links l WHERE l.shop_id=p_shop) THEN
   RETURN QUERY SELECT 'BOUND_NOT_ACTIVATED'::text,NULL::uuid,NULL::bigint,NULL::text,
    NULL::jsonb,false,false,false;
  ELSIF EXISTS(SELECT 1 FROM public.platform_subscription_plan_requests q WHERE q.shop_id=p_shop) THEN
   RETURN QUERY SELECT 'UNPAID_REQUEST_ONLY'::text,NULL::uuid,NULL::bigint,NULL::text,
    NULL::jsonb,false,false,false;
  ELSE
   RETURN QUERY SELECT 'LEGACY_UNCHANGED'::text,NULL::uuid,NULL::bigint,NULL::text,
    NULL::jsonb,false,false,false;
  END IF;
  RETURN;
 END IF;
 -- A missing/mismatched source link on the latest activation is NOT
 -- evidence for a previously linked, older package. Hide all plan claims.
 SELECT l.plan_version,l.plan_id,l.receipt_id,l.price_certificate_id,ps.plans
 INTO source_row FROM public.platform_subscription_manual_receipt_links l
 JOIN public.platform_subscription_plan_sets ps ON ps.version=l.plan_version
 WHERE l.shop_id=p_shop AND l.receipt_id=latest.receipt_id
  AND l.price_certificate_id=latest.price_certificate_id LIMIT 1;
 IF NOT FOUND THEN
  RETURN QUERY SELECT 'UNLINKED_LATEST_ACTIVATION'::text,latest.id,NULL::bigint,NULL::text,
   NULL::jsonb,false,false,false;
  RETURN;
 END IF;
 IF EXISTS(SELECT 1 FROM public.saas_manual_receipt_refunds r
    WHERE r.receipt_id=source_row.receipt_id) THEN
  RETURN QUERY SELECT 'REFUND_REVIEW_REQUIRED'::text,latest.id,
    source_row.plan_version,source_row.plan_id,NULL::jsonb,true,false,false;
  RETURN;
 END IF;
 -- Any later manual/ongoing expiry modification makes this a historical
 -- source, not the current package. Existing access stays unchanged.
 IF current_shop.subscription_disabled_at IS NOT NULL OR
    current_shop.subscription_mode<>'FIXED' OR
    current_shop.active_until IS DISTINCT FROM latest.new_until OR
    current_shop.active_until<=clock_timestamp() OR latest.new_until<=clock_timestamp() THEN
  RETURN QUERY SELECT 'HISTORICAL_SOURCE_ONLY'::text,latest.id,
    source_row.plan_version,source_row.plan_id,NULL::jsonb,true,false,false;
  RETURN;
 END IF;
 SELECT p.value INTO policy_row FROM jsonb_array_elements(source_row.plans) p(value)
 WHERE p.value->>'planId'=source_row.plan_id LIMIT 1;
 IF policy_row IS NULL OR NOT (policy_row ? 'featureKeys') THEN
  RETURN QUERY SELECT 'POLICY_UNCONFIGURED'::text,latest.id,
    source_row.plan_version,source_row.plan_id,NULL::jsonb,true,false,false;
  RETURN;
 END IF;
 -- Original Owner-reviewed manual source is never independent PSP proof.
 RETURN QUERY SELECT 'LINKED_ACTIVATION_REVIEW_ONLY'::text,latest.id,
   source_row.plan_version,source_row.plan_id,policy_row->'featureKeys',true,false,false;
END $evidence$;
REVOKE ALL ON FUNCTION public.platform_owner_subscription_package_evidence(uuid,text,uuid)
 FROM PUBLIC,ozzyl_app,ozzyl_dealer_platform,ozzyl_auth_session_writer;
GRANT EXECUTE ON FUNCTION public.platform_owner_subscription_package_evidence(uuid,text,uuid)
 TO ozzyl_auth_control_writer;
