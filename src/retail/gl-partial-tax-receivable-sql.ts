/** GL05AN app-safe original amount source. No direct SELECT on
 * invoice_tax_snapshots: the normal app role has no privileges on it.
 * A future authenticated SECURITY DEFINER tax reader must provide proof.
 */
export const partialTaxReceivableSourceSql=`jsonb_build_object(
 'invoiceTotalMinor',i.total_minor::text,
 'invoicePaidMinor',i.paid_minor::text,
 'invoiceDiscountMinor',i.discount_minor::text,
 'lineGrossMinor',(SELECT COALESCE(sum(l.total_minor::numeric),0)::text
   FROM (SELECT total_minor FROM public.invoice_lines
      WHERE shop_id=i.shop_id AND invoice_id=i.id LIMIT 1001) l),
 'lineCount',(SELECT count(*)::text FROM (SELECT 1 FROM public.invoice_lines
   WHERE shop_id=i.shop_id AND invoice_id=i.id LIMIT 1001) bounded),
 'taxSnapshotCount',NULL::text,
 'taxSubtotalMinor',NULL::text,
 'taxMinor',NULL::text,
 'taxTotalMinor',NULL::text,
 'taxRateBps',NULL::text,
 'taxPolicyVersion',NULL::text,
 'taxCalculationMode',NULL::text
) AS "invoiceFinancialSource"`;
