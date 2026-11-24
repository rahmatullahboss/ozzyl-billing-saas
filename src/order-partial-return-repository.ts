import type {z} from 'zod';
import type {ShopActor} from './auth.js';
import type {orderReturnInput} from './order-delivery-schema.js';
import {orderFail,recheckOrderActor,type OrderTx} from './order-delivery-repository.js';
import {applyPartialOrderReturnStock} from './order-stock-engine.js';
import {resolveG16ExistingOrderTx,g16CrossBranchPartialReturnReadyTx} from './branch/g16-tracked-order.js';
import {g16OriginalPostingBranchTx} from './branch/g16-finance-original-posting.js';
import type {G16Principal} from './branch/g16-common.js';
import {applyCanonicalReturnedSerials} from './electronics-serial-canonical.js';
import type {SerialWarrantyReturnAuthorization} from './electronics-serial-domain.js';
import {sealedPackSalesEnabled} from './commerce/serial-pack-sales.js';

type Input=Extract<z.infer<typeof orderReturnInput>,{scope:'PARTIAL_ITEMS'}>;

/** Internal-only G10 split, NOT part of the public return API schema.
 * A00 must certify the forward-only split migration and independent executor.
 */
export type G10RestrictedCashSplit={
  internalCreditMinor:number;
  physicallyDisbursedCashMinor:number;
  cashShiftId:string;
  ownerConfirmedPhysicalHandover:true;
  cashReference:string;
};
const MAX=BigInt(Number.MAX_SAFE_INTEGER);
function mills(value:string):bigint{
  if(!/^(?:0|[1-9]\d{0,8})(?:\.\d{1,3})?$/.test(value))
    orderFail('INVALID_RETURN_QUANTITY','পণ্যের ফেরত পরিমাণ অবৈধ',422);
  const [whole,part='']=value.split('.');
  return BigInt(whole)*1000n+BigInt(part.padEnd(3,'0'));
}
const minor=(value:bigint)=>{
  if(value<0n||value>MAX)orderFail('AMOUNT_OVERFLOW','টাকার হিসাব নিরাপদ সীমার বাইরে',422);
  return Number(value);
};
const asQuantity=(m:bigint)=>String(m/1000n)+(m%1000n===0n?'':'.'+String(m%1000n).padStart(3,'0').replace(/0+$/,''));

/** Owner-only. This is an ADDITIVE item/quantity adjustment against immutable
 * tracked invoice snapshots. A partial return keeps the remaining order open.
 * Credit is allocated from the original discounted line totals, not arbitrary
 * operator-entered money. Optional manual refund is never a provider transfer.
 */
export async function returnPartialTrackedOrder(tx:OrderTx,actor:ShopActor,id:string,body:Input,g10Split?:G10RestrictedCashSplit,principal?:G16Principal,warrantyReturn?:SerialWarrantyReturnAuthorization){
  if(warrantyReturn&&(actor.role!=='OWNER'||String(body.method)!=='EXCHANGE_CREDIT'||body.items.length!==1||body.items[0].invoiceLineId!==warrantyReturn.invoiceLineId||body.items[0].restockable||!body.items[0].inspected))orderFail('SERIAL_WARRANTY_RETURN_AUTHORIZATION_MISMATCH','Exact approved warranty return required',409);
  await recheckOrderActor(tx,actor,true,true);
  const shop=actor.shopId;
  const invoiceQuery=await tx.query(
    `SELECT id,status,tracked_order,total_minor::text,paid_minor::text,
       discount_minor::text,cashier_user_id,delivery_stage FROM invoices
     WHERE shop_id=$1 AND id=$2 FOR UPDATE`,[shop,id]);
  const inv=invoiceQuery.rows[0];
  if(!inv?.tracked_order)orderFail('NOT_FOUND','অর্ডার পাওয়া যায়নি',404);
  if(inv.status!=='POSTED')orderFail('ORDER_CLOSED','আগেই ফেরত বা বাতিল অর্ডার',409);
  const g16=await resolveG16ExistingOrderTx(tx,shop,actor,principal?.sessionHash,id);
  if(g16&&warrantyReturn)orderFail('G10_ACTIVE_LOCATION_WRITER_PENDING','Active warranty exchange requires original location authority',409);
  const multiSource=Boolean(g16&&(g16.crossBranch||new Set(Object.values(g16.originalLineSources??{})).size>1));
  if(g16){
    if(multiSource&&!await g16CrossBranchPartialReturnReadyTx(tx))orderFail('G16_CROSS_BRANCH_PARTIAL_RETURN_NOT_ADMITTED','Use original inspected full return for cross-branch orders',409);
    const special=body.items.some(x=>x.serialNumbers?.length||x.releaseSerialNumbers?.length||x.physicalPackIds?.length||x.releasePhysicalPackIds?.length||x.intactSealsInspected||x.damagedPackSerialNumbers?.length);
    const pack=body.items.some(x=>x.physicalPackIds?.length||x.releasePhysicalPackIds?.length||x.intactSealsInspected||x.damagedPackSerialNumbers?.length);
    // The original G16 partial-return writer owns money, stock, COGS and
    // historical invoice custody. Original medicine batch source is permitted
    // only for an actual inspected physical receipt and only if its separately
    // reviewed exact-batch migration is present. Never accept proof IDs for
    // non-medicine lines or infer a batch from an invoice aggregate.
    const pharmacy=await tx.query<{id:string}>(`
      SELECT l.id FROM invoice_lines l JOIN pharmacy_product_controls c
        ON c.shop_id=l.shop_id AND c.product_id=l.product_id
      WHERE l.shop_id=$1 AND l.invoice_id=$2`,[shop,id]);
    const pharmacyIds=new Set(pharmacy.rows.map(x=>x.id));
    const receivedPharmacy=body.items.filter(x=>pharmacyIds.has(x.invoiceLineId)&&Number(x.receivedQuantity)>0);
    const carriesBatchProof=body.items.some(x=>x.originalSaleMovementId||x.originalBatchSaleEventId);
    if(receivedPharmacy.length||carriesBatchProof){
      const ready=(await tx.query<{ready:boolean}>(`SELECT
        to_regprocedure('public.pharmacy_g16_verify_customer_return()') IS NOT NULL
        AND EXISTS(SELECT 1 FROM pg_attribute
          WHERE attrelid='public.stock_movements'::regclass
            AND attname='pharmacy_original_batch_sale_event_id' AND NOT attisdropped)
        AS ready`)).rows[0]?.ready===true;
      if(!ready||multiSource||body.items.some(x=>
        (x.originalSaleMovementId||x.originalBatchSaleEventId)&&
          (!pharmacyIds.has(x.invoiceLineId)||Number(x.receivedQuantity)===0) ||
        pharmacyIds.has(x.invoiceLineId)&&Number(x.receivedQuantity)>0&&
          (!x.originalSaleMovementId||!x.originalBatchSaleEventId||
            x.restockable!==true||x.inspected!==true)))
        orderFail('PHARMACY_G16_EXACT_ORIGINAL_RETURN_REQUIRED',
          'Original inspected medicine batch source is required',409);
    }
    if(g10Split||(special&&process.env.OZZYL_ELECTRONICS_SERIAL_ENABLED!=='1')||(pack&&!sealedPackSalesEnabled()))
      orderFail('G16_PARTIAL_RETURN_SPECIAL_CUSTODY_REQUIRED','Special custody not certified',409);
    if(special&&!(await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g16_apply_exact_serial_partial_return(uuid,uuid,uuid,uuid,uuid,jsonb)') IS NOT NULL AS ready")).rows[0]?.ready)
      orderFail('G16_PARTIAL_RETURN_SPECIAL_CUSTODY_REQUIRED','Exact partial custody writer unavailable',409);
    if(body.items.some(x=>x.restockable&&x.damagedPackSerialNumbers?.length)&&!(await tx.query<{ready:boolean}>("SELECT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.invoice_order_partial_return_lines'::regclass AND attname='damaged_unit_ids' AND NOT attisdropped) AS ready")).rows[0]?.ready)orderFail('G16_PARTIAL_MIXED_PACK_SCHEMA_PENDING','Mixed condition return unavailable',409);
    const ready=await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g16_apply_original_partial_return(uuid,uuid,uuid,uuid,text,bigint,uuid,jsonb)') IS NOT NULL AS ready");
    if(!ready.rows[0]?.ready)orderFail('G16_TRACKED_ORDER_LOCATION_WRITER_REQUIRED','Partial return writer unavailable',409);
    if(multiSource){
      const received=body.items.filter(x=>Number(x.receivedQuantity)>0);
      if(special||body.items.some(x=>Number(x.receivedQuantity)>0&&!x.restockable))
        orderFail('G16_CROSS_BRANCH_ORDINARY_OWNER_REQUIRED','Only inspected restockable ordinary PCS allowed',409);
      if((received.length>0&&(!body.returnLocationId||received.some(x=>g16.originalLineSources?.[x.invoiceLineId]!==body.returnLocationId)))||
        (!received.length&&body.returnLocationId))
        orderFail('G16_PARTIAL_RETURN_LOCATION_REQUIRED','Confirm one actual original receiving location per event',422);
    }else{
      if(body.items.some(x=>Number(x.receivedQuantity)>0)&&body.returnLocationId!==g16.sourceLocationId)
        orderFail('G16_PARTIAL_RETURN_LOCATION_REQUIRED','Confirm original receiving location',422);
      if(body.returnLocationId&&body.returnLocationId!==g16.sourceLocationId)
        orderFail('G16_PARTIAL_RETURN_LOCATION_REQUIRED','Wrong receiving location',422);
    }
  }else if(body.branchId||body.cashShiftId||body.returnLocationId||body.items.some(x=>x.physicalPackIds||x.releasePhysicalPackIds||x.intactSealsInspected||x.damagedPackSerialNumbers?.length))orderFail('G16_FIN_NOT_ACTIVE','G16 source unavailable',409);
  const total=BigInt(inv.total_minor),paid=BigInt(inv.paid_minor);
  if(total<=0n||paid<0n||paid>total||total>MAX)
    orderFail('INVALID_FINANCIAL_HISTORY','মেমোর মূল আর্থিক তথ্য সঠিক নয়');
  const original=await tx.query(
    `SELECT id,line_no,quantity::text,total_minor::text,requires_delivery
     FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2 ORDER BY line_no,id`,[shop,id]);
  if(!original.rowCount||original.rows.some(l=>!l.requires_delivery))
    orderFail('SERVICE_RETURN_UNSUPPORTED','সার্ভিস বা ফাঁকা মেমো এখানে আংশিক রিটার্নযোগ্য নয়');
  const originalGross=original.rows.reduce((sum,l)=>sum+BigInt(l.total_minor),0n);
  if(originalGross-BigInt(inv.discount_minor)!==total)
    orderFail('RETURN_HISTORY_MISMATCH','মূল লাইন, ডিসকাউন্ট ও বিলের হিসাব মেলেনি');

  // Stable integer discount allocation. Earlier line shares use floor, final
  // line receives remainder. Repeated quantity refunds telescope exactly:
  // floor(lineNet * cumulativeQty / originalQty) minus prior line credits.
  const lineNet=new Map<string,bigint>();
  let allocated=0n;
  original.rows.forEach((l,i)=>{
    const v=i===original.rows.length-1?total-allocated:
      BigInt(l.total_minor)*total/originalGross;
    if(v<0n)orderFail('RETURN_HISTORY_MISMATCH','ডিসকাউন্টের ভাগ মেলেনি');
    lineNet.set(l.id,v);
    allocated+=v;
  });
  if(allocated!==total)orderFail('RETURN_HISTORY_MISMATCH','ডিসকাউন্টের মোট হিসাব মেলেনি');

  const past=await tx.query(
    `SELECT l.invoice_line_id,COALESCE(SUM(l.quantity),0)::text AS qty,
       COALESCE(SUM(l.credit_minor),0)::text AS credit
     FROM invoice_order_partial_return_lines l
     WHERE l.shop_id=$1 AND l.invoice_id=$2 GROUP BY l.invoice_line_id`,[shop,id]);
  const pastById=new Map(past.rows.map(r=>[r.invoice_line_id,r]));
  const all=await tx.query(
    `SELECT
      (SELECT COALESCE(SUM(amount_minor),0)::text FROM invoice_payments
        WHERE shop_id=$1 AND invoice_id=$2) AS collected,
      (SELECT COALESCE(SUM(credit_minor),0)::text FROM invoice_order_partial_returns
        WHERE shop_id=$1 AND invoice_id=$2) AS previous_credit,
      (SELECT COALESCE(SUM(amount_minor),0)::text FROM refund_records
        WHERE shop_id=$1 AND invoice_id=$2) AS previous_refund,
      EXISTS(SELECT 1 FROM invoice_order_returns
        WHERE shop_id=$1 AND invoice_id=$2) AS full_returned,
      EXISTS(SELECT 1 FROM refund_records
        WHERE shop_id=$1 AND invoice_id=$2 AND partial_return_id IS NULL) AS legacy_refund`,[shop,id]);
  const a=all.rows[0];
  const oldCredit=BigInt(a.previous_credit),oldRefund=BigInt(a.previous_refund);
  // Fences a duplicated return submitted under DIFFERENT idempotency keys.
  // The UI must refresh the cumulative credit preview for each new event.
  if(oldCredit!==BigInt(body.expectedCreditBeforeMinor))
    orderFail('STALE_RETURN_VERSION','এর মধ্যে আরেকটি রিটার্ন হয়েছে; নতুন হিসাব দেখে আবার নিশ্চিত করুন');
  if(!a||a.full_returned||a.legacy_refund||
    BigInt(a.collected)!==paid||oldCredit<0n||oldCredit>total||
    oldRefund<0n||oldRefund>paid)
    orderFail('RETURN_HISTORY_MISMATCH','পূর্বের payment বা return-এর হিসাব মেলেনি');

  const byId=new Map(original.rows.map(l=>[l.id,l]));
  const requested=new Map(body.items.map(item=>[item.invoiceLineId,item]));
  if(requested.size!==body.items.length)
    orderFail('DUPLICATE_RETURN_LINE','একই পণ্য একাধিকবার দেওয়া হয়েছে',422);
  let credit=0n;
  const effects:Array<{invoiceLineId:string;quantity:string;unhandedQuantity:string;
    receivedQuantity:string;inspected:boolean;restockable:boolean;creditMinor:string;
    originalSaleMovementId?:string;originalBatchSaleEventId?:string}>=[];
  let allReturned=true;
  for(const l of original.rows){
    const old=pastById.get(l.id);
    const prevQty=mills(old?.qty??'0'),prevCredit=BigInt(old?.credit??'0');
    const originalQty=mills(l.quantity),availableNet=lineNet.get(l.id)!;
    if(originalQty<=0n||prevQty>originalQty||
      prevCredit!==availableNet*prevQty/originalQty)
      orderFail('RETURN_HISTORY_MISMATCH','পূর্বের পণ্য ও credit মেলেনি');
    const chosen=requested.get(l.id);
    if(chosen){
      const qty=mills(chosen.quantity),received=mills(chosen.receivedQuantity);
      if(qty<=0n||received>qty||prevQty+qty>originalQty)
        orderFail('OVER_RETURN','অবশিষ্ট অর্ডারের চেয়ে বেশি পণ্য ফেরত',409);
      const nextCredit=availableNet*(prevQty+qty)/originalQty;
      const lineCredit=nextCredit-prevCredit;
      credit+=lineCredit;
      effects.push({invoiceLineId:l.id,quantity:chosen.quantity,
        unhandedQuantity:asQuantity(qty-received),
        receivedQuantity:chosen.receivedQuantity,
        inspected:chosen.inspected===true,restockable:chosen.restockable,
        originalSaleMovementId:chosen.originalSaleMovementId,
        originalBatchSaleEventId:chosen.originalBatchSaleEventId,
        creditMinor:lineCredit.toString()});
      if(prevQty+qty<originalQty)allReturned=false;
    }else if(prevQty<originalQty)allReturned=false;
  }
  if([...requested.keys()].some(k=>!byId.has(k)))
    orderFail('FOREIGN_RETURN_LINE','অন্য দোকান বা অর্ডারের লাইন ফেরত দেওয়া যাবে না',422);
  if(credit<=0n||credit>total-oldCredit)
    orderFail('RETURN_CREDIT_INVALID','ফেরত পণ্যের credit নেই বা বেশি',409);
  if(credit!==BigInt(body.expectedCreditMinor))
    orderFail('STALE_RETURN_AMOUNTS','ফেরত পণ্যের মূল্য পরিবর্তিত হয়েছে; নতুন preview দেখুন');
  const refund=BigInt(body.refundAmountMinor);
  if(refund>credit||refund>paid-oldRefund)
    orderFail('OVER_REFUND','প্রকৃত পাওনা বা ফেরতের credit-এর বেশি টাকা দেওয়া যাবে না');
  if((refund>0n&&!body.method)||(refund===0n&&(body.method||body.reference)))
    orderFail('RETURN_REFUND_METHOD','টাকা ফেরত হলে manual method, credit-only হলে method নয়',422);
  if(g10Split){
    const internal=BigInt(g10Split.internalCreditMinor);
    const cash=BigInt(g10Split.physicallyDisbursedCashMinor);
    if(String(body.method)!=='EXCHANGE_CREDIT'||internal<=0n||cash<=0n||
       internal+cash!==credit||refund!==credit||
       !Number.isSafeInteger(g10Split.internalCreditMinor)||
       !Number.isSafeInteger(g10Split.physicallyDisbursedCashMinor)||
       g10Split.ownerConfirmedPhysicalHandover!==true||
       !/^[0-9a-fA-F-]{36}$/.test(g10Split.cashShiftId)||
       typeof g10Split.cashReference!=='string'||
       g10Split.cashReference.trim().length<1||
       g10Split.cashReference.trim().length>120)
      orderFail('G10_CASH_SPLIT_INVALID','Exchange cash split evidence invalid',409);
    const ident=await tx.query<{allowed:boolean}>(`SELECT
      session_user<>'ozzyl_app' AND session_user=current_user
      AND NOT r.rolsuper AND NOT r.rolbypassrls AND NOT r.rolcreaterole
      AND pg_has_role(session_user,'ozzyl_exchange_writer','USAGE')
      AND pg_has_role(session_user,'ozzyl_cash_refund_executor','USAGE')
      AS allowed FROM pg_roles r WHERE r.rolname=session_user`);
    if(ident.rows[0]?.allowed!==true)
      orderFail('G10_SPLIT_EXECUTOR_REQUIRED','Dedicated restricted refund executor required',403);
  }
  const adjusted=total-oldCredit-credit,netReceived=paid-oldRefund-refund;
  if(netReceived<0n||adjusted<netReceived)
    orderFail('NEGATIVE_DUE','অর্থ ফেরত ছাড়া credit দিলে গ্রাহকের অতিরিক্ত জমা তৈরি হবে; সমন্বয় করুন');
  const due=adjusted-netReceived;
  if(allReturned&&(adjusted!==0n||netReceived!==0n))
    orderFail('RETURN_HISTORY_MISMATCH','পুরো ফেরতের পরে খোলা টাকা থাকা যাবে না');

  const refundBranch=g16&&refund>0n?await g16OriginalPostingBranchTx(tx,shop,principal,body.branchId?{kind:'REFUND',branchId:body.branchId,method:body.method!,cashShiftId:body.cashShiftId}:undefined):null;
  if(g16&&refund===0n&&(body.branchId||body.cashShiftId))orderFail('G16_PARTIAL_RETURN_REFUND_INVALID','No refund source for credit-only event',422);
  const event=await tx.query(
    `INSERT INTO invoice_order_partial_returns
     (shop_id,invoice_id,actor_user_id,credit_minor,refund_minor,reason)
     VALUES($1,$2,$3,$4,$5,$6) RETURNING id,recorded_at`,
    [shop,id,actor.id,credit.toString(),refund.toString(),body.reason]);
  const returnId=event.rows[0].id as string;
  const legacyStock=g16?null:await applyPartialOrderReturnStock(tx,shop,id,returnId,actor.id,effects);
  if(!g16)await applyCanonicalReturnedSerials(tx,shop,id,actor.id,body.items.map(item=>({
    invoiceLineId:item.invoiceLineId,quantity:item.quantity,
    receivedQuantity:item.receivedQuantity,serialNumbers:item.serialNumbers,
    releaseSerialNumbers:item.releaseSerialNumbers,restockable:item.restockable
  })),warrantyReturn);
  let refundId:string|null=null;
  let physicalCashRefundId:string|null=null;
  let physicalCashPayoutId:string|null=null;
  if(refund>0n){
    const cash=await tx.query(
      `INSERT INTO refund_records
       (shop_id,invoice_id,actor_user_id,original_cashier_user_id,
        partial_return_id,amount_minor,method,reason,reference${refundBranch?',refund_branch_id':''})
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9${refundBranch?',$10':''}) RETURNING id`,
      [shop,id,actor.id,inv.cashier_user_id,returnId,(g10Split?g10Split.internalCreditMinor:refund).toString(),
        body.method,body.reason,body.reference??null,...(refundBranch?[refundBranch]:[])]);
    refundId=cash.rows[0].id;
    if(g10Split){
      const splitCash=await tx.query<{id:string}>(`INSERT INTO refund_records
        (shop_id,invoice_id,actor_user_id,original_cashier_user_id,
         partial_return_id,amount_minor,method,reason,reference)
        VALUES($1,$2,$3,$4,$5,$6,'CASH',$7,$8) RETURNING id`,
        [shop,id,actor.id,inv.cashier_user_id,returnId,
          g10Split.physicallyDisbursedCashMinor,body.reason,
          g10Split.cashReference.trim()]);
      physicalCashRefundId=splitCash.rows[0]?.id??null;
      if(!physicalCashRefundId)
        orderFail('G10_CASH_REFUND_NOT_RECORDED','Physical cash refund source missing');
      const payout=await tx.query<{payout_id:string;event_id:string}>(
        `SELECT payout_id,event_id FROM confirm_physical_cash_refund(
          $1,$2,$3,$4,$5,$6,$7)`,
        [shop,physicalCashRefundId,g10Split.cashShiftId,actor.id,
          g10Split.physicallyDisbursedCashMinor,body.reason,
          g10Split.cashReference.trim()]);
      if(payout.rowCount!==1||!payout.rows[0]?.payout_id||
         payout.rows[0].payout_id!==payout.rows[0].event_id)
        orderFail('G10_PHYSICAL_PAYOUT_MISMATCH','Cash drawer payout evidence missing');
      physicalCashPayoutId=payout.rows[0].payout_id;
    }
  }
  let stock=legacyStock;
  if(g16){
    const sources=await tx.query("SELECT DISTINCT source_location_id FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2",[shop,id]);
    if(!multiSource&&(sources.rowCount!==1||sources.rows[0]?.source_location_id!==g16.sourceLocationId))
      orderFail('G16_PARTIAL_RETURN_LOCATION_REQUIRED','Single original source location required',409);
    try{
      const q=await tx.query<{result:{effects:NonNullable<typeof legacyStock>['effects'];allReturned:boolean}}>("SELECT public.g16_apply_original_partial_return($1,$2,$3,$4,$5,$6::bigint,$7,$8::jsonb) AS result",[shop,id,returnId,actor.id,g16.sessionHash,g16.authorityEpoch,body.cashShiftId??null,JSON.stringify(effects.map(e=>{const chosen=requested.get(e.invoiceLineId)!;return {...e,returnLocationId:body.returnLocationId??null,serialNumbers:chosen.serialNumbers,releaseSerialNumbers:chosen.releaseSerialNumbers,physicalPackIds:chosen.physicalPackIds,releasePhysicalPackIds:chosen.releasePhysicalPackIds,intactSealsInspected:chosen.intactSealsInspected,damagedPackSerialNumbers:chosen.damagedPackSerialNumbers};})) ]);
      const r=q.rows[0]?.result;
      if(!r||!Array.isArray(r.effects)||r.effects.length!==effects.length||r.allReturned!==allReturned)
        orderFail('G16_PARTIAL_RETURN_RESULT_INVALID','Original return evidence not verified',409);
      stock={effects:r.effects,releasedByProduct:[],restockedByProduct:[]};
    }catch(error){const e=error as {code?:string;message?:string};
      if(e.code==='42501'||e.code==='23514'||e.code==='23505')orderFail(e.message||'G16_PARTIAL_RETURN_CONFLICT','Partial return verification failed',e.code==='42501'?403:409);
      throw error;}
  }
  if(allReturned){
    const changed=await tx.query(
      `UPDATE invoices SET status='REFUNDED',delivery_stage='CANCELLED',updated_at=now()
       WHERE shop_id=$1 AND id=$2 AND status='POSTED'`,[shop,id]);
    if(changed.rowCount!==1)orderFail('ORDER_CLOSED','রিটার্নের সময় অর্ডার বদলেছে');
  }else{
    const fulfillment=await tx.query(
      `SELECT
        EXISTS(SELECT 1 FROM invoice_lines l WHERE l.shop_id=$1 AND l.invoice_id=$2
          AND l.requires_delivery AND
          l.quantity>l.delivered_quantity+COALESCE((
            SELECT SUM(pl.unhanded_quantity) FROM invoice_order_partial_return_lines pl
            WHERE pl.shop_id=l.shop_id AND pl.invoice_id=l.invoice_id AND pl.invoice_line_id=l.id),0)) AS outstanding,
        EXISTS(SELECT 1 FROM invoice_lines l WHERE l.shop_id=$1 AND l.invoice_id=$2
          AND l.delivered_quantity>COALESCE((
            SELECT SUM(pl.received_quantity) FROM invoice_order_partial_return_lines pl
            WHERE pl.shop_id=l.shop_id AND pl.invoice_id=l.invoice_id AND pl.invoice_line_id=l.id),0)) AS net_delivered`,
      [shop,id]);
    const state=fulfillment.rows[0],stage=(!state.outstanding?'FULFILLED':
      state.net_delivered?'PARTIAL':inv.delivery_stage==='READY'?'READY':'PENDING');
    await tx.query('UPDATE invoices SET delivery_stage=$3,updated_at=now() WHERE shop_id=$1 AND id=$2',
      [shop,id,stage]);
  }
  const result={returnId,invoiceId:id,scope:'PARTIAL_ITEMS' as const,
    status:allReturned?'REFUNDED' as const:'POSTED' as const,
    creditMinor:minor(credit),refundAmountMinor:minor(refund),
    cumulativeCreditMinor:minor(oldCredit+credit),
    cumulativeRefundMinor:minor(oldRefund+refund),
    adjustedTotalMinor:minor(adjusted),netReceivedMinor:minor(netReceived),
    dueMinor:minor(due),refundId,method:body.method??null,reference:body.reference??null,
    recordedAt:new Date(event.rows[0].recorded_at).toISOString(),
    recordedOnly:refund>0n&&!g10Split,externalReversalExecuted:false,
    physicalCashRefundId,physicalCashPayoutId,
    physicallyDisbursedCashMinor:g10Split?.physicallyDisbursedCashMinor??0,
    effects:stock!.effects,allReturned,...(refundBranch?{refundBranchId:refundBranch}:{}),...(g16&&body.returnLocationId?{returnLocationId:body.returnLocationId}:{})};
  await tx.query(
    'INSERT INTO audit_events(shop_id,user_id,action,target_id,detail) VALUES($1,$2,$3,$4,$5::jsonb)',
    [shop,actor.id,'ORDER_PARTIAL_RETURN_RECORDED',id,JSON.stringify({
      ...result,reason:body.reason,items:body.items
    })]);
  return result;
}
