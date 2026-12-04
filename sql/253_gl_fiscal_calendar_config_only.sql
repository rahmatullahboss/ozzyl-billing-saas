-- V11-10: merchant-owner fiscal calendar CONFIGURATION ONLY.
-- No accounting periods are opened, closed or locked by this migration.
-- No journals, balances, transactions, financial source or tax writes.
-- Date grouping preview is advisory: existing finance reports are untouched.
CREATE TABLE gl_fiscal_policies (
  shop_id UUID PRIMARY KEY REFERENCES shops(id),
  fiscal_year_start_month SMALLINT NOT NULL CHECK(fiscal_year_start_month BETWEEN 1 AND 12),
  timezone_name TEXT NOT NULL DEFAULT 'Asia/Dhaka' CHECK(timezone_name='Asia/Dhaka'),
  period_cadence TEXT NOT NULL DEFAULT 'MONTHLY' CHECK(period_cadence='MONTHLY'),
  revision BIGINT NOT NULL DEFAULT 1 CHECK(revision BETWEEN 1 AND 9007199254740991),
  configured_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE gl_fiscal_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE gl_fiscal_policies FORCE ROW LEVEL SECURITY;
CREATE POLICY gl_fiscal_owner_scope ON gl_fiscal_policies
  FOR ALL TO ozzyl_owner
  USING (g17_chart_owner_authorized(shop_id))
  WITH CHECK (g17_chart_owner_authorized(shop_id));
REVOKE ALL ON gl_fiscal_policies FROM PUBLIC,ozzyl_app;

-- The SQL owner proof from the preceding immutable GL252 migration is reused.
-- A raw actor UUID or transaction-local app.shop_id alone cannot authenticate.
CREATE FUNCTION g17_fiscal_policy_get(p_shop UUID)
RETURNS SETOF gl_fiscal_policies
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public
AS $list$
BEGIN
 IF NOT public.g17_chart_owner_authorized(p_shop) THEN
   RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501';
 END IF;
 RETURN QUERY SELECT f.* FROM public.gl_fiscal_policies f WHERE f.shop_id=p_shop;
END
$list$;
REVOKE ALL ON FUNCTION g17_fiscal_policy_get(UUID) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION g17_fiscal_policy_get(UUID) TO ozzyl_app;

CREATE FUNCTION g17_fiscal_policy_put(
  p_shop UUID,p_month SMALLINT,p_expected_revision BIGINT
)
RETURNS SETOF gl_fiscal_policies
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,public
AS $put$
DECLARE v_actor UUID; v_record public.gl_fiscal_policies%ROWTYPE;
BEGIN
 IF NOT public.g17_chart_owner_authorized(p_shop) THEN
   RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501';
 END IF;
 IF p_month IS NULL OR p_month NOT BETWEEN 1 AND 12
   OR p_expected_revision IS NULL OR p_expected_revision<0
   OR p_expected_revision>=9007199254740991 THEN
   RAISE EXCEPTION 'G17_INVALID_FISCAL_POLICY' USING ERRCODE='23514';
 END IF;
 SELECT s.user_id INTO v_actor
 FROM public.sessions s
 WHERE s.token_hash=encode(sha256(convert_to(
   NULLIF(current_setting('app.g17_bearer_token',true),''),'UTF8')),'hex')
   AND s.expires_at>clock_timestamp()
 ORDER BY s.expires_at DESC LIMIT 1;
 IF v_actor IS NULL THEN
   RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501';
 END IF;
 IF p_expected_revision=0 THEN
   INSERT INTO public.gl_fiscal_policies(shop_id,fiscal_year_start_month,configured_by)
   VALUES(p_shop,p_month,v_actor)
   ON CONFLICT DO NOTHING RETURNING * INTO v_record;
   IF NOT FOUND THEN
     SELECT * INTO v_record FROM public.gl_fiscal_policies WHERE shop_id=p_shop;
     -- Exact uncertain create may be retried; a different policy or actor
     -- cannot overwrite it while expecting a nonexistent row.
     IF NOT FOUND OR v_record.revision<>1
       OR v_record.fiscal_year_start_month IS DISTINCT FROM p_month
       OR v_record.configured_by IS DISTINCT FROM v_actor
     THEN RAISE EXCEPTION 'G17_FISCAL_POLICY_STALE' USING ERRCODE='40001'; END IF;
   END IF;
 ELSE
   UPDATE public.gl_fiscal_policies f
     SET fiscal_year_start_month=p_month,revision=f.revision+1,
         configured_by=v_actor,updated_at=clock_timestamp()
   WHERE f.shop_id=p_shop AND f.revision=p_expected_revision
   RETURNING f.* INTO v_record;
   IF NOT FOUND THEN
     RAISE EXCEPTION 'G17_FISCAL_POLICY_STALE' USING ERRCODE='40001';
   END IF;
 END IF;
 RETURN NEXT v_record;
END
$put$;
REVOKE ALL ON FUNCTION g17_fiscal_policy_put(UUID,SMALLINT,BIGINT)
  FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION g17_fiscal_policy_put(UUID,SMALLINT,BIGINT)
  TO ozzyl_app;
