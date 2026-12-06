/** GL05AB: independent shop/invoice-correlated physical partial document audit.
 * A matched RETURN movement on one line never proves the OTHER lines of the
 * same partial Return document were restocked. Credit-only and unhanded
 * documents are NOT Inventory Asset restoration.
 * Existing Owner-scoped SELECT only; no DML grant or journal posting.
 */
export const returnPartialPhysicalCoverageSql=`
 (SELECT jsonb_build_object(
   'lineCount',count(*)::text,
   'physicalLineCount',count(*) FILTER(WHERE q.restocked_pieces>0)::text,
   'verifiedPhysicalLineCount',count(*) FILTER(WHERE q.restocked_pieces>0
      AND q.inspected IS TRUE AND q.restockable IS TRUE
      AND q.received_quantity>0
      AND witness.total_movements=1 AND witness.verified_movements=1)::text,
   'missingOrMismatchedLines',count(*) FILTER(WHERE
      (q.restocked_pieces>0 AND
        (q.inspected IS DISTINCT FROM true OR q.restockable IS DISTINCT FROM true
         OR q.received_quantity<=0 OR witness.total_movements<>1
         OR witness.verified_movements<>1))
      OR (q.restocked_pieces=0 AND witness.total_movements<>0))::text,
   'expectedRestockPieces',COALESCE(sum(q.restocked_pieces),0)::text,
   'observedRestockPieces',COALESCE(sum(witness.verified_pieces),0)::text,
   'orphanReturnMovements',(
      SELECT count(*)::text FROM public.stock_movements orphan
      JOIN public.invoice_lines line ON line.shop_id=orphan.shop_id
        AND line.id=orphan.invoice_line_id
      WHERE orphan.shop_id=i.shop_id AND line.invoice_id=i.id
        AND orphan.kind='RETURN' AND orphan.order_partial_return_id IS NOT NULL
        AND NOT EXISTS(SELECT 1 FROM public.invoice_order_partial_return_lines source
         WHERE source.shop_id=orphan.shop_id
           AND source.invoice_id=line.invoice_id
           AND source.invoice_line_id=orphan.invoice_line_id
           AND source.partial_return_id=orphan.order_partial_return_id
           AND source.restocked_pieces=orphan.delta_pieces
           AND source.inspected IS TRUE AND source.restockable IS TRUE)
   ),
   'documentsWithoutPhysicalRestock',(
      SELECT count(*)::text FROM public.invoice_order_partial_returns d
      WHERE d.shop_id=i.shop_id AND d.invoice_id=i.id
       AND NOT EXISTS(SELECT 1 FROM public.invoice_order_partial_return_lines q2
          WHERE q2.shop_id=d.shop_id AND q2.invoice_id=d.invoice_id
           AND q2.partial_return_id=d.id AND q2.restocked_pieces>0)
   ),
   'ambiguousOriginalSaleLines',count(*) FILTER(WHERE q.restocked_pieces>0
     AND (SELECT count(*) FROM public.stock_movements original
       WHERE original.shop_id=q.shop_id
        AND original.invoice_line_id=q.invoice_line_id
        AND original.kind='SALE')<>1)::text
  )
  FROM public.invoice_order_partial_return_lines q
  LEFT JOIN LATERAL(
   SELECT count(*)::bigint total_movements,
     count(*) FILTER(WHERE m.kind='RETURN' AND m.delta_pieces=q.restocked_pieces
       AND m.product_id=source_line.product_id
       AND m.created_at IS NOT NULL)::bigint verified_movements,
     COALESCE(sum(m.delta_pieces) FILTER(WHERE
       m.kind='RETURN' AND m.delta_pieces=q.restocked_pieces
       AND m.product_id=source_line.product_id),0)::bigint verified_pieces
   FROM public.stock_movements m
   JOIN public.invoice_lines source_line ON source_line.shop_id=q.shop_id
     AND source_line.invoice_id=q.invoice_id
     AND source_line.id=q.invoice_line_id
   WHERE m.shop_id=q.shop_id AND m.invoice_line_id=q.invoice_line_id
     AND m.order_partial_return_id=q.partial_return_id
  ) witness ON true
  WHERE q.shop_id=i.shop_id AND q.invoice_id=i.id
 ) AS "partialPhysicalCoverage"`;

export type PartialPhysicalCoverage={
 lineCount:string;
 physicalLineCount:string;
 verifiedPhysicalLineCount:string;
 missingOrMismatchedLines:string;
 expectedRestockPieces:string;
 observedRestockPieces:string;
 orphanReturnMovements:string;
 documentsWithoutPhysicalRestock:string;
 ambiguousOriginalSaleLines:string;
};
