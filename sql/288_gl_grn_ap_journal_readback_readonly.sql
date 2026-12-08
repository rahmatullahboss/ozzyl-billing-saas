-- GL288 / GL05AZ: Owner-only original GRN/AP stored journal readback.
-- Read-only, exact receipt ID. Does not compute the SQL287 source digest,
-- attest bank payout or grant any financial writer.
CREATE FUNCTION public.g17_grn_ap_journal_readback(p_shop uuid,p_receipt uuid)
RETURNS TABLE(
 receipt_id uuid,receipt_total_minor text,receipt_created_at timestamptz,
 payable_id uuid,payable_amount_minor text,payable_created_at timestamptz,
 payment_count bigint,return_count bigint,
 journal_id uuid,journal_source_kind text,journal_source_id text,
 journal_source_digest text,journal_receipt_digest text,
 journal_effective_day date,journal_debit_minor text,journal_credit_minor text,
 journal_lines jsonb,
 audit_count bigint,audit_exact_match boolean
)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public AS $readback$
BEGIN
 IF p_shop IS NULL OR p_receipt IS NULL OR
    NOT public.g17_chart_owner_authorized(p_shop) THEN
   RAISE EXCEPTION 'G17_OWNER_AUTH_REQUIRED' USING ERRCODE='42501';
 END IF;
 RETURN QUERY
 SELECT
   r.id,r.total_minor::text,r.created_at,
   p.id,p.original_amount_minor::text,p.created_at,
   (SELECT count(*)::bigint FROM public.purchase_supplier_payments pm
     WHERE pm.shop_id=p_shop AND pm.payable_id=p.id),
   (SELECT count(*)::bigint FROM public.purchase_supplier_returns ret
     WHERE ret.shop_id=p_shop AND ret.payable_id=p.id),
   j.id,j.source_kind,j.source_id,j.source_digest,j.receipt_digest,
   j.effective_day,j.debit_minor::text,j.credit_minor::text,j.lines,
   (SELECT count(*)::bigint FROM public.gl_journal_source_audit a
     WHERE a.shop_id=p_shop AND a.journal_id=j.id),
   EXISTS(
     SELECT 1 FROM public.gl_journal_source_audit a
     WHERE a.shop_id=p_shop AND a.journal_id=j.id
       AND a.source_kind='PURCHASE_GRN_AP_VERIFIED'
       AND a.source_id=p_receipt::text
       AND a.source_digest=j.source_digest)
 FROM (SELECT 1) seed
 LEFT JOIN public.purchase_receipts r
   ON r.shop_id=p_shop AND r.id=p_receipt
 LEFT JOIN public.purchase_payables p
   ON p.shop_id=p_shop AND p.receipt_id=r.id
 LEFT JOIN public.gl_journal_entries j
   ON j.shop_id=p_shop AND j.source_kind='PURCHASE_GRN_AP_VERIFIED'
   AND j.source_id=p_receipt::text;
END $readback$;
REVOKE ALL ON FUNCTION public.g17_grn_ap_journal_readback(uuid,uuid)
 FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.g17_grn_ap_journal_readback(uuid,uuid)
 TO ozzyl_app;
-- The underlying source/AP/journal/audit tables remain FORCE RLS;
-- no generic table access or posting function EXECUTE is added.
