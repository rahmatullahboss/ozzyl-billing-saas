import type {z} from 'zod';
import type {ShopActor} from './auth.js';
import type {orderReturnInput} from './order-delivery-schema.js';
import {orderFail,recheckOrderActor,type OrderTx} from './order-delivery-repository.js';
import {releaseAndReceiveFullReturnedOrder} from './order-stock-engine.js';
import {applyCanonicalFullReturnedSerials} from './electronics-serial-canonical.js';

type Input=Extract<z.infer<typeof orderReturnInput>,{scope:'FULL_RETURN'}>;

/** Terminal FULL_RETURN: cancels the *entire* remaining order, not a line-level
 * partial credit. Original invoice, payments and handovers remain unchanged.
 * Credit extinguishes the full original invoice; money-out equals net collected,
 * even if the original was unpaid or only partly paid. Stock is released only
 * for outstanding reservations and restocked only for inspected physically
 * received pieces with original tracked SALE evidence.
 */
export async function returnFullTrackedOrder(tx:OrderTx,actor:ShopActor,id:string,body:Input){
  await recheckOrderActor(tx,actor,true,true);
  const shop=actor.shopId;
  const q=await tx.query(
    `SELECT id,status,tracked_order,total_minor::text,paid_minor::text,
            discount_minor::text,cashier_user_id
     FROM invoices WHERE shop_id=$1 AND id=$2 FOR UPDATE`,[shop,id]);
  const invoice=q.rows[0];
  if(!invoice?.tracked_order)orderFail('NOT_FOUND','অর্ডার পাওয়া যায়নি',404);
  if(invoice.status!=='POSTED')orderFail('ORDER_CLOSED','এই অর্ডার আগেই ফেরত বা বাতিল হয়েছে');
  const total=BigInt(invoice.total_minor),paid=BigInt(invoice.paid_minor);
  if(total<=0n||paid<0n||paid>total||total>BigInt(Number.MAX_SAFE_INTEGER))
    orderFail('INVALID_FINANCIAL_HISTORY','অর্ডারের মূল অর্থের হিসাব সঠিক নয়');
  if(BigInt(body.expectedCreditMinor)!==total||BigInt(body.refundAmountMinor)!==paid)
    orderFail('STALE_RETURN_AMOUNTS','পুরো বিলের credit ও আসলে নেওয়া টাকার পরিমাণ মিলিয়ে নিশ্চিত করুন');
  if((paid>0n&&!body.method)||(paid===0n&&(body.method||body.reference)))
    orderFail('RETURN_REFUND_METHOD','টাকা ফেরত থাকলে manual method এবং না থাকলে method ছাড়া দিন',422);

  const lines=await tx.query(
    `SELECT id,quantity::text,delivered_quantity::text,total_minor::text,
            requires_delivery FROM invoice_lines
     WHERE shop_id=$1 AND invoice_id=$2 ORDER BY id`,[shop,id]);
  if(!lines.rows.length||lines.rows.some(l=>!l.requires_delivery))
    orderFail('SERVICE_RETURN_UNSUPPORTED','এই পথে সার্ভিস বা অসম্পূর্ণ মেমো ফেরত সম্ভব নয়');
  const lineTotal=lines.rows.reduce((sum,l)=>sum+BigInt(l.total_minor),0n);
  if(lineTotal-BigInt(invoice.discount_minor)!==total)
    orderFail('RETURN_HISTORY_MISMATCH','মূল লাইনের টাকার সঙ্গে বিল মেলেনি');
  const evidence=await tx.query(
    `SELECT (SELECT COALESCE(SUM(amount_minor),0)::text FROM invoice_payments
              WHERE shop_id=$1 AND invoice_id=$2) AS collected,
            EXISTS(SELECT 1 FROM invoice_order_returns
                   WHERE shop_id=$1 AND invoice_id=$2) AS returned,
            EXISTS(SELECT 1 FROM refund_records
                   WHERE shop_id=$1 AND invoice_id=$2) AS already_refunded,
            EXISTS(SELECT 1 FROM invoice_order_partial_returns
                   WHERE shop_id=$1 AND invoice_id=$2) AS partly_returned`,[shop,id]);
  const e=evidence.rows[0];
  if(!e||BigInt(e.collected)!==paid||e.returned||e.already_refunded||e.partly_returned)
    orderFail('RETURN_HISTORY_MISMATCH','আগের সংগ্রহ বা রিটার্নের ইতিহাস মেলেনি');

  // A FULL_RETURN requires explicit matching proof for *every* delivered line.
  // Stock mutation independently revalidates this under the invoice lock.
  const received=new Map(body.receivedItems.map(item=>[item.invoiceLineId,item.quantity]));
  if(received.size!==body.receivedItems.length)
    orderFail('DUPLICATE_RECEIPT','একই লাইন দুবার ফেরত দেখানো হয়েছে',422);
  const millis=(v:string)=>{
    if(!/^\d+(?:\.\d{1,3})?$/.test(v))
      orderFail('INVALID_DELIVERY_HISTORY','ডেলিভারি পরিমাণ অবৈধ');
    const [whole,frac='']=v.split('.');
    return BigInt(whole)*1000n+BigInt(frac.padEnd(3,'0'));
  };
  // Cross-check the mutable delivery accumulator against the immutable
  // handover-line ledger; a forged delivered counter must never authorize restock.
  const historicalHandovers=await tx.query(
    `SELECT invoice_line_id,COALESCE(SUM(quantity),0)::text AS handed
     FROM invoice_handover_lines WHERE shop_id=$1 AND invoice_id=$2
     GROUP BY invoice_line_id`,[shop,id]);
  const actualHandovers=new Map<string,string>(historicalHandovers.rows.map(r=>[r.invoice_line_id,r.handed]));
  for(const line of lines.rows){
    if(millis(line.delivered_quantity)!==millis(actualHandovers.get(line.id)??'0'))
      orderFail('DELIVERY_HISTORY_MISMATCH','পণ্য হস্তান্তরের হিসাব মূল রেকর্ডের সঙ্গে মিলছে না');
  }
  if(paid===0n&&lines.rows.every(line=>millis(line.delivered_quantity)===0n))
    orderFail('USE_UNPAID_CANCEL','কোনো টাকা বা পণ্য দেওয়া হয়নি; এই অর্ডারটি Cancel করুন');
  for(const line of lines.rows){
    const handed=millis(line.delivered_quantity),actual=received.get(line.id);
    if(handed===0n&&actual!==undefined)
      orderFail('PHANTOM_PHYSICAL_RETURN','যে পণ্য দেওয়া হয়নি তা ফেরত দেখানো যাবে না');
    if(handed>0n&&(!actual||millis(actual)!==handed))
      orderFail('PHYSICAL_RECEIPT_REQUIRED','ডেলিভারি করা সব পণ্য হাতে পেয়ে যাচাই করতে হবে');
  }
  if([...received.keys()].some(x=>!lines.rows.some(l=>l.id===x)))
    orderFail('FOREIGN_RETURN_LINE','অন্য অর্ডারের পণ্য এখানে ফেরত নেওয়া যাবে না',422);

  // 026 removes the prior requirement to fabricate a positive cash refund
  // for zero-paid returns. Exactly one immutable header per invoice.
  const event=await tx.query(
    `INSERT INTO invoice_order_returns
     (shop_id,invoice_id,actor_user_id,credit_minor,refund_minor,scope)
     VALUES($1,$2,$3,$4,$5,'FULL_RETURN') RETURNING id,recorded_at`,
    [shop,id,actor.id,total.toString(),paid.toString()]);
  const returnId=event.rows[0].id as string;
  const stock=await releaseAndReceiveFullReturnedOrder(
    tx,shop,id,returnId,actor.id,body.receivedItems);
  await applyCanonicalFullReturnedSerials(tx,shop,id,actor.id,body.receivedItems);
  let refundId:string|null=null;
  if(paid>0n){
    const refund=await tx.query(
      `INSERT INTO refund_records
       (shop_id,invoice_id,actor_user_id,original_cashier_user_id,amount_minor,method,reason,reference)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [shop,id,actor.id,invoice.cashier_user_id,paid.toString(),body.method,body.reason,body.reference??null]);
    refundId=refund.rows[0].id;
  }
  const updated=await tx.query(
    `UPDATE invoices SET status='REFUNDED',delivery_stage='CANCELLED',updated_at=now()
     WHERE shop_id=$1 AND id=$2 AND status='POSTED'`,[shop,id]);
  if(updated.rowCount!==1)orderFail('ORDER_CLOSED','অর্ডার অন্যভাবে পরিবর্তিত হয়েছে');
  const result={
    returnId,invoiceId:id,status:'REFUNDED' as const,scope:'FULL_RETURN' as const,
    creditMinor:Number(total),refundAmountMinor:Number(paid),dueMinor:0,
    refundId,method:body.method??null,reference:body.reference??null,
    recordedAt:new Date(event.rows[0].recorded_at).toISOString(),
    recordedOnly:paid>0n,externalReversalExecuted:false,
    physicalRestockedPieces:stock.effects.reduce((sum,x)=>sum+x.restockedPieces,0),
    releasedByProduct:stock.releasedByProduct,restockedByProduct:stock.restockedByProduct
  };
  await tx.query(
    'INSERT INTO audit_events(shop_id,user_id,action,target_id,detail) VALUES($1,$2,$3,$4,$5::jsonb)',
    [shop,actor.id,'ORDER_RETURNED',id,JSON.stringify({
      ...result,reason:body.reason,received:body.receivedItems,stockEffects:stock.effects
    })]);
  return result;
}
