-- COM01 public read-only subscription price catalogue. No payment or access writer.
-- Only current effective Owner-published plan rows are shown; future drafts,
-- disabled plans, actor IDs, audit reasons and any merchant data are omitted.
CREATE FUNCTION public.platform_public_active_subscription_plans()
RETURNS TABLE(version bigint,effective_from_ms bigint,plans jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $catalog$
 SELECT s.version,s.effective_from_ms,
   (SELECT COALESCE(jsonb_agg(p.value ORDER BY p.ordinality),'[]'::jsonb)
    FROM jsonb_array_elements(s.plans) WITH ORDINALITY AS p(value,ordinality)
    WHERE p.value->>'enabled'='true')
 FROM public.platform_subscription_plan_sets s
 WHERE s.effective_from_ms<=floor(extract(epoch FROM statement_timestamp())*1000)::bigint
 ORDER BY s.version DESC LIMIT 1
$catalog$;
REVOKE ALL ON FUNCTION public.platform_public_active_subscription_plans() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.platform_public_active_subscription_plans() TO ozzyl_app;
