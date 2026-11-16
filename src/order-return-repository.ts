import type {z} from 'zod';
import type {ShopActor} from './auth.js';
import type {orderReturnInput} from './order-delivery-schema.js';
import {orderFail,recheckOrderActor,type OrderTx} from './order-delivery-repository.js';
import {releaseFullyPaidUndeliveredOrderStock} from './order-stock-engine.js';
import {releaseAllCanonicalInvoiceSerials} from './electronics-serial-canonical.js';

/** Full credit is exact even with bill discount: never allocate discounted partial lines.
 * Lock order: shop/member -> idempotency (route) -> invoice -> lines -> sorted products.
 * Caller owns scopedTx and idempotency. Original money, payments and handovers are immutable.
 */
export async function returnUndeliveredOrder(
  tx:OrderTx,actor:ShopActor,invoiceId:string,input:Extract<z.infer<typeof orderReturnInput>,{scope:'FULL_UNDELIVERED'}>
){
  await recheckOrderActor(tx,actor,true,true);
  const shop=actor.shopId;
  const found=await tx.query(
    'SELECT id,status,tracked_order,delivery_stage,total_minor::text,paid_minor::text,discount_minor::text,cashier_user_id FROM invoices WHERE shop_id=$1 AND id=$2 FOR UPDATE',
    [shop,invoiceId]);
  const inv=found.rows[0];
  if(!inv?.tracked_order)orderFail('NOT_FOUND','অর্ডার পাওয়া যায়নি',404);
  if(inv.status!=='POSTED')orderFail('ORDER_CLOSED','অর্ডার আগেই বন্ধ বা ফেরত হয়েছে');
  const total=BigInt(inv.total_minor),paid=BigInt(inv.paid_minor);
  if(total<=0n||paid!==total||!['PENDING','READY'].includes(inv.delivery_stage))
    orderFail('TRACKED_RETURN_UNSUPPORTED','শুধু সম্পূর্ণ পরিশোধিত, একেবারেই হস্তান্তর না করা মেমোর পূর্ণ রিটার্ন সমর্থিত');
  if(total>BigInt(Number.MAX_SAFE_INTEGER))orderFail('AMOUNT_OVERFLOW','টাকা নিরাপদ সীমার বাইরে',422);
  if(BigInt(input.expectedCreditMinor)!==total||BigInt(input.refundAmountMinor)!==paid)
    orderFail('TRACKED_RETURN_AMOUNT_MISMATCH','পূর্ণ credit ও সম্পূর্ণ নেওয়া টাকার manual refund একসঙ্গে নিশ্চিত করুন');
  const lines=await tx.query(
    'SELECT id,quantity::text,delivered_quantity::text,reserved_pieces::text,requires_delivery,total_minor::text FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2 ORDER BY id',
    [shop,invoiceId]);
  // Services have no physical handover evidence; never infer that they are unperformed.
  if(!lines.rows.length||lines.rows.some(l=>!l.requires_delivery||Number(l.delivered_quantity)!==0))
    orderFail('TRACKED_RETURN_UNSUPPORTED','হস্তান্তরিত পণ্য, partial return বা service credit এই পথে সমর্থিত নয়');
  const evidence=await tx.query(
    `SELECT
      (SELECT COALESCE(SUM(amount_minor),0)::text FROM invoice_payments WHERE shop_id=$1 AND invoice_id=$2) AS collected,
      EXISTS(SELECT 1 FROM refund_records WHERE shop_id=$1 AND invoice_id=$2) AS refunded,
       EXISTS(SELECT 1 FROM invoice_order_partial_returns WHERE shop_id=$1 AND invoice_id=$2) AS partial_returned,
      EXISTS(SELECT 1 FROM invoice_handovers WHERE shop_id=$1 AND invoice_id=$2) AS handed,
      EXISTS(SELECT 1 FROM stock_movements m JOIN invoice_lines l ON l.shop_id=m.shop_id AND l.id=m.invoice_line_id
        WHERE l.shop_id=$1 AND l.invoice_id=$2 AND m.kind IN ('SALE','VOID','REFUND')) AS moved`,
    [shop,invoiceId]);
  const e=evidence.rows[0];
  const lineTotal=lines.rows.reduce((sum,l)=>sum+BigInt(l.total_minor),0n);
  if(e.refunded||e.partial_returned||e.handed||e.moved||BigInt(e.collected)!==paid||lineTotal-BigInt(inv.discount_minor)!==total)
    orderFail('RETURN_HISTORY_MISMATCH','বিলের payment/stock/হস্তান্তরের ইতিহাস নিরাপদ রিটার্নের সঙ্গে মেলেনি');

  const released=await releaseFullyPaidUndeliveredOrderStock(tx,shop,invoiceId);
  await releaseAllCanonicalInvoiceSerials(tx,shop,invoiceId,actor.id);
  const refund=await tx.query(
    `INSERT INTO refund_records(shop_id,invoice_id,actor_user_id,original_cashier_user_id,amount_minor,method,reason,reference)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id,recorded_at`,
    [shop,invoiceId,actor.id,inv.cashier_user_id,paid.toString(),input.method,input.reason,input.reference??null]);
  const event=await tx.query(
    `INSERT INTO invoice_order_returns(shop_id,invoice_id,actor_user_id,credit_minor,refund_minor)
     VALUES($1,$2,$3,$4,$4) RETURNING id`,[shop,invoiceId,actor.id,total.toString()]);
  for(const line of lines.rows){
    await tx.query(
      `INSERT INTO invoice_order_return_lines(shop_id,return_id,invoice_id,invoice_line_id,quantity,released_pieces)
       VALUES($1,$2,$3,$4,$5::numeric,$6)`,
      [shop,event.rows[0].id,invoiceId,line.id,line.quantity,line.reserved_pieces]);
  }
  const changed=await tx.query(
    "UPDATE invoices SET status='REFUNDED',delivery_stage='CANCELLED',updated_at=now() WHERE shop_id=$1 AND id=$2 AND status='POSTED'",
    [shop,invoiceId]);
  if(changed.rowCount!==1)orderFail('ORDER_CLOSED','অর্ডারের অবস্থা বদলে গেছে');
  const result={returnId:event.rows[0].id,invoiceId,status:'REFUNDED' as const,
    scope:'FULL_UNDELIVERED' as const,creditMinor:Number(total),refundAmountMinor:Number(paid),
    dueMinor:0,refundId:refund.rows[0].id,method:input.method,reference:input.reference??null,
    recordedAt:new Date(refund.rows[0].recorded_at).toISOString(),
    recordedOnly:true,externalReversalExecuted:false,physicalRestockedPieces:0,
    releasedByProduct:released.releasedByProduct};
  await tx.query(
    'INSERT INTO audit_events(shop_id,user_id,action,target_id,detail) VALUES($1,$2,$3,$4,$5::jsonb)',
    [shop,actor.id,'ORDER_RETURNED',invoiceId,JSON.stringify({...result,reason:input.reason})]);
  return result;
}
