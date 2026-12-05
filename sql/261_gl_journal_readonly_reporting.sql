-- GL261: Owner-only READ of existing immutable journal entries.
-- No operational report impersonation, no new posting/mutation privileges.
-- Prior opening/source coverage remains explicitly unverified in the API.
CREATE FUNCTION g17_journal_account_summary(p_shop uuid,p_from date,p_to date)
RETURNS TABLE(account_id uuid,account_code text,account_name text,account_kind text,
  debit_minor text,credit_minor text,period_debit_minor text,period_credit_minor text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $summary$
BEGIN
 IF NOT public.g17_chart_owner_authorized(p_shop) THEN
   RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501';
 END IF;
 IF p_from IS NULL OR p_to IS NULL OR p_from>p_to OR
   p_from<DATE '2000-01-01' OR p_to>(clock_timestamp() AT TIME ZONE 'Asia/Dhaka')::date
   OR p_to-p_from>366
 THEN RAISE EXCEPTION 'G17_JOURNAL_REPORT_INVALID_RANGE' USING ERRCODE='23514'; END IF;
 RETURN QUERY
 WITH source AS (
   SELECT j.id AS journal_id,j.effective_day,j.recorded_at,
     (l.item->>'accountId')::uuid AS account_id,
     l.item->>'accountCode' AS code,l.item->>'accountName' AS name,
     l.item->>'accountKind' AS kind,l.item->>'side' AS side,
     (l.item->>'amountMinor')::numeric AS amount
   FROM public.gl_journal_entries j
   CROSS JOIN LATERAL jsonb_array_elements(j.lines) AS l(item)
   WHERE j.shop_id=p_shop AND j.effective_day<=p_to
 ), grouped AS (
   SELECT s.account_id,
     (array_agg(s.code ORDER BY s.effective_day DESC,s.recorded_at DESC,s.journal_id DESC))[1] AS code,
     (array_agg(s.name ORDER BY s.effective_day DESC,s.recorded_at DESC,s.journal_id DESC))[1] AS name,
     (array_agg(s.kind ORDER BY s.effective_day DESC,s.recorded_at DESC,s.journal_id DESC))[1] AS kind,
     COALESCE(SUM(s.amount) FILTER(WHERE s.side='DEBIT'),0) AS debit,
     COALESCE(SUM(s.amount) FILTER(WHERE s.side='CREDIT'),0) AS credit,
     COALESCE(SUM(s.amount) FILTER(WHERE s.side='DEBIT' AND s.effective_day>=p_from),0) AS period_debit,
     COALESCE(SUM(s.amount) FILTER(WHERE s.side='CREDIT' AND s.effective_day>=p_from),0) AS period_credit
   FROM source s GROUP BY s.account_id
 )
 SELECT g.account_id,g.code,g.name,g.kind,
    g.debit::text,g.credit::text,g.period_debit::text,g.period_credit::text
 FROM grouped g ORDER BY g.code,g.account_id LIMIT 501; -- caller rejects >500; never silently truncates totals
END $summary$;
REVOKE ALL ON FUNCTION g17_journal_account_summary(uuid,date,date) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION g17_journal_account_summary(uuid,date,date) TO ozzyl_app;

CREATE FUNCTION g17_journal_entries_list(p_shop uuid,p_from date,p_to date,
 p_before_day date DEFAULT NULL,p_before_id uuid DEFAULT NULL,p_limit int DEFAULT 31)
RETURNS TABLE(journal_id uuid,effective_day text,source_kind text,source_id text,
  debit_minor text,credit_minor text,receipt_digest text,lines jsonb,recorded_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $entries$
BEGIN
 IF NOT public.g17_chart_owner_authorized(p_shop) THEN
   RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501';
 END IF;
 IF p_from IS NULL OR p_to IS NULL OR p_from>p_to OR
   p_from<DATE '2000-01-01' OR p_to>(clock_timestamp() AT TIME ZONE 'Asia/Dhaka')::date
   OR p_to-p_from>366 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 31 OR
   ((p_before_day IS NULL)<>(p_before_id IS NULL))
 THEN RAISE EXCEPTION 'G17_JOURNAL_REPORT_INVALID_RANGE' USING ERRCODE='23514'; END IF;
 RETURN QUERY SELECT j.id,to_char(j.effective_day,'YYYY-MM-DD'),j.source_kind,j.source_id,
   j.debit_minor::text,j.credit_minor::text,j.receipt_digest,j.lines,j.recorded_at
 FROM public.gl_journal_entries j
 WHERE j.shop_id=p_shop AND j.effective_day BETWEEN p_from AND p_to
   AND (p_before_day IS NULL OR (j.effective_day,j.id)<(p_before_day,p_before_id))
 ORDER BY j.effective_day DESC,j.id DESC LIMIT p_limit;
END $entries$;
REVOKE ALL ON FUNCTION g17_journal_entries_list(uuid,date,date,date,uuid,int) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION g17_journal_entries_list(uuid,date,date,date,uuid,int) TO ozzyl_app;
