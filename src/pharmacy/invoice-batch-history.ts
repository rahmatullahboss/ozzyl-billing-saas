import type {PoolClient} from 'pg';
import type {OriginalInvoiceBatch} from '../../shared/pharmacy-invoice-print.js';
/** Only call after original invoice access authorization, inside its receipt snapshot. */
export async function readOriginalInvoiceBatchesTx(tx:Pick<PoolClient,'query'>,shopId:string,invoiceId:string){
 const out=new Map<string,OriginalInvoiceBatch[]>();
 const installed=(await tx.query<{ready:boolean}>("SELECT to_regclass('public.pharmacy_batch_events') IS NOT NULL AND to_regclass('public.pharmacy_batches') IS NOT NULL AS ready")).rows[0]?.ready;
 if(!installed)return out;
 const r=await tx.query<OriginalInvoiceBatch&{invoiceLineId:string}>(`
   SELECT l.id AS "invoiceLineId",b.batch_number AS "batchNumber",b.expires_on::text AS "expiresOn",
    to_jsonb(b)->>'manufacturer_snapshot' AS manufacturer,e.pieces::text AS "soldBase",h.handover_id AS "handoverId"
   FROM public.invoice_lines l JOIN public.stock_movements m
    ON m.shop_id=l.shop_id AND m.invoice_line_id=l.id AND m.product_id=l.product_id AND m.kind='SALE'
   JOIN public.pharmacy_batch_events e ON e.shop_id=m.shop_id AND e.stock_movement_id=m.id AND e.product_id=m.product_id AND e.kind='SALE'
   JOIN public.pharmacy_batches b ON b.shop_id=e.shop_id AND b.id=e.batch_id AND b.product_id=e.product_id
   LEFT JOIN public.invoice_handover_lines h ON h.shop_id=m.shop_id AND h.id=m.handover_line_id AND h.invoice_line_id=l.id AND h.invoice_id=l.invoice_id
   WHERE l.shop_id=$1 AND l.invoice_id=$2 AND (m.handover_line_id IS NULL OR h.id IS NOT NULL)
   ORDER BY l.line_no,e.recorded_at,e.id`,[shopId,invoiceId]);
 for(const {invoiceLineId,...batch} of r.rows){const a=out.get(invoiceLineId)??[];a.push(batch);out.set(invoiceLineId,a);}
 return out;
}
