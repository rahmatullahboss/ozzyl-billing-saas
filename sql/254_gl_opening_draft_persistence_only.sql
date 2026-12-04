-- GL-04: Owner-only opening draft persistence, never posting authority.
-- Retains proposed evidence references, not source verification or a ledger.
CREATE TABLE gl_opening_drafts (
  shop_id UUID PRIMARY KEY REFERENCES shops(id),
  opening_date DATE NOT NULL,
  fiscal_policy_revision BIGINT NOT NULL CHECK(fiscal_policy_revision BETWEEN 1 AND 9007199254740991),
  lines JSONB NOT NULL CHECK(jsonb_typeof(lines)='array' AND jsonb_array_length(lines) BETWEEN 1 AND 1000),
  revision BIGINT NOT NULL DEFAULT 1 CHECK(revision BETWEEN 1 AND 9007199254740991),
  updated_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE gl_opening_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE gl_opening_drafts FORCE ROW LEVEL SECURITY;
CREATE POLICY gl_opening_draft_owner_scope ON gl_opening_drafts
  FOR ALL TO ozzyl_owner USING(g17_chart_owner_authorized(shop_id))
  WITH CHECK(g17_chart_owner_authorized(shop_id));
REVOKE ALL ON gl_opening_drafts FROM PUBLIC,ozzyl_app;

CREATE FUNCTION g17_opening_draft_get(p_shop UUID)
RETURNS SETOF gl_opening_drafts
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public
AS $get$
BEGIN
  IF NOT public.g17_chart_owner_authorized(p_shop) THEN
    RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501';
  END IF;
  RETURN QUERY SELECT d.* FROM public.gl_opening_drafts d WHERE d.shop_id=p_shop;
END
$get$;
REVOKE ALL ON FUNCTION g17_opening_draft_get(UUID) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION g17_opening_draft_get(UUID) TO ozzyl_app;

CREATE FUNCTION g17_opening_draft_put(
  p_shop UUID,p_date DATE,p_fiscal_revision BIGINT,p_lines JSONB,p_expected_revision BIGINT
)
RETURNS SETOF gl_opening_drafts
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public
AS $put$
DECLARE
  v_actor UUID; v_fiscal public.gl_fiscal_policies%ROWTYPE;
  v_account public.gl_chart_accounts%ROWTYPE; v_record public.gl_opening_drafts%ROWTYPE;
  v_line JSONB; v_kind TEXT; v_source TEXT; v_amount NUMERIC;
  v_debit NUMERIC:=0; v_credit NUMERIC:=0;
BEGIN
  IF NOT public.g17_chart_owner_authorized(p_shop) THEN
    RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501';
  END IF;
  IF p_date IS NULL OR NOT isfinite(p_date)
    OR p_date<'0001-01-01'::date OR p_date>(clock_timestamp() AT TIME ZONE 'Asia/Dhaka')::date
    OR p_fiscal_revision IS NULL OR p_fiscal_revision NOT BETWEEN 1 AND 9007199254740991
    OR p_expected_revision IS NULL OR p_expected_revision NOT BETWEEN 0 AND 9007199254740990
    OR p_lines IS NULL OR jsonb_typeof(p_lines) IS DISTINCT FROM 'array'
  THEN RAISE EXCEPTION 'G17_INVALID_OPENING_DRAFT' USING ERRCODE='23514'; END IF;
  IF jsonb_array_length(p_lines) NOT BETWEEN 1 AND 1000 OR octet_length(p_lines::text)>500000
  THEN RAISE EXCEPTION 'G17_INVALID_OPENING_DRAFT' USING ERRCODE='23514'; END IF;
  -- Lock the referenced fiscal policy and account rows until the draft commits.
  SELECT * INTO v_fiscal FROM public.gl_fiscal_policies WHERE shop_id=p_shop FOR SHARE;
  IF NOT FOUND OR v_fiscal.revision<>p_fiscal_revision THEN
    RAISE EXCEPTION 'G17_OPENING_FISCAL_STALE' USING ERRCODE='40001';
  END IF;
  IF extract(day FROM p_date)<>1 OR extract(month FROM p_date)<>v_fiscal.fiscal_year_start_month
  THEN RAISE EXCEPTION 'G17_OPENING_FISCAL_BOUNDARY' USING ERRCODE='23514'; END IF;
  SELECT s.user_id INTO v_actor FROM public.sessions s
  WHERE s.token_hash=encode(sha256(convert_to(
    NULLIF(current_setting('app.g17_bearer_token',true),''),'UTF8')),'hex')
    AND s.expires_at>clock_timestamp()
  ORDER BY s.expires_at DESC LIMIT 1;
  IF v_actor IS NULL THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;

  -- Incomplete groups or unequal totals are allowed in a draft; malformed,
  -- stale or cross-shop lines are not. Never trust JSON from the app SQL role.
  FOR v_line IN SELECT value FROM jsonb_array_elements(p_lines) LOOP
    IF jsonb_typeof(v_line) IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'G17_INVALID_OPENING_LINE' USING ERRCODE='23514';
    END IF;
    IF NOT (v_line ?& ARRAY['source','accountId','accountRevision','evidenceRef','amountMinor','side'])
      OR (SELECT count(*) FROM jsonb_object_keys(v_line))<>6
      OR EXISTS(SELECT 1 FROM jsonb_each(v_line) j WHERE jsonb_typeof(j.value)<>'string')
    THEN RAISE EXCEPTION 'G17_INVALID_OPENING_LINE' USING ERRCODE='23514'; END IF;
    v_source:=v_line->>'source';
    v_kind:=CASE
      WHEN v_source IN ('RECEIVABLE_POS','RECEIVABLE_LEGACY','CASH','BANK','MOBILE','INVENTORY') THEN 'ASSET'
      WHEN v_source IN ('SUPPLIER_PAYABLE','TAX_LIABILITY','OTHER_LIABILITY') THEN 'LIABILITY'
      WHEN v_source='EQUITY' THEN 'EQUITY'
      ELSE NULL END;
    IF v_kind IS NULL OR (v_line->>'accountId') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
      OR (v_line->>'accountRevision') !~ '^[1-9][0-9]{0,15}$'
      OR (v_line->>'amountMinor') !~ '^(0|[1-9][0-9]{0,18})$'
      OR length(v_line->>'evidenceRef') NOT BETWEEN 1 AND 160
      OR (v_line->>'evidenceRef') <> btrim(v_line->>'evidenceRef')
      OR (v_line->>'evidenceRef') ~ '[[:cntrl:]]'
      OR (v_line->>'side') NOT IN ('DEBIT','CREDIT')
      OR (v_kind='ASSET' AND v_line->>'side'<>'DEBIT')
      OR (v_kind='LIABILITY' AND v_line->>'side'<>'CREDIT')
    THEN RAISE EXCEPTION 'G17_INVALID_OPENING_LINE' USING ERRCODE='23514'; END IF;
    v_amount:=(v_line->>'amountMinor')::numeric;
    IF v_amount>9223372036854775807 THEN RAISE EXCEPTION 'G17_OPENING_AMOUNT_RANGE' USING ERRCODE='23514'; END IF;
    IF v_line->>'side'='DEBIT' THEN v_debit:=v_debit+v_amount; ELSE v_credit:=v_credit+v_amount; END IF;
    SELECT * INTO v_account FROM public.gl_chart_accounts
      WHERE shop_id=p_shop AND id=(v_line->>'accountId')::uuid FOR SHARE;
    IF NOT FOUND OR NOT v_account.active OR v_account.kind<>v_kind
      OR v_account.revision::text<>v_line->>'accountRevision'
    THEN RAISE EXCEPTION 'G17_OPENING_ACCOUNT_STALE' USING ERRCODE='40001'; END IF;
  END LOOP;
  IF v_debit>9223372036854775807 OR v_credit>9223372036854775807 OR EXISTS(
    SELECT 1 FROM jsonb_array_elements(p_lines) l
    GROUP BY l->>'source',l->>'evidenceRef' HAVING count(*)>1
  ) THEN RAISE EXCEPTION 'G17_INVALID_OPENING_TOTAL_OR_REFERENCE' USING ERRCODE='23514'; END IF;
  IF p_expected_revision=0 THEN
    INSERT INTO public.gl_opening_drafts(shop_id,opening_date,fiscal_policy_revision,lines,updated_by)
    VALUES(p_shop,p_date,p_fiscal_revision,p_lines,v_actor)
    ON CONFLICT DO NOTHING RETURNING * INTO v_record;
    IF NOT FOUND THEN
      SELECT * INTO v_record FROM public.gl_opening_drafts WHERE shop_id=p_shop;
      IF NOT FOUND OR v_record.revision<>1 OR v_record.updated_by<>v_actor
        OR v_record.opening_date<>p_date OR v_record.fiscal_policy_revision<>p_fiscal_revision
        OR v_record.lines IS DISTINCT FROM p_lines
      THEN RAISE EXCEPTION 'G17_OPENING_DRAFT_STALE' USING ERRCODE='40001'; END IF;
    END IF;
  ELSE
    UPDATE public.gl_opening_drafts d
      SET opening_date=p_date,fiscal_policy_revision=p_fiscal_revision,lines=p_lines,
        revision=d.revision+1,updated_by=v_actor,updated_at=clock_timestamp()
      WHERE d.shop_id=p_shop AND d.revision=p_expected_revision
      RETURNING d.* INTO v_record;
    IF NOT FOUND THEN RAISE EXCEPTION 'G17_OPENING_DRAFT_STALE' USING ERRCODE='40001'; END IF;
  END IF;
  RETURN NEXT v_record;
END
$put$;
REVOKE ALL ON FUNCTION g17_opening_draft_put(UUID,DATE,BIGINT,JSONB,BIGINT) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION g17_opening_draft_put(UUID,DATE,BIGINT,JSONB,BIGINT) TO ozzyl_app;
-- No verification flag, journal, balance, import or posting writer is introduced.
