-- GL272 canonical original-invoice digest replay: same GL262 source
-- normalization and SHA256, but NO journal posting, NO lock and NO source mutation.
-- This certifies source-digest equality only, not settled money or Inventory Asset.
CREATE FUNCTION g17_recompute_invoice_source_digest(p_shop uuid,p_invoice uuid)
 RETURNS TABLE(recomputed_digest text,stored_digest text,source_verified boolean,
   digest_matches boolean,audit_matches boolean,reason text)
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $invoice_reader$
DECLARE
 v_invoice public.invoices%ROWTYPE;
 v_actor uuid;v_lines jsonb;v_count int;v_gross numeric;v_net numeric;v_tax numeric:=0;
 v_tax_snapshot public.invoice_tax_snapshots%ROWTYPE;
 v_tax_raw jsonb;v_digest text;v_existing public.gl_journal_entries%ROWTYPE;
 v_audited boolean:=false;
BEGIN
 IF p_shop IS NULL OR p_invoice IS NULL OR NOT public.g17_chart_owner_authorized(p_shop)
 THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 BEGIN
SELECT s.user_id INTO v_actor FROM public.sessions s
  WHERE s.token_hash=encode(sha256(convert_to(NULLIF(current_setting('app.g17_bearer_token',true),''),'UTF8')),'hex')
    AND s.expires_at>clock_timestamp() LIMIT 1;
 IF v_actor IS NULL THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 -- Serializes exact source; journal unique key is the final database safeguard.
 -- No transaction advisory locks in this read-only source checker.
 SELECT * INTO v_invoice FROM public.invoices
  WHERE shop_id=p_shop AND id=p_invoice;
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
  WHERE t.shop_id=p_shop AND t.invoice_id=p_invoice;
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
 
  recomputed_digest:=v_digest;
  source_verified:=true;
  SELECT * INTO v_existing FROM public.gl_journal_entries
   WHERE shop_id=p_shop AND source_kind='INVOICE_ISSUED' AND source_id=p_invoice::text;
  IF NOT FOUND THEN
   stored_digest:=NULL;digest_matches:=false;audit_matches:=false;
   reason:='ORIGINAL_INVOICE_JOURNAL_NOT_POSTED';
  ELSE
   stored_digest:=v_existing.source_digest;
   SELECT EXISTS(SELECT 1 FROM public.gl_journal_source_audit a
     WHERE a.shop_id=p_shop AND a.journal_id=v_existing.id
       AND a.source_kind='INVOICE_ISSUED' AND a.source_id=p_invoice::text
       AND a.source_digest=v_existing.source_digest) INTO v_audited;
   audit_matches:=v_audited AND v_existing.reverses_id IS NULL
     AND v_existing.effective_day=(v_invoice.created_at AT TIME ZONE 'Asia/Dhaka')::date;
   digest_matches:=audit_matches AND v_existing.source_digest=v_digest;
   reason:=CASE WHEN digest_matches THEN NULL ELSE 'ORIGINAL_INVOICE_JOURNAL_OR_SOURCE_MISMATCH' END;
  END IF;
  RETURN NEXT;RETURN;
 EXCEPTION WHEN SQLSTATE '23514' OR SQLSTATE '40001' THEN
  recomputed_digest:=NULL;stored_digest:=NULL;source_verified:=false;
  digest_matches:=false;audit_matches:=false;reason:='ORIGINAL_INVOICE_SOURCE_UNVERIFIED';
  RETURN NEXT;RETURN;
 END;
END $invoice_reader$;
REVOKE ALL ON FUNCTION g17_recompute_invoice_source_digest(uuid,uuid) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION g17_recompute_invoice_source_digest(uuid,uuid) TO ozzyl_app;
