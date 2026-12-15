/** GL05AI immutable Partial Return header/line/recorded-refund scoped source.
 * Execute in Owner authenticated shop-scoped repeatable-read transaction only.
 * No settlement confirmation, journal write or financial authorization. */
export const partialDocumentMoneyReadbackSql=`SELECT
 d.id::text AS "documentId",d.credit_minor::text AS "creditMinor",
 d.refund_minor::text AS "refundMinor",
 to_char(d.recorded_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "documentRecordedAt",
 d.recorded_only AS "documentRecordedOnly",
 COALESCE((SELECT sum(q.credit_minor) FROM public.invoice_order_partial_return_lines q
  WHERE q.shop_id=d.shop_id AND q.partial_return_id=d.id AND q.invoice_id=d.invoice_id),0)::text AS "lineCreditMinor",
 (SELECT count(*) FROM public.invoice_order_partial_return_lines q WHERE
  q.shop_id=d.shop_id AND q.partial_return_id=d.id AND q.invoice_id=d.invoice_id)::text AS "lineCount",
 (SELECT count(*) FROM public.invoice_order_partial_return_lines q WHERE
  q.shop_id=d.shop_id AND q.partial_return_id=d.id AND q.invoice_id=d.invoice_id
  AND q.restocked_pieces>0 AND q.inspected IS TRUE AND q.restockable IS TRUE)::text AS "restockedLineCount",
 COALESCE((SELECT sum(q.restocked_pieces) FROM public.invoice_order_partial_return_lines q
  WHERE q.shop_id=d.shop_id AND q.partial_return_id=d.id AND q.invoice_id=d.invoice_id),0)::text AS "restockedPieces",
 f.id::text AS "refundRecordId",f.invoice_id::text AS "refundRecordInvoiceId",
 f.amount_minor::text AS "recordedRefundMinor",
 to_char(f.recorded_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "refundRecordedAt",
 f.method AS "refundMethod",f.recorded_only AS "refundRecordedOnly"
 FROM public.invoice_order_partial_returns d
 LEFT JOIN public.refund_records f ON f.shop_id=d.shop_id
  AND f.partial_return_id=d.id AND f.invoice_id=d.invoice_id
 WHERE d.shop_id=$1 AND d.invoice_id=$2
 ORDER BY d.recorded_at,d.id LIMIT 501`;
