import type {PoolClient} from 'pg';
import {scopedTx} from '../db.js';
import {computeApAging, type ApAgingSummary} from './ap-aging-contract.js';

export async function loadSupplierApAging(shopId: string, asOfDate: string): Promise<ApAgingSummary> {
  return scopedTx(shopId, async (tx: PoolClient) => {
    const r = await tx.query(
      `SELECT p.id AS payable_id,
              p.supplier_id,
              to_char((r.created_at AT TIME ZONE 'Asia/Dhaka')::date,'YYYY-MM-DD') AS receipt_date,
              p.original_amount_minor::text AS original_minor,
              COALESCE(pay.paid,0)::text AS paid_minor,
              COALESCE(alloc.offset_minor,0)::text AS credit_minor
         FROM purchase_payables p
         JOIN purchase_receipts r ON r.shop_id=p.shop_id AND r.id=p.receipt_id
         LEFT JOIN LATERAL (
           SELECT SUM(amount_minor) AS paid FROM purchase_supplier_payments
           WHERE shop_id=p.shop_id AND payable_id=p.id
         ) pay ON true
         LEFT JOIN LATERAL (
           SELECT SUM(ap_offset_minor) AS offset_minor
           FROM purchase_supplier_return_allocations
           WHERE shop_id=p.shop_id AND payable_id=p.id
         ) alloc ON true
        WHERE p.shop_id=$1
        ORDER BY r.created_at ASC, p.id ASC
        LIMIT 5000`,
      [shopId]
    );
    const inputs = r.rows.map((row: any) => ({
      payableId: String(row.payable_id),
      supplierId: String(row.supplier_id),
      receiptDate: String(row.receipt_date),
      originalMinor: Number(row.original_minor),
      paidMinor: Number(row.paid_minor),
      creditMinor: Number(row.credit_minor)
    }));
    return computeApAging(inputs, asOfDate);
  }, {readOnly: true});
}
