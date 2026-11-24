/** Owner-only read of original immediate-sale cash correction sources.
 * No money writer. Posting is controlled by original restricted correction SQL.
 */
import type {PoolClient} from 'pg';
import type {G16Principal} from './g16-common.js';
import {g16PrincipalTx,g16Fail} from './g16-common.js';
import type {RefundAllocationEvidence} from '../../shared/order-delivery-contract.js';

export async function immediateCashCorrectionSourcesTx(
 tx:PoolClient,p:G16Principal,invoiceId:string
):Promise<RefundAllocationEvidence>{
 await g16PrincipalTx(tx,p,true);
 const shop=p.actor.shopId;
 const invoice=(await tx.query<{ready:boolean}>(`SELECT
   (i.status='POSTED' AND NOT i.tracked_order AND i.total_minor>0
    AND i.paid_minor=i.total_minor AND i.issue_branch_id IS NOT NULL
    AND (SELECT COALESCE(SUM(x.amount_minor),0) FROM invoice_payments x
      WHERE x.shop_id=i.shop_id AND x.invoice_id=i.id)=i.paid_minor
    AND NOT EXISTS(SELECT 1 FROM refund_records r WHERE r.shop_id=i.shop_id AND r.invoice_id=i.id)
    AND NOT EXISTS(SELECT 1 FROM invoice_order_returns r WHERE r.shop_id=i.shop_id AND r.invoice_id=i.id)
    AND NOT EXISTS(SELECT 1 FROM invoice_order_partial_returns r WHERE r.shop_id=i.shop_id AND r.invoice_id=i.id)
    AND EXISTS(SELECT 1 FROM g16_shop_authority a WHERE a.shop_id=i.shop_id AND a.mode='ACTIVE')
    AND to_regprocedure('public.g16_post_original_cash_payment_adjustment(uuid,uuid,uuid,uuid,uuid,text,bigint,text,uuid,bigint,boolean)') IS NOT NULL
    AND to_regprocedure('public.g16_immediate_cash_method_ready()') IS NOT NULL) AS ready
   FROM invoices i WHERE i.shop_id=$1 AND i.id=$2`,[shop,invoiceId])).rows[0];
 if(!invoice)g16Fail('G16_RETAIL_CORRECTION_INVOICE_NOT_FOUND',404);
 const empty:RefundAllocationEvidence={available:false,historyComplete:false,unallocatedRefundMinor:'0',sources:[],history:[]};
 if(!invoice.ready)return empty;
 const rows=await tx.query<{paymentId:string;method:string;collectedBranchId:string;receivedAt:string;remainingMinor:string;safe:boolean}>(`
 SELECT p.id AS "paymentId",p.method,p.collected_branch_id AS "collectedBranchId",
   p.received_at::text AS "receivedAt",
   (p.amount_minor-COALESCE((SELECT SUM(-c.amount_minor)
      FROM invoice_payments c WHERE c.shop_id=p.shop_id AND c.invoice_id=p.invoice_id
       AND c.g16_correction_source_payment_id=p.id),0))::text AS "remainingMinor",
   (p.received_by=i.cashier_user_id AND p.collected_branch_id=i.issue_branch_id
     AND p.received_at>=i.created_at AND p.received_at<=clock_timestamp()
     AND p.received_on=(p.received_at AT TIME ZONE 'Asia/Dhaka')::date) IS TRUE AS safe
 FROM invoice_payments p JOIN invoices i ON i.shop_id=p.shop_id AND i.id=p.invoice_id
 WHERE p.shop_id=$1 AND p.invoice_id=$2 AND p.amount_minor>0
   AND p.method IN('CASH','MANUAL_BANK','MANUAL_MOBILE')
   AND p.g16_correction_source_payment_id IS NULL AND p.g16_correction_paired_payment_id IS NULL
 ORDER BY p.received_at,p.id LIMIT 101`,[shop,invoiceId]);
 if(rows.rows.length>100||rows.rows.some(r=>!r.safe||!/^(0|[1-9]\d*)$/.test(r.remainingMinor)))
   return empty;
 return {available:true,historyComplete:true,unallocatedRefundMinor:'0',
  sources:rows.rows.filter(r=>BigInt(r.remainingMinor)>0n).map(r=>({
   paymentId:r.paymentId,method:r.method,collectedBranchId:r.collectedBranchId,
   receivedAt:r.receivedAt,remainingMinor:r.remainingMinor
  })),history:[]};
}
