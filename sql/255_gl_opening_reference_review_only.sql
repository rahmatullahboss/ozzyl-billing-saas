-- GL255: append-only Owner reference review; not evidence verification or posting.
CREATE TABLE gl_opening_review_events (
  shop_id UUID NOT NULL REFERENCES shops(id),
  id UUID NOT NULL,
  draft_revision BIGINT NOT NULL CHECK(draft_revision BETWEEN 1 AND 9007199254740991),
  opening_date DATE NOT NULL,
  fiscal_policy_revision BIGINT NOT NULL,
  line_index INTEGER NOT NULL CHECK(line_index BETWEEN 0 AND 999),
  line_snapshot JSONB NOT NULL CHECK(jsonb_typeof(line_snapshot)='object'),
  decision TEXT NOT NULL CHECK(decision IN ('REFERENCE_REVIEWED','NEEDS_CORRECTION')),
  note TEXT NOT NULL CHECK(length(note) BETWEEN 1 AND 300 AND note=btrim(note) AND note !~ '[[:cntrl:]]'),
  reviewed_by UUID NOT NULL REFERENCES users(id),
  reviewed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(shop_id,id)
);
CREATE INDEX gl_opening_review_history ON gl_opening_review_events(shop_id,draft_revision,reviewed_at DESC,id DESC);
ALTER TABLE gl_opening_review_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE gl_opening_review_events FORCE ROW LEVEL SECURITY;
CREATE POLICY gl_opening_review_owner_scope ON gl_opening_review_events
 FOR ALL TO ozzyl_owner USING(public.g17_chart_owner_authorized(shop_id))
 WITH CHECK(public.g17_chart_owner_authorized(shop_id));
REVOKE ALL ON gl_opening_review_events FROM PUBLIC,ozzyl_app;

CREATE FUNCTION g17_opening_review_immutable() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog,public AS $immutable$
BEGIN RAISE EXCEPTION 'G17_IMMUTABLE_OPENING_REVIEW' USING ERRCODE='23514'; END
$immutable$;
REVOKE ALL ON FUNCTION g17_opening_review_immutable() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER gl_opening_review_immutable BEFORE UPDATE OR DELETE ON gl_opening_review_events
 FOR EACH ROW EXECUTE FUNCTION g17_opening_review_immutable();

-- History is paginated by revision, with a bounded page size. Previous draft
-- snapshots remain readable even after the draft itself is replaced.
CREATE FUNCTION g17_opening_review_list(p_shop UUID,p_revision BIGINT,p_offset INTEGER)
 RETURNS SETOF gl_opening_review_events
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $list$
BEGIN
 IF NOT public.g17_chart_owner_authorized(p_shop) THEN
   RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501';
 END IF;
 IF p_revision IS NULL OR p_revision NOT BETWEEN 1 AND 9007199254740991
   OR p_offset IS NULL OR p_offset NOT BETWEEN 0 AND 100000
 THEN RAISE EXCEPTION 'G17_INVALID_REVIEW_QUERY' USING ERRCODE='23514'; END IF;
 RETURN QUERY SELECT e.* FROM public.gl_opening_review_events e
   WHERE e.shop_id=p_shop AND e.draft_revision=p_revision
   ORDER BY e.reviewed_at DESC,e.id DESC OFFSET p_offset LIMIT 51;
END
$list$;
REVOKE ALL ON FUNCTION g17_opening_review_list(UUID,BIGINT,INTEGER) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION g17_opening_review_list(UUID,BIGINT,INTEGER) TO ozzyl_app;

CREATE FUNCTION g17_opening_review_add(p_shop UUID,p_id UUID,p_revision BIGINT,p_index INTEGER,p_decision TEXT,p_note TEXT)
 RETURNS SETOF gl_opening_review_events
 LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $add$
DECLARE
 v_actor UUID; v_draft public.gl_opening_drafts%ROWTYPE;
 v_fiscal public.gl_fiscal_policies%ROWTYPE; v_account public.gl_chart_accounts%ROWTYPE;
 v_line JSONB; v_event public.gl_opening_review_events%ROWTYPE;
BEGIN
 IF NOT public.g17_chart_owner_authorized(p_shop) THEN
   RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501';
 END IF;
 IF p_id IS NULL OR p_revision IS NULL OR p_revision NOT BETWEEN 1 AND 9007199254740991
   OR p_index IS NULL OR p_index NOT BETWEEN 0 AND 999
   OR p_decision IS NULL OR p_decision NOT IN ('REFERENCE_REVIEWED','NEEDS_CORRECTION')
   OR p_note IS NULL OR length(p_note) NOT BETWEEN 1 AND 300 OR p_note<>btrim(p_note) OR p_note~'[[:cntrl:]]'
 THEN RAISE EXCEPTION 'G17_INVALID_REVIEW' USING ERRCODE='23514'; END IF;
 SELECT s.user_id INTO v_actor FROM public.sessions s
   WHERE s.token_hash=encode(sha256(convert_to(NULLIF(current_setting('app.g17_bearer_token',true),''),'UTF8')),'hex')
   AND s.expires_at>clock_timestamp();
 IF v_actor IS NULL THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;

 -- Replay is an immutable receipt, not a new approval. A reused ID with
 -- different content/actor fails; an exact old retry returns the old event.
 SELECT * INTO v_event FROM public.gl_opening_review_events WHERE shop_id=p_shop AND id=p_id;
 IF FOUND THEN
   IF v_event.draft_revision<>p_revision OR v_event.line_index<>p_index OR v_event.decision<>p_decision
      OR v_event.note<>p_note OR v_event.reviewed_by<>v_actor
   THEN RAISE EXCEPTION 'G17_REVIEW_ID_CONFLICT' USING ERRCODE='40001'; END IF;
   RETURN NEXT v_event; RETURN;
 END IF;
 SELECT * INTO v_fiscal FROM public.gl_fiscal_policies WHERE shop_id=p_shop FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G17_OPENING_FISCAL_STALE' USING ERRCODE='40001'; END IF;
 SELECT * INTO v_draft FROM public.gl_opening_drafts WHERE shop_id=p_shop FOR SHARE;
 IF NOT FOUND OR v_draft.revision<>p_revision OR v_draft.fiscal_policy_revision<>v_fiscal.revision
 THEN RAISE EXCEPTION 'G17_OPENING_DRAFT_STALE' USING ERRCODE='40001'; END IF;
 v_line:=v_draft.lines->p_index;
 IF v_line IS NULL THEN RAISE EXCEPTION 'G17_INVALID_REVIEW_LINE' USING ERRCODE='23514'; END IF;
 SELECT * INTO v_account FROM public.gl_chart_accounts
 WHERE shop_id=p_shop AND id=(v_line->>'accountId')::uuid FOR SHARE;
 IF NOT FOUND OR NOT v_account.active OR v_account.revision::text<>v_line->>'accountRevision'
 THEN RAISE EXCEPTION 'G17_OPENING_ACCOUNT_STALE' USING ERRCODE='40001'; END IF;
 IF NOT public.g17_chart_owner_authorized(p_shop) THEN
   RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501';
 END IF;
 INSERT INTO public.gl_opening_review_events(shop_id,id,draft_revision,opening_date,fiscal_policy_revision,
   line_index,line_snapshot,decision,note,reviewed_by)
 VALUES(p_shop,p_id,p_revision,v_draft.opening_date,v_draft.fiscal_policy_revision,p_index,v_line,p_decision,p_note,v_actor)
 ON CONFLICT DO NOTHING RETURNING * INTO v_event;
 IF NOT FOUND THEN
   SELECT * INTO v_event FROM public.gl_opening_review_events WHERE shop_id=p_shop AND id=p_id;
   IF NOT FOUND OR v_event.draft_revision<>p_revision OR v_event.line_index<>p_index
     OR v_event.decision<>p_decision OR v_event.note<>p_note OR v_event.reviewed_by<>v_actor
   THEN RAISE EXCEPTION 'G17_REVIEW_ID_CONFLICT' USING ERRCODE='40001'; END IF;
 END IF;
 RETURN NEXT v_event;
END
$add$;
REVOKE ALL ON FUNCTION g17_opening_review_add(UUID,UUID,BIGINT,INTEGER,TEXT,TEXT) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION g17_opening_review_add(UUID,UUID,BIGINT,INTEGER,TEXT,TEXT) TO ozzyl_app;
-- Review reference metadata only. No verified flag, file upload, balance or posting permission.
