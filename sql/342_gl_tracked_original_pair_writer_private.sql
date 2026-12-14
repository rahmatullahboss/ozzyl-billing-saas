-- GL05AH: private Owner-role-only tracked original Invoice+COGS posting definitions.
-- No generic app execute grant, no API route, no automatic financial action.
-- Existing immediate journal readers unchanged; no generic app DML.
-- One fully-delivered simple PCS handover per line on the same physical day.
-- Requires separately installed GL05AD source guard on disposable PG18.

CREATE FUNCTION public.g17_post_tracked_invoice_engine(p_shop uuid,p_invoice uuid)
RETURNS TABLE(journal_id uuid,receipt_digest text,exact_replay boolean)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $post$
DECLARE
 v_invoice public.invoices%ROWTYPE;
 v_actor uuid;v_lines jsonb;v_count int;v_gross numeric;v_net numeric;v_tax numeric:=0;
 v_tax_snapshot public.invoice_tax_snapshots%ROWTYPE;
 v_map public.gl_payment_mapping_revisions%ROWTYPE;
 v_fiscal public.gl_fiscal_policies%ROWTYPE;
 v_account public.gl_chart_accounts%ROWTYPE;
 v_slot jsonb;v_raw jsonb:='[]'::jsonb;
 v_key text;v_kind text;v_line_id text;v_side text;v_value numeric;
 v_tax_raw jsonb;v_digest text;v_existing public.gl_journal_entries%ROWTYPE;
 v_created public.gl_journal_entries%ROWTYPE;
 v_tracked record;
BEGIN
 IF p_shop IS NULL OR p_invoice IS NULL OR NOT public.g17_chart_owner_authorized(p_shop) THEN
  RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501';
 END IF;
 SELECT s.user_id INTO v_actor FROM public.sessions s
  WHERE s.token_hash=encode(sha256(convert_to(NULLIF(current_setting('app.g17_bearer_token',true),''),'UTF8')),'hex')
    AND s.expires_at>clock_timestamp() LIMIT 1;
 IF v_actor IS NULL THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 -- Serializes exact source; journal unique key is the final database safeguard.
 PERFORM pg_advisory_xact_lock(hashtext('g17_invoice_source'),hashtext(p_shop::text||':'||p_invoice::text));
 SELECT * INTO v_invoice FROM public.invoices
  WHERE shop_id=p_shop AND id=p_invoice FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G17_INVOICE_SOURCE_NOT_FOUND' USING ERRCODE='23514'; END IF;
 IF v_invoice.status<>'POSTED' OR v_invoice.tracked_order IS DISTINCT FROM true
  OR v_invoice.voided_at IS NOT NULL OR v_invoice.total_minor IS NULL
  OR v_invoice.total_minor<=0 OR v_invoice.discount_minor IS NULL
  OR v_invoice.discount_minor<0 OR v_invoice.created_at IS NULL
  OR v_invoice.created_at>clock_timestamp()
 THEN RAISE EXCEPTION 'G17_INVOICE_LIFECYCLE_NOT_ELIGIBLE' USING ERRCODE='23514'; END IF;
 -- Return/void/exchange/correction flows require dedicated compensating
 -- accounting adapters. Never post the uncorrected original of such a source.
 IF EXISTS(SELECT 1 FROM public.refund_records r WHERE r.shop_id=p_shop AND r.invoice_id=p_invoice)
  OR EXISTS(SELECT 1 FROM public.invoice_order_returns r WHERE r.shop_id=p_shop AND r.invoice_id=p_invoice)
  OR EXISTS(SELECT 1 FROM public.invoice_order_partial_returns r WHERE r.shop_id=p_shop AND r.invoice_id=p_invoice)
  OR EXISTS(SELECT 1 FROM public.invoice_payments p WHERE p.shop_id=p_shop AND p.invoice_id=p_invoice
    AND (p.amount_minor<=0 OR p.g16_correction_source_payment_id IS NOT NULL
      OR p.g16_correction_paired_payment_id IS NOT NULL))
 THEN RAISE EXCEPTION 'G17_INVOICE_CORRECTION_NOT_SUPPORTED' USING ERRCODE='23514'; END IF;
 -- Payment rows are only checked for invoice source consistency here. They are
 -- NOT booked a second time, and manual/provider clearing is a separate event.
 IF v_invoice.paid_minor IS NULL OR v_invoice.paid_minor<0 OR
   v_invoice.paid_minor>v_invoice.total_minor OR
   (SELECT COALESCE(SUM(p.amount_minor::numeric),0) FROM public.invoice_payments p
    WHERE p.shop_id=p_shop AND p.invoice_id=p_invoice)<>v_invoice.paid_minor
 THEN RAISE EXCEPTION 'G17_INVOICE_PAYMENT_RECONCILIATION_FAILED' USING ERRCODE='23514'; END IF;
 SELECT count(*)::int,COALESCE(sum(l.total_minor::numeric),0),
   jsonb_agg(jsonb_build_array(l.id::text,l.total_minor::text) ORDER BY l.id)
   INTO v_count,v_gross,v_lines
 FROM (SELECT id,total_minor FROM public.invoice_lines
   WHERE shop_id=p_shop AND invoice_id=p_invoice ORDER BY id LIMIT 1001) l;
 IF v_count NOT BETWEEN 1 AND 1000 OR v_gross>9223372036854775807
   OR v_invoice.discount_minor>v_gross
 THEN RAISE EXCEPTION 'G17_INVOICE_LINES_NOT_ELIGIBLE' USING ERRCODE='23514'; END IF;
 v_net:=v_gross-v_invoice.discount_minor;
 IF v_net<=0 THEN RAISE EXCEPTION 'G17_INVOICE_NET_ZERO' USING ERRCODE='23514'; END IF;
 SELECT * INTO v_tax_snapshot FROM public.invoice_tax_snapshots t
  WHERE t.shop_id=p_shop AND t.invoice_id=p_invoice FOR SHARE;
 IF FOUND THEN
  IF v_tax_snapshot.subtotal_minor<>v_net OR
    v_tax_snapshot.total_minor<>v_invoice.total_minor OR
    v_tax_snapshot.calculation_mode<>'EXCLUSIVE' OR
    v_tax_snapshot.rate_bps NOT BETWEEN 0 AND 10000 OR
    v_tax_snapshot.policy_version<0 OR
    v_tax_snapshot.subtotal_minor+v_tax_snapshot.tax_minor<>v_tax_snapshot.total_minor OR
    floor((v_net*v_tax_snapshot.rate_bps+5000)/10000)<>v_tax_snapshot.tax_minor
  THEN RAISE EXCEPTION 'G17_INVOICE_TAX_SNAPSHOT_INVALID' USING ERRCODE='23514'; END IF;
  v_tax:=v_tax_snapshot.tax_minor;
  v_tax_raw:=jsonb_build_array(v_tax_snapshot.subtotal_minor::text,
    v_tax_snapshot.tax_minor::text,v_tax_snapshot.total_minor::text,
    v_tax_snapshot.policy_version::text,v_tax_snapshot.rate_bps,
    v_tax_snapshot.calculation_mode);
 ELSE v_tax_raw:='null'::jsonb;
 END IF;
 IF v_net+v_tax<>v_invoice.total_minor
 THEN RAISE EXCEPTION 'G17_INVOICE_TOTAL_NOT_RECONCILED' USING ERRCODE='23514'; END IF;
 -- The guarded physical source has been verified without mutable WAC.
 SELECT * INTO v_tracked FROM public.g17_tracked_original_source_snapshot(p_shop,p_invoice);
 IF v_tracked.source_snapshot IS NULL OR v_tracked.cost_minor<=0
 THEN RAISE EXCEPTION 'G17_TRACKED_PHYSICAL_SOURCE_UNVERIFIED' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM public.gl_journal_entries j
   WHERE j.shop_id=p_shop AND j.source_id=p_invoice::text AND j.source_kind='INVOICE_ISSUED')
 THEN RAISE EXCEPTION 'G17_DUPLICATE_ORIGINAL_INVOICE_KIND' USING ERRCODE='40001'; END IF;
 -- DB-owned source digest: canonical source identity remains invoice UUID; payload
 -- changes under the same identity conflict instead of creating second journals.
 v_digest:=encode(sha256(convert_to(jsonb_build_array('GL_DB_TRACKED_INVOICE_ISSUE_V1',
   p_shop::text,p_invoice::text,
   to_char(v_invoice.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
   v_invoice.total_minor::text,v_invoice.discount_minor::text,v_lines,v_tax_raw,
   v_tracked.effective_day::text,v_tracked.source_snapshot)::text,'UTF8')),'hex');
 SELECT * INTO v_existing FROM public.gl_journal_entries
  WHERE shop_id=p_shop AND source_kind='TRACKED_INVOICE_ISSUED' AND source_id=p_invoice::text;
 IF FOUND THEN
   IF v_existing.source_digest<>v_digest OR NOT EXISTS(
      SELECT 1 FROM public.gl_journal_source_audit a
       WHERE a.shop_id=p_shop AND a.journal_id=v_existing.id
        AND a.source_kind='TRACKED_INVOICE_ISSUED' AND a.source_id=p_invoice::text
        AND a.source_digest=v_digest)
    THEN RAISE EXCEPTION 'G17_JOURNAL_SOURCE_CONFLICT' USING ERRCODE='40001'; END IF;
   journal_id:=v_existing.id;receipt_digest:=v_existing.receipt_digest;exact_replay:=true;
   RETURN NEXT;RETURN;
 END IF;
 SELECT * INTO v_map FROM public.gl_payment_mapping_revisions
   WHERE shop_id=p_shop ORDER BY revision DESC LIMIT 1 FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G17_JOURNAL_MAPPING_MISSING' USING ERRCODE='40001'; END IF;
 SELECT * INTO v_fiscal FROM public.gl_fiscal_policies WHERE shop_id=p_shop FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G17_JOURNAL_FISCAL_MISSING' USING ERRCODE='40001'; END IF;
 -- Validate all selected account slots while building canonical lines. The
 -- GL257 journal trigger independently locks and revalidates every line.
 FOR v_key,v_kind,v_line_id,v_side,v_value IN
   SELECT 'RECEIVABLE','ASSET','receivable','DEBIT',v_invoice.total_minor::numeric
   UNION ALL SELECT 'SALES_REVENUE','REVENUE','revenue','CREDIT',v_net
   UNION ALL SELECT 'SALES_TAX_PAYABLE','LIABILITY','sales-tax','CREDIT',v_tax WHERE v_tax>0
 LOOP
   v_slot:=v_map.slots->v_key;
   IF v_slot IS NULL OR jsonb_typeof(v_slot)<>'object' OR
     jsonb_typeof(v_slot->'accountId')<>'string' OR
     jsonb_typeof(v_slot->'accountRevision')<>'string' OR
     NOT COALESCE(v_slot->>'accountId' ~ '^[0-9a-f-]{36}$',false) OR
     NOT COALESCE(v_slot->>'accountRevision' ~ '^[1-9][0-9]{0,15}$',false)
   THEN RAISE EXCEPTION 'G17_JOURNAL_REQUIRED_MAPPING_MISSING' USING ERRCODE='40001'; END IF;
   SELECT * INTO v_account FROM public.gl_chart_accounts
    WHERE shop_id=p_shop AND id=(v_slot->>'accountId')::uuid FOR SHARE;
   IF NOT FOUND OR NOT v_account.active OR v_account.kind<>v_kind OR
     v_account.revision::text<>v_slot->>'accountRevision'
   THEN RAISE EXCEPTION 'G17_JOURNAL_ACCOUNT_MISMATCH' USING ERRCODE='40001'; END IF;
   v_raw:=v_raw||jsonb_build_array(jsonb_build_object(
     'lineId',v_line_id,'accountId',v_account.id::text,
     'accountRevision',v_account.revision::text,'side',v_side,
     'amountMinor',v_value::bigint::text));
 END LOOP;
 -- The GL260 period guard rejects absence/closed status, and the GL257
 -- validator rejects imbalance/stale chart/fiscal/revision. Exact source-only.
 INSERT INTO public.gl_journal_entries(shop_id,id,effective_day,source_kind,source_id,
  source_digest,fiscal_revision,mapping_revision,reverses_id,lines,
  debit_minor,credit_minor,receipt_digest)
 VALUES(p_shop,gen_random_uuid(),
  v_tracked.effective_day,
  'TRACKED_INVOICE_ISSUED',p_invoice::text,v_digest,v_fiscal.revision,v_map.revision,NULL,
  v_raw,1,1,repeat('0',64)) RETURNING * INTO v_created;
 INSERT INTO public.gl_journal_source_audit(shop_id,journal_id,source_kind,
  source_id,source_digest,actor_id)
 VALUES(p_shop,v_created.id,'TRACKED_INVOICE_ISSUED',p_invoice::text,v_digest,v_actor);
 journal_id:=v_created.id;receipt_digest:=v_created.receipt_digest;exact_replay:=false;
 RETURN NEXT;
END $post$;
-- A future source-complete release may grant EXECUTE only after correction and
-- reconciliation handlers are connected. This version is migration-owner ONLY.
REVOKE ALL ON FUNCTION public.g17_post_tracked_invoice_engine(uuid,uuid) FROM PUBLIC,ozzyl_app;


CREATE FUNCTION public.g17_post_tracked_cogs_engine(p_shop uuid,p_invoice uuid)
RETURNS TABLE(journal_id uuid,receipt_digest text,exact_replay boolean)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $cogs$
DECLARE
 v_actor uuid; v_invoice public.invoices%ROWTYPE;
 v_issue public.gl_journal_entries%ROWTYPE;v_issue_receipt record;v_tracked record;
 v_map public.gl_payment_mapping_revisions%ROWTYPE;
 v_fiscal public.gl_fiscal_policies%ROWTYPE;v_account public.gl_chart_accounts%ROWTYPE;
 v_existing public.gl_journal_entries%ROWTYPE;v_created public.gl_journal_entries%ROWTYPE;
 v_slot jsonb;v_lines jsonb:='[]'::jsonb;
 v_digest text;v_key text;v_kind text;v_side text;v_line_id text;
 v_day date;v_cost numeric;
BEGIN
 IF p_shop IS NULL OR p_invoice IS NULL OR NOT public.g17_chart_owner_authorized(p_shop)
 THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 SELECT s.user_id INTO v_actor FROM public.sessions s
 WHERE s.token_hash=encode(sha256(convert_to(NULLIF(current_setting('app.g17_bearer_token',true),''),'UTF8')),'hex')
  AND s.expires_at>clock_timestamp() LIMIT 1;
 IF v_actor IS NULL THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('g17_tracked_invoice_cogs'),hashtext(p_shop::text||':'||p_invoice::text));
 SELECT * INTO v_invoice FROM public.invoices WHERE shop_id=p_shop AND id=p_invoice FOR SHARE;
 IF NOT FOUND OR v_invoice.status<>'POSTED' OR v_invoice.tracked_order IS DISTINCT FROM true
  OR v_invoice.voided_at IS NOT NULL
 THEN RAISE EXCEPTION 'G17_TRACKED_COGS_INVOICE_INELIGIBLE' USING ERRCODE='23514'; END IF;
 SELECT * INTO v_tracked FROM public.g17_tracked_original_source_snapshot(p_shop,p_invoice);
 v_day:=v_tracked.effective_day;v_cost:=v_tracked.cost_minor::numeric;
 IF v_cost IS NULL OR v_cost<=0 OR v_cost>9223372036854775807
 THEN RAISE EXCEPTION 'G17_TRACKED_COGS_INVALID_COST' USING ERRCODE='23514'; END IF;
 SELECT * INTO v_issue FROM public.gl_journal_entries
 WHERE shop_id=p_shop AND source_kind='TRACKED_INVOICE_ISSUED' AND source_id=p_invoice::text;
 IF NOT FOUND OR v_issue.reverses_id IS NOT NULL OR v_issue.effective_day<>v_day OR
    NOT EXISTS(SELECT 1 FROM public.gl_journal_source_audit a WHERE
     a.shop_id=p_shop AND a.journal_id=v_issue.id
     AND a.source_kind='TRACKED_INVOICE_ISSUED'
     AND a.source_id=p_invoice::text AND a.source_digest=v_issue.source_digest)
 THEN RAISE EXCEPTION 'G17_TRACKED_COGS_ORIGINAL_INVOICE_REQUIRED' USING ERRCODE='40001'; END IF;
 SELECT * INTO v_issue_receipt FROM public.g17_post_tracked_invoice_engine(p_shop,p_invoice);
 IF v_issue_receipt.journal_id IS DISTINCT FROM v_issue.id OR
  v_issue_receipt.receipt_digest IS DISTINCT FROM v_issue.receipt_digest OR
  v_issue_receipt.exact_replay IS DISTINCT FROM true
 THEN RAISE EXCEPTION 'G17_TRACKED_COGS_INVOICE_RECEIPT_DRIFT' USING ERRCODE='40001'; END IF;
 IF EXISTS(SELECT 1 FROM public.gl_journal_entries j WHERE j.shop_id=p_shop AND
  j.source_id=p_invoice::text AND j.source_kind='SALE_COGS_VERIFIED')
 THEN RAISE EXCEPTION 'G17_DUPLICATE_ORIGINAL_COGS_KIND' USING ERRCODE='40001'; END IF;
 v_digest:=encode(sha256(convert_to(jsonb_build_array('GL_DB_TRACKED_COGS_V1',
   p_shop::text,p_invoice::text,v_issue.receipt_digest,v_cost::bigint::text,
   v_tracked.source_snapshot)::text,'UTF8')),'hex');
 SELECT * INTO v_existing FROM public.gl_journal_entries
 WHERE shop_id=p_shop AND source_kind='TRACKED_SALE_COGS_VERIFIED' AND source_id=p_invoice::text;
 IF FOUND THEN
  IF v_existing.source_digest<>v_digest OR v_existing.debit_minor<>v_cost
   OR NOT EXISTS(SELECT 1 FROM public.gl_journal_source_audit a WHERE
    a.shop_id=p_shop AND a.journal_id=v_existing.id
    AND a.source_kind='TRACKED_SALE_COGS_VERIFIED'
    AND a.source_id=p_invoice::text AND a.source_digest=v_digest)
  THEN RAISE EXCEPTION 'G17_TRACKED_COGS_SOURCE_DIGEST_CONFLICT' USING ERRCODE='40001'; END IF;
  journal_id:=v_existing.id;receipt_digest:=v_existing.receipt_digest;exact_replay:=true;
  RETURN NEXT;RETURN;
 END IF;
 SELECT * INTO v_map FROM public.gl_payment_mapping_revisions
  WHERE shop_id=p_shop ORDER BY revision DESC LIMIT 1 FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G17_COGS_MAPPING_REQUIRED' USING ERRCODE='40001'; END IF;
 SELECT * INTO v_fiscal FROM public.gl_fiscal_policies
  WHERE shop_id=p_shop FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G17_COGS_FISCAL_REQUIRED' USING ERRCODE='40001'; END IF;
 FOR v_key,v_kind,v_line_id,v_side IN
  SELECT 'COGS_EXPENSE','EXPENSE','original-cogs-expense','DEBIT'
  UNION ALL SELECT 'INVENTORY_ASSET','ASSET','inventory-cost-outflow','CREDIT'
 LOOP
  v_slot:=v_map.slots->v_key;
  IF v_slot IS NULL OR jsonb_typeof(v_slot)<>'object' OR
   jsonb_typeof(v_slot->'accountId')<>'string' OR
   jsonb_typeof(v_slot->'accountRevision')<>'string' OR
   NOT COALESCE(v_slot->>'accountId' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',false) OR
   NOT COALESCE(v_slot->>'accountRevision' ~ '^[1-9][0-9]{0,15}$',false)
  THEN RAISE EXCEPTION 'G17_COGS_MAPPING_SLOT_MISSING' USING ERRCODE='40001'; END IF;
  SELECT * INTO v_account FROM public.gl_chart_accounts
   WHERE shop_id=p_shop AND id=(v_slot->>'accountId')::uuid FOR SHARE;
  IF NOT FOUND OR NOT v_account.active OR v_account.kind<>v_kind OR
   v_account.revision::text<>v_slot->>'accountRevision'
  THEN RAISE EXCEPTION 'G17_COGS_ACCOUNT_MAPPING_STALE' USING ERRCODE='40001'; END IF;
  v_lines:=v_lines||jsonb_build_array(jsonb_build_object(
   'lineId',v_line_id,'accountId',v_account.id::text,
   'accountRevision',v_account.revision::text,'side',v_side,
   'amountMinor',v_cost::bigint::text));
 END LOOP;
 IF (v_map.slots->'COGS_EXPENSE'->>'accountId')=
    (v_map.slots->'INVENTORY_ASSET'->>'accountId')
 THEN RAISE EXCEPTION 'G17_COGS_MAPPING_ALIAS' USING ERRCODE='40001'; END IF;
 INSERT INTO public.gl_journal_entries(shop_id,id,effective_day,source_kind,source_id,
  source_digest,fiscal_revision,mapping_revision,reverses_id,lines,
  debit_minor,credit_minor,receipt_digest)
 VALUES(p_shop,gen_random_uuid(),v_day,'TRACKED_SALE_COGS_VERIFIED',p_invoice::text,
  v_digest,v_fiscal.revision,v_map.revision,NULL,v_lines,1,1,repeat('0',64))
 RETURNING * INTO v_created;
 INSERT INTO public.gl_journal_source_audit(shop_id,journal_id,source_kind,source_id,source_digest,actor_id)
 VALUES(p_shop,v_created.id,'TRACKED_SALE_COGS_VERIFIED',p_invoice::text,v_digest,v_actor);
 journal_id:=v_created.id;receipt_digest:=v_created.receipt_digest;exact_replay:=false;
 RETURN NEXT;
END $cogs$;
REVOKE ALL ON FUNCTION public.g17_post_tracked_cogs_engine(uuid,uuid) FROM PUBLIC,ozzyl_app;

-- GL05AD owner-only entrypoint. Function calls are one PostgreSQL statement:
-- partial failure rolls back both journal INSERTs and audit receipts.
CREATE FUNCTION public.g17_post_tracked_original_pair_engine(p_shop uuid,p_invoice uuid)
 RETURNS TABLE(invoice_journal_id uuid,invoice_receipt_digest text,
  cogs_journal_id uuid,cogs_receipt_digest text,exact_replay boolean)
 LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $pair$
DECLARE
 v_issue record;v_cogs record;
BEGIN
 IF p_shop IS NULL OR p_invoice IS NULL OR
  NOT public.g17_chart_owner_authorized(p_shop)
 THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('g17_tracked_original_pair'),
  hashtext(p_shop::text||':'||p_invoice::text));
 SELECT * INTO v_issue FROM public.g17_post_tracked_invoice_engine(p_shop,p_invoice);
 IF v_issue.journal_id IS NULL OR v_issue.receipt_digest IS NULL
 THEN RAISE EXCEPTION 'G17_TRACKED_INVOICE_RECEIPT_UNVERIFIED' USING ERRCODE='40001'; END IF;
 SELECT * INTO v_cogs FROM public.g17_post_tracked_cogs_engine(p_shop,p_invoice);
 IF v_cogs.journal_id IS NULL OR v_cogs.receipt_digest IS NULL OR
  v_cogs.exact_replay IS DISTINCT FROM v_issue.exact_replay
 THEN RAISE EXCEPTION 'G17_TRACKED_ATOMIC_PAIR_INCOMPLETE' USING ERRCODE='40001'; END IF;
 IF (SELECT count(*) FROM public.gl_journal_entries j
  JOIN public.gl_journal_source_audit a
   ON a.shop_id=j.shop_id AND a.journal_id=j.id
   AND a.source_kind=j.source_kind AND a.source_id=j.source_id
   AND a.source_digest=j.source_digest
  WHERE j.shop_id=p_shop AND j.source_id=p_invoice::text
   AND j.source_kind IN('TRACKED_INVOICE_ISSUED','TRACKED_SALE_COGS_VERIFIED'))<>2
 THEN RAISE EXCEPTION 'G17_TRACKED_ATOMIC_PAIR_AUDIT_INCOMPLETE' USING ERRCODE='40001'; END IF;
 invoice_journal_id:=v_issue.journal_id;
 invoice_receipt_digest:=v_issue.receipt_digest;
 cogs_journal_id:=v_cogs.journal_id;
 cogs_receipt_digest:=v_cogs.receipt_digest;
 exact_replay:=v_issue.exact_replay;
 RETURN NEXT;
END $pair$;
REVOKE ALL ON FUNCTION public.g17_post_tracked_original_pair_engine(uuid,uuid)
 FROM PUBLIC,ozzyl_app;
