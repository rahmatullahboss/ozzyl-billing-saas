/** GL05U. Source-owned recorded-money parity for Owner's read-only Return
 * evidence screen. Recorded refund is not externally settled or GL posted.
 * Every subquery is correlated to the already shop/invoice-scoped header i.
 */
export const returnRecordedRefundSourceSql=`
 i.paid_minor::text AS "originalPaidMinor",
 i.total_minor::text AS "originalInvoiceTotalMinor",
 (SELECT COALESCE(SUM(p.amount_minor),0)::text
  FROM public.invoice_payments p WHERE p.shop_id=i.shop_id
  AND p.invoice_id=i.id) AS "originalCollectedMinor",
 (SELECT COALESCE(SUM(f.amount_minor),0)::text
  FROM public.refund_records f WHERE f.shop_id=i.shop_id
  AND f.invoice_id=i.id) AS "recordedRefundMinor",
 ((SELECT COALESCE(SUM(d.refund_minor),0)
   FROM public.invoice_order_partial_returns d WHERE d.shop_id=i.shop_id
   AND d.invoice_id=i.id)
  +(SELECT COALESCE(SUM(d.refund_minor),0)
   FROM public.invoice_order_returns d WHERE d.shop_id=i.shop_id
   AND d.invoice_id=i.id))::text AS "documentRefundMinor",
 ((SELECT COALESCE(SUM(d.credit_minor),0)
   FROM public.invoice_order_partial_returns d WHERE d.shop_id=i.shop_id
   AND d.invoice_id=i.id)
  +(SELECT COALESCE(SUM(d.credit_minor),0)
   FROM public.invoice_order_returns d WHERE d.shop_id=i.shop_id
   AND d.invoice_id=i.id))::text AS "documentCreditMinor",
 (SELECT COALESCE(SUM(f.amount_minor),0)::text
  FROM public.refund_records f WHERE f.shop_id=i.shop_id
   AND f.invoice_id=i.id AND f.partial_return_id IS NULL
   AND NOT EXISTS(SELECT 1 FROM public.invoice_order_returns d
    WHERE d.shop_id=i.shop_id AND d.invoice_id=i.id))
   AS "standaloneLegacyRefundMinor",
 (SELECT COUNT(*)::text FROM public.invoice_order_partial_returns d
  WHERE d.shop_id=i.shop_id AND d.invoice_id=i.id
   AND d.refund_minor<>(SELECT COALESCE(SUM(f.amount_minor),0)
      FROM public.refund_records f
      WHERE f.shop_id=d.shop_id AND f.partial_return_id=d.id))
   AS "partialRefundMismatchDocuments",
 (SELECT COUNT(*)::text FROM public.invoice_order_returns d
  WHERE d.shop_id=i.shop_id AND d.invoice_id=i.id
   AND d.refund_minor<>(SELECT COALESCE(SUM(f.amount_minor),0)
      FROM public.refund_records f
      WHERE f.shop_id=d.shop_id AND f.invoice_id=d.invoice_id
       AND f.partial_return_id IS NULL))
   AS "fullRefundMismatchDocuments",
 (SELECT COUNT(*)::text FROM public.refund_records f
  WHERE f.shop_id=i.shop_id AND f.invoice_id=i.id)
   AS "recordedRefundCount"`;
