-- GL259: Owner-attested EXTERNAL document fingerprint, not uploaded bytes.
-- No document content/name/path, no independent authenticity flag or posting writer.
CREATE TABLE gl_opening_document_fingerprints (
  shop_id UUID NOT NULL REFERENCES public.shops(id),
  id UUID NOT NULL,
  draft_revision BIGINT NOT NULL CHECK(draft_revision BETWEEN 1 AND 9007199254740991),
  opening_date DATE NOT NULL,
  fiscal_revision BIGINT NOT NULL,
  line_index INTEGER NOT NULL CHECK(line_index BETWEEN 0 AND 999),
  line_snapshot JSONB NOT NULL CHECK(jsonb_typeof(line_snapshot)='object'),
  document_sha256 TEXT NOT NULL CHECK(document_sha256 ~ '^[0-9a-f]{64}$'),
  byte_size BIGINT NOT NULL CHECK(byte_size BETWEEN 1 AND 10485760),
  mime_type TEXT NOT NULL CHECK(mime_type IN ('application/pdf','image/png','image/jpeg','text/csv','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')),
  recorded_by UUID NOT NULL REFERENCES public.users(id),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(shop_id,id)
);
CREATE INDEX gl_opening_document_history ON public.gl_opening_document_fingerprints
 (shop_id,draft_revision,recorded_at DESC,id DESC);
ALTER TABLE public.gl_opening_document_fingerprints ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gl_opening_document_fingerprints FORCE ROW LEVEL SECURITY;
CREATE POLICY gl_opening_document_owner_scope ON public.gl_opening_document_fingerprints
 FOR ALL TO ozzyl_owner USING(public.g17_chart_owner_authorized(shop_id))
 WITH CHECK(public.g17_chart_owner_authorized(shop_id));
REVOKE ALL ON public.gl_opening_document_fingerprints FROM PUBLIC,ozzyl_app;

CREATE FUNCTION public.g17_opening_document_immutable() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog,public AS $immut$
BEGIN RAISE EXCEPTION 'G17_IMMUTABLE_DOCUMENT_FINGERPRINT' USING ERRCODE='23514'; END
$immut$;
REVOKE ALL ON FUNCTION public.g17_opening_document_immutable() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER gl_opening_document_immutable
 BEFORE UPDATE OR DELETE ON public.gl_opening_document_fingerprints
 FOR EACH ROW EXECUTE FUNCTION public.g17_opening_document_immutable();
CREATE TRIGGER gl_opening_document_no_truncate
 BEFORE TRUNCATE ON public.gl_opening_document_fingerprints
 FOR EACH STATEMENT EXECUTE FUNCTION public.g17_opening_document_immutable();

CREATE FUNCTION public.g17_opening_document_list(p_shop UUID,p_revision BIGINT,p_offset INTEGER)
 RETURNS SETOF public.gl_opening_document_fingerprints
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $list$
BEGIN
 IF NOT public.g17_chart_owner_authorized(p_shop) THEN
   RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 IF p_revision IS NULL OR p_revision NOT BETWEEN 1 AND 9007199254740991
   OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 100000
 THEN RAISE EXCEPTION 'G17_INVALID_DOCUMENT_QUERY' USING ERRCODE='23514'; END IF;
 RETURN QUERY SELECT e.* FROM public.gl_opening_document_fingerprints e
  WHERE e.shop_id=p_shop AND e.draft_revision=p_revision
  ORDER BY e.recorded_at DESC,e.id DESC OFFSET p_offset LIMIT 51;
END
$list$;
REVOKE ALL ON FUNCTION public.g17_opening_document_list(UUID,BIGINT,INTEGER) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.g17_opening_document_list(UUID,BIGINT,INTEGER) TO ozzyl_app;

CREATE FUNCTION public.g17_opening_document_add(
 p_shop UUID,p_id UUID,p_revision BIGINT,p_index INTEGER,
 p_digest TEXT,p_size BIGINT,p_mime TEXT)
 RETURNS SETOF public.gl_opening_document_fingerprints
 LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $add$
DECLARE
 v_actor UUID; v_draft public.gl_opening_drafts%ROWTYPE;
 v_fiscal public.gl_fiscal_policies%ROWTYPE;
 v_chart public.gl_chart_accounts%ROWTYPE;
 v_event public.gl_opening_document_fingerprints%ROWTYPE;
 v_line JSONB;
BEGIN
 IF NOT public.g17_chart_owner_authorized(p_shop) THEN
   RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 IF p_id IS NULL OR p_revision IS NULL OR p_revision NOT BETWEEN 1 AND 9007199254740991
   OR p_index IS NULL OR p_index NOT BETWEEN 0 AND 999
   OR p_digest IS NULL OR p_digest !~ '^[0-9a-f]{64}$'
   OR p_size IS NULL OR p_size NOT BETWEEN 1 AND 10485760
   OR p_mime IS NULL OR p_mime NOT IN
   ('application/pdf','image/png','image/jpeg','text/csv','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
 THEN RAISE EXCEPTION 'G17_INVALID_DOCUMENT_FINGERPRINT' USING ERRCODE='23514'; END IF;
 SELECT s.user_id INTO v_actor FROM public.sessions s
   WHERE s.token_hash=encode(sha256(convert_to(
     NULLIF(current_setting('app.g17_bearer_token',true),''),'UTF8')),'hex')
   AND s.expires_at>clock_timestamp()
   ORDER BY s.expires_at DESC LIMIT 1;
 IF v_actor IS NULL THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 -- Serialize count-limited registrations within this shop. Draft writers
 -- continue to enforce their own CAS without acquiring this advisory lock.
 PERFORM pg_advisory_xact_lock(hashtext(p_shop::text),259);
 -- Exact retry is immutable, even if current draft has since changed.
 SELECT * INTO v_event FROM public.gl_opening_document_fingerprints
 WHERE shop_id=p_shop AND id=p_id;
 IF FOUND THEN
   IF v_event.draft_revision<>p_revision OR v_event.line_index<>p_index OR
      v_event.document_sha256<>p_digest OR v_event.byte_size<>p_size OR
      v_event.mime_type<>p_mime OR v_event.recorded_by<>v_actor
   THEN RAISE EXCEPTION 'G17_DOCUMENT_ID_CONFLICT' USING ERRCODE='40001'; END IF;
   RETURN NEXT v_event; RETURN;
 END IF;
 -- Row locks and source snapshot make registrations specific to the saved
 -- draft, its fiscal policy and the exact original active chart account.
 SELECT * INTO v_fiscal FROM public.gl_fiscal_policies WHERE shop_id=p_shop FOR SHARE;
 SELECT * INTO v_draft FROM public.gl_opening_drafts WHERE shop_id=p_shop FOR SHARE;
 IF NOT FOUND OR v_fiscal.shop_id IS NULL OR v_draft.revision<>p_revision
   OR v_draft.fiscal_policy_revision<>v_fiscal.revision
 THEN RAISE EXCEPTION 'G17_OPENING_DRAFT_STALE' USING ERRCODE='40001'; END IF;
 v_line:=v_draft.lines->p_index;
 IF v_line IS NULL THEN RAISE EXCEPTION 'G17_DOCUMENT_LINE_MISSING' USING ERRCODE='23514'; END IF;
 SELECT * INTO v_chart FROM public.gl_chart_accounts
   WHERE shop_id=p_shop AND id=(v_line->>'accountId')::uuid FOR SHARE;
 IF NOT FOUND OR NOT v_chart.active OR v_chart.revision::text<>v_line->>'accountRevision'
 THEN RAISE EXCEPTION 'G17_OPENING_ACCOUNT_STALE' USING ERRCODE='40001'; END IF;
 IF (SELECT count(*) FROM public.gl_opening_document_fingerprints
     WHERE shop_id=p_shop AND draft_revision=p_revision AND line_index=p_index)>=20
 THEN RAISE EXCEPTION 'G17_DOCUMENT_LIMIT_REACHED' USING ERRCODE='23514'; END IF;
 IF NOT public.g17_chart_owner_authorized(p_shop) THEN
   RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 INSERT INTO public.gl_opening_document_fingerprints
 (shop_id,id,draft_revision,opening_date,fiscal_revision,line_index,line_snapshot,
  document_sha256,byte_size,mime_type,recorded_by)
 VALUES(p_shop,p_id,p_revision,v_draft.opening_date,v_draft.fiscal_policy_revision,p_index,
  v_line,p_digest,p_size,p_mime,v_actor)
 ON CONFLICT DO NOTHING RETURNING * INTO v_event;
 IF NOT FOUND THEN
   SELECT * INTO v_event FROM public.gl_opening_document_fingerprints WHERE shop_id=p_shop AND id=p_id;
   IF NOT FOUND OR v_event.draft_revision<>p_revision OR v_event.line_index<>p_index OR
      v_event.document_sha256<>p_digest OR v_event.byte_size<>p_size OR
      v_event.mime_type<>p_mime OR v_event.recorded_by<>v_actor
   THEN RAISE EXCEPTION 'G17_DOCUMENT_ID_CONFLICT' USING ERRCODE='40001'; END IF;
 END IF;
 RETURN NEXT v_event;
END
$add$;
REVOKE ALL ON FUNCTION public.g17_opening_document_add(UUID,UUID,BIGINT,INTEGER,TEXT,BIGINT,TEXT) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.g17_opening_document_add(UUID,UUID,BIGINT,INTEGER,TEXT,BIGINT,TEXT) TO ozzyl_app;
-- No upload, signed download, server hash verification, proof approval, ledger,
-- journal, balance or reconciliation authority is introduced.
