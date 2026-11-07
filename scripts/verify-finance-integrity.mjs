/**
 * Ozzyl Billing release-only financial integrity probes.
 *
 * Run as the privileged *owner* role exclusively inside an isolated,
 * restored production backup or disposable QA database. These queries are
 * read-only. Never expose this cross-tenant inventory to a merchant endpoint.
 */
export const FINANCE_INVARIANT_SQL=Object.freeze({
  invoicePaymentMatch:`SELECT count(*)::int AS mismatches
    FROM invoices i WHERE i.paid_minor<>COALESCE((
      SELECT SUM(p.amount_minor) FROM invoice_payments p
      WHERE p.shop_id=i.shop_id AND p.invoice_id=i.id),0)`,
  invoicePaymentBounds:`SELECT count(*)::int AS mismatches FROM invoices
    WHERE paid_minor<0 OR total_minor<0 OR paid_minor>total_minor`,
  expensePaymentMatch:`SELECT count(*)::int AS mismatches
    FROM expenses e WHERE e.paid_minor<>COALESCE((
      SELECT SUM(p.amount_minor) FROM expense_payments p
      WHERE p.shop_id=e.shop_id AND p.expense_id=e.id),0)`,
  physicalStockBounds:`SELECT count(*)::int AS mismatches FROM catalog_products
    WHERE stock_on_hand<0 OR reserved_pieces<0 OR reserved_pieces>stock_on_hand`,
  deliveryLineBounds:`SELECT count(*)::int AS mismatches FROM invoice_lines
    WHERE delivered_quantity<0 OR delivered_quantity>quantity OR reserved_pieces<0`,
  productReservations:`WITH booked AS (
      SELECT l.shop_id,l.product_id,SUM(l.reserved_pieces)::bigint AS quantity
      FROM invoice_lines l JOIN invoices i ON i.shop_id=l.shop_id AND i.id=l.invoice_id
      WHERE l.product_id IS NOT NULL AND i.tracked_order=true AND i.status='POSTED'
      GROUP BY l.shop_id,l.product_id
    )
    SELECT count(*)::int AS mismatches FROM catalog_products p
      LEFT JOIN booked b ON b.shop_id=p.shop_id AND b.product_id=p.id
      WHERE p.reserved_pieces<>COALESCE(b.quantity,0)`,
  deliveredHandoverAgreement:`WITH handed AS (
      SELECT l.shop_id,l.id,l.delivered_quantity,COALESCE(SUM(hl.quantity),0) AS quantity
      FROM invoice_lines l JOIN invoices i ON i.shop_id=l.shop_id AND i.id=l.invoice_id
      LEFT JOIN invoice_handover_lines hl
        ON hl.shop_id=l.shop_id AND hl.invoice_id=l.invoice_id AND hl.invoice_line_id=l.id
      WHERE i.tracked_order=true AND l.requires_delivery=true
      GROUP BY l.shop_id,l.id,l.delivered_quantity
    )
    SELECT count(*)::int AS mismatches FROM handed WHERE delivered_quantity<>quantity`
});

/** A single consistent snapshot. No writes, even if a future probe is edited.
 * Do NOT call inside an already-open transaction.
 * Throws with invariant *names* only: never leaks patient/customer/merchant data.
 */
export async function verifyRestoredFinanceIntegrity(client){
  const checks={};
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  try{
    for(const [name,sql] of Object.entries(FINANCE_INVARIANT_SQL)){
      const r=await client.query(sql);
      const value=r.rows[0]?.mismatches;
      if(!Number.isSafeInteger(value)||value<0)
        throw Error('Invalid financial-integrity count for '+name);
      checks[name]=value;
    }
  }finally{
    await client.query('ROLLBACK');
  }
  const failed=Object.entries(checks).filter(([,n])=>n!==0).map(([name])=>name);
  if(failed.length)throw Error('RESTORED_FINANCE_INTEGRITY_FAILED: '+failed.join(','));
  return {integrityChecks:Object.keys(checks).length,allZero:true};
}
