-- GL270: Owner-only read-only source-linked invoice/COGS journal reconciliation.
-- Merely confirms stored journal/audit and booked amounts; does NOT re-execute
-- GL269 digest and does NOT establish Inventory Asset opening/closing parity.
-- No data backfill, mutation, posting or outside certification requirement.
CREATE FUNCTION g17_cogs_journal_reconciliation(p_shop uuid,p_invoice uuid)
 RETURNS TABLE(
  issue_journal_id uuid,issue_effective_day date,issue_audit_count bigint,
  cogs_journal_id uuid,cogs_effective_day date,cogs_source_kind text,
  cogs_source_id text,cogs_source_digest text,cogs_receipt_digest text,
  cogs_debit_minor text,cogs_credit_minor text,cogs_lines jsonb,
  cogs_audit_count bigint
 )
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $reconcile$
BEGIN
 IF p_shop IS NULL OR p_invoice IS NULL OR NOT public.g17_chart_owner_authorized(p_shop)
 THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 RETURN QUERY SELECT
   issue.id,issue.effective_day,
   (SELECT count(*)::bigint FROM public.gl_journal_source_audit a
    WHERE a.shop_id=p_shop AND a.journal_id=issue.id
      AND a.source_kind='INVOICE_ISSUED' AND a.source_id=p_invoice::text
      AND a.source_digest=issue.source_digest),
   cogs.id,cogs.effective_day,cogs.source_kind,cogs.source_id,
   cogs.source_digest,cogs.receipt_digest,cogs.debit_minor::text,
   cogs.credit_minor::text,cogs.lines,
   (SELECT count(*)::bigint FROM public.gl_journal_source_audit b
    WHERE b.shop_id=p_shop AND b.journal_id=cogs.id
      AND b.source_kind='SALE_COGS_VERIFIED' AND b.source_id=p_invoice::text
      AND b.source_digest=cogs.source_digest)
 FROM (SELECT 1) seed
 LEFT JOIN public.gl_journal_entries issue
   ON issue.shop_id=p_shop AND issue.source_kind='INVOICE_ISSUED'
   AND issue.source_id=p_invoice::text
 LEFT JOIN public.gl_journal_entries cogs
   ON cogs.shop_id=p_shop AND cogs.source_kind='SALE_COGS_VERIFIED'
   AND cogs.source_id=p_invoice::text;
END $reconcile$;
REVOKE ALL ON FUNCTION g17_cogs_journal_reconciliation(uuid,uuid) FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION g17_cogs_journal_reconciliation(uuid,uuid) TO ozzyl_app;
