-- COM01 signed manual-source association (not PSP verification, paid status or renewal).
-- No generic POS/Dealer/Auth Control direct table DML. Separate source ownership
-- is preserved, unique source identities prevent duplicate allocations.
CREATE TABLE public.platform_subscription_manual_receipt_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL UNIQUE REFERENCES public.platform_subscription_plan_requests(id),
  receipt_id uuid NOT NULL UNIQUE REFERENCES public.saas_manual_collection_receipts(id),
  price_certificate_id uuid NOT NULL UNIQUE REFERENCES public.saas_entitlement_charge_certificates(id),
  shop_id uuid NOT NULL REFERENCES public.shops(id),
  plan_version bigint NOT NULL,
  plan_id text NOT NULL,
  billing_months integer NOT NULL CHECK(billing_months BETWEEN 1 AND 36),
  matched_amount_minor bigint NOT NULL CHECK(matched_amount_minor>0),
  linked_by uuid NOT NULL REFERENCES public.users(id),
  request_key text NOT NULL CHECK(request_key ~ '^[A-Za-z0-9_-]{16,100}$'),
  reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 12 AND 500),
  source_mode text NOT NULL DEFAULT 'OWNER_REVIEWED_PROVIDER_STATEMENT'
    CHECK(source_mode='OWNER_REVIEWED_PROVIDER_STATEMENT'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(linked_by,request_key)
);
CREATE INDEX platform_manual_receipt_links_shop_by_time ON
  public.platform_subscription_manual_receipt_links(shop_id,created_at DESC,id DESC);
CREATE FUNCTION public.platform_manual_receipt_link_immutable()
RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $fn$
BEGIN RAISE EXCEPTION 'IMMUTABLE_SUBSCRIPTION_MANUAL_RECEIPT_LINK'
 USING ERRCODE='23514'; END $fn$;
REVOKE ALL ON FUNCTION public.platform_manual_receipt_link_immutable() FROM PUBLIC;
CREATE TRIGGER platform_manual_receipt_link_no_mutation
BEFORE UPDATE OR DELETE ON public.platform_subscription_manual_receipt_links
FOR EACH ROW EXECUTE FUNCTION public.platform_manual_receipt_link_immutable();
REVOKE ALL ON public.platform_subscription_manual_receipt_links FROM
 PUBLIC,ozzyl_app,ozzyl_dealer_platform,ozzyl_auth_control_writer;
ALTER TABLE public.platform_subscription_manual_receipt_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_subscription_manual_receipt_links FORCE ROW LEVEL SECURITY;
DO $policy$
BEGIN
 EXECUTE format('CREATE POLICY owner_manual_receipt_link ON public.platform_subscription_manual_receipt_links TO %I USING (true) WITH CHECK (true)',current_user);
END $policy$;

CREATE FUNCTION public.platform_bind_manual_receipt_to_plan(
 p_actor uuid,p_hash text,p_request uuid,p_receipt uuid,p_price uuid,
 p_request_key text,p_reason text
) RETURNS TABLE(link_id uuid,request_id uuid,receipt_id uuid,price_certificate_id uuid,
 shop_id uuid,plan_version bigint,plan_id text,matched_amount_minor bigint,
 created_at timestamptz,has_refund boolean,has_activation boolean)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $bind$
DECLARE already public.platform_subscription_manual_receipt_links%ROWTYPE;
 quote public.platform_subscription_plan_requests%ROWTYPE;
 src record;new_id uuid;
BEGIN
 IF NOT public.platform_subscription_plan_admin_locked(p_actor,p_hash)
 THEN RAISE EXCEPTION 'PLAN_BINDING_ADMIN_REQUIRED' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.manual_saas_finance_approvers f
  WHERE f.user_id=p_actor AND f.enabled FOR SHARE)
 THEN RAISE EXCEPTION 'PLAN_BINDING_FINANCE_REQUIRED' USING ERRCODE='42501'; END IF;
 IF p_request IS NULL OR p_receipt IS NULL OR p_price IS NULL OR
    p_request_key IS NULL OR p_request_key !~ '^[A-Za-z0-9_-]{16,100}$' OR
    p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 12 AND 500
 THEN RAISE EXCEPTION 'PLAN_BINDING_INVALID' USING ERRCODE='22023'; END IF;
 -- Serialization is per immutable quote; locks original receipt in the same
 -- order used by the refund/activation guard to avoid refund races.
 PERFORM pg_advisory_xact_lock(hashtextextended('plan-binding:'||p_request::text,0));
 SELECT * INTO already FROM public.platform_subscription_manual_receipt_links x
  WHERE x.request_id=p_request;
 IF FOUND THEN
  IF already.receipt_id<>p_receipt OR already.price_certificate_id<>p_price OR
     already.linked_by<>p_actor OR already.request_key<>p_request_key OR
     already.reason<>btrim(p_reason)
  THEN RAISE EXCEPTION 'PLAN_BINDING_CONFLICT' USING ERRCODE='23505'; END IF;
  RETURN QUERY SELECT already.id,already.request_id,already.receipt_id,
    already.price_certificate_id,already.shop_id,already.plan_version,already.plan_id,
    already.matched_amount_minor,already.created_at,
    EXISTS(SELECT 1 FROM public.saas_manual_receipt_refunds f WHERE f.receipt_id=already.receipt_id),
    EXISTS(SELECT 1 FROM public.saas_subscription_entitlement_activations a
      WHERE a.receipt_id=already.receipt_id AND a.price_certificate_id=already.price_certificate_id);
  RETURN;
 END IF;
 -- Prevent a second requestKey being reused with another request.
 IF EXISTS(SELECT 1 FROM public.platform_subscription_manual_receipt_links x
  WHERE x.linked_by=p_actor AND x.request_key=p_request_key)
 THEN RAISE EXCEPTION 'PLAN_BINDING_REQUEST_KEY_REUSED' USING ERRCODE='23505'; END IF;
 SELECT * INTO quote FROM public.platform_subscription_plan_requests q
 WHERE q.id=p_request FOR SHARE;
 IF NOT FOUND OR quote.amount_minor<=0 OR quote.currency<>'BDT'
 THEN RAISE EXCEPTION 'PLAN_BINDING_UNPAID_QUOTE_REQUIRED' USING ERRCODE='23514'; END IF;
 -- Independent source matching: shop/amount/calendar-month term/owner charge,
 -- signed separate Finance actor, no refund, and original source after quote.
 SELECT r.id AS receipt_id,r.shop_id,r.received_minor,r.subscription_from,
   r.subscription_to,r.verified_settled_at,r.posted_by,r.source_mode,
   c.certified_by,p.id AS price_id,p.price_minor,p.shop_id AS price_shop_id,
   p.receipt_id AS price_receipt_id,p.subscription_from AS price_from,
   p.subscription_to AS price_to,p.approved_by
 INTO src FROM public.saas_manual_collection_receipts r
 JOIN public.saas_provider_settlement_certificates c ON c.id=r.certificate_id
 JOIN public.saas_entitlement_charge_certificates p ON p.id=p_price
 WHERE r.id=p_receipt FOR UPDATE OF r;
 IF NOT FOUND OR src.shop_id<>quote.shop_id OR
    src.received_minor<>quote.amount_minor OR
    src.price_minor<>quote.amount_minor OR
    src.price_shop_id<>quote.shop_id OR src.price_receipt_id<>p_receipt OR
    src.price_from<>src.subscription_from OR src.price_to<>src.subscription_to OR
    src.subscription_to<>(src.subscription_from+make_interval(months=>quote.billing_months))::date OR
    src.verified_settled_at<quote.created_at-interval '5 minutes' OR
    src.source_mode<>'OWNER_REVIEWED_PROVIDER_STATEMENT' OR
    p_actor IN(quote.requested_by,src.posted_by,src.certified_by,src.approved_by) OR
    EXISTS(SELECT 1 FROM public.saas_manual_receipt_refunds f WHERE f.receipt_id=p_receipt)
 THEN RAISE EXCEPTION 'PLAN_BINDING_ORIGINAL_SOURCE_MISMATCH' USING ERRCODE='23514'; END IF;
 INSERT INTO public.platform_subscription_manual_receipt_links(
  request_id,receipt_id,price_certificate_id,shop_id,
  plan_version,plan_id,billing_months,matched_amount_minor,
  linked_by,request_key,reason
 ) VALUES(quote.id,p_receipt,p_price,quote.shop_id,quote.plan_version,
  quote.plan_id,quote.billing_months,quote.amount_minor,p_actor,p_request_key,btrim(p_reason))
 RETURNING id INTO new_id;
 RETURN QUERY SELECT x.id,x.request_id,x.receipt_id,x.price_certificate_id,
  x.shop_id,x.plan_version,x.plan_id,x.matched_amount_minor,x.created_at,
  EXISTS(SELECT 1 FROM public.saas_manual_receipt_refunds f WHERE f.receipt_id=x.receipt_id),
  EXISTS(SELECT 1 FROM public.saas_subscription_entitlement_activations a
    WHERE a.receipt_id=x.receipt_id AND a.price_certificate_id=x.price_certificate_id)
 FROM public.platform_subscription_manual_receipt_links x WHERE x.id=new_id;
END $bind$;
REVOKE ALL ON FUNCTION public.platform_bind_manual_receipt_to_plan(
 uuid,text,uuid,uuid,uuid,text,text
) FROM PUBLIC,ozzyl_app,ozzyl_dealer_platform,ozzyl_auth_session_writer;
GRANT EXECUTE ON FUNCTION public.platform_bind_manual_receipt_to_plan(
 uuid,text,uuid,uuid,uuid,text,text
) TO ozzyl_auth_control_writer;

-- Bound source state can be inspected without treating manual evidence as PSP paid.
CREATE FUNCTION public.platform_list_manual_plan_receipt_links(
 p_actor uuid,p_hash text,p_before uuid,p_limit integer
) RETURNS TABLE(link_id uuid,request_id uuid,receipt_id uuid,price_certificate_id uuid,
 shop_id uuid,plan_version bigint,plan_id text,matched_amount_minor bigint,
 created_at timestamptz,has_refund boolean,has_activation boolean)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $list$
BEGIN
 IF NOT public.platform_subscription_plan_admin_locked(p_actor,p_hash)
 THEN RAISE EXCEPTION 'PLAN_BINDING_ADMIN_REQUIRED' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.manual_saas_finance_approvers f
  WHERE f.user_id=p_actor AND f.enabled FOR SHARE)
 THEN RAISE EXCEPTION 'PLAN_BINDING_FINANCE_REQUIRED' USING ERRCODE='42501'; END IF;
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 20
 THEN RAISE EXCEPTION 'PLAN_BINDING_PAGE_INVALID' USING ERRCODE='22023'; END IF;
 RETURN QUERY SELECT x.id,x.request_id,x.receipt_id,x.price_certificate_id,
  x.shop_id,x.plan_version,x.plan_id,x.matched_amount_minor,x.created_at,
  EXISTS(SELECT 1 FROM public.saas_manual_receipt_refunds f
   WHERE f.receipt_id=x.receipt_id),
  EXISTS(SELECT 1 FROM public.saas_subscription_entitlement_activations a
   WHERE a.receipt_id=x.receipt_id AND a.price_certificate_id=x.price_certificate_id)
 FROM public.platform_subscription_manual_receipt_links x
 WHERE p_before IS NULL OR x.id>p_before ORDER BY x.id LIMIT p_limit+1;
END $list$;
REVOKE ALL ON FUNCTION public.platform_list_manual_plan_receipt_links(
 uuid,text,uuid,integer
) FROM PUBLIC,ozzyl_app,ozzyl_dealer_platform,ozzyl_auth_session_writer;
GRANT EXECUTE ON FUNCTION public.platform_list_manual_plan_receipt_links(
 uuid,text,uuid,integer
) TO ozzyl_auth_control_writer;
