/**
 * Original 038 + G10 cash evidence for funded G16 downgrade.
 * This is a READ/ALLOCATE phase of the caller's existing protected transaction,
 * not a cash handout command. The original 038 restricted executor must have
 * posted the actual payout in this transaction before it can pass.
 */
import type {PoolClient} from 'pg';
import type {ShopActor} from '../auth.js';
import {
  type G16FundedSettlementPlan,assertG16FundedDowngradeCashEvidence,
  G16FundedDowngradeError
} from './exchange-g16-funded-downgrade-contract.js';
import {allocateG16WarrantyOriginalPaidSourceTx}
 from './exchange-g16-funded-payment-source.js';

type SourceIdentity=Readonly<{
  claimId:string;originalInvoiceId:string;originalReturnId:string;
  originalInternalRefundId:string;cashRefundId:string;
  originalInternalAllocationId:string;shiftId:string;
}>;
type DbReceipt={
  original_return_id:string;cash_refund_id:string;physical_payout_id:string;
  physically_disbursed_minor:string;allocation_id:string;refund_record_id:string;
  amount_minor:string;method:string;shift_id:string;drawer_event_id:string;
  drawer_event_kind:string;drawer_amount_minor:string;
  refund_method:string;refund_amount_minor:string;recorded_only:boolean;
  payout_actor_id:string;drawer_actor_id:string;
  owner_user_id:string;
};
const failed=(code:string):never=>{throw new G16FundedDowngradeError(code);};
export async function verifyG16FundedDowngradePhysicalPayoutTx(
  tx:PoolClient,actor:ShopActor,plan:G16FundedSettlementPlan,
  source:SourceIdentity
){
  if(actor.role!=='OWNER'||!source?.claimId||!source.originalReturnId||
    !source.originalInvoiceId||!source.originalInternalRefundId||
    !source.originalInternalAllocationId||!source.cashRefundId||!source.shiftId||
    plan.physicalCashRefundMinor==='0')
    failed('G16_FUNDED_DOWNGRADE_OWNER_AND_CASH_SOURCE_REQUIRED');
  // No request-provided payout ID can stand in for a recorded original 038 payout.
  // Require the exact original cash event, refund and G10 link from this XID.
  const records=await tx.query<DbReceipt>(`
    SELECT l.original_return_id,l.cash_refund_id,l.physical_payout_id,
       l.physically_disbursed_minor::text,l.allocation_id,
       p.refund_record_id,p.amount_minor::text,p.method,p.shift_id,
       p.owner_user_id,r.method AS refund_method,
       r.amount_minor::text AS refund_amount_minor,r.recorded_only,
       d.id AS drawer_event_id,d.event_kind AS drawer_event_kind,
       d.amount_minor::text AS drawer_amount_minor,
       p.owner_user_id AS payout_actor_id,d.actor_user_id AS drawer_actor_id
    FROM public.g10_exchange_cash_refund_links l
    JOIN public.g10_exchange_allocations a
      ON a.shop_id=l.shop_id AND a.id=l.allocation_id
    JOIN public.cash_refund_payouts p
      ON p.shop_id=l.shop_id AND p.id=l.physical_payout_id
      AND p.refund_record_id=l.cash_refund_id
    JOIN public.cash_drawer_events d
      ON d.shop_id=p.shop_id AND d.id=p.id
    JOIN public.refund_records r
      ON r.shop_id=p.shop_id AND r.id=p.refund_record_id
    WHERE l.shop_id=$1 AND l.original_return_id=$2 AND l.allocation_id=$3
      AND l.cash_refund_id=$4
      AND a.original_invoice_id=$5 AND a.original_return_id=$2
      AND a.original_refund_id=$6 AND a.actor_user_id=$7
      AND r.invoice_id=$5 AND r.partial_return_id=$2
      AND p.shift_id=$8 AND p.owner_user_id=$7 AND d.actor_user_id=$7
      AND l.xmin::text=pg_current_xact_id()::text
      AND a.xmin::text=pg_current_xact_id()::text
      AND p.xmin::text=pg_current_xact_id()::text
      AND d.xmin::text=pg_current_xact_id()::text
      AND r.xmin::text=pg_current_xact_id()::text`,[
    actor.shopId,source.originalReturnId,source.originalInternalAllocationId,
    source.cashRefundId,source.originalInvoiceId,
    source.originalInternalRefundId,actor.id,source.shiftId
  ]);
  if(records.rowCount!==1)failed('G16_FUNDED_DOWNGRADE_038_COMMITTED_SOURCE_MISSING');
  const row=records.rows[0];
  if(row.drawer_event_kind!=='CASH_REFUND'||row.refund_method!=='CASH'||
    row.recorded_only!==true||row.refund_amount_minor!==plan.physicalCashRefundMinor||
    row.drawer_amount_minor!==plan.physicalCashRefundMinor||
    row.payout_actor_id!==actor.id||row.drawer_actor_id!==actor.id||
    row.owner_user_id!==actor.id)
    failed('G16_FUNDED_DOWNGRADE_038_DRAWER_SOURCE_MISMATCH');
  assertG16FundedDowngradeCashEvidence(plan,{
    originalReturnId:source.originalReturnId,
    cashRefundId:source.cashRefundId,
    allocationId:source.originalInternalAllocationId,
    shiftId:source.shiftId
  },{
    payoutId:row.physical_payout_id,drawerEventId:row.drawer_event_id,
    shiftId:row.shift_id,refundRecordId:row.refund_record_id,
    amountMinor:row.amount_minor,method:row.method,
    cashPhysicallyDisbursed:true,originalRefundRecordedOnly:true,
    bankSettlementVerified:false,expensePosted:false
  },{
    originalReturnId:row.original_return_id,cashRefundId:row.cash_refund_id,
    physicalPayoutId:row.physical_payout_id,
    physicallyDisbursedMinor:row.physically_disbursed_minor,
    allocationId:row.allocation_id
  });
  return Object.freeze({
    cashRefundId:row.cash_refund_id,physicalPayoutId:row.physical_payout_id,
    drawerEventId:row.drawer_event_id,
    physicalCashRefundMinor:plan.physicalCashRefundMinor,
    postingAllowed:false as const,commitCertified:false as const
  });
}
export async function allocateG16FundedDowngradeOriginalPaymentsTx(
  tx:PoolClient,actor:ShopActor,sessionHash:string|null,
  source:SourceIdentity,plan:G16FundedSettlementPlan
){
  if(actor.role!=='OWNER'||!sessionHash||sessionHash.length<16||
     plan.internalCreditMinor==='0'||plan.physicalCashRefundMinor==='0')
    failed('G16_FUNDED_DOWNGRADE_ORIGINAL_SOURCE_REQUIRED');
  const physical=await verifyG16FundedDowngradePhysicalPayoutTx(tx,actor,plan,source);
  const base={
    claimId:source.claimId,originalInvoiceId:source.originalInvoiceId,
    originalReturnId:source.originalReturnId,
    expectedInternalCreditMinor:plan.internalCreditMinor,
    originalInternalAllocationId:source.originalInternalAllocationId
  };
  // Reuse the original G16 allocator twice, once for the original G10
  // internal refund and once for the original 038 physical refund.
  const internal=await allocateG16WarrantyOriginalPaidSourceTx(
    tx,actor,sessionHash,{
      ...base,originalRefundId:source.originalInternalRefundId,
      expectedAmountMinor:plan.internalCreditMinor
    });
  const cash=await allocateG16WarrantyOriginalPaidSourceTx(
    tx,actor,sessionHash,{
      ...base,originalRefundId:source.cashRefundId,
      expectedAmountMinor:plan.physicalCashRefundMinor
    });
  if(internal.cashPayoutRecordVerified!==true||
    cash.cashPayoutRecordVerified!==true)
    failed('G16_FUNDED_DOWNGRADE_CASH_REFUND_ALLOCATIONS_UNVERIFIED');
  // Immutable evidence readback guards against allocating only one leg or
  // silently treating the original 3000 unpaid receivable as customer cash.
  const sums=await tx.query<{allocated_minor:string;refund_count:string}>(`
    SELECT COALESCE(sum(a.amount_minor),0)::text AS allocated_minor,
       count(DISTINCT a.refund_id)::text AS refund_count
    FROM public.g16_refund_payment_allocations a
    WHERE a.shop_id=$1 AND a.invoice_id=$2
      AND a.refund_id=ANY($3::uuid[])
      AND a.actor_user_id=$4
      AND a.xmin::text=pg_current_xact_id()::text`,[
    actor.shopId,source.originalInvoiceId,
    [source.originalInternalRefundId,source.cashRefundId],actor.id
  ]);
  if(sums.rows[0]?.allocated_minor!==plan.originalPaidBackingMinor||
     sums.rows[0]?.refund_count!=='2')
    failed('G16_FUNDED_DOWNGRADE_BOTH_PAID_SOURCES_NOT_POSTED');
  return Object.freeze({
    originalPaidBackedMinor:plan.originalPaidBackingMinor,
    internalCreditMinor:plan.internalCreditMinor,
    actualCashRefundMinor:plan.physicalCashRefundMinor,
    payoutId:physical.physicalPayoutId,
    drawerEventId:physical.drawerEventId,
    sourcePaymentCount:internal.originalPaymentSourceCount+cash.originalPaymentSourceCount,
    postingAllowed:false as const,commitCertified:false as const
  });
}
