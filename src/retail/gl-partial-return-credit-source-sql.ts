/** GL05AT — bounded, shop-scoped read-only source SQL templates.
 * To be used only under the existing authenticated Owner repeatable-read Tx,
 * together with GL05AI/GL05AN and private GL05AS tax proof in the SAME source
 * snapshot. Never query protected invoice_tax_snapshots from generic app role.
 * These templates are NOT routes, journal commands, or privilege grants.
 */
export const originalPartialCreditLinesSql=`SELECT
 l.shop_id::text AS "shopId",l.invoice_id::text AS "invoiceId",
 l.id::text AS "invoiceLineId",l.line_no::text AS "lineNo",
 l.quantity::text AS "quantity",l.total_minor::text AS "grossMinor"
 FROM public.invoice_lines l
 WHERE l.shop_id=$1::uuid AND l.invoice_id=$2::uuid
 ORDER BY l.line_no,l.id LIMIT 101`;

export const originalPartialCreditDocumentsSql=`SELECT
 d.shop_id::text AS "shopId",d.invoice_id::text AS "invoiceId",
 d.id::text AS "documentId",
 to_char(d.recorded_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "recordedAt",
 d.credit_minor::text AS "creditMinor",d.refund_minor::text AS "refundMinor",
 d.recorded_only AS "recordedOnly"
 FROM public.invoice_order_partial_returns d
 WHERE d.shop_id=$1::uuid AND d.invoice_id=$2::uuid
 ORDER BY d.recorded_at,d.id LIMIT 51`;

export const originalPartialCreditReturnLinesSql=`SELECT
 q.shop_id::text AS "shopId",q.invoice_id::text AS "invoiceId",
 q.partial_return_id::text AS "documentId",
 q.invoice_line_id::text AS "invoiceLineId",
 q.quantity::text AS "quantity",q.credit_minor::text AS "creditMinor"
 FROM public.invoice_order_partial_return_lines q
 JOIN public.invoice_order_partial_returns d ON
 d.shop_id=q.shop_id AND d.invoice_id=q.invoice_id AND d.id=q.partial_return_id
 WHERE q.shop_id=$1::uuid AND q.invoice_id=$2::uuid
 ORDER BY d.recorded_at,d.id,q.invoice_line_id LIMIT 501`;
