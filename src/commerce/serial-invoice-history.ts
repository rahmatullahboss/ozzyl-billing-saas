import type {PoolClient} from 'pg';
import type {OriginalInvoiceSerial} from '../../shared/serial-invoice-print.js';
/** Caller must already authorize this specific invoice. RLS+tenant and invoice-line join;
 * deliberately no filter on mutable serial current invoice or state.
 */
async function readOriginalSerials(tx:Pick<PoolClient,'query'>,shopId:string,invoiceId:string|null,unitId:string|null){
 const installed=(await tx.query<{ready:boolean}>("SELECT to_regclass('public.electronics_serial_warranties') IS NOT NULL AS ready")).rows[0]?.ready;
 if(!installed)return [];
 const rows=await tx.query<OriginalInvoiceSerial&{invoiceLineId:string}>(`
 SELECT w.invoice_line_id AS "invoiceLineId",w.unit_id AS "unitId",u.serial_number AS "serialNumber",l.invoice_id AS "invoiceId",i.invoice_no::text AS "invoiceNumber",
  w.brand,w.model,w.brand_warranty_months AS "brandWarrantyMonths",w.shop_warranty_months AS "shopWarrantyMonths",
  w.brand_terms AS "brandTerms",w.shop_terms AS "shopTerms",w.started_at AS "startedAt",
  w.brand_expires_at AS "brandExpiresAt",w.shop_expires_at AS "shopExpiresAt",h.handover_id AS "handoverId",
  w.id AS "warrantyId",h.recorded_at AS "deliveredRecordedAt",h.handed_over_on::text AS "handedOverOn",
  to_jsonb(w)->>'carryover_from_warranty_id' AS "carryoverFromWarrantyId",to_jsonb(w)->>'carryover_claim_id' AS "carryoverClaimId",
  prev_u.serial_number AS "carryoverSerialNumber",prev_i.invoice_no::text AS "carryoverInvoiceNumber"
 FROM electronics_serial_warranties w
 JOIN invoice_lines l ON l.shop_id=w.shop_id AND l.id=w.invoice_line_id
 JOIN invoices i ON i.shop_id=l.shop_id AND i.id=l.invoice_id
 JOIN electronics_serial_units u ON u.shop_id=w.shop_id AND u.id=w.unit_id AND u.product_id=l.product_id
 LEFT JOIN electronics_serial_warranties prev ON prev.shop_id=w.shop_id AND prev.id=(to_jsonb(w)->>'carryover_from_warranty_id')::uuid
 LEFT JOIN electronics_serial_units prev_u ON prev_u.shop_id=prev.shop_id AND prev_u.id=prev.unit_id
 LEFT JOIN invoice_lines prev_l ON prev_l.shop_id=prev.shop_id AND prev_l.id=prev.invoice_line_id
 LEFT JOIN invoices prev_i ON prev_i.shop_id=prev_l.shop_id AND prev_i.id=prev_l.invoice_id
 LEFT JOIN LATERAL (SELECT hl.handover_id,e.recorded_at,ih.handed_over_on FROM electronics_serial_events e
   LEFT JOIN invoice_handover_lines hl ON hl.shop_id=e.shop_id AND hl.id=e.handover_line_id AND hl.invoice_line_id=w.invoice_line_id AND hl.invoice_id=l.invoice_id
   LEFT JOIN invoice_handovers ih ON ih.shop_id=hl.shop_id AND ih.id=hl.handover_id AND ih.invoice_id=l.invoice_id
   WHERE e.shop_id=w.shop_id AND e.unit_id=w.unit_id AND e.invoice_line_id=w.invoice_line_id AND e.event_type='DELIVERED'
   ORDER BY e.recorded_at,e.id LIMIT 1) h ON true
 WHERE w.shop_id=$1 AND ($2::uuid IS NULL OR l.invoice_id=$2) AND ($3::uuid IS NULL OR w.unit_id=$3)
 ORDER BY l.line_no,u.serial_key,u.id,w.recorded_at,w.id`,[shopId,invoiceId,unitId]);
 return rows.rows;
}
export async function readOriginalInvoiceSerialsTx(tx:Pick<PoolClient,'query'>,shopId:string,invoiceId:string){
 const out=new Map<string,OriginalInvoiceSerial[]>();
 for(const row of await readOriginalSerials(tx,shopId,invoiceId,null)){const {invoiceLineId,...serial}=row;const entries=out.get(invoiceLineId)??[];entries.push(serial);out.set(invoiceLineId,entries);}
 return out;
}
/** Only call after authorizing the owner and the exact unit. No current catalog policy. */
export async function readOriginalUnitWarrantyHistoryTx(tx:Pick<PoolClient,'query'>,shopId:string,unitId:string){
 return readOriginalSerials(tx,shopId,null,unitId);
}
