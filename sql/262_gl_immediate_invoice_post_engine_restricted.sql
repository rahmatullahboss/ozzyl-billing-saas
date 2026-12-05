-- GL262: restricted source-locked immediate invoice journal engine.
-- SECURITY DEFINER callable only by migration owner; NO app execution grant,
-- NO route, NO automatic posting, NO touch of merchant transactions on migration.
-- This is engineering acceptance for source-linked posting, not a complete GL.
CREATE TABLE gl_journal_source_audit (
 shop_id uuid NOT NULL REFERENCES shops(id),
 journal_id uuid NOT NULL,
 source_kind text NOT NULL,
 source_id text NOT NULL,
 source_digest text NOT NULL CHECK(source_digest ~ '^[0-9a-f]{64}$'),
 actor_id uuid NOT NULL REFERENCES users(id),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(shop_id,journal_id),
 UNIQUE(shop_id,source_kind,source_id),
 FOREIGN KEY(shop_id,journal_id) REFERENCES gl_journal_entries(shop_id,id)
);
ALTER TABLE gl_journal_source_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE gl_journal_source_audit FORCE ROW LEVEL SECURITY;
CREATE POLICY gl_journal_source_audit_owner ON gl_journal_source_audit FOR ALL TO ozzyl_owner
 USING(public.g17_chart_owner_authorized(shop_id))
 WITH CHECK(public.g17_chart_owner_authorized(shop_id));
REVOKE ALL ON gl_journal_source_audit FROM PUBLIC,ozzyl_app;
CREATE TRIGGER gl_journal_source_audit_immutable BEFORE UPDATE OR DELETE ON gl_journal_source_audit
 FOR EACH ROW EXECUTE FUNCTION public.g17_journal_immutable();
CREATE TRIGGER gl_journal_source_audit_no_truncate BEFORE TRUNCATE ON gl_journal_source_audit
 FOR EACH STATEMENT EXECUTE FUNCTION public.g17_journal_immutable();

CREATE FUNCTION g17_post_immediate_invoice_engine(p_shop uuid,p_invoice uuid)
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
 IF v_invoice.status<>'POSTED' OR v_invoice.tracked_order IS DISTINCT FROM false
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
 -- DB-owned source digest: canonical source identity remains invoice UUID; payload
 -- changes under the same identity conflict instead of creating second journals.
 v_digest:=encode(sha256(convert_to(jsonb_build_array('GL_DB_INVOICE_ISSUE_V1',
   p_shop::text,p_invoice::text,
   to_char(v_invoice.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
   v_invoice.total_minor::text,v_invoice.discount_minor::text,v_lines,v_tax_raw)::text,'UTF8')),'hex');
 SELECT * INTO v_existing FROM public.gl_journal_entries
  WHERE shop_id=p_shop AND source_kind='INVOICE_ISSUED' AND source_id=p_invoice::text;
 IF FOUND THEN
   IF v_existing.source_digest<>v_digest OR NOT EXISTS(
      SELECT 1 FROM public.gl_journal_source_audit a
       WHERE a.shop_id=p_shop AND a.journal_id=v_existing.id
        AND a.source_kind='INVOICE_ISSUED' AND a.source_id=p_invoice::text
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
  (v_invoice.created_at AT TIME ZONE 'Asia/Dhaka')::date,
  'INVOICE_ISSUED',p_invoice::text,v_digest,v_fiscal.revision,v_map.revision,NULL,
  v_raw,1,1,repeat('0',64)) RETURNING * INTO v_created;
 INSERT INTO public.gl_journal_source_audit(shop_id,journal_id,source_kind,
  source_id,source_digest,actor_id)
 VALUES(p_shop,v_created.id,'INVOICE_ISSUED',p_invoice::text,v_digest,v_actor);
 journal_id:=v_created.id;receipt_digest:=v_created.receipt_digest;exact_replay:=false;
 RETURN NEXT;
END $post$;
-- A future source-complete release may grant EXECUTE only after correction and
-- reconciliation handlers are connected. This version is migration-owner ONLY.
REVOKE ALL ON FUNCTION g17_post_immediate_invoice_engine(uuid,uuid) FROM PUBLIC,ozzyl_app;
