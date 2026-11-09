/**
 * Immutable supplier return pricing. Uses cumulative half-up allocation so several
 * partial returns reconcile exactly to the accepted receipt line cost.
 *
 * This helper does NOT post stock, supplier payments or bank refunds.
 */
const MAX_UNITS=1_000_000_000n;
const MAX_MONEY=9_007_199_254_740_991n;
function parseExact(raw:string,field:string,max:bigint):bigint{
  if(typeof raw!=='string'||!/^(?:0|[1-9][0-9]*)$/.test(raw))
    throw new RangeError(field+' must be an unsigned integer string');
  const n=BigInt(raw);
  if(n>max)throw new RangeError(field+' out of bounds');
  return n;
}
function roundedAllocation(value:bigint,units:bigint,total:bigint):bigint{
  return (2n*value*units+total)/(2n*total);
}
export type SupplierReturnCreditInput={
  receivedBaseUnits:string;
  receivedCostMinor:string;
  returnedBeforeBaseUnits:string;
  returnBaseUnits:string;
};
export type SupplierReturnCreditPlan={
  creditMinor:string;
  cumulativeCreditMinor:string;
  cumulativeReturnedBaseUnits:string;
  remainingReturnableBaseUnits:string;
  fullyReturned:boolean;
};
export function planSupplierReturnCredit(input:SupplierReturnCreditInput):SupplierReturnCreditPlan{
  const total=parseExact(input.receivedBaseUnits,'receivedBaseUnits',MAX_UNITS);
  const cost=parseExact(input.receivedCostMinor,'receivedCostMinor',MAX_MONEY);
  const before=parseExact(input.returnedBeforeBaseUnits,'returnedBeforeBaseUnits',MAX_UNITS);
  const delta=parseExact(input.returnBaseUnits,'returnBaseUnits',MAX_UNITS);
  if(total===0n||delta===0n||before>total||delta>total-before)
    throw new RangeError('supplier return exceeds accepted receipt quantity');
  const after=before+delta;
  const prevMoney=roundedAllocation(cost,before,total);
  const afterMoney=roundedAllocation(cost,after,total);
  return {
    creditMinor:(afterMoney-prevMoney).toString(),
    cumulativeCreditMinor:afterMoney.toString(),
    cumulativeReturnedBaseUnits:after.toString(),
    remainingReturnableBaseUnits:(total-after).toString(),
    fullyReturned:after===total
  };
}
