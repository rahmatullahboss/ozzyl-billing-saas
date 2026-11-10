import {planSupplierReturnCredit,type SupplierReturnCreditInput} from './supplier-return-credit.js';

/** A non-posting, exact-poisha proposal. The caller must prove all source aggregates
 * under its own DB transaction/locks before any future financial event is written.
 */
const MAX_MONEY=9_007_199_254_740_991n;
function minor(raw:string,name:string):bigint{
  if(typeof raw!=='string'||raw.length>16||!/^(?:0|[1-9][0-9]*)$/.test(raw))
    throw new RangeError(name+' must be a canonical nonnegative integer poisha string');
  const value=BigInt(raw);
  if(value>MAX_MONEY)throw new RangeError(name+' exceeds safe exact poisha bound');
  return value;
}
function sum(a:bigint,b:bigint,name:string):bigint{
  const value=a+b;
  if(value>MAX_MONEY)throw new RangeError(name+' exceeds safe exact poisha bound');
  return value;
}

export type SupplierPaidReturnAllocationInput={
  originalMinor:string;
  paidMinor:string;
  apOffsetBeforeMinor:string;
  refundReceivableBeforeMinor:string;
  refundReceivedBeforeMinor:string;
  /** The existing total PHYSICAL return credit, not just unpaid-AP offset. */
  creditedBeforeMinor:string;
  /** Existing cumulative half-up planner is the sole authority for this return credit. */
  returnLine:SupplierReturnCreditInput;
};
export type SupplierPaidReturnAllocationPlan={
  /** Preserves the historical creditedMinor meaning: TOTAL physical return credit. */
  creditedMinor:string;
  apOffsetMinor:string;
  refundReceivableMinor:string;
  refundReceivedMinor:string;
  refundDueMinor:string;
  dueBeforeMinor:string;
  dueAfterMinor:string;
  creditedTotalMinor:string;
  apOffsetTotalMinor:string;
  refundReceivableTotalMinor:string;
  remainingLineCreditMinor:string;
  remainingReturnableBaseUnits:string;
  fullyReturned:boolean;
};

export function planSupplierPaidReturnAllocation(input:SupplierPaidReturnAllocationInput):SupplierPaidReturnAllocationPlan{
  const original=minor(input.originalMinor,'originalMinor');
  const paid=minor(input.paidMinor,'paidMinor');
  const applied=minor(input.apOffsetBeforeMinor,'apOffsetBeforeMinor');
  const receivable=minor(input.refundReceivableBeforeMinor,'refundReceivableBeforeMinor');
  const received=minor(input.refundReceivedBeforeMinor,'refundReceivedBeforeMinor');
  const credited=minor(input.creditedBeforeMinor,'creditedBeforeMinor');

  if(sum(paid,applied,'paid + AP offset')>original)
    throw new RangeError('paid plus AP offset exceeds original payable');
  if(sum(applied,receivable,'physical credits')!==credited||credited>original)
    throw new RangeError('physical credit total differs from AP offsets plus receivables');
  if(received>receivable)throw new RangeError('refund received exceeds receivable');
  if(receivable>paid)throw new RangeError('refund receivable exceeds recorded supplier payments');
  const dueBefore=original-paid-applied;
  if(receivable>0n&&dueBefore!==0n)
    throw new RangeError('prior refund receivable cannot coexist with unpaid AP for this payable');

  const line=planSupplierReturnCredit(input.returnLine);
  const lineCost=minor(input.returnLine.receivedCostMinor,'receivedCostMinor');
  if(lineCost>original)throw new RangeError('receipt line cost exceeds source payable');
  const credit=minor(line.creditMinor,'creditMinor');
  const previousLineCredit=minor(line.cumulativeCreditMinor,'cumulativeCreditMinor')-credit;
  if(previousLineCredit>credited)
    throw new RangeError('line credit history exceeds recorded payable return credits');
  const remainingLineCredit=lineCost-previousLineCredit;
  if(credit>remainingLineCredit)
    throw new RangeError('new return credit exceeds remaining valid line credit');
  const creditedTotal=sum(credited,credit,'total physical return credits');
  if(creditedTotal>original)
    throw new RangeError('total physical return credit exceeds accepted payable');

  const apOffset=credit<dueBefore?credit:dueBefore;
  const newReceivable=credit-apOffset;
  const appliedTotal=sum(applied,apOffset,'AP offset total');
  const receivableTotal=sum(receivable,newReceivable,'supplier refund receivable total');
  const dueAfter=dueBefore-apOffset;
  if(sum(paid,appliedTotal,'paid plus AP offset')>original||receivableTotal>paid)
    throw new RangeError('allocation exceeds original supplier payment evidence');
  if(sum(appliedTotal,receivableTotal,'allocated return credits')!==creditedTotal)
    throw new RangeError('return allocation does not reconcile to physical return credit');
  if(received>receivableTotal)throw new RangeError('refund receipt history exceeds claim');
  return {
    creditedMinor:credit.toString(),
    apOffsetMinor:apOffset.toString(),
    refundReceivableMinor:newReceivable.toString(),
    refundReceivedMinor:received.toString(),
    refundDueMinor:(receivableTotal-received).toString(),
    dueBeforeMinor:dueBefore.toString(),
    dueAfterMinor:dueAfter.toString(),
    creditedTotalMinor:creditedTotal.toString(),
    apOffsetTotalMinor:appliedTotal.toString(),
    refundReceivableTotalMinor:receivableTotal.toString(),
    remainingLineCreditMinor:(remainingLineCredit-credit).toString(),
    remainingReturnableBaseUnits:line.remainingReturnableBaseUnits,
    fullyReturned:line.fullyReturned
  };
}

/** This is only a manual evidence plan; no bank/cash drawer movement is implied. */
export function planSupplierRefundReceipt(input:{
  refundReceivableMinor:string;
  refundReceivedBeforeMinor:string;
  amountMinor:string;
}):{refundReceivedMinor:string;refundDueMinor:string;recordedOnly:true}{
  const receivable=minor(input.refundReceivableMinor,'refundReceivableMinor');
  const received=minor(input.refundReceivedBeforeMinor,'refundReceivedBeforeMinor');
  const amount=minor(input.amountMinor,'amountMinor');
  if(amount===0n)throw new RangeError('refund receipt amount must be positive');
  if(received>receivable||amount>receivable-received)
    throw new RangeError('supplier refund receipt exceeds outstanding claim');
  const after=sum(received,amount,'refunded total');
  return {refundReceivedMinor:after.toString(),refundDueMinor:(receivable-after).toString(),recordedOnly:true};
}
