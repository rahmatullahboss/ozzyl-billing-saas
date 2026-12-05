-- GL267: Owner-only, read-only per-line local evidence custody reconciliation.
-- The result NEVER asserts an independent bank/counterparty source, proof
-- approval, Opening Balance eligibility or permission to journal-post.
-- Source of authority: GL254 draft + GL255 owner note + GL259 fingerprint
-- + GL265 PostgreSQL original file; all checked for exact current revision.
CREATE FUNCTION public.g17_opening_evidence_audit(p_shop uuid,p_revision bigint)
RETURNS TABLE(
  line_index integer,
  line_snapshot jsonb,
  fingerprint_count bigint,
  custody_count bigint,
  bytes_integrity_count bigint,
  bytes_failed_count bigint,
  latest_review_decision text,
  latest_review_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public
AS $audit$
DECLARE
 v_draft public.gl_opening_drafts%ROWTYPE;
 v_fiscal public.gl_fiscal_policies%ROWTYPE;
BEGIN
 IF NOT public.g17_chart_owner_authorized(p_shop) THEN
   RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501';
 END IF;
 IF p_revision IS NULL OR p_revision NOT BETWEEN 1 AND 9007199254740991
 THEN RAISE EXCEPTION 'G17_EVIDENCE_REVISION_INVALID' USING ERRCODE='23514'; END IF;
 SELECT * INTO v_draft FROM public.gl_opening_drafts d WHERE d.shop_id=p_shop;
 IF NOT FOUND OR v_draft.revision<>p_revision
 THEN RAISE EXCEPTION 'G17_OPENING_DRAFT_STALE' USING ERRCODE='40001'; END IF;
 SELECT * INTO v_fiscal FROM public.gl_fiscal_policies p WHERE p.shop_id=p_shop;
 IF NOT FOUND OR v_fiscal.revision<>v_draft.fiscal_policy_revision
 THEN RAISE EXCEPTION 'G17_OPENING_FISCAL_STALE' USING ERRCODE='40001'; END IF;
 RETURN QUERY WITH idx AS (
   SELECT (x.ordinality-1)::integer AS index_value,x.value AS line_value
   FROM jsonb_array_elements(v_draft.lines) WITH ORDINALITY x(value,ordinality)
 )
 SELECT i.index_value,i.line_value,
   count(f.id)::bigint,
   count(c.id)::bigint,
   count(c.id) FILTER (WHERE
     c.sha256=f.document_sha256 AND c.byte_size=f.byte_size
     AND c.mime_type=f.mime_type AND c.byte_size=octet_length(c.body)
     AND encode(sha256(c.body),'hex')=f.document_sha256)::bigint,
   count(c.id) FILTER (WHERE NOT (
     c.sha256=f.document_sha256 AND c.byte_size=f.byte_size
     AND c.mime_type=f.mime_type AND c.byte_size=octet_length(c.body)
     AND encode(sha256(c.body),'hex')=f.document_sha256))::bigint,
   r.decision,r.reviewed_at
 FROM idx i
 LEFT JOIN public.gl_opening_document_fingerprints f
  ON f.shop_id=p_shop AND f.draft_revision=p_revision
   AND f.line_index=i.index_value AND f.line_snapshot=i.line_value
 LEFT JOIN public.gl_opening_document_custody c
  ON c.shop_id=f.shop_id AND c.id=f.id
 LEFT JOIN LATERAL (
   SELECT e.decision,e.reviewed_at FROM public.gl_opening_review_events e
    WHERE e.shop_id=p_shop AND e.draft_revision=p_revision
    AND e.line_index=i.index_value AND e.line_snapshot=i.line_value
    ORDER BY e.reviewed_at DESC,e.id DESC LIMIT 1
 ) r ON TRUE
 GROUP BY i.index_value,i.line_value,r.decision,r.reviewed_at
 ORDER BY i.index_value;
END
$audit$;
REVOKE ALL ON FUNCTION public.g17_opening_evidence_audit(uuid,bigint)
 FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.g17_opening_evidence_audit(uuid,bigint)
 TO ozzyl_app;
-- No new table, no new financial writer, no recorded journal, no source
-- confirmation or import action.  SQL uses protected existing tables only.
