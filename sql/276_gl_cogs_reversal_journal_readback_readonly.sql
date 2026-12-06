-- GL276: read-only original COGS / full immutable reversal receipt and audit
-- linkage. Does NOT re-certify physical Return, refund payout, bank settlement,
-- partial/tracked cost nor Inventory Asset balance. No writer or table DML grant.
CREATE FUNCTION g17_cogs_reversal_journal_readback(p_shop uuid,p_invoice uuid)
RETURNS TABLE(
 original_id uuid,original_receipt_digest text,original_cost_minor text,
 original_audit_count bigint,original_receipt_replayed boolean,
 reversal_id uuid,reversal_source_id text,reversal_reverses_id uuid,
 reversal_source_digest text,reversal_receipt_digest text,
 reversal_debit_minor text,reversal_credit_minor text,
 reversal_effective_day date,reversal_audit_count bigint,
 reversal_line_replayed boolean,reversal_receipt_replayed boolean,
 refund_money_journal_count bigint
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $read$
BEGIN
 IF p_shop IS NULL OR p_invoice IS NULL OR NOT public.g17_chart_owner_authorized(p_shop)
 THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501';END IF;
 RETURN QUERY
 SELECT
  original.id,original.receipt_digest,original.debit_minor::text,
  (SELECT count(*) FROM public.gl_journal_source_audit audit
   WHERE audit.shop_id=p_shop AND audit.journal_id=original.id
    AND audit.source_kind='SALE_COGS_VERIFIED'
    AND audit.source_id=p_invoice::text
    AND audit.source_digest=original.source_digest),
  COALESCE(original.receipt_digest=encode(sha256(convert_to(
   jsonb_build_array('GL_DB_RECEIPT_V1',
    original.shop_id::text,original.source_kind,original.source_id,
    original.source_digest,
    to_char(original.effective_day,'YYYY-MM-DD'),
    original.fiscal_revision::text,original.mapping_revision::text,
    original.reverses_id::text,original.lines)::text,'UTF8')),'hex'),false),
  reversal.id,reversal.source_id,reversal.reverses_id,
  reversal.source_digest,reversal.receipt_digest,
  reversal.debit_minor::text,reversal.credit_minor::text,
  reversal.effective_day,
  (SELECT count(*) FROM public.gl_journal_source_audit audit
    WHERE audit.shop_id=p_shop AND audit.journal_id=reversal.id
     AND audit.source_kind='JOURNAL_REVERSAL'
     AND audit.source_id=original.id::text
     AND audit.source_digest=original.receipt_digest),
  COALESCE(reversal.lines=(
    SELECT jsonb_agg(original_line.item||
      jsonb_build_object('side',CASE original_line.item->>'side'
        WHEN 'DEBIT' THEN 'CREDIT' ELSE 'DEBIT' END)
      ORDER BY original_line.item->>'lineId' COLLATE "C")
    FROM jsonb_array_elements(original.lines) original_line(item)
  ),false),
  COALESCE(reversal.receipt_digest=encode(sha256(convert_to(
   jsonb_build_array('GL_DB_RECEIPT_V1',
    reversal.shop_id::text,reversal.source_kind,reversal.source_id,
    reversal.source_digest,
    to_char(reversal.effective_day,'YYYY-MM-DD'),
    reversal.fiscal_revision::text,reversal.mapping_revision::text,
    reversal.reverses_id::text,reversal.lines)::text,'UTF8')),'hex'),false),
  (SELECT count(*) FROM public.gl_journal_entries money
    JOIN public.gl_journal_source_audit audit ON
      audit.shop_id=money.shop_id AND audit.journal_id=money.id
      AND audit.source_kind='REFUND_RECORDED'
      AND audit.source_id=money.source_id
      AND audit.source_digest=money.source_digest
    JOIN public.refund_records refund ON refund.shop_id=money.shop_id
      AND refund.id::text=money.source_id
    WHERE money.shop_id=p_shop AND money.source_kind='REFUND_RECORDED'
      AND refund.invoice_id=p_invoice)
 FROM (SELECT 1) seed
 LEFT JOIN public.gl_journal_entries original ON
  original.shop_id=p_shop AND original.source_kind='SALE_COGS_VERIFIED'
  AND original.source_id=p_invoice::text
 LEFT JOIN public.gl_journal_entries reversal ON
  reversal.shop_id=p_shop AND reversal.source_kind='JOURNAL_REVERSAL'
  AND reversal.reverses_id=original.id;
END $read$;
REVOKE ALL ON FUNCTION g17_cogs_reversal_journal_readback(uuid,uuid)
 FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION g17_cogs_reversal_journal_readback(uuid,uuid)
 TO ozzyl_app;
