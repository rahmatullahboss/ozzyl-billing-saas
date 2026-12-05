-- GL268: append-only Owner source-amount declaration bound to exact original.
-- OWNER_CONFIRMED is NOT bank/counterparty verification, source eligibility,
-- independent attestation, opening import or any journal posting permission.
CREATE TABLE public.gl_opening_owner_source_assertions(
 shop_id uuid NOT NULL REFERENCES public.shops(id),
 id uuid NOT NULL,
 draft_revision bigint NOT NULL CHECK(draft_revision BETWEEN 1 AND 9007199254740991),
 opening_date date NOT NULL,
 fiscal_revision bigint NOT NULL,
 line_index integer NOT NULL CHECK(line_index BETWEEN 0 AND 999),
 line_snapshot jsonb NOT NULL CHECK(jsonb_typeof(line_snapshot)='object'),
 document_id uuid NOT NULL,
 amount_minor bigint NOT NULL CHECK(amount_minor >= 0),
 source_cutoff_date date NOT NULL,
 decision text NOT NULL CHECK(decision IN ('OWNER_CONFIRMED','OWNER_WITHDRAWN')),
 note text NOT NULL CHECK(length(note) BETWEEN 1 AND 240 AND note=btrim(note) AND note !~ '[[:cntrl:]]'),
 recorded_by uuid NOT NULL REFERENCES public.users(id),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(shop_id,id),
 FOREIGN KEY(shop_id,document_id) REFERENCES public.gl_opening_document_fingerprints(shop_id,id)
);
CREATE INDEX gl_opening_owner_source_history
 ON public.gl_opening_owner_source_assertions(shop_id,draft_revision,line_index,recorded_at DESC,id DESC);
ALTER TABLE public.gl_opening_owner_source_assertions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gl_opening_owner_source_assertions FORCE ROW LEVEL SECURITY;
CREATE POLICY gl_opening_owner_source_private ON public.gl_opening_owner_source_assertions
 FOR ALL TO ozzyl_owner USING(public.g17_chart_owner_authorized(shop_id))
 WITH CHECK(public.g17_chart_owner_authorized(shop_id));
REVOKE ALL ON public.gl_opening_owner_source_assertions FROM PUBLIC,ozzyl_app;
CREATE TRIGGER gl_opening_owner_source_immutable
 BEFORE UPDATE OR DELETE ON public.gl_opening_owner_source_assertions
 FOR EACH ROW EXECUTE FUNCTION public.g17_opening_document_immutable();
CREATE TRIGGER gl_opening_owner_source_no_truncate
 BEFORE TRUNCATE ON public.gl_opening_owner_source_assertions
 FOR EACH STATEMENT EXECUTE FUNCTION public.g17_opening_document_immutable();

CREATE FUNCTION public.g17_opening_owner_source_put(
 p_shop uuid,p_id uuid,p_revision bigint,p_index integer,p_document uuid,
 p_amount bigint,p_cutoff date,p_decision text,p_note text)
 RETURNS SETOF public.gl_opening_owner_source_assertions
 LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public
AS $put$
DECLARE
 v_actor uuid; v_draft public.gl_opening_drafts%ROWTYPE;
 v_fiscal public.gl_fiscal_policies%ROWTYPE;
 v_ref public.gl_opening_document_fingerprints%ROWTYPE;
 v_original public.gl_opening_document_custody%ROWTYPE;
 v_account public.gl_chart_accounts%ROWTYPE;
 v_existing public.gl_opening_owner_source_assertions%ROWTYPE;
 v_line jsonb;
BEGIN
 IF NOT public.g17_chart_owner_authorized(p_shop) THEN
  RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 IF p_id IS NULL OR p_document IS NULL OR p_revision IS NULL OR
  p_revision NOT BETWEEN 1 AND 9007199254740991 OR
  p_index IS NULL OR p_index NOT BETWEEN 0 AND 999 OR
  p_amount IS NULL OR p_amount<0 OR p_cutoff IS NULL OR NOT isfinite(p_cutoff) OR
  p_decision IS NULL OR p_decision NOT IN ('OWNER_CONFIRMED','OWNER_WITHDRAWN') OR
  p_note IS NULL OR length(p_note) NOT BETWEEN 1 AND 240 OR
  p_note<>btrim(p_note) OR p_note~'[[:cntrl:]]'
 THEN RAISE EXCEPTION 'G17_OWNER_SOURCE_INPUT_INVALID' USING ERRCODE='23514'; END IF;
 SELECT s.user_id INTO v_actor FROM public.sessions s
 WHERE s.token_hash=encode(sha256(convert_to(
  NULLIF(current_setting('app.g17_bearer_token',true),''),'UTF8')),'hex')
 AND s.expires_at>clock_timestamp() ORDER BY s.expires_at DESC LIMIT 1;
 IF v_actor IS NULL THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext(p_shop::text),268);
 SELECT * INTO v_existing FROM public.gl_opening_owner_source_assertions
  WHERE shop_id=p_shop AND id=p_id;
 IF FOUND THEN
  IF v_existing.draft_revision<>p_revision OR v_existing.line_index<>p_index
   OR v_existing.document_id<>p_document OR v_existing.amount_minor<>p_amount
   OR v_existing.source_cutoff_date<>p_cutoff OR v_existing.decision<>p_decision
   OR v_existing.note<>p_note OR v_existing.recorded_by<>v_actor
  THEN RAISE EXCEPTION 'G17_OWNER_SOURCE_ID_CONFLICT' USING ERRCODE='40001'; END IF;
  RETURN NEXT v_existing; RETURN;
 END IF;

 SELECT * INTO v_fiscal FROM public.gl_fiscal_policies WHERE shop_id=p_shop FOR SHARE;
 SELECT * INTO v_draft FROM public.gl_opening_drafts WHERE shop_id=p_shop FOR SHARE;
 IF NOT FOUND OR v_fiscal.shop_id IS NULL OR
  v_draft.revision<>p_revision OR v_draft.fiscal_policy_revision<>v_fiscal.revision
 THEN RAISE EXCEPTION 'G17_OWNER_SOURCE_STALE' USING ERRCODE='40001'; END IF;
 v_line:=v_draft.lines->p_index;
 IF v_line IS NULL THEN
  RAISE EXCEPTION 'G17_OWNER_SOURCE_LINE_INVALID' USING ERRCODE='23514'; END IF;
 IF (v_line->>'amountMinor')::numeric<>p_amount OR
  p_cutoff<>v_draft.opening_date-1
 THEN RAISE EXCEPTION 'G17_OWNER_SOURCE_AMOUNT_OR_CUTOFF_MISMATCH' USING ERRCODE='40001'; END IF;
 SELECT * INTO v_account FROM public.gl_chart_accounts
  WHERE shop_id=p_shop AND id=(v_line->>'accountId')::uuid FOR SHARE;
 IF NOT FOUND OR NOT v_account.active OR
  v_account.revision::text<>v_line->>'accountRevision'
 THEN RAISE EXCEPTION 'G17_OWNER_SOURCE_ACCOUNT_STALE' USING ERRCODE='40001'; END IF;

 SELECT * INTO v_ref FROM public.gl_opening_document_fingerprints
 WHERE shop_id=p_shop AND id=p_document FOR SHARE;
 IF NOT FOUND OR v_ref.draft_revision<>p_revision OR v_ref.line_index<>p_index
  OR v_ref.line_snapshot<>v_line OR v_ref.opening_date<>v_draft.opening_date OR
  v_ref.fiscal_revision<>v_draft.fiscal_policy_revision
 THEN RAISE EXCEPTION 'G17_OWNER_SOURCE_DOCUMENT_WRONG_LINE' USING ERRCODE='40001'; END IF;
 SELECT * INTO v_original FROM public.gl_opening_document_custody
 WHERE shop_id=p_shop AND id=p_document;
 IF NOT FOUND OR v_original.sha256<>v_ref.document_sha256 OR
  v_original.byte_size<>v_ref.byte_size OR v_original.mime_type<>v_ref.mime_type OR
  octet_length(v_original.body)<>v_ref.byte_size OR
  encode(sha256(v_original.body),'hex')<>v_ref.document_sha256
 THEN RAISE EXCEPTION 'G17_OWNER_SOURCE_ORIGINAL_UNVERIFIED' USING ERRCODE='40001'; END IF;
 IF (SELECT count(*) FROM public.gl_opening_owner_source_assertions
     WHERE shop_id=p_shop AND draft_revision=p_revision AND line_index=p_index)>=50
 THEN RAISE EXCEPTION 'G17_OWNER_SOURCE_EVENT_LIMIT' USING ERRCODE='23514'; END IF;
 IF NOT public.g17_chart_owner_authorized(p_shop) THEN
  RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 INSERT INTO public.gl_opening_owner_source_assertions
 (shop_id,id,draft_revision,opening_date,fiscal_revision,line_index,line_snapshot,
  document_id,amount_minor,source_cutoff_date,decision,note,recorded_by)
 VALUES(p_shop,p_id,p_revision,v_draft.opening_date,v_draft.fiscal_policy_revision,
  p_index,v_line,p_document,p_amount,p_cutoff,p_decision,p_note,v_actor)
 RETURNING * INTO v_existing;
 RETURN NEXT v_existing;
END
$put$;
REVOKE ALL ON FUNCTION public.g17_opening_owner_source_put(uuid,uuid,bigint,integer,uuid,bigint,date,text,text)
 FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.g17_opening_owner_source_put(uuid,uuid,bigint,integer,uuid,bigint,date,text,text)
 TO ozzyl_app;

CREATE FUNCTION public.g17_opening_owner_source_latest(p_shop uuid,p_revision bigint)
 RETURNS SETOF public.gl_opening_owner_source_assertions
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public
AS $latest$
DECLARE v_draft public.gl_opening_drafts%ROWTYPE;
BEGIN
 IF NOT public.g17_chart_owner_authorized(p_shop) THEN
  RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 IF p_revision IS NULL OR p_revision NOT BETWEEN 1 AND 9007199254740991
 THEN RAISE EXCEPTION 'G17_OWNER_SOURCE_REVISION_INVALID' USING ERRCODE='23514'; END IF;
 SELECT * INTO v_draft FROM public.gl_opening_drafts WHERE shop_id=p_shop;
 IF NOT FOUND OR v_draft.revision<>p_revision OR
    NOT EXISTS(SELECT 1 FROM public.gl_fiscal_policies p WHERE p.shop_id=p_shop
      AND p.revision=v_draft.fiscal_policy_revision)
 THEN RAISE EXCEPTION 'G17_OWNER_SOURCE_STALE' USING ERRCODE='40001'; END IF;
 RETURN QUERY SELECT DISTINCT ON(e.line_index) e.*
 FROM public.gl_opening_owner_source_assertions e
 WHERE e.shop_id=p_shop AND e.draft_revision=p_revision
  AND e.line_snapshot=v_draft.lines->e.line_index
 ORDER BY e.line_index,e.recorded_at DESC,e.id DESC;
END
$latest$;
REVOKE ALL ON FUNCTION public.g17_opening_owner_source_latest(uuid,bigint) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.g17_opening_owner_source_latest(uuid,bigint) TO ozzyl_app;

CREATE FUNCTION public.g17_opening_owner_source_history(
 p_shop uuid,p_revision bigint,p_index integer,p_offset integer)
 RETURNS SETOF public.gl_opening_owner_source_assertions
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public
AS $history$
BEGIN
 IF NOT public.g17_chart_owner_authorized(p_shop) THEN
  RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 IF p_revision IS NULL OR p_revision NOT BETWEEN 1 AND 9007199254740991
  OR p_index IS NULL OR p_index NOT BETWEEN 0 AND 999
  OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 100000
 THEN RAISE EXCEPTION 'G17_OWNER_SOURCE_HISTORY_INVALID' USING ERRCODE='23514'; END IF;
 RETURN QUERY SELECT e.* FROM public.gl_opening_owner_source_assertions e
 WHERE e.shop_id=p_shop AND e.draft_revision=p_revision AND e.line_index=p_index
 ORDER BY e.recorded_at DESC,e.id DESC OFFSET p_offset LIMIT 51;
END
$history$;
REVOKE ALL ON FUNCTION public.g17_opening_owner_source_history(uuid,bigint,integer,integer) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.g17_opening_owner_source_history(uuid,bigint,integer,integer) TO ozzyl_app;

-- Only current-revision originals with intact server rehash are selectable.
-- No document bytes, filename or confidential source data in the response.
CREATE FUNCTION public.g17_opening_owner_source_documents(
 p_shop uuid,p_revision bigint,p_index integer)
 RETURNS TABLE(id uuid,sha256 text,mime_type text,byte_size bigint,recorded_at timestamptz)
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public
AS $documents$
DECLARE v_draft public.gl_opening_drafts%ROWTYPE;
BEGIN
 IF NOT public.g17_chart_owner_authorized(p_shop) THEN
  RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 IF p_revision IS NULL OR p_revision NOT BETWEEN 1 AND 9007199254740991
  OR p_index IS NULL OR p_index NOT BETWEEN 0 AND 999
 THEN RAISE EXCEPTION 'G17_OWNER_SOURCE_DOCUMENT_QUERY_INVALID' USING ERRCODE='23514'; END IF;
 SELECT * INTO v_draft FROM public.gl_opening_drafts WHERE shop_id=p_shop;
 IF NOT FOUND OR v_draft.revision<>p_revision OR
  NOT EXISTS(SELECT 1 FROM public.gl_fiscal_policies p WHERE p.shop_id=p_shop
   AND p.revision=v_draft.fiscal_policy_revision)
 THEN RAISE EXCEPTION 'G17_OWNER_SOURCE_STALE' USING ERRCODE='40001'; END IF;
 RETURN QUERY
 SELECT f.id,f.document_sha256,f.mime_type,f.byte_size,f.recorded_at
 FROM public.gl_opening_document_fingerprints f
 JOIN public.gl_opening_document_custody c ON c.shop_id=f.shop_id AND c.id=f.id
 WHERE f.shop_id=p_shop AND f.draft_revision=p_revision AND f.line_index=p_index
  AND f.line_snapshot=v_draft.lines->p_index
  AND f.opening_date=v_draft.opening_date
  AND f.fiscal_revision=v_draft.fiscal_policy_revision
  AND c.sha256=f.document_sha256 AND c.byte_size=f.byte_size
  AND c.mime_type=f.mime_type AND octet_length(c.body)=f.byte_size
  AND encode(sha256(c.body),'hex')=f.document_sha256
 ORDER BY f.recorded_at DESC,f.id DESC LIMIT 20;
END
$documents$;
REVOKE ALL ON FUNCTION public.g17_opening_owner_source_documents(uuid,bigint,integer)
 FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.g17_opening_owner_source_documents(uuid,bigint,integer)
 TO ozzyl_app;
