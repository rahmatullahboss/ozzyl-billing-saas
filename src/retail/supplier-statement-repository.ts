import type {PoolClient} from 'pg';
import {scopedTx} from '../db.js';
import {buildSupplierStatement, type SupplierStatement} from './supplier-statement-contract.js';

export async function loadSupplierStatement(shopId: string, supplierId: string, asOfDate: string): Promise<SupplierStatement> {
  return scopedTx(shopId, async (tx: PoolClient) => {
    const payables = await tx.query(
      `SELECT p.id AS payable_id,
              to_char((r.created_at AT TIME ZONE 'Asia/Dhaka')::date,'YYYY-MM-DD') AS event_date,
              p.original_amount_minor::text AS original_minor,
              p.order_id,
              p.receipt_id
         FROM purchase_payables p
         JOIN purchase_receipts r ON r.shop_id=p.shop_id AND r.id=p.receipt_id
        WHERE p.shop_id=$1 AND p.supplier_id=$2
          AND (r.created_at AT TIME ZONE 'Asia/Dhaka')::date <= $3::date
        ORDER BY r.created_at ASC, p.id ASC
        LIMIT 5000`,
      [shopId, supplierId, asOfDate]
    );

    const payments = await tx.query(
      `SELECT pay.id AS payment_id,
              pay.payable_id,
              to_char((pay.recorded_at AT TIME ZONE 'Asia/Dhaka')::date,'YYYY-MM-DD') AS event_date,
              pay.amount_minor::text AS amount_minor,
              pay.method,
              pay.reference
         FROM purchase_supplier_payments pay
         JOIN purchase_payables p ON p.shop_id=pay.shop_id AND p.id=pay.payable_id
        WHERE pay.shop_id=$1 AND p.supplier_id=$2
          AND (pay.recorded_at AT TIME ZONE 'Asia/Dhaka')::date <= $3::date
        ORDER BY pay.recorded_at ASC, pay.id ASC
        LIMIT 5000`,
      [shopId, supplierId, asOfDate]
    );

    const allocations = await tx.query(
      `SELECT a.id AS allocation_id,
              a.payable_id,
              to_char((a.created_at AT TIME ZONE 'Asia/Dhaka')::date,'YYYY-MM-DD') AS event_date,
              a.ap_offset_minor::text AS ap_offset_minor,
              a.return_id
         FROM purchase_supplier_return_allocations a
         JOIN purchase_payables p ON p.shop_id=a.shop_id AND p.id=a.payable_id
        WHERE a.shop_id=$1 AND p.supplier_id=$2
          AND (a.created_at AT TIME ZONE 'Asia/Dhaka')::date <= $3::date
        ORDER BY a.created_at ASC, a.id ASC
        LIMIT 5000`,
      [shopId, supplierId, asOfDate]
    );

    return buildSupplierStatement({
      supplierId,
      asOfDate,
      openingDueMinor: 0,
      payables: payables.rows.map((row: any) => ({
        payableId: String(row.payable_id),
        eventDate: String(row.event_date),
        originalMinor: Number(row.original_minor),
        orderId: row.order_id == null ? undefined : String(row.order_id),
        receiptId: row.receipt_id == null ? undefined : String(row.receipt_id),
      })),
      payments: payments.rows.map((row: any) => ({
        paymentId: String(row.payment_id),
        payableId: String(row.payable_id),
        eventDate: String(row.event_date),
        amountMinor: Number(row.amount_minor),
        method: row.method == null ? undefined : String(row.method),
        reference: row.reference == null ? null : String(row.reference),
      })),
      allocations: allocations.rows.map((row: any) => ({
        allocationId: String(row.allocation_id),
        payableId: String(row.payable_id),
        eventDate: String(row.event_date),
        apOffsetMinor: Number(row.ap_offset_minor),
        returnId: row.return_id == null ? undefined : String(row.return_id),
      })),
    });
  }, {readOnly: true});
}
