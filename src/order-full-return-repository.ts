import type {z} from 'zod';
import type {ShopActor} from './auth.js';
import type {orderReturnInput} from './order-delivery-schema.js';
import {orderFail,recheckOrderActor,type OrderTx} from './order-delivery-repository.js';
import {releaseAndReceiveFullReturnedOrder} from './order-stock-engine.js';
import {resolveG16ExistingOrderTx} from './branch/g16-tracked-order.js';
import {g16OriginalPostingBranchTx} from './branch/g16-finance-original-posting.js';
import type {G16Principal} from './branch/g16-common.js';
import {applyCanonicalFullReturnedSerials} from './electronics-serial-canonical.js';
import {sealedPackSalesEnabled} from './commerce/serial-pack-sales.js';

type Input=Extract<z.infer<typeof orderReturnInput>,{scope:'FULL_RETURN'}>;

/** Terminal FULL_RETURN: cancels the *entire* remaining order, not a line-level
 * partial credit. Original invoice, payments and handovers remain unchanged.
 * Credit extinguishes the full original invoice; money-out equals net collected,
 * even if the original was unpaid or only partly paid. Stock is released only
 * for outstanding reservations and restocked only for inspected physically
 * received pieces with original tracked SALE evidence.
 */
export async function returnFullTrackedOrder(tx:OrderTx,actor:ShopActor,id:string,body:Input,principal?:G16Principal){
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

  const g16=await resolveG16ExistingOrderTx(tx,shop,actor,principal?.sessionHash,id);
  let refundBranch:string|null=null;
  const packReturn=body.receivedItems.some(x=>x.physicalPackIds?.length||x.intactSealsInspected);
  if(packReturn&&(!g16||!sealedPackSalesEnabled()))orderFail('SERIAL_PACK_RETURN_NOT_CERTIFIED','Sealed pack return not enabled',409);
  let multiSources:Map<string,string>|null=null;
  if(g16){
    if(packReturn){
      const ready=await tx.query<{ready:boolean}>(`SELECT to_regclass('public.electronics_serial_pack_return_inspections') IS NOT NULL ready`);
      if(!ready.rows[0]?.ready)orderFail('SERIAL_PACK_RETURN_SCHEMA_PENDING','Sealed inspection schema unavailable',409);
    }
    const writer=await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g16_restore_original_full_tracked_return(uuid,uuid,uuid,uuid,text,bigint,uuid,uuid,jsonb)') IS NOT NULL ready");
    if(!writer.rows[0]?.ready)orderFail('G16_TRACKED_ORDER_LOCATION_WRITER_REQUIRED','G16 full return writer unavailable',409);
    const sourceRows=await tx.query<{id:string;source_location_id:string}>(
      'SELECT id,source_location_id FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2',[shop,id]);
    if(g16.crossBranch||new Set(sourceRows.rows.map(l=>l.source_location_id)).size>1){
      const multi=await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g16_restore_original_multilocation_return(uuid,uuid,uuid,uuid,text,bigint,uuid,jsonb)') IS NOT NULL AS ready");
      if(!multi.rows[0]?.ready)orderFail('G16_MULTILOCATION_RETURN_WRITER_REQUIRED','Multi-location return authority unavailable',409);
      multiSources=new Map(sourceRows.rows.map(l=>[l.id,l.source_location_id]));
      if(body.returnLocationId||body.receivedItems.some(l=>!l.returnLocationId||l.returnLocationId!==multiSources!.get(l.invoiceLineId)))
        orderFail('G16_FULL_RETURN_LINE_LOCATION_REQUIRED','Confirm each item’s actual original receiving shelf',422);
    }else if(!body.returnLocationId||body.returnLocationId!==g16.sourceLocationId||body.receivedItems.some(l=>l.returnLocationId))
      orderFail('G16_FULL_RETURN_LOCATION_REQUIRED','Select the actual original saleable stock location',422);
    if(!body.receivedItems.length)orderFail('G16_FULL_RETURN_RECEIPT_REQUIRED','Physical receipt required',422);
    if(paid>0n)refundBranch=await g16OriginalPostingBranchTx(tx,shop,principal,body.branchId?{kind:'REFUND',branchId:body.branchId,method:body.method!,cashShiftId:body.cashShiftId}:undefined);
    else if(body.branchId||body.cashShiftId)orderFail('G16_FULL_RETURN_NO_REFUND_SOURCE','Zero-paid return cannot have refund payment source',422);
  }else if(body.branchId||body.cashShiftId||body.returnLocationId||body.receivedItems.some(l=>l.returnLocationId))orderFail('G16_FIN_NOT_ACTIVE','G16 return source not active',409);

  // 026 removes the prior requirement to fabricate a positive cash refund
  // for zero-paid returns. Exactly one immutable header per invoice.
  const event=await tx.query(
    `INSERT INTO invoice_order_returns
     (shop_id,invoice_id,actor_user_id,credit_minor,refund_minor,scope)
     VALUES($1,$2,$3,$4,$5,'FULL_RETURN') RETURNING id,recorded_at`,
    [shop,id,actor.id,total.toString(),paid.toString()]);
  const returnId=event.rows[0].id as string;
  let stock:Awaited<ReturnType<typeof releaseAndReceiveFullReturnedOrder>>;
  if(!g16){
    stock=await releaseAndReceiveFullReturnedOrder(tx,shop,id,returnId,actor.id,body.receivedItems);
    await applyCanonicalFullReturnedSerials(tx,shop,id,actor.id,body.receivedItems);
  }
  let refundId:string|null=null;
  if(paid>0n){
    const refund=await tx.query(
      `INSERT INTO refund_records
       (shop_id,invoice_id,actor_user_id,original_cashier_user_id,amount_minor,method,reason,reference${refundBranch?',refund_branch_id':''})
       VALUES($1,$2,$3,$4,$5,$6,$7,$8${refundBranch?',$9':''}) RETURNING id`,
      [shop,id,actor.id,invoice.cashier_user_id,paid.toString(),body.method,body.reason,body.reference??null,...(refundBranch?[refundBranch]:[])]);
    refundId=refund.rows[0].id;
  }
  if(g16){
    try{
      const args=[shop,id,returnId,actor.id,g16.sessionHash,g16.authorityEpoch,body.cashShiftId??null];
      const q=await tx.query<{result:typeof stock&{returnLocationId?:string;refundBranchId:string|null}}>(
        multiSources?'SELECT public.g16_restore_original_multilocation_return($1,$2,$3,$4,$5,$6::bigint,$7,$8::jsonb) AS result':
        'SELECT public.g16_restore_original_full_tracked_return($1,$2,$3,$4,$5,$6::bigint,$7,$8,$9::jsonb) AS result',
        [...args,...(multiSources?[]:[body.returnLocationId]),JSON.stringify(body.receivedItems)]);
      const r=q.rows[0]?.result;
      if(!r||r.returnLocationId!==body.returnLocationId||r.refundBranchId!==refundBranch||!Array.isArray(r.effects)||!Array.isArray(r.releasedByProduct)||!Array.isArray(r.restockedByProduct))
        orderFail('G16_FULL_RETURN_RESULT_UNPROVEN','Full return evidence unavailable',409);
      if(multiSources&&(r.effects.length!==multiSources.size||r.effects.some(e=>
        (e as {returnLocationId?:string}).returnLocationId!==multiSources!.get(e.invoiceLineId))))
        orderFail('G16_FULL_RETURN_RESULT_UNPROVEN','Original return shelf receipt mismatch',409);
      stock=r;
      const mixedWriter=await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g16_restore_original_mixed_full_return(uuid,uuid,uuid,uuid,text,bigint,uuid,uuid,jsonb)') IS NOT NULL AS ready");
      if(packReturn&&!mixedWriter.rows[0]?.ready){
        const inspections=await tx.query<{invoice_line_id:string;serial_keys:string[]}>(`SELECT p.invoice_line_id,g.serial_keys FROM electronics_serial_pack_return_inspections p JOIN electronics_serial_pack_invoice_groups g ON g.shop_id=p.shop_id AND g.invoice_line_id=p.invoice_line_id AND g.container_id=p.container_id WHERE p.shop_id=$1 AND p.return_id=$2 AND p.actor_user_id=$3 ORDER BY p.invoice_line_id,p.container_id`,[shop,returnId,actor.id]);
        const serials=new Map<string,string[]>();
        for(const row of inspections.rows)serials.set(row.invoice_line_id,[...(serials.get(row.invoice_line_id)??[]),...row.serial_keys]);
        await applyCanonicalFullReturnedSerials(tx,shop,id,actor.id,body.receivedItems.map(item=>({invoiceLineId:item.invoiceLineId,quantity:item.quantity,serialNumbers:serials.get(item.invoiceLineId)})));
      }
    }catch(error){const e=error as {code?:string;message?:string};if(e.code==='42501'||e.code==='23514'||e.code==='23505')orderFail((e.message?.startsWith('G16_')||e.message?.startsWith('SERIAL_PACK_'))?e.message:'G16_FULL_RETURN_CONFLICT','Physical return verification failed',e.code==='42501'?403:409);throw error;}
  }else{
    const updated=await tx.query(
      "UPDATE invoices SET status='REFUNDED',delivery_stage='CANCELLED',updated_at=now() WHERE shop_id=$1 AND id=$2 AND status='POSTED'",[shop,id]);
    if(updated.rowCount!==1)orderFail('ORDER_CLOSED','অর্ডার অন্যভাবে পরিবর্তিত হয়েছে');
  }
  const result={
    returnId,invoiceId:id,status:'REFUNDED' as const,scope:'FULL_RETURN' as const,
    creditMinor:Number(total),refundAmountMinor:Number(paid),dueMinor:0,
    refundId,method:body.method??null,reference:body.reference??null,
    recordedAt:new Date(event.rows[0].recorded_at).toISOString(),
    recordedOnly:paid>0n,externalReversalExecuted:false,
    physicalRestockedPieces:stock!.effects.reduce((sum,x)=>sum+x.restockedPieces,0),
    releasedByProduct:stock!.releasedByProduct,restockedByProduct:stock!.restockedByProduct,...(refundBranch?{refundBranchId:refundBranch}:{}),...(multiSources?{returnLineLocations:body.receivedItems.map(l=>({invoiceLineId:l.invoiceLineId,returnLocationId:l.returnLocationId!}))}:g16?{returnLocationId:body.returnLocationId}:{})
  };
  await tx.query(
    'INSERT INTO audit_events(shop_id,user_id,action,target_id,detail) VALUES($1,$2,$3,$4,$5::jsonb)',
    [shop,actor.id,'ORDER_RETURNED',id,JSON.stringify({
      ...result,reason:body.reason,received:body.receivedItems,stockEffects:stock!.effects
    })]);
  return result;
}
