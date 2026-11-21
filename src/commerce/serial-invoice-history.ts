import type {PoolClient} from 'pg';
import type {OriginalInvoiceSerial} from '../../shared/serial-invoice-print.js';
/** Caller must already authorize this specific invoice. RLS+tenant and invoice-line join;
 * deliberately no filter on mutable serial current invoice or state.
 */
export async function readOriginalInvoiceSerialsTx(tx:Pick<PoolClient,'query'>,shopId:string,invoiceId:string){
 const out=new Map<string,OriginalInvoiceSerial[]>();
 const installed=(await tx.query<{ready:boolean}>("SELECT to_regclass('public.electronics_serial_warranties') IS NOT NULL AS ready")).rows[0]?.ready;
 if(!installed)return out;
 const rows=await tx.query<OriginalInvoiceSerial&{invoiceLineId:string}>(`
 SELECT w.invoice_line_id AS "invoiceLineId",w.unit_id AS "unitId",u.serial_number AS "serialNumber",
  w.brand,w.model,w.brand_warranty_months AS "brandWarrantyMonths",w.shop_warranty_months AS "shopWarrantyMonths",
  w.brand_terms AS "brandTerms",w.shop_terms AS "shopTerms",w.started_at AS "startedAt",
  w.brand_expires_at AS "brandExpiresAt",w.shop_expires_at AS "shopExpiresAt",h.handover_id AS "handoverId"
 FROM electronics_serial_warranties w
 JOIN invoice_lines l ON l.shop_id=w.shop_id AND l.id=w.invoice_line_id
 JOIN electronics_serial_units u ON u.shop_id=w.shop_id AND u.id=w.unit_id AND u.product_id=l.product_id
 LEFT JOIN LATERAL (SELECT hl.handover_id FROM electronics_serial_events e
   JOIN invoice_handover_lines hl ON hl.shop_id=e.shop_id AND hl.id=e.handover_line_id AND hl.invoice_line_id=w.invoice_line_id AND hl.invoice_id=l.invoice_id
   WHERE e.shop_id=w.shop_id AND e.unit_id=w.unit_id AND e.invoice_line_id=w.invoice_line_id AND e.event_type='DELIVERED'
   ORDER BY e.recorded_at,e.id LIMIT 1) h ON true
 WHERE w.shop_id=$1 AND l.invoice_id=$2 ORDER BY l.line_no,u.serial_key,u.id`,[shopId,invoiceId]);
 for(const row of rows.rows){const {invoiceLineId,...serial}=row;const entries=out.get(invoiceLineId)??[];entries.push(serial);out.set(invoiceLineId,entries);}
 return out;
}
