import type {PoolClient} from 'pg';
import {orderFail} from '../order-delivery-repository.js';
type Allocation={paymentId:string;amountMinor:number};
type Source={paymentId:string;remainingMinor:string;valid:boolean};
/** Auto-select only mathematically unique sources; never choose a payment order
 * or infer historical links. Invoice lock serializes collections and refunds. */
export function exactTrackedRefundAllocation(sources:Source[],refundMinor:number):Allocation[]{
 if(!Number.isSafeInteger(refundMinor)||refundMinor<=0||sources.some(s=>!s.valid||! /^(0|[1-9]\d*)$/.test(s.remainingMinor)))
   return orderFail('G16_REFUND_ALLOCATION_HISTORY_INCOMPLETE','Original payment history incomplete',409);
 const available=sources.filter(s=>BigInt(s.remainingMinor)>0n);
 const requested=BigInt(refundMinor),total=available.reduce((n,s)=>n+BigInt(s.remainingMinor),0n);
 if(requested>total||!available.length)return orderFail('G16_REFUND_ALLOCATION_EXCEEDS_SOURCE','Refund exceeds original remaining payments',422);
 if(available.length>50|| (available.length>1&&requested!==total))
   return orderFail('G16_REFUND_ALLOCATION_SELECTION_REQUIRED','Select exact original payments for this partial refund',422);
 return available.map(s=>({paymentId:s.paymentId,amountMinor:available.length===1?refundMinor:Number(s.remainingMinor)}));
}
export async function resolveTrackedRefundAllocationTx(tx:PoolClient,shop:string,invoiceId:string,refundMinor:number,explicit:Allocation[]|undefined,expectedCreditBeforeMinor?:number){
 if(!refundMinor||explicit)return explicit;
 const required=(await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g16_tracked_refund_allocation_required()') IS NOT NULL AS ready")).rows[0]?.ready;
 if(!required)return undefined;
 const inv=await tx.query<{status:string}>("SELECT status FROM invoices WHERE shop_id=$1 AND id=$2 AND tracked_order FOR UPDATE",[shop,invoiceId]);
 if(!inv.rowCount)return orderFail('NOT_FOUND','Order not found',404);
 if(inv.rows[0].status!=='POSTED')return orderFail('ORDER_CLOSED','Order is already closed',409);
 // Preserve canonical stale return rejection before auto-selecting funds.
 // Same invoice lock covers this check and the original return writer.
 if(expectedCreditBeforeMinor!==undefined){
   const credit=(await tx.query<{credit:string}>(`SELECT COALESCE(sum(credit_minor),0)::text AS credit FROM invoice_order_partial_returns WHERE shop_id=$1 AND invoice_id=$2`,[shop,invoiceId])).rows[0];
   if(!credit||BigInt(credit.credit)!==BigInt(expectedCreditBeforeMinor))
     return orderFail('STALE_RETURN_VERSION','এর মধ্যে আরেকটি রিটার্ন হয়েছে; নতুন হিসাব দেখে আবার নিশ্চিত করুন',409);
 }
 const history=(await tx.query<{valid:boolean}>(`SELECT i.paid_minor=(SELECT COALESCE(sum(p.amount_minor),0) FROM invoice_payments p WHERE p.shop_id=i.shop_id AND p.invoice_id=i.id)
 AND NOT EXISTS(SELECT 1 FROM refund_records f WHERE f.shop_id=i.shop_id AND f.invoice_id=i.id AND f.amount_minor<>(SELECT COALESCE(sum(a.amount_minor),0) FROM g16_refund_payment_allocations a WHERE a.shop_id=f.shop_id AND a.refund_id=f.id)) AS valid
 FROM invoices i WHERE i.shop_id=$1 AND i.id=$2`,[shop,invoiceId])).rows[0];
 if(!history?.valid)return orderFail('G16_REFUND_ALLOCATION_HISTORY_INCOMPLETE','Original refund history incomplete',409);
 const {rows}=await tx.query<Source>(`SELECT p.id AS "paymentId",
 (p.amount_minor-COALESCE((SELECT sum(a.amount_minor) FROM g16_refund_payment_allocations a WHERE a.shop_id=p.shop_id AND a.payment_id=p.id),0)-COALESCE((SELECT SUM(-c.amount_minor) FROM invoice_payments c WHERE c.shop_id=p.shop_id AND (to_jsonb(c)->>'g16_correction_source_payment_id')=p.id::text),0))::text AS "remainingMinor",
 (p.collected_branch_id IS NOT NULL AND p.received_at IS NOT NULL AND p.received_by IS NOT NULL AND p.method IN('CASH','MANUAL_BANK','MANUAL_MOBILE')) AS valid
 FROM invoice_payments p WHERE p.shop_id=$1 AND p.invoice_id=$2 AND p.amount_minor>=0 ORDER BY p.id`,[shop,invoiceId]);
 return exactTrackedRefundAllocation(rows,refundMinor);
}
