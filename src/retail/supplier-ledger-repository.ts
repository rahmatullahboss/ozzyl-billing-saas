import type {PoolClient} from 'pg';
import {scopedTx} from '../db.js';

export type SupplierLedgerRow = {
  payableId: string;
  receiptId: string;
  orderId: string;
  receiptDate: string;
  originalMinor: number;
  paidMinor: number;
  apOffsetMinor: number;
  dueMinor: number;
  createdAt: string;
};

export type SupplierLedgerSummary = {
  supplierId: string;
  asOfDate: string;
  readOnly: true;
  dueDateMode: 'UNKNOWN_RECEIPT_AGE_ONLY';
  totalOriginalMinor: number;
  totalPaidMinor: number;
  totalApOffsetMinor: number;
  totalDueMinor: number;
  rows: SupplierLedgerRow[];
};

export async function loadSupplierLedger(shopId: string, supplierId: string, asOfDate: string): Promise<SupplierLedgerSummary> {
  return scopedTx(shopId, async (tx: PoolClient) => {
    const r = await tx.query(
      `SELECT p.id AS payable_id,
              p.receipt_id,
              p.order_id,
              to_char((r.created_at AT TIME ZONE 'Asia/Dhaka')::date,'YYYY-MM-DD') AS receipt_date,
              p.original_amount_minor::text AS original_minor,
              COALESCE(pay.paid,0)::text AS paid_minor,
              COALESCE(alloc.offset_minor,0)::text AS ap_offset_minor,
              (p.original_amount_minor-COALESCE(pay.paid,0)-COALESCE(alloc.offset_minor,0))::text AS due_minor,
              p.created_at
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
        WHERE p.shop_id=$1 AND p.supplier_id=$2
          AND (r.created_at AT TIME ZONE 'Asia/Dhaka')::date <= $3::date
        ORDER BY r.created_at ASC, p.id ASC
        LIMIT 2000`,
      [shopId, supplierId, asOfDate]
    );
    const rows: SupplierLedgerRow[] = r.rows.map((row: any) => ({
      payableId: String(row.payable_id),
      receiptId: String(row.receipt_id),
      orderId: String(row.order_id),
      receiptDate: String(row.receipt_date),
      originalMinor: Number(row.original_minor),
      paidMinor: Number(row.paid_minor),
      apOffsetMinor: Number(row.ap_offset_minor),
      dueMinor: Number(row.due_minor),
      createdAt: new Date(row.created_at).toISOString()
    }));
    const sum = (k: keyof Pick<SupplierLedgerRow,'originalMinor'|'paidMinor'|'apOffsetMinor'|'dueMinor'>) => rows.reduce((n, row) => n + row[k], 0);
    return {
      supplierId,
      asOfDate,
      readOnly: true,
      dueDateMode: 'UNKNOWN_RECEIPT_AGE_ONLY',
      totalOriginalMinor: sum('originalMinor'),
      totalPaidMinor: sum('paidMinor'),
      totalApOffsetMinor: sum('apOffsetMinor'),
      totalDueMinor: sum('dueMinor'),
      rows
    };
  }, {readOnly: true});
}
