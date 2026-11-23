import {readOriginalPackInvoiceGroupsTx,sealedPackSalesEnabled} from './commerce/serial-pack-sales.js';
import {readOriginalInvoiceSerialsTx} from './commerce/serial-invoice-history.js';
import {readOriginalInvoiceBatchesTx} from './pharmacy/invoice-batch-history.js';
import {createHash} from 'node:crypto';
import type {SerialWarrantyCarryover} from './electronics-serial-domain.js';
import {allocateCanonicalInvoiceSerials,handoverCanonicalSerials,releaseAllCanonicalInvoiceSerials} from './electronics-serial-canonical.js';
import type {PoolClient} from 'pg';
import {scopedTx} from './db.js';
import {resolveCheckoutCustomer} from './customer-repository.js';
import {HttpError} from './http-error.js';
import {calculateLines,quantityMills} from './money.js';
import {reportMinor} from './report-money.js';
import {resolveSellingUnitCheckoutLinesTx} from './selling-unit-checkout.js';
import {expandMixedBundleCheckoutTx} from './commerce/mus03-bundle-expansion.js';
import {validateScaleInvoiceLineTx} from './commerce/mus04-scale-scan.js';
import {calculateBillDiscount} from './bill-discount.js';
import {readTaxPolicy} from './retail/tax-service.js';
import {attributePostedCashPayment} from './retail/cash-shift-repository.js';
import {prepareG16NewOrderTx,resolveG16ExistingOrderTx,g16CrossBranchOrderReadyTx,g16CrossBranchPartialReturnReadyTx,g16AllRemoteIssueReadyTx,type G16OrderContext} from './branch/g16-tracked-order.js';
import type {ShopActor} from './auth.js';
import type {G16Principal} from './branch/g16-common.js';
import {g16OriginalPostingBranchTx} from './branch/g16-finance-original-posting.js';
import {g16RuntimeEnabled} from './branch/g16-immediate-sale.js';
import {expandG16SourceAllocations} from './branch/g16-source-allocation.js';
import type {
  CreateTrackedOrderInput,OrderPaymentInput,TrackedOrderDto,TrackedOrderLineDto,
  TrackedOrderDetailResponse,TrackedOrderPaymentDto,TrackedOrderHandoverDto,
  TrackedOrderListResponse,TrackedOrderFinancialSummary,TrackedOrderHandoverInput
} from '../shared/order-delivery-contract.js';

export type OrderTx=PoolClient;
/** Agent 02's stock engine is the ONLY writer of catalog reservations, invoice
 * line reservations, delivered quantities, immutable handover lines and SALE movements.
 * Master 00 passes those three actual exports into this port in one scopedTx.
 */
export interface OrderStockPort {
  reserveTrackedOrderStock(tx:OrderTx,shopId:string,invoiceId:string,ctx?:G16OrderContext|null):
    Promise<{invoiceId:string;reservedByLine:Array<{invoiceLineId:string;productId:string;pieces:number}>}>;
  handoverTrackedOrderStock(tx:OrderTx,shopId:string,invoiceId:string,handoverId:string,
    items:TrackedOrderHandoverInput['items'],actorId:string,ctx?:G16OrderContext|null):
    Promise<{invoiceId:string;handoverId:string;replayed:boolean;items:Array<{
      invoiceLineId:string;handoverLineId:string;quantity:string;stockPieces:number
    }> }>;
  releaseUnpaidUndeliveredOrderStock(tx:OrderTx,shopId:string,invoiceId:string,ctx?:G16OrderContext|null):
    Promise<{invoiceId:string;releasedByProduct:Array<{productId:string;pieces:number}>;alreadyReleased:boolean}>;
}
export function orderFail(code:string,message:string,status=409):never{throw new HttpError(status,code,message);}
const n=(v:unknown):number=>{
  const x=Number(v);if(!Number.isSafeInteger(x)||x<0)orderFail('AMOUNT_OVERFLOW','টাকা বা পরিমাণ নিরাপদ সীমা অতিক্রম করেছে',422);return x;
};
const iso=(v:unknown)=>v instanceof Date?v.toISOString():String(v);
const dhakaToday=()=>new Date(Date.now()+6*3600_000).toISOString().slice(0,10);
// Refund cash is always read from the ONE original refund_records ledger;
// noncash credit combines terminal and repeatable partial-return events.
// The worklist and detail share this conservative preflight. No deadline is inferred.
// Original authorization and reservation conservation are still checked by the cancellation writer.
const expiryEligibleSql=`i.status='POSTED' AND i.tracked_order=true AND i.paid_minor=0
  AND i.delivery_stage IN ('PENDING','READY') AND i.handover_method IN ('PICKUP_LATER','SHIP_LATER')
  AND (to_jsonb(i)->>'issue_branch_id') IS NOT NULL
  AND (to_jsonb(i)->>'reservation_expires_on')::date<(clock_timestamp() AT TIME ZONE 'Asia/Dhaka')::date
  AND NOT EXISTS(SELECT 1 FROM invoice_payments p WHERE p.shop_id=i.shop_id AND p.invoice_id=i.id)
  AND NOT EXISTS(SELECT 1 FROM invoice_handovers h WHERE h.shop_id=i.shop_id AND h.invoice_id=i.id)
  AND NOT EXISTS(SELECT 1 FROM invoice_order_partial_returns r WHERE r.shop_id=i.shop_id AND r.invoice_id=i.id)
  AND NOT EXISTS(SELECT 1 FROM invoice_order_returns r WHERE r.shop_id=i.shop_id AND r.invoice_id=i.id)
  AND NOT EXISTS(SELECT 1 FROM refund_records r WHERE r.shop_id=i.shop_id AND r.invoice_id=i.id)
  AND EXISTS(SELECT 1 FROM invoice_lines l WHERE l.shop_id=i.shop_id AND l.invoice_id=i.id AND l.requires_delivery)
  AND NOT EXISTS(SELECT 1 FROM invoice_lines l WHERE l.shop_id=i.shop_id AND l.invoice_id=i.id
    AND (NOT l.requires_delivery OR l.delivered_quantity<>0 OR l.reserved_pieces<=0 OR l.product_id IS NULL OR (to_jsonb(l)->>'source_location_id') IS NULL))`;
const orderSelect=`SELECT i.*,
  (COALESCE((SELECT SUM(credit_minor) FROM invoice_order_returns r
    WHERE r.shop_id=i.shop_id AND r.invoice_id=i.id),0)
   +COALESCE((SELECT SUM(credit_minor) FROM invoice_order_partial_returns p
    WHERE p.shop_id=i.shop_id AND p.invoice_id=i.id),0)) AS return_credit_minor,
  (SELECT COALESCE(SUM(amount_minor),0) FROM refund_records r
    WHERE r.shop_id=i.shop_id AND r.invoice_id=i.id) AS return_refund_minor,
  to_char(i.expected_delivery_on,'YYYY-MM-DD') AS expected_date,
  to_char(i.payment_due_on,'YYYY-MM-DD') AS payment_due_date,
  to_jsonb(i)->>'reservation_expires_on' AS reservation_expiry_date,
  COALESCE((to_jsonb(i)->>'reservation_expires_on')::date<(clock_timestamp() AT TIME ZONE 'Asia/Dhaka')::date,false) AS reservation_expiry_due,
  COALESCE((${expiryEligibleSql}),false) AS reservation_expiry_eligible FROM invoices i`;
type ReturnAmounts={creditAdjustmentMinor:number;refundedMinor:number;netReceivedMinor:number;adjustedTotalMinor:number};
type ReturnedLine=TrackedOrderLineDto&{
  returnedQuantity:string;returnedUnhandedQuantity:string;returnedReceivedQuantity:string;
  netDeliveredQuantity:string
};
function paymentState(total:number,paid:number):'UNPAID'|'PARTIAL'|'PAID'{
  return paid===0?'UNPAID':paid===total?'PAID':'PARTIAL';
}
const deliveredMills=(value:string)=>/^0(?:\.0{1,3})?$/.test(value)?0n:quantityMills(value);
const asQty=(value:bigint)=>String(value/1000n)+(value%1000n===0n?'':'.'+String(value%1000n).padStart(3,'0').replace(/0+$/,''));
function deliveryState(lines:TrackedOrderLineDto[]):TrackedOrderDto['deliveryStatus']{
  const needed=lines.filter(l=>l.requiresDelivery) as ReturnedLine[];
  if(!needed.length)return 'NOT_REQUIRED';
  const delivered=needed.filter(l=>deliveredMills(l.netDeliveredQuantity)>0n);
  return needed.every(l=>
    deliveredMills(l.netDeliveredQuantity)===
      quantityMills(l.quantity)-deliveredMills(l.returnedQuantity))?'DELIVERED':
    delivered.length?'PARTIAL':'NOT_DELIVERED';
}
function lineDto(r:any):ReturnedLine{
  const returnedUnhanded=deliveredMills(String(r.returned_unhanded_quantity??'0'));
  const returnedReceived=deliveredMills(String(r.returned_received_quantity??'0'));
  const delivered=deliveredMills(String(r.delivered_quantity));
  if(returnedReceived>delivered||returnedUnhanded+delivered>quantityMills(String(r.quantity)))
    orderFail('RETURN_HISTORY_MISMATCH','মেমোর ফেরতের পরিমাণ মূল হস্তান্তরের সঙ্গে মেলেনি');
  return {id:r.id,description:r.description,productId:r.product_id,...(r.source_location_id?{sourceLocationId:r.source_location_id}:{}),unitCode:r.unit_code??'PCS',
    sellingUnitId:r.selling_unit_id??null,sellingUnitCode:r.selling_unit_code??null,
    sellingFactor:r.selling_factor??null,sellingUnitVersion:r.selling_unit_version?Number(r.selling_unit_version):null,
    sellingQuantity:r.selling_quantity??null,sellingUnitPriceMinor:r.selling_unit_price_minor??null,
    sellingPriceTier:r.selling_price_tier??null,baseStockUnits:r.base_stock_units??null,
    quantity:String(r.quantity),
    deliveredQuantity:String(r.delivered_quantity),reservedPieces:n(r.reserved_pieces),requiresDelivery:r.requires_delivery,
    unitPriceMinor:n(r.unit_price_minor),lineTotalMinor:n(r.total_minor),
    returnedQuantity:asQty(returnedUnhanded+returnedReceived),
    returnedUnhandedQuantity:asQty(returnedUnhanded),
    returnedReceivedQuantity:asQty(returnedReceived),
    netDeliveredQuantity:asQty(delivered-returnedReceived)};
}
function orderDto(r:any,lines:TrackedOrderLineDto[]):TrackedOrderDto&ReturnAmounts{
  const total=n(r.total_minor),paid=n(r.paid_minor);
  const credit=n(r.return_credit_minor??0),refund=n(r.return_refund_minor??0);
  const adjusted=total-credit,net=paid-refund;
  if(adjusted<0||net<0||net>adjusted)
    orderFail('RETURN_FINANCIAL_DRIFT','বিলের credit/refund/collection ইতিহাস মেলেনি');
  return {invoiceId:r.id,invoiceNumber:String(r.invoice_no).padStart(6,'0'),shopId:r.shop_id,
    status:r.status,customerName:r.customer_name,customerPhone:r.customer_phone,
    handoverMethod:r.handover_method,expectedDeliveryOn:r.expected_date,paymentDueOn:r.payment_due_date,
    ...(r.reservation_expiry_date?{reservationExpiresOn:r.reservation_expiry_date,reservationExpiryDue:r.status==='POSTED'&&r.reservation_expiry_due===true,reservationExpiryEligible:r.reservation_expiry_eligible===true}:{}),
    ...(r.reservation_auto_release_by?{autoReleaseReservation:true as const}:{}),
    deliveryStage:r.delivery_stage,deliveryStatus:deliveryState(lines),paymentStatus:paymentState(adjusted,net),
    totalMinor:total,discountMinor:n(r.discount_minor),discountMode:r.discount_mode,discountRateBps:n(r.discount_rate_bps),receivedMinor:paid,
    dueMinor:r.status==='POSTED'?adjusted-net:0,lineItems:lines,deliveryNote:r.delivery_note,
    creditAdjustmentMinor:credit,refundedMinor:refund,netReceivedMinor:net,adjustedTotalMinor:adjusted,
    createdAt:iso(r.created_at),updatedAt:iso(r.updated_at)};
}
export async function recheckOrderActor(tx:OrderTx,actor:ShopActor,write:boolean,ownerOnly:boolean){
  const r=await tx.query('SELECT m.role,m.active,s.active_until,s.subscription_mode,s.subscription_disabled_at FROM shops s JOIN memberships m ON m.shop_id=s.id WHERE s.id=$1 AND m.user_id=$2 AND m.invite_revoked_at IS NULL FOR SHARE OF s,m',[actor.shopId,actor.id]);
  if(!r.rowCount||!r.rows[0].active||(ownerOnly&&r.rows[0].role!=='OWNER'))
    orderFail('FORBIDDEN','এই দোকানের অনুমতি নেই',403);
  if(write&&(r.rows[0].subscription_disabled_at||
    (r.rows[0].subscription_mode!=='ONGOING'&&new Date(r.rows[0].active_until).getTime()<=Date.now())))
    orderFail('SUBSCRIPTION_EXPIRED','দোকানের সাবস্ক্রিপশন শেষ',403);
  return r.rows[0].role as 'OWNER'|'CASHIER';
}
export function orderRead<T>(actor:ShopActor,fn:(tx:OrderTx)=>Promise<T>):Promise<T>{
  return scopedTx(actor.shopId,async tx=>{await recheckOrderActor(tx,actor,false,true);return fn(tx);},{isolation:'REPEATABLE READ'});
}
export function orderWrite<T>(actor:ShopActor,ownerOnly:boolean,fn:(tx:OrderTx)=>Promise<T>):Promise<T>{
  return scopedTx(actor.shopId,async tx=>{await recheckOrderActor(tx,actor,true,ownerOnly);return fn(tx);});
}
export async function orderIdempotent<T extends object>(
  tx:OrderTx,shop:string,actor:string,key:string,operation:string,payload:unknown,fn:()=>Promise<T>
):Promise<T&{replayed:boolean}>{
  const action='order_delivery_v1';
  const hash=createHash('sha256').update(JSON.stringify({actor,operation,payload})).digest('hex');
  const inserted=await tx.query('INSERT INTO idempotency_keys(shop_id,action,idem_key,request_hash) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING idem_key',[shop,action,key,hash]);
  const check=await tx.query('SELECT request_hash,response_json FROM idempotency_keys WHERE shop_id=$1 AND action=$2 AND idem_key=$3 FOR UPDATE',[shop,action,key]);
  if(!check.rowCount||check.rows[0].request_hash!==hash)
    orderFail('IDEMPOTENCY_MISMATCH','একই Idempotency-Key ভিন্ন কাজে ব্যবহার করা যাবে না',409);
  if(!inserted.rowCount){
    if(check.rows[0].response_json!==null)return {...check.rows[0].response_json,replayed:true};
    orderFail('IDEMPOTENCY_IN_PROGRESS','আগের অনুরোধ অসম্পূর্ণ',409);
  }
  const result=await fn();
  await tx.query('UPDATE idempotency_keys SET response_json=$4 WHERE shop_id=$1 AND action=$2 AND idem_key=$3',
    [shop,action,key,JSON.stringify(result)]);
  return {...result,replayed:false};
}
async function audit(tx:OrderTx,shop:string,user:string,action:string,target:string,detail:object={}){
  await tx.query('INSERT INTO audit_events(shop_id,user_id,action,target_id,detail) VALUES($1,$2,$3,$4,$5::jsonb)',
    [shop,user,action,target,JSON.stringify(detail)]);
}
async function requiredInvoice(tx:OrderTx,shop:string,id:string,lock=false){
  const r=await tx.query(orderSelect+' WHERE i.shop_id=$1 AND i.id=$2 AND i.tracked_order=true'+(lock?' FOR UPDATE OF i':''),[shop,id]);
  if(!r.rowCount)orderFail('NOT_FOUND','অর্ডার পাওয়া যায়নি',404);
  return r.rows[0];
}
async function invoiceLines(tx:OrderTx,shop:string,id:string){
  const r=await tx.query(`SELECT l.id,l.description,l.product_id,l.unit_code,l.quantity::text AS quantity,
    l.delivered_quantity::text AS delivered_quantity,l.requires_delivery,l.reserved_pieces,
    l.unit_price_minor,l.total_minor,
    to_jsonb(l)->>'source_location_id' AS source_location_id,
    to_jsonb(l)->>'selling_unit_id' AS selling_unit_id,
    to_jsonb(l)->>'selling_unit_code' AS selling_unit_code,
    to_jsonb(l)->>'selling_quantity' AS selling_quantity,
    to_jsonb(l)->>'selling_unit_price_minor' AS selling_unit_price_minor,
    COALESCE(to_jsonb(l)->>'selling_factor',to_jsonb(l)->>'bundle_base_factor') AS selling_factor,
    to_jsonb(l)->>'selling_unit_version' AS selling_unit_version,
    to_jsonb(l)->>'selling_price_tier' AS selling_price_tier,
    to_jsonb(l)->>'base_stock_units' AS base_stock_units,
    (SELECT COALESCE(SUM(p.unhanded_quantity),0)::text
       FROM invoice_order_partial_return_lines p WHERE p.shop_id=l.shop_id
         AND p.invoice_id=l.invoice_id AND p.invoice_line_id=l.id) AS returned_unhanded_quantity,
    (SELECT COALESCE(SUM(p.received_quantity),0)::text
       FROM invoice_order_partial_return_lines p WHERE p.shop_id=l.shop_id
         AND p.invoice_id=l.invoice_id AND p.invoice_line_id=l.id) AS returned_received_quantity
    FROM invoice_lines l WHERE l.shop_id=$1 AND l.invoice_id=$2 ORDER BY l.line_no`,[shop,id]);
  const groups=await readOriginalPackInvoiceGroupsTx(tx,shop,id);
  const serialHistory=await readOriginalInvoiceSerialsTx(tx,shop,id);
  const batchHistory=await readOriginalInvoiceBatchesTx(tx,shop,id);
  return r.rows.map(row=>({...lineDto(row),...(groups.has(row.id)?{sealedPackGroups:groups.get(row.id)}:{}),...(serialHistory.has(row.id)?{originalSerials:serialHistory.get(row.id)}:{}),...(batchHistory.has(row.id)?{originalBatches:batchHistory.get(row.id)}:{})}));
}
export async function orderDetail(tx:OrderTx,shop:string,id:string):Promise<TrackedOrderDetailResponse>{
  const invoice=await requiredInvoice(tx,shop,id),lines=await invoiceLines(tx,shop,id);
  const pays=await tx.query("SELECT id,invoice_id,amount_minor,method,to_char(received_on,'YYYY-MM-DD') AS day,received_at,received_by,reference FROM invoice_payments WHERE shop_id=$1 AND invoice_id=$2 AND amount_minor>=0 AND (to_jsonb(invoice_payments)->>'g16_correction_paired_payment_id') IS NULL ORDER BY received_at,id",[shop,id]);
  const handovers=await tx.query("SELECT id,invoice_id,to_char(handed_over_on,'YYYY-MM-DD') AS day,recorded_at,actor_user_id,recipient_name,note FROM invoice_handovers WHERE shop_id=$1 AND invoice_id=$2 ORDER BY recorded_at,id",[shop,id]);
  const handLines=await tx.query('SELECT handover_id,invoice_line_id,quantity::text AS quantity FROM invoice_handover_lines WHERE shop_id=$1 AND invoice_id=$2',[shop,id]);
  const audits=await tx.query("SELECT id,action,user_id,created_at,detail FROM audit_events WHERE shop_id=$1 AND target_id=$2 AND action LIKE 'ORDER_%' ORDER BY created_at,id",[shop,id]);
  const payments:TrackedOrderPaymentDto[]=pays.rows.map(p=>({
    id:p.id,invoiceId:p.invoice_id,amountMinor:n(p.amount_minor),method:p.method,receivedOn:p.day,
    receivedAt:iso(p.received_at),reference:p.reference,receivedByUserId:p.received_by,recordedAt:iso(p.received_at)
  }));
  const handoversDto:TrackedOrderHandoverDto[]=handovers.rows.map(h=>({
    id:h.id,invoiceId:h.invoice_id,handedOverOn:h.day,recordedAt:iso(h.recorded_at),
    actorUserId:h.actor_user_id,recipientName:h.recipient_name,note:h.note,
    items:handLines.rows.filter(l=>l.handover_id===h.id).map(l=>({invoiceLineId:l.invoice_line_id,quantity:l.quantity}))
  }));
  let g16HandoverLineSources:TrackedOrderDetailResponse['g16HandoverLineSources'];
  if(g16RuntimeEnabled()&&invoice.issue_branch_id&&lines.some(l=>l.sourceLocationId)&&await g16CrossBranchOrderReadyTx(tx)){
    const sources=await tx.query<NonNullable<TrackedOrderDetailResponse['g16HandoverLineSources']>[number]>(`SELECT l.id AS "invoiceLineId",
      loc.id AS "locationId",loc.name AS "locationName",b.id AS "branchId",b.name AS "branchName"
      FROM invoice_lines l JOIN inventory_locations loc ON loc.shop_id=l.shop_id AND loc.id=l.source_location_id
      JOIN branches b ON b.shop_id=loc.shop_id AND b.id=loc.branch_id
      WHERE l.shop_id=$1 AND l.invoice_id=$2 AND l.requires_delivery ORDER BY l.line_no`,[shop,id]);
    if(sources.rows.some(s=>s.branchId!==invoice.issue_branch_id))g16HandoverLineSources=sources.rows;
  }
  const sourceAllocationGroups=audits.rows.find(a=>a.action==='ORDER_CREATED')?.detail?.sourceAllocationGroups as TrackedOrderDetailResponse['g16SourceAllocationGroups'];
  const validGroups=Array.isArray(sourceAllocationGroups)&&sourceAllocationGroups.length>0&&sourceAllocationGroups.every(g=>
    Array.isArray(g.parts)&&g.parts.length>1&&g.parts.every(p=>lines.some(l=>l.id===p.invoiceLineId&&l.productId===g.productId&&
      l.unitPriceMinor===g.unitPriceMinor&&l.sourceLocationId===p.sourceLocationId&&Number(l.quantity)===Number(p.quantity)))&&
      g.parts.reduce((n,p)=>n+quantityMills(p.quantity),0n)===quantityMills(g.quantity));
  return {order:orderDto(invoice,lines),payments,handovers:handoversDto,...(g16HandoverLineSources?{g16HandoverLineSources}:{}),
    ...(validGroups?{g16SourceAllocationGroups:sourceAllocationGroups}:{}),
    audit:audits.rows.map(a=>({id:a.id,action:a.action,actorUserId:a.user_id,createdAt:iso(a.created_at),reason:a.detail?.reason??null,...(a.detail?.reservationExpired===true?{reservationExpired:true,expiresOn:a.detail.expiresOn}:{})}))};
}
/** Owner can view all orders. A cashier may view only their own invoices issued today;
 * this preserves the legacy reprint access boundary without exposing historic dues.
 */
export async function orderDetailForActor(actor:ShopActor,id:string):Promise<TrackedOrderDetailResponse>{
  return scopedTx(actor.shopId,async tx=>{
    const role=await recheckOrderActor(tx,actor,false,false);
    if(role==='CASHIER'){
      const permitted=await tx.query(
        "SELECT 1 FROM invoices WHERE shop_id=$1 AND id=$2 AND tracked_order=true AND cashier_user_id=$3 AND (created_at AT TIME ZONE 'Asia/Dhaka')::date=(now() AT TIME ZONE 'Asia/Dhaka')::date",
        [actor.shopId,id,actor.id]);
      if(!permitted.rowCount)orderFail('NOT_FOUND','অর্ডার পাওয়া যায়নি',404);
    }
    let detail=await orderDetail(tx,actor.shopId,id);
    if(role!=='OWNER'||!g16RuntimeEnabled())return detail;
    const allocReady=await tx.query<{ready:boolean}>(`SELECT EXISTS(SELECT 1 FROM g16_shop_authority WHERE shop_id=$1 AND mode='ACTIVE')
      AND to_regprocedure('public.g16_allocate_original_return_payment(uuid,uuid,uuid,uuid,text,jsonb)') IS NOT NULL AS ready`,[actor.shopId]);
    if(allocReady.rows[0]?.ready){
      const scope=[actor.shopId,id];
      const unpaired=await tx.query<{minor:string}>(`SELECT COALESCE(sum(f.amount_minor-COALESCE(a.linked,0)),0)::text AS minor
        FROM refund_records f LEFT JOIN LATERAL(SELECT sum(amount_minor::numeric) linked FROM g16_refund_payment_allocations
         WHERE shop_id=f.shop_id AND refund_id=f.id) a ON true WHERE f.shop_id=$1 AND f.invoice_id=$2`,scope);
      const sources=await tx.query<{paymentId:string;method:string;collectedBranchId:string;receivedAt:Date;remainingMinor:string}>(`SELECT p.id AS "paymentId",p.method,p.collected_branch_id AS "collectedBranchId",p.received_at AS "receivedAt",
        (p.amount_minor-COALESCE(a.linked,0)-COALESCE((SELECT SUM(-c.amount_minor) FROM invoice_payments c WHERE c.shop_id=p.shop_id AND (to_jsonb(c)->>'g16_correction_source_payment_id')=p.id::text),0))::text AS "remainingMinor" FROM invoice_payments p
        LEFT JOIN LATERAL(SELECT sum(amount_minor::numeric) linked FROM g16_refund_payment_allocations WHERE shop_id=p.shop_id AND payment_id=p.id) a ON true
        WHERE p.shop_id=$1 AND p.invoice_id=$2 AND p.amount_minor>=0 AND p.method IN('CASH','MANUAL_BANK','MANUAL_MOBILE')
          AND p.collected_branch_id IS NOT NULL AND p.received_at IS NOT NULL AND p.received_by IS NOT NULL ORDER BY p.received_at,p.id`,scope);
      const history=await tx.query<{refundId:string;paymentId:string;amountMinor:string;actorUserId:string;recordedAt:Date}>(`SELECT refund_id AS "refundId",payment_id AS "paymentId",amount_minor::text AS "amountMinor",actor_user_id AS "actorUserId",recorded_at AS "recordedAt"
        FROM g16_refund_payment_allocations WHERE shop_id=$1 AND invoice_id=$2 ORDER BY recorded_at,refund_id,payment_id`,scope);
      const unallocatedRefundMinor=unpaired.rows[0].minor;
      const eligibleCount=await tx.query<{count:string}>(`SELECT COUNT(*)::text AS count FROM invoice_payments WHERE shop_id=$1 AND invoice_id=$2 AND amount_minor>0`,scope);
       const historyComplete=unallocatedRefundMinor==='0'&&sources.rows.length===Number(eligibleCount.rows[0]?.count??-1)&&sources.rows.every(p=>/^\d+$/.test(p.remainingMinor));
      detail={...detail,g16RefundAllocation:{available:detail.order.status==='POSTED'&&historyComplete,
        historyComplete,unallocatedRefundMinor,sources:sources.rows.map(p=>({...p,receivedAt:iso(p.receivedAt)})),
        history:history.rows.map(p=>({...p,amountMinor:n(p.amountMinor),recordedAt:iso(p.recordedAt)}))}};
    }
    if(detail.order.status!=='POSTED')return detail;
    const authority=await tx.query<{mode:string;ready:boolean;partialReady:boolean;serialReady:boolean;mixedReady:boolean;partialSerialReady:boolean}>(`SELECT mode,
      to_regprocedure('public.g16_apply_original_partial_return(uuid,uuid,uuid,uuid,text,bigint,uuid,jsonb)') IS NOT NULL AS "partialReady",
      to_regprocedure('public.g16_apply_exact_serial_partial_return(uuid,uuid,uuid,uuid,uuid,jsonb)') IS NOT NULL AS "partialSerialReady",
      to_regprocedure('public.g16_restore_original_mixed_full_return(uuid,uuid,uuid,uuid,text,bigint,uuid,uuid,jsonb)') IS NOT NULL AS "mixedReady",
      to_regprocedure('public.g16_serial_full_return_history_guard()') IS NOT NULL AS "serialReady",
      to_regprocedure('public.g16_restore_original_full_tracked_return(uuid,uuid,uuid,uuid,text,bigint,uuid,uuid,jsonb)') IS NOT NULL AS ready
      FROM g16_shop_authority WHERE shop_id=$1`,[actor.shopId]);
    if(authority.rows[0]?.mode!=='ACTIVE')return detail;
    // Pharmacy has a narrower original partial-return writer. Do not admit
    // FULL_RETURN through the ordinary non-pharmacy location capability.
    if(authority.rows[0].partialReady&&(await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.pharmacy_g16_verify_customer_return()') IS NOT NULL AS ready")).rows[0]?.ready){
      const pharmacyLoc=await tx.query<{id:string;name:string;branchId:string}>(`SELECT loc.id,loc.name,loc.branch_id AS "branchId"
        FROM invoice_lines l JOIN invoices i ON i.shop_id=l.shop_id AND i.id=l.invoice_id
        JOIN inventory_locations loc ON loc.shop_id=l.shop_id AND loc.id=l.source_location_id
        JOIN catalog_products p ON p.shop_id=l.shop_id AND p.id=l.product_id
        WHERE l.shop_id=$1 AND l.invoice_id=$2 AND l.requires_delivery AND l.unit_code='PCS'
          AND l.bundle_base_factor IS NULL AND l.scale_base_units IS NULL AND p.active AND p.track_stock
          AND p.unit_code='PCS' AND loc.active AND loc.kind='SALEABLE' AND loc.branch_id=i.issue_branch_id
          AND NOT EXISTS(SELECT 1 FROM electronics_product_profiles e WHERE e.shop_id=p.shop_id AND e.product_id=p.id AND e.serial_tracking_enabled)
          AND NOT EXISTS(SELECT 1 FROM electronics_serial_units e WHERE e.shop_id=p.shop_id AND e.product_id=p.id)
          AND NOT EXISTS(SELECT 1 FROM product_pack_allocations e WHERE e.shop_id=p.shop_id AND e.product_id=p.id)
        GROUP BY loc.id,loc.name,loc.branch_id
        HAVING count(*)=(SELECT count(*) FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2)
          AND bool_or(EXISTS(SELECT 1 FROM pharmacy_product_controls c WHERE c.shop_id=p.shop_id AND c.product_id=p.id))`,[actor.shopId,id]);
      if(pharmacyLoc.rows.length===1)return {...detail,g16FullReturnLocation:null,g16PartialReturnLocation:pharmacyLoc.rows[0],g16PartialReturnEnabled:true};
    }
    if(!authority.rows[0].ready)return {...detail,g16FullReturnLocation:null,g16PartialReturnEnabled:false};
    const packReturnReady=sealedPackSalesEnabled()&&Boolean((await tx.query<{ready:boolean}>("SELECT to_regclass('public.electronics_serial_pack_return_inspections') IS NOT NULL AS ready")).rows[0]?.ready);
    const packLines=packReturnReady?detail.order.lineItems.filter(l=>l.sealedPackGroups?.length&&l.sealedPackGroups.length===Number(l.quantity)).map(l=>l.id):[];
    const loc=await tx.query<{id:string;name:string;branchId:string}>(`SELECT loc.id,loc.name,loc.branch_id AS "branchId"
       FROM invoice_lines l JOIN invoices i ON i.shop_id=l.shop_id AND i.id=l.invoice_id
       JOIN inventory_locations loc ON loc.shop_id=l.shop_id AND loc.id=l.source_location_id
       JOIN catalog_products p ON p.shop_id=l.shop_id AND p.id=l.product_id
       WHERE l.shop_id=$1 AND l.invoice_id=$2 AND l.requires_delivery AND l.unit_code='PCS'
          AND l.bundle_base_factor IS NULL AND l.scale_base_units IS NULL
          AND loc.active AND loc.kind='SALEABLE' AND loc.branch_id=i.issue_branch_id AND p.active AND p.track_stock AND p.unit_code='PCS'
          AND (l.id=ANY($3::uuid[]) OR (NOT EXISTS(SELECT 1 FROM electronics_product_profiles x WHERE x.shop_id=p.shop_id AND x.product_id=p.id AND x.serial_tracking_enabled)
             AND NOT EXISTS(SELECT 1 FROM electronics_serial_units x WHERE x.shop_id=p.shop_id AND x.product_id=p.id))
             ${(packLines.length===0||authority.rows[0].mixedReady)&&authority.rows[0].serialReady&&process.env.OZZYL_ELECTRONICS_SERIAL_ENABLED==='1'? `OR (
               COALESCE(l.selling_factor,1)=1 AND l.quantity<=500
               AND EXISTS(SELECT 1 FROM electronics_product_profiles x WHERE x.shop_id=p.shop_id AND x.product_id=p.id AND x.serial_tracking_enabled)
               AND (SELECT count(*) FROM electronics_serial_units u
                 JOIN electronics_serial_pack_memberships m ON m.shop_id=u.shop_id AND m.unit_id=u.id AND m.product_id=u.product_id AND m.receipt_line_id=u.receipt_line_id
                 WHERE u.shop_id=l.shop_id AND u.invoice_line_id=l.id AND u.product_id=l.product_id
                   AND u.state IN('ALLOCATED','DELIVERED') AND m.box_id IS NULL AND u.custody_phase IN('ORIGIN','AT_LOCATION')
                   AND COALESCE(u.custody_location_id,m.location_id)=l.source_location_id)=l.quantity-COALESCE((SELECT sum(pl.quantity) FROM invoice_order_partial_return_lines pl WHERE pl.shop_id=l.shop_id AND pl.invoice_line_id=l.id),0)
             )` : ''})
          AND NOT EXISTS(SELECT 1 FROM pharmacy_product_controls x WHERE x.shop_id=p.shop_id AND x.product_id=p.id)
          AND NOT EXISTS(SELECT 1 FROM product_pack_allocations x WHERE x.shop_id=p.shop_id AND x.product_id=p.id)
       GROUP BY loc.id,loc.name,loc.branch_id
       HAVING count(*)=(SELECT count(*) FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2)`,[actor.shopId,id,packLines]);
    if(loc.rows.length===1)return {...detail,g16FullReturnLocation:loc.rows[0],g16PartialReturnEnabled:authority.rows[0].partialReady&&loc.rows.length===1&&((authority.rows[0].partialSerialReady&&process.env.OZZYL_ELECTRONICS_SERIAL_ENABLED==='1')||(!packLines.length&&!(await tx.query<{special:boolean}>(`SELECT EXISTS(SELECT 1 FROM invoice_lines l WHERE l.shop_id=$1 AND l.invoice_id=$2 AND (EXISTS(SELECT 1 FROM electronics_product_profiles x WHERE x.shop_id=l.shop_id AND x.product_id=l.product_id AND x.serial_tracking_enabled) OR EXISTS(SELECT 1 FROM electronics_serial_units x WHERE x.shop_id=l.shop_id AND x.product_id=l.product_id))) AS special`,[actor.shopId,id])).rows[0]?.special))};
    const multi=await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g16_restore_original_multilocation_return(uuid,uuid,uuid,uuid,text,bigint,uuid,jsonb)') IS NOT NULL AS ready");
    if(!multi.rows[0]?.ready)return {...detail,g16FullReturnLocation:null,g16PartialReturnEnabled:false};
    const crossBranchReady=actor.role==='OWNER'&&await g16CrossBranchOrderReadyTx(tx);
    const shelves=await tx.query<{invoiceLineId:string;id:string;name:string;branchId:string}>(`SELECT l.id AS "invoiceLineId",loc.id,loc.name,loc.branch_id AS "branchId"
      FROM invoice_lines l JOIN invoices i ON i.shop_id=l.shop_id AND i.id=l.invoice_id
      JOIN inventory_locations loc ON loc.shop_id=l.shop_id AND loc.id=l.source_location_id
      JOIN catalog_products p ON p.shop_id=l.shop_id AND p.id=l.product_id
      WHERE l.shop_id=$1 AND l.invoice_id=$2 AND l.requires_delivery AND l.unit_code='PCS'
      AND l.bundle_base_factor IS NULL AND l.scale_base_units IS NULL AND loc.active AND loc.kind='SALEABLE' AND (loc.branch_id=i.issue_branch_id OR $3::boolean)
      AND p.active AND p.track_stock AND p.unit_code='PCS'
      AND NOT EXISTS(SELECT 1 FROM electronics_product_profiles WHERE shop_id=p.shop_id AND product_id=p.id AND serial_tracking_enabled)
      AND NOT EXISTS(SELECT 1 FROM electronics_serial_units WHERE shop_id=p.shop_id AND product_id=p.id)
      AND NOT EXISTS(SELECT 1 FROM pharmacy_product_controls WHERE shop_id=p.shop_id AND product_id=p.id)
      AND NOT EXISTS(SELECT 1 FROM product_pack_allocations WHERE shop_id=p.shop_id AND product_id=p.id)
      AND NOT EXISTS(SELECT 1 FROM catalog_product_variants WHERE shop_id=p.shop_id AND product_id=p.id)
      AND NOT EXISTS(SELECT 1 FROM product_bundle_components WHERE shop_id=p.shop_id AND product_id=p.id)
      AND NOT EXISTS(SELECT 1 FROM product_selling_units WHERE shop_id=p.shop_id AND product_id=p.id AND base_units_per_unit<>1)
      ORDER BY l.id`,[actor.shopId,id,crossBranchReady]);
    const originalShelves=shelves.rows.length===detail.order.lineItems.length&&
      (new Set(shelves.rows.map(x=>x.id)).size>1||Boolean(detail.g16HandoverLineSources?.length&&await g16AllRemoteIssueReadyTx(tx)))?shelves.rows:undefined;
    const crossPartialReady=Boolean(originalShelves&&authority.rows[0].partialReady&&await g16CrossBranchPartialReturnReadyTx(tx));
    return {...detail,g16FullReturnLocation:null,g16PartialReturnEnabled:crossPartialReady,g16FullReturnLineLocations:originalShelves};
  });
}
async function appendPayment(tx:OrderTx,shop:string,invoice:string,actor:string,
  payment:OrderPaymentInput,principal?:G16Principal){
  if(payment.cashShiftId&&!payment.branchId)
    orderFail('G16_FIN_BRANCH_REQUIRED','ক্যাশ শিফটের শাখা নির্বাচন করুন',422);
  const branch=await g16OriginalPostingBranchTx(tx,shop,principal,payment.branchId?{
    kind:'COLLECTION',branchId:payment.branchId,method:payment.method,
    cashShiftId:payment.cashShiftId
  }:undefined);
  const r=await tx.query(
    'INSERT INTO invoice_payments(shop_id,invoice_id,amount_minor,method,received_on,received_at,received_by,reference'+
      (branch?',collected_branch_id':'')+
      ') VALUES($1,$2,$3,$4,$5::date,clock_timestamp(),$6,$7'+(branch?',$8':'')+') RETURNING id',
    [shop,invoice,payment.amountMinor,payment.method,payment.receivedOn,actor,
      payment.reference??null,...(branch?[branch]:[])]);
  if(payment.method==='CASH'&&payment.amountMinor>0)
    await attributePostedCashPayment(tx,shop,actor,r.rows[0].id,payment.amountMinor,'CASH_COLLECTION',payment.cashShiftId);
  await audit(tx,shop,actor,'ORDER_PAYMENT_RECEIVED',invoice,{paymentId:r.rows[0].id,amountMinor:payment.amountMinor,method:payment.method});
  return r.rows[0].id as string;
}
async function updateStage(tx:OrderTx,shop:string,id:string){
  const lines=await invoiceLines(tx,shop,id),state=deliveryState(lines);
  const stage=state==='DELIVERED'||state==='NOT_REQUIRED'?'FULFILLED':
    state==='PARTIAL'?'PARTIAL':null;
  if(stage)await tx.query('UPDATE invoices SET delivery_stage=$3,updated_at=now() WHERE shop_id=$1 AND id=$2',[shop,id,stage]);
}
export async function appendHandover(
  tx:OrderTx,shop:string,actor:string,invoiceId:string,body:TrackedOrderHandoverInput,stock:OrderStockPort,
  g16?:G16OrderContext|null,carryover?:SerialWarrantyCarryover
){
  let handoverBranch=g16?.issueBranchId;
  if(g16?.crossBranch){
    const branches=new Set(body.items.map(item=>g16.originalLineBranches?.[item.invoiceLineId]));
    if(branches.size!==1||branches.has(undefined))
      orderFail('G16_HANDOVER_ONE_PHYSICAL_BRANCH_REQUIRED','একবারে একটি শাখার পণ্য হস্তান্তর করুন',422);
    handoverBranch=[...branches][0];
  }
  const hand=await tx.query(
    `INSERT INTO invoice_handovers(shop_id,invoice_id,handed_over_on,recorded_at,actor_user_id,recipient_name,recipient_phone,note${g16?',handover_branch_id':''}) VALUES($1,$2,$3::date,clock_timestamp(),$4,$5,$6,$7${g16?',$8':''}) RETURNING id`,
    [shop,invoiceId,body.handedOverOn,actor,body.recipientName??null,body.recipientPhone??null,body.note??null,...(g16?[handoverBranch]:[])]
  );
  const handId=hand.rows[0].id as string;
  // The stock engine alone inserts each handover line, updates quantities and
  // reservation counters, and records immutable stock movements by handover_line_id.
  const result=await stock.handoverTrackedOrderStock(tx,shop,invoiceId,handId,body.items,actor,g16);
  await handoverCanonicalSerials(tx,shop,invoiceId,actor,
    result.items.map(record=>({
      invoiceLineId:record.invoiceLineId,handoverLineId:record.handoverLineId,
      quantity:record.quantity,
      serialNumbers:body.items.find(item=>item.invoiceLineId===record.invoiceLineId)?.serialNumbers,
      physicalPackIds:body.items.find(item=>item.invoiceLineId===record.invoiceLineId)?.physicalPackIds
    })),body.handedOverOn,carryover);
  if(result.replayed||result.invoiceId!==invoiceId||result.handoverId!==handId||result.items.length!==body.items.length)
    orderFail('HANDOVER_INTEGRITY','হস্তান্তরের তথ্য মিলছে না',409);
  await updateStage(tx,shop,invoiceId);
  await audit(tx,shop,actor,'ORDER_HANDOVER_RECORDED',invoiceId,{handoverId:handId,items:body.items});
  return handId;
}
export async function createOrder(tx:OrderTx,shop:string,actor:string,
  body:CreateTrackedOrderInput&{paymentDueOn?:string|null;sourceLocationId?:string},stock:OrderStockPort,
  authenticated?:ShopActor,principal?:G16Principal,carryover?:SerialWarrantyCarryover){
  if(carryover&&(body.handoverMethod!=='TAKE_NOW'||body.lines.length!==1))orderFail('SERIAL_WARRANTY_CARRYOVER_EXACT_HANDOVER_REQUIRED','Exact immediate handover required',409);
  // Serialize tracked posting against tax policy edits. Tax-on tracked
  // receipts are not implemented; never silently post an untaxed credit.
  const policy=await readTaxPolicy(tx,shop,true);
  if(policy.enabled)
    orderFail('TRACKED_ORDER_TAX_UNSUPPORTED',
      'কর চালু থাকলে বাকি বা পরবর্তী ডেলিভারির মেমো তৈরি করা যাবে না',409);
  if(body.lineAllocations?.length&&(!g16RuntimeEnabled()||authenticated?.role!=='OWNER'||!principal||
      !await g16CrossBranchOrderReadyTx(tx)||!await g16CrossBranchPartialReturnReadyTx(tx)))
    orderFail('G16_SPLIT_ORDER_NOT_ADMITTED','Source allocation requires admitted owner-controlled G16',409);
  const allocation=expandG16SourceAllocations(body);
  body=allocation.body;
  if(body.lines.some(line=>line.bundleRecipeId)&&body.discount)
    orderFail('BUNDLE_DISCOUNT_CONFLICT','Bundle-এর সঙ্গে manual discount আপাতত অনুমোদিত নয়',422);
  if(body.lines.some(line=>line.bundleRecipeId)&&!authenticated)
    orderFail('BUNDLE_AUTH_REQUIRED','অর্ডারের সদস্য পরিচয় যাচাই হয়নি',403);
  const expanded=await expandMixedBundleCheckoutTx(tx,authenticated??({
    id:actor,shopId:shop
  } as ShopActor),body.lines);
  const effectiveLines=expanded.lines;
  const scaleVerified=await Promise.all(effectiveLines.map(l=>validateScaleInvoiceLineTx(tx,shop,l)));
  const pricedLines=await resolveSellingUnitCheckoutLinesTx(tx,shop,actor,effectiveLines);
  const computed=calculateLines(pricedLines);
  const discount=calculateBillDiscount(computed.totalMinor,body.discount);
  const received=body.initialPayments.reduce((sum,p)=>sum+BigInt(p.amountMinor),0n);
  if(received>BigInt(discount.netSubtotalMinor))orderFail('OVERPAYMENT','মোট বিলে বেশি টাকা গ্রহণ করা যাবে না',422);
  // One original invoice transaction owns both paths. Physical stock uses
  // STOCK-02's witnessed source location; services use FIN-P0's signed branch.
  // Never silently route an ACTIVE physical sale through legacy reservations.
  const physical=effectiveLines.some(l=>Boolean(l.productId)||l.requiresDelivery!==false);
  let g16:G16OrderContext|null=null;
  let issueBranch:string|null=null;
  if(physical){
    g16=await prepareG16NewOrderTx(tx,shop,
      authenticated??({id:actor,role:'CASHIER'} as ShopActor),
      principal?.sessionHash,body.sourceLocationId,body.initialPayments.length);
    if(g16&&!authenticated)
      orderFail('G16_ORDER_AUTHENTICATED_ACTOR_REQUIRED','সেশন যাচাই করা যায়নি',403);
    if(body.branchId&&(!g16||body.branchId!==g16.issueBranchId))
      orderFail('G16_ORDER_BRANCH_SOURCE_MISMATCH','পণ্যের মূল শাখা মিলছে না',409);
    issueBranch=g16?.issueBranchId??null;
  }else{
    if(body.sourceLocationId)
      orderFail('G16_SERVICE_LOCATION_FORBIDDEN','সার্ভিসে স্টক লোকেশন প্রযোজ্য নয়',422);
    issueBranch=await g16OriginalPostingBranchTx(tx,shop,principal,
      body.branchId?{kind:'INVOICE_ISSUE',branchId:body.branchId,
        stockKind:'NON_STOCK',sourceLocationIds:[]}:undefined);
  }
  if(body.reservationExpiresOn){
    if(!g16||authenticated?.role!=='OWNER'||!principal||body.initialPayments.length||body.handoverMethod==='TAKE_NOW')
      orderFail('G16_EXPIRY_OWNER_ORIGINAL_REQUIRED','Only owner may set an unpaid delayed reservation deadline',403);
    const ready=await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g16_set_original_reservation_expiry(uuid,uuid,uuid,text,date)') IS NOT NULL AS ready");
    if(!ready.rows[0]?.ready)orderFail('G16_EXPIRY_WRITER_REQUIRED','Reservation expiry authority not admitted',409);
    if(body.autoReleaseReservation){
      if(process.env.OZZYL_G16_AUTO_EXPIRY_ENABLED!=='true')orderFail('G16_AUTO_EXPIRY_DISABLED','Automatic expiry is disabled',409);
      const auto=await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g16_authorize_original_auto_expiry(uuid,uuid,uuid,text)') IS NOT NULL AND to_regprocedure('public.g16_assert_expiry_worker_scope(uuid)') IS NOT NULL AS ready");
      if(!auto.rows[0]?.ready)orderFail('G16_AUTO_EXPIRY_SCHEMA_PENDING','Automatic expiry authority not admitted',409);
    }
    if(body.reservationExpiresOn<dhakaToday())orderFail('G16_EXPIRY_DATE_INVALID','Reservation expiry cannot be in the past',422);
  }
  const sourceByNumber=new Map<number,string>();
  const branchByNumber=new Map<number,string>();
  let crossBranch=false;
  if(body.lineSources){
    if(!g16||!authenticated||!principal||expanded.groups.length)
      orderFail('G16_LINE_LOCATION_NOT_ACTIVE','Original line location assignment requires ACTIVE G16',409);
    const ready=await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g16_restore_original_multilocation_return(uuid,uuid,uuid,uuid,text,bigint,uuid,jsonb)') IS NOT NULL AS ready");
    if(!ready.rows[0]?.ready)orderFail('G16_MULTILOCATION_RETURN_WRITER_REQUIRED','Multi-location original return authority not admitted',409);
    // Do not introduce a lifecycle for delegated custody without its owners.
    const eligible=await tx.query<{allowed:boolean}>(`SELECT count(*)=cardinality($2::uuid[]) AND bool_and(p.unit_code='PCS' AND p.track_stock
      AND NOT EXISTS(SELECT 1 FROM electronics_product_profiles WHERE shop_id=p.shop_id AND product_id=p.id AND serial_tracking_enabled)
      AND NOT EXISTS(SELECT 1 FROM electronics_serial_units WHERE shop_id=p.shop_id AND product_id=p.id)
      AND NOT EXISTS(SELECT 1 FROM pharmacy_product_controls WHERE shop_id=p.shop_id AND product_id=p.id)
      AND NOT EXISTS(SELECT 1 FROM product_pack_allocations WHERE shop_id=p.shop_id AND product_id=p.id)
      AND NOT EXISTS(SELECT 1 FROM catalog_product_variants WHERE shop_id=p.shop_id AND product_id=p.id)
      AND NOT EXISTS(SELECT 1 FROM product_selling_units WHERE shop_id=p.shop_id AND product_id=p.id AND base_units_per_unit<>1)
      AND NOT EXISTS(SELECT 1 FROM product_bundle_components WHERE shop_id=p.shop_id AND product_id=p.id)) AS allowed
      FROM catalog_products p WHERE p.shop_id=$1 AND p.id=ANY($2::uuid[])`,[shop,[...new Set(effectiveLines.map(l=>l.productId).filter(Boolean))]]);
    if(!eligible.rows[0]?.allowed||effectiveLines.some(l=>!l.productId||!l.requiresDelivery||l.scaleBarcode))
      orderFail('G16_MULTILOCATION_SPECIAL_CUSTODY_REQUIRED','Multi-location selection is ordinary tracked PCS only',409);
    // Validate each selected saleable location against the actual issuing
    // branch and authenticated principal. Original SQL writer rechecks again.
    for(const item of body.lineSources){
      const selected=await prepareG16NewOrderTx(tx,shop,authenticated!,principal!.sessionHash,item.sourceLocationId,body.initialPayments.length);
      if(!selected||selected.authorityEpoch!==g16!.authorityEpoch)
        orderFail('G16_LINE_LOCATION_BRANCH_MISMATCH','Line stock authority does not match',409);
      if(selected!.issueBranchId!==g16!.issueBranchId){
        if(authenticated!.role!=='OWNER'||body.handoverMethod==='TAKE_NOW'||!await g16CrossBranchOrderReadyTx(tx))
          orderFail('G16_LINE_LOCATION_BRANCH_MISMATCH','Cross-branch stock requires admitted owner-controlled delayed fulfillment',409);
        crossBranch=true;
      }
      sourceByNumber.set(item.lineNo,item.sourceLocationId);
      branchByNumber.set(item.lineNo,selected!.issueBranchId);
    }
    if(crossBranch&&!effectiveLines.some((_,i)=>(branchByNumber.get(i+1)??g16!.issueBranchId)===g16!.issueBranchId)&&!await g16AllRemoteIssueReadyTx(tx))
      orderFail('G16_ISSUING_BRANCH_LINE_REQUIRED','At least one line must originate at the issuing branch',422);
  }
  const originalLineSources:Record<string,string>={};
  const persistedIds:string[]=[];
  const customer=await resolveCheckoutCustomer(tx,shop,body.customer);
  const seq=await tx.query('INSERT INTO invoice_sequences(shop_id,last_number) VALUES($1,1) ON CONFLICT(shop_id) DO UPDATE SET last_number=invoice_sequences.last_number+1 RETURNING last_number',[shop]);
  const num=seq.rows[0].last_number;
  const inv=await tx.query(
    'INSERT INTO invoices(shop_id,invoice_no,cashier_user_id,total_minor,paid_minor,tracked_order,customer_id,customer_name,customer_phone,customer_address,customer_note,handover_method,expected_delivery_on,payment_due_on,delivery_note,delivery_stage,discount_minor,discount_mode,discount_rate_bps'+
    (issueBranch?',issue_branch_id':'')+') VALUES($1,$2,$3,$4,$5,true,$6,$7,$8,$9,$10,$11,$12::date,$13::date,$14,$15,$16,$17,$18'+
    (issueBranch?',$19':'')+') RETURNING id',
    [shop,num,actor,discount.netSubtotalMinor,g16?'0':received.toString(),customer.id,customer.name,customer.phone,
      customer.address,body.customer.note??null,body.handoverMethod,body.expectedDeliveryOn??null,body.paymentDueOn??null,
      body.deliveryNote??null,'PENDING',discount.discountMinor,discount.discountMode,discount.discountRateBps,
      ...(issueBranch?[issueBranch]:[])]
  );
  const id=inv.rows[0].id as string;
  for(const bundle of expanded.groups)await tx.query(
    `INSERT INTO bundle_invoice_groups
      (id,shop_id,invoice_id,recipe_id,recipe_version,bundle_quantity,
       bundle_unit_price_minor,bundle_total_minor,snapshot_json)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)`,
    [bundle.groupId,shop,id,bundle.snapshot.recipeId,bundle.snapshot.recipeVersion,
     bundle.snapshot.bundleQuantity,bundle.snapshot.unitPriceMinor,
     bundle.snapshot.totalMinor,JSON.stringify(bundle.snapshot)]);
  const immediateLines:TrackedOrderHandoverInput['items']=[];
  const serialLines:Array<{invoiceLineId:string;productId?:string;quantity:string;serialNumbers?:string[];physicalPackIds?:string[]}>=[];
  for(let i=0;i<computed.lines.length;i++){
    const l=computed.lines[i],input=effectiveLines[i],snapshot=pricedLines[i].sellingSnapshot;
    const bundle=input.bundleAuthority,scale=scaleVerified[i];
    const saved=snapshot?await tx.query(
      `INSERT INTO invoice_lines(shop_id,invoice_id,line_no,description,quantity,unit_price_minor,total_minor,
        product_id,requires_delivery,unit_code,selling_unit_id,selling_unit_code,selling_quantity,
        selling_factor,selling_unit_price_minor,selling_price_tier,selling_unit_version,base_stock_units)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,
         (SELECT unit_code FROM catalog_products WHERE shop_id=$1 AND id=$8),$10,$11,$12,$13,$14,$15,$16,$17)
       RETURNING id`,
      [shop,id,i+1,l.description,l.quantity,l.unitPriceMinor,l.lineTotalMinor,input.productId,input.requiresDelivery??true,
       snapshot.sellingUnitId,snapshot.sellingUnitCode,snapshot.sellingQuantity,
       snapshot.sellingFactor,snapshot.sellingUnitPriceMinor,snapshot.sellingPriceTier,
       snapshot.sellingUnitVersion,snapshot.baseStockUnits]
    ):bundle?await tx.query(
      `INSERT INTO invoice_lines
      (shop_id,invoice_id,line_no,description,quantity,unit_price_minor,total_minor,
       product_id,requires_delivery,unit_code,bundle_group_id,bundle_component_index,
       bundle_unit_id,bundle_base_factor,bundle_base_units)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,true,
        (SELECT unit_code FROM catalog_products WHERE shop_id=$1 AND id=$8),$9,$10,$11,$12,$13) RETURNING id`,
      [shop,id,i+1,l.description,l.quantity,l.unitPriceMinor,l.lineTotalMinor,
       input.productId,bundle.groupId,bundle.componentIndex,bundle.sellingUnitId,
       bundle.baseFactor,bundle.baseUnits]
    ):scale?await tx.query(
      `INSERT INTO invoice_lines
      (shop_id,invoice_id,line_no,description,quantity,unit_price_minor,total_minor,
       product_id,requires_delivery,unit_code,scale_barcode_hash,scale_format_prefix,
       scale_plu,scale_base_units)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,true,
        (SELECT unit_code FROM catalog_products WHERE shop_id=$1 AND id=$8),$9,$10,$11,$12)
      RETURNING id`,
      [shop,id,i+1,l.description,l.quantity,l.unitPriceMinor,l.lineTotalMinor,
       input.productId,scale.barcodeHash,scale.formatPrefix,scale.plu,scale.baseUnits]
    ):await tx.query(
      'INSERT INTO invoice_lines(shop_id,invoice_id,line_no,description,quantity,unit_price_minor,total_minor,product_id,requires_delivery,unit_code) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,COALESCE((SELECT unit_code FROM catalog_products WHERE shop_id=$1 AND id=$8),\'PCS\')) RETURNING id',
      [shop,id,i+1,l.description,l.quantity,l.unitPriceMinor,l.lineTotalMinor,input.productId??null,input.requiresDelivery??true]);
    persistedIds.push(saved.rows[0].id);
    const explicit=sourceByNumber.get(i+1);
    if(explicit)originalLineSources[saved.rows[0].id]=explicit;
    serialLines.push({invoiceLineId:saved.rows[0].id,productId:input.productId,
      quantity:l.quantity,serialNumbers:input.serialNumbers,physicalPackIds:input.physicalPackIds});
    if(input.requiresDelivery||bundle||scale) immediateLines.push({invoiceLineId:saved.rows[0].id,
      quantity:l.quantity,serialNumbers:input.serialNumbers,physicalPackIds:input.physicalPackIds});
  }
  // Agent 02 alone writes catalog and invoice-line reservations, in this transaction.
  if(g16&&sourceByNumber.size)g16={...g16,originalLineSources,crossBranch};
  const reservation=await stock.reserveTrackedOrderStock(tx,shop,id,g16);
  if(reservation.invoiceId!==id)orderFail('STOCK_RESERVATION_MISMATCH','রিজার্ভ ইনভয়েস মিলছে না',409);
  await allocateCanonicalInvoiceSerials(tx,shop,actor,serialLines,true,new Date(),g16,carryover);
  if(body.reservationExpiresOn){
    const policy=await tx.query<{saved:boolean}>('SELECT public.g16_set_original_reservation_expiry($1,$2,$3,$4,$5::date) AS saved',
      [shop,id,actor,principal!.sessionHash,body.reservationExpiresOn]);
    if(!policy.rows[0]?.saved)orderFail('G16_EXPIRY_ORIGINAL_SOURCE_INVALID','Expiry authorization not recorded',409);
    if(body.autoReleaseReservation){
      try{
        const approval=await tx.query<{saved:boolean}>('SELECT public.g16_authorize_original_auto_expiry($1,$2,$3,$4) AS saved',[shop,id,actor,principal!.sessionHash]);
        if(!approval.rows[0]?.saved)orderFail('G16_AUTO_EXPIRY_ORIGINAL_PCS_REQUIRED','Automatic release requires original ordinary PCS',409);
      }catch(e){const code=(e as {code?:string}).code;if(code==='23514'||code==='42501')orderFail('G16_AUTO_EXPIRY_ORIGINAL_PCS_REQUIRED','Automatic release requires owner-approved ordinary unpaid PCS',code==='42501'?403:409);throw e;}
    }
    await audit(tx,shop,actor,'ORDER_RESERVATION_EXPIRY_SET',id,{expiresOn:body.reservationExpiresOn,...(body.autoReleaseReservation?{autoReleaseReservation:true}:{})});
  }
  for(const pay of body.initialPayments)await appendPayment(tx,shop,id,actor,pay,principal);
  // Preserve STOCK-02's unpaid-at-reservation invariant. The original cash
  // and invoice balance are committed together only after all reservations.
  if(g16&&received>0n)await tx.query(
    'UPDATE invoices SET paid_minor=$3,updated_at=now() WHERE shop_id=$1 AND id=$2',
    [shop,id,received.toString()]);
  if(body.handoverMethod==='TAKE_NOW'&&immediateLines.length){
    await appendHandover(tx,shop,actor,id,{
      items:immediateLines,handedOverOn:dhakaToday(),
      recipientName:customer.name,recipientPhone:customer.phone,note:null
    },stock,g16,carryover);
  }else await updateStage(tx,shop,id);
  await audit(tx,shop,actor,'ORDER_CREATED',id,{
    customerId:customer.id,lineCount:computed.lines.length,totalMinor:discount.netSubtotalMinor,discountMinor:discount.discountMinor,
    ...(allocation.groups.length?{sourceAllocationGroups:allocation.groups.map(g=>({...g,parts:g.parts.map(part=>({
      invoiceLineId:persistedIds[part.lineNo-1],sourceLocationId:part.sourceLocationId,quantity:part.quantity
    }))}))}:{})
  });
  return orderDetail(tx,shop,id);
}
export async function collectOrder(tx:OrderTx,shop:string,actor:string,id:string,
  payment:OrderPaymentInput,principal?:G16Principal){
  const inv=await requiredInvoice(tx,shop,id,true);
  if(inv.status!=='POSTED')orderFail('ORDER_CANCELLED','বাতিল অর্ডারে টাকা জমা দেওয়া যাবে না',409);
  if(g16RuntimeEnabled()){
    const mode=await tx.query('SELECT mode FROM g16_shop_authority WHERE shop_id=$1',[shop]);
    if(mode.rows[0]?.mode==='ACTIVE'){
      // Collection belongs to its actual authorized branch, not the issuing
      // branch. Reject legacy/ambiguous physical invoices without original
      // location evidence; no new stock movement is implied by collection.
      const unproven=await tx.query(`SELECT 1 FROM invoice_lines l
        LEFT JOIN inventory_locations loc ON loc.shop_id=l.shop_id AND loc.id=l.source_location_id
        WHERE l.shop_id=$1 AND l.invoice_id=$2
          AND (l.product_id IS NOT NULL OR l.requires_delivery=true)
          AND (l.source_location_id IS NULL OR loc.branch_id IS DISTINCT FROM $3::uuid
            OR $3::uuid IS NULL) LIMIT 1`,[shop,id,inv.issue_branch_id??null]);
      if(unproven.rowCount){
        if(!principal||!(await resolveG16ExistingOrderTx(tx,shop,principal.actor,principal.sessionHash,id))?.crossBranch)
          orderFail('G16_ORDER_ORIGINAL_SOURCE_UNPROVEN','পণ্যের মূল শাখা যাচাই হয়নি',409);
      }
    }
  }
  // A credit adjustment lowers the receivable; a manual refund lowers the
  // already-collected balance. Do not collect the original unadjusted due.
  const balance=BigInt(inv.total_minor)-BigInt(inv.return_credit_minor??0)
    -BigInt(inv.paid_minor)+BigInt(inv.return_refund_minor??0);
  if(balance<0n)orderFail('RETURN_FINANCIAL_DRIFT','বকেয়ার মূল হিসাব মেলেনি');
  if(BigInt(payment.amountMinor)>balance)
    orderFail('OVERPAYMENT','ক্রেডিট সমন্বয়ের পর বকেয়ার বেশি টাকা জমা নেওয়া যাবে না',409);
  const paymentId=await appendPayment(tx,shop,id,actor,payment,principal);
  await tx.query('UPDATE invoices SET paid_minor=paid_minor+$3,updated_at=now() WHERE shop_id=$1 AND id=$2',[shop,id,payment.amountMinor]);
  return {...await orderDetail(tx,shop,id),newPaymentId:paymentId};
}
export async function handoverOrder(tx:OrderTx,shop:string,actor:string,id:string,body:TrackedOrderHandoverInput,stock:OrderStockPort,g16?:G16OrderContext|null,principal?:G16Principal){
  const inv=await requiredInvoice(tx,shop,id,true);
  if(inv.status!=='POSTED')orderFail('ORDER_CANCELLED','বাতিল অর্ডারে ডেলিভারি নেই',409);
  const handoverId=await appendHandover(tx,shop,actor,id,body,stock,g16);
  // One original invoice lock, transaction and replay key. A failed payment
  // rolls back the handover and its stock/serial effects; a failed handover
  // never leaves an orphan payment. Reuse the original due/payment writer.
  const detail=body.payment?await collectOrder(tx,shop,actor,id,body.payment,principal)
    :await orderDetail(tx,shop,id);
  return {...detail,newHandoverId:handoverId};
}
export async function markOrderReady(tx:OrderTx,shop:string,actor:string,id:string){
  const inv=await requiredInvoice(tx,shop,id,true);
  if(inv.status!=='POSTED'||inv.delivery_stage==='CANCELLED')orderFail('ORDER_CANCELLED','বাতিল অর্ডার',409);
  if(inv.delivery_stage==='PENDING'){
    const lines=await invoiceLines(tx,shop,id);
    if(!lines.some(l=>l.requiresDelivery))orderFail('NO_DELIVERY_REQUIRED','ডেলিভারির দরকার নেই',409);
    await tx.query("UPDATE invoices SET delivery_stage='READY',updated_at=now() WHERE shop_id=$1 AND id=$2",[shop,id]);
    await audit(tx,shop,actor,'ORDER_READY',id);
  }
  return orderDetail(tx,shop,id);
}
export async function cancelOrder(tx:OrderTx,shop:string,actor:string,id:string,reason:string,
  stock:OrderStockPort,principal?:G16Principal,branchId?:string,g16?:G16OrderContext|null,expireReservation=false){
  const inv=await requiredInvoice(tx,shop,id,true);
  if(inv.status!=='POSTED')orderFail('ORDER_CANCELLED','অর্ডার আগেই বাতিল হয়েছে',409);
  const lines=await invoiceLines(tx,shop,id);
  if(n(inv.paid_minor)>0||lines.some(l=>deliveredMills(l.deliveredQuantity)>0n))
    orderFail('CANCEL_REQUIRES_REFUND','টাকা বা পণ্য দেওয়া হয়েছে; আলাদা রিফান্ড/রিটার্ন ছাড়া বাতিল অসম্ভব',409);
  if(expireReservation){
    if(!g16||!principal||principal.actor.role!=='OWNER'||!inv.reservation_expiry_date||inv.reservation_expiry_due!==true)
      orderFail('G16_RESERVATION_NOT_EXPIRED','Explicit reservation deadline has not elapsed',409);
    // Fresh snapshot after the original invoice row lock: payment, return or
    // handover history may have committed while the initial lock was waiting.
    const original=await tx.query<{safe:boolean}>(`SELECT COALESCE((${expiryEligibleSql}),false) AS safe
      FROM invoices i WHERE i.shop_id=$1 AND i.id=$2`,[shop,id]);
    if(!original.rows[0]?.safe)orderFail('G16_EXPIRY_FINANCIAL_HISTORY_PRESENT','Payment or physical history requires original return or cancellation review',409);
  }
  if(g16&&branchId&&branchId!==g16.issueBranchId)
    orderFail('G16_ORDER_VOID_SOURCE_MISMATCH','পণ্যের মূল শাখা মিলছে না',409);
  const voidBranch=g16?.issueBranchId??await g16OriginalPostingBranchTx(tx,shop,principal,
    branchId?{kind:'VOID',branchId}:undefined);
  // This engine call atomically releases catalog AND invoice-line reservations.
  const released=await stock.releaseUnpaidUndeliveredOrderStock(tx,shop,id,g16);
  if(released.invoiceId!==id)orderFail('STOCK_RELEASE_MISMATCH','রিজার্ভ ছাড়ের ইনভয়েস মিলছে না',409);
  await releaseAllCanonicalInvoiceSerials(tx,shop,id,actor);
  await tx.query("UPDATE invoices SET status='VOIDED',delivery_stage='CANCELLED',voided_at=now(),voided_by=$3,void_reason=$4,updated_at=now()"+
    (voidBranch?',void_branch_id=$5':'')+' WHERE shop_id=$1 AND id=$2',
    [shop,id,actor,reason,...(voidBranch?[voidBranch]:[])]);
  await audit(tx,shop,actor,'ORDER_CANCELLED',id,{reason,...(expireReservation?{reservationExpired:true,expiresOn:inv.reservation_expiry_date}:{})});
  return orderDetail(tx,shop,id);
}
export type OrderFilters={q?:string;attention?:'DUE'|'DELIVERY'|'OVERDUE'|'COMPLETED'|'RESERVATION_EXPIRED';paymentStatus?:string;deliveryStatus?:string;stage?:string;expectedFrom?:string;expectedTo?:string;page:number;limit:number};
function filterSql(shop:string,f:OrderFilters){
  const where=['i.shop_id=$1','i.tracked_order=true'],params:unknown[]=[shop];
  const add=(sql:string,value:unknown)=>{params.push(value);where.push(sql.replaceAll('?', '$'+params.length));};
  // Server-side filters are applied before pagination, never just to the visible 25 rows.
  const priorCredit="COALESCE((SELECT SUM(p.credit_minor) FROM invoice_order_partial_returns p WHERE p.shop_id=i.shop_id AND p.invoice_id=i.id),0)";
  const priorRefund="COALESCE((SELECT SUM(r.amount_minor) FROM refund_records r WHERE r.shop_id=i.shop_id AND r.invoice_id=i.id),0)";
  const netReceived="(i.paid_minor-"+priorRefund+")";
  const due="(i.total_minor-"+priorCredit+"-"+netReceived+")";
  if(f.attention==='DUE')where.push("i.status='POSTED' AND "+due+">0");
  if(f.attention==='DELIVERY')where.push("i.status='POSTED' AND i.delivery_stage IN ('PENDING','READY','PARTIAL')");
  if(f.attention==='OVERDUE')where.push("i.status='POSTED' AND i.expected_delivery_on<((now() AT TIME ZONE 'Asia/Dhaka')::date) AND i.delivery_stage IN ('PENDING','READY','PARTIAL')");
  if(f.attention==='RESERVATION_EXPIRED')where.push(expiryEligibleSql);
  if(f.attention==='COMPLETED')where.push("i.status='POSTED' AND "+due+"=0 AND i.delivery_stage='FULFILLED'");
  if(f.stage)add('i.delivery_stage=?',f.stage);
  if(f.expectedFrom)add('i.expected_delivery_on>=?::date',f.expectedFrom);
  if(f.expectedTo)add('i.expected_delivery_on<=?::date',f.expectedTo);
  // Voided memos are still visible in unfiltered history, never active dues.
  if(f.paymentStatus){
    where.push("i.status='POSTED'");
    where.push(f.paymentStatus==='UNPAID'?netReceived+'=0':
      f.paymentStatus==='PAID'?due+'=0':
      netReceived+'>0 AND '+due+'>0');
  }
  if(f.deliveryStatus){
    where.push("i.status='POSTED'");
    const required="EXISTS(SELECT 1 FROM invoice_lines l WHERE l.shop_id=i.shop_id AND l.invoice_id=i.id AND l.requires_delivery)";
    const priorUnhanded="COALESCE((SELECT SUM(p.unhanded_quantity) FROM invoice_order_partial_return_lines p WHERE p.shop_id=l.shop_id AND p.invoice_id=l.invoice_id AND p.invoice_line_id=l.id),0)";
    const priorReceived="COALESCE((SELECT SUM(p.received_quantity) FROM invoice_order_partial_return_lines p WHERE p.shop_id=l.shop_id AND p.invoice_id=l.invoice_id AND p.invoice_line_id=l.id),0)";
    const outstanding="EXISTS(SELECT 1 FROM invoice_lines l WHERE l.shop_id=i.shop_id AND l.invoice_id=i.id AND l.requires_delivery AND l.delivered_quantity+"+priorUnhanded+"<l.quantity)";
    const delivered="EXISTS(SELECT 1 FROM invoice_lines l WHERE l.shop_id=i.shop_id AND l.invoice_id=i.id AND l.requires_delivery AND l.delivered_quantity>"+priorReceived+")";
    where.push(f.deliveryStatus==='NOT_REQUIRED'?'NOT '+required:
      f.deliveryStatus==='NOT_DELIVERED'?required+' AND '+outstanding+' AND NOT '+delivered:
      f.deliveryStatus==='PARTIAL'?delivered+' AND '+outstanding:required+' AND NOT '+outstanding);
  }
  if(f.q){
    const safe=f.q.replace(/[\\%_]/g,'\\$&');
    params.push('%'+safe+'%');const p='$'+params.length;
    where.push("(i.customer_name ILIKE "+p+" ESCAPE '\\' OR i.customer_phone ILIKE "+p+" ESCAPE '\\' OR i.invoice_no::text ILIKE "+p+" ESCAPE '\\' OR EXISTS(SELECT 1 FROM invoice_lines l WHERE l.shop_id=i.shop_id AND l.invoice_id=i.id AND l.description ILIKE "+p+" ESCAPE '\\'))");
  }
  return {where:where.map(w=>'('+w+')').join(' AND '),params};
}
export async function listOrders(tx:OrderTx,shop:string,f:OrderFilters):Promise<TrackedOrderListResponse>{
  const {where,params}=filterSql(shop,f);
  const c=await tx.query('SELECT COUNT(*)::bigint AS n FROM invoices i WHERE '+where,params);
  const total=n(c.rows[0].n),p=[...params,f.limit,(f.page-1)*f.limit];
  const rows=await tx.query(orderSelect+' WHERE '+where+' ORDER BY i.created_at DESC,i.id DESC LIMIT $'+(p.length-1)+' OFFSET $'+p.length,p);
  const ids=rows.rows.map(x=>x.id);
  const grouped=new Map<string,TrackedOrderLineDto[]>();
  if(ids.length){
    const all=await tx.query(`SELECT l.invoice_id,l.id,l.description,l.product_id,l.quantity::text AS quantity,
        l.delivered_quantity::text AS delivered_quantity,l.requires_delivery,l.reserved_pieces,
        l.unit_price_minor,l.total_minor,to_jsonb(l)->>'source_location_id' AS source_location_id,
        (SELECT COALESCE(SUM(p.unhanded_quantity),0)::text
          FROM invoice_order_partial_return_lines p WHERE p.shop_id=l.shop_id
          AND p.invoice_id=l.invoice_id AND p.invoice_line_id=l.id) AS returned_unhanded_quantity,
        (SELECT COALESCE(SUM(p.received_quantity),0)::text
          FROM invoice_order_partial_return_lines p WHERE p.shop_id=l.shop_id
          AND p.invoice_id=l.invoice_id AND p.invoice_line_id=l.id) AS returned_received_quantity
       FROM invoice_lines l WHERE l.shop_id=$1 AND l.invoice_id=ANY($2::uuid[])
       ORDER BY l.invoice_id,l.line_no`,[shop,ids]);
    for(const line of all.rows)grouped.set(line.invoice_id,[...(grouped.get(line.invoice_id)??[]),lineDto(line)]);
  }
  return {items:rows.rows.map(r=>orderDto(r,grouped.get(r.id)??[])),page:f.page,limit:f.limit,total,hasNext:f.page*f.limit<total};
}
export async function orderReport(tx:OrderTx,shop:string,from:string,to:string):Promise<TrackedOrderFinancialSummary&{grossIssuedMinor:number;creditAdjustedMinor:number;refundRecordedMinor:number;recordedNetFlowMinor:number;recordedOnly:true;internalCreditAppliedMinor:number;internalCreditReleasedMinor:number}>{
  const dateArgs=[shop,from,to];
  const issued=await tx.query("SELECT COALESCE(SUM(total_minor),0)::text AS minor FROM invoices WHERE shop_id=$1 AND status='POSTED' AND (created_at AT TIME ZONE 'Asia/Dhaka')::date BETWEEN $2::date AND $3::date",dateArgs);
  const collected=await tx.query("SELECT COALESCE(SUM(p.amount_minor) FILTER(WHERE p.method<>'EXCHANGE_CREDIT'),0)::text AS minor,COALESCE(SUM(p.amount_minor) FILTER(WHERE p.method='EXCHANGE_CREDIT'),0)::text AS internal_minor FROM invoice_payments p JOIN invoices i ON i.shop_id=p.shop_id AND i.id=p.invoice_id WHERE p.shop_id=$1 AND i.status IN ('POSTED','REFUNDED') AND COALESCE(p.received_on,(i.created_at AT TIME ZONE 'Asia/Dhaka')::date) BETWEEN $2::date AND $3::date",dateArgs);
  const gross=await tx.query("SELECT COALESCE(SUM(total_minor),0)::text AS minor FROM invoices WHERE shop_id=$1 AND status IN ('POSTED','REFUNDED') AND (created_at AT TIME ZONE 'Asia/Dhaka')::date BETWEEN $2::date AND $3::date",dateArgs);
  const credits=await tx.query(
    `SELECT COALESCE(SUM(credit_minor),0)::text AS minor FROM (
       SELECT credit_minor FROM invoice_order_returns
         WHERE shop_id=$1 AND (recorded_at AT TIME ZONE 'Asia/Dhaka')::date BETWEEN $2::date AND $3::date
       UNION ALL
       SELECT credit_minor FROM invoice_order_partial_returns
         WHERE shop_id=$1 AND (recorded_at AT TIME ZONE 'Asia/Dhaka')::date BETWEEN $2::date AND $3::date
     ) c`,dateArgs);
  const refunds=await tx.query("SELECT COALESCE(SUM(amount_minor) FILTER(WHERE method<>'EXCHANGE_CREDIT'),0)::text AS minor,COALESCE(SUM(amount_minor) FILTER(WHERE method='EXCHANGE_CREDIT'),0)::text AS internal_minor FROM refund_records WHERE shop_id=$1 AND (recorded_at AT TIME ZONE 'Asia/Dhaka')::date BETWEEN $2::date AND $3::date",dateArgs);
  // EXCHANGE_CREDIT remains in paid/refund invoice balance below, never actual money flows.
  // A later recorded-only manual correction can make a single day's net collection
  // negative. Preserve that signed evidence without converting it to fake cash out.
  const received=reportMinor(collected.rows[0].minor),refunded=n(refunds.rows[0].minor);
  const net=BigInt(collected.rows[0].minor)-BigInt(refunds.rows[0].minor);
  if(net>BigInt(Number.MAX_SAFE_INTEGER)||net< -BigInt(Number.MAX_SAFE_INTEGER))orderFail('AMOUNT_OVERFLOW','টাকা নিরাপদ সীমার বাইরে',422);
  const r=await tx.query(
    `SELECT COALESCE(SUM(due),0)::text AS due,
       COALESCE(SUM(due) FILTER(WHERE payment_due_on IS NOT NULL
        AND payment_due_on<((now() AT TIME ZONE 'Asia/Dhaka')::date) AND due>0),0)::text AS overdue_due,
       COUNT(*) FILTER(WHERE delivery_stage IN ('PENDING','READY','PARTIAL'))::int AS waiting,
       COUNT(*) FILTER(WHERE expected_delivery_on<((now() AT TIME ZONE 'Asia/Dhaka')::date)
         AND delivery_stage IN ('PENDING','READY','PARTIAL'))::int AS overdue_delivery,
       COUNT(*) FILTER(WHERE delivery_stage='PARTIAL')::int AS partial,
       COUNT(*) FILTER(WHERE delivery_stage='FULFILLED' AND due>0)::int AS delivered_due
     FROM (
       SELECT i.delivery_stage,i.expected_delivery_on,i.payment_due_on,
         (i.total_minor-i.paid_minor
          -COALESCE((SELECT SUM(p.credit_minor) FROM invoice_order_partial_returns p
            WHERE p.shop_id=i.shop_id AND p.invoice_id=i.id),0)
          +COALESCE((SELECT SUM(f.amount_minor) FROM refund_records f
            WHERE f.shop_id=i.shop_id AND f.invoice_id=i.id),0)) AS due
       FROM invoices i WHERE i.shop_id=$1 AND i.tracked_order=true AND i.status='POSTED'
     ) sums`,[shop]);
  return {from,to,generatedAt:new Date().toISOString(),invoicedMinor:n(issued.rows[0].minor),
    receivedMinor:received,grossIssuedMinor:n(gross.rows[0].minor),creditAdjustedMinor:n(credits.rows[0].minor),
    refundRecordedMinor:refunded,recordedNetFlowMinor:Number(net),recordedOnly:true,
    internalCreditAppliedMinor:n(collected.rows[0].internal_minor),
    internalCreditReleasedMinor:n(refunds.rows[0].internal_minor),
    outstandingMinor:n(r.rows[0].due),
    overdueOutstandingMinor:n(r.rows[0].overdue_due),awaitingDeliveryCount:n(r.rows[0].waiting),
    overdueDeliveryCount:n(r.rows[0].overdue_delivery),partiallyDeliveredCount:n(r.rows[0].partial),
    deliveredWithDueCount:n(r.rows[0].delivered_due)};
}
export async function exportOrders(tx:OrderTx,shop:string){
  const f:OrderFilters={page:1,limit:100};
  const out:Array<TrackedOrderDto&ReturnAmounts>=[];
  for(let page=1;page<=101;page++){
    const res=await listOrders(tx,shop,{...f,page});
    if(page===101&&res.items.length)orderFail('EXPORT_TOO_LARGE','১০,০০০ অর্ডারের বেশি একবারে এক্সপোর্ট নয়',422);
    // listOrders uses this same serializer; keep the additional return fields for CSV.
    out.push(...res.items as Array<TrackedOrderDto&ReturnAmounts>);
    if(!res.hasNext)break;
  }
  return out;
}
