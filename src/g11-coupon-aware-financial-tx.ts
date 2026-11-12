/**
 * G11 065 invoice-reversal bridge: SAME existing financial transaction.
 *
 * Normal billing/refunds never query candidate 065 when it is absent.
 * After the one-way deployment of 065, G11_COUPON_LEDGER_PRESENT must
 * remain enabled for EVERY app instance, even when new coupon sales are OFF,
 * so an old coupon sale cannot be voided/refunded without compensation.
 * Fail closed on lookup/credential errors; never silently skip its reversal.
 */
import type {PoolClient} from 'pg';
import {scopedTx} from './db.js';
import {scopedG11CouponCheckoutTx} from './g11-coupon-checkout-db.js';
import {recordG11CouponReversalTx} from './g11-coupon-pg-repository.js';

export const g11CouponLedgerPresent=()=>process.env.G11_COUPON_LEDGER_PRESENT==='true';
export const g11CouponPostingEnabled=()=>g11CouponLedgerPresent()&&
  process.env.G11_COUPON_POSTING_ENABLED==='true';
type Reversal='VOID'|'FULL_RETURN'|'PARTIAL_RETURN';
type G11InvoiceActor={id:string;shopId:string;role:'OWNER'|'CASHIER'};

async function couponReceiptForInvoiceTx(tx:Pick<PoolClient,'query'>,shop:string,invoice:string){
  if(!g11CouponLedgerPresent())return null;
  const r=await tx.query<{id:string}>(`
    SELECT id FROM g11_coupon_redemptions
    WHERE shop_id=$1 AND invoice_id=$2`,[shop,invoice]);
  return r.rows[0]?.id??null;
}

/** Only existing POSTED, fully paid ordinary bills will be coupon-enabled.
 * Invoice coupons are original immutable receipts, so a shop-scoped read
 * gives a stable choice of executor before obtaining the invoice row lock.
 */
export async function g11CouponAwareInvoiceTx<T>(
  shop:string,invoice:string,action:(tx:PoolClient)=>Promise<T>
):Promise<T>{
  if(!g11CouponLedgerPresent())return scopedTx(shop,action);
  const receipt=await scopedTx(shop,
    tx=>couponReceiptForInvoiceTx(tx,shop,invoice),
    {readOnly:true});
  if(!receipt)return scopedTx(shop,action);
  return scopedG11CouponCheckoutTx(shop,action);
}

/** Called after the existing refund/void event + status in SAME PG tx.
 * The original invoice, payment and cash refund remain unchanged.
 */
export async function g11CompensateCouponInvoiceTx(
  tx:PoolClient,actor:G11InvoiceActor,invoice:string,
  eventId:string,kind:Reversal
):Promise<{hasCoupon:boolean;creditedMinor:string}>{
  if(!g11CouponLedgerPresent())return {hasCoupon:false,creditedMinor:'0'};
  const receipt=await couponReceiptForInvoiceTx(tx,actor.shopId,invoice);
  if(!receipt)return {hasCoupon:false,creditedMinor:'0'};
  const result=await recordG11CouponReversalTx(tx,{userId:actor.id,shopId:actor.shopId,role:actor.role},{
    redemptionId:receipt,invoiceId:invoice,
    reversalEventId:eventId,kind
  });
  if(!result.recorded||!result.plan?.restoredUsage)
    throw Object.assign(new Error('Coupon full reversal evidence incomplete'),{
      code:'G11_COUPON_REVERSAL_INCOMPLETE',statusCode:409
    });
  return {hasCoupon:true,creditedMinor:result.creditMinor};
}

/**
 * Tracked returns are currently coupon-INELIGIBLE at checkout. This adapter
 * prepares future compatibility without enabling tracked coupon posting.
 * Reuses the original order return transaction (stock, credit, optional
 * cash-refund record and idempotency). Missing coupon receipt is a no-op.
 *
 * A terminal tracked return must have an actual refund_record id for the
 * existing 065 FULL_RETURN SQL evidence rule. Never fabricate one, and
 * never infer external payment settlement from a recorded manual refund.
 */
export async function g11CompensateCouponTrackedReturnTx(
  tx:PoolClient,actor:G11InvoiceActor,invoiceId:string,
  result:{
    scope:'FULL_UNDELIVERED'|'FULL_RETURN'|'PARTIAL_ITEMS';
    returnId:string;refundId:string|null;
    status:'POSTED'|'REFUNDED';
  }
):Promise<{hasCoupon:boolean;creditedMinor:string}>{
  if(!g11CouponLedgerPresent())return {hasCoupon:false,creditedMinor:'0'};
  const receipt=await couponReceiptForInvoiceTx(tx,actor.shopId,invoiceId);
  if(!receipt)return {hasCoupon:false,creditedMinor:'0'};
  const partial=result.scope==='PARTIAL_ITEMS';
  // The current 065 SQL contract identifies terminal refunds through the
  // canonical refund_records entry. If a future coupon-backed tracked order
  // has no such evidence, block its return instead of inventing money-out.
  const eventId=partial?result.returnId:result.refundId;
  if(!eventId)throw Object.assign(
    new Error('Coupon tracked full return requires canonical refund evidence'),
    {code:'G11_COUPON_TRACKED_REFUND_EVIDENCE_MISSING',statusCode:409}
  );
  const reversed=await recordG11CouponReversalTx(tx,{
    userId:actor.id,shopId:actor.shopId,role:actor.role
  },{
    redemptionId:receipt,invoiceId,reversalEventId:eventId,
    kind:partial?'PARTIAL_RETURN':'FULL_RETURN'
  });
  if(result.status==='REFUNDED'&&!reversed.plan?.restoredUsage)
    throw Object.assign(new Error('Coupon terminal tracked reversal incomplete'),
      {code:'G11_COUPON_TRACKED_REVERSAL_INCOMPLETE',statusCode:409});
  return {hasCoupon:true,creditedMinor:reversed.creditMinor};
}
