import type {z} from 'zod';
import type {ShopActor} from './auth.js';
import type {orderReturnInput} from './order-delivery-schema.js';
import {orderFail,recheckOrderActor,type OrderTx} from './order-delivery-repository.js';
import {releaseFullyPaidUndeliveredOrderStock} from './order-stock-engine.js';
import {releaseAllCanonicalInvoiceSerials} from './electronics-serial-canonical.js';
import {readOriginalPackInvoiceGroupsTx,sealedPackSalesEnabled} from './commerce/serial-pack-sales.js';
import {resolveG16ExistingOrderTx} from './branch/g16-tracked-order.js';
import {g16OriginalPostingBranchTx} from './branch/g16-finance-original-posting.js';
import type {G16Principal} from './branch/g16-common.js';

/** Full credit is exact even with bill discount: never allocate discounted partial lines.
 * Lock order: shop/member -> idempotency (route) -> invoice -> lines -> sorted products.
 * Caller owns scopedTx and idempotency. Original money, payments and handovers are immutable.
 */
export async function returnUndeliveredOrder(
  tx:OrderTx,actor:ShopActor,invoiceId:string,input:Extract<z.infer<typeof orderReturnInput>,{scope:'FULL_UNDELIVERED'|'FULL_RETURN'}>,principal?:G16Principal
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
  const g16=await resolveG16ExistingOrderTx(tx,shop,actor,principal?.sessionHash,invoiceId);
  if(input.scope==='FULL_RETURN'&&(!g16||input.receivedItems.length))orderFail('TRACKED_RETURN_UNSUPPORTED','Only unhanded ACTIVE return supported');
  if(total<=0n||paid<=0n||paid>total||(input.scope==='FULL_UNDELIVERED'&&paid!==total)||!input.method||!['PENDING','READY'].includes(inv.delivery_stage))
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

  const groups=g16?await readOriginalPackInvoiceGroupsTx(tx,shop,invoiceId):new Map();
  if(groups.size&&!sealedPackSalesEnabled())orderFail('SERIAL_PACK_RETURN_NOT_CERTIFIED','Sealed pack return not enabled',409);
  let refundBranch:string|null=null;
  if(g16){
    const writer=await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g16_release_original_paid_unhanded_return(uuid,uuid,uuid,uuid,text,bigint,uuid)') IS NOT NULL ready");
    if(!writer.rows[0]?.ready)orderFail('G16_TRACKED_ORDER_LOCATION_WRITER_REQUIRED','G16 paid return writer unavailable',409);
    refundBranch=await g16OriginalPostingBranchTx(tx,shop,principal,input.branchId?{kind:'REFUND',branchId:input.branchId,method:input.method!,cashShiftId:input.cashShiftId}:undefined);
  }else if(input.branchId||input.cashShiftId)orderFail('G16_FIN_NOT_ACTIVE','G16 refund source not active',409);
  let released:Awaited<ReturnType<typeof releaseFullyPaidUndeliveredOrderStock>>;
  if(!g16){released=await releaseFullyPaidUndeliveredOrderStock(tx,shop,invoiceId);await releaseAllCanonicalInvoiceSerials(tx,shop,invoiceId,actor.id);}
  const refund=await tx.query(
    `INSERT INTO refund_records(shop_id,invoice_id,actor_user_id,original_cashier_user_id,amount_minor,method,reason,reference${refundBranch?',refund_branch_id':''})
     VALUES($1,$2,$3,$4,$5,$6,$7,$8${refundBranch?',$9':''}) RETURNING id,recorded_at`,
    [shop,invoiceId,actor.id,inv.cashier_user_id,paid.toString(),input.method,input.reason,input.reference??null,...(refundBranch?[refundBranch]:[])]);
  const event=await tx.query(
    `INSERT INTO invoice_order_returns(shop_id,invoice_id,actor_user_id,credit_minor,refund_minor,scope)
     VALUES($1,$2,$3,$4,$5,$6) RETURNING id`,[shop,invoiceId,actor.id,total.toString(),paid.toString(),input.scope]);
  for(const line of lines.rows){
    await tx.query(
      `INSERT INTO invoice_order_return_lines(shop_id,return_id,invoice_id,invoice_line_id,quantity,released_pieces)
       VALUES($1,$2,$3,$4,$5::numeric,$6)`,
      [shop,event.rows[0].id,invoiceId,line.id,line.quantity,line.reserved_pieces]);
  }
  if(g16){
    try{
      const q=await tx.query<{result:{releasedByProduct:typeof released.releasedByProduct;refundBranchId:string}}>('SELECT public.g16_release_original_paid_unhanded_return($1,$2,$3,$4,$5,$6::bigint,$7) AS result',[shop,invoiceId,event.rows[0].id,actor.id,g16.sessionHash,g16.authorityEpoch,input.cashShiftId??null]);
      const r=q.rows[0]?.result;
      if(!r||r.refundBranchId!==refundBranch||!Array.isArray(r.releasedByProduct))orderFail('G16_PAID_RETURN_RESULT_UNPROVEN','Paid return evidence unavailable',409);
      released={invoiceId,releasedByProduct:r.releasedByProduct,alreadyReleased:false};
      const mixedWriter=await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g16_restore_original_mixed_full_return(uuid,uuid,uuid,uuid,text,bigint,uuid,uuid,jsonb)') IS NOT NULL AS ready");
      if(groups.size&&!mixedWriter.rows[0]?.ready)await releaseAllCanonicalInvoiceSerials(tx,shop,invoiceId,actor.id);
    }catch(error){const e=error as {code?:string;message?:string};if(e.code==='42501'||e.code==='23514'||e.code==='23505')orderFail(e.message?.startsWith('G16_')?e.message:'G16_PAID_RETURN_CONFLICT','Paid return verification failed',e.code==='42501'?403:409);throw error;}
  }else{
    const changed=await tx.query("UPDATE invoices SET status='REFUNDED',delivery_stage='CANCELLED',updated_at=now() WHERE shop_id=$1 AND id=$2 AND status='POSTED'",[shop,invoiceId]);
    if(changed.rowCount!==1)orderFail('ORDER_CLOSED','অর্ডারের অবস্থা বদলে গেছে');
  }
  const result={returnId:event.rows[0].id,invoiceId,status:'REFUNDED' as const,
    scope:input.scope,creditMinor:Number(total),refundAmountMinor:Number(paid),
    dueMinor:0,refundId:refund.rows[0].id,method:input.method,reference:input.reference??null,
    recordedAt:new Date(refund.rows[0].recorded_at).toISOString(),
    recordedOnly:true,externalReversalExecuted:false,physicalRestockedPieces:0,
    releasedByProduct:released!.releasedByProduct,...(input.scope==='FULL_RETURN'?{restockedByProduct:[]}:{}),...(refundBranch?{refundBranchId:refundBranch}:{})};
  await tx.query(
    'INSERT INTO audit_events(shop_id,user_id,action,target_id,detail) VALUES($1,$2,$3,$4,$5::jsonb)',
    [shop,actor.id,'ORDER_RETURNED',invoiceId,JSON.stringify({...result,reason:input.reason})]);
  return result;
}
