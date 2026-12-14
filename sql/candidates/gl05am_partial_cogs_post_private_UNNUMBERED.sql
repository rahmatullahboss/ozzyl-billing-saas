-- GL05AM candidate: source-locked partial physical COGS restoration journal.
-- PRIVATE migration-owner execution only. Not registered in canonical manifest.
-- No app route, automatic trigger, grants or refund/AR/tax/settlement mutation.
-- The physical witness GL05AL must be independently proven in the same tx.
CREATE FUNCTION public.g17_post_tracked_partial_cogs_engine(
 p_shop uuid,p_invoice uuid,p_document uuid)
 RETURNS TABLE(journal_id uuid,receipt_digest text,exact_replay boolean)
 LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public
 AS $post$
DECLARE
 v_actor uuid;v_physical record;v_other record;
 v_original public.gl_journal_entries%ROWTYPE;
 v_existing public.gl_journal_entries%ROWTYPE;
 v_created public.gl_journal_entries%ROWTYPE;
 v_prior public.gl_journal_entries%ROWTYPE;
 v_map public.gl_payment_mapping_revisions%ROWTYPE;
 v_fiscal public.gl_fiscal_policies%ROWTYPE;
 v_inventory public.gl_chart_accounts%ROWTYPE;
 v_cogs public.gl_chart_accounts%ROWTYPE;
 v_original_inventory text;v_original_cogs text;
 v_inventory_slot jsonb;v_cogs_slot jsonb;
 v_lines jsonb;v_total numeric:=0;v_count int:=0;
 v_doc_count int;v_money_credit numeric;v_money_refund numeric;
 v_invoice_total numeric;v_invoice_paid numeric;
BEGIN
 IF p_shop IS NULL OR p_invoice IS NULL OR p_document IS NULL
    OR NOT public.g17_chart_owner_authorized(p_shop)
 THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 SELECT s.user_id INTO v_actor FROM public.sessions s
  WHERE s.token_hash=encode(sha256(convert_to(
   NULLIF(current_setting('app.g17_bearer_token',true),''),'UTF8')),'hex')
  AND s.expires_at>clock_timestamp() LIMIT 1;
 IF v_actor IS NULL THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 SELECT * INTO v_physical FROM public.g17_lock_partial_return_physical_source(p_shop,p_invoice,p_document);
 IF v_physical.document_id IS DISTINCT FROM p_document OR v_physical.restored_cost_minor<=0
 THEN RAISE EXCEPTION 'G17_PARTIAL_DOCUMENT_PHYSICAL_UNVERIFIED' USING ERRCODE='23514'; END IF;
 -- Strict bounded scope for this first private writer. No unbounded audit fanout.
 SELECT count(*)::int INTO v_doc_count FROM (
  SELECT 1 FROM public.invoice_order_partial_returns
   WHERE shop_id=p_shop AND invoice_id=p_invoice LIMIT 51) x;
 IF v_doc_count NOT BETWEEN 1 AND 50
 THEN RAISE EXCEPTION 'G17_PARTIAL_JOURNAL_DOCUMENT_LIMIT' USING ERRCODE='23514'; END IF;
 -- Credit and refund are recorded documents only, not independent settlement.
 -- Refuse to make even a physical COGS entry when source money is inconsistent.
 SELECT i.total_minor,i.paid_minor INTO v_invoice_total,v_invoice_paid
  FROM public.invoices i WHERE i.shop_id=p_shop AND i.id=p_invoice;
 SELECT COALESCE(sum(d.credit_minor::numeric),0),
   COALESCE(sum(d.refund_minor::numeric),0)
 INTO v_money_credit,v_money_refund
 FROM public.invoice_order_partial_returns d
 WHERE d.shop_id=p_shop AND d.invoice_id=p_invoice;
 IF v_money_credit<=0 OR v_money_credit>v_invoice_total
  OR v_money_refund>v_invoice_paid
  OR EXISTS(SELECT 1 FROM public.invoice_order_partial_returns d
     WHERE d.shop_id=p_shop AND d.invoice_id=p_invoice AND (
       d.credit_minor<=0 OR d.refund_minor<0 OR d.refund_minor>d.credit_minor
       OR d.recorded_only IS DISTINCT FROM true
       OR COALESCE((SELECT sum(q.credit_minor::numeric) FROM public.invoice_order_partial_return_lines q
          WHERE q.shop_id=d.shop_id AND q.invoice_id=d.invoice_id
           AND q.partial_return_id=d.id),0)<>d.credit_minor
       OR (SELECT count(*) FROM public.refund_records f
          WHERE f.shop_id=d.shop_id AND f.invoice_id=d.invoice_id
           AND f.partial_return_id=d.id)<>CASE WHEN d.refund_minor>0 THEN 1 ELSE 0 END
       OR (d.refund_minor>0 AND NOT EXISTS(SELECT 1 FROM public.refund_records f
          WHERE f.shop_id=d.shop_id AND f.invoice_id=d.invoice_id
           AND f.partial_return_id=d.id AND f.amount_minor=d.refund_minor
           AND f.recorded_only IS TRUE
           AND f.recorded_at>=d.recorded_at
           AND f.method IN('CASH','MANUAL_BANK','MANUAL_MOBILE'))))
     )
  OR EXISTS(SELECT 1 FROM public.refund_records f
     WHERE f.shop_id=p_shop AND f.invoice_id=p_invoice AND (
       f.partial_return_id IS NULL OR NOT EXISTS(
         SELECT 1 FROM public.invoice_order_partial_returns d
          WHERE d.shop_id=f.shop_id AND d.invoice_id=f.invoice_id
           AND d.id=f.partial_return_id)))
 THEN RAISE EXCEPTION 'G17_PARTIAL_MONEY_SOURCE_UNVERIFIED' USING ERRCODE='23514'; END IF;
 SELECT * INTO v_original FROM public.gl_journal_entries j
   WHERE j.shop_id=p_shop AND j.id=v_physical.original_cogs_journal_id FOR SHARE;
 IF NOT FOUND OR v_original.source_kind<>'TRACKED_SALE_COGS_VERIFIED'
   OR v_original.source_id<>p_invoice::text OR v_original.reverses_id IS NOT NULL
   OR v_original.effective_day>v_physical.effective_day
   OR v_original.debit_minor<v_physical.restored_cost_minor
 THEN RAISE EXCEPTION 'G17_PARTIAL_JOURNAL_ORIGINAL_UNVERIFIED' USING ERRCODE='40001'; END IF;
 SELECT l->>'accountId' INTO v_original_inventory
   FROM jsonb_array_elements(v_original.lines) l
   WHERE l->>'lineId'='inventory-cost-outflow' AND l->>'side'='CREDIT' AND l->>'accountKind'='ASSET';
 SELECT l->>'accountId' INTO v_original_cogs
   FROM jsonb_array_elements(v_original.lines) l
   WHERE l->>'lineId'='original-cogs-expense' AND l->>'side'='DEBIT' AND l->>'accountKind'='EXPENSE';
 IF v_original_inventory IS NULL OR v_original_cogs IS NULL
  OR v_original_inventory=v_original_cogs
 THEN RAISE EXCEPTION 'G17_PARTIAL_ORIGINAL_ACCOUNT_SPLIT_UNVERIFIED' USING ERRCODE='40001'; END IF;
 SELECT * INTO v_map FROM public.gl_payment_mapping_revisions
  WHERE shop_id=p_shop ORDER BY revision DESC LIMIT 1 FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G17_PARTIAL_MAPPING_REQUIRED' USING ERRCODE='40001'; END IF;
 v_inventory_slot:=v_map.slots->'INVENTORY_ASSET';
 v_cogs_slot:=v_map.slots->'COGS_EXPENSE';
 IF jsonb_typeof(v_inventory_slot) IS DISTINCT FROM 'object'
   OR jsonb_typeof(v_cogs_slot) IS DISTINCT FROM 'object'
   OR (v_inventory_slot->>'accountId') IS DISTINCT FROM v_original_inventory
   OR (v_cogs_slot->>'accountId') IS DISTINCT FROM v_original_cogs
   OR NOT COALESCE((v_inventory_slot->>'accountRevision') ~ '^[1-9][0-9]{0,15}$',false)
   OR NOT COALESCE((v_cogs_slot->>'accountRevision') ~ '^[1-9][0-9]{0,15}$',false)
 THEN RAISE EXCEPTION 'G17_PARTIAL_ACCOUNT_MAPPING_CHANGED' USING ERRCODE='40001'; END IF;
 SELECT * INTO v_inventory FROM public.gl_chart_accounts a
  WHERE a.shop_id=p_shop AND a.id=(v_inventory_slot->>'accountId')::uuid FOR SHARE;
 SELECT * INTO v_cogs FROM public.gl_chart_accounts a
  WHERE a.shop_id=p_shop AND a.id=(v_cogs_slot->>'accountId')::uuid FOR SHARE;
 IF v_inventory.id IS NULL OR v_inventory.active IS DISTINCT FROM true
   OR v_inventory.kind IS DISTINCT FROM 'ASSET'
   OR v_inventory.revision::text IS DISTINCT FROM v_inventory_slot->>'accountRevision'
   OR v_cogs.id IS NULL OR v_cogs.active IS DISTINCT FROM true
   OR v_cogs.kind IS DISTINCT FROM 'EXPENSE'
   OR v_cogs.revision::text IS DISTINCT FROM v_cogs_slot->>'accountRevision'
 THEN RAISE EXCEPTION 'G17_PARTIAL_ACCOUNTS_STALE' USING ERRCODE='40001'; END IF;
 SELECT * INTO v_fiscal FROM public.gl_fiscal_policies
  WHERE shop_id=p_shop FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G17_PARTIAL_FISCAL_REQUIRED' USING ERRCODE='40001'; END IF;
 -- Explicitly check period; DB GL260 also checks it on the INSERT.
 IF NOT EXISTS(SELECT 1 FROM public.gl_accounting_periods p WHERE p.shop_id=p_shop
    AND p.period_start=date_trunc('month',v_physical.effective_day::timestamp)::date
    AND p.status='OPEN')
 THEN RAISE EXCEPTION 'G17_PARTIAL_PERIOD_CLOSED' USING ERRCODE='40001'; END IF;
 v_lines:=jsonb_build_array(
  jsonb_build_object('lineId','partial-inventory-restock','accountId',v_inventory.id::text,
   'accountRevision',v_inventory.revision::text,'side','DEBIT',
   'amountMinor',v_physical.restored_cost_minor::text),
  jsonb_build_object('lineId','partial-cogs-release','accountId',v_cogs.id::text,
   'accountRevision',v_cogs.revision::text,'side','CREDIT',
   'amountMinor',v_physical.restored_cost_minor::text));
 -- Validate EVERY previous journal against current physical evidence. A later
 -- return cannot silently change the earlier cost allocation or custody digest.
 FOR v_prior IN SELECT j.* FROM public.gl_journal_entries j
    JOIN public.invoice_order_partial_returns d
     ON d.shop_id=j.shop_id AND d.id::text=j.source_id AND d.invoice_id=p_invoice
    WHERE j.shop_id=p_shop AND j.source_kind='TRACKED_PARTIAL_COGS_RESTORED'
    ORDER BY j.source_id LIMIT 51
 LOOP
  v_count:=v_count+1;
  IF v_count>50 OR v_prior.reverses_id IS NOT NULL
    OR (SELECT count(*) FROM public.gl_journal_source_audit a WHERE
     a.shop_id=p_shop AND a.journal_id=v_prior.id
     AND a.source_kind=v_prior.source_kind AND a.source_id=v_prior.source_id
     AND a.source_digest=v_prior.source_digest)<>1
    OR v_prior.receipt_digest IS DISTINCT FROM encode(sha256(convert_to(
      jsonb_build_array('GL_DB_RECEIPT_V1',v_prior.shop_id::text,
       v_prior.source_kind,v_prior.source_id,v_prior.source_digest,
       to_char(v_prior.effective_day,'YYYY-MM-DD'),
       v_prior.fiscal_revision::text,v_prior.mapping_revision::text,
       v_prior.reverses_id::text,v_prior.lines)::text,'UTF8')),'hex')
    OR jsonb_array_length(v_prior.lines)<>2
    OR (SELECT count(*) FROM jsonb_array_elements(v_prior.lines) l
      WHERE (l->>'lineId'='partial-inventory-restock'
       AND l->>'accountId'=v_inventory.id::text
       AND l->>'side'='DEBIT'
       AND l->>'accountKind'='ASSET'
       AND l->>'amountMinor'=v_prior.debit_minor::text)
       OR (l->>'lineId'='partial-cogs-release'
       AND l->>'accountId'=v_cogs.id::text
       AND l->>'side'='CREDIT'
       AND l->>'accountKind'='EXPENSE'
       AND l->>'amountMinor'=v_prior.credit_minor::text))<>2
  THEN RAISE EXCEPTION 'G17_PARTIAL_PRIOR_JOURNAL_INVALID' USING ERRCODE='40001'; END IF;
  SELECT * INTO v_other FROM public.g17_lock_partial_return_physical_source(p_shop,p_invoice,v_prior.source_id::uuid);
  IF v_other.source_digest IS DISTINCT FROM v_prior.source_digest
   OR v_other.restored_cost_minor IS DISTINCT FROM v_prior.debit_minor
   OR v_other.effective_day IS DISTINCT FROM v_prior.effective_day
   OR v_prior.credit_minor IS DISTINCT FROM v_prior.debit_minor
  THEN RAISE EXCEPTION 'G17_PARTIAL_PRIOR_SOURCE_DRIFT' USING ERRCODE='40001'; END IF;
  v_total:=v_total+v_prior.debit_minor;
  IF v_prior.source_id=p_document::text THEN v_existing:=v_prior; END IF;
 END LOOP;
 IF v_existing.id IS NOT NULL THEN
  IF v_existing.source_digest IS DISTINCT FROM v_physical.source_digest
   OR v_existing.debit_minor IS DISTINCT FROM v_physical.restored_cost_minor
   OR jsonb_array_length(v_existing.lines)<>2
   OR (SELECT count(*) FROM jsonb_array_elements(v_existing.lines) l
       WHERE (l->>'lineId'='partial-inventory-restock' AND l->>'side'='DEBIT'
          AND l->>'accountId'=v_inventory.id::text AND l->>'amountMinor'=v_physical.restored_cost_minor::text)
         OR (l->>'lineId'='partial-cogs-release' AND l->>'side'='CREDIT'
          AND l->>'accountId'=v_cogs.id::text AND l->>'amountMinor'=v_physical.restored_cost_minor::text))<>2
   OR v_total>v_original.debit_minor
  THEN RAISE EXCEPTION 'G17_PARTIAL_JOURNAL_EXACT_REPLAY_CONFLICT' USING ERRCODE='40001'; END IF;
  journal_id:=v_existing.id;receipt_digest:=v_existing.receipt_digest;
  exact_replay:=true;RETURN NEXT;RETURN;
 END IF;
 IF v_total+v_physical.restored_cost_minor>v_original.debit_minor
 THEN RAISE EXCEPTION 'G17_PARTIAL_JOURNAL_ORIGINAL_COST_CEILING' USING ERRCODE='40001'; END IF;
 IF EXISTS(SELECT 1 FROM public.gl_journal_entries j
   WHERE j.shop_id=p_shop AND j.source_kind='TRACKED_PARTIAL_COGS_RESTORED'
    AND j.source_id=p_document::text)
 THEN RAISE EXCEPTION 'G17_PARTIAL_JOURNAL_DUPLICATE' USING ERRCODE='40001'; END IF;
 IF NOT public.g17_chart_owner_authorized(p_shop)
 THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 INSERT INTO public.gl_journal_entries(shop_id,id,effective_day,source_kind,source_id,
  source_digest,fiscal_revision,mapping_revision,reverses_id,lines,debit_minor,credit_minor,receipt_digest)
 VALUES(p_shop,gen_random_uuid(),v_physical.effective_day,
  'TRACKED_PARTIAL_COGS_RESTORED',p_document::text,
  v_physical.source_digest,v_fiscal.revision,v_map.revision,NULL,v_lines,
  1,1,repeat('0',64)) RETURNING * INTO v_created;
 INSERT INTO public.gl_journal_source_audit(shop_id,journal_id,source_kind,source_id,source_digest,actor_id)
 VALUES(p_shop,v_created.id,'TRACKED_PARTIAL_COGS_RESTORED',p_document::text,v_physical.source_digest,v_actor);
 journal_id:=v_created.id;receipt_digest:=v_created.receipt_digest;
 exact_replay:=false;RETURN NEXT;
END $post$;
REVOKE ALL ON FUNCTION public.g17_post_tracked_partial_cogs_engine(uuid,uuid,uuid) FROM PUBLIC,ozzyl_app;
