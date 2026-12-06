/** GL05T read-only Return document identity and conservative original SALE link.
 * Financial refund records are not physical return documents. Full tracked
 * returns require exact full-return line receipt and single original SALE.
 * All checks run in the existing Owner/shop scoped repeatable-read reader.
 */
export const fullReturnOriginalSaleJoinSql=`LEFT JOIN LATERAL (
 SELECT m.id
 FROM public.invoice_order_returns full_doc
 JOIN public.invoice_order_return_lines q
   ON q.shop_id=full_doc.shop_id AND q.return_id=full_doc.id
   AND q.invoice_id=full_doc.invoice_id
 JOIN public.stock_movements m
   ON m.shop_id=q.shop_id AND m.invoice_line_id=q.invoice_line_id
   AND m.product_id=r.product_id AND m.kind='SALE'
 WHERE r.kind='RETURN' AND r.order_return_id IS NOT NULL
   AND full_doc.shop_id=r.shop_id AND full_doc.id=r.order_return_id
   AND full_doc.invoice_id=l.invoice_id AND q.invoice_line_id=l.id
   AND q.physical_restocked_pieces=r.delta_pieces
   AND m.location_id IS NOT DISTINCT FROM r.location_id
   AND -m.delta_pieces=r.delta_pieces
   AND (SELECT count(*) FROM public.stock_movements all_sale
        WHERE all_sale.shop_id=r.shop_id AND all_sale.invoice_line_id=l.id
          AND all_sale.kind='SALE')=1
 LIMIT 1
) full_original ON true`;

export const returnDocumentIdentitySql=`
 CASE WHEN r.kind='REFUND' THEN 'LEGACY_REFUND'
      WHEN r.kind='RETURN' AND r.order_partial_return_id IS NOT NULL
       AND r.order_return_id IS NULL THEN 'PARTIAL'
      WHEN r.kind='RETURN' AND r.order_return_id IS NOT NULL
       AND r.order_partial_return_id IS NULL THEN 'FULL'
 END AS "documentKind",
 CASE WHEN r.kind='REFUND' THEN
  (SELECT f.id::text FROM public.refund_records f
    WHERE f.shop_id=r.shop_id AND f.invoice_id=l.invoice_id
      AND f.partial_return_id IS NULL
      AND NOT EXISTS(SELECT 1 FROM public.invoice_order_returns full_doc
        WHERE full_doc.shop_id=f.shop_id AND full_doc.invoice_id=f.invoice_id)
   LIMIT 1)
 WHEN r.kind='RETURN' AND r.order_partial_return_id IS NOT NULL
   AND r.order_return_id IS NULL THEN r.order_partial_return_id::text
 WHEN r.kind='RETURN' AND r.order_return_id IS NOT NULL
   AND r.order_partial_return_id IS NULL THEN r.order_return_id::text
 END AS "documentId",
 CASE WHEN r.kind='REFUND' THEN
  r.reverses_id IS NOT NULL AND
   EXISTS(SELECT 1 FROM public.refund_records f
    WHERE f.shop_id=r.shop_id AND f.invoice_id=l.invoice_id
      AND f.partial_return_id IS NULL
      AND NOT EXISTS(SELECT 1 FROM public.invoice_order_returns full_doc
       WHERE full_doc.shop_id=f.shop_id AND full_doc.invoice_id=f.invoice_id))
 WHEN r.kind='RETURN' AND r.order_partial_return_id IS NOT NULL
    AND r.order_return_id IS NULL THEN EXISTS(
   SELECT 1 FROM public.invoice_order_partial_returns d
   JOIN public.invoice_order_partial_return_lines q
     ON q.shop_id=d.shop_id AND q.partial_return_id=d.id
     AND q.invoice_id=d.invoice_id AND q.invoice_line_id=l.id
   WHERE d.shop_id=r.shop_id AND d.id=r.order_partial_return_id
     AND d.invoice_id=l.invoice_id AND q.inspected AND q.restockable
     AND q.restocked_pieces=r.delta_pieces)
 WHEN r.kind='RETURN' AND r.order_return_id IS NOT NULL
    AND r.order_partial_return_id IS NULL THEN EXISTS(
   SELECT 1 FROM public.invoice_order_returns d
   JOIN public.invoice_order_return_lines q
     ON q.shop_id=d.shop_id AND q.return_id=d.id
     AND q.invoice_id=d.invoice_id AND q.invoice_line_id=l.id
   WHERE d.shop_id=r.shop_id AND d.id=r.order_return_id
     AND d.invoice_id=l.invoice_id
     AND q.physical_restocked_pieces=r.delta_pieces)
 ELSE false END AS "documentProven"`;

/** GL05AB: a partial RETURN cannot inherit arbitrary same-product sales.
 * Restrict fallback to one exact original SALE on the same invoice LINE and
 * physical location, with the immutable partial document line proving restock.
 * Multiple SALE movements must remain unsupported until exact event custody.
 */
export const partialReturnOriginalSaleJoinSql=`LEFT JOIN LATERAL (
 SELECT source_sale.id
 FROM public.invoice_order_partial_returns document
 JOIN public.invoice_order_partial_return_lines part ON
  part.shop_id=document.shop_id
  AND part.partial_return_id=document.id
  AND part.invoice_id=document.invoice_id
  AND part.invoice_line_id=l.id
 JOIN public.stock_movements source_sale ON
  source_sale.shop_id=part.shop_id
  AND source_sale.invoice_line_id=part.invoice_line_id
  AND source_sale.product_id=r.product_id
  AND source_sale.kind='SALE'
 WHERE r.kind='RETURN' AND r.order_partial_return_id IS NOT NULL
  AND r.order_return_id IS NULL
  AND document.shop_id=r.shop_id
  AND document.invoice_id=l.invoice_id
  AND document.id=r.order_partial_return_id
  AND part.inspected IS TRUE AND part.restockable IS TRUE
  AND part.restocked_pieces>0
  AND part.restocked_pieces=r.delta_pieces
  AND -source_sale.delta_pieces>=r.delta_pieces
  AND source_sale.location_id IS NOT DISTINCT FROM r.location_id
  AND (SELECT count(*) FROM public.stock_movements all_sale
       WHERE all_sale.shop_id=r.shop_id
        AND all_sale.invoice_line_id=l.id AND all_sale.kind='SALE')=1
 LIMIT 1
) partial_original ON true`;
