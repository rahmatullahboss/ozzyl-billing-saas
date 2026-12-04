-- V11-09: standalone SHOP-scoped Chart of Accounts configuration only.
-- No opening balances, debit/credit, journal posting, financial statements,
-- settlement, fiscal close, auto-posting, or money/stock writer.
-- The generic ozzyl_app role has NO direct table access. All access is
-- via owner-cookie-proven SECURITY DEFINER functions and transaction-local
-- app.shop_id + app.g17_bearer_token GUCs set by authenticated HTTP routes.
CREATE TABLE gl_chart_accounts (
  shop_id UUID NOT NULL REFERENCES shops(id),
  id UUID NOT NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  revision BIGINT NOT NULL DEFAULT 1,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (shop_id,id),
  UNIQUE (shop_id,code),
  CONSTRAINT gl_chart_code_valid CHECK (code ~ '^[A-Z][A-Z0-9.\-]{1,23}$'),
  CONSTRAINT gl_chart_name_valid CHECK (name=btrim(name) AND length(name) BETWEEN 2 AND 120),
  CONSTRAINT gl_chart_kind_valid CHECK (kind IN ('ASSET','LIABILITY','EQUITY','REVENUE','EXPENSE')),
  CONSTRAINT gl_chart_revision_valid CHECK (revision BETWEEN 1 AND 9007199254740991)
);
CREATE INDEX gl_chart_category_idx ON gl_chart_accounts(shop_id,kind,code);
ALTER TABLE gl_chart_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE gl_chart_accounts FORCE ROW LEVEL SECURITY;

CREATE FUNCTION g17_chart_owner_authorized(p_shop UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public
AS $auth$
 SELECT EXISTS(
   SELECT 1 FROM public.sessions s
     JOIN public.users u ON u.id=s.user_id
     JOIN public.memberships m ON m.user_id=u.id AND m.shop_id=p_shop
     JOIN public.shops sh ON sh.id=m.shop_id
   WHERE p_shop=NULLIF(current_setting('app.shop_id',true),'')::uuid
     AND s.token_hash=encode(sha256(convert_to(
       NULLIF(current_setting('app.g17_bearer_token',true),''),'UTF8')),'hex')
     AND s.expires_at>clock_timestamp() AND u.email_verified_at IS NOT NULL
     AND m.active=true AND m.invite_revoked_at IS NULL AND m.role='OWNER'
     AND sh.subscription_disabled_at IS NULL
     AND (sh.subscription_mode='ONGOING' OR sh.active_until>clock_timestamp())
 )
$auth$;
REVOKE ALL ON FUNCTION g17_chart_owner_authorized(UUID) FROM PUBLIC,ozzyl_app;

-- RLS stays forced even when the definer is the schema-owning login. No
-- generic app policy exists; a caller-written app.shop_id cannot grant access.
CREATE POLICY gl_chart_owner_definer_scope ON gl_chart_accounts
 FOR ALL TO ozzyl_owner
 USING (g17_chart_owner_authorized(shop_id))
 WITH CHECK (g17_chart_owner_authorized(shop_id));
REVOKE ALL ON gl_chart_accounts FROM PUBLIC,ozzyl_app;

CREATE FUNCTION g17_chart_accounts_list(p_shop UUID)
RETURNS SETOF gl_chart_accounts
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public
AS $list$
BEGIN
 IF NOT public.g17_chart_owner_authorized(p_shop) THEN
   RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501';
 END IF;
 RETURN QUERY
   SELECT c.* FROM public.gl_chart_accounts c
   WHERE c.shop_id=p_shop ORDER BY c.code,c.id LIMIT 200;
END
$list$;
REVOKE ALL ON FUNCTION g17_chart_accounts_list(UUID) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION g17_chart_accounts_list(UUID) TO ozzyl_app;

CREATE FUNCTION g17_chart_account_put(
  p_shop UUID,p_id UUID,p_code TEXT,p_name TEXT,p_kind TEXT,
  p_active BOOLEAN,p_expected_revision BIGINT
)
RETURNS SETOF gl_chart_accounts
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,public
AS $put$
DECLARE v_actor UUID; v_record public.gl_chart_accounts%ROWTYPE; v_count INTEGER;
BEGIN
 IF NOT public.g17_chart_owner_authorized(p_shop) THEN
   RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501';
 END IF;
 -- Bind the audit actor to the original bearer, not a caller-provided UUID.
 SELECT s.user_id INTO v_actor FROM public.sessions s
 WHERE s.token_hash=encode(sha256(convert_to(
   NULLIF(current_setting('app.g17_bearer_token',true),''),'UTF8')),'hex')
   AND s.expires_at>clock_timestamp()
 ORDER BY s.expires_at DESC LIMIT 1;
 IF v_actor IS NULL OR p_id IS NULL OR p_code IS NULL OR p_name IS NULL OR p_kind IS NULL
   OR p_active IS NULL OR p_expected_revision IS NULL OR p_expected_revision<0 THEN
   RAISE EXCEPTION 'G17_INVALID_CHART_INPUT' USING ERRCODE='23514';
 END IF;
 IF p_expected_revision=0 THEN
   -- The list is intentionally bounded; serialize creation per shop so two
   -- concurrent new accounts cannot exceed that bound.
   PERFORM pg_advisory_xact_lock(hashtext('g17_chart'),hashtext(p_shop::text));
   SELECT count(*)::integer INTO v_count FROM public.gl_chart_accounts WHERE shop_id=p_shop;
   IF v_count>=200 AND NOT EXISTS(
     SELECT 1 FROM public.gl_chart_accounts WHERE shop_id=p_shop AND id=p_id
   ) THEN
     RAISE EXCEPTION 'G17_CHART_ACCOUNT_LIMIT' USING ERRCODE='23514';
   END IF;
   INSERT INTO public.gl_chart_accounts(shop_id,id,code,name,kind,active,created_by)
   VALUES(p_shop,p_id,p_code,p_name,p_kind,p_active,v_actor)
   ON CONFLICT DO NOTHING RETURNING * INTO v_record;
   IF NOT FOUND THEN
     SELECT * INTO v_record FROM public.gl_chart_accounts
       WHERE shop_id=p_shop AND id=p_id;
     -- An uncertain create may be safely retried with the same ID and exact
     -- payload. Never auto-revise or silently reuse another account's code.
     IF NOT FOUND OR v_record.revision<>1 OR
       v_record.code IS DISTINCT FROM p_code OR v_record.name IS DISTINCT FROM p_name
       OR v_record.kind IS DISTINCT FROM p_kind OR
       v_record.active IS DISTINCT FROM p_active OR v_record.created_by IS DISTINCT FROM v_actor
     THEN
       RAISE EXCEPTION 'G17_CHART_ID_OR_CODE_CONFLICT' USING ERRCODE='23505';
     END IF;
   END IF;
 ELSE
   UPDATE public.gl_chart_accounts c
      SET name=p_name,active=p_active,
          revision=c.revision+1,updated_at=clock_timestamp()
    WHERE c.shop_id=p_shop AND c.id=p_id
      AND c.code=p_code AND c.kind=p_kind AND c.revision=p_expected_revision
      AND c.revision<9007199254740991
   RETURNING c.* INTO v_record;
   IF NOT FOUND THEN
     RAISE EXCEPTION 'G17_CHART_STALE_OR_IMMUTABLE' USING ERRCODE='40001';
   END IF;
 END IF;
 RETURN NEXT v_record;
END
$put$;
REVOKE ALL ON FUNCTION g17_chart_account_put(UUID,UUID,TEXT,TEXT,TEXT,BOOLEAN,BIGINT)
 FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION g17_chart_account_put(UUID,UUID,TEXT,TEXT,TEXT,BOOLEAN,BIGINT)
 TO ozzyl_app;

-- No INSERT/UPDATE/DELETE on chart, no balance/GL journal DML and no policy
-- that would allow an app SQL client to impersonate an OWNER via GUC shop ID.
