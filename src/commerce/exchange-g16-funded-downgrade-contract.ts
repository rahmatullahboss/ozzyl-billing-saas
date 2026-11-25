/**
 * Exact original G16 funded-replacement settlement contract.
 *
 * Money here is a proof of what MUST be posted by the original G10 issuer,
 * original 038 cash refund executor, and original payment-source allocator
 * in ONE PostgreSQL transaction. This module never fabricates cash evidence.
 */
export class G16FundedDowngradeError extends Error {
  readonly statusCode=409;
  constructor(readonly code:string){super(code);}
}
const reject=(code:string):never=>{throw new G16FundedDowngradeError(code);};
const MAX=BigInt(Number.MAX_SAFE_INTEGER);
const exact=(raw:string):bigint=>{
  if(typeof raw!=='string'||!/^(0|[1-9][0-9]*)$/.test(raw)||
      BigInt(raw)>MAX)reject('G16_FUNDED_DOWNGRADE_INVALID_MINOR');
  return BigInt(raw);
};
export type G16FundedSettlementPosition=Readonly<{
  returnedCreditMinor:string;
  originalPriorRemainingDueMinor:string;
  originalDueReleasedMinor:string;
  originalRemainingDueAfterMinor:string;
  refundablePaidBackingMinor:string;
  internalCreditPossibleMinor:string;
  physicalRefundPossibleMinor:string;
  replacementTotalMinor:string;
}>;
export type G16FundedSettlementPlan=Readonly<{
  originalCreditMinor:string;
  originalDueReleasedMinor:string;
  originalPaidBackingMinor:string;
  internalCreditMinor:string;
  physicalCashRefundMinor:string;
  replacementTotalMinor:string;
  replacementAdditionalCollectedMinor:string;
  replacementRemainingDueMinor:string;
}>;
export function planG16FundedSettlement(
  p:G16FundedSettlementPosition,additionalCollectedMinor='0'
):G16FundedSettlementPlan{
  const credit=exact(p.returnedCreditMinor);
  const oldDue=exact(p.originalPriorRemainingDueMinor);
  const released=exact(p.originalDueReleasedMinor);
  const leftDue=exact(p.originalRemainingDueAfterMinor);
  const paid=exact(p.refundablePaidBackingMinor);
  const internal=exact(p.internalCreditPossibleMinor);
  const cash=exact(p.physicalRefundPossibleMinor);
  const replacement=exact(p.replacementTotalMinor);
  const extra=exact(additionalCollectedMinor);
  if(paid===0n||replacement===0n||credit===0n||
     released>oldDue||leftDue+released!==oldDue||
     credit!==released+paid||internal+cash!==paid||
     internal!== (paid<replacement?paid:replacement)||
     extra>replacement-internal)
    reject('G16_FUNDED_DOWNGRADE_CONSERVATION_FAILED');
  return Object.freeze({
    originalCreditMinor:credit.toString(),
    originalDueReleasedMinor:released.toString(),
    originalPaidBackingMinor:paid.toString(),
    internalCreditMinor:internal.toString(),
    physicalCashRefundMinor:cash.toString(),
    replacementTotalMinor:replacement.toString(),
    replacementAdditionalCollectedMinor:extra.toString(),
    replacementRemainingDueMinor:(replacement-internal-extra).toString()
  });
}
export type G16FundedCashPayoutReceipt=Readonly<{
  payoutId:string;drawerEventId:string;shiftId:string;refundRecordId:string;
  amountMinor:string;method:string;cashPhysicallyDisbursed:boolean;
  originalRefundRecordedOnly:boolean;bankSettlementVerified:boolean;
  expensePosted:boolean;
}>;
export type G16FundedCashLinkReceipt=Readonly<{
  originalReturnId:string;cashRefundId:string;physicalPayoutId:string;
  physicallyDisbursedMinor:string;allocationId:string;
}>;
export function assertG16FundedDowngradeCashEvidence(
  plan:G16FundedSettlementPlan,expected:{
    originalReturnId:string;cashRefundId:string;allocationId:string;shiftId:string;
  },payout:G16FundedCashPayoutReceipt,link:G16FundedCashLinkReceipt
):void{
  const amount=exact(plan.physicalCashRefundMinor);
  if(amount<=0n||!expected.originalReturnId||!expected.cashRefundId||
     !expected.allocationId||!expected.shiftId||
     !payout?.payoutId||payout.drawerEventId!==payout.payoutId||
     payout.method!=='CASH'||payout.shiftId!==expected.shiftId||
     payout.refundRecordId!==expected.cashRefundId||
     payout.amountMinor!==amount.toString()||
     payout.cashPhysicallyDisbursed!==true||
     payout.originalRefundRecordedOnly!==true||
     payout.bankSettlementVerified!==false||payout.expensePosted!==false||
     link?.originalReturnId!==expected.originalReturnId||
     link.cashRefundId!==expected.cashRefundId||
     link.allocationId!==expected.allocationId||
     link.physicalPayoutId!==payout.payoutId||
     link.physicallyDisbursedMinor!==amount.toString())
    reject('G16_FUNDED_DOWNGRADE_ORIGINAL_038_CASH_PROOF_REQUIRED');
}
