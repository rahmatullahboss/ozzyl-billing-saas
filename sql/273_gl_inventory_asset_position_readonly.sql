-- GL273 Owner-only read-only Inventory Asset *booked* position (completed day).
-- Never treats catalog cost or unmapped GL as a verified stock valuation.
-- Does NOT establish total asset reconciliation, source/journal coverage or posting.
CREATE FUNCTION g17_inventory_asset_posted_position(p_shop uuid,p_through date)
RETURNS TABLE(account_id uuid,account_revision text,mapping_revision text,
 account_valid boolean,has_mapping boolean,
 journal_count bigint,audited_journal_count bigint,
 debit_minor text,credit_minor text,booked_asset_minor text,
 other_cogs_asset_accounts bigint,scan_overflow boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $inventory_position$
DECLARE
 v_slots jsonb;v_id uuid;v_revision text;v_mapping text;
 v_account public.gl_chart_accounts%ROWTYPE;v_journal_count bigint;
BEGIN
 IF p_shop IS NULL OR p_through IS NULL OR
   NOT public.g17_chart_owner_authorized(p_shop)
 THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 IF p_through<DATE '2000-01-01' OR
    p_through>=(clock_timestamp() AT TIME ZONE 'Asia/Dhaka')::date
 THEN RAISE EXCEPTION 'G17_INVENTORY_COMPLETED_DAY_ONLY' USING ERRCODE='23514'; END IF;
 SELECT m.slots,m.revision::text INTO v_slots,v_mapping
 FROM public.gl_payment_mapping_revisions m WHERE m.shop_id=p_shop
 ORDER BY m.revision DESC LIMIT 1;
 IF v_slots IS NOT NULL AND v_slots ? 'INVENTORY_ASSET' AND
   jsonb_typeof(v_slots->'INVENTORY_ASSET')='object' AND
   COALESCE(v_slots->'INVENTORY_ASSET'->>'accountId' ~
    '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',false)
   AND COALESCE(v_slots->'INVENTORY_ASSET'->>'accountRevision' ~
    '^[1-9][0-9]{0,15}$',false)
 THEN
   v_id:=(v_slots->'INVENTORY_ASSET'->>'accountId')::uuid;
   v_revision:=v_slots->'INVENTORY_ASSET'->>'accountRevision';
 END IF;
 SELECT * INTO v_account FROM public.gl_chart_accounts a
 WHERE a.shop_id=p_shop AND a.id=v_id;
 account_id:=v_id;account_revision:=v_revision;
 mapping_revision:=v_mapping;has_mapping:=v_id IS NOT NULL;
 account_valid:=has_mapping AND v_account.id IS NOT NULL
  AND v_account.kind='ASSET' AND v_account.active
  AND v_account.revision::text=v_revision;
 journal_count:=NULL;audited_journal_count:=NULL;
 debit_minor:=NULL;credit_minor:=NULL;booked_asset_minor:=NULL;
 other_cogs_asset_accounts:=NULL;scan_overflow:=false;
 -- Report a bounded candidate only; do NOT truncate an unbounded ledger.
 SELECT count(*)::bigint INTO v_journal_count FROM (
    SELECT j.id FROM public.gl_journal_entries j
    WHERE j.shop_id=p_shop AND j.effective_day<=p_through
    LIMIT 10001
 ) bounded;
 IF v_journal_count>10000 THEN
   scan_overflow:=true;
   RETURN NEXT;RETURN;
 END IF;
 RETURN QUERY
 WITH journal_lines AS (
  SELECT j.id,j.source_kind,j.source_id,j.source_digest,
    l.item->>'accountId' AS line_account,l.item->>'lineId' AS line_id,
    l.item->>'side' AS side,(l.item->>'amountMinor')::numeric AS amount,
    EXISTS (SELECT 1 FROM public.gl_journal_source_audit a
      WHERE a.shop_id=p_shop AND a.journal_id=j.id AND
       a.source_kind=j.source_kind AND a.source_id=j.source_id
       AND a.source_digest=j.source_digest) AS audited
  FROM public.gl_journal_entries j
  CROSS JOIN LATERAL jsonb_array_elements(j.lines) AS l(item)
  WHERE j.shop_id=p_shop AND j.effective_day<=p_through
 ), filtered AS (
  SELECT * FROM journal_lines l WHERE l.line_account=v_id::text
 )
 SELECT v_id,v_revision,v_mapping,account_valid,has_mapping,
   count(DISTINCT f.id)::bigint,
   count(DISTINCT f.id) FILTER(WHERE f.audited)::bigint,
   COALESCE(sum(f.amount) FILTER(WHERE f.side='DEBIT'),0)::text,
   COALESCE(sum(f.amount) FILTER(WHERE f.side='CREDIT'),0)::text,
   (COALESCE(sum(f.amount) FILTER(WHERE f.side='DEBIT'),0)-
    COALESCE(sum(f.amount) FILTER(WHERE f.side='CREDIT'),0))::text,
   (SELECT count(DISTINCT x.id)::bigint FROM journal_lines x
    WHERE x.source_kind='SALE_COGS_VERIFIED' AND
      x.line_id='inventory-cost-outflow' AND
      (v_id IS NULL OR x.line_account<>v_id::text)),
   false
 FROM filtered f;
END $inventory_position$;
REVOKE ALL ON FUNCTION g17_inventory_asset_posted_position(uuid,date) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION g17_inventory_asset_posted_position(uuid,date) TO ozzyl_app;
