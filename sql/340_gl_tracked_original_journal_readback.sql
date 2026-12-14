-- GL05AG: canonical forward-only, Owner-scoped readback of tracked original immutable journal receipts.
-- No original tracked journal writer or partial Return reversal posting installed.
-- Original tracked journals have their own source_kind; never reinterpret
-- GL270/GL276 legacy immediate COGS or journal REVERSAL.
-- Does not reexecute a GL05AD physical source guard or certify refunds/payouts.
CREATE FUNCTION public.g17_tracked_original_journal_readback(p_shop uuid,p_invoice uuid)
RETURNS TABLE(
 invoice_id uuid,invoice_source_kind text,invoice_source_id text,
 invoice_source_digest text,invoice_receipt_digest text,
 invoice_effective_day date,invoice_debit_minor text,invoice_credit_minor text,
 invoice_audit_count bigint,invoice_receipt_replayed boolean,
 invoice_lines_matched boolean,
 cogs_id uuid,cogs_source_kind text,cogs_source_id text,
 cogs_source_digest text,cogs_receipt_digest text,
 cogs_effective_day date,cogs_debit_minor text,cogs_credit_minor text,
 cogs_audit_count bigint,cogs_receipt_replayed boolean,
 cogs_lines_matched boolean,
 legacy_invoice_journal_count bigint,legacy_cogs_journal_count bigint,
 tracked_journal_count bigint,tracked_audited_journal_count bigint
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $read$
BEGIN
 IF p_shop IS NULL OR p_invoice IS NULL OR NOT public.g17_chart_owner_authorized(p_shop)
 THEN RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 RETURN QUERY
 SELECT
  i.id,i.source_kind,i.source_id,i.source_digest,i.receipt_digest,
  i.effective_day,i.debit_minor::text,i.credit_minor::text,
  (SELECT count(*) FROM public.gl_journal_source_audit a
   WHERE a.shop_id=p_shop AND a.journal_id=i.id
    AND a.source_kind=i.source_kind AND a.source_id=i.source_id
    AND a.source_digest=i.source_digest),
  COALESCE(i.receipt_digest=encode(sha256(convert_to(
   jsonb_build_array('GL_DB_RECEIPT_V1',
    i.shop_id::text,i.source_kind,i.source_id,i.source_digest,
    to_char(i.effective_day,'YYYY-MM-DD'),
    i.fiscal_revision::text,i.mapping_revision::text,
    i.reverses_id::text,i.lines)::text,'UTF8')),'hex'),false),
  COALESCE(i.reverses_id IS NULL AND i.source_kind='TRACKED_INVOICE_ISSUED'
    AND i.source_id=p_invoice::text AND i.debit_minor>0
    AND i.debit_minor=i.credit_minor AND
    jsonb_typeof(i.lines)='array' AND
    (SELECT count(*) FROM jsonb_array_elements(i.lines) q
      WHERE (q->>'lineId'='receivable' AND q->>'side'='DEBIT'
        AND q->>'accountKind'='ASSET' AND q->>'amountMinor'=i.debit_minor::text)
       OR (q->>'lineId'='revenue' AND q->>'side'='CREDIT'
        AND q->>'accountKind'='REVENUE' AND (q->>'amountMinor')::numeric>0)
       OR (q->>'lineId'='sales-tax' AND q->>'side'='CREDIT'
        AND q->>'accountKind'='LIABILITY' AND (q->>'amountMinor')::numeric>0))=
     jsonb_array_length(i.lines) AND
    (SELECT count(*) FROM jsonb_array_elements(i.lines) q
      WHERE q->>'lineId'='receivable')=1 AND
    (SELECT count(*) FROM jsonb_array_elements(i.lines) q
      WHERE q->>'lineId'='revenue')=1 AND
    jsonb_array_length(i.lines) BETWEEN 2 AND 3,false),
  c.id,c.source_kind,c.source_id,c.source_digest,c.receipt_digest,
  c.effective_day,c.debit_minor::text,c.credit_minor::text,
  (SELECT count(*) FROM public.gl_journal_source_audit a
    WHERE a.shop_id=p_shop AND a.journal_id=c.id
     AND a.source_kind=c.source_kind AND a.source_id=c.source_id
     AND a.source_digest=c.source_digest),
  COALESCE(c.receipt_digest=encode(sha256(convert_to(
   jsonb_build_array('GL_DB_RECEIPT_V1',
    c.shop_id::text,c.source_kind,c.source_id,c.source_digest,
    to_char(c.effective_day,'YYYY-MM-DD'),
    c.fiscal_revision::text,c.mapping_revision::text,
    c.reverses_id::text,c.lines)::text,'UTF8')),'hex'),false),
  COALESCE(c.reverses_id IS NULL AND c.source_kind='TRACKED_SALE_COGS_VERIFIED'
    AND c.source_id=p_invoice::text AND c.debit_minor>0
    AND c.debit_minor=c.credit_minor AND
    jsonb_typeof(c.lines)='array' AND jsonb_array_length(c.lines)=2 AND
    (SELECT count(*) FROM jsonb_array_elements(c.lines) q
      WHERE q->>'lineId'='original-cogs-expense'
       AND q->>'side'='DEBIT' AND q->>'accountKind'='EXPENSE'
       AND q->>'amountMinor'=c.debit_minor::text)=1 AND
    (SELECT count(*) FROM jsonb_array_elements(c.lines) q
      WHERE q->>'lineId'='inventory-cost-outflow'
       AND q->>'side'='CREDIT' AND q->>'accountKind'='ASSET'
       AND q->>'amountMinor'=c.credit_minor::text)=1,false),
  (SELECT count(*) FROM public.gl_journal_entries j
   WHERE j.shop_id=p_shop AND j.source_kind='INVOICE_ISSUED'
    AND j.source_id=p_invoice::text),
  (SELECT count(*) FROM public.gl_journal_entries j
   WHERE j.shop_id=p_shop AND j.source_kind='SALE_COGS_VERIFIED'
    AND j.source_id=p_invoice::text),
  (SELECT count(*) FROM public.gl_journal_entries j
   WHERE j.shop_id=p_shop AND j.source_kind IN
    ('TRACKED_INVOICE_ISSUED','TRACKED_SALE_COGS_VERIFIED')
    AND j.source_id=p_invoice::text),
  (SELECT count(*) FROM public.gl_journal_entries j
   JOIN public.gl_journal_source_audit a
    ON a.shop_id=j.shop_id AND a.journal_id=j.id
     AND a.source_kind=j.source_kind AND a.source_id=j.source_id
     AND a.source_digest=j.source_digest
   WHERE j.shop_id=p_shop AND j.source_kind IN
    ('TRACKED_INVOICE_ISSUED','TRACKED_SALE_COGS_VERIFIED')
    AND j.source_id=p_invoice::text)
 FROM (SELECT 1) seed
 LEFT JOIN public.gl_journal_entries i ON
  i.shop_id=p_shop AND i.source_kind='TRACKED_INVOICE_ISSUED'
  AND i.source_id=p_invoice::text
 LEFT JOIN public.gl_journal_entries c ON
  c.shop_id=p_shop AND c.source_kind='TRACKED_SALE_COGS_VERIFIED'
  AND c.source_id=p_invoice::text;
END $read$;
REVOKE ALL ON FUNCTION public.g17_tracked_original_journal_readback(uuid,uuid)
 FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.g17_tracked_original_journal_readback(uuid,uuid)
 TO ozzyl_app;
