import {createHash} from 'node:crypto';
import type {PoolClient} from 'pg';
import {scopedTx} from '../db.js';
import {g11CouponAwareInvoiceTx,g11CompensateCouponInvoiceTx} from '../g11-coupon-aware-financial-tx.js';
import {compensateLoyaltyInvoiceTx} from '../g11-loyalty-repository.js';
import {MAX_PIECES} from '../stock.js';
import {g16RuntimeEnabled} from '../branch/g16-immediate-sale.js';
import {hasPreparedRestaurantFoodSourceTx} from '../restaurant-prepared-financial-guard.js';
import {g16OriginalPostingBranchTx} from '../branch/g16-finance-original-posting.js';
import type {G16Principal} from '../branch/g16-common.js';
import {sealedPackSalesEnabled} from '../commerce/serial-pack-sales.js';
import {applyCanonicalFullReturnedSerials} from '../electronics-serial-canonical.js';
import {lockStockCount,saleMovementsForVoid,setStockPieces} from '../stock-repository.js';
import {redactAuditText} from './audit-repository.js';
import {
  RefundError,type RefundActor,type RefundRequest,type RefundPolicyRequest,
  type RefundResult
} from './refund-schema.js';

const fail=(status:number,code:string,message:string):never=>{throw new RefundError(status,code,message);};
const safeMinor=(value:string|number):number=>{
  const amount=Number(value);
  if(!Number.isSafeInteger(amount)||amount<0)fail(409,'INVALID_FINANCIAL_HISTORY','বিলের অর্থের ইতিহাস যাচাই করা যায়নি');
  return amount;
};
type InvoiceRow={
  status:string;total_minor:string;paid_minor:string;cashier_user_id:string;
  tracked_order:boolean;same_dhaka_day:boolean;
};
type MembershipRow={role:'OWNER'|'CASHIER';active:boolean};
type ShopRow={
  cashier_refunds_enabled:boolean;active_until:Date;
  subscription_mode:string;subscription_disabled_at:Date|null;
};
type StoredRefund={
  id:string;invoice_id:string;amount_minor:string;method:RefundResult['method'];
  reason:string;reference:string|null;recorded_at:Date|string;
};
const digest=(parts:unknown)=>createHash('sha256').update(JSON.stringify(parts)).digest('hex');
const toResult=(r:StoredRefund):RefundResult=>({
  id:r.id,invoiceId:r.invoice_id,status:'REFUNDED',
  amountMinor:safeMinor(r.amount_minor),method:r.method,reason:r.reason,
  reference:r.reference,recordedAt:new Date(r.recorded_at).toISOString(),
  recordedOnly:true,externalReversalExecuted:false
});

async function immediateAllocationInstalled(tx:PoolClient):Promise<boolean>{
  return (await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g16_allocate_original_immediate_refund_payment(uuid,uuid,uuid,uuid,text)') IS NOT NULL AS ready")).rows[0]?.ready===true;
}
async function immediatePaymentSources(tx:PoolClient,shopId:string,invoiceId:string,total:number){
  // A signed compensation is not a refundable payment. Allocate only the positive
  // original or paired payment's uncorrected balance; preserve the original IDs.
  const {rows}=await tx.query<{id:string;effectiveMinor:string;method:string;valid:boolean}>(`
    SELECT p.id,(p.amount_minor+COALESCE((
      SELECT SUM(c.amount_minor) FROM invoice_payments c
      WHERE c.shop_id=p.shop_id AND c.invoice_id=p.invoice_id
        AND c.g16_correction_source_payment_id=p.id),0))::text AS "effectiveMinor",p.method,
      (p.collected_branch_id=i.issue_branch_id AND p.received_by=i.cashier_user_id AND
       p.received_at IS NOT NULL AND p.received_at>=i.created_at AND p.received_at<=clock_timestamp()
       AND p.received_on=(p.received_at AT TIME ZONE 'Asia/Dhaka')::date
       AND p.method IN('CASH','MANUAL_BANK','MANUAL_MOBILE')) IS TRUE AS valid
    FROM invoice_payments p JOIN invoices i ON i.shop_id=p.shop_id AND i.id=p.invoice_id
    WHERE p.shop_id=$1 AND p.invoice_id=$2 AND p.amount_minor>0 ORDER BY p.id`,[shopId,invoiceId]);
  const net=await tx.query<{minor:string}>(`
    SELECT COALESCE(SUM(amount_minor),0)::text AS minor
    FROM invoice_payments WHERE shop_id=$1 AND invoice_id=$2`,[shopId,invoiceId]);
  const active=rows.filter(p=>BigInt(p.effectiveMinor)>0n);
  const valid=rows.length>0&&rows.length<=100&&active.length>0&&active.length<=50
    &&rows.every(p=>p.valid&&/^(0|[1-9][0-9]*)$/.test(p.effectiveMinor))
    &&active.reduce((n,p)=>n+BigInt(p.effectiveMinor),0n)===BigInt(total)
    &&BigInt(net.rows[0]?.minor??'-1')===BigInt(total);
  return {valid,sources:valid?active.map(p=>({paymentId:p.id,amountMinor:safeMinor(p.effectiveMinor),method:p.method})):[]};
}
async function recheckMember(tx:PoolClient,actor:RefundActor){
  const row=await tx.query<MembershipRow>(
    'SELECT role,active FROM memberships WHERE shop_id=$1 AND user_id=$2 AND invite_revoked_at IS NULL FOR SHARE',
    [actor.shopId,actor.id]);
  if(!row.rows[0]?.active||row.rows[0].role!==actor.role)
    fail(403,'PERMISSION_REVOKED','স্টাফের অনুমতি পরিবর্তিত হয়েছে');
}
async function readShopPolicy(tx:PoolClient,shopId:string):Promise<ShopRow>{
  const row=await tx.query<ShopRow>(
    'SELECT cashier_refunds_enabled,active_until,subscription_mode,subscription_disabled_at FROM shops WHERE id=$1 FOR SHARE',
    [shopId]);
  if(!row.rows[0])fail(404,'SHOP_NOT_FOUND','দোকান পাওয়া যায়নি');
  const s=row.rows[0];
  if(s.subscription_disabled_at||(s.subscription_mode!=='ONGOING'&&new Date(s.active_until).getTime()<=Date.now()))
    fail(403,'SUBSCRIPTION_EXPIRED','দোকানের সাবস্ক্রিপশন শেষ হয়েছে');
  return s;
}

/** Independent of the product's CURRENT track_stock setting, reverse only original SALE entries. */
export async function restoreRefundStock(tx:PoolClient,shopId:string,actorId:string,invoiceId:string){
  const lines=await saleMovementsForVoid(tx,shopId,invoiceId);
  const ids=[...new Set(lines.map(x=>x.product_id))].sort();
  const counts=new Map<string,number>();
  for(const id of ids){
    const count=await lockStockCount(tx,shopId,id);
    if(count===null)throw new RefundError(409,'PRODUCT_MISSING','পণ্যটির স্টক যাচাই করা যায়নি');
    if(!Number.isSafeInteger(count)||count<0)
      throw new RefundError(409,'INVALID_STOCK','পণ্যটির স্টক গণনা সঠিক নয়');
    counts.set(id,count);
  }
  for(const line of lines){
    const quantity=-Number(line.delta_pieces);
    const before=counts.get(line.product_id)!;
    const after=before+quantity;
    if(!Number.isSafeInteger(quantity)||quantity<=0||!Number.isSafeInteger(after)||after>MAX_PIECES)
      fail(409,'STOCK_OVERFLOW','স্টক ফেরতের সীমা অতিক্রম করেছে');
    await setStockPieces(tx,shopId,line.product_id,after);
    await tx.query(
      `INSERT INTO stock_movements
       (shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason,invoice_line_id,reverses_id)
       VALUES($1,$2,$3,'REFUND',$4,$5,$6,$7,$8,$9)`,
      [shopId,line.product_id,actorId,quantity,before,after,'রেকর্ডকৃত পূর্ণ রিফান্ডে স্টক ফেরত',line.id,line.movement_id]);
    counts.set(line.product_id,after);
  }
  return lines.length;
}

/** Invoice lock is the serialization point for refund, refund retry, and canonical owner void. */
export async function performFullRefundTx(
  tx:PoolClient,actor:RefundActor,invoiceId:string,input:RefundRequest,key:string,ipAddress:string|null=null,principal?:G16Principal
):Promise<RefundResult>{
  const hash=digest([actor.shopId,invoiceId,actor.id,input]);
    const locked=await tx.query<InvoiceRow>(
      `SELECT status,total_minor::text,paid_minor::text,cashier_user_id,tracked_order,
          ((created_at AT TIME ZONE 'Asia/Dhaka')::date =
           (transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date) AS same_dhaka_day
       FROM invoices WHERE shop_id=$1 AND id=$2 FOR UPDATE`,
      [actor.shopId,invoiceId]);
    if(!locked.rows[0])fail(404,'INVOICE_NOT_FOUND','বিল পাওয়া যায়নি');
    const invoice=locked.rows[0];
    // This is locked even on a retry: an old idempotency key cannot skip invoice serialization.
    const action='BILL_REFUND';
    await tx.query(
      'INSERT INTO idempotency_keys(shop_id,action,idem_key,request_hash) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',
      [actor.shopId,action,key,hash]);
    const idem=await tx.query<{request_hash:string;response_json:RefundResult|null}>(
      'SELECT request_hash,response_json FROM idempotency_keys WHERE shop_id=$1 AND action=$2 AND idem_key=$3 FOR UPDATE',
      [actor.shopId,action,key]);
    if(idem.rows[0]?.request_hash!==hash)
      fail(409,'IDEMPOTENCY_MISMATCH','একই অনুরোধ আইডিতে ভিন্ন রিফান্ড তথ্য পাঠানো হয়েছে');
    await recheckMember(tx,actor);
    // A completed same-key replay is not a NEW refund: it remains retrievable
    // after the cashier's same-day window or owner policy changes.
    if(idem.rows[0]?.response_json)return {...idem.rows[0].response_json,replayed:true};
    const policy=await readShopPolicy(tx,actor.shopId);
    if(actor.role==='CASHIER'){
      if(!policy.cashier_refunds_enabled)
        fail(403,'CASHIER_REFUNDS_DISABLED','ক্যাশিয়ারের রিফান্ড অনুমতি বন্ধ');
      if(invoice.cashier_user_id!==actor.id)
        fail(403,'FOREIGN_CASHIER_INVOICE','অন্য কর্মীর বিল রিফান্ড করা যাবে না');
      if(!invoice.same_dhaka_day)
        fail(403,'SAME_DAY_ONLY','শুধু আজকের নিজের বিল রিফান্ড করা যাবে');
    }
    // Tracked credit orders may have outstanding physical reservations even
    // after their full amount is paid. Ordinary Retail refunds only reverse
    // SALE movements; using them here could strand reserved inventory.
    if(invoice.tracked_order)
      fail(409,'TRACKED_ORDER_REFUND_NOT_SUPPORTED',
        'বাকি/ডেলিভারি মেমো রিফান্ডের জন্য আলাদা অর্থ ও স্টক ফেরত প্রক্রিয়া দরকার');
    if(invoice.status!=='POSTED')
      fail(409,invoice.status==='VOIDED'?'INVOICE_VOIDED':'INVOICE_ALREADY_REFUNDED',
        'এই বিল আর রিফান্ডযোগ্য নয়');
    // Prepared menu uses raw ingredient OUT + separate original GL257 COGS.
    // Existing G16 full refund mandates physical SALE/RETURN for every
    // invoice line, which would be false for cooked food. Fail before any
    // refund_records, cash or stock mutation; do not fake raw restocking.
    if(await hasPreparedRestaurantFoodSourceTx(tx,actor.shopId,invoiceId))
      fail(409,'RESTAURANT_PREPARED_REFUND_REQUIRES_NONRESTOCK_SOURCE',
        'রান্না হওয়া খাবারের জন্য verified non-restock Refund Accounting প্রস্তুত না থাকায় রিফান্ড আটকে দেওয়া হয়েছে');
    const total=safeMinor(invoice.total_minor),paid=safeMinor(invoice.paid_minor);
    if(!total||paid!==total)
      fail(409,'FULLY_PAID_REQUIRED','শুধু সম্পূর্ণ পরিশোধিত বিক্রির পূর্ণ রিফান্ড করা যাবে');
    if(input.expectedAmountMinor!==total)
      fail(409,'STALE_REFUND_AMOUNT','বিলের টাকার পরিমাণ বদলেছে; নতুন করে নিশ্চিত করুন');
    const payment=await tx.query<{paid:string}>(
      'SELECT COALESCE(SUM(amount_minor),0)::text AS paid FROM invoice_payments WHERE shop_id=$1 AND invoice_id=$2',
      [actor.shopId,invoiceId]);
    if(safeMinor(payment.rows[0].paid)!==paid)
      fail(409,'PAYMENT_HISTORY_MISMATCH','বিলের payment history সঠিক নয়');
    const authority=g16RuntimeEnabled()?(await tx.query<{mode:string;epoch:string}>("SELECT mode,epoch::text FROM g16_shop_authority WHERE shop_id=$1",[actor.shopId])).rows[0]:undefined;
    const active=authority?.mode==='ACTIVE';
    let refundBranch:string|null=null;
    const allocationRequired=active&&await immediateAllocationInstalled(tx);
    if(active){
      if(actor.role!=='OWNER'||!principal)fail(403,'G16_IMMEDIATE_REFUND_OWNER_REQUIRED','Owner and authenticated session required');
      if(!input.receivedItems?.length||input.receivedSerials||!input.branchId)fail(422,'G16_IMMEDIATE_REFUND_INSPECTION_REQUIRED','Confirm every original line, actual receiving shelf and refund branch');
      if(input.receivedItems!.some(x=>x.physicalPackIds?.length||x.intactSealsInspected)&&!sealedPackSalesEnabled())fail(409,'G16_IMMEDIATE_REFUND_PACK_DISABLED','Sealed pack refund not enabled');
      if(input.receivedItems!.some(x=>x.serialNumbers?.length)&&process.env.OZZYL_ELECTRONICS_SERIAL_ENABLED!=='1')fail(409,'G16_IMMEDIATE_REFUND_SERIAL_DISABLED','Serial refund not enabled');
      const ready=await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g16_restore_original_immediate_refund(uuid,uuid,uuid,uuid,text,bigint,uuid,jsonb)') IS NOT NULL AS ready");
      if(!ready.rows[0]?.ready)fail(409,'G16_IMMEDIATE_REFUND_SCHEMA_PENDING','Original location refund writer unavailable');
      if(input.receivedItems!.some(x=>x.damagedPackSerialNumbers!==undefined)&&!(await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g16_immediate_damaged_refund_member(uuid,uuid,uuid,boolean)') IS NOT NULL AS ready")).rows[0]?.ready)fail(409,'G16_IMMEDIATE_DAMAGED_PACK_SCHEMA_PENDING','Damaged pack inspection unavailable');
      if(input.receivedItems!.some(x=>x.damagedPackSerialNumbers!==undefined&&x.intactSealsInspected===true)&&!(await tx.query<{ready:boolean}>("SELECT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid=to_regclass('public.g16_immediate_refund_lines') AND attname='damaged_unit_ids' AND NOT attisdropped) AS ready")).rows[0]?.ready)fail(409,'G16_IMMEDIATE_MIXED_PACK_SCHEMA_PENDING','Mixed pack inspection unavailable');
      refundBranch=await g16OriginalPostingBranchTx(tx,actor.shopId,principal,{kind:'REFUND',branchId:input.branchId!,method:input.method,cashShiftId:input.cashShiftId});
      if(allocationRequired&&!(await immediatePaymentSources(tx,actor.shopId,invoiceId,total)).valid)
        fail(409,'G16_IMMEDIATE_PAYMENT_EVIDENCE_INCOMPLETE','Original payment collector, date, branch or amount evidence incomplete');
    }else if(input.branchId||input.cashShiftId||input.receivedItems)fail(409,'G16_IMMEDIATE_REFUND_NOT_ACTIVE','Location refund authority not active');
    const record=await tx.query<StoredRefund>(
      `INSERT INTO refund_records
       (shop_id,invoice_id,actor_user_id,original_cashier_user_id,amount_minor,method,reason,reference${refundBranch?',refund_branch_id':''})
       VALUES($1,$2,$3,$4,$5,$6,$7,$8${refundBranch?',$9':''})
       RETURNING id,invoice_id,amount_minor::text,method,reason,reference,recorded_at`,
      [actor.shopId,invoiceId,actor.id,invoice.cashier_user_id,total,input.method,input.reason,input.reference??null,...(refundBranch?[refundBranch]:[])]);
     // The refund UI submits exact physical serials; price/quantity are always
     // reconstructed from the ORIGINAL immutable invoice, never serial count.
     // For one CARTON, commercial quantity is 1 but physical serial count is 4.
     let restoredLines:number;
     if(active){
       try{const q=await tx.query<{n:number}>('SELECT public.g16_restore_original_immediate_refund($1,$2,$3,$4,$5,$6::bigint,$7,$8::jsonb) AS n',[actor.shopId,invoiceId,record.rows[0].id,actor.id,principal!.sessionHash,authority!.epoch,input.cashShiftId??null,JSON.stringify(input.receivedItems)]);restoredLines=q.rows[0]?.n;if(!Number.isSafeInteger(restoredLines)||restoredLines!==input.receivedItems!.length)fail(409,'G16_IMMEDIATE_REFUND_RESULT_INVALID','Original reversal evidence missing');}
       catch(error){const e=error as {code?:string;message?:string};if(e.code==='42501'||e.code==='23514'||e.code==='23505')fail(e.code==='42501'?403:409,'G16_IMMEDIATE_REFUND_CONFLICT','Original stock or inspection verification failed');throw error;}
     }else{
     restoredLines=await restoreRefundStock(tx,actor.shopId,actor.id,invoiceId);
     const chosen=input.receivedSerials??[];
     const original=chosen.length?await tx.query<{id:string;quantity:string}>(`
       SELECT id,quantity::text FROM invoice_lines
       WHERE shop_id=$1 AND invoice_id=$2 AND id=ANY($3::uuid[])`,
       [actor.shopId,invoiceId,chosen.map(item=>item.invoiceLineId)]):{rows:[]};
     const quantities=new Map(original.rows.map(l=>[l.id,l.quantity]));
     await applyCanonicalFullReturnedSerials(tx,actor.shopId,invoiceId,actor.id,
       chosen.map(item=>{
         const quantity=quantities.get(item.invoiceLineId);
         if(quantity===undefined)
           return fail(409,'SERIAL_RETURN_LINE_MISMATCH','অরিজিনাল ইনভয়েস লাইন পাওয়া যায়নি');
         return {invoiceLineId:item.invoiceLineId,quantity,serialNumbers:item.serialNumbers};
       }));
    }
     const updated=await tx.query(
      "UPDATE invoices SET status='REFUNDED' WHERE shop_id=$1 AND id=$2 AND status='POSTED'",
      [actor.shopId,invoiceId]);
    if(updated.rowCount!==1)fail(409,'INVOICE_STATUS_RACE','বিলের অবস্থা পরিবর্তিত হয়েছে');
    // Same POSTED -> REFUNDED transaction; never issue a second cash refund.
    // If this invoice has coupon proof, the restricted writer records its
    // immutable full reversal BEFORE the original refund commits.
    await g11CompensateCouponInvoiceTx(tx,actor,invoiceId,record.rows[0].id,'FULL_RETURN');
    await compensateLoyaltyInvoiceTx(tx,{shopId:actor.shopId,userId:actor.id,role:actor.role},invoiceId);
    await tx.query(
      'INSERT INTO audit_events(shop_id,user_id,action,target_id,detail,ip_address) VALUES($1,$2,$3,$4,$5,$6)',
      [actor.shopId,actor.id,'BILL_REFUNDED',invoiceId,JSON.stringify({
        refundId:record.rows[0].id,amountMinor:total,method:input.method,recordedOnly:true,
        stockLinesRestored:restoredLines-(active?input.receivedItems!.filter(x=>x.damagedPackSerialNumbers!==undefined&&!x.intactSealsInspected).length:0),
        ...(active?{stockLinesNonrestockable:input.receivedItems!.filter(x=>x.damagedPackSerialNumbers!==undefined&&!x.intactSealsInspected).length,stockLinesMixedCondition:input.receivedItems!.filter(x=>x.damagedPackSerialNumbers!==undefined&&x.intactSealsInspected).length}:{}),reason:redactAuditText(input.reason)
      }),ipAddress]);
    const output=toResult(record.rows[0]);
    if(allocationRequired){
        try{
          const proof=await tx.query<{result:NonNullable<RefundResult['paymentAllocations']>}>(
            'SELECT public.g16_allocate_original_immediate_refund_payment($1,$2,$3,$4,$5) AS result',
            [actor.shopId,invoiceId,record.rows[0].id,actor.id,principal!.sessionHash]);
          const allocations=proof.rows[0]?.result;
          if(!Array.isArray(allocations)||!allocations.length||new Set(allocations.map(a=>a.paymentId)).size!==allocations.length||
             allocations.some(a=>!Number.isSafeInteger(a.amountMinor)||a.amountMinor<=0)||
             allocations.reduce((n,a)=>n+BigInt(a.amountMinor),0n)!==BigInt(total))
            fail(409,'G16_IMMEDIATE_REFUND_ALLOCATION_UNPROVEN','Original payment allocation mismatch');
          output.paymentAllocations=allocations;
          output.paymentAllocationStatus='COMPLETE';
        }catch(error){const e=error as {code?:string};if(e.code==='42501'||e.code==='23514'||e.code==='23505')fail(e.code==='42501'?403:409,'G16_IMMEDIATE_REFUND_ALLOCATION_CONFLICT','Original payment allocation failed');throw error;}
    }
    await tx.query(
      'UPDATE idempotency_keys SET response_json=$1 WHERE shop_id=$2 AND action=$3 AND idem_key=$4',
      [JSON.stringify(output),actor.shopId,action,key]);
    return output;
}
export async function recordFullRefund(
  actor:RefundActor,invoiceId:string,input:RefundRequest,key:string,ipAddress:string|null=null,principal?:G16Principal
):Promise<RefundResult>{
  return g11CouponAwareInvoiceTx(actor.shopId,invoiceId,
    tx=>performFullRefundTx(tx,actor,invoiceId,input,key,ipAddress,principal));
}

/** Read original line custody without mutating refund or stock. */
export async function readImmediateRefundContext(actor:RefundActor,invoiceId:string){
  if(!g16RuntimeEnabled())return {active:false};
  return scopedTx(actor.shopId,async tx=>{
    await recheckMember(tx,actor);
    const mode=await tx.query<{mode:string}>("SELECT mode FROM g16_shop_authority WHERE shop_id=$1",[actor.shopId]);
    if(mode.rows[0]?.mode!=='ACTIVE')return {active:false};
    if(actor.role!=='OWNER')return {active:true,eligible:false,lines:[]};
    const ready=await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g16_restore_original_immediate_refund(uuid,uuid,uuid,uuid,text,bigint,uuid,jsonb)') IS NOT NULL AS ready");
    if(!ready.rows[0]?.ready)return {active:true,eligible:false,lines:[]};
    const bill=await tx.query<{id:string;total:string}>("SELECT id,total_minor::text AS total FROM invoices WHERE shop_id=$1 AND id=$2 AND NOT tracked_order AND status='POSTED' AND total_minor>0 AND total_minor=paid_minor AND issue_branch_id IS NOT NULL",[actor.shopId,invoiceId]);
    if(!bill.rowCount)return {active:true,eligible:false,lines:[]};
    const allocationRequired=await immediateAllocationInstalled(tx);
    const paymentEvidence=allocationRequired?await immediatePaymentSources(tx,actor.shopId,invoiceId,safeMinor(bill.rows[0].total)):null;
    if(paymentEvidence&&!paymentEvidence.valid)return {active:true,eligible:false,lines:[],allocationRequired:true,allocationBlocker:'G16_IMMEDIATE_PAYMENT_EVIDENCE_INCOMPLETE'};
    const rows=await tx.query<{invoiceLineId:string;productId:string;description:string;quantity:string;sourceLocationId:string;locationName:string;serialCount:number;packCount:number;eligible:boolean}>(`
      SELECT l.id AS "invoiceLineId",l.product_id AS "productId",l.description,l.quantity::text AS quantity,
        l.source_location_id AS "sourceLocationId",loc.name AS "locationName",
        (SELECT count(*)::int FROM electronics_serial_units u WHERE u.shop_id=l.shop_id AND u.invoice_line_id=l.id AND u.state='DELIVERED' AND u.handover_line_id IS NULL) AS "serialCount",
        (SELECT count(*)::int FROM electronics_serial_pack_invoice_groups g WHERE g.shop_id=l.shop_id AND g.invoice_line_id=l.id AND g.source_kind='SALE') AS "packCount",
        COALESCE(loc.active AND loc.kind='SALEABLE' AND loc.branch_id=i.issue_branch_id AND p.active AND p.track_stock AND p.unit_code='PCS' AND l.unit_code='PCS'
          AND l.bundle_base_factor IS NULL AND l.scale_base_units IS NULL AND l.reserved_pieces=0
          AND NOT EXISTS(SELECT 1 FROM pharmacy_product_controls x WHERE x.shop_id=l.shop_id AND x.product_id=l.product_id)
          AND NOT EXISTS(SELECT 1 FROM product_pack_allocations x WHERE x.shop_id=l.shop_id AND x.product_id=l.product_id)
          AND EXISTS(SELECT 1 FROM stock_movements s WHERE s.shop_id=l.shop_id AND s.invoice_line_id=l.id AND s.kind='SALE' AND s.location_id=l.source_location_id),false) AS eligible
      FROM invoice_lines l JOIN invoices i ON i.shop_id=l.shop_id AND i.id=l.invoice_id
      LEFT JOIN inventory_locations loc ON loc.shop_id=l.shop_id AND loc.id=l.source_location_id
      LEFT JOIN catalog_products p ON p.shop_id=l.shop_id AND p.id=l.product_id
      WHERE l.shop_id=$1 AND l.invoice_id=$2 ORDER BY l.line_no`,[actor.shopId,invoiceId]);
    const lines=rows.rows;
    const damagedPackAvailable=(await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g16_immediate_damaged_refund_member(uuid,uuid,uuid,boolean)') IS NOT NULL AS ready")).rows[0]?.ready===true;
    const mixedPackAvailable=damagedPackAvailable&&(await tx.query<{ready:boolean}>("SELECT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid=to_regclass('public.g16_immediate_refund_lines') AND attname='damaged_unit_ids' AND NOT attisdropped) AS ready")).rows[0]?.ready===true;
    return {active:true,damagedPackAvailable,mixedPackAvailable,allocationRequired,...(paymentEvidence?{originalPayments:paymentEvidence.sources}:{}),eligible:lines.length>0&&lines.every(l=>l.eligible&&(!l.packCount||sealedPackSalesEnabled())&&(!l.serialCount||process.env.OZZYL_ELECTRONICS_SERIAL_ENABLED==='1')),lines};
  },{isolation:'REPEATABLE READ'});
}
export async function readRefundPolicy(shopId:string,ownerId:string){
  return scopedTx(shopId,async tx=>{
    const member=await tx.query(
      "SELECT 1 FROM memberships WHERE shop_id=$1 AND user_id=$2 AND active=true AND role='OWNER' AND invite_revoked_at IS NULL",
      [shopId,ownerId]);
    if(!member.rowCount)fail(403,'FORBIDDEN','শুধু মালিক পারবেন');
    const r=await tx.query<{cashier_refunds_enabled:boolean}>(
      'SELECT cashier_refunds_enabled FROM shops WHERE id=$1',[shopId]);
    return {cashierRefundsEnabled:r.rows[0]?.cashier_refunds_enabled??false};
  });
}
export async function updateRefundPolicy(
  shopId:string,ownerId:string,input:RefundPolicyRequest,ipAddress:string|null=null
){
  return scopedTx(shopId,async tx=>{
    const owner=await tx.query(
      "SELECT 1 FROM memberships WHERE shop_id=$1 AND user_id=$2 AND active=true AND role='OWNER' AND invite_revoked_at IS NULL FOR SHARE",
      [shopId,ownerId]);
    if(!owner.rowCount)fail(403,'FORBIDDEN','শুধু মালিক অনুমতি পরিবর্তন করতে পারবেন');
    const before=await tx.query<{cashier_refunds_enabled:boolean}>(
      'SELECT cashier_refunds_enabled FROM shops WHERE id=$1 FOR UPDATE',[shopId]);
    if(!before.rowCount)fail(404,'SHOP_NOT_FOUND','দোকান পাওয়া যায়নি');
    await tx.query('UPDATE shops SET cashier_refunds_enabled=$2 WHERE id=$1',
      [shopId,input.cashierRefundsEnabled]);
    await tx.query(
      'INSERT INTO audit_events(shop_id,user_id,action,detail,ip_address) VALUES($1,$2,$3,$4,$5)',
      [shopId,ownerId,'REFUND_POLICY_CHANGED',JSON.stringify({
        from:before.rows[0].cashier_refunds_enabled,to:input.cashierRefundsEnabled,
        reason:redactAuditText(input.reason)
      }),ipAddress]);
    return {cashierRefundsEnabled:input.cashierRefundsEnabled};
  });
}
export async function readInvoiceRefund(
  actor:RefundActor,invoiceId:string
):Promise<RefundResult|null>{
  return scopedTx(actor.shopId,async tx=>{
    await recheckMember(tx,actor);
    const r=await tx.query<StoredRefund>(
      `SELECT r.id,r.invoice_id,r.amount_minor::text,r.method,r.reason,r.reference,r.recorded_at
       FROM refund_records r JOIN invoices i ON i.shop_id=r.shop_id AND i.id=r.invoice_id
       WHERE r.shop_id=$1 AND r.invoice_id=$2 AND NOT i.tracked_order AND i.status='REFUNDED'
         AND r.partial_return_id IS NULL
         AND ($3='OWNER' OR (i.cashier_user_id=$4
           AND (i.created_at AT TIME ZONE 'Asia/Dhaka')::date =
               (transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date))`,
      [actor.shopId,invoiceId,actor.role,actor.id]);
    if(!r.rows[0])return null;
    const output=toResult(r.rows[0]);
    if(actor.role==='OWNER'&&await immediateAllocationInstalled(tx)){
      const {rows}=await tx.query<{paymentId:string;amountMinor:string;valid:boolean}>(`
        SELECT a.payment_id AS "paymentId",a.amount_minor::text AS "amountMinor",
          (a.invoice_id=$2 AND p.invoice_id=$2 AND p.amount_minor>0
            AND a.amount_minor=p.amount_minor+COALESCE((
              SELECT SUM(c.amount_minor) FROM invoice_payments c
              WHERE c.shop_id=p.shop_id AND c.invoice_id=p.invoice_id
                AND c.g16_correction_source_payment_id=p.id),0)) IS TRUE AS valid
        FROM g16_refund_payment_allocations a JOIN invoice_payments p ON p.shop_id=a.shop_id AND p.id=a.payment_id
        WHERE a.shop_id=$1 AND a.refund_id=$3 ORDER BY a.payment_id`,[actor.shopId,invoiceId,output.id]);
      const complete=rows.length>0&&rows.every(a=>a.valid&&/^[1-9][0-9]*$/.test(a.amountMinor))
        &&rows.reduce((n,a)=>n+BigInt(a.amountMinor),0n)===BigInt(output.amountMinor);
      output.paymentAllocationStatus=complete?'COMPLETE':'UNKNOWN_OR_INCOMPLETE';
      if(complete)output.paymentAllocations=rows.map(a=>({paymentId:a.paymentId,amountMinor:safeMinor(a.amountMinor)}));
    }
    return output;
  },{isolation:'REPEATABLE READ'});
}
